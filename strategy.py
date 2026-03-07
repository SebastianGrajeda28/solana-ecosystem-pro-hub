import itertools
import math
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd
from statsmodels.tsa.stattools import adfuller, coint


@dataclass
class StrategyConfig:
    interval: str = "4h"
    limit: int = 240
    adf_alpha: float = 0.05
    min_points: int = 80
    entry_z: float = 2.0
    exit_z: float = 0.5
    max_pairs: int = 30


def _resolve_event_index(event: Dict[str, Any], series_len: int) -> Optional[int]:
    idx = event.get("idx")
    if isinstance(idx, int) and 0 <= idx < series_len:
        return idx
    return None


def _apply_corporate_actions(series: pd.Series, actions: Optional[List[Dict[str, Any]]]) -> pd.Series:
    if not actions:
        return series
    s = series.copy()
    for event in sorted(actions, key=lambda x: int(x.get("idx", 10**9))):
        idx = _resolve_event_index(event, len(s))
        if idx is None or idx <= 0:
            continue
        etype = str(event.get("type", "")).lower()
        if etype == "split":
            ratio = float(event.get("ratio", 0) or 0)
            if ratio > 0:
                # Back-adjust all data before split to maintain continuity.
                s.iloc[:idx] = s.iloc[:idx] / ratio
        elif etype == "dividend":
            amount = float(event.get("amount", 0) or 0)
            p_ex = float(s.iloc[idx]) if pd.notna(s.iloc[idx]) else 0.0
            if p_ex > 0 and amount > 0 and p_ex > amount:
                factor = (p_ex - amount) / p_ex
                s.iloc[:idx] = s.iloc[:idx] * factor
    return s


def _apply_rollovers(series: pd.Series, rollovers: Optional[List[Dict[str, Any]]]) -> pd.Series:
    if not rollovers:
        return series
    s = series.copy()
    for event in sorted(rollovers, key=lambda x: int(x.get("idx", 10**9))):
        idx = _resolve_event_index(event, len(s))
        if idx is None or idx <= 0:
            continue
        old_last = float(s.iloc[idx - 1]) if pd.notna(s.iloc[idx - 1]) else 0.0
        new_first = float(s.iloc[idx]) if pd.notna(s.iloc[idx]) else 0.0
        if old_last <= 0 or new_first <= 0:
            continue
        method = str(event.get("method", "difference")).lower()
        if method == "ratio":
            ratio = old_last / new_first
            s.iloc[idx:] = s.iloc[idx:] * ratio
        else:
            diff = old_last - new_first
            s.iloc[idx:] = s.iloc[idx:] + diff
    return s


def clean_price_series(
    values: List[Any],
    corporate_actions: Optional[List[Dict[str, Any]]] = None,
    rollovers: Optional[List[Dict[str, Any]]] = None,
) -> Tuple[pd.Series, Dict[str, int]]:
    s = pd.Series(values, dtype=float).replace([np.inf, -np.inf], np.nan)
    non_positive_count = int((s <= 0).sum(skipna=True))
    s = s.mask(s <= 0, np.nan)
    missing_before_fill = int(s.isna().sum())
    # Fill isolated gaps introduced by bad ticks; keep chronology.
    s = s.interpolate(method="linear", limit_direction="both").ffill().bfill()

    s = _apply_corporate_actions(s, corporate_actions)
    s = _apply_rollovers(s, rollovers)
    s = s.replace([np.inf, -np.inf], np.nan).dropna()

    stats = {
        "non_positive_prices_fixed": non_positive_count,
        "missing_prices_filled": missing_before_fill,
        "corporate_actions_applied": len(corporate_actions or []),
        "rollovers_applied": len(rollovers or []),
    }
    return s, stats


def _safe_float(value: Any) -> float:
    try:
        return float(value)
    except Exception:
        return 0.0


def build_tokenomics_table(tokens: List[Dict[str, Any]]) -> pd.DataFrame:
    rows: List[Dict[str, Any]] = []
    now = datetime.now(timezone.utc).isoformat()

    for token in tokens:
        cg = token.get("coingecko", {})
        max_supply = _safe_float(cg.get("max_supply"))
        total_supply = _safe_float(cg.get("total_supply"))
        circ_supply = _safe_float(cg.get("circulating_supply"))
        fdv = _safe_float(cg.get("fdv"))
        mcap = _safe_float(cg.get("mcap"))

        if max_supply > 0:
            circ_ratio = circ_supply / max_supply
        elif total_supply > 0:
            circ_ratio = circ_supply / total_supply
        else:
            circ_ratio = 0.0

        dilution_ratio = fdv / mcap if mcap > 0 else 0.0
        rows.append(
            {
                "symbol": token.get("symbol"),
                "name": token.get("name"),
                "sector": token.get("sector", "Others"),
                "price": _safe_float(cg.get("price")),
                "market_cap": mcap,
                "fdv": fdv,
                "volume_24h": _safe_float(cg.get("vol")),
                "circulating_supply": circ_supply,
                "total_supply": total_supply,
                "max_supply": max_supply,
                "circulating_ratio": circ_ratio,
                "fdv_to_mcap_ratio": dilution_ratio,
                "updated_at_utc": now,
            }
        )

    df = pd.DataFrame(rows)
    if df.empty:
        return df
    return df.sort_values(["sector", "market_cap"], ascending=[True, False]).reset_index(drop=True)


def _movement_classification(returns_5: float, volatility_20: float) -> str:
    if returns_5 > 0.05:
        return "bullish_trending"
    if returns_5 < -0.05:
        return "bearish_trending"
    if volatility_20 > 0.05:
        return "high_vol_sideways"
    return "neutral_sideways"


def preprocess_assets(tokens: List[Dict[str, Any]], interval: str) -> pd.DataFrame:
    rows: List[Dict[str, Any]] = []
    for token in tokens:
        raw_prices = token.get("binance", {}).get(interval, []) or []
        if len(raw_prices) < 30:
            continue

        s, clean_stats = clean_price_series(
            raw_prices,
            corporate_actions=token.get("corporate_actions"),
            rollovers=token.get("rollovers"),
        )
        if len(s) < 30:
            continue

        ret = np.log(s).diff().dropna()
        if len(ret) < 20:
            continue

        returns_5 = float(np.expm1(np.log(s.iloc[-1] / s.iloc[-6]))) if len(s) >= 6 and s.iloc[-6] > 0 else 0.0
        vol_20 = float(ret.tail(20).std()) if len(ret) >= 20 else float(ret.std())
        momentum_20 = float(s.iloc[-1] / s.iloc[-20] - 1.0) if len(s) >= 20 and s.iloc[-20] > 0 else 0.0

        rows.append(
            {
                "symbol": token.get("symbol"),
                "name": token.get("name"),
                "sector": token.get("sector", "Others"),
                "interval": interval,
                "n_points": int(len(s)),
                "last_price": float(s.iloc[-1]),
                "returns_5": returns_5,
                "volatility_20": vol_20,
                "momentum_20": momentum_20,
                "movement_class": _movement_classification(returns_5, vol_20),
                "non_positive_prices_fixed": clean_stats["non_positive_prices_fixed"],
                "missing_prices_filled": clean_stats["missing_prices_filled"],
                "corporate_actions_applied": clean_stats["corporate_actions_applied"],
                "rollovers_applied": clean_stats["rollovers_applied"],
            }
        )

    df = pd.DataFrame(rows)
    if df.empty:
        return df
    return df.sort_values(["sector", "symbol"]).reset_index(drop=True)


def run_adf_on_assets(tokens: List[Dict[str, Any]], interval: str, alpha: float = 0.05, maxlag: int = 5) -> pd.DataFrame:
    rows: List[Dict[str, Any]] = []
    for token in tokens:
        raw_prices = token.get("binance", {}).get(interval, []) or []
        s, clean_stats = clean_price_series(
            raw_prices,
            corporate_actions=token.get("corporate_actions"),
            rollovers=token.get("rollovers"),
        )
        if len(s) < 30:
            continue

        log_s = np.log(s[s > 0]).dropna()
        if len(log_s) < 30:
            continue

        try:
            stat, pvalue, used_lag, n_obs, _, icbest = adfuller(log_s, maxlag=maxlag, autolag="AIC")
        except Exception:
            stat, pvalue, used_lag, n_obs, icbest = math.nan, 1.0, 0, len(log_s), math.nan

        rows.append(
            {
                "symbol": token.get("symbol"),
                "sector": token.get("sector", "Others"),
                "interval": interval,
                "adf_statistic": float(stat) if pd.notna(stat) else None,
                "p_value": float(pvalue),
                "used_lag": int(used_lag),
                "n_obs": int(n_obs),
                "icbest": float(icbest) if pd.notna(icbest) else None,
                "adf_pass": bool(pvalue < alpha),
                "non_positive_prices_fixed": clean_stats["non_positive_prices_fixed"],
                "missing_prices_filled": clean_stats["missing_prices_filled"],
                "corporate_actions_applied": clean_stats["corporate_actions_applied"],
                "rollovers_applied": clean_stats["rollovers_applied"],
            }
        )

    df = pd.DataFrame(rows)
    if df.empty:
        return df
    return df.sort_values(["adf_pass", "p_value"], ascending=[False, True]).reset_index(drop=True)


def _hedge_ratio(x: pd.Series, y: pd.Series) -> float:
    if len(x) != len(y) or len(x) < 10:
        return 1.0
    beta = np.polyfit(y.values, x.values, 1)[0]
    return float(beta)


def _half_life(spread: pd.Series) -> Optional[int]:
    if len(spread) < 30:
        return None
    lagged = spread.shift(1).dropna()
    delta = spread.diff().dropna()
    if len(lagged) != len(delta) or len(lagged) < 10:
        return None
    beta = np.polyfit(lagged.values, delta.values, 1)[0]
    if beta >= 0:
        return None
    hl = -np.log(2) / beta
    if hl <= 0 or not np.isfinite(hl):
        return None
    return int(round(float(hl)))


def _build_pair_timeseries(
    pair_id: str,
    sector: str,
    x_symbol: str,
    y_symbol: str,
    x: pd.Series,
    y: pd.Series,
    hedge_ratio: float,
    entry_z: float,
    exit_z: float,
    interval: str,
) -> pd.DataFrame:
    spread = x - hedge_ratio * y
    mean = spread.rolling(20, min_periods=5).mean()
    std = spread.rolling(20, min_periods=5).std().replace(0, np.nan)
    zscore = ((spread - mean) / std).replace([np.inf, -np.inf], np.nan).fillna(0.0)

    signal: List[str] = []
    position: List[int] = []
    entry_flag: List[int] = []
    exit_flag: List[int] = []
    pos = 0

    for z in zscore.values:
        sig = "hold"
        ent = 0
        exi = 0

        if pos == 0:
            if z >= entry_z:
                pos = -1
                sig = "short_entry"
                ent = 1
            elif z <= -entry_z:
                pos = 1
                sig = "long_entry"
                ent = 1
        elif abs(z) <= exit_z:
            pos = 0
            sig = "exit"
            exi = 1

        signal.append(sig)
        position.append(pos)
        entry_flag.append(ent)
        exit_flag.append(exi)

    spread_ret = spread.diff().fillna(0.0)
    trade_return = np.array(position[:-1] + [0], dtype=float) * spread_ret.values
    cum_return = np.cumsum(trade_return)

    freq_map = {"1h": "H", "4h": "4H", "1d": "D"}
    freq = freq_map.get(interval, "4H")
    dates = pd.date_range(end=pd.Timestamp.utcnow(), periods=len(spread), freq=freq)

    return pd.DataFrame(
        {
            "pair_id": pair_id,
            "sector": sector,
            "asset_x": x_symbol,
            "asset_y": y_symbol,
            "date": dates,
            "idx": np.arange(len(spread)),
            "price_x": x.values,
            "price_y": y.values,
            "spread": spread.values,
            "zscore": zscore.values,
            "signal": signal,
            "position": position,
            "entry_flag": entry_flag,
            "exit_flag": exit_flag,
            "trade_return": trade_return,
            "cum_return": cum_return,
        }
    )


def evaluate_mean_reversion(
    tokens: List[Dict[str, Any]],
    adf_df: pd.DataFrame,
    cfg: StrategyConfig,
) -> Tuple[pd.DataFrame, pd.DataFrame, Dict[str, Any]]:
    if adf_df.empty:
        return pd.DataFrame(), pd.DataFrame(), {
            "universe_assets": len(tokens),
            "adf_tested_assets": 0,
            "adf_non_stationary_assets": 0,
            "candidate_pairs_total": 0,
            "pairs_tested": 0,
            "pairs_cointegrated": 0,
            "pairs_with_valid_half_life": 0,
            "pairs_after_filters": 0,
        }

    # For cointegration, we prioritize I(1)-like assets (non-stationary in level).
    # If too restrictive, fallback to all tested assets to avoid false empty sets.
    non_stationary_symbols = set(adf_df[~adf_df["adf_pass"]]["symbol"].tolist())
    tested_symbols = set(adf_df["symbol"].tolist())
    candidate_symbol_pool = non_stationary_symbols if len(non_stationary_symbols) >= 2 else tested_symbols
    by_symbol = {t.get("symbol"): t for t in tokens}

    candidates: List[Tuple[str, str, str]] = []
    by_sector: Dict[str, List[str]] = {}
    for symbol in candidate_symbol_pool:
        t = by_symbol.get(symbol)
        if not t:
            continue
        by_sector.setdefault(t.get("sector", "Others"), []).append(symbol)

    for sector, symbols in by_sector.items():
        for x_symbol, y_symbol in itertools.combinations(sorted(symbols), 2):
            candidates.append((sector, x_symbol, y_symbol))

    pairs_final: List[Dict[str, Any]] = []
    ts_frames: List[pd.DataFrame] = []
    tested_count = 0
    coint_pass_count = 0
    half_life_pass_count = 0
    non_positive_fixed_total = 0
    missing_filled_total = 0
    corp_actions_total = 0
    rollovers_total = 0

    for sector, x_symbol, y_symbol in candidates:
        x_prices, x_stats = clean_price_series(
            by_symbol[x_symbol].get("binance", {}).get(cfg.interval, []),
            corporate_actions=by_symbol[x_symbol].get("corporate_actions"),
            rollovers=by_symbol[x_symbol].get("rollovers"),
        )
        y_prices, y_stats = clean_price_series(
            by_symbol[y_symbol].get("binance", {}).get(cfg.interval, []),
            corporate_actions=by_symbol[y_symbol].get("corporate_actions"),
            rollovers=by_symbol[y_symbol].get("rollovers"),
        )
        non_positive_fixed_total += x_stats["non_positive_prices_fixed"] + y_stats["non_positive_prices_fixed"]
        missing_filled_total += x_stats["missing_prices_filled"] + y_stats["missing_prices_filled"]
        corp_actions_total += x_stats["corporate_actions_applied"] + y_stats["corporate_actions_applied"]
        rollovers_total += x_stats["rollovers_applied"] + y_stats["rollovers_applied"]

        n = min(len(x_prices), len(y_prices))
        if n < cfg.min_points:
            continue
        tested_count += 1
        x_prices = x_prices.tail(n).reset_index(drop=True)
        y_prices = y_prices.tail(n).reset_index(drop=True)

        beta = _hedge_ratio(x_prices, y_prices)
        spread = x_prices - beta * y_prices
        log_x = np.log(x_prices.replace(0, np.nan)).dropna()
        log_y = np.log(y_prices.replace(0, np.nan)).dropna()
        nlog = min(len(log_x), len(log_y))
        if nlog < cfg.min_points:
            continue
        log_x = log_x.tail(nlog).reset_index(drop=True)
        log_y = log_y.tail(nlog).reset_index(drop=True)

        try:
            _, spread_pvalue, _ = coint(log_x, log_y)
        except Exception:
            spread_pvalue = 1.0
        if spread_pvalue < cfg.adf_alpha:
            coint_pass_count += 1

        hl = _half_life(spread)
        if hl is not None:
            half_life_pass_count += 1

        if hl is None or spread_pvalue >= cfg.adf_alpha:
            continue

        pair_id = f"{x_symbol}_{y_symbol}"
        ts_df = _build_pair_timeseries(
            pair_id=pair_id,
            sector=sector,
            x_symbol=x_symbol,
            y_symbol=y_symbol,
            x=x_prices,
            y=y_prices,
            hedge_ratio=beta,
            entry_z=cfg.entry_z,
            exit_z=cfg.exit_z,
            interval=cfg.interval,
        )

        trades = int(ts_df["entry_flag"].sum())
        wins = int((ts_df["trade_return"] > 0).sum())
        win_rate = (wins / trades) if trades else 0.0
        total_return = float(ts_df["cum_return"].iloc[-1]) if len(ts_df) else 0.0
        drawdown = float((ts_df["cum_return"].cummax() - ts_df["cum_return"]).max()) if len(ts_df) else 0.0
        std_ret = float(pd.Series(ts_df["trade_return"]).std())
        sharpe = float(pd.Series(ts_df["trade_return"]).mean() / std_ret * np.sqrt(252)) if std_ret > 0 else 0.0
        tx_cost = 0.0015 * trades
        slippage = 0.0010 * trades
        net_return = total_return - tx_cost - slippage

        pairs_final.append(
            {
                "pair_id": pair_id,
                "asset_x": x_symbol,
                "asset_y": y_symbol,
                "sector": sector,
                "coint_pvalue": float(spread_pvalue),
                "half_life": int(hl),
                "lookback_window": int(min(max(hl * 4, 20), 90)),
                "hedge_ratio": float(beta),
                "entry_z": cfg.entry_z,
                "exit_z": cfg.exit_z,
                "num_trades": trades,
                "win_rate": win_rate,
                "total_return": total_return,
                "max_drawdown": drawdown,
                "sharpe_ratio": sharpe,
                "transaction_cost": tx_cost,
                "slippage": slippage,
                "net_return": net_return,
                "passed_strategy": bool(net_return > 0 and sharpe > 0.5 and trades >= 3),
            }
        )
        ts_frames.append(ts_df)

    pairs_df = pd.DataFrame(pairs_final)
    if not pairs_df.empty:
        pairs_df = pairs_df.sort_values(["passed_strategy", "net_return"], ascending=[False, False]).head(cfg.max_pairs).reset_index(drop=True)
    timeseries_df = pd.concat(ts_frames, ignore_index=True) if ts_frames else pd.DataFrame()
    diagnostics = {
        "universe_assets": len(tokens),
        "adf_tested_assets": int(len(adf_df)),
        "adf_non_stationary_assets": int(len(non_stationary_symbols)),
        "candidate_pairs_total": int(len(candidates)),
        "pairs_tested": int(tested_count),
        "pairs_cointegrated": int(coint_pass_count),
        "pairs_with_valid_half_life": int(half_life_pass_count),
        "pairs_after_filters": int(len(pairs_df)),
        "selection_mode": "non_stationary_only" if len(non_stationary_symbols) >= 2 else "fallback_all_tested_assets",
        "cleaning": {
            "non_positive_prices_fixed_total": int(non_positive_fixed_total),
            "missing_prices_filled_total": int(missing_filled_total),
            "corporate_actions_applied_total": int(corp_actions_total),
            "rollovers_applied_total": int(rollovers_total),
        },
    }
    return pairs_df, timeseries_df, diagnostics
