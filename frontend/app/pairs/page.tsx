'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { fetchPairAnalysis, fetchClusters } from '@/lib/api';
import { PIPELINE_SHORT } from '@/lib/pipeline';
import {
  ReferenceLine, Area, ComposedChart, Scatter, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts';
import { BloombergLineChart, BloombergMultiLine } from '@/components/BloombergChart';
import NotebookExportButton from '@/components/PairReportNotebook';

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
  stationarity: Record<string, { adf: { p_value: number; is_stationary: boolean }; kpss: { p_value: number | null; is_stationary: boolean | null } }>;
  cointegration: {
    coint_p_value: number;
    is_cointegrated: boolean;
    hedge_ratio: number;
    r_squared: number;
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
  zscore: { window: number; zscore: number[]; rolling_mean: (number | null)[]; signals: { idx: number; action: string; z: number }[]; total_signals: number } | null;
  backtest?: { equity_curve: number[]; timestamps: number[]; trades: unknown[]; n_trades: number; kpis: BacktestKpis } | null;
  spread: number[];
  prices: Record<string, number[]>;
  timestamps: number[];
}

const POPULAR_TOKENS = ['BTC', 'ETH', 'AVAX', 'SOL', 'USDT', 'USDC', 'JUP', 'RAY', 'JTO', 'RENDER', 'HNT', 'BONK', 'WIF', 'POPCAT', 'DRIFT', 'PYTH', 'IO', 'PNUT'];

const BB_STYLE = {
  grid: { stroke: '#1a1a1a', strokeDasharray: '1 1' as const },
  axisStroke: '#333',
  tick: { fontSize: 9, fill: '#888', fontFamily: 'ui-monospace, monospace' },
  tooltip: { background: '#0a0a0a', border: '1px solid #333', fontSize: 11 },
  primary: '#ff9500',
  secondary: '#00ff88',
  negative: '#ff4444',
};

interface ClusterToken {
  symbol: string;
  name: string;
  mcap: number;
  tvl: number;
}
interface ClusterInfo {
  id: number;
  size: number;
  tokens: ClusterToken[];
}

export default function PairsPage() {
  const searchParams = useSearchParams();
  const [symA, setSymA] = useState(searchParams?.get('a') || 'SOL');
  const [symB, setSymB] = useState(searchParams?.get('b') || 'JUP');
  const [interval, setInterval] = useState('1d');
  const [limit, setLimit] = useState(90);
  const [feePct, setFeePct] = useState(0.001);
  const [slippagePct, setSlippagePct] = useState(0.001);
  const [result, setResult] = useState<PairResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [clusters, setClusters] = useState<ClusterInfo[] | null>(null);
  const [clustersLoading, setClustersLoading] = useState(false);

  const loadClusters = async () => {
    setClustersLoading(true);
    try {
      const data = await fetchClusters();
      if ((data as { error?: string }).error || !Array.isArray((data as { clusters?: unknown }).clusters)) {
        setClusters(null);
      } else {
        setClusters((data as { clusters: ClusterInfo[] }).clusters);
      }
    } catch {
      setClusters(null);
    }
    setClustersLoading(false);
  };

  // Pares sugeridos: combinaciones dentro de cada cluster (máx 6 por cluster)
  const suggestedPairs = clusters
    ? clusters.flatMap((c) => {
        const symbols = c.tokens.map((t) => t.symbol);
        const pairs: { a: string; b: string; clusterId: number }[] = [];
        for (let i = 0; i < symbols.length && pairs.length < 6; i++) {
          for (let j = i + 1; j < symbols.length && pairs.length < 6; j++) {
            pairs.push({ a: symbols[i], b: symbols[j], clusterId: c.id });
          }
        }
        return pairs;
      })
    : [];

  useEffect(() => {
    const a = searchParams?.get('a');
    const b = searchParams?.get('b');
    if (a) setSymA(a);
    if (b) setSymB(b);
  }, [searchParams?.get('a'), searchParams?.get('b')]);

  const analyze = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchPairAnalysis(symA, symB, interval, limit, feePct, slippagePct);
      setResult(data);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Analysis failed');
    }
    setLoading(false);
  };

  const Badge = ({ ok, label }: { ok: boolean; label: string }) => (
    <span className={`px-2 py-0.5 text-[10px] font-bold ${ok ? 'text-[#00ff88] border border-[#00ff88]/50' : 'text-[#ff4444] border border-[#ff4444]/50'}`}>
      {label}
    </span>
  );

  const isCointegrated = result?.cointegration?.is_cointegrated ?? false;

  const spreadChartData = result?.zscore
    ? result.spread.map((s, i) => {
        const sigAtIdx = result.zscore!.signals.find((sig) => sig.idx === i);
        return {
          idx: i,
          spread: s,
          zscore: result.zscore!.zscore[i],
          mean: result.zscore!.rolling_mean[i],
          signalZ: sigAtIdx ? result.zscore!.zscore[i] : undefined,
          signalAction: sigAtIdx?.action,
        };
      })
    : (result?.spread.map((s, i) => ({
        idx: i,
        spread: s,
        zscore: 0,
        mean: null,
        signalZ: undefined,
        signalAction: undefined,
      })) ?? []);

  const priceChartData = result
    ? Object.values(result.prices)[0].map((_, i) => {
        const row: Record<string, number> = { idx: i };
        for (const [sym, prices] of Object.entries(result.prices)) {
          row[sym] = prices[i];
        }
        return row;
      })
    : [];


  return (
    <div className="space-y-4">
      <div className="bg-[#0d0d0d] border border-[#222] p-4">
        <h2 className="text-sm font-bold text-[#e5e5e5] uppercase tracking-wider mb-2">Pairs Trading Analysis</h2>
        <p className="text-[10px] text-[#555] mb-3">
          <span className="text-[#00ff88] font-bold">Pipeline:</span> {PIPELINE_SHORT}
        </p>

        {/* Paso 0: Clustering — pares candidatos (no garantizan cointegración) */}
        <div className="mb-4 p-3 bg-[#0a0f0a] border border-[#00ff88]/30 rounded">
          <div className="flex items-center justify-between mb-2">
            <div>
              <span className="text-[10px] font-bold text-[#00ff88] uppercase">Paso 0: Pares candidatos</span>
              <p className="text-[9px] text-[#666] mt-0.5">Similares por MCap/Vol/TVL. Ejecuta RUN ANALYSIS — no todos pasan cointegración.</p>
            </div>
            <button
              onClick={loadClusters}
              disabled={clustersLoading}
              className="text-[10px] px-2 py-1 bg-[#111] border border-[#333] hover:border-[#00ff88]/50 transition disabled:opacity-50"
            >
              {clustersLoading ? 'Cargando...' : clusters ? 'Actualizar' : 'Cargar clusters'}
            </button>
          </div>
          {suggestedPairs.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {suggestedPairs.slice(0, 20).map((p) => (
                <Link
                  key={`${p.a}-${p.b}`}
                  href={`/pairs?a=${p.a}&b=${p.b}`}
                  onClick={() => { setSymA(p.a); setSymB(p.b); setResult(null); }}
                  className="text-[10px] px-2 py-1 bg-[#111] border border-[#222] hover:border-[#00ff88]/50 hover:text-[#00ff88] transition"
                >
                  {p.a}/{p.b}
                </Link>
              ))}
              {suggestedPairs.length > 20 && (
                <span className="text-[10px] text-[#555] self-center">+{suggestedPairs.length - 20} más</span>
              )}
            </div>
          ) : clusters ? (
            <p className="text-[10px] text-[#555]">Clusters cargados. No hay pares con 2+ tokens en algún cluster.</p>
          ) : (
            <p className="text-[10px] text-[#555]">
              <Link href="/clusters" className="text-[#00ff88] hover:underline">Ir a Clustering</Link> y ejecuta RUN CLUSTERING, o carga clusters aquí para ver pares candidatos.
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-3 items-end">
          {/* Token A */}
          <div>
            <label className="text-[10px] text-[#00ff88] font-bold block mb-1">Token A</label>
            <select value={symA} onChange={(e) => setSymA(e.target.value)} className="bg-[#111] border border-[#222] text-white px-3 py-2 text-xs">
              {POPULAR_TOKENS.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>

          <span className="text-gray-500 pb-2">/</span>

          {/* Token B */}
          <div>
            <label className="text-[10px] text-[#9945FF] font-bold block mb-1">Token B</label>
            <select value={symB} onChange={(e) => setSymB(e.target.value)} className="bg-[#111] border border-[#222] text-white px-3 py-2 text-xs">
              {POPULAR_TOKENS.filter((t) => t !== symA).map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>

          {/* Interval */}
          <div>
            <label className="text-[10px] text-[#555] font-bold block mb-1">Interval</label>
            <select value={interval} onChange={(e) => setInterval(e.target.value)} className="bg-[#111] border border-[#222] text-white px-3 py-2 text-xs">
              <option value="1h">1H</option>
              <option value="4h">4H</option>
              <option value="1d">1D</option>
            </select>
          </div>

          {/* Limit */}
          <div>
            <label className="text-[10px] text-[#555] font-bold block mb-1">Candles</label>
            <select value={limit} onChange={(e) => setLimit(Number(e.target.value))} className="bg-[#111] border border-[#222] text-white px-3 py-2 text-xs">
              <option value={30}>30</option>
              <option value={60}>60</option>
              <option value={90}>90</option>
              <option value={180}>180</option>
              <option value={365}>365</option>
            </select>
          </div>

          {/* Fee & Slippage */}
          <div>
            <label className="text-[10px] text-[#555] font-bold block mb-1">Fee %</label>
            <input
              type="number"
              step="0.0001"
              min="0"
              max="0.1"
              value={feePct}
              onChange={(e) => setFeePct(Number(e.target.value) || 0)}
              className="bg-[#111] border border-[#222] text-white px-3 py-2 text-xs w-20"
            />
          </div>
          <div>
            <label className="text-[10px] text-[#555] font-bold block mb-1">Slippage %</label>
            <input
              type="number"
              step="0.0001"
              min="0"
              max="0.1"
              value={slippagePct}
              onChange={(e) => setSlippagePct(Number(e.target.value) || 0)}
              className="bg-[#111] border border-[#222] text-white px-3 py-2 text-xs w-20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={analyze}
              disabled={loading}
              className="bg-[#00ff88] text-black px-6 py-2 text-xs font-bold hover:bg-[#00cc6a] transition disabled:opacity-50"
            >
              {loading ? 'ANALYZING...' : 'RUN ANALYSIS'}
            </button>
            {error && (
              <button
                onClick={analyze}
                disabled={loading}
                className="px-4 py-2 text-xs font-bold bg-[#ffb000] text-black hover:bg-[#e69e00] transition disabled:opacity-50"
              >
                REINTENTAR
              </button>
            )}
          </div>
        </div>

        {error && <p className="text-[#ff4444] text-xs mt-2">{error}</p>}
      </div>

      {result && (
        <>
          {/* Verdict Banner */}
          <div className={`p-4 border ${result.verdict === 'TRADEABLE' ? 'bg-[#0d1a12] border-[#00ff88]/50' : 'bg-[#1a0d0d] border-[#ff4444]/50'}`}>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-[#555]">Pair: <span className="text-[#e5e5e5] font-bold">{result.pair}</span></p>
                <p className={`text-sm font-bold mt-1 ${result.verdict === 'TRADEABLE' ? 'text-[#00ff88]' : 'text-[#ff4444]'}`}>
                  {result.verdict === 'TRADEABLE' ? 'TRADEABLE — Cointegrated' : 'NOT TRADEABLE — No cointegration. Stop. Strategy phase skipped.'}
                </p>
              </div>
              <div className="flex items-center gap-4">
                <div className="text-right text-[10px] text-[#555] space-y-1">
                  <p>Obs: <span className="text-[#e5e5e5] font-bold">{result.n_observations}</span></p>
                  {isCointegrated && result.half_life && (
                    <>
                      <p>Half-life: <span className="text-[#e5e5e5] font-bold">{result.half_life.half_life ?? 'N/A'}</span></p>
                      <p>Signals: <span className="text-[#e5e5e5] font-bold">{result.zscore?.total_signals ?? 0}</span></p>
                    </>
                  )}
                </div>
                <NotebookExportButton
                  result={result}
                  params={{ interval, limit, feePct, slippagePct }}
                />
              </div>
            </div>
          </div>

          {/* Stats Grid: Stationarity, Cointegration, Half-life (solo si cointegrado) */}
          <div className={`grid gap-4 ${isCointegrated ? 'grid-cols-3' : 'grid-cols-2'}`}>
            {/* Stationarity */}
            <div className="bg-[#0d0d0d] border border-[#222] p-4">
              <h3 className="text-[10px] font-bold text-[#555] uppercase mb-3">Stationarity</h3>
              {Object.entries(result.stationarity).map(([sym, tests]) => (
                <div key={sym} className="mb-3">
                  <p className="text-xs font-bold text-white mb-1">{sym}</p>
                  <div className="flex gap-2">
                    <Badge ok={tests.adf.is_stationary} label={`ADF p=${tests.adf.p_value.toFixed(4)}`} />
                    {tests.kpss.p_value !== null && (
                      <Badge ok={tests.kpss.is_stationary!} label={`KPSS p=${tests.kpss.p_value.toFixed(4)}`} />
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Cointegration */}
            <div className="bg-[#0d0d0d] border border-[#222] p-4">
              <h3 className="text-[10px] font-bold text-[#555] uppercase mb-3">Cointegration</h3>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between text-xs">
                  <span className="text-[#555]">p-value:</span>
                  <Badge ok={result.cointegration.is_cointegrated} label={result.cointegration.coint_p_value.toFixed(4)} />
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-[#555]">Hedge (β):</span>
                  <span className="font-mono">{result.cointegration.hedge_ratio}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-[#555]">R²:</span>
                  <span className="font-mono">{result.cointegration.r_squared}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-[#555]">Spread ADF:</span>
                  <Badge ok={result.cointegration.spread_stationarity.adf.is_stationary} label={`p=${result.cointegration.spread_stationarity.adf.p_value.toFixed(4)}`} />
                </div>
              </div>
            </div>

            {/* Half-life & AR — solo si cointegrado */}
            {isCointegrated && result.half_life && (
              <div className="bg-[#0d0d0d] border border-[#222] p-4">
                <h3 className="text-[10px] font-bold text-[#555] uppercase mb-3">Half-Life (AR)</h3>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#555]">Half-life:</span>
                    <span className="font-bold text-[#00ff88]">{result.half_life.half_life ?? 'N/A'} periods</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-[#555]">AR order:</span>
                    <span className="font-mono">AR({result.half_life.best_order})</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-[#555]">Method:</span>
                    <span className="text-xs">{result.half_life.method}</span>
                  </div>
                  {result.zscore && (
                    <div className="flex justify-between text-xs">
                      <span className="text-[#555]">Window:</span>
                      <span className="font-mono">{result.zscore.window}</span>
                    </div>
                  )}
                  {result.half_life.residuals_white_noise != null && (
                    <div className="flex justify-between items-center mt-2">
                      <span className="text-[#555]">Ljung-Box:</span>
                      <Badge
                        ok={result.half_life.residuals_white_noise}
                        label={result.half_life.residuals_white_noise ? 'Residuos ruido blanco ✓' : 'Residuos no WN'}
                      />
                    </div>
                  )}
                </div>
                {result.half_life.ic_table && (
                  <div className="mt-3 text-[10px] text-gray-600">
                    {result.half_life.ic_table.map((r) => (
                      <span key={r.order} className={`mr-2 ${r.order === result.half_life!.best_order ? 'text-[#00ff88] font-bold' : 'text-[#555]'}`}>
                        AR({r.order}): AIC={r.aic}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Backtest: Equity Curve & KPIs — solo si cointegrado */}
          {isCointegrated && result.backtest && result.backtest.equity_curve.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 bg-[#0a0a0a] border border-[#222] p-4">
                <h3 className="text-[10px] font-bold text-[#b8860b] uppercase mb-3">Equity Curve — Bloomberg</h3>
                <BloombergLineChart
                  data={result.backtest.equity_curve.map((e, i) => ({
                    t: result.backtest!.timestamps[i] ?? i * 86400000,
                    v: e,
                  }))}
                  color="#00c853"
                  height={250}
                />
              </div>
              <div className="bg-[#0d0d0d] border border-[#222] p-4">
                <h3 className="text-[10px] font-bold text-[#555] uppercase mb-3">KPIs</h3>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div className="bg-[#111] border border-[#222] p-2">
                    <p className="text-[10px] text-gray-500 uppercase">Total Return</p>
                    <p className={`font-bold ${result.backtest.kpis.total_return_pct >= 0 ? 'text-[#00ff88]' : 'text-[#ff4444]'}`}>
                      {result.backtest.kpis.total_return_pct.toFixed(2)}%
                    </p>
                  </div>
                  <div className="bg-[#111] border border-[#222] p-2">
                    <p className="text-[10px] text-gray-500 uppercase">Sharpe Ratio</p>
                    <p className="font-bold text-white">{result.backtest.kpis.sharpe_ratio.toFixed(2)}</p>
                  </div>
                  <div className="bg-[#111] border border-[#222] p-2">
                    <p className="text-[10px] text-gray-500 uppercase">Max Drawdown</p>
                    <p className="font-bold text-[#ff4444]">{result.backtest.kpis.max_drawdown_pct.toFixed(2)}%</p>
                  </div>
                  <div className="bg-[#111] border border-[#222] p-2">
                    <p className="text-[10px] text-gray-500 uppercase">Win Rate</p>
                    <p className="font-bold text-white">{result.backtest.kpis.win_rate_pct.toFixed(0)}%</p>
                  </div>
                  <div className="bg-gray-900/50 rounded p-2 col-span-2">
                    <p className="text-[10px] text-gray-500 uppercase">Net PnL / Trades</p>
                    <p className="font-bold text-white">
                      ${result.backtest.kpis.total_net_pnl.toFixed(2)} ({result.backtest.n_trades} trades)
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Price Chart — Bloomberg style */}
          <div className="bg-[#0a0a0a] border border-[#222] p-4">
            <h3 className="text-[10px] font-bold text-[#b8860b] uppercase mb-3">Price — Bloomberg</h3>
            <BloombergMultiLine
              height={300}
              series={Object.entries(result.prices).map(([sym, prices], i) => ({
                key: sym,
                color: i === 0 ? '#ff8c00' : '#00c853',
                data: (result.timestamps || []).map((t, j) => ({ t, v: prices[j] ?? 0 })),
              }))}
            />
          </div>

          {/* Spread Chart — Bloomberg style */}
          <div className="bg-[#0a0a0a] border border-[#222] p-4">
            <h3 className="text-[10px] font-bold text-[#b8860b] uppercase mb-3">Spread (A − β·B) — Bloomberg</h3>
            <BloombergMultiLine
              height={250}
              series={[
                {
                  key: 'Spread',
                  color: '#ff8c00',
                  data: (result.timestamps || []).map((t, i) => ({ t, v: result.spread[i] ?? 0 })),
                },
                ...(isCointegrated && result.zscore
                  ? [
                      {
                        key: 'Mean',
                        color: '#555',
                        data: (result.timestamps || []).map((t, i) => ({
                          t,
                          v: result.zscore!.rolling_mean[i] ?? 0,
                        })),
                      },
                    ]
                  : []),
              ]}
            />
          </div>

          {/* Z-Score Chart with Signals — Bloomberg style */}
          {isCointegrated && result.zscore && (
          <div className="bg-[#0a0a0a] border border-[#222] p-4">
            <h3 className="text-[10px] font-bold text-[#b8860b] uppercase mb-3">Z-Score & Signals — Bloomberg</h3>
            <div className="h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={spreadChartData} margin={{ top: 5, right: 5, left: 5, bottom: 5 }}>
                  <CartesianGrid strokeDasharray={BB_STYLE.grid.strokeDasharray} stroke={BB_STYLE.grid.stroke} />
                  <XAxis dataKey="idx" hide />
                  <YAxis stroke={BB_STYLE.axisStroke} tick={BB_STYLE.tick} width={55} />
                  <Tooltip contentStyle={BB_STYLE.tooltip} />
                  <Legend wrapperStyle={{ fontSize: 10 }} />
                  <ReferenceLine y={2.5} stroke={BB_STYLE.negative} strokeDasharray="2 2" />
                  <ReferenceLine y={-2.5} stroke={BB_STYLE.negative} strokeDasharray="2 2" />
                  <ReferenceLine y={0.5} stroke={BB_STYLE.secondary} strokeDasharray="2 2" />
                  <ReferenceLine y={-0.5} stroke={BB_STYLE.secondary} strokeDasharray="2 2" />
                  <ReferenceLine y={0} stroke="#555" />
                  <Area type="monotone" dataKey="zscore" fill="rgba(255, 149, 0, 0.1)" stroke={BB_STYLE.primary} strokeWidth={2} />
                  <Scatter
                    data={spreadChartData}
                    dataKey="signalZ"
                    fill="#ffb000"
                    shape={(props: { cx?: number; cy?: number; payload?: { signalAction?: string } }) => {
                      const { cx = 0, cy = 0, payload } = props;
                      const isLong = payload?.signalAction === 'LONG_SPREAD';
                      const isShort = payload?.signalAction === 'SHORT_SPREAD';
                      const fill = isLong ? BB_STYLE.secondary : isShort ? BB_STYLE.negative : BB_STYLE.primary;
                      return <circle cx={cx} cy={cy} r={4} fill={fill} stroke="#222" strokeWidth={1} />;
                    }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
          )}

          {/* Signals Table — solo si cointegrado */}
          {isCointegrated && result.zscore && result.zscore.signals.length > 0 && (
            <div className="bg-[#0d0d0d] border border-[#222] p-4">
              <h3 className="text-[10px] font-bold text-[#555] uppercase mb-3">Trading Signals</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#222] text-left text-[#555] text-[10px] uppercase">
                      <th className="py-2 px-3">#</th>
                      <th className="py-2 px-3">Candle</th>
                      <th className="py-2 px-3">Action</th>
                      <th className="py-2 px-3">Z-Score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.zscore.signals.map((s, i) => (
                      <tr key={i} className="border-b border-[#1a1a1a]">
                        <td className="py-1.5 px-3 text-[#555]">{i + 1}</td>
                        <td className="py-1.5 px-3 font-mono">{s.idx}</td>
                        <td className="py-1.5 px-3">
                          <span className={`px-2 py-0.5 rounded text-xs font-bold ${
                            s.action === 'LONG_SPREAD' ? 'text-[#00ff88] border border-[#00ff88]/50' :
                            s.action === 'SHORT_SPREAD' ? 'text-[#ff4444] border border-[#ff4444]/50' :
                            'text-[#888]'
                          }`}>
                            {s.action}
                          </span>
                        </td>
                        <td className="py-1.5 px-3 font-mono">{s.z}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
