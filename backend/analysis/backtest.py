"""
Backtesting Engine for Pairs Trading
Implements DOCUMENTO GUIA Section 8:
  - Signal-based trade simulation
  - Equity curve
  - KPIs: Sharpe, Max Drawdown, Win Rate, Total Return, Profit Factor
  - Transaction costs & slippage
"""

import numpy as np
from typing import List, Dict, Any


def run_backtest(
    signals: List[Dict],
    spread: np.ndarray,
    prices_a: np.ndarray,
    prices_b: np.ndarray,
    hedge_ratio: float,
    timestamps: List[int],
    fee_pct: float = 0.001,
    slippage_pct: float = 0.001,
    initial_capital: float = 10000.0,
) -> Dict[str, Any]:
    """
    Simulate PnL from z-score signals.
    LONG_SPREAD = long A, short B (expect spread to rise)
    SHORT_SPREAD = short A, long B (expect spread to fall)
    """
    if not signals or len(spread) < 2:
        return _empty_backtest_result()

    n = len(spread)
    equity = np.zeros(n + 1)
    equity[0] = initial_capital
    trades: List[Dict] = []
    position = 0  # 0=flat, 1=long, -1=short
    entry_idx = 0
    entry_spread = 0.0
    entry_price_a = 0.0
    entry_price_b = 0.0

    cost_per_leg = fee_pct + slippage_pct
    round_trip_cost = 4 * cost_per_leg  # 4 legs: open A, open B, close A, close B

    for sig in signals:
        idx = sig["idx"]
        action = sig["action"]
        z = sig.get("z", 0)

        if action == "LONG_SPREAD":
            if position == 0:
                position = 1
                entry_idx = idx
                entry_spread = spread[idx]
                entry_price_a = prices_a[idx]
                entry_price_b = prices_b[idx]
        elif action == "SHORT_SPREAD":
            if position == 0:
                position = -1
                entry_idx = idx
                entry_spread = spread[idx]
                entry_price_a = prices_a[idx]
                entry_price_b = prices_b[idx]
        elif action == "EXIT" and position != 0:
            exit_spread = spread[idx]
            exit_price_a = prices_a[idx]
            exit_price_b = prices_b[idx]

            if position == 1:  # Long spread: profit when spread rises
                gross_pnl = (exit_spread - entry_spread)
            else:  # Short spread: profit when spread falls
                gross_pnl = (entry_spread - exit_spread)

            notional = abs(entry_price_a) + abs(hedge_ratio * entry_price_b)
            costs = notional * round_trip_cost
            net_pnl = gross_pnl - costs

            trades.append({
                "entry_idx": entry_idx,
                "exit_idx": idx,
                "entry_t": timestamps[entry_idx] if entry_idx < len(timestamps) else 0,
                "exit_t": timestamps[idx] if idx < len(timestamps) else 0,
                "direction": "LONG" if position == 1 else "SHORT",
                "gross_pnl": round(float(gross_pnl), 4),
                "costs": round(float(costs), 4),
                "net_pnl": round(float(net_pnl), 4),
                "z_entry": round(z, 3),
            })
            position = 0

    # Force-close any open position at end of data (realize PnL)
    if position != 0 and n > 0:
        exit_idx = n - 1
        exit_spread = spread[exit_idx]
        exit_price_a = prices_a[exit_idx]
        exit_price_b = prices_b[exit_idx]
        if position == 1:
            gross_pnl = exit_spread - entry_spread
        else:
            gross_pnl = entry_spread - exit_spread
        notional = abs(entry_price_a) + abs(hedge_ratio * entry_price_b)
        costs = notional * round_trip_cost
        net_pnl = gross_pnl - costs
        trades.append({
            "entry_idx": entry_idx,
            "exit_idx": exit_idx,
            "entry_t": timestamps[entry_idx] if entry_idx < len(timestamps) else 0,
            "exit_t": timestamps[exit_idx] if exit_idx < len(timestamps) else 0,
            "direction": "LONG" if position == 1 else "SHORT",
            "gross_pnl": round(float(gross_pnl), 4),
            "costs": round(float(costs), 4),
            "net_pnl": round(float(net_pnl), 4),
            "z_entry": 0.0,
        })
        position = 0

    # Build equity curve equity[i] = initial + sum of PnL from trades closed before i
    for i in range(n + 1):
        completed_pnl = sum(t["net_pnl"] for t in trades if t["exit_idx"] < i)
        equity[i] = initial_capital + completed_pnl

    # KPIs
    returns = np.diff(equity) / np.maximum(equity[:-1], 1e-8)
    returns = returns[returns != 0]

    total_return_pct = (equity[-1] - initial_capital) / initial_capital * 100 if initial_capital > 0 else 0
    n_trades = len(trades)
    wins = [t for t in trades if t["net_pnl"] > 0]
    win_rate = len(wins) / n_trades * 100 if n_trades > 0 else 0
    avg_win = np.mean([t["net_pnl"] for t in wins]) if wins else 0
    losses = [t for t in trades if t["net_pnl"] <= 0]
    avg_loss = np.mean([t["net_pnl"] for t in losses]) if losses else 0
    loss_sum = sum(t["net_pnl"] for t in losses)
    win_sum = sum(t["net_pnl"] for t in wins)
    profit_factor = abs(win_sum / loss_sum) if losses and loss_sum != 0 else (None if not wins else 999.99)

    # Max Drawdown
    peak = np.maximum.accumulate(equity)
    drawdown = (equity - peak) / np.maximum(peak, 1e-8) * 100
    max_drawdown_pct = float(np.min(drawdown)) if len(drawdown) > 0 else 0

    # Sharpe (annualized, assuming daily data; if 1h then 24*365 periods/year)
    sharpe = 0.0
    if len(returns) > 1 and np.std(returns) > 1e-10:
        sharpe = float(np.mean(returns) / np.std(returns) * np.sqrt(252))

    ts_padded = list(timestamps)
    while len(ts_padded) < len(equity):
        ts_padded.append(ts_padded[-1] if ts_padded else 0)

    return {
        "equity_curve": [round(float(e), 2) for e in equity.tolist()],
        "timestamps": ts_padded[: len(equity)],
        "trades": trades,
        "n_trades": n_trades,
        "kpis": {
            "total_return_pct": round(total_return_pct, 2),
            "sharpe_ratio": round(sharpe, 3),
            "max_drawdown_pct": round(max_drawdown_pct, 2),
            "win_rate_pct": round(win_rate, 1),
            "profit_factor": round(profit_factor, 2) if profit_factor is not None else None,
            "avg_win": round(avg_win, 4),
            "avg_loss": round(avg_loss, 4),
            "final_equity": round(float(equity[-1]), 2),
            "total_net_pnl": round(sum(t["net_pnl"] for t in trades), 2),
        },
        "params": {
            "fee_pct": fee_pct,
            "slippage_pct": slippage_pct,
            "initial_capital": initial_capital,
        },
    }


def _empty_backtest_result() -> Dict[str, Any]:
    return {
        "equity_curve": [],
        "timestamps": [],
        "trades": [],
        "n_trades": 0,
        "kpis": {
            "total_return_pct": 0,
            "sharpe_ratio": 0,
            "max_drawdown_pct": 0,
            "win_rate_pct": 0,
            "profit_factor": None,
            "avg_win": 0,
            "avg_loss": 0,
            "final_equity": 10000,
            "total_net_pnl": 0,
        },
        "params": {"fee_pct": 0.001, "slippage_pct": 0.001, "initial_capital": 10000},
    }
