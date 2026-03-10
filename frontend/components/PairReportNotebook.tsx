'use client';

/**
 * PairReportNotebook — Exports a complete .ipynb Jupyter Notebook
 * containing the full Pairs Trading analysis pipeline with real data.
 * Code cells are valid Python; output cells show the actual results.
 */

import { useCallback } from 'react';

// ─── Types (shared with PairReportPDF) ───
interface BacktestKpis {
  total_return_pct: number;
  sharpe_ratio: number;
  max_drawdown_pct: number;
  win_rate_pct: number;
  profit_factor: number | null;
  avg_win: number;
  avg_loss: number;
  final_equity: number;
  total_net_pnl: number;
}

interface PairResult {
  pair: string;
  verdict: string;
  n_observations: number;
  stationarity: Record<string, {
    adf: { statistic?: number; p_value: number; is_stationary: boolean; lags?: number; critical_values?: Record<string, number> };
    kpss: { statistic?: number; p_value: number | null; is_stationary: boolean | null };
  }>;
  cointegration: {
    coint_statistic?: number;
    coint_p_value: number;
    is_cointegrated: boolean;
    hedge_ratio: number;
    intercept?: number;
    r_squared: number;
    critical_values?: Record<string, number>;
    spread_stationarity: { adf: { p_value: number; is_stationary: boolean } };
  };
  half_life: {
    half_life: number | null;
    best_order: number | null;
    method: string;
    ic_table: { order: number; aic: number; bic: number }[];
    ljungbox?: { p_values: number[] } | null;
    residuals_white_noise?: boolean | null;
  } | null;
  zscore: {
    window: number;
    entry_threshold?: number;
    exit_threshold?: number;
    stop_threshold?: number;
    zscore: number[];
    rolling_mean: (number | null)[];
    signals: { idx: number; action: string; z: number; t?: number }[];
    total_signals: number;
  } | null;
  backtest?: {
    equity_curve: number[];
    timestamps: number[];
    trades: { entry_idx: number; exit_idx: number; direction: string; gross_pnl: number; costs: number; net_pnl: number }[];
    n_trades: number;
    kpis: BacktestKpis;
    params?: { fee_pct: number; slippage_pct: number; initial_capital: number };
  } | null;
  spread: number[];
  prices: Record<string, number[]>;
  timestamps: number[];
}

interface ReportParams {
  interval: string;
  limit: number;
  feePct: number;
  slippagePct: number;
}

// ─── Helpers ───
function fmtNum(n: number | null | undefined, d = 4): string {
  if (n == null || isNaN(n)) return 'N/A';
  return n.toFixed(d);
}

function fmtPct(n: number | null | undefined, d = 2): string {
  if (n == null || isNaN(n)) return 'N/A';
  return n.toFixed(d) + '%';
}

function nowStr(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

// ─── .ipynb Cell builders ───
type CellType = 'markdown' | 'code';

interface NotebookCell {
  cell_type: CellType;
  metadata: Record<string, unknown>;
  source: string[];
  outputs?: unknown[];
  execution_count?: number | null;
}

function mdCell(lines: string[]): NotebookCell {
  return {
    cell_type: 'markdown',
    metadata: {},
    source: lines.map((l, i) => i < lines.length - 1 ? l + '\n' : l),
  };
}

function codeCell(code: string[], outputs: string[] = [], execN: number | null = null, images: string[] = []): NotebookCell {
  const outs: unknown[] = [];

  if (outputs.length > 0) {
    outs.push({
      output_type: 'stream',
      name: 'stdout',
      text: outputs.map((l, i) => i < outputs.length - 1 ? l + '\n' : l),
    });
  }

  // matplotlib-style image outputs
  images.forEach(b64 => {
    outs.push({
      output_type: 'display_data',
      metadata: {},
      data: {
        'image/png': b64,
        'text/plain': ['<Figure>'],
      },
    });
  });

  return {
    cell_type: 'code',
    metadata: {},
    source: code.map((l, i) => i < code.length - 1 ? l + '\n' : l),
    outputs: outs,
    execution_count: execN,
  };
}

// Simple inline chart → base64 PNG via Canvas
function sparklineBase64(data: number[], w: number, h: number, color: string, hLines?: { y: number; color: string }[]): string {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx || data.length < 2) return '';

  // Dark background
  ctx.fillStyle = '#0a0a0a';
  ctx.fillRect(0, 0, w, h);

  // Grid
  ctx.strokeStyle = '#1a1a1a';
  ctx.lineWidth = 1;
  for (let i = 0; i < 5; i++) {
    const gy = (h / 5) * i;
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(w, gy);
    ctx.stroke();
  }

  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const pad = 20;

  // Horizontal reference lines
  if (hLines) {
    hLines.forEach(hl => {
      const ly = h - pad - ((hl.y - min) / range) * (h - 2 * pad);
      ctx.strokeStyle = hl.color;
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, ly);
      ctx.lineTo(w, ly);
      ctx.stroke();
    });
    ctx.setLineDash([]);
  }

  // Line
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  data.forEach((v, i) => {
    const x = (i / (data.length - 1)) * w;
    const y = h - pad - ((v - min) / range) * (h - 2 * pad);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // Labels
  ctx.fillStyle = '#787878';
  ctx.font = '11px monospace';
  ctx.fillText(max.toFixed(2), 4, 14);
  ctx.fillText(min.toFixed(2), 4, h - 4);

  return canvas.toDataURL('image/png').split(',')[1];
}

function dualLineBase64(prices: Record<string, number[]>, w: number, h: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const syms = Object.keys(prices);
  const colors = ['#ff8c00', '#00ff88', '#9945FF', '#00a3ff'];

  ctx.fillStyle = '#0a0a0a';
  ctx.fillRect(0, 0, w, h);

  // Grid
  ctx.strokeStyle = '#1a1a1a';
  ctx.lineWidth = 1;
  for (let i = 0; i < 5; i++) {
    const gy = (h / 5) * i;
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
  }

  const pad = 25;

  // Each series normalized to its own min-max
  syms.forEach((sym, si) => {
    const data = prices[sym];
    if (!data || data.length < 2) return;
    const min = Math.min(...data);
    const max = Math.max(...data);
    const range = max - min || 1;

    ctx.strokeStyle = colors[si % colors.length];
    ctx.lineWidth = 2;
    ctx.beginPath();
    data.forEach((v, i) => {
      const x = (i / (data.length - 1)) * w;
      const y = h - pad - ((v - min) / range) * (h - 2 * pad);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Price label
    const lastV = data[data.length - 1];
    const lastY = h - pad - ((lastV - min) / range) * (h - 2 * pad);
    ctx.fillStyle = colors[si % colors.length];
    ctx.font = 'bold 12px monospace';
    ctx.fillText(`${sym}: $${lastV.toFixed(4)}`, w - 160, lastY - 4);
  });

  // Legend
  ctx.font = 'bold 11px monospace';
  syms.forEach((sym, i) => {
    ctx.fillStyle = colors[i % colors.length];
    ctx.fillText(sym, 10 + i * 80, 16);
  });

  return canvas.toDataURL('image/png').split(',')[1];
}

function equityCurveBase64(equity: number[], w: number, h: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx || equity.length < 2) return '';

  ctx.fillStyle = '#0a0a0a';
  ctx.fillRect(0, 0, w, h);

  const min = Math.min(...equity);
  const max = Math.max(...equity);
  const range = max - min || 1;
  const pad = 20;

  // Grid
  ctx.strokeStyle = '#1a1a1a';
  ctx.lineWidth = 1;
  for (let i = 0; i < 5; i++) {
    const gy = (h / 5) * i;
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
  }

  // Fill
  ctx.fillStyle = 'rgba(0, 255, 136, 0.08)';
  ctx.beginPath();
  ctx.moveTo(0, h);
  equity.forEach((v, i) => {
    const x = (i / (equity.length - 1)) * w;
    const y = h - pad - ((v - min) / range) * (h - 2 * pad);
    ctx.lineTo(x, y);
  });
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  // Line
  ctx.strokeStyle = '#00ff88';
  ctx.lineWidth = 2;
  ctx.beginPath();
  equity.forEach((v, i) => {
    const x = (i / (equity.length - 1)) * w;
    const y = h - pad - ((v - min) / range) * (h - 2 * pad);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // Labels
  ctx.fillStyle = '#00ff88';
  ctx.font = 'bold 12px monospace';
  ctx.fillText(`$${max.toFixed(2)}`, 4, 14);
  ctx.fillText(`$${min.toFixed(2)}`, 4, h - 4);
  ctx.fillText(`Final: $${equity[equity.length - 1].toFixed(2)}`, w - 180, 14);

  return canvas.toDataURL('image/png').split(',')[1];
}


// ═══════════════════════════════════════════════════════
// MAIN: Generate .ipynb notebook
// ═══════════════════════════════════════════════════════
export function usePairReportNotebook() {
  const generate = useCallback((result: PairResult, params: ReportParams) => {
    const cells: NotebookCell[] = [];
    const isCointegrated = result.cointegration.is_cointegrated;
    const syms = Object.keys(result.prices);
    const symA = syms[0] || 'A';
    const symB = syms[1] || 'B';
    let execN = 1;

    // ════════════════════════════════════════════
    // Title
    // ════════════════════════════════════════════
    cells.push(mdCell([
      `# Pairs Trading Analysis — ${result.pair}`,
      '',
      `**Solana Ecosystem Pro Hub** | Generado: ${nowStr()}`,
      '',
      `| Parámetro | Valor |`,
      `|-----------|-------|`,
      `| Par | ${result.pair} |`,
      `| Intervalo | ${params.interval} |`,
      `| Observaciones | ${result.n_observations} |`,
      `| Fee | ${(params.feePct * 100).toFixed(2)}% |`,
      `| Slippage | ${(params.slippagePct * 100).toFixed(2)}% |`,
      `| Veredicto | **${result.verdict}** |`,
      '',
      '---',
      '',
      'Pipeline: `0. Clustering (DBSCAN)` → `1. Preprocessing` → `2. ADF/KPSS` → `3. Cointegration` → `4. Half-Life` → `5. Z-Score` → `6. Backtest`',
    ]));

    // ════════════════════════════════════════════
    // Cell 1: Imports
    // ════════════════════════════════════════════
    cells.push(mdCell([
      '## 1. Imports y Configuración',
    ]));

    cells.push(codeCell([
      'import numpy as np',
      'import pandas as pd',
      'import matplotlib.pyplot as plt',
      'from statsmodels.tsa.stattools import adfuller, kpss, coint',
      'from statsmodels.tsa.ar_model import AutoReg',
      'from statsmodels.stats.diagnostic import acorr_ljungbox',
      'from scipy import stats',
      '',
      '# Configuración',
      `pair        = "${result.pair}"`,
      `sym_a       = "${symA}"`,
      `sym_b       = "${symB}"`,
      `interval    = "${params.interval}"`,
      `n_candles   = ${params.limit}`,
      `fee_pct     = ${params.feePct}`,
      `slippage    = ${params.slippagePct}`,
      `alpha       = 0.05`,
      '',
      `print(f"Par: {pair}")`,
      `print(f"Intervalo: {interval} | Observaciones: ${result.n_observations}")`,
      `print(f"Fee: {fee_pct*100:.2f}% | Slippage: {slippage*100:.2f}%")`,
    ], [
      `Par: ${result.pair}`,
      `Intervalo: ${params.interval} | Observaciones: ${result.n_observations}`,
      `Fee: ${(params.feePct * 100).toFixed(2)}% | Slippage: ${(params.slippagePct * 100).toFixed(2)}%`,
    ], execN++));

    // ════════════════════════════════════════════
    // Cell 2: Load prices
    // ════════════════════════════════════════════
    cells.push(mdCell([
      '## 2. Carga de Datos de Precios',
      '',
      'Precios obtenidos de Binance API (OHLC close prices). Preprocesamiento: IQR outliers, forward-fill NaN.',
    ]));

    const pricesA = result.prices[symA] || [];
    const pricesB = result.prices[symB] || [];

    cells.push(codeCell([
      '# Precios reales del análisis (ya preprocesados)',
      `prices_a = np.array(${JSON.stringify(pricesA.slice(0, 10))}`,
      `    # ... ${pricesA.length} valores totales`,
      `)`,
      `prices_b = np.array(${JSON.stringify(pricesB.slice(0, 10))}`,
      `    # ... ${pricesB.length} valores totales`,
      `)`,
      '',
      `# En producción se carga con:`,
      `# from binance_client import get_klines`,
      `# prices_a = preprocess_prices(get_klines(sym_a, interval, n_candles))`,
      '',
      `print(f"{sym_a}: {len(prices_a)} obs, rango [{prices_a.min():.4f}, {prices_a.max():.4f}]")`,
      `print(f"{sym_b}: {len(prices_b)} obs, rango [{prices_b.min():.4f}, {prices_b.max():.4f}]")`,
    ], [
      `${symA}: ${pricesA.length} obs, rango [${pricesA.length > 0 ? Math.min(...pricesA).toFixed(4) : 'N/A'}, ${pricesA.length > 0 ? Math.max(...pricesA).toFixed(4) : 'N/A'}]`,
      `${symB}: ${pricesB.length} obs, rango [${pricesB.length > 0 ? Math.min(...pricesB).toFixed(4) : 'N/A'}, ${pricesB.length > 0 ? Math.max(...pricesB).toFixed(4) : 'N/A'}]`,
    ], execN++));

    // Price chart
    if (pricesA.length > 5) {
      cells.push(codeCell([
        '# Gráfica de precios (normalizadas para comparación visual)',
        'fig, ax1 = plt.subplots(figsize=(14, 5))',
        'ax1.set_facecolor("#0a0a0a")',
        'fig.patch.set_facecolor("#0a0a0a")',
        '',
        `ax1.plot(prices_a, color="#ff8c00", linewidth=1.5, label=f"{sym_a}")`,
        `ax1.set_ylabel(f"{sym_a} ($)", color="#ff8c00")`,
        `ax1.tick_params(axis="y", labelcolor="#ff8c00")`,
        '',
        'ax2 = ax1.twinx()  # Eje Y independiente para cada serie',
        `ax2.plot(prices_b, color="#00ff88", linewidth=1.5, label=f"{sym_b}")`,
        `ax2.set_ylabel(f"{sym_b} ($)", color="#00ff88")`,
        `ax2.tick_params(axis="y", labelcolor="#00ff88")`,
        '',
        `ax1.set_title(f"Series de Precios: {pair}", color="white", fontsize=14)`,
        'ax1.grid(True, alpha=0.15)',
        'fig.legend(loc="upper left", bbox_to_anchor=(0.1, 0.95))',
        'plt.tight_layout()',
        'plt.show()',
      ], [], execN++, [dualLineBase64(result.prices, 800, 300)]));
    }

    // ════════════════════════════════════════════
    // Cell 3: Stationarity
    // ════════════════════════════════════════════
    cells.push(mdCell([
      '## 3. Tests de Estacionariedad (ADF + KPSS)',
      '',
      '- **ADF** (Augmented Dickey-Fuller): $H_0$: raíz unitaria (no estacionaria). Si $p < 0.05$ → estacionaria.',
      '- **KPSS** (Kwiatkowski-Phillips-Schmidt-Shin): $H_0$: estacionaria. Si $p > 0.05$ → estacionaria.',
      '',
      'Series de precios I(1) son candidatas a cointegración.',
    ]));

    const statOutputs: string[] = [];
    Object.entries(result.stationarity).forEach(([sym, tests]) => {
      statOutputs.push(`═══ ${sym} ═══`);
      statOutputs.push(`ADF  statistic = ${fmtNum(tests.adf.statistic)}`);
      statOutputs.push(`ADF  p-value   = ${fmtNum(tests.adf.p_value, 6)}`);
      statOutputs.push(`ADF  lags      = ${tests.adf.lags ?? 'N/A'}`);
      if (tests.adf.critical_values) {
        const cv = tests.adf.critical_values;
        statOutputs.push(`ADF  critical  = 1%: ${fmtNum(cv['1%'])} | 5%: ${fmtNum(cv['5%'])} | 10%: ${fmtNum(cv['10%'])}`);
      }
      statOutputs.push(`ADF  resultado = ${tests.adf.is_stationary ? '✓ Estacionaria' : '✗ No estacionaria (I(1))'}`);
      statOutputs.push('');
      statOutputs.push(`KPSS statistic = ${fmtNum(tests.kpss.statistic)}`);
      statOutputs.push(`KPSS p-value   = ${tests.kpss.p_value != null ? fmtNum(tests.kpss.p_value, 6) : 'N/A'}`);
      const kpssLabel = tests.kpss.is_stationary === true ? '✓ Estacionaria' : tests.kpss.is_stationary === false ? '✗ No estacionaria' : '? N/A';
      statOutputs.push(`KPSS resultado = ${kpssLabel}`);
      statOutputs.push('');
    });

    cells.push(codeCell([
      `# ADF test → H0: raíz unitaria (no estacionaria)`,
      `# KPSS test → H0: estacionaria`,
      `for sym, prices in [("${symA}", prices_a), ("${symB}", prices_b)]:`,
      `    adf_stat, adf_p, adf_lags, _, adf_crit, _ = adfuller(prices, autolag="AIC")`,
      `    kpss_stat, kpss_p, kpss_lags, kpss_crit = kpss(prices, regression="c", nlags="auto")`,
      `    `,
      `    print(f"═══ {sym} ═══")`,
      `    print(f"ADF  statistic = {adf_stat:.4f}")`,
      `    print(f"ADF  p-value   = {adf_p:.6f}")`,
      `    print(f"ADF  lags      = {adf_lags}")`,
      `    print(f"ADF  critical  = 1%: {adf_crit['1%']:.4f} | 5%: {adf_crit['5%']:.4f} | 10%: {adf_crit['10%']:.4f}")`,
      `    print(f"ADF  resultado = {'✓ Estacionaria' if adf_p < 0.05 else '✗ No estacionaria (I(1))'}")`,
      `    print()`,
      `    print(f"KPSS statistic = {kpss_stat:.4f}")`,
      `    print(f"KPSS p-value   = {kpss_p:.6f}")`,
      `    print(f"KPSS resultado = {'✓ Estacionaria' if kpss_p > 0.05 else '✗ No estacionaria'}")`,
      `    print()`,
    ], statOutputs, execN++));

    // ════════════════════════════════════════════
    // Cell 4: Cointegration
    // ════════════════════════════════════════════
    cells.push(mdCell([
      '## 4. Cointegración — Test de Engle-Granger (1987)',
      '',
      'Dos pasos:',
      '1. **OLS**: $A_t = \\alpha + \\beta \\cdot B_t + \\varepsilon_t$',
      '2. **ADF** sobre los residuos $\\varepsilon_t$ (spread)',
      '',
      'Si los residuos son estacionarios → las series están cointegradas → el spread revierte a la media.',
    ]));

    const cointOut: string[] = [
      `═══ Cointegración Engle-Granger ═══`,
      `Estadístico t     = ${fmtNum(result.cointegration.coint_statistic)}`,
      `p-value           = ${fmtNum(result.cointegration.coint_p_value, 6)}`,
    ];
    if (result.cointegration.critical_values) {
      const cv = result.cointegration.critical_values;
      cointOut.push(`Valores críticos  = 1%: ${fmtNum(cv['1%'])} | 5%: ${fmtNum(cv['5%'])} | 10%: ${fmtNum(cv['10%'])}`);
    }
    cointOut.push(
      ``,
      `Hedge Ratio (β)   = ${fmtNum(result.cointegration.hedge_ratio, 6)}`,
      `Intercepto (α)    = ${fmtNum(result.cointegration.intercept, 6)}`,
      `R²                = ${fmtNum(result.cointegration.r_squared)}`,
      `Spread ADF p-val  = ${fmtNum(result.cointegration.spread_stationarity.adf.p_value, 6)}`,
      ``,
      isCointegrated
        ? '✓ COINTEGRADOS — el spread revierte a la media'
        : '✗ NO COINTEGRADOS — el spread NO revierte a la media → PIPELINE STOP',
    );

    cells.push(codeCell([
      `# Engle-Granger cointegration test`,
      `coint_t, coint_p, crit = coint(prices_a, prices_b)`,
      ``,
      `# OLS regression: A = alpha + beta * B`,
      `slope, intercept, r_value, p_value, std_err = stats.linregress(prices_b, prices_a)`,
      `spread = prices_a - (slope * prices_b + intercept)`,
      ``,
      `print("═══ Cointegración Engle-Granger ═══")`,
      `print(f"Estadístico t     = {coint_t:.4f}")`,
      `print(f"p-value           = {coint_p:.6f}")`,
      `print(f"Valores críticos  = 1%: {crit[0]:.4f} | 5%: {crit[1]:.4f} | 10%: {crit[2]:.4f}")`,
      `print()`,
      `print(f"Hedge Ratio (β)   = {slope:.6f}")`,
      `print(f"Intercepto (α)    = {intercept:.6f}")`,
      `print(f"R²                = {r_value**2:.4f}")`,
      ``,
      `# ADF sobre el spread`,
      `spread_adf_stat, spread_adf_p, *_ = adfuller(spread, autolag="AIC")`,
      `print(f"Spread ADF p-val  = {spread_adf_p:.6f}")`,
      `print()`,
      `is_cointegrated = coint_p < alpha`,
      `print("✓ COINTEGRADOS" if is_cointegrated else "✗ NO COINTEGRADOS → PIPELINE STOP")`,
    ], cointOut, execN++));

    // Spread chart
    if (result.spread && result.spread.length > 5) {
      cells.push(codeCell([
        '# Spread = A - β·B - α',
        'fig, ax = plt.subplots(figsize=(14, 4))',
        'ax.set_facecolor("#0a0a0a")',
        'fig.patch.set_facecolor("#0a0a0a")',
        'ax.plot(spread, color="#FF8C00", linewidth=1.2)',
        'ax.axhline(y=np.mean(spread), color="#555", linestyle="--", alpha=0.7, label="Media")',
        `ax.set_title("Spread: {pair}", color="white")`,
        'ax.grid(True, alpha=0.15)',
        'ax.legend()',
        'plt.tight_layout()',
        'plt.show()',
      ], [], execN++, [sparklineBase64(result.spread, 800, 240, '#FF8C00')]));
    }

    // ════════════════════════════════════════════
    // STOP if not cointegrated
    // ════════════════════════════════════════════
    if (!isCointegrated) {
      cells.push(mdCell([
        '## ⛔ PIPELINE STOP',
        '',
        '**No hay cointegración** ($p > 0.05$). El spread no revierte a la media.',
        '',
        'Sin cointegración no tiene sentido calcular:',
        '- Half-life del spread',
        '- Z-Score y señales de trading',
        '- Backtest',
        '',
        'El riesgo es de **divergencia permanente** y pérdidas ilimitadas.',
      ]));

      return downloadNotebook(cells, result.pair, params.interval);
    }

    // ════════════════════════════════════════════
    // Cell 5: Half-Life
    // ════════════════════════════════════════════
    if (result.half_life) {
      cells.push(mdCell([
        '## 5. Half-Life del Spread (Modelo AR)',
        '',
        'Selección de modelo $AR(p)$ por AIC, $p \\in \\{1, ..., 6\\}$.',
        '',
        '- **AR(1)**: $HL = -\\frac{\\ln 2}{\\ln \\phi_1}$',
        '- **AR(p)**: Función de impulso-respuesta → primer $t$ donde $|IR_t| \\leq 0.5$',
        '',
        'Diagnóstico: Ljung-Box sobre residuos (ruido blanco).',
      ]));

      const hlOut: string[] = [
        `═══ Half-Life ═══`,
        `AR óptimo   = AR(${result.half_life.best_order})`,
        `Método      = ${result.half_life.method}`,
        `Half-Life   = ${result.half_life.half_life != null ? result.half_life.half_life.toFixed(2) + ' períodos' : 'N/A'}`,
        '',
      ];

      if (result.half_life.ic_table && result.half_life.ic_table.length > 0) {
        hlOut.push('Tabla AIC/BIC:');
        result.half_life.ic_table.forEach(r => {
          const marker = r.order === result.half_life!.best_order ? '  ← mejor' : '';
          hlOut.push(`  AR(${r.order}): AIC=${r.aic}  BIC=${r.bic}${marker}`);
        });
        hlOut.push('');
      }

      if (result.half_life.residuals_white_noise != null) {
        hlOut.push(`Ljung-Box   = ${result.half_life.residuals_white_noise ? '✓ Ruido blanco' : '✗ Autocorrelación residual'}`);
      }

      cells.push(codeCell([
        `# Selección AR(p) por AIC`,
        `ic_table = []`,
        `fitted_models = {}`,
        `for p in range(1, 7):`,
        `    try:`,
        `        model = AutoReg(pd.Series(spread), lags=p, old_names=False).fit()`,
        `        ic_table.append({"order": p, "aic": round(model.aic, 2), "bic": round(model.bic, 2)})`,
        `        fitted_models[p] = model`,
        `    except Exception:`,
        `        continue`,
        ``,
        `ic_df = pd.DataFrame(ic_table)`,
        `best_order = int(ic_df.loc[ic_df["aic"].idxmin(), "order"])`,
        `best_model = fitted_models[best_order]`,
        ``,
        `# Half-life`,
        `if best_order == 1:`,
        `    phi = best_model.params.iloc[1]`,
        `    half_life = -np.log(2) / np.log(phi) if 0 < phi < 1 else None`,
        `else:`,
        `    # Impulse-response approach`,
        `    coeffs = best_model.params.values`,
        `    lag_coeffs = coeffs[1:1+best_order]`,
        `    ir = np.zeros(500); ir[0] = 1.0`,
        `    for t in range(1, 500):`,
        `        for j in range(1, best_order + 1):`,
        `            if t - j >= 0: ir[t] += lag_coeffs[j-1] * ir[t-j]`,
        `    idx = np.where(np.abs(ir[1:]) <= 0.5)[0]`,
        `    half_life = float(idx[0] + 1) if idx.size > 0 else None`,
        ``,
        `# Ljung-Box diagnostic`,
        `lb_df = acorr_ljungbox(best_model.resid, lags=range(1, 11), return_df=True)`,
        `residuals_ok = bool(lb_df["lb_pvalue"].min() > 0.05)`,
        ``,
        `print("═══ Half-Life ═══")`,
        `print(f"AR óptimo   = AR({best_order})")`,
        `print(f"Half-Life   = {half_life:.2f} períodos" if half_life else "Half-Life   = N/A")`,
        `print()`,
        `for _, row in ic_df.iterrows():`,
        `    marker = "  ← mejor" if row["order"] == best_order else ""`,
        `    print(f"  AR({int(row['order'])}): AIC={row['aic']}  BIC={row['bic']}{marker}")`,
        `print()`,
        `print(f"Ljung-Box   = {'✓ Ruido blanco' if residuals_ok else '✗ Autocorrelación residual'}")`,
      ], hlOut, execN++));
    }

    // ════════════════════════════════════════════
    // Cell 6: Z-Score & Signals
    // ════════════════════════════════════════════
    if (result.zscore) {
      const et = result.zscore.entry_threshold ?? 2.5;
      const xt = result.zscore.exit_threshold ?? 0.5;
      const st = result.zscore.stop_threshold ?? 4.0;

      cells.push(mdCell([
        '## 6. Z-Score & Señales de Trading',
        '',
        `Ventana rodante = $\\max(10,\\; 3.5 \\times HL) = ${result.zscore.window}$`,
        '',
        `| Señal | Condición |`,
        `|-------|-----------|`,
        `| LONG_SPREAD | $Z \\leq -${et}\\sigma$ |`,
        `| SHORT_SPREAD | $Z \\geq +${et}\\sigma$ |`,
        `| EXIT | $|Z| \\leq ${xt}\\sigma$ |`,
        `| STOP-LOSS | $|Z| \\geq ${st}\\sigma$ |`,
      ]));

      const longs = result.zscore.signals.filter(s => s.action === 'LONG_SPREAD').length;
      const shorts = result.zscore.signals.filter(s => s.action === 'SHORT_SPREAD').length;
      const exits = result.zscore.signals.filter(s => s.action === 'EXIT').length;

      const zOut: string[] = [
        `═══ Señales ═══`,
        `Ventana     = ${result.zscore.window}`,
        `Total       = ${result.zscore.total_signals}`,
        `LONG:  ${longs}  |  SHORT: ${shorts}  |  EXIT: ${exits}`,
        '',
      ];

      if (result.zscore.signals.length > 0) {
        zOut.push(`${'#'.padEnd(4)} ${'Candle'.padEnd(8)} ${'Acción'.padEnd(16)} Z-Score`);
        zOut.push('─'.repeat(44));
        result.zscore.signals.slice(0, 25).forEach((s, i) => {
          zOut.push(`${(i + 1).toString().padEnd(4)} ${s.idx.toString().padEnd(8)} ${s.action.padEnd(16)} ${s.z.toFixed(3)}`);
        });
        if (result.zscore.signals.length > 25) zOut.push(`... y ${result.zscore.signals.length - 25} señales más`);
      }

      cells.push(codeCell([
        `# Z-Score rolling`,
        `window = max(10, int(3.5 * half_life)) if half_life else 20`,
        `s = pd.Series(spread)`,
        `rolling_mean = s.rolling(window=window, min_periods=max(5, window//2)).mean()`,
        `rolling_std = s.rolling(window=window, min_periods=max(5, window//2)).std()`,
        `zscore = ((s - rolling_mean) / rolling_std.replace(0, np.nan)).fillna(0).clip(-10, 10)`,
        ``,
        `# Generación de señales`,
        `entry_z, exit_z, stop_z = ${et}, ${xt}, ${st}`,
        `signals = []`,
        `position = 0`,
        `for i in range(len(zscore)):`,
        `    z = zscore.iloc[i]`,
        `    if position == 0:`,
        `        if z >= entry_z:`,
        `            position = -1`,
        `            signals.append({"idx": i, "action": "SHORT_SPREAD", "z": round(z, 3)})`,
        `        elif z <= -entry_z:`,
        `            position = 1`,
        `            signals.append({"idx": i, "action": "LONG_SPREAD", "z": round(z, 3)})`,
        `    elif position != 0 and abs(z) <= exit_z:`,
        `        position = 0`,
        `        signals.append({"idx": i, "action": "EXIT", "z": round(z, 3)})`,
        ``,
        `print("═══ Señales ═══")`,
        `print(f"Ventana     = {window}")`,
        `print(f"Total       = {len(signals)}")`,
        `longs = sum(1 for s in signals if s['action'] == 'LONG_SPREAD')`,
        `shorts = sum(1 for s in signals if s['action'] == 'SHORT_SPREAD')`,
        `exits = sum(1 for s in signals if s['action'] == 'EXIT')`,
        `print(f"LONG:  {longs}  |  SHORT: {shorts}  |  EXIT: {exits}")`,
        `print()`,
        `for i, sig in enumerate(signals[:25]):`,
        `    print(f"{i+1:<4} {sig['idx']:<8} {sig['action']:<16} {sig['z']:.3f}")`,
      ], zOut, execN++));

      // Z-Score chart
      if (result.zscore.zscore.length > 5) {
        const hLines = [
          { y: et, color: '#FF4444' },
          { y: -et, color: '#FF4444' },
          { y: xt, color: '#00FF88' },
          { y: -xt, color: '#00FF88' },
        ];
        cells.push(codeCell([
          '# Gráfica Z-Score con umbrales',
          'fig, ax = plt.subplots(figsize=(14, 4))',
          'ax.set_facecolor("#0a0a0a")',
          'fig.patch.set_facecolor("#0a0a0a")',
          'ax.plot(zscore, color="#FF9500", linewidth=1.2)',
          `ax.axhline(y=${et}, color="red", linestyle="--", alpha=0.6, label="Entry ±${et}σ")`,
          `ax.axhline(y=-${et}, color="red", linestyle="--", alpha=0.6)`,
          `ax.axhline(y=${xt}, color="green", linestyle="--", alpha=0.4, label="Exit ±${xt}σ")`,
          `ax.axhline(y=-${xt}, color="green", linestyle="--", alpha=0.4)`,
          'ax.axhline(y=0, color="#555", linestyle="-", alpha=0.3)',
          `ax.set_title(f"Z-Score (w={window})", color="white")`,
          'ax.grid(True, alpha=0.15)',
          'ax.legend()',
          'plt.tight_layout()',
          'plt.show()',
        ], [], execN++, [sparklineBase64(result.zscore.zscore, 800, 240, '#FF9500', hLines)]));
      }
    }

    // ════════════════════════════════════════════
    // Cell 7: Backtest
    // ════════════════════════════════════════════
    if (result.backtest && result.backtest.equity_curve.length > 0) {
      const bt = result.backtest;
      const btP = bt.params || { fee_pct: params.feePct, slippage_pct: params.slippagePct, initial_capital: 10000 };

      cells.push(mdCell([
        '## 7. Backtest — Simulación de Trading',
        '',
        'Modelo de costes: 4 patas (open A, open B, close A, close B).',
        '',
        '$Cost = Nocional \\times 4 \\times (fee + slippage)$',
        '',
        `Capital inicial: $\\$${btP.initial_capital}$`,
      ]));

      const btOut: string[] = [
        '═══ Resultados del Backtest ═══',
        '',
        `Capital Inicial    = $${btP.initial_capital.toFixed(2)}`,
        `Capital Final      = $${bt.kpis.final_equity.toFixed(2)}`,
        `PnL Neto Total     = $${bt.kpis.total_net_pnl.toFixed(2)}`,
        '',
        `Total Return       = ${fmtPct(bt.kpis.total_return_pct)}`,
        `Sharpe Ratio       = ${bt.kpis.sharpe_ratio.toFixed(3)}`,
        `Max Drawdown       = ${fmtPct(bt.kpis.max_drawdown_pct)}`,
        `Win Rate           = ${fmtPct(bt.kpis.win_rate_pct, 0)}`,
        `Profit Factor      = ${bt.kpis.profit_factor != null ? bt.kpis.profit_factor.toFixed(2) : 'N/A'}`,
        `Avg Win            = $${bt.kpis.avg_win.toFixed(4)}`,
        `Avg Loss           = $${bt.kpis.avg_loss.toFixed(4)}`,
        `Trades             = ${bt.n_trades}`,
      ];

      cells.push(codeCell([
        `# Backtest`,
        `initial_capital = ${btP.initial_capital}`,
        `cost_per_leg = fee_pct + slippage`,
        `round_trip_cost = 4 * cost_per_leg`,
        ``,
        `equity = np.zeros(len(spread) + 1)`,
        `equity[0] = initial_capital`,
        `trades = []`,
        `position = 0`,
        ``,
        `for sig in signals:`,
        `    idx, action = sig["idx"], sig["action"]`,
        `    if action in ("LONG_SPREAD", "SHORT_SPREAD") and position == 0:`,
        `        position = 1 if action == "LONG_SPREAD" else -1`,
        `        entry_idx, entry_spread = idx, spread[idx]`,
        `        entry_pa, entry_pb = prices_a[idx], prices_b[idx]`,
        `    elif action == "EXIT" and position != 0:`,
        `        gross = (spread[idx] - entry_spread) * position`,
        `        notional = abs(entry_pa) + abs(slope * entry_pb)`,
        `        costs = notional * round_trip_cost`,
        `        net = gross - costs`,
        `        trades.append({"entry": entry_idx, "exit": idx, "dir": position, "net_pnl": net})`,
        `        position = 0`,
        ``,
        `# Equity curve`,
        `for i in range(len(equity)):`,
        `    eq = initial_capital + sum(t["net_pnl"] for t in trades if t["exit"] < i)`,
        `    equity[i] = eq`,
        ``,
        `# KPIs`,
        `final_equity = equity[-1]`,
        `total_return = (final_equity - initial_capital) / initial_capital * 100`,
        `wins = [t for t in trades if t["net_pnl"] > 0]`,
        `losses = [t for t in trades if t["net_pnl"] <= 0]`,
        `win_rate = len(wins) / len(trades) * 100 if trades else 0`,
        ``,
        `print("═══ Resultados del Backtest ═══")`,
        `print(f"Capital Inicial    = {initial_capital:.2f}")`,
        `print(f"Capital Final      = {final_equity:.2f}")`,
        `print(f"PnL Neto Total     = {final_equity - initial_capital:.2f}")`,
        `print(f"Total Return       = {total_return:.2f}%")`,
        `print(f"Win Rate           = {win_rate:.0f}%")`,
        `print(f"Trades             = {len(trades)}")`,
      ], btOut, execN++));

      // Equity curve chart
      if (bt.equity_curve.length > 5) {
        cells.push(codeCell([
          '# Equity Curve',
          'fig, ax = plt.subplots(figsize=(14, 5))',
          'ax.set_facecolor("#0a0a0a")',
          'fig.patch.set_facecolor("#0a0a0a")',
          'ax.fill_between(range(len(equity)), equity, alpha=0.08, color="#00ff88")',
          'ax.plot(equity, color="#00ff88", linewidth=2)',
          `ax.axhline(y=${btP.initial_capital}, color="#555", linestyle="--", alpha=0.5, label="Capital inicial")`,
          `ax.set_title(f"Equity Curve — {pair} | ${bt.n_trades} trades", color="white", fontsize=14)`,
          'ax.set_ylabel("Equity ($)", color="#00ff88")',
          'ax.grid(True, alpha=0.15)',
          'ax.legend()',
          'plt.tight_layout()',
          'plt.show()',
        ], [], execN++, [equityCurveBase64(bt.equity_curve, 800, 300)]));
      }

      // Trades table
      if (bt.trades.length > 0) {
        const tradesOut: string[] = [
          '═══ Detalle de Operaciones ═══',
          `${'#'.padEnd(4)} ${'Dir'.padEnd(7)} ${'Entry'.padEnd(7)} ${'Exit'.padEnd(7)} ${'Gross'.padEnd(10)} ${'Costs'.padEnd(10)} Net PnL`,
          '─'.repeat(55),
        ];
        bt.trades.slice(0, 20).forEach((t, i) => {
          tradesOut.push(`${(i + 1).toString().padEnd(4)} ${t.direction.padEnd(7)} ${t.entry_idx.toString().padEnd(7)} ${t.exit_idx.toString().padEnd(7)} ${t.gross_pnl.toFixed(4).padEnd(10)} ${t.costs.toFixed(4).padEnd(10)} ${t.net_pnl.toFixed(4)}`);
        });
        if (bt.trades.length > 20) tradesOut.push(`... y ${bt.trades.length - 20} trades más`);

        cells.push(codeCell([
          '# Tabla de trades',
          'print("═══ Detalle de Operaciones ═══")',
          'print(f"{\'#\':<4} {\'Dir\':<7} {\'Entry\':<7} {\'Exit\':<7} {\'Gross\':<10} {\'Costs\':<10} Net PnL")',
          'print("─" * 55)',
          'for i, t in enumerate(trades[:20]):',
          '    d = "LONG" if t["dir"] == 1 else "SHORT"',
          '    print(f"{i+1:<4} {d:<7} {t[\'entry\']:<7} {t[\'exit\']:<7} {t[\'net_pnl\']:.4f}")',
        ], tradesOut, execN++));
      }
    }

    // ════════════════════════════════════════════
    // Conclusion
    // ════════════════════════════════════════════
    const concLines = [
      '## 8. Conclusión',
      '',
      `| Métrica | Valor |`,
      `|---------|-------|`,
      `| Par | ${result.pair} |`,
      `| Veredicto | **${result.verdict}** |`,
      `| Observaciones | ${result.n_observations} |`,
      `| Cointegración p | ${fmtNum(result.cointegration.coint_p_value, 6)} |`,
      `| Hedge Ratio (β) | ${fmtNum(result.cointegration.hedge_ratio, 6)} |`,
      `| R² | ${fmtNum(result.cointegration.r_squared)} |`,
    ];

    if (isCointegrated) {
      if (result.half_life) {
        concLines.push(`| Half-Life | ${result.half_life.half_life?.toFixed(2) ?? 'N/A'} períodos |`);
        concLines.push(`| Modelo AR | AR(${result.half_life.best_order}) |`);
      }
      if (result.backtest) {
        concLines.push(`| Total Return | ${fmtPct(result.backtest.kpis.total_return_pct)} |`);
        concLines.push(`| Sharpe Ratio | ${result.backtest.kpis.sharpe_ratio.toFixed(3)} |`);
        concLines.push(`| Max Drawdown | ${fmtPct(result.backtest.kpis.max_drawdown_pct)} |`);
        concLines.push(`| Win Rate | ${fmtPct(result.backtest.kpis.win_rate_pct, 0)} |`);
        concLines.push(`| Profit Factor | ${result.backtest.kpis.profit_factor?.toFixed(2) ?? 'N/A'} |`);
        concLines.push(`| PnL Neto | $${result.backtest.kpis.total_net_pnl.toFixed(2)} |`);
      }
    }

    concLines.push('', '---', '', `*Generado por Solana Ecosystem Pro Hub — ${nowStr()}*`);
    cells.push(mdCell(concLines));

    downloadNotebook(cells, result.pair, params.interval);
  }, []);

  return generate;
}

// ═══════════════════════════════════════════════════
// Build and download .ipynb
// ═══════════════════════════════════════════════════
function downloadNotebook(cells: NotebookCell[], pair: string, interval: string) {
  const notebook = {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: {
      kernelspec: {
        display_name: 'Python 3',
        language: 'python',
        name: 'python3',
      },
      language_info: {
        name: 'python',
        version: '3.11.0',
        mimetype: 'text/x-python',
        file_extension: '.py',
        codemirror_mode: { name: 'ipython', version: 3 },
        nbconvert_exporter: 'python',
        pygments_lexer: 'ipython3',
      },
    },
    cells,
  };

  const json = JSON.stringify(notebook, null, 1);
  const blob = new Blob([json], { type: 'application/x-ipynb+json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `PairsAnalysis_${pair.replace('/', '-')}_${interval}.ipynb`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ═══════════════════════════════════════════════════
// Button component
// ═══════════════════════════════════════════════════
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default function NotebookExportButton({ result, params }: { result: any; params: ReportParams }) {
  const generateNotebook = usePairReportNotebook();

  return (
    <button
      onClick={() => generateNotebook(result as PairResult, params)}
      className="flex items-center gap-2 bg-[#1a1a2e] text-white px-5 py-2.5 text-xs font-bold hover:bg-[#2a2a4e] transition border border-[#333] hover:border-[#ff9500]/50"
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 3v4a1 1 0 0 0 1 1h4" />
        <path d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2z" />
        <path d="M12 11v6" />
        <path d="M9.5 13.5 12 11l2.5 2.5" />
      </svg>
      EXPORTAR .IPYNB
    </button>
  );
}
