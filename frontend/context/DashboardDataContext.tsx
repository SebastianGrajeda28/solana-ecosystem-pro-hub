'use client';

import { createContext, useContext, useState, useCallback, useEffect, ReactNode } from 'react';
import { fetchFullData, fetchOHLCV } from '@/lib/api';

interface Token {
  name: string;
  symbol: string;
  coingecko: { price: number; mcap: number; vol: number; fdv?: number; sparkline: number[] };
  binance: { '1h': number[]; '4h': number[]; '1d': number[] };
}

interface SectorData {
  [sector: string]: Token[];
}

interface OHLCVItem {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v?: number;
}

interface DashboardDataContextType {
  sectors: SectorData | null;
  loading: boolean;
  error: string | null;
  lastUpdate: Date | null;
  selectedSector: string;
  selectedToken: Token | null;
  compareToken: Token | null;
  source: 'binance' | 'coingecko';
  interval: '1h' | '4h' | '1d';
  ohlcvData: OHLCVItem[];
  ohlcvCompare: OHLCVItem[];
  ohlcvLoading: boolean;
  ohlcvError: string | null;
  setSelectedSector: (s: string) => void;
  setSelectedToken: (t: Token | null) => void;
  setCompareToken: (t: Token | null) => void;
  setSource: (s: 'binance' | 'coingecko') => void;
  setInterval: (i: '1h' | '4h' | '1d') => void;
  loadData: () => Promise<void>;
  loadOhlcv: () => Promise<void>;
}

const DashboardDataContext = createContext<DashboardDataContextType | null>(null);

export function DashboardDataProvider({ children }: { children: ReactNode }) {
  const [sectors, setSectors] = useState<SectorData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);
  const [selectedSector, setSelectedSector] = useState('Majors');
  const [selectedToken, setSelectedToken] = useState<Token | null>(null);
  const [compareToken, setCompareToken] = useState<Token | null>(null);
  const [source, setSource] = useState<'binance' | 'coingecko'>('binance');
  const [interval, setInterval] = useState<'1h' | '4h' | '1d'>('1d');
  const [ohlcvData, setOhlcvData] = useState<OHLCVItem[]>([]);
  const [ohlcvCompare, setOhlcvCompare] = useState<OHLCVItem[]>([]);
  const [ohlcvLoading, setOhlcvLoading] = useState(false);
  const [ohlcvError, setOhlcvError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchFullData();
      setSectors(data.sectors);
      const first = data.sectors['Majors']?.[0] || data.sectors['DeFi']?.[0];
      if (first) setSelectedToken(first);
      setLastUpdate(new Date());
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Error al cargar datos');
    }
    setLoading(false);
  }, []);

  const loadOhlcv = useCallback(async () => {
    const token = selectedToken;
    if (!token || source !== 'binance') return;
    setOhlcvLoading(true);
    setOhlcvError(null);
    try {
      const limit = interval === '1d' ? 90 : interval === '4h' ? 90 : 168;
      const res = await fetchOHLCV(token.symbol, interval, limit);
      const primary = res.data && Array.isArray(res.data) ? res.data : [];
      setOhlcvData(primary);
      if (compareToken) {
        const res2 = await fetchOHLCV(compareToken.symbol, interval, limit);
        const secondary = res2.data && Array.isArray(res2.data) ? res2.data : [];
        setOhlcvCompare(secondary);
      } else {
        setOhlcvCompare([]);
      }
    } catch (e: unknown) {
      setOhlcvError(e instanceof Error ? e.message : 'Error al cargar OHLCV');
    }
    setOhlcvLoading(false);
  }, [selectedToken, compareToken, source, interval]);

  // Al cambiar token primario o compare, recargar OHLCV para mostrar la gráfica correcta
  useEffect(() => {
    if (!sectors || !selectedToken || source !== 'binance') return;
    loadOhlcv();
  }, [sectors, selectedToken?.symbol, compareToken?.symbol, source, interval, loadOhlcv]);

  return (
    <DashboardDataContext.Provider
      value={{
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
      }}
    >
      {children}
    </DashboardDataContext.Provider>
  );
}

export function useDashboardData() {
  const ctx = useContext(DashboardDataContext);
  if (!ctx) throw new Error('useDashboardData must be used within DashboardDataProvider');
  return ctx;
}
