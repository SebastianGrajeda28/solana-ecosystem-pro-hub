"""
Pairs Trading Analysis Engine
Implements the full pipeline from DOCUMENTO GUIA:
  1. Preprocessing (outliers, alignment)
  2. Stationarity (ADF / KPSS)
  3. Cointegration (Engle-Granger)
  4. Half-life (AR model)
  5. Z-score signals (entry/exit)
  6. Clustering (DBSCAN on fundamentals — ML)
"""



import numpy as np
import pandas as pd
from statsmodels.tsa.stattools import adfuller, kpss, coint
from statsmodels.tsa.ar_model import AutoReg
from statsmodels.stats.diagnostic import acorr_ljungbox
from sklearn.cluster import DBSCAN
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import silhouette_score, calinski_harabasz_score, davies_bouldin_score
from scipy import stats
from typing import List, Dict, Any, Tuple

from .backtest import run_backtest


# ─── 1. Preprocessing ───
def preprocess_prices(prices: List[float]) -> np.ndarray:
    """Clean price series: remove zeros, handle outliers via IQR."""
    arr = np.array(prices, dtype=float)
    arr[arr <= 0] = np.nan

    # IQR outlier detection
    q1, q3 = np.nanpercentile(arr, [25, 75])
    iqr = q3 - q1
    lower, upper = q1 - 3 * iqr, q3 + 3 * iqr
    arr[(arr < lower) | (arr > upper)] = np.nan

    # Forward fill NaN
    s = pd.Series(arr)
    s = s.ffill().bfill()
    return s.values


# ─── 2. Stationarity Tests ───
def test_stationarity(series: np.ndarray) -> Dict[str, Any]:
    """Run ADF and KPSS tests."""
    adf_stat, adf_p, adf_lags, _, adf_crit, _ = adfuller(series, autolag="AIC")

    try:
        kpss_stat, kpss_p, kpss_lags, kpss_crit = kpss(series, regression="c", nlags="auto")
    except Exception:
        kpss_stat, kpss_p, kpss_lags, kpss_crit = None, None, None, {}

    return {
        "adf": {
            "statistic": round(float(adf_stat), 4),
            "p_value": round(float(adf_p), 6),
            "lags": int(adf_lags),
            "critical_values": {k: round(float(v), 4) for k, v in adf_crit.items()},
            "is_stationary": bool(adf_p < 0.05),
        },
        "kpss": {
            "statistic": round(float(kpss_stat), 4) if kpss_stat is not None else None,
            "p_value": round(float(kpss_p), 6) if kpss_p is not None else None,
            "is_stationary": bool(kpss_p > 0.05) if kpss_p is not None else None,
        },
    }


# ─── 3. Cointegration ───
def test_cointegration(prices_a: np.ndarray, prices_b: np.ndarray) -> Dict[str, Any]:
    """Engle-Granger cointegration test."""
    coint_t, coint_p, coint_crit = coint(prices_a, prices_b)

    # OLS regression: A = alpha + beta * B
    slope, intercept, r_value, p_value, std_err = stats.linregress(prices_b, prices_a)
    spread = prices_a - (slope * prices_b + intercept)

    # Test spread stationarity
    spread_stationarity = test_stationarity(spread)

    return {
        "coint_statistic": round(float(coint_t), 4),
        "coint_p_value": round(float(coint_p), 6),
        "critical_values": {
            "1%": round(float(coint_crit[0]), 4),
            "5%": round(float(coint_crit[1]), 4),
            "10%": round(float(coint_crit[2]), 4),
        },
        "is_cointegrated": bool(coint_p < 0.05),
        "hedge_ratio": round(float(slope), 6),
        "intercept": round(float(intercept), 6),
        "r_squared": round(float(r_value**2), 4),
        "spread_stationarity": spread_stationarity,
        "spread": spread.tolist(),
    }


# ─── 4. Half-Life (AR model) ───
def compute_half_life(spread: np.ndarray, max_ar: int = 6, ljungbox_lags: int = 10) -> Dict[str, Any]:
    """Fit AR models, select by AIC, compute half-life. Ljung-Box on residuals (DOCUMENTO GUIA)."""
    s = pd.Series(spread).dropna()
    if len(s) < 15:
        return {"half_life": None, "best_order": None, "error": "Insufficient data", "ljungbox": None, "residuals_white_noise": None}

    ic_rows = []
    fitted = {}
    for p in range(1, max_ar + 1):
        try:
            model = AutoReg(s, lags=p, old_names=False).fit()
            ic_rows.append({"order": p, "aic": round(model.aic, 2), "bic": round(model.bic, 2)})
            fitted[p] = model
        except Exception:
            continue

    if not ic_rows:
        return {"half_life": None, "best_order": None, "error": "No AR model converged", "ljungbox": None, "residuals_white_noise": None}

    ic_df = pd.DataFrame(ic_rows)
    best_order = int(ic_df.loc[ic_df["aic"].idxmin(), "order"])
    best_model = fitted[best_order]

    # Ljung-Box test on residuals (white noise check)
    ljungbox_result = None
    residuals_white_noise = None
    try:
        lb_df = acorr_ljungbox(best_model.resid, lags=range(1, ljungbox_lags + 1), return_df=True)
        ljungbox_result = {"p_values": [round(float(p), 4) for p in lb_df["lb_pvalue"].tolist()]}
        min_p = float(lb_df["lb_pvalue"].min())
        residuals_white_noise = bool(min_p > 0.05)
    except Exception:
        pass

    # Half-life calculation
    if best_order == 1:
        phi = best_model.params.iloc[1]
        if 0 < phi < 1:
            half_life = -np.log(2) / np.log(phi)
        else:
            half_life = None
    else:
        coeffs = best_model.params.values
        lag_coeffs = coeffs[1 : 1 + best_order]
        ir = np.zeros(500)
        ir[0] = 1.0
        for t in range(1, 500):
            for j in range(1, best_order + 1):
                if t - j >= 0:
                    ir[t] += lag_coeffs[j - 1] * ir[t - j]
        idx = np.where(np.abs(ir[1:]) <= 0.5)[0]
        half_life = float(idx[0] + 1) if idx.size > 0 else None

    return {
        "half_life": round(float(half_life), 2) if half_life else None,
        "best_order": best_order,
        "ic_table": ic_rows,
        "method": "AR(1)_formula" if best_order == 1 else "impulse_response",
        "ljungbox": ljungbox_result,
        "residuals_white_noise": residuals_white_noise,
    }


# ─── 5. Z-Score Signals ───
def compute_zscore_signals(
    spread: np.ndarray, half_life: float, timestamps: List[int],
    entry_z: float = 2.5, exit_z: float = 0.5, stop_z: float = 4.0,
) -> Dict[str, Any]:
    """Rolling z-score with entry/exit signals. DOCUMENTO GUIA: mean reversion."""
    if half_life is None or half_life <= 0:
        window = 20
    else:
        window = max(10, int(3.5 * half_life))

    s = pd.Series(spread)
    min_periods = max(5, min(window // 2, 15))  # Reduce noise at start
    rolling_mean = s.rolling(window=window, min_periods=min_periods).mean()
    rolling_std = s.rolling(window=window, min_periods=min_periods).std()
    zscore = (s - rolling_mean) / rolling_std.replace(0, np.nan)
    zscore = zscore.fillna(0).clip(-10, 10)  # Avoid inf/nan, cap extremes

    signals = []
    position = 0  # 0=flat, 1=long spread, -1=short spread

    for i in range(len(zscore)):
        z = zscore.iloc[i]
        if position == 0:
            if z >= entry_z:
                position = -1
                signals.append({"idx": i, "t": timestamps[i] if i < len(timestamps) else 0, "action": "SHORT_SPREAD", "z": round(float(z), 3)})
            elif z <= -entry_z:
                position = 1
                signals.append({"idx": i, "t": timestamps[i] if i < len(timestamps) else 0, "action": "LONG_SPREAD", "z": round(float(z), 3)})
        elif position == -1:
            if abs(z) <= exit_z:
                position = 0
                signals.append({"idx": i, "t": timestamps[i] if i < len(timestamps) else 0, "action": "EXIT", "z": round(float(z), 3)})
            elif z >= stop_z:  # Stop-loss: spread went further up, cut loss
                position = 0
                signals.append({"idx": i, "t": timestamps[i] if i < len(timestamps) else 0, "action": "EXIT", "z": round(float(z), 3)})
        elif position == 1:
            if abs(z) <= exit_z:
                position = 0
                signals.append({"idx": i, "t": timestamps[i] if i < len(timestamps) else 0, "action": "EXIT", "z": round(float(z), 3)})
            elif z <= -stop_z:  # Stop-loss: spread went further down, cut loss
                position = 0
                signals.append({"idx": i, "t": timestamps[i] if i < len(timestamps) else 0, "action": "EXIT", "z": round(float(z), 3)})

    return {
        "window": window,
        "entry_threshold": entry_z,
        "exit_threshold": exit_z,
        "stop_threshold": stop_z,
        "zscore": [round(float(z), 4) for z in zscore.tolist()],
        "rolling_mean": [round(float(m), 4) if not np.isnan(m) else None for m in rolling_mean.tolist()],
        "signals": signals,
        "total_signals": len(signals),
    }


# ─── Full Pipeline ───
def run_pair_analysis(
    prices_a: List[float], prices_b: List[float],
    timestamps: List[int], sym_a: str, sym_b: str,
    fee_pct: float = 0.001, slippage_pct: float = 0.001,
) -> Dict[str, Any]:
    """Complete pairs trading analysis pipeline + backtest."""
    # 1. Preprocess
    clean_a = preprocess_prices(prices_a)
    clean_b = preprocess_prices(prices_b)
    min_len = min(len(clean_a), len(clean_b))
    clean_a, clean_b = clean_a[:min_len], clean_b[:min_len]
    timestamps = timestamps[:min_len]

    # 2. Stationarity
    stat_a = test_stationarity(clean_a)
    stat_b = test_stationarity(clean_b)

    # 3. Cointegration
    coint_result = test_cointegration(clean_a, clean_b)
    spread = np.array(coint_result["spread"])

    verdict = "TRADEABLE" if coint_result["is_cointegrated"] else "NOT_TRADEABLE"

    # Si NO hay cointegración: STOP. No tiene sentido Half-life, Z-Score ni Backtest (DOCUMENTO GUIA).
    if not coint_result["is_cointegrated"]:
        return {
            "pair": f"{sym_a}/{sym_b}",
            "verdict": verdict,
            "n_observations": min_len,
            "stationarity": {sym_a: stat_a, sym_b: stat_b},
            "cointegration": {k: v for k, v in coint_result.items() if k != "spread"},
            "half_life": None,
            "zscore": None,
            "backtest": None,
            "spread": [round(float(s), 4) for s in spread.tolist()],
            "prices": {
                sym_a: [round(float(p), 4) for p in clean_a.tolist()],
                sym_b: [round(float(p), 4) for p in clean_b.tolist()],
            },
            "timestamps": timestamps,
        }

    # 4. Half-life (solo si cointegrado)
    hl_result = compute_half_life(spread)

    # 5. Z-Score & Signals
    zscore_result = compute_zscore_signals(spread, hl_result.get("half_life"), timestamps)

    # 6. Backtest (DOCUMENTO GUIA Section 8)
    backtest_result = run_backtest(
        signals=zscore_result["signals"],
        spread=spread,
        prices_a=clean_a,
        prices_b=clean_b,
        hedge_ratio=coint_result["hedge_ratio"],
        timestamps=timestamps,
        fee_pct=fee_pct,
        slippage_pct=slippage_pct,
    )

    verdict = "TRADEABLE" if hl_result.get("half_life") else "NOT_TRADEABLE"

    return {
        "pair": f"{sym_a}/{sym_b}",
        "verdict": verdict,
        "n_observations": min_len,
        "stationarity": {sym_a: stat_a, sym_b: stat_b},
        "cointegration": {k: v for k, v in coint_result.items() if k != "spread"},
        "half_life": hl_result,
        "zscore": zscore_result,
        "backtest": backtest_result,
        "spread": [round(float(s), 4) for s in spread.tolist()],
        "prices": {
            sym_a: [round(float(p), 4) for p in clean_a.tolist()],
            sym_b: [round(float(p), 4) for p in clean_b.tolist()],
        },
        "timestamps": timestamps,
    }


# ─── Data Prep for Clustering ───
def prepare_clustering_data(tokens: List[Dict]) -> Tuple[List[Dict], Dict[str, Any]]:
    """
    Limpieza y preparación antes del clustering (ciencia de datos):
    - Deduplicación por symbol
    - Valores faltantes: filtrar mcap <= 0
    - Outliers: IQR en mcap, vol, tvl (cap o excluir extremos)
    - Transformación: log1p para reducir skew
    """
    if not tokens:
        return [], {"n_raw": 0, "n_dedup": 0, "n_after_missing": 0, "n_after_outliers": 0}

    # 1. Deduplicación (keep first by symbol)
    seen: set = set()
    dedup = []
    for t in tokens:
        sym = (t.get("symbol") or "").upper()
        if sym and sym not in seen:
            seen.add(sym)
            dedup.append({**t, "symbol": sym})
    n_raw = len(tokens)
    n_dedup = len(dedup)

    # 2. Filtrar valores faltantes / inválidos
    valid = []
    for t in dedup:
        mcap = float(t.get("mcap", 0) or 0)
        vol = float(t.get("vol", 0) or 0)
        tvl = float(t.get("tvl", 0) or 0)
        if mcap > 0:  # MCap obligatorio; vol/tvl pueden ser 0
            row = {"name": t.get("name", ""), "symbol": t["symbol"], "mcap": mcap, "vol": max(0, vol), "tvl": max(0, tvl)}
            if t.get("fdv") is not None:
                row["fdv"] = float(t["fdv"])
            if t.get("liquidity_dex") is not None:
                row["liquidity_dex"] = float(t["liquidity_dex"])
            valid.append(row)  # vol se preserva para scatter MCap vs Vol
    n_after_missing = len(valid)

    if len(valid) < 4:
        return valid, {"n_raw": n_raw, "n_dedup": n_dedup, "n_after_missing": n_after_missing, "n_after_outliers": len(valid)}

    # 3. IQR para outliers (cap en [Q1-1.5*IQR, Q3+1.5*IQR])
    arr_mcap = np.array([x["mcap"] for x in valid])
    arr_vol = np.array([x["vol"] for x in valid])
    arr_tvl = np.array([x["tvl"] for x in valid])

    def _cap_iqr(arr: np.ndarray, factor: float = 1.5) -> np.ndarray:
        q1, q3 = np.percentile(arr, [25, 75])
        iqr = q3 - q1
        if iqr <= 0:
            return arr
        low, high = q1 - factor * iqr, q3 + factor * iqr
        return np.clip(arr, max(0, low), high)

    arr_mcap = _cap_iqr(arr_mcap)
    arr_vol = _cap_iqr(arr_vol)
    arr_tvl = _cap_iqr(arr_tvl)

    for i, t in enumerate(valid):
        t["mcap"] = float(arr_mcap[i])
        t["vol"] = float(arr_vol[i])
        t["tvl"] = float(arr_tvl[i])
    n_after_outliers = len(valid)

    stats = {"n_raw": n_raw, "n_dedup": n_dedup, "n_after_missing": n_after_missing, "n_after_outliers": n_after_outliers}
    return valid, stats


# ─── Clustering (DBSCAN) ───
def run_clustering(
    tokens: List[Dict],
    eps: float = 0.5,
    min_samples: int = 3,
) -> Dict[str, Any]:
    """DBSCAN clustering on fundamentals (MCap, Vol, TVL). Outliers → ruido (cluster -1). Requiere prepare_clustering_data."""
    cleaned, prep_stats = prepare_clustering_data(tokens)
    if len(cleaned) < 4:
        return {"error": "Not enough tokens after cleaning", "prep_stats": prep_stats}

    features = []
    valid_tokens = []
    for t in cleaned:
        mcap, vol, tvl = t["mcap"], t["vol"], t["tvl"]
        features.append([np.log1p(mcap), np.log1p(vol), np.log1p(tvl)])
        valid_tokens.append(t)

    X = np.array(features)
    scaler = StandardScaler()
    X_scaled = scaler.fit_transform(X)

    dbscan = DBSCAN(eps=eps, min_samples=min_samples)
    labels = dbscan.fit_predict(X_scaled)

    # ─── Métricas de calidad del clustering (ML, no p-values) ───
    cluster_mask = labels >= 0  # excluir ruido (-1)
    n_clustered = int(cluster_mask.sum())
    n_unique = len(set(labels[cluster_mask])) if n_clustered > 0 else 0
    if n_unique >= 2 and n_clustered >= 2:
        sil_score = round(float(silhouette_score(X_scaled[cluster_mask], labels[cluster_mask])), 4)
        ch_score = round(float(calinski_harabasz_score(X_scaled[cluster_mask], labels[cluster_mask])), 2)
        db_score = round(float(davies_bouldin_score(X_scaled[cluster_mask], labels[cluster_mask])), 4)
    else:
        sil_score = None
        ch_score = None
        db_score = None

    clusters: Dict[int, List] = {}
    for i, t in enumerate(valid_tokens):
        cid = int(labels[i])
        t["cluster"] = cid
        t["features_scaled"] = [round(float(x), 3) for x in X_scaled[i]]
        if cid not in clusters:
            clusters[cid] = []
        clusters[cid].append(t)

    noise = clusters.get(-1, [])
    n_noise = len(noise)
    cluster_ids = sorted([k for k in clusters.keys() if k >= 0])

    cluster_info = []
    for cid in cluster_ids:
        members = clusters[cid]
        avg_mcap = np.mean([m["mcap"] for m in members]) if members else 0
        cluster_info.append({
            "id": cid,
            "size": len(members),
            "avg_mcap": round(float(avg_mcap), 0),
            "tokens": [
                {
                    "name": m["name"],
                    "symbol": m["symbol"],
                    "mcap": m["mcap"],
                    "vol": m["vol"],
                    "tvl": m["tvl"],
                    "fdv": m.get("fdv"),
                    "liquidity_dex": m.get("liquidity_dex"),
                }
                for m in members
            ],
        })
    cluster_info.sort(key=lambda x: x["avg_mcap"], reverse=True)

    return {
        "method": "DBSCAN",
        "eps": eps,
        "min_samples": min_samples,
        "n_clusters": len(cluster_info),
        "n_noise": n_noise,
        "total_tokens": len(valid_tokens),
        "clusters": cluster_info,
        "prep_stats": prep_stats,
        "quality": {
            "silhouette_score": sil_score,
            "calinski_harabasz": ch_score,
            "davies_bouldin": db_score,
        },
        "features_used": ["log1p(MCap)", "log1p(Vol24h)", "log1p(TVL)"],
    }
