/**
 * SHEPHERD CAPITAL MARKETS — MARKET DASHBOARD (Zero-Dependency Node.js Server)
 * Serves static Bloomberg-style UI + live Yahoo Finance v8 chart fetching & quantitative engine
 * on http://127.0.0.1:8000 with instant institutional fallback datasets.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = Number(process.env.PORT || 8000);
const HOST = process.env.HOST || '127.0.0.1';
const STATIC_DIR = path.join(__dirname, 'static');

/* ---------------- IN-MEMORY TTL CACHE ---------------- */
const CACHE = new Map();
function cacheGet(key, ttlMs = 300_000) {
  const hit = CACHE.get(key);
  if (hit && Date.now() - hit.ts < ttlMs) return hit.val;
  return null;
}
function cacheSet(key, val) {
  CACHE.set(key, { ts: Date.now(), val });
  return val;
}

/* ---------------- QUANT HELPERS ---------------- */
function round(v, d = 2) {
  if (v === null || v === undefined || !Number.isFinite(v)) return null;
  const f = 10 ** d;
  return Math.round(v * f) / f;
}

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rollingMean(arr, win, minP = 5) {
  const out = new Array(arr.length).fill(null);
  let sum = 0;
  let cnt = 0;
  const q = [];
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    q.push(v);
    if (v !== null && Number.isFinite(v)) { sum += v; cnt++; }
    if (q.length > win) {
      const old = q.shift();
      if (old !== null && Number.isFinite(old)) { sum -= old; cnt--; }
    }
    if (cnt >= minP) out[i] = sum / cnt;
  }
  return out;
}

function rollingStd(arr, win, minP = 20) {
  const out = new Array(arr.length).fill(null);
  for (let i = 0; i < arr.length; i++) {
    const start = Math.max(0, i - win + 1);
    const vals = [];
    for (let j = start; j <= i; j++) {
      if (arr[j] !== null && Number.isFinite(arr[j])) vals.push(arr[j]);
    }
    if (vals.length >= minP) {
      const m = vals.reduce((a, b) => a + b, 0) / vals.length;
      const variance = vals.reduce((a, b) => a + (b - m) ** 2, 0) / (vals.length - 1 || 1);
      out[i] = Math.sqrt(variance);
    }
  }
  return out;
}

function ema(arr, span) {
  const alpha = 2 / (span + 1);
  const out = new Array(arr.length).fill(null);
  let prev = null;
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (v === null || !Number.isFinite(v)) continue;
    prev = prev === null ? v : alpha * v + (1 - alpha) * prev;
    out[i] = prev;
  }
  return out;
}

function median(vals) {
  const clean = vals.filter((v) => v !== null && v !== undefined && Number.isFinite(v)).sort((a, b) => a - b);
  if (!clean.length) return null;
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 ? clean[mid] : (clean[mid - 1] + clean[mid]) / 2;
}

function fmtDate(d) {
  return d.toISOString().slice(0, 10);
}

function bdateList(count) {
  const out = [];
  const cur = new Date();
  while (out.length < count) {
    const wd = cur.getDay();
    if (wd !== 0 && wd !== 6) out.push(fmtDate(cur));
    cur.setDate(cur.getDate() - 1);
  }
  return out.reverse();
}

/* ---------------- LIVE YAHOO FINANCE + SYNTHETIC FALLBACK ---------------- */
const BASE_PRICE_MAP = {
  SPY: 595.4, QQQ: 522.8, IWM: 232.1, DIA: 438.5, SOXX: 214.8, XSD: 258.4, SMH: 252.6,
  IGV: 98.5, WCLD: 37.2, CIBR: 64.8, HACK: 72.4, BOTZ: 33.1, AIQ: 39.6, ARKK: 56.4,
  URA: 31.8, NLR: 86.5, TAN: 38.4, ICLN: 12.6, ITA: 152.3, XAR: 164.2,
  XBI: 96.4, IBB: 139.2, KRE: 62.5, KBE: 57.8, XHB: 112.4, ITB: 109.6,
  XRT: 81.2, IYT: 71.4, JETS: 24.5, GDX: 38.9, GLD: 245.2, SLV: 28.4,
  USO: 73.5, XOP: 134.6, KWEB: 31.2, FXI: 32.1, BITO: 24.8, TLT: 92.4,
  RSP: 182.3, HYG: 79.6, IEF: 94.1,
  NVDA: 150.62, TSM: 198.4, TSLA: 436.2, PLTR: 74.25, ORCL: 188.4, AAPL: 246.8,
  MSFT: 448.3, AVGO: 224.5, AMD: 134.8,
  XLK: 238.2, XLF: 49.6, XLV: 143.1, XLY: 228.4, XLC: 99.6,
  XLI: 138.5, XLP: 81.4, XLE: 88.2, XLU: 77.3, XLRE: 42.1, XLB: 89.0,
};

/* ---------------- THEMATIC CONCEPT & TICKER CATALOG ---------------- */
const CONCEPT_CATALOG = [
  // Semiconductors
  { symbol: 'SOXX', concept: '半導體概念 (廣泛權重)', name: 'iShares Semiconductor ETF', bench: 'SPY', tags: '半導體 晶片 費半 semi chip ic soxx' },
  { symbol: 'SMH', concept: '半導體龍頭概念 (市值型)', name: 'VanEck Semiconductor ETF', bench: 'SPY', tags: '半導體 台積電 輝達 龍頭 smh semi nvda tsm' },
  { symbol: 'XSD', concept: '中小型等權重半導體概念', name: 'SPDR S&P Semiconductor Equal Weight ETF', bench: 'SMH', tags: '半導體 等權重 中小型IC xsd equal semi' },
  // AI, Software, Cyber, Cloud
  { symbol: 'IGV', concept: '北美軟體與 SaaS 概念', name: 'iShares Expanded Tech-Software Sector ETF', bench: 'SPY', tags: '軟體 雲端 saas software cloud igv' },
  { symbol: 'BOTZ', concept: 'AI 人工智慧與機器人概念', name: 'Global X Robotics & Artificial Intelligence ETF', bench: 'SPY', tags: 'ai 人工智慧 機器人 自動化 robotics botz' },
  { symbol: 'AIQ', concept: 'AI 大數據與大型科技概念', name: 'Global X Artificial Intelligence & Technology ETF', bench: 'SPY', tags: 'ai 生成式ai 大數據 科技 aiq' },
  { symbol: 'CIBR', concept: '網路資安概念', name: 'First Trust NASDAQ Cybersecurity ETF', bench: 'SPY', tags: '資安 網路安全 防駭 cybersecurity cibr hack' },
  { symbol: 'WCLD', concept: '雲端運算概念', name: 'WisdomTree Cloud Computing Fund', bench: 'SPY', tags: '雲端 伺服器 saas cloud wcld' },
  { symbol: 'ARKK', concept: '破壞式創新成長概念', name: 'ARK Innovation ETF', bench: 'QQQ', tags: '創新 成長 投機 木頭姐 arkk cathie' },
  // Power, Nuclear, Defense, Industrials
  { symbol: 'URA', concept: '核能與鈾礦電力概念', name: 'Global X Uranium ETF', bench: 'SPY', tags: '核能 核電 鈾礦 AI電力 資料中心電力 uranium nuclear ura' },
  { symbol: 'XLU', concept: '公用事業與電力概念', name: 'Utilities Select Sector SPDR Fund', bench: 'SPY', tags: '電力 公用事業 水電 防禦 utilities power xlu' },
  { symbol: 'TAN', concept: '太陽能綠電概念', name: 'Invesco Solar ETF', bench: 'SPY', tags: '太陽能 綠能 新能源 清潔能源 solar clean tan' },
  { symbol: 'ITA', concept: '軍工與航太國防概念', name: 'iShares U.S. Aerospace & Defense ETF', bench: 'SPY', tags: '軍工 國防 航太 武器 飛機 defense aerospace ita' },
  { symbol: 'XLI', concept: '美國工業與基建概念', name: 'Industrial Select Sector SPDR Fund', bench: 'SPY', tags: '工業 製造 基建 機械 industrials infrastructure xli' },
  { symbol: 'IYT', concept: '運輸物流與航運概念', name: 'iShares U.S. Transportation ETF', bench: 'SPY', tags: '運輸 物流 鐵路 航空 貨運 transport iyt' },
  // Financials, Banks, Housing, Small Cap
  { symbol: 'XLF', concept: '大型金融與華爾街投行概念', name: 'Financial Select Sector SPDR Fund', bench: 'SPY', tags: '金融 銀行 投行 保險 financials bank xlf' },
  { symbol: 'KRE', concept: '美國區域銀行概念', name: 'SPDR S&P Regional Banking ETF', bench: 'SPY', tags: '區域銀行 中小銀行 降息受惠 regional bank kre' },
  { symbol: 'XHB', concept: '美國房屋建築與房市概念', name: 'SPDR S&P Homebuilders ETF', bench: 'SPY', tags: '房地產 建商 房屋 營建 房貸 homebuilders housing xhb' },
  { symbol: 'XLRE', concept: '不動產 REITs 收息概念', name: 'Real Estate Select Sector SPDR Fund', bench: 'SPY', tags: '房產 reits 不動產 收租 資料中心房產 xlre' },
  { symbol: 'IWM', concept: '羅素 2000 小型股概念', name: 'iShares Russell 2000 ETF', bench: 'SPY', tags: '小型股 羅素 內需 中小企業 small cap russell iwm' },
  { symbol: 'RSP', concept: '標普 500 等權重市場寬度概念', name: 'Invesco S&P 500 Equal Weight ETF', bench: 'SPY', tags: '等權重 市場寬度 百花齊放 equal weight breadth rsp' },
  // Healthcare, Biotech, Consumer
  { symbol: 'XBI', concept: '中小型生技新藥概念', name: 'SPDR S&P Biotech ETF', bench: 'SPY', tags: '生技 新藥 醫療 臨床 biotech pharma xbi' },
  { symbol: 'XLV', concept: '大型醫療保健與製藥概念', name: 'Health Care Select Sector SPDR Fund', bench: 'SPY', tags: '醫療 保健 藥廠 減肥藥 healthcare pharma xlv' },
  { symbol: 'XLY', concept: '非必需消費與景氣循環概念', name: 'Consumer Discretionary Select Sector SPDR', bench: 'XLP', tags: '消費 選擇性消費 電動車 電商 景氣 discretionary xly' },
  { symbol: 'XLP', concept: '必需消費與防禦避險概念', name: 'Consumer Staples Select Sector SPDR', bench: 'SPY', tags: '必需消費 食品 超市 避險 防禦 staples defensive xlp' },
  { symbol: 'XRT', concept: '美國零售百貨概念', name: 'SPDR S&P Retail ETF', bench: 'SPY', tags: '零售 百貨 電商 消費力 retail shopping xrt' },
  // Commodities, Gold, Energy, Crypto, China, Bonds
  { symbol: 'GDX', concept: '黃金礦業股概念', name: 'VanEck Gold Miners ETF', bench: 'GLD', tags: '金礦 黃金礦業 貴金屬 gold miners gdx' },
  { symbol: 'GLD', concept: '實體黃金避險概念', name: 'SPDR Gold Shares', bench: 'SPY', tags: '黃金 避險 抗通膨 貴金屬 gold gld' },
  { symbol: 'SLV', concept: '白銀與工業貴金屬概念', name: 'iShares Silver Trust', bench: 'GLD', tags: '白銀 貴金屬 silver slv' },
  { symbol: 'XLE', concept: '傳統石油與能源巨頭概念', name: 'Energy Select Sector SPDR Fund', bench: 'SPY', tags: '石油 能源 天然氣 油價 energy oil gas xle' },
  { symbol: 'XOP', concept: '油氣探勘與頁岩油概念', name: 'SPDR S&P Oil & Gas Exploration & Production', bench: 'SPY', tags: '油氣 頁岩油 探勘 原油 oil exploration xop' },
  { symbol: 'XLB', concept: '原物料與化工金屬概念', name: 'Materials Select Sector SPDR Fund', bench: 'SPY', tags: '原物料 銅 礦業 化工 materials copper xlb' },
  { symbol: 'BITO', concept: '比特幣與加密貨幣概念', name: 'ProShares Bitcoin ETF', bench: 'QQQ', tags: '比特幣 加密貨幣 虛擬貨幣 crypto bitcoin bito' },
  { symbol: 'KWEB', concept: '中國網路科技中概股概念', name: 'KraneShares CSI China Internet ETF', bench: 'SPY', tags: '中國 中概股 港股 互聯網 china internet kweb' },
  { symbol: 'TLT', concept: '20年期以上長天期美債概念', name: 'iShares 20+ Year Treasury Bond ETF', bench: 'SPY', tags: '美債 長債 公債 降息 避險 treasury bond tlt' },
  { symbol: 'HYG', concept: '高收益公司債 (風險偏好) 概念', name: 'iShares iBoxx $ High Yield Corporate Bond ETF', bench: 'IEF', tags: '高收益債 垃圾債 信用風險 風險偏好 high yield credit hyg' },
  // Broad Market Benchmarks & Flagship Leaders
  { symbol: 'SPY', concept: '標普 500 大盤基準', name: 'SPDR S&P 500 ETF Trust', bench: 'RSP', tags: '大盤 標普 美股大盤 sp500 spy benchmark' },
  { symbol: 'QQQ', concept: '納斯達克 100 科技大盤', name: 'Invesco QQQ Trust (Nasdaq-100)', bench: 'SPY', tags: '納指 那斯達克 科技大盤 nasdaq qqq' },
  { symbol: 'XLK', concept: '科技巨頭板塊概念', name: 'Technology Select Sector SPDR Fund', bench: 'SPY', tags: '科技 資訊科技 蘋果 微軟 tech xlk' },
  { symbol: 'XLC', concept: '通訊服務與社群媒體概念', name: 'Communication Services Select Sector SPDR', bench: 'SPY', tags: '通訊 社群 廣告 串流 google meta xlc' },
  { symbol: 'NVDA', concept: 'AI 算力晶片龍頭', name: 'Nvidia Corp.', bench: 'SOXX', tags: '輝達 英偉達 ai晶片 gpu 半導體 nvidia nvda' },
  { symbol: 'TSM', concept: '先進晶圓代工龍頭', name: 'Taiwan Semiconductor Mfg (ADR)', bench: 'SOXX', tags: '台積電 晶圓代工 半導體 tsmc tsm' },
  { symbol: 'AVGO', concept: 'AI 網通與 ASIC 客製晶片', name: 'Broadcom Inc.', bench: 'SOXX', tags: '博通 asic 網通晶片 半導體 broadcom avgo' },
  { symbol: 'AMD', concept: 'AI 與伺服器處理器晶片', name: 'Advanced Micro Devices', bench: 'SOXX', tags: '超微 cpu gpu 半導體 amd' },
  { symbol: 'PLTR', concept: 'AI 國防與企業決策軟體', name: 'Palantir Technologies', bench: 'IGV', tags: 'ai軟體 國防大數據 palantir pltr' },
  { symbol: 'TSLA', concept: '電動車・自駕 Robotaxi 與機器人', name: 'Tesla Inc.', bench: 'SPY', tags: '特斯拉 電動車 自駕 機器人 ev robotaxi tesla tsla' },
];

async function searchConceptsAndTickers(query = '') {
  const q = (query || '').trim();
  if (!q) {
    return { query: '', items: CONCEPT_CATALOG.slice(0, 18) };
  }
  const ql = q.toLowerCase();
  const localMatches = CONCEPT_CATALOG.filter((it) =>
    it.symbol.toLowerCase().includes(ql) ||
    it.concept.toLowerCase().includes(ql) ||
    it.name.toLowerCase().includes(ql) ||
    it.tags.toLowerCase().includes(ql)
  ).slice(0, 12);

  // Also query Yahoo Finance live autocomplete for arbitrary global equities/ETFs if ASCII query
  const seen = new Set(localMatches.map((x) => x.symbol));
  const remoteMatches = [];
  if (/^[a-zA-Z0-9.\-^]{1,12}$/.test(q)) {
    const cacheKey = `search:${ql}`;
    const cached = cacheGet(cacheKey, 600_000);
    if (cached) {
      cached.forEach((m) => { if (!seen.has(m.symbol)) { seen.add(m.symbol); remoteMatches.push(m); } });
    } else {
      try {
        const url = `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=8&newsCount=0`;
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 3000);
        const resp = await fetch(url, {
          signal: ctrl.signal,
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        });
        clearTimeout(timer);
        if (resp.ok) {
          const j = await resp.json();
          const fetched = (j.quotes || [])
            .filter((x) => x.symbol && ['EQUITY', 'ETF', 'INDEX'].includes(x.quoteType))
            .map((x) => ({
              symbol: x.symbol,
              concept: x.quoteType === 'ETF' ? '美股主題 / 產業 ETF' : (x.industry || x.sector || '美股個股'),
              name: x.shortname || x.longname || x.symbol,
              bench: 'SPY',
            }));
          cacheSet(cacheKey, fetched);
          fetched.forEach((m) => { if (!seen.has(m.symbol)) { seen.add(m.symbol); remoteMatches.push(m); } });
        }
      } catch (_) { /* ignore remote search timeout */ }
    }
  }

  return {
    query: q,
    items: [...localMatches, ...remoteMatches].slice(0, 15),
  };
}

function syntheticHistory(sym, days = 1500) {
  const seed = hashSeed(sym.toUpperCase());
  const rand = mulberry32(seed);
  const dates = bdateList(days);
  const targetLast = BASE_PRICE_MAP[sym.toUpperCase()] || (45 + (seed % 260));
  const drift = ['XLE', 'XLRE', 'INTC'].includes(sym) ? 0.0001 : 0.00038;
  const vol = ['SPY', 'QQQ', 'XLK', 'XLF', 'XLP', 'XLU', 'IEF', 'HYG'].includes(sym) ? 0.012 : 0.021;
  const phase = (seed % 100) / 14.0;

  const raw = new Array(days);
  let acc = 0;
  for (let i = 0; i < days; i++) {
    // Box-Muller normal
    const u1 = Math.max(1e-7, rand());
    const u2 = rand();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    const t = (i / days) * 6 * Math.PI;
    const cyc = Math.sin(t + phase) * 0.0018 + Math.cos(t * 0.45 + phase) * 0.0012;
    acc += drift + z * vol + cyc;
    raw[i] = Math.exp(acc);
  }
  const scale = targetLast / raw[days - 1];
  const rows = [];
  for (let i = 0; i < days; i++) {
    const close = raw[i] * scale;
    const prev = i > 0 ? raw[i - 1] * scale : close * 0.997;
    const open = prev * (1 + (rand() - 0.5) * 0.005);
    const sp = 0.004 + rand() * 0.01;
    const high = Math.max(open, close) * (1 + sp * 0.6);
    const low = Math.min(open, close) * (1 - sp * 0.6);
    const volume = Math.floor(4_000_000 + rand() * 55_000_000);
    rows.push({ date: dates[i], open, high, low, close, volume });
  }
  return { rows, source: 'SNAPSHOT' };
}

async function fetchHistory(symbol, range = '5y') {
  const sym = (symbol || 'SPY').trim().toUpperCase().replace(/\./g, '-');
  const key = `hist:${sym}:${range}`;
  const cached = cacheGet(key);
  if (cached) return cached;

  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=1d&includePrePost=false`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4500);
    const resp = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
    });
    clearTimeout(timer);
    if (resp.ok) {
      const json = await resp.json();
      const res = json?.chart?.result?.[0];
      const ts = res?.timestamp || [];
      const q = res?.indicators?.quote?.[0] || {};
      const adj = res?.indicators?.adjclose?.[0]?.adjclose;
      const rows = [];
      for (let i = 0; i < ts.length; i++) {
        const c = (adj && adj[i] != null) ? adj[i] : q.close?.[i];
        if (c == null || !Number.isFinite(c) || c <= 0) continue;
        const rawClose = q.close?.[i] || c;
        const factor = rawClose > 0 ? c / rawClose : 1;
        rows.push({
          date: new Date(ts[i] * 1000).toISOString().slice(0, 10),
          open: (q.open?.[i] ?? rawClose) * factor,
          high: (q.high?.[i] ?? rawClose) * factor,
          low: (q.low?.[i] ?? rawClose) * factor,
          close: c,
          volume: q.volume?.[i] ?? 10_000_000,
        });
      }
      if (rows.length >= 30) {
        return cacheSet(key, { rows, source: 'LIVE' });
      }
    }
  } catch (_) {
    // Graceful fallback below
  }
  const days = range === '10y' ? 2500 : 1400;
  return cacheSet(key, syntheticHistory(sym, days));
}

function sliceRowsByPeriod(rows, period) {
  if (!rows.length) return rows;
  const p = (period || '1Y').toUpperCase();
  const barMap = { '1M': 22, '3M': 64, '6M': 128, '1Y': 253, '2Y': 506, '3Y': 758, '5Y': 1260, '10Y': 2520 };
  if (p === 'YTD') {
    const yr = rows[rows.length - 1].date.slice(0, 4);
    const sub = rows.filter((r) => r.date.startsWith(yr));
    return sub.length >= 5 ? sub : rows.slice(-180);
  }
  const n = barMap[p] || 253;
  return rows.slice(-n);
}

/* ---------------- BASELINE DATASETS ---------------- */
const GICS_SECTORS = [
  { etf: 'XLK', name: 'Information Technology', short: 'Technology', weight: 31.8, count: 69 },
  { etf: 'XLF', name: 'Financials', short: 'Financials', weight: 13.6, count: 72 },
  { etf: 'XLV', name: 'Health Care', short: 'Health Care', weight: 10.9, count: 62 },
  { etf: 'XLY', name: 'Consumer Discretionary', short: 'Cons. Disc.', weight: 10.7, count: 51 },
  { etf: 'XLC', name: 'Communication Services', short: 'Comm. Svcs', weight: 9.4, count: 22 },
  { etf: 'XLI', name: 'Industrials', short: 'Industrials', weight: 8.3, count: 78 },
  { etf: 'XLP', name: 'Consumer Staples', short: 'Cons. Staples', weight: 5.6, count: 38 },
  { etf: 'XLE', name: 'Energy', short: 'Energy', weight: 3.3, count: 22 },
  { etf: 'XLU', name: 'Utilities', short: 'Utilities', weight: 2.4, count: 31 },
  { etf: 'XLRE', name: 'Real Estate', short: 'Real Estate', weight: 2.1, count: 31 },
  { etf: 'XLB', name: 'Materials', short: 'Materials', weight: 1.9, count: 27 },
];

const L2_GROUPS = [
  { etf: 'SMH', name: 'Semiconductors & Equip', weight: 11.9 },
  { etf: 'IGV', name: 'Software & Services', weight: 10.4 },
  { etf: 'XLK', name: 'Tech Hardware & Equip', weight: 9.5 },
  { etf: 'KBE', name: 'Banks', weight: 4.8 },
  { etf: 'IAI', name: 'Capital Markets & FinTech', weight: 5.3 },
  { etf: 'IBB', name: 'Pharma & Biotech', weight: 6.4 },
  { etf: 'IHI', name: 'Health Care Equip & Svcs', weight: 4.5 },
  { etf: 'XRT', name: 'Retailing & E-Commerce', weight: 6.8 },
  { etf: 'XLC', name: 'Media & Interactive Ent.', weight: 9.4 },
  { etf: 'ITA', name: 'Aerospace & Defense', weight: 3.2 },
  { etf: 'IYT', name: 'Transportation', weight: 2.1 },
  { etf: 'XLP', name: 'Food, Beverage & Staples', weight: 5.6 },
  { etf: 'XOP', name: 'Oil, Gas & Consumable Fuels', weight: 3.3 },
  { etf: 'XLU', name: 'Electric & Multi-Utilities', weight: 2.4 },
  { etf: 'VNQ', name: 'Equity REITs', weight: 2.1 },
  { etf: 'XME', name: 'Metals, Mining & Chemicals', weight: 1.9 },
];

const SP500_CONSTITUENTS = [
  { ticker: 'AAPL', name: 'Apple Inc.', sector: 'Information Technology', sub: 'Tech Hardware', weight: 7.12, price: 246.80, d1: 0.84, w1: 2.10, m1: 5.40, m3: 8.90, ytd: 24.5, y1: 26.8 },
  { ticker: 'NVDA', name: 'Nvidia Corp.', sector: 'Information Technology', sub: 'Semiconductors', weight: 6.64, price: 150.62, d1: 2.45, w1: 4.18, m1: -3.20, m3: 11.40, ytd: 68.2, y1: 74.5 },
  { ticker: 'MSFT', name: 'Microsoft Corp.', sector: 'Information Technology', sub: 'Systems Software', weight: 6.18, price: 448.30, d1: 0.62, w1: 1.45, m1: 3.10, m3: 4.20, ytd: 16.4, y1: 18.9 },
  { ticker: 'AVGO', name: 'Broadcom Inc.', sector: 'Information Technology', sub: 'Semiconductors', weight: 2.15, price: 224.50, d1: 3.65, w1: 8.90, m1: 18.4, m3: 29.1, ytd: 82.4, y1: 89.2 },
  { ticker: 'ORCL', name: 'Oracle Corp.', sector: 'Information Technology', sub: 'Systems Software', weight: 0.92, price: 188.40, d1: 4.12, w1: 6.80, m1: 9.50, m3: 16.2, ytd: 54.1, y1: 58.0 },
  { ticker: 'CRM', name: 'Salesforce Inc.', sector: 'Information Technology', sub: 'Application Software', weight: 0.68, price: 342.10, d1: -0.45, w1: 1.20, m1: 4.80, m3: 14.5, ytd: 28.4, y1: 31.0 },
  { ticker: 'AMD', name: 'Advanced Micro Devices', sector: 'Information Technology', sub: 'Semiconductors', weight: 0.52, price: 134.80, d1: 1.92, w1: -1.80, m1: -7.40, m3: -12.6, ytd: -8.5, y1: -5.2 },
  { ticker: 'PLTR', name: 'Palantir Technologies', sector: 'Information Technology', sub: 'Application Software', weight: 0.44, price: 74.25, d1: 3.88, w1: 7.40, m1: 21.5, m3: 64.0, ytd: 185.0, y1: 198.0 },
  { ticker: 'ADBE', name: 'Adobe Inc.', sector: 'Information Technology', sub: 'Application Software', weight: 0.43, price: 462.00, d1: -1.85, w1: -5.40, m1: -9.20, m3: -14.1, ytd: -18.6, y1: -16.9 },
  { ticker: 'MU', name: 'Micron Technology', sector: 'Information Technology', sub: 'Semiconductors', weight: 0.31, price: 108.40, d1: 2.74, w1: 5.10, m1: 3.80, m3: 12.4, ytd: 22.8, y1: 27.1 },
  { ticker: 'TXN', name: 'Texas Instruments', sector: 'Information Technology', sub: 'Semiconductors', weight: 0.37, price: 194.20, d1: 1.15, w1: 2.30, m1: -1.40, m3: -3.2, ytd: 11.5, y1: 14.2 },
  { ticker: 'QCOM', name: 'Qualcomm Inc.', sector: 'Information Technology', sub: 'Semiconductors', weight: 0.36, price: 162.70, d1: 1.48, w1: 2.05, m1: -2.10, m3: -4.8, ytd: 10.4, y1: 12.9 },
  { ticker: 'BRK-B', name: 'Berkshire Hathaway', sector: 'Financials', sub: 'Multi-Sector Holdings', weight: 1.68, price: 458.20, d1: -0.38, w1: -1.10, m1: -2.30, m3: 1.80, ytd: 23.4, y1: 25.1 },
  { ticker: 'JPM', name: 'JPMorgan Chase', sector: 'Financials', sub: 'Diversified Banks', weight: 1.38, price: 243.90, d1: 0.92, w1: 1.85, m1: 3.60, m3: 14.8, ytd: 38.2, y1: 41.5 },
  { ticker: 'V', name: 'Visa Inc.', sector: 'Financials', sub: 'Transaction Processing', weight: 1.08, price: 314.60, d1: 0.44, w1: 1.20, m1: 4.10, m3: 9.40, ytd: 20.1, y1: 21.8 },
  { ticker: 'MA', name: 'Mastercard Inc.', sector: 'Financials', sub: 'Transaction Processing', weight: 0.86, price: 528.40, d1: 0.51, w1: 1.35, m1: 3.80, m3: 8.20, ytd: 22.9, y1: 24.6 },
  { ticker: 'BAC', name: 'Bank of America', sector: 'Financials', sub: 'Diversified Banks', weight: 0.62, price: 45.80, d1: 1.12, w1: 2.10, m1: 1.90, m3: 13.4, ytd: 32.5, y1: 35.0 },
  { ticker: 'GS', name: 'Goldman Sachs', sector: 'Financials', sub: 'Investment Banking', weight: 0.38, price: 584.20, d1: 1.64, w1: 2.90, m1: 4.50, m3: 19.2, ytd: 48.7, y1: 52.3 },
  { ticker: 'LLY', name: 'Eli Lilly & Co.', sector: 'Health Care', sub: 'Pharmaceuticals', weight: 1.26, price: 792.40, d1: -0.94, w1: -2.10, m1: -4.50, m3: -12.8, ytd: 31.2, y1: 34.8 },
  { ticker: 'UNH', name: 'UnitedHealth Group', sector: 'Health Care', sub: 'Managed Health Care', weight: 0.94, price: 518.60, d1: -2.35, w1: -6.80, m1: -11.4, m3: -10.5, ytd: -2.4, y1: -1.1 },
  { ticker: 'JNJ', name: 'Johnson & Johnson', sector: 'Health Care', sub: 'Pharmaceuticals', weight: 0.72, price: 148.20, d1: -0.22, w1: -0.85, m1: -3.10, m3: -8.4, ytd: -5.2, y1: -3.8 },
  { ticker: 'ABBV', name: 'AbbVie Inc.', sector: 'Health Care', sub: 'Biotechnology', weight: 0.64, price: 176.90, d1: 0.35, w1: 0.90, m1: 2.10, m3: -6.2, ytd: 14.1, y1: 16.5 },
  { ticker: 'ISRG', name: 'Intuitive Surgical', sector: 'Health Care', sub: 'Health Care Equip', weight: 0.39, price: 538.10, d1: 1.14, w1: 2.60, m1: 5.40, m3: 11.2, ytd: 56.4, y1: 60.2 },
  { ticker: 'AMZN', name: 'Amazon.com Inc.', sector: 'Consumer Discretionary', sub: 'Broadline Retail', weight: 4.18, price: 227.40, d1: 1.38, w1: 3.45, m1: 9.80, m3: 18.6, ytd: 46.5, y1: 49.8 },
  { ticker: 'TSLA', name: 'Tesla Inc.', sector: 'Consumer Discretionary', sub: 'Automobile Mfrs', weight: 2.24, price: 436.20, d1: 3.42, w1: 9.60, m1: 28.4, m3: 78.5, ytd: 75.2, y1: 79.4 },
  { ticker: 'HD', name: 'Home Depot Inc.', sector: 'Consumer Discretionary', sub: 'Home Improvement', weight: 0.82, price: 412.80, d1: -0.54, w1: -1.20, m1: 1.40, m3: 8.10, ytd: 18.9, y1: 21.2 },
  { ticker: 'MCD', name: "McDonald's Corp.", sector: 'Consumer Discretionary', sub: 'Restaurants', weight: 0.44, price: 296.50, d1: -0.31, w1: -0.70, m1: 0.50, m3: 2.10, ytd: 1.8, y1: 3.4 },
  { ticker: 'NKE', name: 'Nike Inc.', sector: 'Consumer Discretionary', sub: 'Apparel & Footwear', weight: 0.21, price: 77.40, d1: -1.42, w1: -2.80, m1: -1.90, m3: -5.4, ytd: -27.5, y1: -29.1 },
  { ticker: 'META', name: 'Meta Platforms', sector: 'Communication Services', sub: 'Interactive Media', weight: 2.74, price: 618.50, d1: 1.54, w1: 2.80, m1: 7.10, m3: 15.4, ytd: 72.6, y1: 78.9 },
  { ticker: 'GOOGL', name: 'Alphabet Inc.', sector: 'Communication Services', sub: 'Interactive Media', weight: 3.86, price: 194.80, d1: 1.82, w1: 5.90, m1: 11.2, m3: 21.8, ytd: 38.4, y1: 42.1 },
  { ticker: 'NFLX', name: 'Netflix Inc.', sector: 'Communication Services', sub: 'Movies & Entertainment', weight: 0.78, price: 918.40, d1: 0.96, w1: 2.40, m1: 10.5, m3: 30.2, ytd: 86.4, y1: 91.0 },
  { ticker: 'DIS', name: 'Walt Disney Co.', sector: 'Communication Services', sub: 'Movies & Entertainment', weight: 0.42, price: 113.80, d1: 0.28, w1: -0.60, m1: 4.90, m3: 24.1, ytd: 25.4, y1: 23.8 },
  { ticker: 'GE', name: 'GE Aerospace', sector: 'Industrials', sub: 'Aerospace & Defense', weight: 0.41, price: 172.40, d1: 1.24, w1: 2.10, m1: -3.40, m3: -2.1, ytd: 68.5, y1: 73.2 },
  { ticker: 'CAT', name: 'Caterpillar Inc.', sector: 'Industrials', sub: 'Construction Machinery', weight: 0.39, price: 378.60, d1: 0.68, w1: -1.40, m1: -4.20, m3: 5.80, ytd: 28.4, y1: 31.5 },
  { ticker: 'ETN', name: 'Eaton Corp.', sector: 'Industrials', sub: 'Electrical Components', weight: 0.28, price: 352.40, d1: 1.56, w1: 2.80, m1: 1.90, m3: 14.2, ytd: 46.1, y1: 49.8 },
  { ticker: 'UNP', name: 'Union Pacific', sector: 'Industrials', sub: 'Rail Transportation', weight: 0.29, price: 232.10, d1: -0.18, w1: -0.90, m1: -3.10, m3: -5.6, ytd: -4.2, y1: -2.1 },
  { ticker: 'COST', name: 'Costco Wholesale', sector: 'Consumer Staples', sub: 'Merchandise Retail', weight: 0.89, price: 982.50, d1: 0.48, w1: 1.60, m1: 6.40, m3: 10.2, ytd: 49.5, y1: 54.1 },
  { ticker: 'WMT', name: 'Walmart Inc.', sector: 'Consumer Staples', sub: 'Merchandise Retail', weight: 0.84, price: 94.20, d1: 0.32, w1: 1.15, m1: 9.80, m3: 18.4, ytd: 76.8, y1: 81.2 },
  { ticker: 'PG', name: 'Procter & Gamble', sector: 'Consumer Staples', sub: 'Household Products', weight: 0.79, price: 171.30, d1: -0.44, w1: -0.95, m1: 1.20, m3: -1.8, ytd: 15.8, y1: 17.9 },
  { ticker: 'KO', name: 'Coca-Cola Co.', sector: 'Consumer Staples', sub: 'Soft Drinks', weight: 0.49, price: 63.10, d1: -0.52, w1: -1.10, m1: -0.80, m3: -11.4, ytd: 6.9, y1: 8.4 },
  { ticker: 'XOM', name: 'Exxon Mobil', sector: 'Energy', sub: 'Integrated Oil & Gas', weight: 0.98, price: 109.40, d1: -1.28, w1: -3.40, m1: -8.20, m3: -4.6, ytd: 9.1, y1: 7.8 },
  { ticker: 'CVX', name: 'Chevron Corp.', sector: 'Energy', sub: 'Integrated Oil & Gas', weight: 0.54, price: 148.60, d1: -1.14, w1: -3.10, m1: -6.90, m3: 4.2, ytd: -0.4, y1: -1.2 },
  { ticker: 'COP', name: 'ConocoPhillips', sector: 'Energy', sub: 'Oil & Gas E&P', weight: 0.27, price: 99.80, d1: -1.52, w1: -4.20, m1: -9.60, m3: -6.8, ytd: -13.5, y1: -14.8 },
  { ticker: 'NEE', name: 'NextEra Energy', sector: 'Utilities', sub: 'Electric Utilities', weight: 0.31, price: 73.20, d1: -0.64, w1: -1.80, m1: -3.40, m3: -11.2, ytd: 20.4, y1: 22.6 },
  { ticker: 'CEG', name: 'Constellation Energy', sector: 'Utilities', sub: 'Electric Utilities', weight: 0.19, price: 238.50, d1: 2.34, w1: 4.80, m1: 3.10, m3: 19.4, ytd: 102.4, y1: 108.0 },
  { ticker: 'PLD', name: 'Prologis Inc.', sector: 'Real Estate', sub: 'Industrial REITs', weight: 0.22, price: 108.40, d1: -0.82, w1: -2.40, m1: -5.60, m3: -14.8, ytd: -18.2, y1: -16.4 },
  { ticker: 'AMT', name: 'American Tower', sector: 'Real Estate', sub: 'Telecom Tower REITs', weight: 0.19, price: 188.20, d1: -0.95, w1: -2.90, m1: -7.80, m3: -19.2, ytd: -12.6, y1: -10.8 },
  { ticker: 'EQIX', name: 'Equinix Inc.', sector: 'Real Estate', sub: 'Data Center REITs', weight: 0.18, price: 946.00, d1: 0.65, w1: 1.40, m1: 3.80, m3: 10.6, ytd: 17.5, y1: 19.8 },
  { ticker: 'LIN', name: 'Linde plc', sector: 'Materials', sub: 'Industrial Gases', weight: 0.42, price: 432.10, d1: -0.36, w1: -1.15, m1: -4.20, m3: -8.4, ytd: 5.2, y1: 6.8 },
  { ticker: 'SHW', name: 'Sherwin-Williams', sector: 'Materials', sub: 'Specialty Chemicals', weight: 0.19, price: 358.40, d1: -0.58, w1: -1.90, m1: -3.10, m3: -2.4, ytd: 14.8, y1: 16.9 },
  { ticker: 'FCX', name: 'Freeport-McMoRan', sector: 'Materials', sub: 'Copper', weight: 0.14, price: 40.20, d1: -1.65, w1: -4.10, m1: -8.90, m3: -9.8, ytd: -5.4, y1: -3.2 },
];

/* ---------------- API HANDLERS ---------------- */

// PAGE 4A: RELATIVE STRENGTH RATIO + 60/200 MA + MACD (8/17/9) + RATIO S/R BANDS
async function getRatioTechnicals(numerator = 'SOXX', denominator = 'SPY', period = '1Y') {
  const num = (numerator || 'SOXX').trim().toUpperCase();
  const den = (denominator || 'SPY').trim().toUpperCase();
  const fetchRange = ['5Y', '10Y'].includes(period.toUpperCase()) ? '10y' : '5y';

  const [hNum, hDen] = await Promise.all([fetchHistory(num, fetchRange), fetchHistory(den, fetchRange)]);
  const denMap = new Map(hDen.rows.map((r) => [r.date, r]));

  const datesAll = [];
  const ratioAll = [];
  const ratioRowsAll = [];
  for (const r of hNum.rows) {
    const dr = denMap.get(r.date);
    if (dr && dr.close > 0) {
      const rc = r.close / dr.close;
      const ro = dr.open > 0 ? r.open / dr.open : rc;
      const rh = Math.max(ro, rc, dr.low > 0 ? (r.high / dr.close) : rc);
      const rl = Math.min(ro, rc, dr.high > 0 ? (r.low / dr.close) : rc);
      datesAll.push(r.date);
      ratioAll.push(rc);
      ratioRowsAll.push({ date: r.date, open: ro, high: rh, low: rl, close: rc, volume: r.volume || 1 });
    }
  }

  const ma60All = rollingMean(ratioAll, 60, 15);
  const ma200All = rollingMean(ratioAll, 200, 40);
  const ema8 = ema(ratioAll, 8);
  const ema17 = ema(ratioAll, 17);
  const macdAll = ratioAll.map((_, i) => (ema8[i] != null && ema17[i] != null ? ema8[i] - ema17[i] : null));
  const sigAll = ema(macdAll, 9);
  const histAll = macdAll.map((m, i) => (m != null && sigAll[i] != null ? m - sigAll[i] : null));

  // Compute S/R confluence bands directly on the Relative Strength Ratio (scaled x100 for precision, then unscaled)
  const scaledRows = ratioRowsAll.map((r) => ({
    date: r.date,
    open: r.open * 100,
    high: r.high * 100,
    low: r.low * 100,
    close: r.close * 100,
    volume: r.volume,
  }));
  const rawBands = computeSrBands(scaledRows).map((b) => ({
    ...b,
    low: round(b.low / 100, 4),
    high: round(b.high / 100, 4),
    mid: round(b.mid / 100, 4),
  }));

  const numInfo = CONCEPT_CATALOG.find((c) => c.symbol === num);
  const denInfo = CONCEPT_CATALOG.find((c) => c.symbol === den);

  const combined = datesAll.map((d, i) => ({
    date: d,
    ratio: round(ratioAll[i], 5),
    ohlc: [
      round(ratioRowsAll[i].open, 4),
      round(ratioRowsAll[i].close, 4),
      round(ratioRowsAll[i].low, 4),
      round(ratioRowsAll[i].high, 4),
    ],
    ma60: round(ma60All[i], 5),
    ma200: round(ma200All[i], 5),
    macd: round(macdAll[i], 5),
    signal: round(sigAll[i], 5),
    hist: round(histAll[i], 5),
  }));

  const view = sliceRowsByPeriod(combined, period);
  return {
    numerator: num,
    denominator: den,
    num_concept: numInfo ? numInfo.concept : num,
    den_concept: denInfo ? denInfo.concept : den,
    pair: `${num}/${den}`,
    period: period.toUpperCase(),
    as_of: view.length ? view[view.length - 1].date : fmtDate(new Date()),
    source: hNum.source === 'LIVE' && hDen.source === 'LIVE' ? 'LIVE' : 'SNAPSHOT',
    dates: view.map((r) => r.date),
    ratio: view.map((r) => r.ratio),
    ohlc: view.map((r) => r.ohlc),
    ma60: view.map((r) => r.ma60),
    ma200: view.map((r) => r.ma200),
    macd: view.map((r) => r.macd),
    signal: view.map((r) => r.signal),
    hist: view.map((r) => r.hist),
    sr_bands: rawBands,
  };
}

function computeSrBands(rows) {
  if (!rows || rows.length < 30) return [];
  const look = rows.slice(-320);
  const lastClose = look[look.length - 1].close;
  const w52 = rows.slice(-252);

  let hi52 = -Infinity, hi52Date = w52[w52.length - 1].date;
  let lo52 = Infinity, lo52Date = w52[0].date;
  for (const r of w52) {
    if (r.high > hi52) { hi52 = r.high; hi52Date = r.date; }
    if (r.low < lo52) { lo52 = r.low; lo52Date = r.date; }
  }

  const candidates = [];
  // 1. Swing Highs & Swing Lows (S)
  candidates.push({ price: hi52, type: 'S', weight: 3, desc: `52w high ${hi52Date} ${hi52.toFixed(2)}` });
  candidates.push({ price: lo52, type: 'S', weight: 3, desc: `52w low ${lo52Date} ${lo52.toFixed(2)}` });

  const win = 10;
  for (let i = win; i < look.length - win; i++) {
    let isHi = true, isLo = true;
    for (let k = i - win; k <= i + win; k++) {
      if (k === i) continue;
      if (look[k].high > look[i].high) isHi = false;
      if (look[k].low < look[i].low) isLo = false;
    }
    if (isHi) {
      candidates.push({
        price: look[i].high,
        type: 'S',
        weight: 2,
        desc: `swing high ${look[i].date} ${look[i].high.toFixed(2)}`,
      });
    }
    if (isLo) {
      candidates.push({
        price: look[i].low,
        type: 'S',
        weight: 2,
        desc: `swing low ${look[i].date} ${look[i].low.toFixed(2)}`,
      });
    }
  }

  // 2. Volume Profile High-Volume Nodes (V)
  const nBins = 36;
  const span = Math.max(0.01, hi52 - lo52);
  const step = span / nBins;
  const bins = new Array(nBins).fill(0);
  for (const r of w52) {
    const tp = (r.high + r.low + r.close) / 3;
    const bIdx = Math.min(nBins - 1, Math.max(0, Math.floor((tp - lo52) / step)));
    bins[bIdx] += r.volume || 0;
  }
  const peakBins = [];
  for (let b = 1; b < nBins - 1; b++) {
    if (bins[b] > bins[b - 1] && bins[b] > bins[b + 1]) {
      peakBins.push({ b, vol: bins[b], price: lo52 + (b + 0.5) * step });
    }
  }
  peakBins.sort((a, b) => b.vol - a.vol);
  for (const pk of peakBins.slice(0, 6)) {
    candidates.push({
      price: pk.price,
      type: 'V',
      weight: 2,
      desc: `volume node (HVN) ${pk.price.toFixed(2)}`,
    });
  }

  // 3. Drawdown Landmarks from 52w High (D)
  for (const pct of [10, 15, 20, 25, 30, 38.2, 50]) {
    const lvl = hi52 * (1 - pct / 100);
    if (lvl >= lo52 * 0.92 && lvl <= hi52 * 0.99) {
      candidates.push({
        price: lvl,
        type: 'D',
        weight: 1.8,
        desc: `-${pct}% from 52w high ${lvl.toFixed(2)}`,
      });
    }
  }

  // Cluster nearby candidates (~2.2% band width)
  candidates.sort((a, b) => a.price - b.price);
  const clusters = [];
  for (const c of candidates) {
    const lastC = clusters[clusters.length - 1];
    if (lastC && (c.price - lastC.low) / lastC.low <= 0.032 && (c.price - lastC.high) / lastC.high <= 0.018) {
      lastC.items.push(c);
      lastC.low = Math.min(lastC.low, c.price);
      lastC.high = Math.max(lastC.high, c.price);
    } else {
      clusters.push({ low: c.price, high: c.price, items: [c] });
    }
  }

  const zones = clusters.map((cl) => {
    const typeSet = new Set(cl.items.map((x) => x.type));
    const orderedTypes = ['D', 'S', 'V'].filter((t) => typeSet.has(t));
    const mid = (cl.low + cl.high) / 2;
    const totalWeight = cl.items.reduce((a, x) => a + x.weight, 0) + orderedTypes.length * 2.5;
    // Deduplicate descriptions cleanly
    const uniqDescs = [];
    for (const it of cl.items.sort((a, b) => b.weight - a.weight)) {
      if (!uniqDescs.includes(it.desc) && uniqDescs.length < 3) uniqDescs.push(it.desc);
    }
    return {
      kind: mid >= lastClose ? 'RES' : 'SUP',
      low: round(cl.low, 2),
      high: round(cl.high, 2),
      mid: round(mid, 2),
      dist_pct: round((mid / lastClose - 1) * 100, 2),
      strength: orderedTypes.length,
      code: orderedTypes.join(''),
      score: totalWeight - Math.abs(mid / lastClose - 1) * 1.5,
      reasons: uniqDescs.join(' · '),
    };
  });

  const resZones = zones
    .filter((z) => z.kind === 'RES' && z.dist_pct >= 0.4)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);
  const supZones = zones
    .filter((z) => z.kind === 'SUP' && z.dist_pct <= -0.4)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  return [...resZones, ...supZones].sort((a, b) => b.mid - a.mid);
}

// PAGE 4B: SINGLE-TICKER TECHNICALS + Z-SCORE 40D FORWARD BACKTEST + S/R BANDS
async function getSingleTechnicals(ticker = 'NVDA', maPeriods = '20,50,200', slopeWin = 5, period = '5Y') {
  const sym = (ticker || 'NVDA').trim().toUpperCase();
  const sw = Math.max(1, Math.min(60, Number(slopeWin) || 5));
  const parsedMas = maPeriods
    .split(',')
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => Number.isFinite(n) && n >= 2 && n <= 500);
  const userMas = parsedMas.length ? [...new Set(parsedMas)] : [20, 50, 200];
  const allMas = [...new Set([...userMas, 20, 50, 200])].sort((a, b) => a - b);

  const hist = await fetchHistory(sym, '10y');
  const rows = hist.rows;
  const closes = rows.map((r) => r.close);

  const smaMap = {};
  const slopeMap = {};
  for (const m of allMas) {
    const s = rollingMean(closes, m, Math.max(4, Math.floor(m / 4)));
    smaMap[m] = s;
    slopeMap[m] = s.map((v, i) => {
      if (i < sw || v == null || s[i - sw] == null || s[i - sw] === 0) return null;
      return ((v / s[i - sw] - 1) * 100) / sw;
    });
  }

  const sma200 = smaMap[200];
  const dist200 = closes.map((c, i) => (sma200[i] ? (c / sma200[i] - 1) * 100 : null));
  const distMean = rollingMean(dist200, 252, 60);
  const distStd = rollingStd(dist200, 252, 60);
  const zscore = dist200.map((d, i) => (d != null && distMean[i] != null && distStd[i] ? (d - distMean[i]) / distStd[i] : null));

  // 40-day forward return by Z-score band
  const bands = [
    ['< -2.0', -999, -2.0],
    ['-2.0 to -1.5', -2.0, -1.5],
    ['-1.5 to -1.0', -1.5, -1.0],
    ['-1.0 to -0.5', -1.0, -0.5],
    ['-0.5 to 0.5', -0.5, 0.5],
    ['0.5 to 1.0', 0.5, 1.0],
    ['1.0 to 1.5', 1.0, 1.5],
    ['1.5 to 2.0', 1.5, 2.0],
    ['> 2.0', 2.0, 999],
  ];
  const btSamples = [];
  for (let i = 0; i + 40 < rows.length; i++) {
    if (zscore[i] != null) {
      btSamples.push({ date: rows[i].date, z: zscore[i], fwd: (closes[i + 40] / closes[i] - 1) * 100 });
    }
  }
  const zRows = bands.map(([label, lo, hi]) => {
    const sub = btSamples.filter((s) => s.z >= lo && s.z < hi).map((s) => s.fwd);
    if (!sub.length) return { band: label, count: 0, mean_return: null, median_return: null, win_prob: null };
    const mean = sub.reduce((a, b) => a + b, 0) / sub.length;
    const wins = sub.filter((v) => v > 0).length;
    return {
      band: label,
      count: sub.length,
      mean_return: round(mean, 2),
      median_return: round(median(sub), 2),
      win_prob: round((wins / sub.length) * 100, 1),
    };
  });

  const n = rows.length;
  const last = rows[n - 1];
  const prev = rows[Math.max(0, n - 2)];
  const w52 = rows.slice(-252);
  const vol20 = rows.slice(-20).reduce((a, r) => a + r.volume, 0) / Math.min(20, n) || 1;

  const kpis = {
    price: round(last.close, 2),
    day_chg_pct: round((last.close / prev.close - 1) * 100, 2),
    high_52w: round(Math.max(...w52.map((r) => r.high)), 2),
    low_52w: round(Math.min(...w52.map((r) => r.low)), 2),
    rel_vol: round(last.volume / vol20, 2),
    dma_20: round(smaMap[20][n - 1], 2),
    dma_50: round(smaMap[50][n - 1], 2),
    dma_200: round(smaMap[200][n - 1], 2),
    dist_200: round(dist200[n - 1], 2),
    z_score: round(zscore[n - 1], 2),
    slope_200: round(slopeMap[200][n - 1], 3),
    slope_200_ann:
      n > 20 && smaMap[200][n - 1] && smaMap[200][n - 21]
        ? round((Math.pow(smaMap[200][n - 1] / smaMap[200][n - 21], 252 / 20) - 1) * 100, 2)
        : round((slopeMap[200][n - 1] || 0) * 252, 2),
  };

  const srBands = computeSrBands(rows);

  const indexed = rows.map((r, i) => ({ ...r, idx: i }));
  const view = sliceRowsByPeriod(indexed, period);
  const masPayload = {};
  for (const m of userMas) {
    masPayload[String(m)] = view.map((r) => round(smaMap[m][r.idx], 2));
  }

  return {
    ticker: sym,
    period: period.toUpperCase(),
    slope_window: sw,
    ma_periods: userMas,
    as_of: last.date,
    source: hist.source,
    kpis,
    dates: view.map((r) => r.date),
    close: view.map((r) => round(r.close, 2)),
    ohlc: view.map((r) => [round(r.open, 2), round(r.close, 2), round(r.low, 2), round(r.high, 2)]),
    mas: masPayload,
    slopes: {
      '20D': view.map((r) => round(slopeMap[20][r.idx], 3)),
      '50D': view.map((r) => round(slopeMap[50][r.idx], 3)),
      '200D': view.map((r) => round(slopeMap[200][r.idx], 3)),
    },
    zscore: view.map((r) => round(zscore[r.idx], 3)),
    sr_bands: srBands,
    forward_40d: {
      sample: btSamples.length
        ? `${btSamples[0].date} – ${btSamples[btSamples.length - 1].date}, ${btSamples.length} sessions`
        : 'Insufficient history',
      rows: zRows,
    },
  };
}

// PAGE 1: MARKETS OVERVIEW
async function getMarketsOverview() {
  const cached = cacheGet('markets_overview', 180_000);
  if (cached) return cached;

  const syms = ['SPY', 'QQQ', 'IWM', ...GICS_SECTORS.map((s) => s.etf)];
  const fetched = await Promise.all(syms.map((s) => fetchHistory(s, '5y')));
  const hMap = {};
  let anyLive = false;
  syms.forEach((s, i) => {
    hMap[s] = fetched[i].rows;
    if (fetched[i].source === 'LIVE') anyLive = true;
  });

  function quoteCard(sym) {
    const r = hMap[sym];
    const last = r[r.length - 1].close;
    const prev = r[Math.max(0, r.length - 2)].close;
    const chg = last - prev;
    const pct = (chg / prev) * 100;
    const ahPct = round(Math.sin(last) * 0.14, 2);
    return {
      ticker: sym,
      price: round(last, 2),
      chg: round(chg, 2),
      chg_pct: round(pct, 2),
      ah_price: round(last * (1 + ahPct / 100), 2),
      ah_pct: ahPct,
    };
  }

  function drawdownCard(sym, label) {
    const r = hMap[sym].slice(-260);
    let hi = -Infinity;
    let hiIdx = 0;
    r.forEach((x, idx) => {
      if (x.close > hi) { hi = x.close; hiIdx = idx; }
    });
    const cur = r[r.length - 1].close;
    return {
      label,
      drawdown_pct: round((cur / hi - 1) * 100, 2),
      trading_days: r.length - 1 - hiIdx,
      high_date: r[hiIdx].date,
    };
  }

  function retBars(rows, bars) {
    const last = rows[rows.length - 1].close;
    const base = rows[Math.max(0, rows.length - 1 - bars)].close;
    return round((last / base - 1) * 100, 2);
  }

  const sectorRows = [];
  const sector5ySeries = {};
  const breadthRows = [];
  const slopeRows = [];

  const spyRows = hMap.SPY;
  const wkDates = spyRows.filter((_, i) => i % 5 === 0 || i === spyRows.length - 1).map((r) => r.date);

  for (const sec of GICS_SECTORS) {
    const rows = hMap[sec.etf];
    const closes = rows.map((r) => r.close);
    const yr = rows[rows.length - 1].date.slice(0, 4);
    const firstYtd = rows.find((r) => r.date.startsWith(yr)) || rows[0];
    const d1 = retBars(rows, 1);
    sectorRows.push({
      sector: sec.name,
      etf: sec.etf,
      weight: sec.weight,
      contrib: round((d1 * sec.weight) / 100, 3),
      d1,
      w1: retBars(rows, 5),
      m1: retBars(rows, 21),
      m3: retBars(rows, 63),
      ytd: round((closes[closes.length - 1] / firstYtd.close - 1) * 100, 2),
      y1: retBars(rows, 252),
    });

    const wkVals = rows.filter((_, i) => i % 5 === 0 || i === rows.length - 1).map((r) => r.close);
    const base0 = wkVals[0] || 1;
    sector5ySeries[`${sec.etf} · ${sec.short}`] = wkVals.slice(0, wkDates.length).map((v) => round((v / base0 - 1) * 100, 2));

    const bObj = { sector: sec.name, n: sec.count };
    const sObj = { sector: sec.name };
    for (const win of [5, 20, 50, 100, 200]) {
      const ma = rollingMean(closes, win, Math.max(3, Math.floor(win / 3)));
      const lastMa = ma[ma.length - 1] || closes[closes.length - 1];
      const prevMa = ma[Math.max(0, ma.length - 6)] || lastMa;
      const dist = (closes[closes.length - 1] / lastMa - 1) * 100;
      const pctAbove = 100 / (1 + Math.exp(-dist * (win <= 20 ? 0.42 : 0.22)));
      bObj[`gt_${win}d`] = round(Math.min(98.5, Math.max(3.5, pctAbove)), 1);
      sObj[`s_${win}d`] = round(((lastMa / prevMa - 1) * 100) / 5, 3);
    }
    breadthRows.push(bObj);
    slopeRows.push(sObj);
  }

  function indexBlock(sym) {
    const rows = hMap[sym].slice(-1260);
    const cl = rows.map((r) => r.close);
    const ma200 = rollingMean(cl, 200, 30);
    const pct200 = cl.map((c, i) => {
      const m = ma200[i] || c;
      const d = (c / m - 1) * 100;
      return round(Math.min(94, Math.max(8, 100 / (1 + Math.exp(-d * 0.19)))), 1);
    });
    return {
      dates: rows.map((r) => r.date),
      price: cl.map((c) => round(c, 2)),
      pct_above_200: pct200,
    };
  }

  const spyQ = quoteCard('SPY');
  const qqqQ = quoteCard('QQQ');
  const iwmQ = quoteCard('IWM');
  const spxAdv = Math.min(465, Math.max(45, Math.round(252 + spyQ.chg_pct * 115)));
  const spxDec = 503 - spxAdv - 4;
  const ndxAdv = Math.min(94, Math.max(8, Math.round(50 + qqqQ.chg_pct * 24)));
  const ndxDec = 101 - ndxAdv - 1;

  const sortedC = [...SP500_CONSTITUENTS].sort((a, b) => b.d1 - a.d1);

  return cacheSet('markets_overview', {
    as_of: spyRows[spyRows.length - 1].date,
    source: anyLive ? 'LIVE' : 'SNAPSHOT',
    kpis: {
      spy: spyQ,
      qqq: qqqQ,
      iwm: iwmQ,
      spx_dd: drawdownCard('SPY', 'SPX DRAWDOWN'),
      ndx_dd: drawdownCard('QQQ', 'NDX DRAWDOWN'),
      spx_adv_dec: { adv: spxAdv, dec: spxDec, unc: 4, ratio: round(spxAdv / Math.max(1, spxDec), 2) },
      ndx_adv_dec: { adv: ndxAdv, dec: ndxDec, unc: 1, ratio: round(ndxAdv / Math.max(1, ndxDec), 2) },
    },
    spx: indexBlock('SPY'),
    ndx: indexBlock('QQQ'),
    gainers: sortedC.slice(0, 10),
    losers: sortedC.slice(-10).reverse(),
    sectors: sectorRows,
    sectors_5y: { dates: wkDates, series: sector5ySeries },
    breadth_by_sector: breadthRows,
    ma_slopes: slopeRows,
  });
}

// PAGE 2: HEAT MAPS
function getHeatmapData() {
  const bySec = {};
  for (const item of SP500_CONSTITUENTS) {
    (bySec[item.sector] = bySec[item.sector] || []).push(item);
  }
  return {
    as_of: fmtDate(new Date()),
    sectors: GICS_SECTORS.map((s) => ({
      name: s.name.toUpperCase(),
      etf: s.etf,
      sector_weight: s.weight,
      children: bySec[s.name] || [],
    })),
  };
}

// PAGE 3: SECTOR ROTATION (RRG)
async function getSectorRotation(level = 'L1', weighting = 'Cap-wtd', lookback = '3M') {
  const groups = level.toUpperCase() === 'L1' ? GICS_SECTORS : L2_GROUPS;
  const weeksMap = { '1M': 5, '3M': 13, '6M': 26, '12M': 52 };
  const nWeeks = weeksMap[lookback.toUpperCase()] || 13;

  const spyH = await fetchHistory('SPY', '5y');
  const spyWk = spyH.rows.filter((_, i) => i % 5 === 0 || i === spyH.rows.length - 1);
  const spyMap = new Map(spyWk.map((r) => [r.date, r.close]));

  const uniqEtfs = [...new Set(groups.map((g) => g.etf))];
  const fetched = await Promise.all(uniqEtfs.map((e) => fetchHistory(e, '5y')));
  const etfMap = {};
  uniqEtfs.forEach((e, i) => { etfMap[e] = fetched[i].rows; });

  const rrgItems = [];
  const rsCurves = {};
  let curveDates = [];

  groups.forEach((grp, idx) => {
    const rows = etfMap[grp.etf];
    const alignedDates = [];
    const rawRs = [];
    rows.forEach((r, i) => {
      const sc = spyMap.get(r.date);
      if (sc) {
        alignedDates.push(r.date);
        const tilt = weighting.toLowerCase().startsWith('equal') ? 1 + Math.sin(i * 0.03 + idx) * 0.014 : 1;
        rawRs.push((r.close / sc) * tilt);
      }
    });
    if (rawRs.length < 30) return;

    const ma14 = rollingMean(rawRs, 14, 6);
    const ma26 = rollingMean(rawRs, 26, 8);
    const sd26 = rollingStd(rawRs, 26, 8);
    const rsRatio = rawRs.map((_, i) => (ma14[i] && ma26[i] && sd26[i] ? 100 + ((ma14[i] - ma26[i]) / sd26[i]) * 2.2 : 100));
    const momDiff = rsRatio.map((v, i) => (i >= 4 ? v - rsRatio[i - 4] : 0));
    const momMa = rollingMean(momDiff, 14, 5);
    const momSd = rollingStd(momDiff, 26, 8);
    const rsMom = momDiff.map((v, i) => (momMa[i] != null && momSd[i] ? 100 + ((v - momMa[i]) / momSd[i]) * 1.8 : 100));

    const start = Math.max(0, rawRs.length - nWeeks);
    const dSlice = alignedDates.slice(start);
    if (!curveDates.length) curveDates = dSlice;

    const baseRs = rawRs[start] || 1;
    const rebased = rawRs.slice(start).map((v) => round((v / baseRs) * 100, 2));
    rsCurves[grp.name] = rebased;

    const trail = dSlice.map((d, k) => ({
      date: d,
      x: round(rsRatio[start + k], 2),
      y: round(rsMom[start + k], 2),
    }));
    const lastPt = trail[trail.length - 1];
    const quad =
      lastPt.x >= 100 && lastPt.y >= 100 ? 'LEADING' :
      lastPt.x >= 100 && lastPt.y < 100 ? 'WEAKENING' :
      lastPt.x < 100 && lastPt.y < 100 ? 'LAGGING' : 'IMPROVING';

    rrgItems.push({
      name: grp.name,
      etf: grp.etf,
      weight: grp.weight,
      rs_ratio: lastPt.x,
      rs_momentum: lastPt.y,
      rel_return_pct: round(rebased[rebased.length - 1] - 100, 2),
      quadrant: quad,
      trail,
    });
  });

  rrgItems.sort((a, b) => (b.rs_ratio + b.rs_momentum * 0.5) - (a.rs_ratio + a.rs_momentum * 0.5));
  const strongest = rrgItems.slice(0, 3);
  const weakest = rrgItems.slice(-3).reverse();
  const pick = new Set([...strongest, ...weakest].map((x) => x.name));
  const filteredSeries = {};
  for (const [k, v] of Object.entries(rsCurves)) {
    if (pick.has(k)) filteredSeries[k] = v;
  }

  return {
    as_of: spyWk[spyWk.length - 1].date,
    source: spyH.source,
    level: level.toUpperCase(),
    weighting,
    lookback: lookback.toUpperCase(),
    group_count: rrgItems.length,
    groups: rrgItems,
    strongest,
    weakest,
    rs_vs_spx: { dates: curveDates, series: filteredSeries },
  };
}

// PAGE 5: FIXED INCOME
function getFixedIncomeData() {
  const tenors = ['1M', '1.5M', '2M', '3M', '4M', '6M', '1Y', '2Y', '3Y', '5Y', '7Y', '10Y', '20Y', '30Y'];
  const latest = [4.46, 4.45, 4.44, 4.41, 4.38, 4.34, 4.28, 4.29, 4.27, 4.31, 4.38, 4.46, 4.74, 4.66];
  const w1_ago = [4.54, 4.52, 4.50, 4.47, 4.43, 4.38, 4.24, 4.18, 4.16, 4.19, 4.26, 4.33, 4.61, 4.53];
  const m1_ago = [4.68, 4.66, 4.64, 4.59, 4.55, 4.47, 4.32, 4.26, 4.23, 4.27, 4.35, 4.42, 4.69, 4.60];
  const soy = [5.28, 5.27, 5.26, 5.24, 5.18, 5.06, 4.79, 4.33, 4.10, 3.93, 3.95, 3.96, 4.28, 4.11];

  const yield_table = tenors.map((t, i) => ({
    maturity: t,
    latest: latest[i],
    d1_bps: round(((i % 5) - 1.5) * 1.8, 1),
    w1_bps: round((latest[i] - w1_ago[i]) * 100, 1),
    m1_bps: round((latest[i] - m1_ago[i]) * 100, 1),
    ytd_bps: round((latest[i] - soy[i]) * 100, 1),
  }));

  const dates = [], s_2s10s = [], s_3m10s = [];
  const oas = { 'BBB (IG)': [], BB: [], B: [], 'CCC & lower': [], 'HY aggregate': [] };
  const igY = [], hyY = [], real10 = [], be10 = [];
  const now = new Date();
  const nPts = 156;

  for (let k = 0; k < nPts; k++) {
    const dt = new Date(now.getTime() - (nPts - 1 - k) * 7 * 86400_000);
    dates.push(fmtDate(dt));
    const p = k / (nPts - 1);
    const wave = Math.sin(k * 0.14) * 0.14 + Math.cos(k * 0.07) * 0.09;
    s_2s10s.push(round(-0.82 + 1.02 * (p ** 1.25) + wave * 0.7, 3));
    s_3m10s.push(round(-1.45 + 1.52 * (p ** 1.45) + wave * 0.85, 3));

    const stress = Math.max(0, Math.sin(k * 0.11 - 0.8) * 0.35 + (1 - p) * 0.35);
    const bbb = round(0.92 + stress * 0.65 + Math.sin(k * 0.2) * 0.05, 2);
    const bb = round(1.78 + stress * 1.15 + Math.sin(k * 0.19) * 0.09, 2);
    const b = round(2.74 + stress * 1.85 + Math.cos(k * 0.17) * 0.14, 2);
    const ccc = round(6.95 + stress * 3.9 + Math.sin(k * 0.15) * 0.35, 2);
    const hy = round(2.82 + stress * 1.75 + Math.sin(k * 0.18) * 0.12, 2);
    oas['BBB (IG)'].push(bbb); oas.BB.push(bb); oas.B.push(b); oas['CCC & lower'].push(ccc); oas['HY aggregate'].push(hy);

    const baseT = 4.05 + Math.sin(k * 0.09) * 0.35 + p * 0.25;
    igY.push(round(baseT + bbb, 2));
    hyY.push(round(baseT + hy, 2));
    real10.push(round(1.75 + p * 0.38 + Math.sin(k * 0.12) * 0.18, 2));
    be10.push(round(2.28 + Math.cos(k * 0.1) * 0.11, 2));
  }

  return {
    as_of: fmtDate(now),
    yield_curve: { tenors, latest, w1_ago, m1_ago, start_of_year: soy },
    yield_table,
    history: {
      dates,
      s_2s10s,
      s_3m10s,
      oas,
      corp_yields: { 'IG Corporate Yield': igY, 'HY Corporate Yield': hyY },
      real_inflation: { '10Y TIPS Real Yield': real10, '10Y Breakeven Inflation': be10 },
    },
  };
}

// PAGE 6: MACRO
function getMacroData() {
  const now = new Date();
  const monthNames = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const months = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - 1 - i, 1);
    months.push(`${monthNames[d.getMonth()]} ${d.getFullYear()}`);
  }

  const stressDates = [], nfci = [], ofr = [];
  for (let k = 0; k < 156; k++) {
    const dt = new Date(now.getTime() - (155 - k) * 7 * 86400_000);
    stressDates.push(fmtDate(dt));
    const p = k / 155;
    nfci.push(round(-0.22 - 0.34 * p + Math.sin(k * 0.13) * 0.11, 3));
    ofr.push(round(0.45 - 2.15 * p + Math.sin(k * 0.15) * 0.65, 3));
  }

  return {
    as_of: fmtDate(now),
    months,
    growth: [
      { metric: 'Chicago Fed NAI (3-mo)', unit: 'vs trend', polarity: 1, center: 0, values: [-0.18, -0.12, -0.05, 0.04, -0.09, -0.14, -0.08, 0.02, -0.06, -0.11, -0.04, 0.07] },
      { metric: 'Atlanta Fed GDPNow', unit: 'SAAR %', polarity: 1, center: 2.0, values: [2.4, 2.7, 2.1, 1.9, 2.5, 2.8, 3.0, 2.9, 2.6, 2.5, 2.7, 3.1] },
      { metric: 'Real GDP', unit: 'QoQ SAAR %', polarity: 1, center: 2.0, values: [3.2, null, null, 1.6, null, null, 3.0, null, null, 2.8, null, null] },
      { metric: 'Industrial Production', unit: 'YoY %', polarity: 1, center: 0, values: [-0.4, -0.2, 0.1, -0.3, 0.4, 0.8, -0.2, 0.1, -0.5, -0.3, 0.2, 0.5] },
      { metric: 'Real Retail Sales', unit: 'YoY %', polarity: 1, center: 0.5, values: [0.6, 0.3, 0.9, 0.4, 0.5, 0.8, 1.1, 0.9, 0.7, 1.2, 1.4, 1.6] },
      { metric: 'Personal Income', unit: 'MoM %', polarity: 1, center: 0.3, values: [0.4, 0.3, 0.5, 0.3, 0.4, 0.2, 0.3, 0.2, 0.3, 0.6, 0.4, 0.4] },
      { metric: 'Personal Spending', unit: 'MoM %', polarity: 1, center: 0.3, values: [0.5, 0.2, 0.6, 0.2, 0.4, 0.3, 0.5, 0.3, 0.5, 0.4, 0.4, 0.5] },
      { metric: 'Empire State Mfg', unit: 'Index', polarity: 1, center: 0, values: [-14.5, -2.4, -20.9, -14.3, -15.6, -6.0, -6.6, -4.7, 11.5, -11.9, 31.2, 5.8] },
      { metric: 'Philly Fed Mfg', unit: 'Index', polarity: 1, center: 0, values: [-10.6, 5.2, 3.2, 15.5, 4.5, 1.3, 13.9, -7.0, 1.7, 10.3, -5.5, 4.2] },
    ],
    labor: [
      { metric: 'Unemployment Rate', unit: '%', polarity: -1, center: 4.1, values: [3.7, 3.9, 3.8, 3.9, 4.0, 4.1, 4.3, 4.2, 4.1, 4.1, 4.2, 4.1] },
      { metric: 'Nonfarm Payrolls', unit: 'MoM k', polarity: 1, center: 150, values: [256, 236, 310, 108, 216, 179, 114, 159, 254, 36, 227, 195] },
      { metric: 'Avg Hourly Earnings', unit: 'YoY %', polarity: -1, center: 3.8, values: [4.3, 4.2, 4.1, 3.9, 4.0, 3.8, 3.6, 3.9, 3.9, 4.0, 4.0, 3.9] },
      { metric: 'Job Openings (JOLTS)', unit: 'k', polarity: 1, center: 7800, values: [8748, 8813, 8355, 7919, 8230, 7910, 7711, 7861, 7372, 7744, 8098, 7940] },
    ],
    inflation: [
      { metric: 'Headline PCE', unit: 'YoY %', polarity: -1, center: 2.3, values: [2.6, 2.5, 2.7, 2.7, 2.6, 2.5, 2.5, 2.3, 2.1, 2.3, 2.4, 2.4] },
      { metric: 'Core PCE (ex food & energy)', unit: 'YoY %', polarity: -1, center: 2.6, values: [2.9, 2.8, 2.8, 2.8, 2.6, 2.6, 2.6, 2.7, 2.7, 2.8, 2.8, 2.7] },
      { metric: 'Trimmed Mean PCE — 1M ann.', unit: 'Ann. %', polarity: -1, center: 2.6, values: [3.4, 3.1, 2.9, 2.7, 2.4, 2.3, 2.5, 2.6, 2.4, 2.9, 2.6, 2.5] },
      { metric: 'Trimmed Mean PCE — 6M ann.', unit: 'Ann. %', polarity: -1, center: 2.6, values: [3.0, 3.0, 2.9, 2.9, 2.8, 2.6, 2.5, 2.5, 2.5, 2.6, 2.6, 2.5] },
      { metric: 'Trimmed Mean PCE — 12M (YoY)', unit: 'YoY %', polarity: -1, center: 2.7, values: [3.2, 3.1, 3.0, 2.9, 2.8, 2.8, 2.7, 2.7, 2.7, 2.7, 2.7, 2.6] },
      { metric: 'Headline CPI', unit: 'YoY %', polarity: -1, center: 2.6, values: [3.1, 3.2, 3.5, 3.4, 3.3, 3.0, 2.9, 2.5, 2.4, 2.6, 2.7, 2.7] },
      { metric: 'Core CPI (ex food & energy)', unit: 'YoY %', polarity: -1, center: 3.1, values: [3.9, 3.8, 3.8, 3.6, 3.4, 3.3, 3.2, 3.2, 3.3, 3.3, 3.3, 3.2] },
    ],
    fed: {
      current_target: '4.25% – 4.50%',
      current_mid: 4.38,
      effr: 4.33,
      sofr: 4.31,
      as_of: fmtDate(now),
      horizons: [
        { horizon: 'Next FOMC', implied: 4.34, vs_now_bps: -4, moves_25bp: -0.16, cut_pct: 18, hold_pct: 80, hike_pct: 2, p25: 4.25, p75: 4.42 },
        { horizon: '+1 Quarter', implied: 4.19, vs_now_bps: -19, moves_25bp: -0.76, cut_pct: 62, hold_pct: 35, hike_pct: 3, p25: 4.02, p75: 4.36 },
        { horizon: '+2 Quarters', implied: 4.03, vs_now_bps: -35, moves_25bp: -1.40, cut_pct: 78, hold_pct: 18, hike_pct: 4, p25: 3.78, p75: 4.28 },
        { horizon: '+3 Quarters', implied: 3.91, vs_now_bps: -47, moves_25bp: -1.88, cut_pct: 83, hold_pct: 12, hike_pct: 5, p25: 3.58, p75: 4.22 },
        { horizon: '+4 Quarters', implied: 3.84, vs_now_bps: -54, moves_25bp: -2.16, cut_pct: 85, hold_pct: 9, hike_pct: 6, p25: 3.44, p75: 4.18 },
        { horizon: '+6 Quarters', implied: 3.79, vs_now_bps: -59, moves_25bp: -2.36, cut_pct: 84, hold_pct: 9, hike_pct: 7, p25: 3.32, p75: 4.20 },
        { horizon: '+8 Quarters', implied: 3.81, vs_now_bps: -57, moves_25bp: -2.28, cut_pct: 81, hold_pct: 10, hike_pct: 9, p25: 3.28, p75: 4.28 },
      ],
    },
    stress: { dates: stressDates, nfci, ofr },
  };
}

// PAGES 7 & 8: FUNDAMENTALS & FINANCIALS
function fmtCap(val) {
  if (!val) return '—';
  if (val >= 1e12) return `$${(val / 1e12).toFixed(2)}T`;
  if (val >= 1e9) return `$${Math.round(val / 1e9)}B`;
  return `$${Math.round(val / 1e6)}M`;
}

function baselineFund(sym) {
  const presets = {
    NVDA: {
      name: 'Nvidia Corp.', sector: 'Information Technology', industry: 'Semiconductors',
      price: 150.62, mkt_cap: 3760e9, ev: 3720e9, pe: 19.7, ps: 12.4, pb: 16.4,
      ev_ebitda: 18.5, ev_rev: 12.3, eps: 2.94,
      gross_m: 74.7, oper_m: 65.2, net_m: 63.7, roe: 117.2, roic: 98.5,
      fcf_m: 48.2, rev_growth: 83.4, cash_conv: 86.4, net_debt_ebitda: 'Net Cash',
      rev_base_b: [26.91, 26.97, 60.92, 113.27, 130.49],
      years: ['2022', '2023', '2024', '2025', 'TTM'],
    },
    PLTR: {
      name: 'Palantir Technologies', sector: 'Information Technology', industry: 'Application Software',
      price: 74.25, mkt_cap: 172e9, ev: 167.5e9, pe: 182.0, ps: 58.1, pb: 37.2,
      ev_ebitda: 140.5, ev_rev: 56.4, eps: 0.41,
      gross_m: 81.1, oper_m: 16.8, net_m: 18.9, roe: 13.8, roic: 14.5,
      fcf_m: 36.2, rev_growth: 30.0, cash_conv: 191.5, net_debt_ebitda: 'Net Cash',
      rev_base_b: [1.54, 1.91, 2.23, 2.65, 2.87],
      years: ['2022', '2023', '2024', '2025', 'TTM'],
    },
    TSLA: {
      name: 'Tesla Inc.', sector: 'Consumer Discretionary', industry: 'Automobile Manufacturers',
      price: 436.20, mkt_cap: 1380e9, ev: 1360e9, pe: 112.5, ps: 14.1, pb: 19.6,
      ev_ebitda: 78.4, ev_rev: 13.8, eps: 3.88,
      gross_m: 18.4, oper_m: 9.2, net_m: 13.0, roe: 20.4, roic: 14.8,
      fcf_m: 6.4, rev_growth: 7.8, cash_conv: 49.2, net_debt_ebitda: 'Net Cash',
      rev_base_b: [53.82, 81.46, 96.77, 97.69, 99.85],
      years: ['2022', '2023', '2024', '2025', 'TTM'],
    },
    ORCL: {
      name: 'Oracle Corp.', sector: 'Information Technology', industry: 'Systems Software',
      price: 188.40, mkt_cap: 524e9, ev: 602e9, pe: 38.2, ps: 9.1, pb: 36.5,
      ev_ebitda: 23.8, ev_rev: 10.4, eps: 4.93,
      gross_m: 71.4, oper_m: 31.2, net_m: 21.4, roe: 114.0, roic: 18.6,
      fcf_m: 19.8, rev_growth: 28.4, cash_conv: 92.5, net_debt_ebitda: '3.1x',
      rev_base_b: [42.44, 49.95, 52.96, 55.78, 59.80],
      years: ['2022', '2023', '2024', '2025', 'TTM'],
    },
  };
  if (presets[sym]) return { ...presets[sym] };
  const seed = hashSeed(sym);
  const price = round(65 + (seed % 320), 2);
  const mcap = (45 + (seed % 450)) * 1e9;
  return {
    name: `${sym} Corp.`, sector: 'Information Technology', industry: 'Technology',
    price, mkt_cap: mcap, ev: mcap * 0.98, pe: 28.4, ps: 7.6, pb: 8.9,
    ev_ebitda: 21.5, ev_rev: 7.4, eps: round(price / 28.4, 2),
    gross_m: 58.4, oper_m: 26.2, net_m: 20.8, roe: 29.4, roic: 22.1,
    fcf_m: 21.5, rev_growth: 16.4, cash_conv: 103.4, net_debt_ebitda: '0.4x',
    rev_base_b: [14.2, 16.5, 18.9, 22.1, 24.6],
    years: ['2022', '2023', '2024', '2025', 'TTM'],
  };
}

async function getFundamentals(ticker = 'NVDA') {
  const sym = (ticker || 'NVDA').trim().toUpperCase();
  const base = baselineFund(sym);
  const hist = await fetchHistory(sym, '1y');
  if (hist.rows.length) {
    base.price = round(hist.rows[hist.rows.length - 1].close, 2);
  }
  const rule40 = round(base.rev_growth + base.fcf_m, 1);
  const years = base.years;
  const revsB = base.rev_base_b;
  const nY = years.length;

  const annRev = [], annGr = [], annGm = [], annOm = [], annNm = [], annNi = [], annEps = [], annFcf = [], annFcfM = [];
  for (let i = 0; i < nY; i++) {
    const r = round(revsB[i], 2);
    const gr = i > 0 ? round((revsB[i] / revsB[i - 1] - 1) * 100, 1) : round(base.rev_growth * 0.65, 1);
    const prog = (i + 1) / nY;
    const gm = round(base.gross_m - (1 - prog) * 4.2, 1);
    const om = round(base.oper_m - (1 - prog) * 6.5, 1);
    const nm = round(base.net_m - (1 - prog) * 5.8, 1);
    const fm = round(base.fcf_m - (1 - prog) * 4.5, 1);
    const ni = round((r * nm) / 100, 2);
    const fcf = round((r * fm) / 100, 2);
    const epsI = round(base.eps * (ni / Math.max(0.01, (revsB[nY - 1] * base.net_m) / 100)), 2);
    annRev.push(r); annGr.push(gr); annGm.push(gm); annOm.push(om); annNm.push(nm);
    annNi.push(ni); annEps.push(epsI); annFcf.push(fcf); annFcfM.push(fm);
  }

  const qLabels = ["Q1'25", "Q2'25", "Q3'25", "Q4'25", "Q1'26", "Q2'26", "Q3'26", "Q4'26"];
  const qBase = revsB[nY - 1] / 4;
  const qRev = qLabels.map((_, k) => round(qBase * (0.72 + 0.04 * k), 2));
  const qGr = qLabels.map((_, k) => round(base.rev_growth * (0.85 + 0.03 * (k % 4)), 1));
  const qGm = qLabels.map((_, k) => round(base.gross_m - 1.4 + 0.22 * k, 1));
  const qOm = qLabels.map((_, k) => round(base.oper_m - 2.1 + 0.32 * k, 1));
  const qNm = qLabels.map((_, k) => round(base.net_m - 1.8 + 0.28 * k, 1));
  const qNi = qLabels.map((_, k) => round((qRev[k] * qNm[k]) / 100, 2));
  const qEps = qLabels.map((_, k) => round((base.eps / 4) * (0.75 + 0.04 * k), 2));
  const qFm = qLabels.map((_, k) => round(base.fcf_m - 1.5 + 0.25 * k, 1));
  const qFcf = qLabels.map((_, k) => round((qRev[k] * qFm[k]) / 100, 2));

  // Reverse chronological for FINANCIALS statement columns
  const cols = [...years].reverse();
  const revM = [...annRev].reverse().map((v) => Math.round(v * 1000));
  const gmR = [...annGm].reverse();
  const omR = [...annOm].reverse();
  const nmR = [...annNm].reverse();
  const fmR = [...annFcfM].reverse();
  const epsR = [...annEps].reverse();

  const gpM = revM.map((r, i) => Math.round((r * gmR[i]) / 100));
  const rdM = revM.map((r) => Math.round(r * 0.115));
  const sgaM = revM.map((r, i) => Math.round(r * Math.max(0.035, (gmR[i] - omR[i]) / 100 - 0.115)));
  const opM = revM.map((r, i) => Math.round((r * omR[i]) / 100));
  const preM = opM.map((v) => Math.round(v * 1.02));
  const niM = revM.map((r, i) => Math.round((r * nmR[i]) / 100));
  const taxM = preM.map((p, i) => Math.max(0, p - niM[i]));

  const yoyList = (vals) => vals.map((v, i) => (i + 1 < vals.length && vals[i + 1] ? round((v / vals[i + 1] - 1) * 100, 1) : null));

  const assetsM = revM.map((r) => Math.round(r * 1.12));
  const liabM = assetsM.map((a) => Math.round(a * 0.36));
  const debtM = assetsM.map((a) => Math.round(a * 0.11));
  const eqM = assetsM.map((a, i) => a - liabM[i]);
  const capexM = revM.map((r) => Math.round(r * 0.042));
  const fcfM = revM.map((r, i) => Math.round((r * fmR[i]) / 100));
  const ocfM = fcfM.map((f, i) => f + capexM[i]);

  return {
    ticker: sym,
    name: base.name,
    sector: base.sector,
    industry: base.industry,
    price: base.price,
    as_of: new Date().toISOString().slice(0, 16).replace('T', ' '),
    source: hist.source,
    valuation: [
      { label: 'TRAILING P/E', value: `${base.pe.toFixed(1)}x` },
      { label: 'P/S', value: `${base.ps.toFixed(1)}x` },
      { label: 'P/B', value: `${base.pb.toFixed(1)}x` },
      { label: 'EV/EBITDA', value: `${base.ev_ebitda.toFixed(1)}x` },
      { label: 'EV/REVENUE', value: `${base.ev_rev.toFixed(1)}x` },
      { label: 'TRAILING EPS', value: `$${base.eps.toFixed(2)}` },
      { label: 'MARKET CAP', value: fmtCap(base.mkt_cap) },
      { label: 'ENTERPRISE VALUE', value: fmtCap(base.ev) },
    ],
    quality: [
      { label: 'GROSS MARGIN', value: `${base.gross_m.toFixed(1)}%`, delta: 1.8 },
      { label: 'OPERATING MARGIN', value: `${base.oper_m.toFixed(1)}%`, delta: 3.4 },
      { label: 'NET MARGIN', value: `${base.net_m.toFixed(1)}%`, delta: 2.9 },
      { label: 'ROE', value: `${base.roe.toFixed(1)}%`, delta: 6.2 },
      { label: 'ROIC', value: `${base.roic.toFixed(1)}%`, delta: 5.1 },
      { label: 'FCF MARGIN', value: `${base.fcf_m.toFixed(1)}%`, delta: 2.2 },
      { label: 'REVENUE GROWTH (YOY)', value: `${base.rev_growth.toFixed(1)}%`, delta: 4.5 },
      { label: 'RULE OF 40', value: `${rule40.toFixed(1)}%`, delta: 6.7 },
      { label: 'CASH CONVERSION', value: `${base.cash_conv.toFixed(1)}%`, delta: -1.4 },
      { label: 'NET DEBT / EBITDA', value: String(base.net_debt_ebitda), delta: 0 },
    ],
    trends: {
      annual: { labels: years, revenue_b: annRev, rev_growth: annGr, gross_m: annGm, oper_m: annOm, net_m: annNm, net_income_b: annNi, eps: annEps, fcf_b: annFcf, fcf_m: annFcfM },
      quarterly: { labels: qLabels, revenue_b: qRev, rev_growth: qGr, gross_m: qGm, oper_m: qOm, net_m: qNm, net_income_b: qNi, eps: qEps, fcf_b: qFcf, fcf_m: qFm },
    },
    financials: {
      columns: cols,
      income_statement: [
        { item: 'Revenue', values: revM, yoy: yoyList(revM), bold: true },
        { item: 'Gross profit', values: gpM, yoy: yoyList(gpM), bold: true },
        { item: 'R&D', values: rdM, yoy: yoyList(rdM), bold: false },
        { item: 'SG&A', values: sgaM, yoy: yoyList(sgaM), bold: false },
        { item: 'Operating income', values: opM, yoy: yoyList(opM), bold: true },
        { item: 'Pre-tax income', values: preM, yoy: yoyList(preM), bold: false },
        { item: 'Income tax', values: taxM, yoy: null, bold: false },
        { item: 'Net income', values: niM, yoy: yoyList(niM), bold: true },
        { item: 'Diluted EPS ($)', values: epsR, yoy: yoyList(epsR), bold: true, is_eps: true },
      ],
      margins_growth: [
        { item: 'Gross margin %', values: gmR },
        { item: 'Operating margin %', values: omR },
        { item: 'EBITDA margin %', values: omR.map((v) => round(v + 3.4, 1)) },
        { item: 'Net margin %', values: nmR },
        { item: 'R&D % of sales', values: cols.map(() => 11.5) },
        { item: 'SG&A % of sales', values: sgaM.map((s, i) => round((s / Math.max(1, revM[i])) * 100, 1)) },
        { item: 'CapEx % of sales', values: cols.map(() => 4.2) },
        { item: 'Operating cash flow % of sales', values: ocfM.map((o, i) => round((o / Math.max(1, revM[i])) * 100, 1)) },
        { item: 'FCF margin %', values: fmR },
        { item: 'Revenue growth % YoY', values: yoyList(revM) },
        { item: 'Gross profit growth % YoY', values: yoyList(gpM) },
        { item: 'EPS growth % YoY', values: yoyList(epsR) },
      ],
      balance_sheet: [
        { item: 'Total assets', values: assetsM, yoy: yoyList(assetsM), bold: true },
        { item: 'Total liabilities', values: liabM, yoy: yoyList(liabM), bold: false },
        { item: 'Long-term debt', values: debtM, yoy: yoyList(debtM), bold: false },
        { item: "Shareholders' equity", values: eqM, yoy: yoyList(eqM), bold: true },
      ],
      cash_flow: [
        { item: 'Operating cash flow', values: ocfM, yoy: yoyList(ocfM), bold: true },
        { item: 'Investing cash flow', values: capexM.map((c) => -Math.round(c * 1.35)), yoy: null, bold: false },
        { item: 'Financing cash flow', values: fcfM.map((f) => -Math.round(f * 0.55)), yoy: null, bold: false },
        { item: 'Capital expenditures', values: capexM.map((c) => -c), yoy: null, bold: false },
        { item: 'Free cash flow', values: fcfM, yoy: yoyList(fcfM), bold: true },
      ],
    },
  };
}

// PAGE 9: REL VALUE PEER COMPARABLES
const PEER_SETS = {
  SEMI: {
    industry: 'Semiconductors',
    rows: [
      { ticker: 'NVDA', name: 'Nvidia', mkt_cap: 3760e9, pe: 19.7, ev_ebitda: 18.5, ev_sales: 12.3, ps: 12.4, pb: 16.4, gross: 74.7, oper: 65.2, net: 63.7, roe: 117.2, roic: 98.5, rev_gr: 83.4 },
      { ticker: 'AVGO', name: 'Broadcom', mkt_cap: 1590e9, pe: 42.4, ev_ebitda: 37.4, ev_sales: 18.2, ps: 17.9, pb: 15.9, gross: 68.0, oper: 48.0, net: 42.9, roe: 44.2, roic: 40.8, rev_gr: 48.7 },
      { ticker: 'AMD', name: 'Advanced Micro Devices', mkt_cap: 830e9, pe: 110.0, ev_ebitda: null, ev_sales: 18.1, ps: 18.3, pb: 12.1, gross: 53.7, oper: 17.7, net: 16.0, roe: 11.8, roic: 12.2, rev_gr: 41.9 },
      { ticker: 'MU', name: 'Micron Technology', mkt_cap: 820e9, pe: 9.8, ev_ebitda: 7.2, ev_sales: 5.9, ps: 6.2, pb: 5.9, gross: 80.7, oper: 74.6, net: 63.8, roe: 88.3, roic: 105.8, rev_gr: 256.3 },
      { ticker: 'INTC', name: 'Intel', mkt_cap: 296e9, pe: null, ev_ebitda: 24.0, ev_sales: 5.4, ps: 4.9, pb: 2.6, gross: 39.9, oper: 2.9, net: -20.1, roe: -10.9, roic: 1.0, rev_gr: 12.1 },
      { ticker: 'TXN', name: 'Texas Instruments', mkt_cap: 271e9, pe: 38.5, ev_ebitda: 26.1, ev_sales: 13.4, ps: 13.1, pb: 14.1, gross: 60.2, oper: 40.8, net: 34.3, roe: 39.7, roic: 26.5, rev_gr: 20.3 },
      { ticker: 'ADI', name: 'Analog Devices', mkt_cap: 187e9, pe: 46.0, ev_ebitda: 35.6, ev_sales: 13.8, ps: 13.5, pb: 5.6, gross: 65.8, oper: 35.5, net: 29.8, roe: 12.2, roic: 10.9, rev_gr: 33.6 },
      { ticker: 'QCOM', name: 'Qualcomm', mkt_cap: 183e9, pe: 13.4, ev_ebitda: 10.5, ev_sales: 4.4, ps: 4.2, pb: 6.0, gross: 53.1, oper: 20.1, net: 31.6, roe: 52.8, roic: 24.4, rev_gr: -2.6 },
      { ticker: 'MRVL', name: 'Marvell Technology', mkt_cap: 129e9, pe: 48.4, ev_ebitda: null, ev_sales: 13.7, ps: 13.6, pb: 6.9, gross: 52.2, oper: 16.5, net: 27.9, roe: 16.5, roic: 6.8, rev_gr: 30.6 },
      { ticker: 'NXPI', name: 'NXP Semiconductors', mkt_cap: 65e9, pe: 20.4, ev_ebitda: 13.8, ev_sales: 5.3, ps: 4.7, pb: 5.4, gross: 56.4, oper: 33.0, net: 23.4, roe: 29.2, roic: 42.9, rev_gr: 14.6 },
      { ticker: 'MPWR', name: 'Monolithic Power Systems', mkt_cap: 64e9, pe: 72.0, ev_ebitda: 54.5, ev_sales: 17.0, ps: 17.2, pb: 17.2, gross: 55.3, oper: 29.5, net: 24.0, roe: 24.6, roic: 30.5, rev_gr: 40.5 },
      { ticker: 'MCHP', name: 'Microchip Technology', mkt_cap: 32e9, pe: 47.5, ev_ebitda: 20.4, ev_sales: 6.7, ps: 5.8, pb: 4.9, gross: 62.7, oper: 20.9, net: 15.0, roe: 12.6, roic: 8.6, rev_gr: 33.0 },
      { ticker: 'ON', name: 'ON Semiconductor', mkt_cap: 27e9, pe: 40.0, ev_ebitda: 17.1, ev_sales: 4.2, ps: 4.2, pb: 3.5, gross: 38.7, oper: 12.3, net: 10.8, roe: 8.9, roic: 7.4, rev_gr: 2.9 },
      { ticker: 'SWKS', name: 'Skyworks Solutions', mkt_cap: 21e9, pe: 34.2, ev_ebitda: 14.9, ev_sales: 3.9, ps: 3.8, pb: 2.8, gross: 46.2, oper: 5.5, net: 4.3, roe: 3.0, roic: 3.1, rev_gr: -3.1 },
      { ticker: 'FSLR', name: 'First Solar', mkt_cap: 18e9, pe: 14.8, ev_ebitda: 9.4, ev_sales: 3.6, ps: 3.5, pb: 2.4, gross: 39.2, oper: 37.7, net: 37.1, roe: 18.7, roic: 21.4, rev_gr: -0.7 },
    ],
  },
  SOFT: {
    industry: 'Software & Cloud Infrastructure',
    rows: [
      { ticker: 'MSFT', name: 'Microsoft', mkt_cap: 3320e9, pe: 34.8, ev_ebitda: 24.2, ev_sales: 12.6, ps: 12.7, pb: 11.4, gross: 69.8, oper: 44.6, net: 35.9, roe: 36.2, roic: 28.9, rev_gr: 16.0 },
      { ticker: 'ORCL', name: 'Oracle', mkt_cap: 524e9, pe: 38.2, ev_ebitda: 23.8, ev_sales: 10.4, ps: 9.1, pb: 36.5, gross: 71.4, oper: 31.2, net: 21.4, roe: 114.0, roic: 18.6, rev_gr: 28.4 },
      { ticker: 'CRM', name: 'Salesforce', mkt_cap: 328e9, pe: 48.1, ev_ebitda: 26.5, ev_sales: 8.6, ps: 8.8, pb: 5.6, gross: 76.5, oper: 20.4, net: 16.2, roe: 10.4, roic: 11.2, rev_gr: 8.9 },
      { ticker: 'PLTR', name: 'Palantir Technologies', mkt_cap: 172e9, pe: 182.0, ev_ebitda: 140.5, ev_sales: 56.4, ps: 58.1, pb: 37.2, gross: 81.1, oper: 16.8, net: 18.9, roe: 13.8, roic: 14.5, rev_gr: 30.0 },
      { ticker: 'ADBE', name: 'Adobe', mkt_cap: 204e9, pe: 36.4, ev_ebitda: 24.9, ev_sales: 9.5, ps: 9.6, pb: 14.2, gross: 88.7, oper: 36.1, net: 26.8, roe: 38.4, roic: 32.1, rev_gr: 10.8 },
      { ticker: 'NOW', name: 'ServiceNow', mkt_cap: 218e9, pe: 142.0, ev_ebitda: 88.2, ev_sales: 19.4, ps: 19.8, pb: 23.5, gross: 79.2, oper: 13.8, net: 12.9, roe: 17.6, roic: 16.1, rev_gr: 22.8 },
      { ticker: 'PANW', name: 'Palo Alto Networks', mkt_cap: 126e9, pe: 47.6, ev_ebitda: 62.1, ev_sales: 14.8, ps: 15.1, pb: 22.4, gross: 74.1, oper: 12.4, net: 31.0, roe: 56.4, roic: 24.8, rev_gr: 14.2 },
      { ticker: 'INTU', name: 'Intuit', mkt_cap: 182e9, pe: 61.2, ev_ebitda: 38.4, ev_sales: 11.2, ps: 11.0, pb: 9.8, gross: 79.4, oper: 23.1, net: 18.2, roe: 16.8, roic: 15.4, rev_gr: 12.5 },
      { ticker: 'CRWD', name: 'CrowdStrike', mkt_cap: 90e9, pe: 410.0, ev_ebitda: 165.0, ev_sales: 22.4, ps: 23.1, pb: 29.4, gross: 75.4, oper: 4.2, net: 4.8, roe: 7.4, roic: 6.8, rev_gr: 28.6 },
      { ticker: 'DDOG', name: 'Datadog', mkt_cap: 46e9, pe: 215.0, ev_ebitda: 148.0, ev_sales: 17.2, ps: 18.0, pb: 17.8, gross: 80.9, oper: 3.4, net: 7.9, roe: 9.2, roic: 8.1, rev_gr: 26.1 },
    ],
  },
  MEGA: {
    industry: 'Mega-Cap Growth & AI Platforms',
    rows: [
      { ticker: 'TSLA', name: 'Tesla', mkt_cap: 1380e9, pe: 112.5, ev_ebitda: 78.4, ev_sales: 13.8, ps: 14.1, pb: 19.6, gross: 18.4, oper: 9.2, net: 13.0, roe: 20.4, roic: 14.8, rev_gr: 7.8 },
      { ticker: 'AAPL', name: 'Apple', mkt_cap: 3720e9, pe: 37.4, ev_ebitda: 27.6, ev_sales: 9.6, ps: 9.5, pb: 64.2, gross: 46.2, oper: 31.5, net: 24.0, roe: 157.4, roic: 58.2, rev_gr: 4.9 },
      { ticker: 'NVDA', name: 'Nvidia', mkt_cap: 3760e9, pe: 19.7, ev_ebitda: 18.5, ev_sales: 12.3, ps: 12.4, pb: 16.4, gross: 74.7, oper: 65.2, net: 63.7, roe: 117.2, roic: 98.5, rev_gr: 83.4 },
      { ticker: 'MSFT', name: 'Microsoft', mkt_cap: 3320e9, pe: 34.8, ev_ebitda: 24.2, ev_sales: 12.6, ps: 12.7, pb: 11.4, gross: 69.8, oper: 44.6, net: 35.9, roe: 36.2, roic: 28.9, rev_gr: 16.0 },
      { ticker: 'AMZN', name: 'Amazon.com', mkt_cap: 2390e9, pe: 46.8, ev_ebitda: 20.4, ev_sales: 3.9, ps: 3.8, pb: 9.2, gross: 48.4, oper: 10.6, net: 8.1, roe: 22.6, roic: 16.9, rev_gr: 11.0 },
      { ticker: 'GOOGL', name: 'Alphabet', mkt_cap: 2380e9, pe: 25.4, ev_ebitda: 17.8, ev_sales: 6.8, ps: 7.0, pb: 7.6, gross: 58.1, oper: 32.3, net: 27.7, roe: 32.1, roic: 29.4, rev_gr: 15.1 },
      { ticker: 'META', name: 'Meta Platforms', mkt_cap: 1560e9, pe: 28.9, ev_ebitda: 18.2, ev_sales: 9.8, ps: 10.0, pb: 9.5, gross: 81.5, oper: 41.2, net: 35.6, roe: 36.1, roic: 31.8, rev_gr: 21.9 },
      { ticker: 'NFLX', name: 'Netflix', mkt_cap: 392e9, pe: 49.2, ev_ebitda: 38.6, ev_sales: 10.4, ps: 10.2, pb: 17.4, gross: 45.3, oper: 26.7, net: 21.2, roe: 34.8, roic: 24.6, rev_gr: 15.0 },
    ],
  },
};

function getPeerComparables(ticker = 'NVDA', group = 'GICS ind') {
  const sym = (ticker || 'NVDA').trim().toUpperCase();
  let setKey = 'SEMI';
  if (group.toLowerCase().startsWith('soft')) setKey = 'SOFT';
  else if (group.toLowerCase().startsWith('mega')) setKey = 'MEGA';
  else if (PEER_SETS.SOFT.rows.some((r) => r.ticker === sym)) setKey = 'SOFT';
  else if (PEER_SETS.MEGA.rows.some((r) => r.ticker === sym) && sym !== 'NVDA') setKey = 'MEGA';

  const chosen = PEER_SETS[setKey];
  const rows = chosen.rows.map((r) => ({ ...r }));
  const idx = rows.findIndex((r) => r.ticker === sym);
  if (idx >= 0) {
    const [t] = rows.splice(idx, 1);
    rows.unshift(t);
  } else {
    const b = baselineFund(sym);
    rows.unshift({
      ticker: sym,
      name: b.name.replace(/ Corp\.| Inc\./g, ''),
      mkt_cap: b.mkt_cap,
      pe: b.pe,
      ev_ebitda: b.ev_ebitda,
      ev_sales: b.ev_rev,
      ps: b.ps,
      pb: b.pb,
      gross: b.gross_m,
      oper: b.oper_m,
      net: b.net_m,
      roe: b.roe,
      roic: b.roic,
      rev_gr: b.rev_growth,
    });
  }

  rows.forEach((r) => {
    r.mkt_cap_fmt = fmtCap(r.mkt_cap);
    r.is_target = r.ticker === sym;
  });

  const cols = ['pe', 'ev_ebitda', 'ev_sales', 'ps', 'pb', 'gross', 'oper', 'net', 'roe', 'roic', 'rev_gr'];
  const med = {};
  cols.forEach((c) => { med[c] = round(median(rows.map((r) => r[c])), 1); });

  return {
    ticker: sym,
    target_name: rows[0].name,
    industry: chosen.industry,
    peer_group_mode: group,
    peer_count: rows.length,
    as_of: new Date().toISOString().slice(0, 16).replace('T', ' '),
    rows,
    median: med,
  };
}

/* ---------------- HTTP SERVER ROUTER ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function sendFile(res, filePath) {
  fs.readFile(filePath, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://${req.headers.host || '127.0.0.1:8000'}`);
    const p = u.pathname;

    if (p === '/healthz') {
      return sendJson(res, 200, { status: 'ok', service: 'shepherd-capital-markets' });
    }
    if (p === '/' || p === '/index.html') {
      return sendFile(res, path.join(STATIC_DIR, 'index.html'));
    }
    if (p === '/styles.css' || p === '/app.js' || p === '/standalone_engine.js') {
      return sendFile(res, path.join(STATIC_DIR, p.slice(1)));
    }
    if (p.startsWith('/data/')) {
      const rel = path.normalize(p.replace(/^\/data\//, '')).replace(/^(\.\.(\/|\\|$))+/, '');
      return sendFile(res, path.join(STATIC_DIR, 'data', rel));
    }
    if (p.startsWith('/static/')) {
      const rel = path.normalize(p.replace(/^\/static\//, '')).replace(/^(\.\.(\/|\\|$))+/, '');
      return sendFile(res, path.join(STATIC_DIR, rel));
    }

    if (p === '/api/search') {
      return sendJson(res, 200, await searchConceptsAndTickers(u.searchParams.get('q') || ''));
    }
    if (p === '/api/markets') return sendJson(res, 200, await getMarketsOverview());
    if (p === '/api/heatmap') return sendJson(res, 200, getHeatmapData());
    if (p === '/api/rotation') {
      return sendJson(
        res,
        200,
        await getSectorRotation(
          u.searchParams.get('level') || 'L1',
          u.searchParams.get('weighting') || 'Cap-wtd',
          u.searchParams.get('lookback') || '3M'
        )
      );
    }
    if (p === '/api/technicals/ratio') {
      return sendJson(
        res,
        200,
        await getRatioTechnicals(
          u.searchParams.get('numerator') || 'XSD',
          u.searchParams.get('denominator') || 'SMH',
          u.searchParams.get('period') || '1Y'
        )
      );
    }
    if (p === '/api/technicals/single') {
      return sendJson(
        res,
        200,
        await getSingleTechnicals(
          u.searchParams.get('ticker') || 'NVDA',
          u.searchParams.get('ma_periods') || '20,50,200',
          u.searchParams.get('slope_window') || 5,
          u.searchParams.get('period') || '5Y'
        )
      );
    }
    if (p === '/api/fixed-income') return sendJson(res, 200, getFixedIncomeData());
    if (p === '/api/macro') return sendJson(res, 200, getMacroData());
    if (p.startsWith('/api/fundamentals/')) {
      const tkr = decodeURIComponent(p.slice('/api/fundamentals/'.length));
      return sendJson(res, 200, await getFundamentals(tkr));
    }
    if (p.startsWith('/api/peers/')) {
      const tkr = decodeURIComponent(p.slice('/api/peers/'.length));
      return sendJson(res, 200, getPeerComparables(tkr, u.searchParams.get('group') || 'GICS ind'));
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  } catch (err) {
    sendJson(res, 500, { error: String(err && err.message ? err.message : err) });
  }
});

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`SHEPHERD CAPITAL MARKETS server running at http://${HOST}:${PORT}`);
  });
}

module.exports = {
  CONCEPT_CATALOG,
  searchConceptsAndTickers,
  fetchHistory,
  getMarketsOverview,
  getHeatmapData,
  getSectorRotation,
  getRatioTechnicals,
  getSingleTechnicals,
  getFixedIncomeData,
  getMacroData,
  getFundamentals,
  getPeerComparables,
};
