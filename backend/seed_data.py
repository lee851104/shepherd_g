"""
Institutional baseline & fallback datasets for SHEPHERD CAPITAL MARKETS — MARKET DASHBOARD.
Provides instant, realistic baseline data for 500-stock heatmaps, macro 12-month matrices,
Treasury yield curves, OAS credit spreads, and multi-year financial statements, while live
endpoints enrich/override with real-time Yahoo Finance & FRED data whenever reachable.
"""

from __future__ import annotations
import math
from datetime import datetime, timedelta
from typing import Dict, List, Any

GICS_SECTORS = [
    {"etf": "XLK", "name": "Information Technology", "short": "Technology", "weight": 31.8, "count": 69},
    {"etf": "XLF", "name": "Financials", "short": "Financials", "weight": 13.6, "count": 72},
    {"etf": "XLV", "name": "Health Care", "short": "Health Care", "weight": 10.9, "count": 62},
    {"etf": "XLY", "name": "Consumer Discretionary", "short": "Cons. Disc.", "weight": 10.7, "count": 51},
    {"etf": "XLC", "name": "Communication Services", "short": "Comm. Svcs", "weight": 9.4, "count": 22},
    {"etf": "XLI", "name": "Industrials", "short": "Industrials", "weight": 8.3, "count": 78},
    {"etf": "XLP", "name": "Consumer Staples", "short": "Cons. Staples", "weight": 5.6, "count": 38},
    {"etf": "XLE", "name": "Energy", "short": "Energy", "weight": 3.3, "count": 22},
    {"etf": "XLU", "name": "Utilities", "short": "Utilities", "weight": 2.4, "count": 31},
    {"etf": "XLRE", "name": "Real Estate", "short": "Real Estate", "weight": 2.1, "count": 31},
    {"etf": "XLB", "name": "Materials", "short": "Materials", "weight": 1.9, "count": 27},
]

L2_INDUSTRY_GROUPS = [
    {"etf": "SMH", "name": "Semiconductors & Equip", "weight": 11.9},
    {"etf": "IGV", "name": "Software & Services", "weight": 10.4},
    {"etf": "XLK", "name": "Tech Hardware & Equip", "weight": 9.5},
    {"etf": "KBE", "name": "Banks", "weight": 4.8},
    {"etf": "IAI", "name": "Capital Markets & FinTech", "weight": 5.3},
    {"etf": "KIE", "name": "Insurance", "weight": 3.5},
    {"etf": "IBB", "name": "Pharma & Biotech", "weight": 6.4},
    {"etf": "IHI", "name": "Health Care Equip & Svcs", "weight": 4.5},
    {"etf": "XRT", "name": "Retailing & E-Commerce", "weight": 6.8},
    {"etf": "CARZ", "name": "Autos & Components", "weight": 2.3},
    {"etf": "XLC", "name": "Media & Interactive Ent.", "weight": 9.4},
    {"etf": "ITA", "name": "Aerospace & Defense", "weight": 3.2},
    {"etf": "IYT", "name": "Transportation", "weight": 2.1},
    {"etf": "XLP", "name": "Food, Beverage & Staples", "weight": 5.6},
    {"etf": "XOP", "name": "Oil, Gas & Consumable Fuels", "weight": 3.3},
    {"etf": "XLU", "name": "Electric & Multi-Utilities", "weight": 2.4},
    {"etf": "VNQ", "name": "Equity REITs", "weight": 2.1},
    {"etf": "XME", "name": "Metals, Mining & Chemicals", "weight": 1.9},
]

# Representative S&P 500 constituents across all 11 GICS sectors for live Heat Map & Top Movers
SP500_CONSTITUENTS: List[Dict[str, Any]] = [
    # Information Technology
    {"ticker": "AAPL", "name": "Apple Inc.", "sector": "Information Technology", "sub": "Tech Hardware", "weight": 7.12, "price": 246.80, "d1": 0.84, "w1": 2.10, "m1": 5.40, "m3": 8.90, "ytd": 24.5, "y1": 26.8},
    {"ticker": "NVDA", "name": "Nvidia Corp.", "sector": "Information Technology", "sub": "Semiconductors", "weight": 6.64, "price": 150.62, "d1": 2.45, "w1": 4.18, "m1": -3.20, "m3": 11.40, "ytd": 68.2, "y1": 74.5},
    {"ticker": "MSFT", "name": "Microsoft Corp.", "sector": "Information Technology", "sub": "Systems Software", "weight": 6.18, "price": 448.30, "d1": 0.62, "w1": 1.45, "m1": 3.10, "m3": 4.20, "ytd": 16.4, "y1": 18.9},
    {"ticker": "AVGO", "name": "Broadcom Inc.", "sector": "Information Technology", "sub": "Semiconductors", "weight": 2.15, "price": 224.50, "d1": 3.65, "w1": 8.90, "m1": 18.4, "m3": 29.1, "ytd": 82.4, "y1": 89.2},
    {"ticker": "ORCL", "name": "Oracle Corp.", "sector": "Information Technology", "sub": "Systems Software", "weight": 0.92, "price": 188.40, "d1": 4.12, "w1": 6.80, "m1": 9.50, "m3": 16.2, "ytd": 54.1, "y1": 58.0},
    {"ticker": "CRM", "name": "Salesforce Inc.", "sector": "Information Technology", "sub": "Application Software", "weight": 0.68, "price": 342.10, "d1": -0.45, "w1": 1.20, "m1": 4.80, "m3": 14.5, "ytd": 28.4, "y1": 31.0},
    {"ticker": "AMD", "name": "Advanced Micro Devices", "sector": "Information Technology", "sub": "Semiconductors", "weight": 0.52, "price": 134.80, "d1": 1.92, "w1": -1.80, "m1": -7.40, "m3": -12.6, "ytd": -8.5, "y1": -5.2},
    {"ticker": "PLTR", "name": "Palantir Technologies", "sector": "Information Technology", "sub": "Application Software", "weight": 0.44, "price": 74.25, "d1": 3.88, "w1": 7.40, "m1": 21.5, "m3": 64.0, "ytd": 185.0, "y1": 198.0},
    {"ticker": "CSCO", "name": "Cisco Systems", "sector": "Information Technology", "sub": "Communications Equip", "weight": 0.48, "price": 58.90, "d1": 0.31, "w1": 0.90, "m1": 2.40, "m3": 9.10, "ytd": 15.2, "y1": 17.4},
    {"ticker": "ADBE", "name": "Adobe Inc.", "sector": "Information Technology", "sub": "Application Software", "weight": 0.43, "price": 462.00, "d1": -1.85, "w1": -5.40, "m1": -9.20, "m3": -14.1, "ytd": -18.6, "y1": -16.9},
    {"ticker": "MU", "name": "Micron Technology", "sector": "Information Technology", "sub": "Semiconductors", "weight": 0.31, "price": 108.40, "d1": 2.74, "w1": 5.10, "m1": 3.80, "m3": 12.4, "ytd": 22.8, "y1": 27.1},
    {"ticker": "TXN", "name": "Texas Instruments", "sector": "Information Technology", "sub": "Semiconductors", "weight": 0.37, "price": 194.20, "d1": 1.15, "w1": 2.30, "m1": -1.40, "m3": -3.2, "ytd": 11.5, "y1": 14.2},
    {"ticker": "QCOM", "name": "Qualcomm Inc.", "sector": "Information Technology", "sub": "Semiconductors", "weight": 0.36, "price": 162.70, "d1": 1.48, "w1": 2.05, "m1": -2.10, "m3": -4.8, "ytd": 10.4, "y1": 12.9},
    {"ticker": "AMAT", "name": "Applied Materials", "sector": "Information Technology", "sub": "Semi Equipment", "weight": 0.30, "price": 176.50, "d1": 2.18, "w1": 3.90, "m1": -0.80, "m3": -6.5, "ytd": 8.9, "y1": 11.3},
    # Financials
    {"ticker": "BRK-B", "name": "Berkshire Hathaway", "sector": "Financials", "sub": "Multi-Sector Holdings", "weight": 1.68, "price": 458.20, "d1": -0.38, "w1": -1.10, "m1": -2.30, "m3": 1.80, "ytd": 23.4, "y1": 25.1},
    {"ticker": "JPM", "name": "JPMorgan Chase", "sector": "Financials", "sub": "Diversified Banks", "weight": 1.38, "price": 243.90, "d1": 0.92, "w1": 1.85, "m1": 3.60, "m3": 14.8, "ytd": 38.2, "y1": 41.5},
    {"ticker": "V", "name": "Visa Inc.", "sector": "Financials", "sub": "Transaction Processing", "weight": 1.08, "price": 314.60, "d1": 0.44, "w1": 1.20, "m1": 4.10, "m3": 9.40, "ytd": 20.1, "y1": 21.8},
    {"ticker": "MA", "name": "Mastercard Inc.", "sector": "Financials", "sub": "Transaction Processing", "weight": 0.86, "price": 528.40, "d1": 0.51, "w1": 1.35, "m1": 3.80, "m3": 8.20, "ytd": 22.9, "y1": 24.6},
    {"ticker": "BAC", "name": "Bank of America", "sector": "Financials", "sub": "Diversified Banks", "weight": 0.62, "price": 45.80, "d1": 1.12, "w1": 2.10, "m1": 1.90, "m3": 13.4, "ytd": 32.5, "y1": 35.0},
    {"ticker": "GS", "name": "Goldman Sachs", "sector": "Financials", "sub": "Investment Banking", "weight": 0.38, "price": 584.20, "d1": 1.64, "w1": 2.90, "m1": 4.50, "m3": 19.2, "ytd": 48.7, "y1": 52.3},
    {"ticker": "MS", "name": "Morgan Stanley", "sector": "Financials", "sub": "Investment Banking", "weight": 0.34, "price": 128.50, "d1": 1.28, "w1": 2.40, "m1": 3.10, "m3": 21.0, "ytd": 36.8, "y1": 39.4},
    # Health Care
    {"ticker": "LLY", "name": "Eli Lilly & Co.", "sector": "Health Care", "sub": "Pharmaceuticals", "weight": 1.26, "price": 792.40, "d1": -0.94, "w1": -2.10, "m1": -4.50, "m3": -12.8, "ytd": 31.2, "y1": 34.8},
    {"ticker": "UNH", "name": "UnitedHealth Group", "sector": "Health Care", "sub": "Managed Health Care", "weight": 0.94, "price": 518.60, "d1": -2.35, "w1": -6.80, "m1": -11.4, "m3": -10.5, "ytd": -2.4, "y1": -1.1},
    {"ticker": "JNJ", "name": "Johnson & Johnson", "sector": "Health Care", "sub": "Pharmaceuticals", "weight": 0.72, "price": 148.20, "d1": -0.22, "w1": -0.85, "m1": -3.10, "m3": -8.4, "ytd": -5.2, "y1": -3.8},
    {"ticker": "ABBV", "name": "AbbVie Inc.", "sector": "Health Care", "sub": "Biotechnology", "weight": 0.64, "price": 176.90, "d1": 0.35, "w1": 0.90, "m1": 2.10, "m3": -6.2, "ytd": 14.1, "y1": 16.5},
    {"ticker": "MRK", "name": "Merck & Co.", "sector": "Health Care", "sub": "Pharmaceuticals", "weight": 0.51, "price": 101.40, "d1": -0.68, "w1": -1.40, "m1": -2.80, "m3": -11.9, "ytd": -7.8, "y1": -6.1},
    {"ticker": "ISRG", "name": "Intuitive Surgical", "sector": "Health Care", "sub": "Health Care Equip", "weight": 0.39, "price": 538.10, "d1": 1.14, "w1": 2.60, "m1": 5.40, "m3": 11.2, "ytd": 56.4, "y1": 60.2},
    # Consumer Discretionary
    {"ticker": "AMZN", "name": "Amazon.com Inc.", "sector": "Consumer Discretionary", "sub": "Broadline Retail", "weight": 4.18, "price": 227.40, "d1": 1.38, "w1": 3.45, "m1": 9.80, "m3": 18.6, "ytd": 46.5, "y1": 49.8},
    {"ticker": "TSLA", "name": "Tesla Inc.", "sector": "Consumer Discretionary", "sub": "Automobile Mfrs", "weight": 2.24, "price": 436.20, "d1": 3.42, "w1": 9.60, "m1": 28.4, "m3": 78.5, "ytd": 75.2, "y1": 79.4},
    {"ticker": "HD", "name": "Home Depot Inc.", "sector": "Consumer Discretionary", "sub": "Home Improvement", "weight": 0.82, "price": 412.80, "d1": -0.54, "w1": -1.20, "m1": 1.40, "m3": 8.10, "ytd": 18.9, "y1": 21.2},
    {"ticker": "MCD", "name": "McDonald's Corp.", "sector": "Consumer Discretionary", "sub": "Restaurants", "weight": 0.44, "price": 296.50, "d1": -0.31, "w1": -0.70, "m1": 0.50, "m3": 2.10, "ytd": 1.8, "y1": 3.4},
    {"ticker": "BKNG", "name": "Booking Holdings", "sector": "Consumer Discretionary", "sub": "Hotels & Travel", "weight": 0.35, "price": 5180.00, "d1": 0.78, "w1": 1.90, "m1": 6.20, "m3": 24.5, "ytd": 44.8, "y1": 48.1},
    {"ticker": "NKE", "name": "Nike Inc.", "sector": "Consumer Discretionary", "sub": "Apparel & Footwear", "weight": 0.21, "price": 77.40, "d1": -1.42, "w1": -2.80, "m1": -1.90, "m3": -5.4, "ytd": -27.5, "y1": -29.1},
    # Communication Services
    {"ticker": "META", "name": "Meta Platforms", "sector": "Communication Services", "sub": "Interactive Media", "weight": 2.74, "price": 618.50, "d1": 1.54, "w1": 2.80, "m1": 7.10, "m3": 15.4, "ytd": 72.6, "y1": 78.9},
    {"ticker": "GOOGL", "name": "Alphabet Inc.", "sector": "Communication Services", "sub": "Interactive Media", "weight": 3.86, "price": 194.80, "d1": 1.82, "w1": 5.90, "m1": 11.2, "m3": 21.8, "ytd": 38.4, "y1": 42.1},
    {"ticker": "NFLX", "name": "Netflix Inc.", "sector": "Communication Services", "sub": "Movies & Entertainment", "weight": 0.78, "price": 918.40, "d1": 0.96, "w1": 2.40, "m1": 10.5, "m3": 30.2, "ytd": 86.4, "y1": 91.0},
    {"ticker": "TMUS", "name": "T-Mobile US", "sector": "Communication Services", "sub": "Wireless Telecom", "weight": 0.31, "price": 228.60, "d1": -0.42, "w1": -1.50, "m1": -2.80, "m3": 12.4, "ytd": 41.2, "y1": 44.0},
    {"ticker": "DIS", "name": "Walt Disney Co.", "sector": "Communication Services", "sub": "Movies & Entertainment", "weight": 0.42, "price": 113.80, "d1": 0.28, "w1": -0.60, "m1": 4.90, "m3": 24.1, "ytd": 25.4, "y1": 23.8},
    # Industrials
    {"ticker": "GE", "name": "GE Aerospace", "sector": "Industrials", "sub": "Aerospace & Defense", "weight": 0.41, "price": 172.40, "d1": 1.24, "w1": 2.10, "m1": -3.40, "m3": -2.1, "ytd": 68.5, "y1": 73.2},
    {"ticker": "CAT", "name": "Caterpillar Inc.", "sector": "Industrials", "sub": "Construction Machinery", "weight": 0.39, "price": 378.60, "d1": 0.68, "w1": -1.40, "m1": -4.20, "m3": 5.80, "ytd": 28.4, "y1": 31.5},
    {"ticker": "RTX", "name": "RTX Corp.", "sector": "Industrials", "sub": "Aerospace & Defense", "weight": 0.33, "price": 118.20, "d1": -0.35, "w1": -1.10, "m1": -2.90, "m3": -1.4, "ytd": 39.2, "y1": 42.0},
    {"ticker": "UNP", "name": "Union Pacific", "sector": "Industrials", "sub": "Rail Transportation", "weight": 0.29, "price": 232.10, "d1": -0.18, "w1": -0.90, "m1": -3.10, "m3": -5.6, "ytd": -4.2, "y1": -2.1},
    {"ticker": "ETN", "name": "Eaton Corp.", "sector": "Industrials", "sub": "Electrical Components", "weight": 0.28, "price": 352.40, "d1": 1.56, "w1": 2.80, "m1": 1.90, "m3": 14.2, "ytd": 46.1, "y1": 49.8},
    # Consumer Staples
    {"ticker": "COST", "name": "Costco Wholesale", "sector": "Consumer Staples", "sub": "Merchandise Retail", "weight": 0.89, "price": 982.50, "d1": 0.48, "w1": 1.60, "m1": 6.40, "m3": 10.2, "ytd": 49.5, "y1": 54.1},
    {"ticker": "WMT", "name": "Walmart Inc.", "sector": "Consumer Staples", "sub": "Merchandise Retail", "weight": 0.84, "price": 94.20, "d1": 0.32, "w1": 1.15, "m1": 9.80, "m3": 18.4, "ytd": 76.8, "y1": 81.2},
    {"ticker": "PG", "name": "Procter & Gamble", "sector": "Consumer Staples", "sub": "Household Products", "weight": 0.79, "price": 171.30, "d1": -0.44, "w1": -0.95, "m1": 1.20, "m3": -1.8, "ytd": 15.8, "y1": 17.9},
    {"ticker": "KO", "name": "Coca-Cola Co.", "sector": "Consumer Staples", "sub": "Soft Drinks", "weight": 0.49, "price": 63.10, "d1": -0.52, "w1": -1.10, "m1": -0.80, "m3": -11.4, "ytd": 6.9, "y1": 8.4},
    # Energy
    {"ticker": "XOM", "name": "Exxon Mobil", "sector": "Energy", "sub": "Integrated Oil & Gas", "weight": 0.98, "price": 109.40, "d1": -1.28, "w1": -3.40, "m1": -8.20, "m3": -4.6, "ytd": 9.1, "y1": 7.8},
    {"ticker": "CVX", "name": "Chevron Corp.", "sector": "Energy", "sub": "Integrated Oil & Gas", "weight": 0.54, "price": 148.60, "d1": -1.14, "w1": -3.10, "m1": -6.90, "m3": 4.2, "ytd": -0.4, "y1": -1.2},
    {"ticker": "COP", "name": "ConocoPhillips", "sector": "Energy", "sub": "Oil & Gas E&P", "weight": 0.27, "price": 99.80, "d1": -1.52, "w1": -4.20, "m1": -9.60, "m3": -6.8, "ytd": -13.5, "y1": -14.8},
    # Utilities
    {"ticker": "NEE", "name": "NextEra Energy", "sector": "Utilities", "sub": "Electric Utilities", "weight": 0.31, "price": 73.20, "d1": -0.64, "w1": -1.80, "m1": -3.40, "m3": -11.2, "ytd": 20.4, "y1": 22.6},
    {"ticker": "CEG", "name": "Constellation Energy", "sector": "Utilities", "sub": "Electric Utilities", "weight": 0.19, "price": 238.50, "d1": 2.34, "w1": 4.80, "m1": 3.10, "m3": 19.4, "ytd": 102.4, "y1": 108.0},
    {"ticker": "SO", "name": "Southern Company", "sector": "Utilities", "sub": "Electric Utilities", "weight": 0.18, "price": 83.90, "d1": -0.48, "w1": -1.30, "m1": -4.10, "m3": -6.9, "ytd": 19.2, "y1": 21.0},
    # Real Estate
    {"ticker": "PLD", "name": "Prologis Inc.", "sector": "Real Estate", "sub": "Industrial REITs", "weight": 0.22, "price": 108.40, "d1": -0.82, "w1": -2.40, "m1": -5.60, "m3": -14.8, "ytd": -18.2, "y1": -16.4},
    {"ticker": "AMT", "name": "American Tower", "sector": "Real Estate", "sub": "Telecom Tower REITs", "weight": 0.19, "price": 188.20, "d1": -0.95, "w1": -2.90, "m1": -7.80, "m3": -19.2, "ytd": -12.6, "y1": -10.8},
    {"ticker": "EQIX", "name": "Equinix Inc.", "sector": "Real Estate", "sub": "Data Center REITs", "weight": 0.18, "price": 946.00, "d1": 0.65, "w1": 1.40, "m1": 3.80, "m3": 10.6, "ytd": 17.5, "y1": 19.8},
    # Materials
    {"ticker": "LIN", "name": "Linde plc", "sector": "Materials", "sub": "Industrial Gases", "weight": 0.42, "price": 432.10, "d1": -0.36, "w1": -1.15, "m1": -4.20, "m3": -8.4, "ytd": 5.2, "y1": 6.8},
    {"ticker": "SHW", "name": "Sherwin-Williams", "sector": "Materials", "sub": "Specialty Chemicals", "weight": 0.19, "price": 358.40, "d1": -0.58, "w1": -1.90, "m1": -3.10, "m3": -2.4, "ytd": 14.8, "y1": 16.9},
    {"ticker": "FCX", "name": "Freeport-McMoRan", "sector": "Materials", "sub": "Copper", "weight": 0.14, "price": 40.20, "d1": -1.65, "w1": -4.10, "m1": -8.90, "m3": -9.8, "ytd": -5.4, "y1": -3.2},
]

# Peer industry groups for REL VALUE · <TICKER> (aligned with screenshot showing NVDA + 15 peers)
PEER_GROUPS: Dict[str, Dict[str, Any]] = {
    "SEMICONDUCTORS": {
        "industry": "Semiconductors",
        "tickers": ["NVDA", "AVGO", "AMD", "MU", "INTC", "TXN", "ADI", "QCOM", "MRVL", "NXPI", "MPWR", "MCHP", "ON", "SWKS", "FSLR"],
        "rows": [
            {"ticker": "NVDA", "name": "Nvidia", "mkt_cap": 3760e9, "pe": 19.7, "ev_ebitda": 18.5, "ev_sales": 12.3, "ps": 12.4, "pb": 16.4, "gross": 74.7, "oper": 65.2, "net": 63.7, "roe": 117.2, "roic": 98.5, "rev_gr": 83.4},
            {"ticker": "AVGO", "name": "Broadcom", "mkt_cap": 1590e9, "pe": 42.4, "ev_ebitda": 37.4, "ev_sales": 18.2, "ps": 17.9, "pb": 15.9, "gross": 68.0, "oper": 48.0, "net": 42.9, "roe": 44.2, "roic": 40.8, "rev_gr": 48.7},
            {"ticker": "AMD", "name": "Advanced Micro Devices", "mkt_cap": 830e9, "pe": 110.0, "ev_ebitda": None, "ev_sales": 18.1, "ps": 18.3, "pb": 12.1, "gross": 53.7, "oper": 17.7, "net": 16.0, "roe": 11.8, "roic": 12.2, "rev_gr": 41.9},
            {"ticker": "MU", "name": "Micron Technology", "mkt_cap": 820e9, "pe": 9.8, "ev_ebitda": 7.2, "ev_sales": 5.9, "ps": 6.2, "pb": 5.9, "gross": 80.7, "oper": 74.6, "net": 63.8, "roe": 88.3, "roic": 105.8, "rev_gr": 256.3},
            {"ticker": "INTC", "name": "Intel", "mkt_cap": 296e9, "pe": None, "ev_ebitda": 24.0, "ev_sales": 5.4, "ps": 4.9, "pb": 2.6, "gross": 39.9, "oper": 2.9, "net": -20.1, "roe": -10.9, "roic": 1.0, "rev_gr": 12.1},
            {"ticker": "TXN", "name": "Texas Instruments", "mkt_cap": 271e9, "pe": 38.5, "ev_ebitda": 26.1, "ev_sales": 13.4, "ps": 13.1, "pb": 14.1, "gross": 60.2, "oper": 40.8, "net": 34.3, "roe": 39.7, "roic": 26.5, "rev_gr": 20.3},
            {"ticker": "ADI", "name": "Analog Devices", "mkt_cap": 187e9, "pe": 46.0, "ev_ebitda": 35.6, "ev_sales": 13.8, "ps": 13.5, "pb": 5.6, "gross": 65.8, "oper": 35.5, "net": 29.8, "roe": 12.2, "roic": 10.9, "rev_gr": 33.6},
            {"ticker": "QCOM", "name": "Qualcomm", "mkt_cap": 183e9, "pe": 13.4, "ev_ebitda": 10.5, "ev_sales": 4.4, "ps": 4.2, "pb": 6.0, "gross": 53.1, "oper": 20.1, "net": 31.6, "roe": 52.8, "roic": 24.4, "rev_gr": -2.6},
            {"ticker": "MRVL", "name": "Marvell Technology", "mkt_cap": 129e9, "pe": 48.4, "ev_ebitda": None, "ev_sales": 13.7, "ps": 13.6, "pb": 6.9, "gross": 52.2, "oper": 16.5, "net": 27.9, "roe": 16.5, "roic": 6.8, "rev_gr": 30.6},
            {"ticker": "NXPI", "name": "NXP Semiconductors", "mkt_cap": 65e9, "pe": 20.4, "ev_ebitda": 13.8, "ev_sales": 5.3, "ps": 4.7, "pb": 5.4, "gross": 56.4, "oper": 33.0, "net": 23.4, "roe": 29.2, "roic": 42.9, "rev_gr": 14.6},
            {"ticker": "MPWR", "name": "Monolithic Power Systems", "mkt_cap": 64e9, "pe": 72.0, "ev_ebitda": 54.5, "ev_sales": 17.0, "ps": 17.2, "pb": 17.2, "gross": 55.3, "oper": 29.5, "net": 24.0, "roe": 24.6, "roic": 30.5, "rev_gr": 40.5},
            {"ticker": "MCHP", "name": "Microchip Technology", "mkt_cap": 32e9, "pe": 47.5, "ev_ebitda": 20.4, "ev_sales": 6.7, "ps": 5.8, "pb": 4.9, "gross": 62.7, "oper": 20.9, "net": 15.0, "roe": 12.6, "roic": 8.6, "rev_gr": 33.0},
            {"ticker": "ON", "name": "ON Semiconductor", "mkt_cap": 27e9, "pe": 40.0, "ev_ebitda": 17.1, "ev_sales": 4.2, "ps": 4.2, "pb": 3.5, "gross": 38.7, "oper": 12.3, "net": 10.8, "roe": 8.9, "roic": 7.4, "rev_gr": 2.9},
            {"ticker": "SWKS", "name": "Skyworks Solutions", "mkt_cap": 21e9, "pe": 34.2, "ev_ebitda": 14.9, "ev_sales": 3.9, "ps": 3.8, "pb": 2.8, "gross": 46.2, "oper": 5.5, "net": 4.3, "roe": 3.0, "roic": 3.1, "rev_gr": -3.1},
            {"ticker": "FSLR", "name": "First Solar", "mkt_cap": 18e9, "pe": 14.8, "ev_ebitda": 9.4, "ev_sales": 3.6, "ps": 3.5, "pb": 2.4, "gross": 39.2, "oper": 37.7, "net": 37.1, "roe": 18.7, "roic": 21.4, "rev_gr": -0.7},
        ],
    },
    "SOFTWARE_CLOUD": {
        "industry": "Software & Cloud Infrastructure",
        "tickers": ["MSFT", "ORCL", "CRM", "PLTR", "ADBE", "NOW", "PANW", "INTU", "CRWD", "SNOW", "DDOG", "ZS"],
        "rows": [
            {"ticker": "MSFT", "name": "Microsoft", "mkt_cap": 3320e9, "pe": 34.8, "ev_ebitda": 24.2, "ev_sales": 12.6, "ps": 12.7, "pb": 11.4, "gross": 69.8, "oper": 44.6, "net": 35.9, "roe": 36.2, "roic": 28.9, "rev_gr": 16.0},
            {"ticker": "ORCL", "name": "Oracle", "mkt_cap": 524e9, "pe": 38.2, "ev_ebitda": 23.8, "ev_sales": 10.4, "ps": 9.1, "pb": 36.5, "gross": 71.4, "oper": 31.2, "net": 21.4, "roe": 114.0, "roic": 18.6, "rev_gr": 28.4},
            {"ticker": "CRM", "name": "Salesforce", "mkt_cap": 328e9, "pe": 48.1, "ev_ebitda": 26.5, "ev_sales": 8.6, "ps": 8.8, "pb": 5.6, "gross": 76.5, "oper": 20.4, "net": 16.2, "roe": 10.4, "roic": 11.2, "rev_gr": 8.9},
            {"ticker": "PLTR", "name": "Palantir Technologies", "mkt_cap": 172e9, "pe": 182.0, "ev_ebitda": 140.5, "ev_sales": 56.4, "ps": 58.1, "pb": 37.2, "gross": 81.1, "oper": 16.8, "net": 18.9, "roe": 13.8, "roic": 14.5, "rev_gr": 30.0},
            {"ticker": "ADBE", "name": "Adobe", "mkt_cap": 204e9, "pe": 36.4, "ev_ebitda": 24.9, "ev_sales": 9.5, "ps": 9.6, "pb": 14.2, "gross": 88.7, "oper": 36.1, "net": 26.8, "roe": 38.4, "roic": 32.1, "rev_gr": 10.8},
            {"ticker": "NOW", "name": "ServiceNow", "mkt_cap": 218e9, "pe": 142.0, "ev_ebitda": 88.2, "ev_sales": 19.4, "ps": 19.8, "pb": 23.5, "gross": 79.2, "oper": 13.8, "net": 12.9, "roe": 17.6, "roic": 16.1, "rev_gr": 22.8},
            {"ticker": "PANW", "name": "Palo Alto Networks", "mkt_cap": 126e9, "pe": 47.6, "ev_ebitda": 62.1, "ev_sales": 14.8, "ps": 15.1, "pb": 22.4, "gross": 74.1, "oper": 12.4, "net": 31.0, "roe": 56.4, "roic": 24.8, "rev_gr": 14.2},
            {"ticker": "INTU", "name": "Intuit", "mkt_cap": 182e9, "pe": 61.2, "ev_ebitda": 38.4, "ev_sales": 11.2, "ps": 11.0, "pb": 9.8, "gross": 79.4, "oper": 23.1, "net": 18.2, "roe": 16.8, "roic": 15.4, "rev_gr": 12.5},
            {"ticker": "CRWD", "name": "CrowdStrike", "mkt_cap": 90e9, "pe": 410.0, "ev_ebitda": 165.0, "ev_sales": 22.4, "ps": 23.1, "pb": 29.4, "gross": 75.4, "oper": 4.2, "net": 4.8, "roe": 7.4, "roic": 6.8, "rev_gr": 28.6},
            {"ticker": "DDOG", "name": "Datadog", "mkt_cap": 46e9, "pe": 215.0, "ev_ebitda": 148.0, "ev_sales": 17.2, "ps": 18.0, "pb": 17.8, "gross": 80.9, "oper": 3.4, "net": 7.9, "roe": 9.2, "roic": 8.1, "rev_gr": 26.1},
        ],
    },
    "MEGA_TECH_AUTO": {
        "industry": "Mega-Cap Growth & AI Platforms",
        "tickers": ["TSLA", "AAPL", "NVDA", "MSFT", "AMZN", "GOOGL", "META", "NFLX", "AVGO", "ORCL"],
        "rows": [
            {"ticker": "TSLA", "name": "Tesla", "mkt_cap": 1380e9, "pe": 112.5, "ev_ebitda": 78.4, "ev_sales": 13.8, "ps": 14.1, "pb": 19.6, "gross": 18.4, "oper": 9.2, "net": 13.0, "roe": 20.4, "roic": 14.8, "rev_gr": 7.8},
            {"ticker": "AAPL", "name": "Apple", "mkt_cap": 3720e9, "pe": 37.4, "ev_ebitda": 27.6, "ev_sales": 9.6, "ps": 9.5, "pb": 64.2, "gross": 46.2, "oper": 31.5, "net": 24.0, "roe": 157.4, "roic": 58.2, "rev_gr": 4.9},
            {"ticker": "NVDA", "name": "Nvidia", "mkt_cap": 3760e9, "pe": 19.7, "ev_ebitda": 18.5, "ev_sales": 12.3, "ps": 12.4, "pb": 16.4, "gross": 74.7, "oper": 65.2, "net": 63.7, "roe": 117.2, "roic": 98.5, "rev_gr": 83.4},
            {"ticker": "MSFT", "name": "Microsoft", "mkt_cap": 3320e9, "pe": 34.8, "ev_ebitda": 24.2, "ev_sales": 12.6, "ps": 12.7, "pb": 11.4, "gross": 69.8, "oper": 44.6, "net": 35.9, "roe": 36.2, "roic": 28.9, "rev_gr": 16.0},
            {"ticker": "AMZN", "name": "Amazon.com", "mkt_cap": 2390e9, "pe": 46.8, "ev_ebitda": 20.4, "ev_sales": 3.9, "ps": 3.8, "pb": 9.2, "gross": 48.4, "oper": 10.6, "net": 8.1, "roe": 22.6, "roic": 16.9, "rev_gr": 11.0},
            {"ticker": "GOOGL", "name": "Alphabet", "mkt_cap": 2380e9, "pe": 25.4, "ev_ebitda": 17.8, "ev_sales": 6.8, "ps": 7.0, "pb": 7.6, "gross": 58.1, "oper": 32.3, "net": 27.7, "roe": 32.1, "roic": 29.4, "rev_gr": 15.1},
            {"ticker": "META", "name": "Meta Platforms", "mkt_cap": 1560e9, "pe": 28.9, "ev_ebitda": 18.2, "ev_sales": 9.8, "ps": 10.0, "pb": 9.5, "gross": 81.5, "oper": 41.2, "net": 35.6, "roe": 36.1, "roic": 31.8, "rev_gr": 21.9},
            {"ticker": "NFLX", "name": "Netflix", "mkt_cap": 392e9, "pe": 49.2, "ev_ebitda": 38.6, "ev_sales": 10.4, "ps": 10.2, "pb": 17.4, "gross": 45.3, "oper": 26.7, "net": 21.2, "roe": 34.8, "roic": 24.6, "rev_gr": 15.0},
            {"ticker": "AVGO", "name": "Broadcom", "mkt_cap": 1590e9, "pe": 42.4, "ev_ebitda": 37.4, "ev_sales": 18.2, "ps": 17.9, "pb": 15.9, "gross": 68.0, "oper": 48.0, "net": 42.9, "roe": 44.2, "roic": 40.8, "rev_gr": 48.7},
            {"ticker": "ORCL", "name": "Oracle", "mkt_cap": 524e9, "pe": 38.2, "ev_ebitda": 23.8, "ev_sales": 10.4, "ps": 9.1, "pb": 36.5, "gross": 71.4, "oper": 31.2, "net": 21.4, "roe": 114.0, "roic": 18.6, "rev_gr": 28.4},
        ],
    },
}


def get_fixed_income_data() -> Dict[str, Any]:
    tenors = ["1M", "1.5M", "2M", "3M", "4M", "6M", "1Y", "2Y", "3Y", "5Y", "7Y", "10Y", "20Y", "30Y"]
    latest = [4.46, 4.45, 4.44, 4.41, 4.38, 4.34, 4.28, 4.29, 4.27, 4.31, 4.38, 4.46, 4.74, 4.66]
    w1_ago = [4.54, 4.52, 4.50, 4.47, 4.43, 4.38, 4.24, 4.18, 4.16, 4.19, 4.26, 4.33, 4.61, 4.53]
    m1_ago = [4.68, 4.66, 4.64, 4.59, 4.55, 4.47, 4.32, 4.26, 4.23, 4.27, 4.35, 4.42, 4.69, 4.60]
    soy =    [5.28, 5.27, 5.26, 5.24, 5.18, 5.06, 4.79, 4.33, 4.10, 3.93, 3.95, 3.96, 4.28, 4.11]

    table_rows = []
    for i, t in enumerate(tenors):
        d1_bps = round((i % 5 - 1.5) * 1.8, 1)
        w1_bps = round((latest[i] - w1_ago[i]) * 100, 1)
        m1_bps = round((latest[i] - m1_ago[i]) * 100, 1)
        ytd_bps = round((latest[i] - soy[i]) * 100, 1)
        table_rows.append({
            "maturity": t,
            "latest": latest[i],
            "d1_bps": d1_bps,
            "w1_bps": w1_bps,
            "m1_bps": m1_bps,
            "ytd_bps": ytd_bps,
        })

    # Generate 3 years (~156 weeks) of curve slopes, credit spreads (OAS), corporate yields, and real yields
    dates = []
    s_2s10s, s_3m10s = [], []
    oas_bbb, oas_bb, oas_b, oas_ccc, oas_hy = [], [], [], [], []
    yld_ig, yld_hy = [], []
    real_10y, breakeven_10y = [], []

    end_dt = datetime.now()
    n_pts = 156
    for k in range(n_pts):
        dt = end_dt - timedelta(days=(n_pts - 1 - k) * 7)
        dates.append(dt.strftime("%Y-%m-%d"))
        p = k / max(n_pts - 1, 1)
        wave = math.sin(k * 0.14) * 0.14 + math.cos(k * 0.07) * 0.09
        # 2s10s un-inverting from -0.85% toward +0.17%
        v2_10 = round(-0.82 + 1.02 * (p ** 1.25) + wave * 0.7, 3)
        v3m_10 = round(-1.45 + 1.52 * (p ** 1.45) + wave * 0.85, 3)
        s_2s10s.append(v2_10)
        s_3m10s.append(v3m_10)

        stress = max(0.0, math.sin(k * 0.11 - 0.8) * 0.35 + (1 - p) * 0.35)
        bbb = round(0.92 + stress * 0.65 + math.sin(k * 0.2) * 0.05, 2)
        bb = round(1.78 + stress * 1.15 + math.sin(k * 0.19) * 0.09, 2)
        b_sp = round(2.74 + stress * 1.85 + math.cos(k * 0.17) * 0.14, 2)
        ccc = round(6.95 + stress * 3.90 + math.sin(k * 0.15) * 0.35, 2)
        hy = round(2.82 + stress * 1.75 + math.sin(k * 0.18) * 0.12, 2)
        oas_bbb.append(bbb)
        oas_bb.append(bb)
        oas_b.append(b_sp)
        oas_ccc.append(ccc)
        oas_hy.append(hy)

        base_tsy = 4.05 + math.sin(k * 0.09) * 0.35 + p * 0.25
        yld_ig.append(round(base_tsy + bbb, 2))
        yld_hy.append(round(base_tsy + hy, 2))
        real_10y.append(round(1.75 + p * 0.38 + math.sin(k * 0.12) * 0.18, 2))
        breakeven_10y.append(round(2.28 + math.cos(k * 0.10) * 0.11, 2))

    return {
        "as_of": end_dt.strftime("%Y-%m-%d"),
        "yield_curve": {
            "tenors": tenors,
            "latest": latest,
            "w1_ago": w1_ago,
            "m1_ago": m1_ago,
            "start_of_year": soy,
        },
        "yield_table": table_rows,
        "history": {
            "dates": dates,
            "s_2s10s": s_2s10s,
            "s_3m10s": s_3m10s,
            "oas": {
                "BBB (IG)": oas_bbb,
                "BB": oas_bb,
                "B": oas_b,
                "CCC & lower": oas_ccc,
                "HY aggregate": oas_hy,
            },
            "corp_yields": {
                "IG Corporate Yield": yld_ig,
                "HY Corporate Yield": yld_hy,
            },
            "real_inflation": {
                "10Y TIPS Real Yield": real_10y,
                "10Y Breakeven Inflation": breakeven_10y,
            },
        },
    }


def get_macro_data() -> Dict[str, Any]:
    now = datetime.now()
    months = []
    for i in range(11, -1, -1):
        # approximate monthly labels ending previous month
        dt = (now.replace(day=15) - timedelta(days=30 * (i + 1)))
        months.append(dt.strftime("%b %Y").upper())

    growth_rows = [
        {"metric": "Chicago Fed NAI (3-mo)", "unit": "vs trend", "polarity": 1, "center": 0.0, "values": [-0.18, -0.12, -0.05, 0.04, -0.09, -0.14, -0.08, 0.02, -0.06, -0.11, -0.04, 0.07]},
        {"metric": "Atlanta Fed GDPNow", "unit": "SAAR %", "polarity": 1, "center": 2.0, "values": [2.4, 2.7, 2.1, 1.9, 2.5, 2.8, 3.0, 2.9, 2.6, 2.5, 2.7, 3.1]},
        {"metric": "Real GDP", "unit": "QoQ SAAR %", "polarity": 1, "center": 2.0, "values": [3.2, None, None, 1.6, None, None, 3.0, None, None, 2.8, None, None]},
        {"metric": "Industrial Production", "unit": "YoY %", "polarity": 1, "center": 0.0, "values": [-0.4, -0.2, 0.1, -0.3, 0.4, 0.8, -0.2, 0.1, -0.5, -0.3, 0.2, 0.5]},
        {"metric": "Real Retail Sales", "unit": "YoY %", "polarity": 1, "center": 0.5, "values": [0.6, 0.3, 0.9, 0.4, 0.5, 0.8, 1.1, 0.9, 0.7, 1.2, 1.4, 1.6]},
        {"metric": "Personal Income", "unit": "MoM %", "polarity": 1, "center": 0.3, "values": [0.4, 0.3, 0.5, 0.3, 0.4, 0.2, 0.3, 0.2, 0.3, 0.6, 0.4, 0.4]},
        {"metric": "Personal Spending", "unit": "MoM %", "polarity": 1, "center": 0.3, "values": [0.5, 0.2, 0.6, 0.2, 0.4, 0.3, 0.5, 0.3, 0.5, 0.4, 0.4, 0.5]},
        {"metric": "Empire State Mfg", "unit": "Index", "polarity": 1, "center": 0.0, "values": [-14.5, -2.4, -20.9, -14.3, -15.6, -6.0, -6.6, -4.7, 11.5, -11.9, 31.2, 5.8]},
        {"metric": "Philly Fed Mfg", "unit": "Index", "polarity": 1, "center": 0.0, "values": [-10.6, 5.2, 3.2, 15.5, 4.5, 1.3, 13.9, -7.0, 1.7, 10.3, -5.5, 4.2]},
    ]

    labor_rows = [
        {"metric": "Unemployment Rate", "unit": "%", "polarity": -1, "center": 4.1, "values": [3.7, 3.9, 3.8, 3.9, 4.0, 4.1, 4.3, 4.2, 4.1, 4.1, 4.2, 4.1]},
        {"metric": "Nonfarm Payrolls", "unit": "MoM k", "polarity": 1, "center": 150.0, "values": [256, 236, 310, 108, 216, 179, 114, 159, 254, 36, 227, 195]},
        {"metric": "Avg Hourly Earnings", "unit": "YoY %", "polarity": -1, "center": 3.8, "values": [4.3, 4.2, 4.1, 3.9, 4.0, 3.8, 3.6, 3.9, 3.9, 4.0, 4.0, 3.9]},
        {"metric": "Job Openings (JOLTS)", "unit": "k", "polarity": 1, "center": 7800.0, "values": [8748, 8813, 8355, 7919, 8230, 7910, 7711, 7861, 7372, 7744, 8098, 7940]},
    ]

    inflation_rows = [
        {"metric": "Headline PCE", "unit": "YoY %", "polarity": -1, "center": 2.3, "values": [2.6, 2.5, 2.7, 2.7, 2.6, 2.5, 2.5, 2.3, 2.1, 2.3, 2.4, 2.4]},
        {"metric": "Core PCE (ex food & energy)", "unit": "YoY %", "polarity": -1, "center": 2.6, "values": [2.9, 2.8, 2.8, 2.8, 2.6, 2.6, 2.6, 2.7, 2.7, 2.8, 2.8, 2.7]},
        {"metric": "Trimmed Mean PCE — 1M ann.", "unit": "Ann. %", "polarity": -1, "center": 2.6, "values": [3.4, 3.1, 2.9, 2.7, 2.4, 2.3, 2.5, 2.6, 2.4, 2.9, 2.6, 2.5]},
        {"metric": "Trimmed Mean PCE — 6M ann.", "unit": "Ann. %", "polarity": -1, "center": 2.6, "values": [3.0, 3.0, 2.9, 2.9, 2.8, 2.6, 2.5, 2.5, 2.5, 2.6, 2.6, 2.5]},
        {"metric": "Trimmed Mean PCE — 12M (YoY)", "unit": "YoY %", "polarity": -1, "center": 2.7, "values": [3.2, 3.1, 3.0, 2.9, 2.8, 2.8, 2.7, 2.7, 2.7, 2.7, 2.7, 2.6]},
        {"metric": "Headline CPI", "unit": "YoY %", "polarity": -1, "center": 2.6, "values": [3.1, 3.2, 3.5, 3.4, 3.3, 3.0, 2.9, 2.5, 2.4, 2.6, 2.7, 2.7]},
        {"metric": "Core CPI (ex food & energy)", "unit": "YoY %", "polarity": -1, "center": 3.1, "values": [3.9, 3.8, 3.8, 3.6, 3.4, 3.3, 3.2, 3.2, 3.3, 3.3, 3.3, 3.2]},
    ]

    fed_horizons = [
        {"horizon": "Next FOMC", "implied": 4.34, "vs_now_bps": -4, "moves_25bp": -0.16, "cut_pct": 18.0, "hold_pct": 80.0, "hike_pct": 2.0, "p25": 4.25, "p75": 4.42},
        {"horizon": "+1 Quarter", "implied": 4.19, "vs_now_bps": -19, "moves_25bp": -0.76, "cut_pct": 62.0, "hold_pct": 35.0, "hike_pct": 3.0, "p25": 4.02, "p75": 4.36},
        {"horizon": "+2 Quarters", "implied": 4.03, "vs_now_bps": -35, "moves_25bp": -1.40, "cut_pct": 78.0, "hold_pct": 18.0, "hike_pct": 4.0, "p25": 3.78, "p75": 4.28},
        {"horizon": "+3 Quarters", "implied": 3.91, "vs_now_bps": -47, "moves_25bp": -1.88, "cut_pct": 83.0, "hold_pct": 12.0, "hike_pct": 5.0, "p25": 3.58, "p75": 4.22},
        {"horizon": "+4 Quarters", "implied": 3.84, "vs_now_bps": -54, "moves_25bp": -2.16, "cut_pct": 85.0, "hold_pct": 9.0, "hike_pct": 6.0, "p25": 3.44, "p75": 4.18},
        {"horizon": "+6 Quarters", "implied": 3.79, "vs_now_bps": -59, "moves_25bp": -2.36, "cut_pct": 84.0, "hold_pct": 9.0, "hike_pct": 7.0, "p25": 3.32, "p75": 4.20},
        {"horizon": "+8 Quarters", "implied": 3.81, "vs_now_bps": -57, "moves_25bp": -2.28, "cut_pct": 81.0, "hold_pct": 10.0, "hike_pct": 9.0, "p25": 3.28, "p75": 4.28},
    ]

    # Stress indices history (3Y weekly)
    stress_dates, nfci_vals, ofr_vals = [], [], []
    n_pts = 156
    for k in range(n_pts):
        dt = now - timedelta(days=(n_pts - 1 - k) * 7)
        stress_dates.append(dt.strftime("%Y-%m-%d"))
        p = k / max(n_pts - 1, 1)
        nfci_vals.append(round(-0.22 - 0.34 * p + math.sin(k * 0.13) * 0.11, 3))
        ofr_vals.append(round(0.45 - 2.15 * p + math.sin(k * 0.15) * 0.65, 3))

    return {
        "as_of": now.strftime("%Y-%m-%d"),
        "months": months,
        "growth": growth_rows,
        "labor": labor_rows,
        "inflation": inflation_rows,
        "fed": {
            "current_target": "4.25% – 4.50%",
            "current_mid": 4.38,
            "effr": 4.33,
            "sofr": 4.31,
            "as_of": now.strftime("%Y-%m-%d"),
            "horizons": fed_horizons,
        },
        "stress": {
            "dates": stress_dates,
            "nfci": nfci_vals,
            "ofr": ofr_vals,
        },
    }
