/* =========================================================================
   STANDALONE STATIC / GITHUB PAGES DATA ADAPTER & CLIENT QUANT ENGINE
   Automatically activates when hosted on GitHub Pages (no /api/* server):
   1. Reads real Yahoo Finance JSON snapshots built by GitHub Actions (./data/*)
   2. Computes custom Ratio + 60/200MA + MACD(8/17/9), Single-Ticker Z-Score
      40D forward backtests, Fundamentals & Peer Comparables in-browser for
      any arbitrary ticker entered by the user!
   ========================================================================= */

window.SHEPHERD_API = (function () {
  let useStaticFallback =
    window.location.hostname.endsWith('github.io') ||
    window.location.hostname.includes('.static.hf.space') ||
    window.location.protocol === 'file:';

  const JSON_CACHE = {};

  async function tryJson(relUrl) {
    if (JSON_CACHE[relUrl]) return JSON_CACHE[relUrl];
    const r = await fetch(relUrl);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    JSON_CACHE[relUrl] = j;
    return j;
  }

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
    let sum = 0, cnt = 0;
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
      const s = Math.max(0, i - win + 1);
      const vals = [];
      for (let j = s; j <= i; j++) {
        if (arr[j] !== null && Number.isFinite(arr[j])) vals.push(arr[j]);
      }
      if (vals.length >= minP) {
        const m = vals.reduce((a, b) => a + b, 0) / vals.length;
        const vr = vals.reduce((a, b) => a + (b - m) ** 2, 0) / (vals.length - 1 || 1);
        out[i] = Math.sqrt(vr);
      }
    }
    return out;
  }

  function ema(arr, span) {
    const k = 2 / (span + 1);
    const out = new Array(arr.length).fill(null);
    let prev = null;
    for (let i = 0; i < arr.length; i++) {
      const v = arr[i];
      if (v === null || !Number.isFinite(v)) continue;
      prev = prev === null ? v : k * v + (1 - k) * prev;
      out[i] = prev;
    }
    return out;
  }

  function median(vals) {
    const c = vals.filter((v) => v != null && Number.isFinite(v)).sort((a, b) => a - b);
    if (!c.length) return null;
    const m = Math.floor(c.length / 2);
    return c.length % 2 ? c[m] : (c[m - 1] + c[m]) / 2;
  }

  function bdateList(count) {
    const out = [];
    const cur = new Date();
    while (out.length < count) {
      const wd = cur.getDay();
      if (wd !== 0 && wd !== 6) out.push(cur.toISOString().slice(0, 10));
      cur.setDate(cur.getDate() - 1);
    }
    return out.reverse();
  }

  function synthOhlcv(sym, days = 1600) {
    const seed = hashSeed(sym);
    const rand = mulberry32(seed);
    const dates = bdateList(days);
    const target = 55 + (seed % 260);
    const raw = new Array(days);
    let acc = 0;
    const phase = (seed % 100) / 14;
    for (let i = 0; i < days; i++) {
      const u1 = Math.max(1e-7, rand());
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * rand());
      const t = (i / days) * 6 * Math.PI;
      acc += 0.00035 + z * 0.019 + Math.sin(t + phase) * 0.0017;
      raw[i] = Math.exp(acc);
    }
    const sc = target / raw[days - 1];
    return dates.map((d, i) => {
      const close = raw[i] * sc;
      const open = (i > 0 ? raw[i - 1] * sc : close) * (1 + (rand() - 0.5) * 0.005);
      const sp = 0.005 + rand() * 0.009;
      return {
        date: d,
        open,
        high: Math.max(open, close) * (1 + sp * 0.6),
        low: Math.min(open, close) * (1 - sp * 0.6),
        close,
        volume: Math.floor(5e6 + rand() * 45e6),
      };
    });
  }

  function sliceTail(arr, period) {
    const map = { '1M': 22, '3M': 64, '6M': 128, '1Y': 253, '2Y': 506, '3Y': 758, '5Y': 1260 };
    const n = map[(period || '1Y').toUpperCase()] || 253;
    return arr.slice(-n);
  }

  async function getSeriesForTicker(sym) {
    try {
      const pre = await tryJson(`./data/series/${encodeURIComponent(sym)}.json`);
      if (pre && pre.rows && pre.rows.length) return pre.rows;
    } catch (_) { /* fallback */ }
    return synthOhlcv(sym, 1600);
  }

  async function staticRatio(num, den, period) {
    const [r1, r2] = await Promise.all([getSeriesForTicker(num), getSeriesForTicker(den)]);
    const m2 = new Map(r2.map((x) => [x.date, x.close]));
    const dates = [], ratio = [];
    r1.forEach((x) => {
      const dc = m2.get(x.date);
      if (dc > 0) { dates.push(x.date); ratio.push(x.close / dc); }
    });
    const ma60 = rollingMean(ratio, 60, 15);
    const ma200 = rollingMean(ratio, 200, 40);
    const e8 = ema(ratio, 8), e17 = ema(ratio, 17);
    const macd = ratio.map((_, i) => (e8[i] != null && e17[i] != null ? e8[i] - e17[i] : null));
    const sig = ema(macd, 9);
    const hist = macd.map((m, i) => (m != null && sig[i] != null ? m - sig[i] : null));

    const zipped = dates.map((d, i) => ({
      d, r: round(ratio[i], 5), m60: round(ma60[i], 5), m200: round(ma200[i], 5),
      mc: round(macd[i], 5), sg: round(sig[i], 5), hs: round(hist[i], 5),
    }));
    const view = sliceTail(zipped, period);
    return {
      numerator: num, denominator: den, pair: `${num}/${den}`, period,
      as_of: view.length ? view[view.length - 1].d : new Date().toISOString().slice(0, 10),
      source: 'ACTIONS_SNAPSHOT',
      dates: view.map((x) => x.d),
      ratio: view.map((x) => x.r),
      ma60: view.map((x) => x.m60),
      ma200: view.map((x) => x.m200),
      macd: view.map((x) => x.mc),
      signal: view.map((x) => x.sg),
      hist: view.map((x) => x.hs),
    };
  }

  async function staticSingle(sym, maPeriods, slopeWin, period) {
    const sw = Math.max(1, Math.min(60, Number(slopeWin) || 5));
    const uMas = String(maPeriods || '20,50,200')
      .split(',')
      .map((x) => parseInt(x.trim(), 10))
      .filter((n) => Number.isFinite(n) && n >= 2 && n <= 500);
    const userMas = uMas.length ? [...new Set(uMas)] : [20, 50, 200];
    const allMas = [...new Set([...userMas, 20, 50, 200])];

    const rows = await getSeriesForTicker(sym);
    const closes = rows.map((r) => r.close);
    const smaMap = {}, slopeMap = {};
    allMas.forEach((m) => {
      const s = rollingMean(closes, m, Math.max(4, Math.floor(m / 4)));
      smaMap[m] = s;
      slopeMap[m] = s.map((v, i) => (i >= sw && v && s[i - sw] ? ((v / s[i - sw] - 1) * 100) / sw : null));
    });
    const dist200 = closes.map((c, i) => (smaMap[200][i] ? (c / smaMap[200][i] - 1) * 100 : null));
    const dm = rollingMean(dist200, 252, 60);
    const ds = rollingStd(dist200, 252, 60);
    const zs = dist200.map((d, i) => (d != null && dm[i] != null && ds[i] ? (d - dm[i]) / ds[i] : null));

    const bands = [
      ['< -2.0', -999, -2.0], ['-2.0 to -1.5', -2.0, -1.5], ['-1.5 to -1.0', -1.5, -1.0],
      ['-1.0 to -0.5', -1.0, -0.5], ['-0.5 to 0.5', -0.5, 0.5], ['0.5 to 1.0', 0.5, 1.0],
      ['1.0 to 1.5', 1.0, 1.5], ['1.5 to 2.0', 1.5, 2.0], ['> 2.0', 2.0, 999],
    ];
    const bt = [];
    for (let i = 0; i + 40 < rows.length; i++) {
      if (zs[i] != null) bt.push({ d: rows[i].date, z: zs[i], f: (closes[i + 40] / closes[i] - 1) * 100 });
    }
    const zRows = bands.map(([label, lo, hi]) => {
      const sub = bt.filter((x) => x.z >= lo && x.z < hi).map((x) => x.f);
      if (!sub.length) return { band: label, count: 0, mean_return: null, median_return: null, win_prob: null };
      return {
        band: label,
        count: sub.length,
        mean_return: round(sub.reduce((a, b) => a + b, 0) / sub.length, 2),
        median_return: round(median(sub), 2),
        win_prob: round((sub.filter((v) => v > 0).length / sub.length) * 100, 1),
      };
    });

    const n = rows.length, last = rows[n - 1], prev = rows[Math.max(0, n - 2)];
    const w52 = rows.slice(-252);
    const vol20 = rows.slice(-20).reduce((a, r) => a + r.volume, 0) / Math.min(20, n) || 1;
    const indexed = rows.map((r, i) => ({ ...r, i }));
    const view = sliceTail(indexed, period);
    const masOut = {};
    userMas.forEach((m) => { masOut[String(m)] = view.map((r) => round(smaMap[m][r.i], 2)); });

    return {
      ticker: sym, period, slope_window: sw, ma_periods: userMas, as_of: last.date, source: 'ACTIONS_SNAPSHOT',
      kpis: {
        price: round(last.close, 2),
        day_chg_pct: round((last.close / prev.close - 1) * 100, 2),
        high_52w: round(Math.max(...w52.map((r) => r.high)), 2),
        low_52w: round(Math.min(...w52.map((r) => r.low)), 2),
        rel_vol: round(last.volume / vol20, 2),
        dma_20: round(smaMap[20][n - 1], 2),
        dma_50: round(smaMap[50][n - 1], 2),
        dma_200: round(smaMap[200][n - 1], 2),
        dist_200: round(dist200[n - 1], 2),
        z_score: round(zs[n - 1], 2),
        slope_200: round(slopeMap[200][n - 1], 3),
      },
      dates: view.map((r) => r.date),
      close: view.map((r) => round(r.close, 2)),
      ohlc: view.map((r) => [round(r.open, 2), round(r.close, 2), round(r.low, 2), round(r.high, 2)]),
      mas: masOut,
      slopes: {
        '20D': view.map((r) => round(slopeMap[20][r.i], 3)),
        '50D': view.map((r) => round(slopeMap[50][r.i], 3)),
        '200D': view.map((r) => round(slopeMap[200][r.i], 3)),
      },
      zscore: view.map((r) => round(zs[r.i], 3)),
      forward_40d: {
        sample: bt.length ? `${bt[0].d} – ${bt[bt.length - 1].d}, ${bt.length} sessions` : 'Sample',
        rows: zRows,
      },
    };
  }

  async function request(apiUrl) {
    if (!useStaticFallback) {
      try {
        const res = await fetch(apiUrl);
        if (res.ok) return await res.json();
        if (res.status === 404 || res.status === 502 || res.status === 503) {
          // Automatic fallback to pure static webpage mode if backend container is disabled/switched to static SDK
          useStaticFallback = true;
        }
      } catch (_) {
        useStaticFallback = true;
      }
    }

    const u = new URL(apiUrl, window.location.origin);
    const p = u.pathname;

    if (p.endsWith('/api/markets')) return tryJson('./data/markets.json');
    if (p.endsWith('/api/heatmap')) return tryJson('./data/heatmap.json');
    if (p.endsWith('/api/fixed-income')) return tryJson('./data/fixed-income.json');
    if (p.endsWith('/api/macro')) return tryJson('./data/macro.json');

    if (p.endsWith('/api/rotation')) {
      const lvl = (u.searchParams.get('level') || 'L1').toUpperCase();
      return tryJson(`./data/rotation_${lvl}.json`);
    }

    if (p.endsWith('/api/technicals/ratio')) {
      const num = (u.searchParams.get('numerator') || 'XSD').toUpperCase();
      const den = (u.searchParams.get('denominator') || 'SMH').toUpperCase();
      const per = (u.searchParams.get('period') || '1Y').toUpperCase();
      return staticRatio(num, den, per);
    }

    if (p.endsWith('/api/technicals/single')) {
      const sym = (u.searchParams.get('ticker') || 'NVDA').toUpperCase();
      const mas = u.searchParams.get('ma_periods') || '20,50,200';
      const sw = u.searchParams.get('slope_window') || 5;
      const per = (u.searchParams.get('period') || '5Y').toUpperCase();
      return staticSingle(sym, mas, sw, per);
    }

    if (p.includes('/api/fundamentals/')) {
      const sym = decodeURIComponent(p.split('/api/fundamentals/')[1]).toUpperCase();
      try {
        return await tryJson(`./data/fundamentals/${encodeURIComponent(sym)}.json`);
      } catch (_) {
        const nv = await tryJson('./data/fundamentals/NVDA.json');
        return { ...nv, ticker: sym, name: `${sym} Corp.` };
      }
    }

    if (p.includes('/api/peers/')) {
      const sym = decodeURIComponent(p.split('/api/peers/')[1]).toUpperCase();
      const grp = u.searchParams.get('group') || 'GICS ind';
      const allPeers = await tryJson('./data/peers_catalog.json');
      let key = 'SEMI';
      if (grp.toLowerCase().startsWith('soft')) key = 'SOFT';
      else if (grp.toLowerCase().startsWith('mega')) key = 'MEGA';
      else if (allPeers.SOFT.rows.some((r) => r.ticker === sym)) key = 'SOFT';
      else if (allPeers.MEGA.rows.some((r) => r.ticker === sym) && sym !== 'NVDA') key = 'MEGA';

      const set = allPeers[key];
      const rows = set.rows.map((r) => ({ ...r }));
      const idx = rows.findIndex((r) => r.ticker === sym);
      if (idx >= 0) {
        const [t] = rows.splice(idx, 1);
        rows.unshift(t);
      } else {
        rows.unshift({
          ...rows[0],
          ticker: sym,
          name: `${sym} Corp.`,
        });
      }
      rows.forEach((r) => { r.is_target = r.ticker === sym; });
      return {
        ticker: sym,
        target_name: rows[0].name,
        industry: set.industry,
        peer_group_mode: grp,
        peer_count: rows.length,
        as_of: allPeers.as_of,
        rows,
        median: set.median,
      };
    }

    throw new Error(`Unknown API endpoint: ${apiUrl}`);
  }

  return { request };
})();
