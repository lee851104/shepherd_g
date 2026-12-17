"""
SHEPHERD CAPITAL MARKETS — MARKET DASHBOARD
FastAPI server serving quantitative market APIs and the Bloomberg-style terminal UI.
"""

from __future__ import annotations
from pathlib import Path
from fastapi import FastAPI, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from backend.market_data import (
    get_fixed_income_data,
    get_fundamentals,
    get_heatmap_data,
    get_macro_data,
    get_markets_overview,
    get_peer_comparables,
    get_ratio_technicals,
    get_sector_rotation,
    get_single_technicals,
)

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

app = FastAPI(
    title="Shepherd Capital Markets — Market Dashboard API",
    description="Bloomberg-style quantitative equity, macro, fixed-income & fundamentals dashboard.",
    version="1.0.0",
)


@app.get("/api/markets")
def api_markets():
    return get_markets_overview()


@app.get("/api/heatmap")
def api_heatmap():
    return get_heatmap_data()


@app.get("/api/rotation")
def api_rotation(
    level: str = Query("L1", description="L1 (11 GICS Sectors) or L2 (Industry Groups)"),
    weighting: str = Query("Cap-wtd", description="Cap-wtd or Equal-wtd"),
    lookback: str = Query("3M", description="1M, 3M, 6M, or 12M"),
):
    return get_sector_rotation(level=level, weighting=weighting, lookback=lookback)


@app.get("/api/technicals/ratio")
def api_technicals_ratio(
    numerator: str = Query("XSD"),
    denominator: str = Query("SMH"),
    period: str = Query("1Y"),
):
    return get_ratio_technicals(numerator=numerator, denominator=denominator, period=period)


@app.get("/api/technicals/single")
def api_technicals_single(
    ticker: str = Query("NVDA"),
    ma_periods: str = Query("20,50,200"),
    slope_window: int = Query(5),
    period: str = Query("5Y"),
):
    return get_single_technicals(
        ticker=ticker,
        ma_periods=ma_periods,
        slope_window=slope_window,
        period=period,
    )


@app.get("/api/fixed-income")
def api_fixed_income():
    return get_fixed_income_data()


@app.get("/api/macro")
def api_macro():
    return get_macro_data()


@app.get("/api/fundamentals/{ticker}")
def api_fundamentals(ticker: str):
    return get_fundamentals(ticker=ticker)


@app.get("/api/peers/{ticker}")
def api_peers(ticker: str, group: str = Query("GICS ind")):
    return get_peer_comparables(ticker=ticker, peer_group=group)


app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/")
def serve_index():
    return FileResponse(str(STATIC_DIR / "index.html"))
