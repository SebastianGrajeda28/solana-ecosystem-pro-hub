const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

const FETCH_TIMEOUT = 45000; // 45 segundos

async function fetchWithTimeout(url: string, options: RequestInit = {}, timeout = FETCH_TIMEOUT) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    clearTimeout(id);
    return res;
  } catch (e) {
    clearTimeout(id);
    if (e instanceof Error && e.name === 'AbortError') {
      throw new Error('La solicitud tardó demasiado. CoinGecko puede estar limitando. Espera 1-2 min y REINTENTAR.');
    }
    throw e;
  }
}

export async function fetchFullData() {
  try {
    const res = await fetchWithTimeout(`${API}/api/v1/data/full`, { cache: 'no-store' });
    if (!res.ok) {
      if (res.status === 429) {
        throw new Error('Límite de peticiones alcanzado. Espera 1-2 minutos.');
      }
      const body = await res.json().catch(() => ({}));
      const msg = (body as { error?: string })?.error;
      throw new Error(msg || 'Error al cargar datos del servidor.');
    }
    return res.json();
  } catch (e) {
    if (e instanceof Error && (e.message === 'Failed to fetch' || e.message.includes('NetworkError'))) {
      throw new Error('No se pudo conectar al backend. ¿Está Docker en ejecución?');
    }
    throw e;
  }
}

export async function fetchOHLCV(symbol: string, interval = '1d', limit = 90) {
  const res = await fetchWithTimeout(
    `${API}/api/v1/data/ohlcv/${symbol}/${interval}?limit=${limit}`,
    { cache: 'no-store' },
    20000
  );
  if (!res.ok) throw new Error(`Failed to fetch OHLCV for ${symbol}`);
  return res.json();
}

export async function fetchTVL() {
  const res = await fetch(`${API}/api/v1/fundamentals/tvl`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to fetch TVL data');
  return res.json();
}

export async function fetchPairAnalysis(
  symA: string,
  symB: string,
  interval = '1d',
  limit = 90,
  feePct = 0.001,
  slippagePct = 0.001
) {
  const params = new URLSearchParams({
    interval,
    limit: String(limit),
    fee_pct: String(feePct),
    slippage_pct: String(slippagePct),
  });
  const res = await fetch(
    `${API}/api/v1/analysis/pair/${symA}/${symB}?${params}`,
    { cache: 'no-store' }
  );
  if (!res.ok) throw new Error('Pair analysis failed');
  return res.json();
}

export async function fetchClusters(force = false) {
  try {
    const url = `${API}/api/v1/analysis/cluster${force ? '?force=1' : ''}`;
    const res = await fetchWithTimeout(
      url,
      { cache: 'no-store' },
      180000
    );
    if (!res.ok) {
      if (res.status === 429) throw new Error('Límite de peticiones alcanzado. Espera 1-2 minutos.');
      const body = await res.json().catch(() => ({}));
      throw new Error((body as { error?: string })?.error || 'Clustering failed');
    }
    return res.json();
  } catch (e) {
    if (e instanceof Error && (e.message === 'Failed to fetch' || e.message.includes('NetworkError'))) {
      throw new Error('No se pudo conectar al backend. ¿Está Docker en ejecución?');
    }
    throw e;
  }
}
