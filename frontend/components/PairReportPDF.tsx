'use client';

/**
 * PairReportPDF — Bloomberg dark-theme PDF report for Pairs Trading analysis.
 * Uses jsPDF (client-side). All charts use dark backgrounds with normalized data.
 */

import { useCallback } from 'react';

// ─── PairResult typing ───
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

export interface PairResult {
  pair: string;
  verdict: string;
  n_observations: number;
  stationarity: Record<string, { adf: { statistic?: number; p_value: number; is_stationary: boolean; lags?: number; critical_values?: Record<string, number> }; kpss: { statistic?: number; p_value: number | null; is_stationary: boolean | null } }>;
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
  zscore: { window: number; entry_threshold?: number; exit_threshold?: number; stop_threshold?: number; zscore: number[]; rolling_mean: (number | null)[]; signals: { idx: number; action: string; z: number; t?: number }[]; total_signals: number } | null;
  backtest?: { equity_curve: number[]; timestamps: number[]; trades: { entry_idx: number; exit_idx: number; direction: string; gross_pnl: number; costs: number; net_pnl: number }[]; n_trades: number; kpis: BacktestKpis; params?: { fee_pct: number; slippage_pct: number; initial_capital: number } } | null;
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

// ─── Dark Bloomberg palette ───
const BG = [10, 10, 10] as const;       // #0A0A0A
const CARD_BG = [18, 18, 18] as const;  // #121212
const BORDER = [40, 40, 40] as const;   // #282828
const CODE_BG = [22, 22, 30] as const;  // #16161E
const TEXT = [230, 230, 230] as const;   // #E6E6E6
const MUTED = [120, 120, 120] as const; // #787878
const GREEN = [0, 255, 136] as const;   // #00FF88
const RED = [255, 68, 68] as const;     // #FF4444
const ORANGE = [255, 149, 0] as const;  // #FF9500
const GOLD = [184, 134, 11] as const;   // #B8860B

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
  return new Date().toLocaleString('es-ES', { dateStyle: 'long', timeStyle: 'short' });
}

// ─── Dark chart: sparkline / spread / zscore ───
function drawDarkSparkline(data: number[], width: number, height: number, color: string, fillColor?: string, hLines?: { y: number; color: string; dash?: boolean }[]): string {
  const canvas = document.createElement('canvas');
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2);

  // Dark background
  ctx.fillStyle = '#0A0A0A';
  ctx.fillRect(0, 0, width, height);

  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const padL = 40, padR = 8, padT = 8, padB = 8;
  const w = width - padL - padR;
  const h = height - padT - padB;

  // Grid lines
  ctx.strokeStyle = '#1A1A1A';
  ctx.lineWidth = 0.5;
  for (let i = 0; i <= 4; i++) {
    const gy = padT + (h / 4) * i;
    ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(width - padR, gy); ctx.stroke();
    // Y-axis labels
    ctx.fillStyle = '#555555';
    ctx.font = '8px monospace';
    const val = max - (range / 4) * i;
    ctx.textAlign = 'right';
    ctx.fillText(val.toFixed(val > 100 ? 0 : 2), padL - 3, gy + 3);
  }
  ctx.textAlign = 'left';

  // Horizontal reference lines (for zscore thresholds)
  if (hLines) {
    hLines.forEach(hl => {
      if (hl.y >= min && hl.y <= max) {
        const hy = padT + h - ((hl.y - min) / range) * h;
        ctx.beginPath();
        ctx.moveTo(padL, hy);
        ctx.lineTo(width - padR, hy);
        ctx.strokeStyle = hl.color;
        ctx.lineWidth = 0.8;
        if (hl.dash) ctx.setLineDash([4, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    });
  }

  // Zero line
  if (min < 0 && max > 0) {
    const zeroY = padT + h - ((0 - min) / range) * h;
    ctx.beginPath();
    ctx.moveTo(padL, zeroY);
    ctx.lineTo(width - padR, zeroY);
    ctx.strokeStyle = '#444444';
    ctx.lineWidth = 0.8;
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const points = data.map((v, i) => ({
    x: padL + (i / (data.length - 1)) * w,
    y: padT + h - ((v - min) / range) * h,
  }));

  // Fill area
  if (fillColor) {
    ctx.beginPath();
    ctx.moveTo(points[0].x, padT + h);
    points.forEach(p => ctx.lineTo(p.x, p.y));
    ctx.lineTo(points[points.length - 1].x, padT + h);
    ctx.closePath();
    ctx.fillStyle = fillColor;
    ctx.fill();
  }

  // Line
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Last value label
  const last = data[data.length - 1];
  const lastP = points[points.length - 1];
  ctx.fillStyle = color;
  ctx.font = 'bold 9px monospace';
  ctx.fillText(last.toFixed(last > 100 ? 2 : 4), lastP.x - 45, lastP.y - 5);

  return canvas.toDataURL('image/png');
}

// ─── Dark equity curve ───
function drawDarkEquityCurve(equity: number[], width: number, height: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2);

  ctx.fillStyle = '#0A0A0A';
  ctx.fillRect(0, 0, width, height);

  const min = Math.min(...equity);
  const max = Math.max(...equity);
  const range = max - min || 1;
  const padL = 42, padR = 8, padT = 10, padB = 10;
  const w = width - padL - padR;
  const h = height - padT - padB;

  // Grid
  ctx.strokeStyle = '#1A1A1A';
  ctx.lineWidth = 0.5;
  for (let i = 0; i <= 4; i++) {
    const gy = padT + (h / 4) * i;
    ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(width - padR, gy); ctx.stroke();
    ctx.fillStyle = '#555555';
    ctx.font = '8px monospace';
    const val = max - (range / 4) * i;
    ctx.textAlign = 'right';
    ctx.fillText('$' + val.toFixed(0), padL - 3, gy + 3);
  }
  ctx.textAlign = 'left';

  const points = equity.map((v, i) => ({
    x: padL + (i / (equity.length - 1)) * w,
    y: padT + h - ((v - min) / range) * h,
  }));

  // Fill gradient
  ctx.beginPath();
  ctx.moveTo(points[0].x, padT + h);
  points.forEach(p => ctx.lineTo(p.x, p.y));
  ctx.lineTo(points[points.length - 1].x, padT + h);
  ctx.closePath();
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, 'rgba(0, 255, 136, 0.20)');
  grad.addColorStop(1, 'rgba(0, 255, 136, 0.01)');
  ctx.fillStyle = grad;
  ctx.fill();

  // Line
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.strokeStyle = '#00FF88';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Start/End labels
  ctx.fillStyle = '#00FF88';
  ctx.font = 'bold 9px monospace';
  ctx.fillText('$' + equity[0].toFixed(0), points[0].x + 3, points[0].y - 5);
  const endLabel = '$' + equity[equity.length - 1].toFixed(0);
  ctx.fillText(endLabel, points[points.length - 1].x - ctx.measureText(endLabel).width - 2, points[points.length - 1].y - 5);

  return canvas.toDataURL('image/png');
}

// ─── Dark normalized two-price chart (each series 0-100% of its own range) ───
function drawDarkPriceChart(pricesMap: Record<string, number[]>, width: number, height: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2);

  ctx.fillStyle = '#0A0A0A';
  ctx.fillRect(0, 0, width, height);

  const colors = ['#FF8C00', '#00FF88'];
  const padL = 8, padR = 55, padT = 18, padB = 8;
  const w = width - padL - padR;
  const h = height - padT - padB;
  const entries = Object.entries(pricesMap);

  // Grid
  ctx.strokeStyle = '#1A1A1A';
  ctx.lineWidth = 0.5;
  for (let i = 0; i <= 4; i++) {
    const gy = padT + (h / 4) * i;
    ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(width - padR, gy); ctx.stroke();
  }

  entries.forEach(([sym, prices], idx) => {
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    const range = max - min || 1;
    const points = prices.map((v, i) => ({
      x: padL + (i / (prices.length - 1)) * w,
      y: padT + h - ((v - min) / range) * h,
    }));

    ctx.beginPath();
    points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.strokeStyle = colors[idx % 2];
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Legend top-left
    ctx.fillStyle = colors[idx % 2];
    ctx.font = 'bold 10px monospace';
    ctx.fillText(sym, padL + 5 + idx * 65, padT - 4);

    // Current price label on right edge
    const lastPrice = prices[prices.length - 1];
    const lastY = points[points.length - 1].y;
    ctx.fillStyle = colors[idx % 2];
    ctx.font = 'bold 8px monospace';
    // Price tag box
    const tag = '$' + (lastPrice >= 1 ? lastPrice.toFixed(2) : lastPrice.toFixed(4));
    const tagW = ctx.measureText(tag).width + 8;
    ctx.fillStyle = colors[idx % 2];
    ctx.fillRect(width - padR + 3, lastY - 5, tagW, 11);
    ctx.fillStyle = '#0A0A0A';
    ctx.fillText(tag, width - padR + 7, lastY + 3);
  });

  return canvas.toDataURL('image/png');
}

// ─── PDF Generator (Bloomberg dark theme) ───
export function usePairReportPDF() {
  const generate = useCallback(async (result: PairResult, params: ReportParams) => {
    const jsPDFModule = await import('jspdf');
    const jsPDF = jsPDFModule.default || jsPDFModule.jsPDF;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pw = 210;
    const ph = 297;
    const mx = 14;
    const cw = pw - mx * 2;
    let y = 0;

    const isCointegrated = result.cointegration.is_cointegrated;

    // ─── Dark page background ───
    function paintPageBg() {
      doc.setFillColor(BG[0], BG[1], BG[2]);
      doc.rect(0, 0, pw, ph, 'F');
    }
    paintPageBg();

    function ensureSpace(needed: number) {
      if (y + needed > ph - 15) {
        doc.addPage();
        paintPageBg();
        y = 15;
      }
    }

    // ═══ HEADER BAR ═══
    doc.setFillColor(15, 15, 25);
    doc.rect(0, 0, pw, 34, 'F');
    // Top line accent
    doc.setFillColor(GREEN[0], GREEN[1], GREEN[2]);
    doc.rect(0, 0, pw, 1, 'F');

    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.setFontSize(6.5);
    doc.setFont('helvetica', 'normal');
    doc.text('SOLANA ECOSYSTEM PRO HUB — PAIRS TRADING REPORT', mx, 9);
    doc.text(nowStr().toUpperCase(), pw - mx, 9, { align: 'right' });

    doc.setTextColor(TEXT[0], TEXT[1], TEXT[2]);
    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.text(`${result.pair}`, mx, 21);

    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    const vc = isCointegrated ? GREEN : RED;
    doc.setTextColor(vc[0], vc[1], vc[2]);
    doc.text(result.verdict, mx, 28);

    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.setFontSize(7);
    doc.setFont('helvetica', 'normal');
    doc.text(`${params.interval.toUpperCase()} | ${result.n_observations} obs | Fee ${(params.feePct * 100).toFixed(2)}% | Slip ${(params.slippagePct * 100).toFixed(2)}%`, pw - mx, 28, { align: 'right' });

    y = 40;

    // ─── Section header (notebook cell style) ───
    function sectionHeader(title: string, cellNum: number, cellType: string) {
      ensureSpace(14);
      doc.setFillColor(CODE_BG[0], CODE_BG[1], CODE_BG[2]);
      doc.setDrawColor(BORDER[0], BORDER[1], BORDER[2]);
      doc.roundedRect(mx, y, cw, 7.5, 1, 1, 'FD');
      doc.setFontSize(6.5);
      doc.setFont('courier', 'bold');
      doc.setTextColor(GREEN[0], GREEN[1], GREEN[2]);
      doc.text(`In [${cellNum}]:`, mx + 3, y + 5);
      doc.setFont('courier', 'normal');
      doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
      doc.text(cellType, mx + 22, y + 5);
      y += 11;
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(GOLD[0], GOLD[1], GOLD[2]);
      doc.setFontSize(10);
      doc.text(title, mx, y);
      y += 6;
    }

    // ─── Code block (dark) ───
    function codeBlock(lines: string[]) {
      const lineH = 4;
      const blockH = lines.length * lineH + 6;
      ensureSpace(blockH + 2);
      doc.setFillColor(CODE_BG[0], CODE_BG[1], CODE_BG[2]);
      doc.setDrawColor(BORDER[0], BORDER[1], BORDER[2]);
      doc.roundedRect(mx, y, cw, blockH, 1.5, 1.5, 'FD');
      doc.setFont('courier', 'normal');
      doc.setFontSize(6.5);
      lines.forEach((line, i) => {
        // Color keywords
        if (line.startsWith('#') || line.startsWith('  #')) {
          doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
        } else if (line.includes('=') || line.startsWith('from ') || line.startsWith('import ')) {
          doc.setTextColor(GREEN[0], GREEN[1], GREEN[2]);
        } else {
          doc.setTextColor(TEXT[0], TEXT[1], TEXT[2]);
        }
        doc.text(line, mx + 4, y + 4 + i * lineH + 2.5);
      });
      y += blockH + 3;
    }

    // ─── Output block (dark) ───
    function outputBlock(lines: string[]) {
      const lineH = 3.8;
      const blockH = lines.length * lineH + 6;
      ensureSpace(blockH + 2);
      doc.setFillColor(CARD_BG[0], CARD_BG[1], CARD_BG[2]);
      doc.setDrawColor(BORDER[0], BORDER[1], BORDER[2]);
      doc.roundedRect(mx, y, cw, blockH, 1.5, 1.5, 'FD');
      doc.setFont('courier', 'normal');
      doc.setFontSize(6.5);
      lines.forEach((line, i) => {
        if (line.includes('✓')) doc.setTextColor(GREEN[0], GREEN[1], GREEN[2]);
        else if (line.includes('✗')) doc.setTextColor(RED[0], RED[1], RED[2]);
        else if (line.startsWith('──') || line.startsWith('══')) doc.setTextColor(GOLD[0], GOLD[1], GOLD[2]);
        else doc.setTextColor(TEXT[0], TEXT[1], TEXT[2]);
        doc.text(line, mx + 4, y + 4 + i * lineH + 2);
      });
      y += blockH + 3;
    }

    // ─── KPI card row (dark) ───
    function kpiRow(items: { label: string; value: string; good?: boolean }[]) {
      const cardW = cw / items.length - 2;
      const cardH = 14;
      ensureSpace(cardH + 4);
      items.forEach((item, i) => {
        const cx = mx + i * (cardW + 2);
        doc.setFillColor(CARD_BG[0], CARD_BG[1], CARD_BG[2]);
        doc.setDrawColor(BORDER[0], BORDER[1], BORDER[2]);
        doc.roundedRect(cx, y, cardW, cardH, 1, 1, 'FD');
        doc.setFontSize(5.5);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
        doc.text(item.label.toUpperCase(), cx + 3, y + 5);
        doc.setFontSize(9);
        doc.setFont('helvetica', 'bold');
        if (item.good === true) doc.setTextColor(GREEN[0], GREEN[1], GREEN[2]);
        else if (item.good === false) doc.setTextColor(RED[0], RED[1], RED[2]);
        else doc.setTextColor(TEXT[0], TEXT[1], TEXT[2]);
        doc.text(item.value, cx + 3, y + 11.5);
      });
      y += cardH + 4;
    }

    // ─── Chart image helper ───
    function addChart(dataUrl: string, w: number, h: number, caption: string) {
      ensureSpace(h + 14);
      const imgX = mx + (cw - w) / 2;
      doc.setDrawColor(BORDER[0], BORDER[1], BORDER[2]);
      doc.setFillColor(BG[0], BG[1], BG[2]);
      doc.roundedRect(imgX - 2, y - 1, w + 4, h + 2, 1, 1, 'FD');
      doc.addImage(dataUrl, 'PNG', imgX, y, w, h);
      y += h + 3;
      doc.setFontSize(6.5);
      doc.setFont('helvetica', 'italic');
      doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
      doc.text(caption, pw / 2, y, { align: 'center' });
      y += 5;
    }

    let cellN = 1;

    // ═══════════════════════════════════════
    // CELL 1: Parámetros
    // ═══════════════════════════════════════
    sectionHeader('1. Parámetros del Análisis', cellN++, 'CONFIG');
    codeBlock([
      `# Configuración del Pairs Trading Analysis`,
      `pair        = "${result.pair}"`,
      `interval    = "${params.interval}"`,
      `n_candles   = ${params.limit}`,
      `fee_pct     = ${params.feePct}    # ${(params.feePct * 100).toFixed(2)}%`,
      `slippage    = ${params.slippagePct}    # ${(params.slippagePct * 100).toFixed(2)}%`,
      `alpha       = 0.05       # nivel de significancia`,
    ]);

    // ═══════════════════════════════════════
    // CELL 2: Estacionariedad
    // ═══════════════════════════════════════
    sectionHeader('2. Tests de Estacionariedad (ADF + KPSS)', cellN++, 'STATIONARITY');

    codeBlock([
      `# ADF  → H0: raíz unitaria (no estacionaria)`,
      `# KPSS → H0: estacionaria`,
      `from statsmodels.tsa.stattools import adfuller, kpss`,
      `for sym in [sym_a, sym_b]:`,
      `    adf_stat, adf_p, *_ = adfuller(prices[sym])`,
      `    kpss_stat, kpss_p, *_ = kpss(prices[sym])`,
    ]);

    const statLines: string[] = ['── Resultados Estacionariedad ──'];
    Object.entries(result.stationarity).forEach(([sym, tests]) => {
      statLines.push(`${sym}:`);
      statLines.push(`  ADF  p-value = ${fmtNum(tests.adf.p_value, 6)}  ${tests.adf.is_stationary ? '✓ Estacionaria' : '✗ No estacionaria (I(1))'}`);
      const kpssLabel = tests.kpss.is_stationary === true ? '✓ Estacionaria' : tests.kpss.is_stationary === false ? '✗ No estacionaria' : '? N/A';
      statLines.push(`  KPSS p-value = ${tests.kpss.p_value != null ? fmtNum(tests.kpss.p_value, 6) : 'N/A'}  ${kpssLabel}`);
    });
    outputBlock(statLines);

    // ═══════════════════════════════════════
    // CELL 3: Cointegración
    // ═══════════════════════════════════════
    sectionHeader('3. Cointegración — Engle-Granger', cellN++, 'COINTEGRATION');

    codeBlock([
      `# Engle-Granger (1987) — 2 pasos:`,
      `#   1) OLS: A_t = alpha + beta * B_t + eps_t`,
      `#   2) ADF sobre los residuos (spread)`,
      `from statsmodels.tsa.stattools import coint`,
      `coint_t, coint_p, crit = coint(prices_a, prices_b)`,
      `beta, alpha, r, _, _ = linregress(prices_b, prices_a)`,
      `spread = prices_a - beta * prices_b - alpha`,
    ]);

    const cointLines = [
      '── Resultados Cointegración ──',
      `Estadístico t     = ${fmtNum(result.cointegration.coint_statistic)}`,
      `p-value            = ${fmtNum(result.cointegration.coint_p_value, 6)}`,
    ];
    if (result.cointegration.critical_values) {
      const cv = result.cointegration.critical_values;
      cointLines.push(`Valores críticos   = 1%: ${fmtNum(cv['1%'])} | 5%: ${fmtNum(cv['5%'])} | 10%: ${fmtNum(cv['10%'])}`);
    }
    cointLines.push(
      `Hedge Ratio (β)    = ${fmtNum(result.cointegration.hedge_ratio, 6)}`,
      `Intercepto (α)     = ${fmtNum(result.cointegration.intercept, 6)}`,
      `R²                 = ${fmtNum(result.cointegration.r_squared)}`,
      `Spread ADF p-val   = ${fmtNum(result.cointegration.spread_stationarity.adf.p_value, 6)}`,
      ``,
      isCointegrated ? '✓ COINTEGRADOS — el spread revierte a la media' : '✗ NO COINTEGRADOS — el spread no revierte. STOP.',
    );
    outputBlock(cointLines);

    // Price chart (normalized, dark)
    if (result.prices && Object.keys(result.prices).length > 0) {
      const priceImg = drawDarkPriceChart(result.prices, 520, 170);
      addChart(priceImg, 165, 52, `Figura 1 — Series de precios (normalizadas): ${result.pair}`);
    }

    // Spread chart (dark)
    if (result.spread && result.spread.length > 5) {
      const spreadImg = drawDarkSparkline(result.spread, 520, 140, '#FF8C00', 'rgba(255,140,0,0.12)');
      addChart(spreadImg, 165, 42, `Figura 2 — Spread (A − β·B − α): ${result.pair}`);
    }

    // ═══════════════════════════════════════
    // STOP if no cointegration
    // ═══════════════════════════════════════
    if (!isCointegrated) {
      ensureSpace(22);
      doc.setFillColor(40, 15, 15);
      doc.setDrawColor(RED[0], RED[1], RED[2]);
      doc.roundedRect(mx, y, cw, 18, 2, 2, 'FD');
      doc.setFontSize(10);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(RED[0], RED[1], RED[2]);
      doc.text('PIPELINE STOP — No hay cointegración', mx + 4, y + 7);
      doc.setFontSize(7);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(180, 100, 100);
      doc.text('Sin cointegración no tiene sentido calcular half-life, z-score ni backtest.', mx + 4, y + 13);
      doc.text('El spread no revierte a la media. Riesgo de divergencia permanente.', mx + 4, y + 17);
      y += 25;
      addFooter(doc, pw, mx);
      doc.save(`PairsReport_${result.pair.replace('/', '-')}_${params.interval}.pdf`);
      return;
    }

    // ═══════════════════════════════════════
    // CELL 4: Half-Life
    // ═══════════════════════════════════════
    if (result.half_life) {
      sectionHeader('4. Half-Life del Spread (AR)', cellN++, 'MEAN REVERSION');
      codeBlock([
        `# AR(p) selección por AIC — p in {1..6}`,
        `# HL AR(1): -ln(2) / ln(phi)`,
        `# HL AR(p): impulso-respuesta`,
        `from statsmodels.tsa.ar_model import AutoReg`,
        `best_model = AutoReg(spread, lags=best_p).fit()`,
        `ljungbox = acorr_ljungbox(best_model.resid, lags=10)`,
      ]);

      const hlLines = [
        '── Resultados Half-Life ──',
        `AR óptimo          = AR(${result.half_life.best_order})`,
        `Método             = ${result.half_life.method}`,
        `Half-Life          = ${result.half_life.half_life != null ? result.half_life.half_life.toFixed(2) + ' períodos' : 'N/A'}`,
        ``,
      ];
      if (result.half_life.ic_table && result.half_life.ic_table.length > 0) {
        hlLines.push('Tabla AIC/BIC:');
        result.half_life.ic_table.forEach(r => {
          const marker = r.order === result.half_life!.best_order ? '  ✓ mejor' : '';
          hlLines.push(`  AR(${r.order}): AIC=${r.aic}  BIC=${r.bic}${marker}`);
        });
        hlLines.push('');
      }
      if (result.half_life.residuals_white_noise != null) {
        hlLines.push(`Ljung-Box          = ${result.half_life.residuals_white_noise ? '✓ Ruido blanco' : '✗ Autocorrelación residual'}`);
      }
      outputBlock(hlLines);
    }

    // ═══════════════════════════════════════
    // CELL 5: Z-Score & Señales
    // ═══════════════════════════════════════
    if (result.zscore) {
      sectionHeader('5. Z-Score & Señales de Trading', cellN++, 'SIGNALS');
      const et = result.zscore.entry_threshold ?? 2.5;
      const xt = result.zscore.exit_threshold ?? 0.5;
      const st = result.zscore.stop_threshold ?? 4.0;

      codeBlock([
        `# Ventana = max(10, 3.5 × half_life) = ${result.zscore.window}`,
        `# LONG_SPREAD   si Z <= -${et}σ`,
        `# SHORT_SPREAD  si Z >= +${et}σ`,
        `# EXIT           si |Z| <= ${xt}σ`,
        `# STOP-LOSS      si |Z| >= ${st}σ`,
      ]);

      const longs = result.zscore.signals.filter(s => s.action === 'LONG_SPREAD').length;
      const shorts = result.zscore.signals.filter(s => s.action === 'SHORT_SPREAD').length;
      const exits = result.zscore.signals.filter(s => s.action === 'EXIT').length;
      const sigLines: string[] = [
        '── Señales Generadas ──',
        `Ventana            = ${result.zscore.window}`,
        `Entry / Exit / SL  = ±${et}σ / ±${xt}σ / ±${st}σ`,
        `Total              = ${result.zscore.total_signals}`,
        `LONG: ${longs}  SHORT: ${shorts}  EXIT: ${exits}`,
      ];
      if (result.zscore.signals.length > 0) {
        sigLines.push('', '── Detalle ──');
        sigLines.push(`${'#'.padEnd(4)} ${'Candle'.padEnd(8)} ${'Acción'.padEnd(16)} Z-Score`);
        result.zscore.signals.slice(0, 20).forEach((s, i) => {
          sigLines.push(`${(i + 1).toString().padEnd(4)} ${s.idx.toString().padEnd(8)} ${s.action.padEnd(16)} ${s.z.toFixed(3)}`);
        });
        if (result.zscore.signals.length > 20) sigLines.push(`... y ${result.zscore.signals.length - 20} más`);
      }
      outputBlock(sigLines);

      // Z-Score chart with threshold lines
      if (result.zscore.zscore.length > 5) {
        const hLines = [
          { y: et, color: '#FF4444', dash: true },
          { y: -et, color: '#FF4444', dash: true },
          { y: xt, color: '#00FF88', dash: true },
          { y: -xt, color: '#00FF88', dash: true },
        ];
        const zImg = drawDarkSparkline(result.zscore.zscore, 520, 150, '#FF9500', 'rgba(255,149,0,0.08)', hLines);
        addChart(zImg, 165, 46, `Figura 3 — Z-Score (w=${result.zscore.window}) | Entry ±${et}σ | Exit ±${xt}σ`);
      }
    }

    // ═══════════════════════════════════════
    // CELL 6: Backtest
    // ═══════════════════════════════════════
    if (result.backtest && result.backtest.equity_curve.length > 0) {
      sectionHeader('6. Backtest — Simulación', cellN++, 'BACKTEST');
      const bt = result.backtest;
      const btP = bt.params || { fee_pct: params.feePct, slippage_pct: params.slippagePct, initial_capital: 10000 };

      codeBlock([
        `# Costes = Nocional × 4 × (fee + slippage)`,
        `initial_capital = ${btP.initial_capital}`,
        `n_trades        = ${bt.n_trades}`,
      ]);

      kpiRow([
        { label: 'Total Return', value: fmtPct(bt.kpis.total_return_pct), good: bt.kpis.total_return_pct > 0 },
        { label: 'Sharpe Ratio', value: bt.kpis.sharpe_ratio.toFixed(3), good: bt.kpis.sharpe_ratio > 1 },
        { label: 'Max Drawdown', value: fmtPct(bt.kpis.max_drawdown_pct), good: false },
        { label: 'Win Rate', value: fmtPct(bt.kpis.win_rate_pct, 0), good: bt.kpis.win_rate_pct > 50 },
      ]);
      kpiRow([
        { label: 'Profit Factor', value: bt.kpis.profit_factor != null ? bt.kpis.profit_factor.toFixed(2) : 'N/A', good: bt.kpis.profit_factor != null && bt.kpis.profit_factor > 1 },
        { label: 'Net PnL', value: '$' + bt.kpis.total_net_pnl.toFixed(2), good: bt.kpis.total_net_pnl > 0 },
        { label: 'Avg Win', value: '$' + bt.kpis.avg_win.toFixed(4) },
        { label: 'Avg Loss', value: '$' + bt.kpis.avg_loss.toFixed(4) },
      ]);

      if (bt.equity_curve.length > 5) {
        const eqImg = drawDarkEquityCurve(bt.equity_curve, 520, 180);
        addChart(eqImg, 165, 55, `Figura 4 — Equity Curve ($${btP.initial_capital} inicial) — ${bt.n_trades} trades`);
      }

      if (bt.trades.length > 0) {
        const tLines = ['── Operaciones ──', `${'#'.padEnd(4)} ${'Dir'.padEnd(7)} ${'In'.padEnd(6)} ${'Out'.padEnd(6)} ${'Gross'.padEnd(10)} ${'Costs'.padEnd(10)} Net PnL`];
        bt.trades.slice(0, 15).forEach((t, i) => {
          tLines.push(`${(i + 1).toString().padEnd(4)} ${t.direction.padEnd(7)} ${t.entry_idx.toString().padEnd(6)} ${t.exit_idx.toString().padEnd(6)} ${t.gross_pnl.toFixed(4).padEnd(10)} ${t.costs.toFixed(4).padEnd(10)} ${t.net_pnl.toFixed(4)}`);
        });
        if (bt.trades.length > 15) tLines.push(`... y ${bt.trades.length - 15} trades más`);
        outputBlock(tLines);
      }
    }

    // ═══════════════════════════════════════
    // CELL 7: Conclusión
    // ═══════════════════════════════════════
    sectionHeader('7. Conclusión', cellN++, 'SUMMARY');
    const cLines: string[] = ['══════════════════════════════════════════════════'];
    cLines.push(`Par                : ${result.pair}`);
    cLines.push(`Veredicto          : ${result.verdict}`);
    cLines.push(`Observaciones      : ${result.n_observations}`);
    cLines.push(`Cointegración p    : ${fmtNum(result.cointegration.coint_p_value, 6)}`);
    if (isCointegrated) {
      cLines.push(`Hedge Ratio (β)    : ${fmtNum(result.cointegration.hedge_ratio, 6)}`);
      cLines.push(`R²                 : ${fmtNum(result.cointegration.r_squared)}`);
      if (result.half_life) {
        cLines.push(`Half-Life          : ${result.half_life.half_life?.toFixed(2) ?? 'N/A'} períodos`);
        cLines.push(`Modelo AR          : AR(${result.half_life.best_order})`);
      }
      if (result.backtest) {
        cLines.push(`Retorno Total      : ${fmtPct(result.backtest.kpis.total_return_pct)}`);
        cLines.push(`Sharpe             : ${result.backtest.kpis.sharpe_ratio.toFixed(3)}`);
        cLines.push(`Max Drawdown       : ${fmtPct(result.backtest.kpis.max_drawdown_pct)}`);
        cLines.push(`Win Rate           : ${fmtPct(result.backtest.kpis.win_rate_pct, 0)}`);
        cLines.push(`Profit Factor      : ${result.backtest.kpis.profit_factor?.toFixed(2) ?? 'N/A'}`);
        cLines.push(`PnL Neto           : $${result.backtest.kpis.total_net_pnl.toFixed(2)}`);
      }
    }
    cLines.push('══════════════════════════════════════════════════');
    outputBlock(cLines);

    addFooter(doc, pw, mx);
    doc.save(`PairsReport_${result.pair.replace('/', '-')}_${params.interval}.pdf`);
  }, []);

  return generate;
}

function addFooter(doc: InstanceType<typeof import('jspdf').jsPDF>, pw: number, mx: number) {
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(5.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text('Solana Ecosystem Pro Hub — Pairs Trading Report', mx, 292);
    doc.text(`${i}/${pages}`, pw - mx, 292, { align: 'right' });
  }
}

// ─── Button component ───
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default function PairReportButton({ result, params }: { result: any; params: ReportParams }) {
  const generatePDF = usePairReportPDF();

  return (
    <button
      onClick={() => generatePDF(result as PairResult, params)}
      className="flex items-center gap-2 bg-[#1a1a2e] text-white px-5 py-2.5 text-xs font-bold hover:bg-[#2a2a4e] transition border border-[#333] hover:border-[#00ff88]/50"
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 3v4a1 1 0 0 0 1 1h4" />
        <path d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2z" />
        <path d="M12 11v6" />
        <path d="M9.5 13.5 12 11l2.5 2.5" />
      </svg>
      EXPORTAR REPORTE PDF
    </button>
  );
}
