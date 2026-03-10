from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
import httpx
import asyncio
import os
import json
import time
from pathlib import Path
from typing import Dict, List, Any

app = FastAPI(title="Solana Pro Hub API v2 — Pairs Trading Engine")

_cors_origins = os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in _cors_origins if o.strip()],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
async def health():
    return {"status": "ok"}


# ─── Token Maps ───
SOLANA_BINANCE_MAP = {
    "DeFi": ["SOL", "JUP", "RAY", "JTO", "DRIFT", "TNSR", "PYTH"],
    "DePIN": ["RENDER", "HNT", "IO", "AR"],
    "Memecoins": ["WIF", "BONK", "POPCAT", "MEW", "BOME", "MYRO", "PNUT"],
}
STABLES = {"USDT", "USDC", "DAI", "FDUSD", "TUSD", "PYUSD", "USDS", "USTC"}
# Majors: cryptos conocidas con APIs reales (CoinGecko ids)
MAJOR_COIN_IDS = "bitcoin,ethereum,avalanche-2,tether,usd-coin"

BINANCE_API = "https://api.binance.com/api/v3/klines"
COINGECKO_API = "https://api.coingecko.com/api/v3"
COINGECKO_MARKETS = "https://api.coingecko.com/api/v3/coins/markets"
DEFILLAMA_API = "https://api.llama.fi"
GECKOTERMINAL_API = "https://api.geckoterminal.com/api/v2"

# Mapa token -> dirección Solana para GeckoTerminal (liquidez DEX)
SOLANA_TOKEN_ADDRESSES: Dict[str, str] = {
    "SOL": "So11111111111111111111111111111111111111112",
    "JUP": "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    "RAY": "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R",
    "BONK": "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    "WIF": "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
    "PYTH": "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3",
    "JTO": "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL",
    "ORCA": "orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE",
    "DRIFT": "DriFtupJYLT8bKmE6fvVdKcVfXzNYX4j9nFjLpfgPjH",
    "TNSR": "TNSRxcUxoT9xBG3de7PiJyTDYu7kskLqcpddxnEJAs6",
    "RENDER": "rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof",
    "HYPE": "98sMhvDwXj1RQi5c5Mndm3vPe9cBqPrbLaufMXFNMh5g",
    "POPCAT": "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr",
    "MEW": "MEW1gQWJ3nEXg2qgERiKu7FAFj79PHvQVREQUzScPP5",
    "W": "85VBFQZC9TZkfaptBWjvUw7YbZjy52A6mjtPGjstQAmQ",  # Wormhole
    "MNDE": "MNDEFzGvMt87ueuHvVU9VcTqsAP5b3fTGPsHuuPA5ey",  # Marinade
    "HNT": "hntyVPKYVdJghDXxGar2sEU47n4k6MTgPiy7H4mwyas",  # Helium
    "JLP": "27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4",  # Jupiter LP
    "BOME": "6cXFHzKpsyUrmuXLKBVVLj1qzYMbnBDHdNFQBBo4Ny4s",
    "MYRO": "HhJpBhRRn4g56VsyLuT8DL5Bv31HkXqsrahTTUCZeZg4",
    "PNUT": "7jYfnjn3jHWmUhhgfkZ9uUEKroH3Zz1BvF8RmVQHm86D",
}

# DefiLlama: protocol slug/name → token symbol (para TVL cuando symbol no coincide)
DEFILLAMA_PROTOCOL_TO_SYMBOL: Dict[str, str] = {
    "raydium": "RAY", "jupiter": "JUP", "jito": "JTO", "orca": "ORCA",
    "marinade": "MNDE", "drift": "DRIFT", "tensor": "TNSR", "phoenix": "PHB",
    "lido": "STSOL", "meteora": "METEORA", "marginfi": "MARGIN",
    "kamino": "KMNQ", "parcl": "PRCL", "pump-fun": "PUMP",
}

# Cache de clustering (JSON): TTL 10 min
DATA_DIR = Path(__file__).parent / "data"
CLUSTER_CACHE_FILE = DATA_DIR / "clusters_cache.json"
CLUSTER_CACHE_TTL = 600  # segundos


# ─── Helpers ───
def _safe_float(val: Any, default: float = 0.0) -> float:
    """Convierte valor API a float de forma segura."""
    if val is None:
        return default
    try:
        return float(val)
    except (TypeError, ValueError):
        return default


async def _fetch_binance(client: httpx.AsyncClient, symbol: str, interval: str, limit: int = 30):
    try:
        res = await client.get(
            BINANCE_API,
            params={"symbol": f"{symbol}USDT", "interval": interval, "limit": limit},
            timeout=5.0,
        )
        if res.status_code == 200:
            return [float(k[4]) for k in res.json()]  # close prices
    except Exception:
        pass
    return []


async def _fetch_binance_ohlcv(client: httpx.AsyncClient, symbol: str, interval: str = "1d", limit: int = 90):
    """Return list of {t, o, h, l, c, v} dicts."""
    try:
        res = await client.get(
            BINANCE_API,
            params={"symbol": f"{symbol}USDT", "interval": interval, "limit": limit},
            timeout=8.0,
        )
        if res.status_code == 200:
            return [
                {"t": int(k[0]), "o": float(k[1]), "h": float(k[2]), "l": float(k[3]), "c": float(k[4]), "v": float(k[5])}
                for k in res.json()
            ]
    except Exception:
        pass
    return []


async def _fetch_geckoterminal_liquidity(client: httpx.AsyncClient, address: str) -> float:
    """Suma reserve_in_usd de los top pools del token en Solana (liquidez DEX real)."""
    try:
        url = f"{GECKOTERMINAL_API}/networks/solana/tokens/{address}/pools"
        res = await client.get(url, params={"page": 1}, timeout=8.0)
        if res.status_code != 200:
            return 0.0
        data = res.json()
        pools = data.get("data") or []
        total = 0.0
        for p in pools[:15]:  # Top 15 pools
            attrs = p.get("attributes", {})
            reserve = attrs.get("reserve_in_usd")
            if reserve:
                total += float(reserve)
        return total
    except Exception:
        return 0.0


async def _get_solana_address(client: httpx.AsyncClient, gecko_id: str) -> str | None:
    """Obtiene dirección Solana desde CoinGecko /coins/{id}."""
    try:
        res = await client.get(
            f"{COINGECKO_API}/coins/{gecko_id}",
            params={"localization": "false", "community_data": "false", "developer_data": "false"},
            timeout=5.0,
        )
        if res.status_code == 200:
            platforms = res.json().get("platforms") or {}
            return platforms.get("solana")
    except Exception:
        pass
    return None


# ─── Routes: Market Data ───
@app.get("/api/v1/data/full")
async def get_full_data():
    async with httpx.AsyncClient(timeout=30.0) as client:
        sectors: Dict[str, List] = {s: [] for s in SOLANA_BINANCE_MAP}
        sectors["Others"] = []
        sectors["Majors"] = []
        final_list: List[Dict] = []
        assigned_ids: set = set()
        seen_symbols: set = set()

        # 1. Majors: BTC, ETH, AVAX, USDT, USDC (APIs reales CoinGecko)
        major_params = {
            "vs_currency": "usd",
            "ids": MAJOR_COIN_IDS,
            "order": "market_cap_desc",
            "sparkline": "true",
        }
        major_res = await client.get(COINGECKO_MARKETS, params=major_params)
        if major_res.status_code == 200:
            for token in major_res.json():
                symbol = (token.get("symbol") or "").upper()
                if symbol in seen_symbols:
                    continue
                seen_symbols.add(symbol)
                t_info = {
                    "name": token["name"],
                    "symbol": symbol,
                    "coingecko_id": token.get("id", ""),
                    "coingecko": {
                        "price": token.get("current_price", 0),
                        "mcap": token.get("market_cap", 0),
                        "vol": token.get("total_volume", 0),
                        "fdv": token.get("fully_diluted_valuation"),
                        "sparkline": token.get("sparkline_in_7d", {}).get("price", []),
                    },
                }
                sectors["Majors"].append(t_info)
                final_list.append(t_info)

        # 2. Solana ecosystem
        params = {
            "vs_currency": "usd",
            "category": "solana-ecosystem",
            "order": "market_cap_desc",
            "per_page": 80,
            "sparkline": "true",
        }
        cg_res = await client.get(COINGECKO_MARKETS, params=params)
        if cg_res.status_code != 200:
            return JSONResponse(status_code=429, content={"error": "CoinGecko rate limit"})

        all_tokens = cg_res.json()
        for token in all_tokens:
            t_id = token.get("id")
            symbol = (token.get("symbol") or "").upper()
            if symbol == "RNDR":
                symbol = "RENDER"
            if symbol in STABLES or symbol in seen_symbols:
                continue

            target_sector = "Others"
            for sector, sym_list in SOLANA_BINANCE_MAP.items():
                if symbol in sym_list and len(sectors[sector]) < 10:
                    target_sector = sector
                    break

            if (target_sector != "Others" or len(sectors["Others"]) < 20) and t_id not in assigned_ids:
                t_info = {
                    "name": token["name"],
                    "symbol": symbol,
                    "coingecko_id": t_id,
                    "coingecko": {
                        "price": token.get("current_price", 0),
                        "mcap": token.get("market_cap", 0),
                        "vol": token.get("total_volume", 0),
                        "fdv": token.get("fully_diluted_valuation"),
                        "sparkline": token.get("sparkline_in_7d", {}).get("price", []),
                    },
                }
                sectors[target_sector].append(t_info)
                final_list.append(t_info)
                assigned_ids.add(t_id)
                seen_symbols.add(symbol)
                if len(final_list) >= 35:
                    break

        # Fetch Binance candles in parallel
        tasks = []
        for t in final_list:
            for intv in ["1h", "4h", "1d"]:
                tasks.append(_fetch_binance(client, t["symbol"], intv))

        results = await asyncio.gather(*tasks)
        idx = 0
        for t in final_list:
            t["binance"] = {"1h": results[idx], "4h": results[idx + 1], "1d": results[idx + 2]}
            idx += 3

        return {"status": "success", "total": len(final_list), "sectors": sectors}


@app.get("/api/v1/data/ohlcv/{symbol}/{interval}")
async def get_ohlcv(symbol: str, interval: str = "1d", limit: int = 90):
    async with httpx.AsyncClient(timeout=10.0) as client:
        data = await _fetch_binance_ohlcv(client, symbol.upper(), interval, limit)
        if not data:
            raise HTTPException(status_code=404, detail="No data from Binance")
        return {"symbol": symbol.upper(), "interval": interval, "data": data}


# ─── Routes: DefiLlama TVL ───
@app.get("/api/v1/fundamentals/tvl")
async def get_tvl_data():
    """Fetch TVL from DefiLlama for Solana protocols."""
    async with httpx.AsyncClient(timeout=20.0) as client:
        res = await client.get(f"{DEFILLAMA_API}/protocols")
        if res.status_code != 200:
            raise HTTPException(status_code=502, detail="DefiLlama unavailable")
        protocols = res.json()
        solana_protos = []
        for p in protocols:
            chains = p.get("chains", [])
            if "Solana" in chains:
                solana_protos.append({
                    "name": p.get("name"),
                    "slug": p.get("slug"),
                    "category": p.get("category"),
                    "tvl": p.get("tvl", 0),
                    "mcap": p.get("mcap", 0),
                    "chains": chains,
                })
        solana_protos.sort(key=lambda x: x.get("tvl", 0) or 0, reverse=True)
        return {"total": len(solana_protos), "protocols": solana_protos[:100]}


# ─── Routes: Analysis Engine ───
from analysis.engine import run_pair_analysis, run_clustering


@app.get("/api/v1/analysis/pair/{sym_a}/{sym_b}")
async def analyze_pair(
    sym_a: str, sym_b: str,
    interval: str = "1d", limit: int = 90,
    fee_pct: float = 0.001, slippage_pct: float = 0.001,
):
    """Full pairs trading: ADF → Cointegration → Half-life → Z-score → Backtest with KPIs."""
    async with httpx.AsyncClient(timeout=15.0) as client:
        data_a = await _fetch_binance_ohlcv(client, sym_a.upper(), interval, limit)
        data_b = await _fetch_binance_ohlcv(client, sym_b.upper(), interval, limit)

    if len(data_a) < 20 or len(data_b) < 20:
        raise HTTPException(status_code=400, detail="Insufficient data (need >= 20 candles)")

    prices_a = [d["c"] for d in data_a]
    prices_b = [d["c"] for d in data_b]
    timestamps = [d["t"] for d in data_a]

    result = run_pair_analysis(
        prices_a, prices_b, timestamps, sym_a.upper(), sym_b.upper(),
        fee_pct=fee_pct, slippage_pct=slippage_pct,
    )
    return result


def _load_cluster_cache() -> Dict | None:
    """Carga clusters_cache.json si existe y no ha expirado."""
    try:
        if not CLUSTER_CACHE_FILE.exists():
            return None
        data = json.loads(CLUSTER_CACHE_FILE.read_text(encoding="utf-8"))
        ts = data.get("_cached_at", 0)
        if time.time() - ts > CLUSTER_CACHE_TTL:
            return None
        out = {k: v for k, v in data.items() if k != "_cached_at"}
        return out
    except Exception:
        return None


def _save_cluster_cache(result: Dict) -> None:
    """Guarda resultado de clustering en clusters_cache.json."""
    try:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        payload = {**result, "_cached_at": time.time()}
        CLUSTER_CACHE_FILE.write_text(json.dumps(payload, ensure_ascii=False, indent=0), encoding="utf-8")
    except Exception:
        pass


@app.get("/api/v1/analysis/cluster")
async def analyze_clusters(force: bool = Query(False, alias="force")):
    """Cluster tokens (Solana + Majors). Cache 10 min en data/clusters_cache.json. ?force=1 para refrescar."""
    if not force:
        cached = _load_cluster_cache()
        if cached:
            return cached
    async with httpx.AsyncClient(timeout=120.0) as client:
        tokens: List[Dict[str, Any]] = []
        seen_symbols: set = set()

        # 1. Majors: BTC, ETH, AVAX, USDT, USDC (APIs reales)
        major_params = {"vs_currency": "usd", "ids": MAJOR_COIN_IDS, "order": "market_cap_desc"}
        major_res = await client.get(COINGECKO_MARKETS, params=major_params)
        if major_res.status_code == 200:
            for t in major_res.json():
                symbol = (t.get("symbol") or "").upper()
                seen_symbols.add(symbol)
                fdv = t.get("fully_diluted_valuation")
                vol = _safe_float(t.get("total_volume") or t.get("volume_24h"), 0)
                tokens.append({
                    "name": t.get("name", ""),
                    "symbol": symbol,
                    "mcap": _safe_float(t.get("market_cap"), 0),
                    "fdv": float(fdv) if fdv else None,
                    "vol": vol,
                    "price": _safe_float(t.get("current_price"), 0),
                    "tvl": 0,  # Majors: TVL en DefiLlama suele ser por protocolo
                })

        # 2. Solana ecosystem
        params = {
            "vs_currency": "usd",
            "category": "solana-ecosystem",
            "order": "market_cap_desc",
            "per_page": 100,
            "sparkline": "false",
        }
        cg_res = await client.get(COINGECKO_MARKETS, params=params)
        if cg_res.status_code != 200:
            return JSONResponse(status_code=429, content={"error": "Rate limit"})

        # TVL: DefiLlama por symbol + gecko_id + mapeo protocol slug
        tvl_by_symbol: Dict[str, float] = {}
        tvl_by_gecko: Dict[str, float] = {}
        tvl_res = await client.get(f"{DEFILLAMA_API}/protocols")
        if tvl_res.status_code == 200:
            for p in tvl_res.json():
                if "Solana" not in p.get("chains", []):
                    continue
                tvl = float(p.get("tvl", 0) or 0)
                sym = (p.get("symbol") or "").strip().upper()
                gecko = (p.get("gecko_id") or "").strip().lower()
                slug = (p.get("slug") or "").strip().lower()
                target = sym or DEFILLAMA_PROTOCOL_TO_SYMBOL.get(slug)
                if target:
                    tvl_by_symbol[target] = tvl_by_symbol.get(target, 0) + tvl
                if gecko:
                    tvl_by_gecko[gecko] = tvl_by_gecko.get(gecko, 0) + tvl

        for t in cg_res.json():
            symbol = (t.get("symbol") or "").upper()
            if symbol in seen_symbols:
                continue
            seen_symbols.add(symbol)
            if symbol in STABLES:
                continue
            name = t.get("name", "")
            gecko_id = (t.get("id") or "").lower()
            fdv = t.get("fully_diluted_valuation")
            tvl = tvl_by_symbol.get(symbol, 0) or tvl_by_gecko.get(gecko_id, 0)
            vol = _safe_float(t.get("total_volume") or t.get("volume_24h"), 0)
            tokens.append({
                "name": name,
                "symbol": symbol,
                "gecko_id": gecko_id,
                "mcap": _safe_float(t.get("market_cap"), 0),
                "fdv": float(fdv) if fdv else None,
                "vol": vol,
                "price": _safe_float(t.get("current_price"), 0),
                "tvl": tvl,
            })

        # 3. GeckoTerminal: liquidez DEX para tokens con address conocida (rate limit ~30/min)
        liquidity_by_symbol: Dict[str, float] = {}
        tokens_with_addr = [t for t in tokens if t["symbol"] in SOLANA_TOKEN_ADDRESSES][:20]
        for tok in tokens_with_addr:
            addr = SOLANA_TOKEN_ADDRESSES[tok["symbol"]]
            liq = await _fetch_geckoterminal_liquidity(client, addr)
            if liq > 0:
                liquidity_by_symbol[tok["symbol"]] = liq
            await asyncio.sleep(2.1)  # GeckoTerminal ~30 req/min

        for tok in tokens:
            liq_dex = liquidity_by_symbol.get(tok["symbol"], 0)
            tok["liquidity_dex"] = liq_dex
            # TVL efectivo: max(DefiLlama TVL, Liquidez DEX) para clustering
            if tok["tvl"] == 0 and liq_dex > 0:
                tok["tvl"] = liq_dex

    result = run_clustering(tokens)
    if not result.get("error"):
        _save_cluster_cache(result)
    return result
