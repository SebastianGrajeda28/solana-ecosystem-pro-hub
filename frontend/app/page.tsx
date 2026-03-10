'use client';

import Link from 'next/link';
import { useDashboardData } from '@/context/DashboardDataContext';
import { PIPELINE_SHORT } from '@/lib/pipeline';
import { fmtCompact, fmtPrice } from '@/lib/format';
import { BloombergChart, BloombergMultiLine } from '@/components/BloombergChart';

const DATA_SOURCES = [
  {
    id: 'coingecko',
    name: 'CoinGecko',
    desc: 'Precios, MCap, Volumen 24h, tendencia 7d. API gratuita líder, 13M+ tokens.',
    url: 'api.coingecko.com',
    color: '#8dc351',
    free: true,
  },
  {
    id: 'binance',
    name: 'Binance',
    desc: 'Velas OHLCV 1h, 4h, 1d. API pública sin clave, datos de exchange #1 por volumen.',
    url: 'api.binance.com',
    color: '#f0b90b',
    free: true,
  },
  {
    id: 'defillama',
    name: 'DefiLlama',
    desc: 'TVL por protocolo (usado en Clustering). Open-source, 100% gratuito.',
    url: 'api.llama.fi',
    color: '#00ff88',
    free: true,
  },
  {
    id: 'geckoterminal',
    name: 'GeckoTerminal',
    desc: 'Liquidez DEX real en pools Solana (Raydium, Orca). Datos on-chain.',
    url: 'api.geckoterminal.com',
    color: '#ff8c00',
    free: true,
  },
];

export default function DashboardPage() {
  const {
    sectors,
    loading,
    error,
    lastUpdate,
    selectedSector,
    selectedToken,
    compareToken,
    source,
    interval,
    ohlcvData,
    ohlcvCompare,
    ohlcvLoading,
    ohlcvError,
    setSelectedSector,
    setSelectedToken,
    setCompareToken,
    setSource,
    setInterval,
    loadData,
    loadOhlcv,
  } = useDashboardData();

  const allTokens = sectors ? Object.values(sectors).flat() : [];

  // Datos para sparkline CoinGecko (linea, sin OHLC)
  const sparklineSeries = (() => {
    if (!selectedToken || source !== 'coingecko') return [];
    const prices = selectedToken.coingecko.sparkline || [];
    const now = Date.now();
    const step = (7 * 24 * 60 * 60 * 1000) / Math.max(prices.length, 1);
    const primary = {
      key: selectedToken.symbol,
      color: '#ff8c00',
      data: prices.map((v, i) => ({ t: Math.floor((now - (prices.length - i) * step) / 1000) * 1000, v })),
    };
    if (!compareToken) return [primary];
    const comparePrices = compareToken.coingecko.sparkline || [];
    const primaryLen = primary.data.length;
    const secondary = {
      key: compareToken.symbol,
      color: '#00c853',
      data: comparePrices.map((v, i) => ({
        t: Math.floor((now - (primaryLen - i) * step) / 1000) * 1000,
        v,
      })),
    };
    return [primary, secondary];
  })();

  // Precio unificado: mismo dato que el gráfico cuando Binance (últ. cierre OHLCV)
  const displayPrice =
    source === 'binance' && ohlcvData.length > 0
      ? (ohlcvData[ohlcvData.length - 1]?.c ?? selectedToken?.coingecko.price ?? 0)
      : (selectedToken?.coingecko.price ?? 0);

  return (
    <div className="space-y-4">
      {/* Bloques: Fuentes de datos (gratuitas) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {DATA_SOURCES.map((s) => (
          <div
            key={s.id}
            className="bg-[#0d0d0d] border border-[#222] p-4 flex flex-col"
          >
            <div className="flex items-center justify-between">
              <div
                className="w-10 h-10 flex items-center justify-center text-lg"
                style={{ backgroundColor: `${s.color}22`, color: s.color }}
              >
                {s.id === 'coingecko' ? '🦎' : s.id === 'binance' ? '📊' : s.id === 'geckoterminal' ? '📈' : '🦙'}
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`w-2 h-2 rounded-full ${
                    sectors ? 'bg-[#00ff88]' : loading ? 'bg-[#ffb000] animate-pulse' : 'bg-[#555]'
                  }`}
                  title={sectors ? 'Conectado' : loading ? 'Cargando' : 'Esperando'}
                />
              </div>
            </div>
            <p className="text-xs font-bold text-[#e5e5e5] mt-3">{s.name}</p>
            <p className="text-[10px] text-[#555] mt-1 leading-relaxed flex-1">{s.desc}</p>
            <p className="text-[10px] text-[#444] mt-2 font-mono">{s.url}</p>
          </div>
        ))}
      </div>

      {/* Pipeline + Botón SYNC */}
      <div className="bg-[#0d0d0d] border border-[#222] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[#e5e5e5] uppercase tracking-wider">Solana Ecosystem</h2>
            <p className="text-[9px] text-[#444] mt-1 font-mono">{PIPELINE_SHORT}</p>
            <p className="text-[10px] text-[#555] mt-1">
              {loading
                ? 'Sincronizando...'
                : lastUpdate
                  ? `Datos del ${lastUpdate.toLocaleTimeString()}`
                  : 'Pulsa SYNC para cargar'}
            </p>
          </div>
          <button
            onClick={loadData}
            disabled={loading}
            className="px-5 py-2.5 text-xs font-bold bg-[#00ff88] text-black hover:bg-[#00cc6a] transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            SYNC
          </button>
        </div>
        {error && (
          <div className="flex flex-wrap items-center gap-2 mt-2">
            <p className="text-[10px] text-[#ff4444]">{error}</p>
            <button
              onClick={loadData}
              disabled={loading}
              className="px-4 py-1.5 text-xs font-bold bg-[#ffb000] text-black hover:bg-[#e69e00] transition disabled:opacity-50"
            >
              REINTENTAR
            </button>
          </div>
        )}
      </div>

      {sectors && (
        <div className="grid grid-cols-[340px_1fr] gap-4">
          <div className="bg-[#0d0d0d] border border-[#222] p-4 space-y-4">
            <div className="flex gap-1 flex-wrap">
              {Object.keys(sectors).map((s) => (
                <button
                  key={s}
                  onClick={() => setSelectedSector(s)}
                  className={`px-2 py-1 text-[10px] font-bold uppercase transition ${
                    selectedSector === s
                      ? 'bg-[#00ff88] text-black'
                      : 'bg-[#111] text-[#555] hover:text-[#888]'
                  }`}
                >
                  {s} ({sectors[s].length})
                </button>
              ))}
            </div>

            <div>
              <p className="text-[10px] text-[#00ff88] font-bold uppercase mb-2">Primary</p>
              <div className="grid grid-cols-3 gap-1 max-h-28 overflow-y-auto">
                {sectors[selectedSector]?.map((t) => (
                  <button
                    key={t.symbol}
                    onClick={() => setSelectedToken(t)}
                    className={`px-2 py-1 text-[10px] transition ${
                      selectedToken?.symbol === t.symbol
                        ? 'bg-[#00ff88] text-black font-bold'
                        : 'bg-[#111] text-[#888] hover:bg-[#1a1a1a]'
                    }`}
                  >
                    {t.symbol}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-[10px] text-[#9945FF] font-bold uppercase mb-2">Compare</p>
              <div className="grid grid-cols-3 gap-1 max-h-28 overflow-y-auto">
                {allTokens
                  .filter((t) => t.symbol !== selectedToken?.symbol)
                  .map((t) => (
                    <button
                      key={t.symbol}
                      onClick={() => setCompareToken(compareToken?.symbol === t.symbol ? null : t)}
                      className={`px-2 py-1 text-[10px] transition ${
                        compareToken?.symbol === t.symbol
                          ? 'bg-[#9945FF] text-white font-bold'
                          : 'bg-[#111] text-[#888] hover:bg-[#1a1a1a]'
                      }`}
                    >
                      {t.symbol}
                    </button>
                  ))}
              </div>
              {compareToken && (
                <button
                  onClick={() => setCompareToken(null)}
                  className="w-full mt-2 py-1 text-[10px] text-[#ff4444] hover:bg-[#1a1a1a]"
                >
                  Clear
                </button>
              )}
            </div>

            {selectedToken && compareToken && (
              <Link
                href={`/pairs?a=${selectedToken.symbol}&b=${compareToken.symbol}`}
                className="block w-full text-center py-2 text-xs font-bold bg-[#00ff88] text-black hover:bg-[#00cc6a] transition"
              >
                ANALYZE: {selectedToken.symbol}/{compareToken.symbol}
              </Link>
            )}
          </div>

          <div className="bg-[#0d0d0d] border border-[#222] p-4 space-y-4">
            <div className="flex gap-2 border-b border-[#222] pb-3 flex-wrap items-center">
              {(['binance', 'coingecko'] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setSource(s)}
                  className={`px-3 py-1 text-[10px] font-bold uppercase ${
                    source === s ? 'bg-[#333] text-white' : 'text-[#555] hover:text-[#888]'
                  }`}
                >
                  {s === 'binance' ? 'Binance' : 'CoinGecko 7D'}
                </button>
              ))}
              {source === 'binance' && (
                <>
                  <div className="flex gap-1">
                    {(['1h', '4h', '1d'] as const).map((i) => (
                      <button
                        key={i}
                        onClick={() => setInterval(i)}
                        className={`px-2 py-1 text-[10px] font-bold ${
                          interval === i ? 'bg-[#333] text-white' : 'text-[#555]'
                        }`}
                      >
                        {i.toUpperCase()}
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={loadOhlcv}
                    disabled={ohlcvLoading || !selectedToken}
                    className="ml-auto px-4 py-1.5 text-[10px] font-bold bg-[#ff8c00] text-black hover:bg-[#e67a00] transition disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {ohlcvLoading ? 'Cargando...' : 'SYNC OHLCV'}
                  </button>
                </>
              )}
            </div>

            {selectedToken && (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <div className="bg-[#111] border-l-2 border-[#00ff88] p-3">
                  <p className="text-[10px] text-[#555] uppercase">
                    Price {source === 'binance' && ohlcvData.length > 0 ? '(últ. cierre)' : '(CoinGecko)'}
                  </p>
                  <p className="text-sm font-bold text-[#e5e5e5]">{fmtPrice(displayPrice)}</p>
                </div>
                <div className="bg-[#111] border-l-2 border-[#00ff88] p-3">
                  <p className="text-[10px] text-[#555] uppercase">MCap</p>
                  <p className="text-sm font-bold text-[#e5e5e5]">{fmtCompact(selectedToken.coingecko.mcap)}</p>
                </div>
                {selectedToken.coingecko.fdv != null && (
                  <div className="bg-[#111] border-l-2 border-[#9945FF] p-3">
                    <p className="text-[10px] text-[#555] uppercase">FDV</p>
                    <p className="text-sm font-bold text-[#e5e5e5]">{fmtCompact(selectedToken.coingecko.fdv)}</p>
                  </div>
                )}
                <div className="bg-[#111] border-l-2 border-[#00ff88] p-3">
                  <p className="text-[10px] text-[#555] uppercase">Vol 24h</p>
                  <p className="text-sm font-bold text-[#e5e5e5]">{fmtCompact(selectedToken.coingecko.vol)}</p>
                </div>
              </div>
            )}

            <div className="bg-[#0a0a0a] border border-[#222] p-2 relative">
              {source === 'binance' && ohlcvData.length > 0 && (
                compareToken && ohlcvCompare.length > 0 ? (
                  <BloombergMultiLine
                    height={360}
                    series={[
                      {
                        key: selectedToken!.symbol,
                        color: '#ff8c00',
                        data: ohlcvData.map((d) => ({ t: d.t, v: d.c })),
                      },
                      {
                        key: compareToken.symbol,
                        color: '#00c853',
                        data: ohlcvCompare.map((d) => ({ t: d.t, v: d.c })),
                      },
                    ]}
                  />
                ) : (
                  <BloombergChart
                    symbol={selectedToken!.symbol}
                    data={ohlcvData}
                    height={360}
                    type="candle"
                    showVolume
                  />
                )
              )}
              {source === 'coingecko' && sparklineSeries.length > 0 && (
                <BloombergMultiLine height={360} series={sparklineSeries} />
              )}
              {source === 'binance' && ohlcvData.length === 0 && !ohlcvError && (
                <div className="h-[360px] flex flex-col items-center justify-center text-[#555] text-xs gap-3">
                  <span>
                    {ohlcvLoading
                      ? 'Cargando OHLCV...'
                      : selectedToken
                        ? 'Pulsa SYNC OHLCV para cargar la gráfica'
                        : 'Selecciona un token'}
                  </span>
                  {ohlcvLoading && <span className="text-[10px] text-[#444]">Puede tardar 10-20 seg</span>}
                  {selectedToken && !ohlcvLoading && (
                    <button
                      onClick={loadOhlcv}
                      className="px-4 py-2 text-xs font-bold bg-[#ff8c00] text-black hover:bg-[#e67a00]"
                    >
                      SYNC OHLCV
                    </button>
                  )}
                </div>
              )}
              {source === 'binance' && ohlcvError && (
                <div className="h-[360px] flex flex-col items-center justify-center text-[#ff4444] text-xs gap-2">
                  <span>{ohlcvError}</span>
                  <button
                    onClick={loadOhlcv}
                    className="px-4 py-2 text-xs font-bold bg-[#ffb000] text-black hover:bg-[#e69e00]"
                  >
                    REINTENTAR OHLCV
                  </button>
                </div>
              )}
              {source === 'coingecko' && sparklineSeries.length === 0 && (
                <div className="h-[360px] flex items-center justify-center text-[#555] text-xs">
                  Sin datos 7d
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {!sectors && (
        <div className="bg-[#0d0d0d] border border-[#222] p-16 text-center">
          <p className="text-3xl text-[#333] mb-4">◆</p>
          {loading ? (
            <>
              <p className="text-sm text-[#555]">
                Cargando datos (CoinGecko + Binance)...
              </p>
              <p className="text-[10px] text-[#444] mt-2">Puede tardar 30-60 seg.</p>
            </>
          ) : error ? (
            <>
              <p className="text-sm text-[#ff4444] mb-4">{error}</p>
              <button
                onClick={loadData}
                className="px-6 py-2 text-xs font-bold bg-[#ffb000] text-black hover:bg-[#e69e00] transition"
              >
                REINTENTAR
              </button>
            </>
          ) : (
            <>
              <p className="text-sm text-[#555] mb-4">
                Pulsa SYNC para cargar tokens y datos de mercado.
              </p>
              <button
                onClick={loadData}
                disabled={loading}
                className="px-6 py-3 text-sm font-bold bg-[#00ff88] text-black hover:bg-[#00cc6a] transition disabled:opacity-50"
              >
                SYNC
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
