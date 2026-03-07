import argparse
import asyncio
import json
from pathlib import Path

import httpx

from main import build_universe
from strategy import StrategyConfig, build_tokenomics_table, evaluate_mean_reversion, preprocess_assets, run_adf_on_assets


async def run_pipeline(interval: str, price_limit: int, adf_alpha: float, max_pairs: int) -> dict:
    async with httpx.AsyncClient(timeout=60.0) as client:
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
            "dataframes": {
                "tokenomics_df": tokenomics_df,
                "preprocess_df": preprocess_df,
                "adf_df": adf_df,
                "pairs_df": pairs_df,
                "pair_timeseries_df": pair_timeseries_df,
            },
        }


def main() -> None:
    parser = argparse.ArgumentParser(description="Ejecuta la estrategia (pasos 1,2,2.1,2.2,3) y exporta resultados.")
    parser.add_argument("--interval", default="4h", choices=["1h", "4h", "1d"])
    parser.add_argument("--price-limit", type=int, default=240)
    parser.add_argument("--adf-alpha", type=float, default=0.05)
    parser.add_argument("--max-pairs", type=int, default=30)
    parser.add_argument("--output-dir", default="outputs")
    args = parser.parse_args()

    result = asyncio.run(run_pipeline(args.interval, args.price_limit, args.adf_alpha, args.max_pairs))
    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    json_payload = {k: v for k, v in result.items() if k != "dataframes"}
    (output_dir / "strategy_result.json").write_text(json.dumps(json_payload, ensure_ascii=False, indent=2), encoding="utf-8")

    dfs = result["dataframes"]
    dfs["tokenomics_df"].to_csv(output_dir / "tokenomics_table.csv", index=False)
    dfs["preprocess_df"].to_csv(output_dir / "preprocessed_assets.csv", index=False)
    dfs["adf_df"].to_csv(output_dir / "adf_results.csv", index=False)
    dfs["pairs_df"].to_csv(output_dir / "pairs_final_df.csv", index=False)
    dfs["pair_timeseries_df"].to_csv(output_dir / "pair_timeseries_df.csv", index=False)

    print("Exportado en:", output_dir.resolve())
    print("Archivo JSON:", (output_dir / "strategy_result.json").resolve())


if __name__ == "__main__":
    main()
