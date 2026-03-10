'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useClusterData } from '@/context/ClusterDataContext';
import { fmtCompact } from '@/lib/format';
import { PIPELINE_STEPS } from '@/lib/pipeline';
import {
  ScatterChart, Scatter, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend, Cell,
} from 'recharts';

interface ClusterToken {
  name: string;
  symbol: string;
  mcap: number;
  vol: number;
  tvl: number;
  fdv?: number;
  liquidity_dex?: number;
}

interface ClusterInfo {
  id: number;
  size: number;
  avg_mcap: number;
  tokens: ClusterToken[];
}

interface ClusterResult {
  method: string;
  eps?: number;
  min_samples?: number;
  n_clusters: number;
  n_noise?: number;
  total_tokens: number;
  clusters: ClusterInfo[];
  prep_stats?: { n_raw: number; n_dedup: number; n_after_missing: number; n_after_outliers: number };
  quality?: { silhouette_score: number | null; calinski_harabasz: number | null; davies_bouldin: number | null };
  features_used?: string[];
}

const COLORS = ['#00ff88', '#9945FF', '#ff4444', '#00a3ff', '#ffb000', '#4ECDC4'];

export default function ClustersPage() {
  const { clusterResult: result, loading, error, loadClusters } = useClusterData();

  // Al entrar: si ya hay datos en contexto, no pedir. Si no hay, intentar cargar cache del backend.
  useEffect(() => {
    if (result) return;
    loadClusters(false); // Backend devuelve cache si < 10 min
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runClustering = () => loadClusters(true); // force=1 para datos frescos

  // Scatter: MCap vs Vol (log) — datos reales CoinGecko (Vol siempre disponible)
  const scatterData = result
    ? result.clusters.flatMap((c) =>
        c.tokens.map((t) => ({
          name: t.symbol,
          mcap: Math.log10(Math.max(t.mcap, 1)),
          vol: Math.log10(Math.max(t.vol ?? 1, 1)),
          cluster: c.id,
          rawMcap: t.mcap,
          rawVol: t.vol ?? 0,
        }))
      )
    : [];

  return (
    <div className="space-y-4">
      <div className="bg-[#0d0d0d] border border-[#222] p-4">
        <h2 className="text-sm font-bold text-[#e5e5e5] uppercase tracking-wider mb-2">Paso 0: Clustering (DBSCAN)</h2>
        <p className="text-[10px] text-[#555] mb-2">
          <span className="text-[#ff9500]">1. Limpieza</span> (NaNs, missing, IQR) → <span className="text-[#ff9500]">2. DBSCAN</span> (MinPts + Eps + MCap + Vol + TVL + FDV). Outliers → ruido.
        </p>
        <p className="text-[10px] text-[#555] mb-4">
          Pipeline: {PIPELINE_STEPS.map((s) => s.name).join(' → ')}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={runClustering}
            disabled={loading}
            className="bg-[#00ff88] text-black px-6 py-2 text-xs font-bold hover:bg-[#00cc6a] transition disabled:opacity-50"
          >
            {loading ? 'CLUSTERING... (30-60 seg)' : 'RUN CLUSTERING'}
          </button>
          {error && (
            <>
              <button
                onClick={runClustering}
                disabled={loading}
                className="px-4 py-2 text-xs font-bold bg-[#ffb000] text-black hover:bg-[#e69e00] transition disabled:opacity-50"
              >
                REINTENTAR
              </button>
            </>
          )}
        </div>
        {error && <p className="text-[#ff4444] text-xs mt-2">{error}</p>}
      </div>

      {result && !('error' in result) && (
        <>
          {result.prep_stats && (
            <div className="bg-[#0d0d0d] border border-[#222] p-4">
              <h3 className="text-[10px] font-bold text-[#555] uppercase mb-2">Limpieza y preparación (antes del clustering)</h3>
              <div className="flex flex-wrap gap-4 text-[10px]">
                <span>Raw: <span className="text-[#e5e5e5] font-mono">{result.prep_stats.n_raw}</span></span>
                <span>→ Dedup: <span className="text-[#e5e5e5] font-mono">{result.prep_stats.n_dedup}</span></span>
                <span>→ Sin missing (mcap&gt;0): <span className="text-[#e5e5e5] font-mono">{result.prep_stats.n_after_missing}</span></span>
                <span>→ Post-IQR: <span className="text-[#00ff88] font-mono">{result.prep_stats.n_after_outliers}</span></span>
                {result.n_noise != null && result.n_noise > 0 && (
                  <span className="text-[#ff4444]">Ruido (outliers): <span className="font-mono">{result.n_noise}</span></span>
                )}
              </div>
            </div>
          )}

          {/* DBSCAN Hyperparameters & Quality Metrics (ML — no p-values) */}
          <div className="bg-[#0d0d0d] border border-[#222] p-4">
            <h3 className="text-[10px] font-bold text-[#9945FF] uppercase mb-1">Modelo ML No Supervisado — DBSCAN</h3>
            <p className="text-[9px] text-[#555] mb-3">
              Density-Based Spatial Clustering of Applications with Noise. No genera p-values ni pruebas de hipótesis.
              La calidad se evalúa con métricas a posteriori.
            </p>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3">
              {/* Hyperparams */}
              <div className="bg-[#111] border border-[#222] p-2">
                <div className="text-[8px] text-[#555] uppercase">ε (eps)</div>
                <div className="text-sm font-mono font-bold text-[#e5e5e5]">{result.eps ?? 0.5}</div>
                <div className="text-[8px] text-[#444]">Dist. máx. vecindad</div>
              </div>
              <div className="bg-[#111] border border-[#222] p-2">
                <div className="text-[8px] text-[#555] uppercase">min_samples</div>
                <div className="text-sm font-mono font-bold text-[#e5e5e5]">{result.min_samples ?? 3}</div>
                <div className="text-[8px] text-[#444]">Mín. puntos por cluster</div>
              </div>
              <div className="bg-[#111] border border-[#222] p-2">
                <div className="text-[8px] text-[#555] uppercase">Clusters</div>
                <div className="text-sm font-mono font-bold text-[#00ff88]">{result.n_clusters}</div>
                <div className="text-[8px] text-[#444]">{result.total_tokens} tokens totales</div>
              </div>
              <div className="bg-[#111] border border-[#222] p-2">
                <div className="text-[8px] text-[#555] uppercase">Features</div>
                <div className="text-[10px] font-mono text-[#e5e5e5]">{(result.features_used ?? ['MCap', 'Vol', 'TVL']).join(', ')}</div>
                <div className="text-[8px] text-[#444]">StandardScaler</div>
              </div>
            </div>
            {/* Quality Metrics */}
            {result.quality && (
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-[#111] border border-[#222] p-2">
                  <div className="text-[8px] text-[#555] uppercase">Silhouette Score</div>
                  <div className={`text-sm font-mono font-bold ${result.quality.silhouette_score != null && result.quality.silhouette_score > 0.5 ? 'text-[#00ff88]' : result.quality.silhouette_score != null && result.quality.silhouette_score > 0.25 ? 'text-[#ffb000]' : 'text-[#ff4444]'}`}>
                    {result.quality.silhouette_score != null ? result.quality.silhouette_score.toFixed(4) : 'N/A'}
                  </div>
                  <div className="text-[8px] text-[#444]">[-1, 1] → 1 = clusters bien separados</div>
                </div>
                <div className="bg-[#111] border border-[#222] p-2">
                  <div className="text-[8px] text-[#555] uppercase">Calinski-Harabasz</div>
                  <div className="text-sm font-mono font-bold text-[#e5e5e5]">
                    {result.quality.calinski_harabasz != null ? result.quality.calinski_harabasz.toFixed(1) : 'N/A'}
                  </div>
                  <div className="text-[8px] text-[#444]">Mayor = mejor separación</div>
                </div>
                <div className="bg-[#111] border border-[#222] p-2">
                  <div className="text-[8px] text-[#555] uppercase">Davies-Bouldin</div>
                  <div className={`text-sm font-mono font-bold ${result.quality.davies_bouldin != null && result.quality.davies_bouldin < 1 ? 'text-[#00ff88]' : 'text-[#ffb000]'}`}>
                    {result.quality.davies_bouldin != null ? result.quality.davies_bouldin.toFixed(4) : 'N/A'}
                  </div>
                  <div className="text-[8px] text-[#444]">[0, ∞) → menor = mejor</div>
                </div>
              </div>
            )}
          </div>
          {result.clusters.length === 0 ? (
            <div className="bg-[#0d0d0d] border border-[#222] p-8 text-center">
              <p className="text-sm text-[#ffb000] mb-2">DBSCAN encontró solo ruido (outliers)</p>
              <p className="text-[10px] text-[#555]">Prueba ajustar eps/min_samples o verifica los datos.</p>
            </div>
          ) : (
          <>
          <div className="bg-[#0d0d0d] border border-[#222] p-4 overflow-x-auto">
            <h3 className="text-[10px] font-bold text-[#555] uppercase mb-2">Tabla: Tokenomics (MCap, Vol, FDV, TVL, Liquidez DEX)</h3>
            <p className="text-[9px] text-[#444] mb-2">CoinGecko (MCap, Vol) + DefiLlama (TVL) + GeckoTerminal (Liquidez DEX real).</p>
            <p className="text-[9px] text-[#ffb000] mb-3">TVL/Liq DEX: DefiLlama protocolos; GeckoTerminal pools DEX Solana (Raydium, Orca, etc).</p>
            <table className="w-full text-[10px]">
              <thead>
                <tr className="border-b border-[#222] text-left">
                  <th className="py-2 pr-4 text-[#555]">Symbol</th>
                  <th className="py-2 pr-4 text-[#555]">MCap</th>
                  <th className="py-2 pr-4 text-[#555]">Vol 24h</th>
                  <th className="py-2 pr-4 text-[#555]">FDV</th>
                  <th className="py-2 pr-4 text-[#555]">TVL</th>
                  <th className="py-2 pr-4 text-[#555]">Liq DEX</th>
                  <th className="py-2 text-[#555]">Cluster</th>
                </tr>
              </thead>
              <tbody>
                {result.clusters.flatMap((c, idx) =>
                  c.tokens.map((t) => (
                    <tr key={`${c.id}-${t.symbol}`} className="border-b border-[#222]/50">
                      <td className="py-1.5 pr-4 font-bold text-[#e5e5e5]">{t.symbol}</td>
                      <td className="py-1.5 pr-4 font-mono">{fmtCompact(t.mcap)}</td>
                      <td className="py-1.5 pr-4 font-mono">{fmtCompact(t.vol ?? 0)}</td>
                      <td className="py-1.5 pr-4 font-mono">{t.fdv != null ? fmtCompact(t.fdv) : '—'}</td>
                      <td className="py-1.5 pr-4 font-mono">{t.tvl > 0 ? fmtCompact(t.tvl) : '—'}</td>
                      <td className="py-1.5 pr-4 font-mono text-[#ff8c00]">{(t.liquidity_dex ?? 0) > 0 ? fmtCompact(t.liquidity_dex!) : '—'}</td>
                      <td className="py-1.5">
                        <span className="w-2 h-2 inline-block mr-1 rounded-full" style={{ backgroundColor: COLORS[idx % COLORS.length] }} />
                        {idx + 1}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="bg-[#0d0d0d] border border-[#222] p-4">
            <h3 className="text-[10px] font-bold text-[#555] uppercase mb-3">MCap vs Vol 24h (log) — CoinGecko</h3>
            <p className="text-[9px] text-[#444] mb-2">Datos reales de APIs. Vol siempre disponible; TVL solo en DeFi.</p>
            {result.clusters.some((c) => c.tokens.some((t) => (t.vol ?? 0) > 0)) ? null : (
              <p className="text-[10px] text-[#ffb000] mb-2">⚠️ Vol=0 en todos los tokens. Revisa rate limit de CoinGecko o reintenta en 2 min.</p>
            )}
            <div className="h-[400px]">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart>
                  <CartesianGrid strokeDasharray="3 3" stroke="#222" />
                  <XAxis
                    type="number"
                    dataKey="mcap"
                    name="Log10(MCap)"
                    stroke="#555"
                    tick={{ fontSize: 10 }}
                    label={{ value: 'Log₁₀(Market Cap)', position: 'bottom', fill: '#666', fontSize: 11 }}
                  />
                  <YAxis
                    type="number"
                    dataKey="vol"
                    name="Log10(Vol)"
                    stroke="#555"
                    tick={{ fontSize: 10 }}
                    label={{ value: 'Log₁₀(Vol 24h)', angle: -90, position: 'insideLeft', fill: '#666', fontSize: 11 }}
                  />
                  <Tooltip
                    contentStyle={{ background: '#0d0d0d', border: '1px solid #222' }}
                    formatter={(value, name, props) => {
                      const p = props?.payload as { name: string; rawMcap: number; rawVol: number } | undefined;
                      if (p && name === 'Log10(MCap)') return [fmtCompact(p.rawMcap), 'MCap'];
                      if (p && name === 'Log10(Vol)') return [fmtCompact(p.rawVol), 'Vol 24h'];
                      return [String(value), String(name)];
                    }}
                    labelFormatter={(_, payload) => {
                      const p = payload?.[0]?.payload as { name: string } | undefined;
                      return p?.name || '';
                    }}
                  />
                  <Legend />
                  {result.clusters.map((c, idx) => (
                    <Scatter
                      key={c.id}
                      name={`Cluster ${c.id + 1} (${c.size} tokens)`}
                      data={scatterData.filter((d) => d.cluster === c.id)}
                      fill={COLORS[idx % COLORS.length]}
                    />
                  ))}
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            {result.clusters.map((c, idx) => {
              const symbols = c.tokens.map((t) => t.symbol);
              const pairs: { a: string; b: string }[] = [];
              for (let i = 0; i < symbols.length; i++) {
                for (let j = i + 1; j < symbols.length && pairs.length < 5; j++) {
                  pairs.push({ a: symbols[i], b: symbols[j] });
                }
              }
              return (
                <div key={c.id} className="bg-[#0d0d0d] border border-[#222] p-4">
                  <div className="flex items-center gap-2 mb-3">
                    <div className="w-2 h-2" style={{ backgroundColor: COLORS[idx % COLORS.length] }} />
                    <h3 className="text-xs font-bold text-[#e5e5e5]">Cluster {c.id + 1}</h3>
                    <span className="text-[10px] text-[#555]">{c.size} tokens · {fmtCompact(c.avg_mcap)} avg</span>
                  </div>
                  <div className="flex flex-wrap gap-1 mb-2">
                    {c.tokens.map((t) => (
                      <div key={t.symbol} className="bg-[#111] border border-[#222] px-2 py-1 text-[10px]">
                        <span className="font-bold text-[#e5e5e5]">{t.symbol}</span>
                        <span className="text-[#555] ml-1">MCap:{fmtCompact(t.mcap)}</span>
                        <span className="text-[#888] ml-1">Vol:{fmtCompact(t.vol ?? 0)}</span>
                        {t.tvl > 0 && <span className="text-[#00ff88] ml-1">TVL:{fmtCompact(t.tvl)}</span>}
                        {(t.liquidity_dex ?? 0) > 0 && <span className="text-[#ff8c00] ml-1">Liq:{fmtCompact(t.liquidity_dex!)}</span>}
                        {t.fdv != null && <span className="text-[#9945FF] ml-1">FDV:{fmtCompact(t.fdv)}</span>}
                      </div>
                    ))}
                  </div>
                  {pairs.length > 0 && (
                    <div className="mt-2 pt-2 border-t border-[#222]">
                      <p className="text-[10px] text-[#00ff88] font-bold mb-1">→ Analizar pares (mismo cluster):</p>
                      <div className="flex flex-wrap gap-1">
                        {pairs.map((p) => (
                          <Link
                            key={`${p.a}-${p.b}`}
                            href={`/pairs?a=${p.a}&b=${p.b}`}
                            className="text-[10px] px-2 py-0.5 bg-[#0a0f0a] border border-[#00ff88]/40 text-[#00ff88] hover:bg-[#00ff88]/20 transition"
                          >
                            {p.a}/{p.b}
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          </>
          )}
        </>
      )}

      {(!result || 'error' in result) && !loading && (
        <div className="bg-[#0d0d0d] border border-[#222] p-16 text-center">
          <p className="text-3xl text-[#333] mb-4">◆</p>
          {result && 'error' in result ? (
            <>
              <p className="text-sm text-[#ff4444] mb-4">{(result as { error: string }).error}</p>
              <button
                onClick={runClustering}
                className="px-6 py-2 text-xs font-bold bg-[#ffb000] text-black hover:bg-[#e69e00] transition"
              >
                REINTENTAR
              </button>
            </>
          ) : (
            <p className="text-sm text-[#555]">Run clustering to group tokens before searching for pairs</p>
          )}
        </div>
      )}
    </div>
  );
}
