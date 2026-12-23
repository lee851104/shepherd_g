/**
 * Static Builder for GitHub Actions -> GitHub Pages deployment.
 * Pulls live Yahoo Finance market series during the Actions workflow run,
 * pre-computes JSON snapshots into dist/data/*, and copies static frontend files into dist/.
 */

const fs = require('fs');
const path = require('path');
const engine = require('../server.js');

const ROOT = path.resolve(__dirname, '..');
const STATIC_DIR = path.join(ROOT, 'static');
const DIST_DIR = path.join(ROOT, 'dist');
const DATA_DIR = path.join(DIST_DIR, 'data');

function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
}

function writeJson(filePath, obj) {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, JSON.stringify(obj));
}

async function main() {
  console.log('[build_pages] Cleaning & preparing dist/...');
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  ensureDir(DATA_DIR);
  ensureDir(path.join(DATA_DIR, 'series'));
  ensureDir(path.join(DATA_DIR, 'fundamentals'));

  // Copy static assets + .nojekyll
  for (const fname of ['index.html', 'styles.css', 'app.js', 'standalone_engine.js']) {
    fs.copyFileSync(path.join(STATIC_DIR, fname), path.join(DIST_DIR, fname));
  }
  fs.writeFileSync(path.join(DIST_DIR, '.nojekyll'), '');

  console.log('[build_pages] Generating core dashboard snapshots...');
  writeJson(path.join(DATA_DIR, 'concepts.json'), { items: engine.CONCEPT_CATALOG });
  const [markets, rotL1, rotL2] = await Promise.all([
    engine.getMarketsOverview(),
    engine.getSectorRotation('L1', 'Cap-wtd', '3M'),
    engine.getSectorRotation('L2', 'Cap-wtd', '3M'),
  ]);
  writeJson(path.join(DATA_DIR, 'markets.json'), markets);
  writeJson(path.join(DATA_DIR, 'heatmap.json'), engine.getHeatmapData());
  writeJson(path.join(DATA_DIR, 'rotation_L1.json'), rotL1);
  writeJson(path.join(DATA_DIR, 'rotation_L2.json'), rotL2);
  writeJson(path.join(DATA_DIR, 'fixed-income.json'), engine.getFixedIncomeData());
  writeJson(path.join(DATA_DIR, 'macro.json'), engine.getMacroData());

  // Pre-fetch 10Y daily OHLCV series for popular ETFs & stocks so Ratio & Single-Ticker backtests use real Yahoo data!
  const coreTickers = [
    'SOXX', 'XSD', 'SMH', 'QQQ', 'SPY', 'IGV', 'RSP', 'IWM', 'XLY', 'XLP', 'GDX', 'GLD', 'HYG', 'IEF',
    'NVDA', 'TSLA', 'PLTR', 'ORCL', 'AAPL', 'MSFT', 'AVGO', 'AMD', 'AMZN', 'GOOGL', 'META', 'MU',
  ];
  console.log(`[build_pages] Fetching 10Y OHLCV series for ${coreTickers.length} core tickers...`);
  for (const sym of coreTickers) {
    const h = await engine.fetchHistory(sym, '10y');
    // Round floats tightly to keep JSON small and fast on GitHub Pages
    const compactRows = h.rows.map((r) => ({
      date: r.date,
      open: Math.round(r.open * 100) / 100,
      high: Math.round(r.high * 100) / 100,
      low: Math.round(r.low * 100) / 100,
      close: Math.round(r.close * 100) / 100,
      volume: Math.round(r.volume),
    }));
    writeJson(path.join(DATA_DIR, 'series', `${sym}.json`), { symbol: sym, source: h.source, rows: compactRows });
  }

  // Fundamentals snapshots for popular equities
  const fundTickers = ['NVDA', 'TSLA', 'PLTR', 'ORCL', 'AAPL', 'MSFT', 'AVGO', 'AMD', 'AMZN', 'GOOGL', 'META'];
  for (const sym of fundTickers) {
    const f = await engine.getFundamentals(sym);
    writeJson(path.join(DATA_DIR, 'fundamentals', `${sym}.json`), f);
  }

  // Peers catalog for REL VALUE
  const semi = engine.getPeerComparables('NVDA', 'GICS ind');
  const soft = engine.getPeerComparables('MSFT', 'Software & Cloud');
  const mega = engine.getPeerComparables('TSLA', 'Mega-Cap Tech');
  writeJson(path.join(DATA_DIR, 'peers_catalog.json'), {
    as_of: semi.as_of,
    SEMI: { industry: semi.industry, rows: semi.rows, median: semi.median },
    SOFT: { industry: soft.industry, rows: soft.rows, median: soft.median },
    MEGA: { industry: mega.industry, rows: mega.rows, median: mega.median },
  });

  console.log('[build_pages] Static site successfully built in dist/!');
}

main().catch((err) => {
  console.error('[build_pages] Build failed:', err);
  process.exit(1);
});
