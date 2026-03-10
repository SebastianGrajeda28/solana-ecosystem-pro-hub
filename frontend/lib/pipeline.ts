/**
 * Pipeline unificado del Solana Ecosystem Pro Hub
 * 0. Clustering → 1. Preprocessing → 2. Stationarity → 3. Cointegration → 4. Half-Life → 5. Z-Score → 6. Backtest
 */

export const PIPELINE_STEPS = [
  { n: 0, name: 'Clustering', desc: 'Limpieza + DBSCAN (MCap, Vol, TVL) → pares candidatos' },
  { n: 1, name: 'Preprocessing', desc: 'Outliers IQR, alineación de series' },
  { n: 2, name: 'Stationarity', desc: 'ADF / KPSS' },
  { n: 3, name: 'Cointegration', desc: 'Engle-Granger (si no → STOP)' },
  { n: 4, name: 'Half-Life', desc: 'AR model' },
  { n: 5, name: 'Z-Score', desc: 'Señales entrada/salida' },
  { n: 6, name: 'Backtest', desc: 'PnL, KPIs, costes' },
] as const;

export const PIPELINE_SHORT =
  '0. Clustering (DBSCAN) → 1. Preprocessing → 2. ADF/KPSS → 3. Cointegration → 4. Half-Life → 5. Z-Score → 6. Backtest';
