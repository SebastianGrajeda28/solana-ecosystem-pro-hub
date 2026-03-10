/**
 * Formateo numérico unificado en todo el dashboard.
 * Locale: en-US (punto decimal, coma miles: 1,234.56)
 */

const LOCALE = 'en-US';

export function fmtNumber(n: number, decimals = 2): string {
  return n.toLocaleString(LOCALE, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/** MCap, Vol, FDV: $244.64B, $27.37M */
export function fmtCompact(n: number, decimals = 2): string {
  if (n >= 1e9) return `$${fmtNumber(n / 1e9, decimals)}B`;
  if (n >= 1e6) return `$${fmtNumber(n / 1e6, decimals)}M`;
  if (n >= 1e3) return `$${fmtNumber(n / 1e3, decimals)}K`;
  return `$${fmtNumber(n, 0)}`;
}

/** Precio: soporta memecoins ($0.000006). Formato en-US (1,234.56) */
export function fmtPrice(p: number): string {
  if (p >= 1) return `$${fmtNumber(p, 2)}`;
  if (p >= 0.01) return `$${p.toFixed(4)}`;
  if (p >= 0.0001) return `$${p.toFixed(6)}`;
  if (p > 0) return `$${p.toExponential(2)}`;
  return `$${fmtNumber(p, 2)}`;
}

/** Volumen compacto para gráficas: $948.87M */
export function fmtVolumeCompact(v: number): string {
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  return `$${Math.round(v)}`;
}
