from fastapi import FastAPI, Request, HTTPException, Query
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.templating import Jinja2Templates
import httpx
import asyncio
import os
from typing import Dict, List, Any

from strategy import (
    StrategyConfig,
    build_tokenomics_table,
    evaluate_mean_reversion,
    preprocess_assets,
    run_adf_on_assets,
)

app = FastAPI(title="Solana Pro API v2")

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
templates = Jinja2Templates(directory=os.path.join(BASE_DIR, "templates"))

# Mapeo curado de Binance
SOLANA_BINANCE_MAP = {
    "DeFi": ["SOL", "JUP", "RAY", "JTO", "DRIFT", "TNSR", "PYTH"],
    "DePIN": ["RENDER", "HNT", "IO", "AR"],
    "Memecoins": ["WIF", "BONK", "POPCAT", "MEW", "BOME", "MYRO", "PNUT"]
}

# Stablecoins a excluir
STABLES = ["USDT", "USDC", "DAI", "FDUSD", "TUSD", "PYUSD", "USDS", "USTC"]

BINANCE_API = "https://api.binance.com/api/v3/klines"
COINGECKO_API = "https://api.coingecko.com/api/v3/coins/markets"

async def fetch_binance(client: httpx.AsyncClient, symbol: str, interval: str, limit: int = 30):
    try:
        pair = f"{symbol}USDT"
        res = await client.get(
            BINANCE_API,
            params={"symbol": pair, "interval": interval, "limit": limit},
            timeout=8.0,
        )
        if res.status_code == 200:
            return [float(item[4]) for item in res.json()]
    except: pass
    return []


async def build_universe(client: httpx.AsyncClient, binance_limit: int = 30) -> Dict[str, Any]:
    params = {
        "vs_currency": "usd",
        "category": "solana-ecosystem",
        "order": "market_cap_desc",
        "per_page": 200,
        "sparkline": "true",
    }
    cg_res = await client.get(COINGECKO_API, params=params)
    if cg_res.status_code != 200:
        raise HTTPException(status_code=429, detail="Rate Limit")

    all_tokens = cg_res.json()
    sectors = {s: [] for s in SOLANA_BINANCE_MAP.keys()}
    sectors["Others"] = []
    final_list = []
    assigned_ids = set()
    seen_symbols = set()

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
                "name": token.get("name"),
                "symbol": symbol,
                "sector": target_sector,
                "coingecko": {
                    "price": token.get("current_price", 0),
                    "mcap": token.get("market_cap", 0),
                    "vol": token.get("total_volume", 0),
                    "sparkline": token.get("sparkline_in_7d", {}).get("price", []),
                    "circulating_supply": token.get("circulating_supply"),
                    "total_supply": token.get("total_supply"),
                    "max_supply": token.get("max_supply"),
                    "fdv": token.get("fully_diluted_valuation"),
                },
            }
            sectors[target_sector].append(t_info)
            final_list.append(t_info)
            assigned_ids.add(t_id)
            seen_symbols.add(symbol)
            if len(final_list) >= 50:
                break

    tasks = []
    for t in final_list:
        for intv in ["1h", "4h", "1d"]:
            tasks.append(fetch_binance(client, t["symbol"], intv, limit=binance_limit))

    h_results = await asyncio.gather(*tasks)
    idx = 0
    for t in final_list:
        t["binance"] = {"1h": h_results[idx], "4h": h_results[idx + 1], "1d": h_results[idx + 2]}
        idx += 3

    return {"status": "success", "total": len(final_list), "sectors": sectors, "tokens": final_list}

@app.get("/", response_class=HTMLResponse)
async def get_index(request: Request):
    return templates.TemplateResponse("index.html", {"request": request})

@app.get("/api/v1/data/full")
async def get_full_data():
    async with httpx.AsyncClient(timeout=30.0) as client:
        try:
            universe = await build_universe(client, binance_limit=30)
            return {"status": "success", "total": universe["total"], "sectors": universe["sectors"]}
        except Exception as e:
            raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/v1/strategy/step2")
async def run_strategy_step2(
    interval: str = Query(default="4h", pattern="^(1h|4h|1d)$"),
    price_limit: int = Query(default=240, ge=60, le=1000),
    adf_alpha: float = Query(default=0.05, gt=0.0, lt=1.0),
):
    async with httpx.AsyncClient(timeout=45.0) as client:
        try:
            universe = await build_universe(client, binance_limit=price_limit)
            tokens = universe["tokens"]

            tokenomics_df = build_tokenomics_table(tokens)
            preprocess_df = preprocess_assets(tokens, interval=interval)
            adf_df = run_adf_on_assets(tokens, interval=interval, alpha=adf_alpha, maxlag=5)

            return {
                "status": "success",
                "step": "2_preprocessing_and_classification",
                "substeps": {
                    "2.1_tokenomics_table_updated": {
                        "total_assets": int(len(tokenomics_df)),
                        "data": tokenomics_df.to_dict(orient="records"),
                    },
                    "2.2_price_movement_adf": {
                        "interval": interval,
                        "maxlag": 5,
                        "alpha": adf_alpha,
                        "tested_assets": int(len(adf_df)),
                        "passed_assets": int(adf_df["adf_pass"].sum()) if not adf_df.empty else 0,
                        "data": adf_df.to_dict(orient="records"),
                    },
                },
                "preprocessed_assets": preprocess_df.to_dict(orient="records"),
            }
        except Exception as e:
            raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/v1/strategy/full")
async def run_strategy_full(
    interval: str = Query(default="4h", pattern="^(1h|4h|1d)$"),
    price_limit: int = Query(default=240, ge=60, le=1000),
    adf_alpha: float = Query(default=0.05, gt=0.0, lt=1.0),
    max_pairs: int = Query(default=30, ge=5, le=100),
):
    async with httpx.AsyncClient(timeout=60.0) as client:
        try:
            universe = await build_universe(client, binance_limit=price_limit)
            tokens = universe["tokens"]

            tokenomics_df = build_tokenomics_table(tokens)
            preprocess_df = preprocess_assets(tokens, interval=interval)
            adf_df = run_adf_on_assets(tokens, interval=interval, alpha=adf_alpha, maxlag=5)

            cfg = StrategyConfig(interval=interval, limit=price_limit, adf_alpha=adf_alpha, max_pairs=max_pairs)
            pairs_df, pair_timeseries_df, diagnostics = evaluate_mean_reversion(tokens=tokens, adf_df=adf_df, cfg=cfg)
            pair_timeseries_payload = pair_timeseries_df.copy()
            if not pair_timeseries_payload.empty and "date" in pair_timeseries_payload.columns:
                pair_timeseries_payload["date"] = pair_timeseries_payload["date"].astype(str)

            return {
                "status": "success",
                "strategy": "mean_reversion",
                "steps": {
                    "1_data_extraction_json": {"assets": universe["total"]},
                    "2_preprocessing_and_classification": {"assets": int(len(preprocess_df))},
                    "2.1_tokenomics_table_updated": {"assets": int(len(tokenomics_df))},
                    "2.2_price_movement_adf_maxlag_5": {
                        "tested_assets": int(len(adf_df)),
                        "passed_assets": int(adf_df["adf_pass"].sum()) if not adf_df.empty else 0,
                    },
                    "3_mean_reversion_pairs": {
                        "pairs_tested": int(diagnostics.get("pairs_tested", 0)),
                        "pairs_passed": int(pairs_df["passed_strategy"].sum()) if not pairs_df.empty else 0,
                    },
                },
                "diagnostics": diagnostics,
                "tables": {
                    "tokenomics_table": tokenomics_df.to_dict(orient="records"),
                    "preprocessed_assets": preprocess_df.to_dict(orient="records"),
                    "adf_results": adf_df.to_dict(orient="records"),
                    "pairs_final_df": pairs_df.to_dict(orient="records"),
                    "pair_timeseries_df": pair_timeseries_payload.to_dict(orient="records"),
                },
            }
        except Exception as e:
            raise HTTPException(status_code=500, detail=str(e))

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
