'use client';

import { createContext, useContext, useState, useCallback, ReactNode } from 'react';
import { fetchClusters } from '@/lib/api';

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
  error?: string;
}

interface ClusterDataContextType {
  clusterResult: ClusterResult | null;
  loading: boolean;
  error: string;
  loadClusters: (force?: boolean) => Promise<void>;
  clearClusters: () => void;
}

const ClusterDataContext = createContext<ClusterDataContextType | null>(null);

export function ClusterDataProvider({ children }: { children: ReactNode }) {
  const [clusterResult, setClusterResult] = useState<ClusterResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadClusters = useCallback(async (force = false) => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchClusters(force);
      if (data?.error) {
        setError(data.error);
      } else {
        setClusterResult(data);
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Clustering failed';
      setError(msg.includes('tardó demasiado')
        ? 'Timeout. El clustering suele tardar 30-60 seg. Reintenta; si persiste, revisa que el backend esté activo.'
        : msg);
    } finally {
      setLoading(false);
    }
  }, []);

  const clearClusters = useCallback(() => {
    setClusterResult(null);
    setError('');
  }, []);

  return (
    <ClusterDataContext.Provider
      value={{
        clusterResult,
        loading,
        error,
        loadClusters,
        clearClusters,
      }}
    >
      {children}
    </ClusterDataContext.Provider>
  );
}

export function useClusterData() {
  const ctx = useContext(ClusterDataContext);
  if (!ctx) throw new Error('useClusterData must be used within ClusterDataProvider');
  return ctx;
}
