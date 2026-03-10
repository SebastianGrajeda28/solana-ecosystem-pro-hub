'use client';

import { useEffect, useRef } from 'react';
import {
  createChart,
  IChartApi,
  ISeriesApi,
  CandlestickData,
  LineData,
  Time,
  ColorType,
  CandlestickSeries,
  LineSeries,
  HistogramSeries,
} from 'lightweight-charts';
import { fmtPrice, fmtVolumeCompact } from '@/lib/format';

/* Estilo Bloomberg Terminal: fondo negro (#0a0a0a), texto ámbar (#FF8C00), candlesticks verde/rojo */
const BB_THEME = {
  layout: {
    background: { type: ColorType.Solid, color: '#0a0a0a' },
    textColor: '#b8860b',
  },
  grid: {
    vertLines: { color: '#1a1a1a' },
    horzLines: { color: '#1a1a1a' },
  },
  crosshair: {
    vertLine: { color: '#ff8c00' },
    horzLine: { color: '#ff8c00' },
  },
  rightPriceScale: {
    borderColor: '#333',
    scaleMargins: { top: 0.1, bottom: 0.2 },
  },
  timeScale: {
    borderColor: '#333',
    timeVisible: true,
    secondsVisible: false,
  },
};

const CHART_HEIGHT = 380;

interface OHLCItem {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v?: number;
}

interface BloombergChartProps {
  data: OHLCItem[];
  symbol?: string;
  height?: number;
  showVolume?: boolean;
  type?: 'candle' | 'line';
  lineColor?: string;
}

export function BloombergChart({ data, symbol = '', height = CHART_HEIGHT, showVolume = false, type = 'candle', lineColor = '#ff8c00' }: BloombergChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | ISeriesApi<'Line'> | null>(null);
  const chartTypeRef = useRef<string>(type);

  useEffect(() => {
    if (!containerRef.current) return;
    if (!data.length) {
      chartRef.current?.remove();
      chartRef.current = null;
      seriesRef.current = null;
      return;
    }

    const formattedCandle: CandlestickData[] = type === 'candle' ? data.map((d) => ({
      time: (d.t / 1000) as Time,
      open: d.o,
      high: d.h,
      low: d.l,
      close: d.c,
    })) : [];
    const formattedLine: LineData[] = data.map((d) => ({ time: (d.t / 1000) as Time, value: d.c }));

    // Reusar chart si mismo tipo y ya existe (evita flicker al actualizar datos)
    if (chartRef.current && seriesRef.current && chartTypeRef.current === type) {
      (seriesRef.current as unknown as { setData: (d: CandlestickData[] | LineData[]) => void }).setData(
        type === 'candle' ? formattedCandle : formattedLine
      );
      chartRef.current.timeScale().fitContent();
      return;
    }

    chartRef.current?.remove();
    chartRef.current = null;
    seriesRef.current = null;
    chartTypeRef.current = type;

    // Formato unificado en-US (punto decimal, coma miles)
    const priceFormatter = (p: number) => fmtPrice(p);

    const chart = createChart(containerRef.current, {
      ...BB_THEME,
      width: containerRef.current.clientWidth,
      height,
      localization: {
        priceFormatter,
      },
    });

    chartRef.current = chart;

    if (type === 'candle') {
      const candleSeries = chart.addSeries(CandlestickSeries, {
        upColor: '#00c853',
        downColor: '#ff1744',
        borderDownColor: '#ff1744',
        borderUpColor: '#00c853',
        wickDownColor: '#ff1744',
        wickUpColor: '#00c853',
      });

      const formatted: CandlestickData[] = data.map((d) => ({
        time: (d.t / 1000) as Time,
        open: d.o,
        high: d.h,
        low: d.l,
        close: d.c,
      }));

      candleSeries.setData(formatted);
      seriesRef.current = candleSeries;

      if (showVolume && data.some((d) => (d as OHLCItem & { v?: number }).v)) {
        const volumeSeries = chart.addSeries(HistogramSeries, {
          color: '#ff8c0040',
          priceFormat: {
            type: 'custom',
            formatter: (v: number) => fmtVolumeCompact(v),
            tickmarksFormatter: (v: number) => fmtVolumeCompact(v),
            minMove: 1,
          },
          priceScaleId: '',
        });
        volumeSeries.priceScale().applyOptions({
          scaleMargins: { top: 0.8, bottom: 0 },
          borderVisible: false,
        });
        // Volumen en USD (Binance devuelve volumen en base; USD ≈ vol * close)
        volumeSeries.setData(
          data.map((d) => {
            const v = (d as OHLCItem & { v?: number }).v ?? 0;
            const usdVol = v * d.c;
            return {
              time: (d.t / 1000) as Time,
              value: usdVol,
              color: d.c >= d.o ? 'rgba(0,200,83,0.5)' : 'rgba(255,23,68,0.5)',
            };
          })
        );
      }
    } else {
      const lineSeries = chart.addSeries(LineSeries, {
        color: lineColor,
        lineWidth: 2,
      });

      const formatted: LineData[] = data.map((d) => ({
        time: (d.t / 1000) as Time,
        value: d.c,
      }));

      lineSeries.setData(formatted);
      seriesRef.current = lineSeries;
    }

    chart.timeScale().fitContent();

    const handleResize = () => {
      if (containerRef.current && chartRef.current) {
        chartRef.current.applyOptions({ width: containerRef.current.clientWidth });
      }
    };

    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, [data, symbol, height, showVolume, type, lineColor]);

  return (
    <div className="bloomberg-chart-wrapper" style={{ fontFamily: 'JetBrains Mono, ui-monospace, monospace' }}>
      {symbol && (
        <div className="text-[10px] text-[#b8860b] uppercase tracking-widest mb-1 font-bold">{symbol} — OHLC</div>
      )}
      <div ref={containerRef} className="w-full" style={{ minHeight: height }} />
    </div>
  );
}

interface MultiLineProps {
  series: { key: string; color: string; data: { t: number; v: number }[] }[];
  height?: number;
}

export function BloombergLineChart({
  data,
  color = '#ff8c00',
  height = CHART_HEIGHT,
}: {
  data: { t: number; v: number }[];
  color?: string;
  height?: number;
}) {
  const lineData = data.map((d) => ({ t: d.t, o: d.v, h: d.v, l: d.v, c: d.v }));
  return <BloombergChart data={lineData} height={height} type="line" lineColor={color} />;
}

export function BloombergMultiLine({ series, height = CHART_HEIGHT }: MultiLineProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    const validSeries = series.filter((s) => s.data && s.data.length > 0);
    if (!containerRef.current || !validSeries.length) return;

    const chart = createChart(containerRef.current, {
      ...BB_THEME,
      width: containerRef.current.clientWidth,
      height,
      localization: { priceFormatter: fmtPrice },
      rightPriceScale: {
        ...BB_THEME.rightPriceScale,
        visible: true,
      },
      leftPriceScale: {
        borderColor: '#333',
        visible: validSeries.length > 1,
        scaleMargins: { top: 0.1, bottom: 0.2 },
      },
    });

    chartRef.current = chart;

    validSeries.forEach((s, i) => {
      // First series → right scale, second → left scale (independent Y axes)
      const lineSeries = chart.addSeries(LineSeries, {
        color: s.color,
        lineWidth: 2,
        priceScaleId: i === 0 ? 'right' : 'left',
        lastValueVisible: true,
        priceLineVisible: true,
      });
      lineSeries.setData(
        s.data.map((d) => ({
          time: (d.t / 1000) as Time,
          value: d.v,
        }))
      );
    });

    chart.timeScale().fitContent();

    const handleResize = () => {
      if (containerRef.current && chartRef.current) {
        chartRef.current.applyOptions({ width: containerRef.current.clientWidth });
      }
    };

    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      chart.remove();
      chartRef.current = null;
    };
  }, [series, height]);

  return <div ref={containerRef} className="w-full" style={{ minHeight: height }} />;
}
