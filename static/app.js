/* =========================================================================
   SHEPHERD CAPITAL MARKETS — MARKET DASHBOARD FRONTEND ENGINE
   Renders all 9 institutional research pages & interactive ECharts plots.
   ========================================================================= */

const STATE = {
  activeRoute: 'technicals',
  activeTicker: 'NVDA',
  loadedPages: {},
  charts: {},
  marketsData: null,
  spxPeriod: '1Y',
  spxLog: false,
  heatmapData: null,
  heatmapHorizon: 'd1',
  rotationData: null,
  rotHighlight: null,
  ratioData: null,
  rsCandleMode: false,
  rsShowSrBands: true,
  singleData: null,
  stCandleMode: true,
  stZoom: '1Y',
  stShowSrBands: true,
  stHiddenMas: {},
  stLog: false,
  fundamentalsData: null,
  vqFreq: 'annual',
  peersData: null,
  peerSort: { key: null, asc: false },
};

const FONT_MONO = "'JetBrains Mono', 'IBM Plex Mono', Consolas, monospace";
const COLORS = {
  amber: '#e5853b',
  blue: '#3b82f6',
  gray: '#8a92a0',
  teal: '#2bb596',
  cyan: '#2dd4bf',
  green: '#22c55e',
  red: '#df4a4a',
  purple: '#a855f7',
  grid: '#161a21',
  axis: '#757d8a',
};

function apiGet(url) {
  return window.SHEPHERD_API ? window.SHEPHERD_API.request(url) : fetch(url).then((r) => r.json());
}

/* ---------------- UTILITY HELPERS ---------------- */
function getChart(domId) {
  const el = document.getElementById(domId);
  if (!el) return null;
  if (!STATE.charts[domId]) {
    STATE.charts[domId] = echarts.init(el, null, { renderer: 'canvas' });
  }
  return STATE.charts[domId];
}

function resizeVisibleCharts() {
  Object.values(STATE.charts).forEach((ch) => {
    if (ch && ch.getDom() && ch.getDom().offsetParent !== null) {
      ch.resize();
    }
  });
}

window.addEventListener('resize', resizeVisibleCharts);

function baseGrid(bottom = 34, top = 18, left = 52, right = 22) {
  return { top, bottom, left, right, containLabel: false };
}

function baseTooltip(trigger = 'axis') {
  return {
    trigger,
    backgroundColor: 'rgba(10, 12, 16, 0.95)',
    borderColor: '#2a303b',
    borderWidth: 1,
    textStyle: { color: '#e6e9ef', fontFamily: FONT_MONO, fontSize: 11 },
  };
}

function fmtSigned(val, digits = 2, suffix = '') {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  const n = Number(val);
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toFixed(digits)}${suffix}`;
}

function clsSigned(val) {
  if (val === null || val === undefined) return 'muted';
  return Number(val) > 0 ? 'pos' : Number(val) < 0 ? 'neg' : '';
}

function fmtNum(val, digits = 1, suffix = '') {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  return `${Number(val).toFixed(digits)}${suffix}`;
}

function syncGlobalTicker(sym) {
  const clean = (sym || 'NVDA').trim().toUpperCase();
  if (!clean) return;
  STATE.activeTicker = clean;
  document.querySelectorAll('.dyn-ticker').forEach((el) => { el.textContent = clean; });
  ['vqTicker', 'finTicker', 'rvTicker'].forEach((id) => {
    const inp = document.getElementById(id);
    if (inp) inp.value = clean;
  });
  const tv = document.getElementById('linkTradingView');
  if (tv) tv.href = `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(clean)}`;
  const sec = document.getElementById('linkSecEdgar');
  if (sec) sec.href = `https://www.sec.gov/edgar/searchedgar/companysearch`;
  updateRouteLabel();
}

function updateMarketOpenStatus() {
  try {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      weekday: 'short',
      hour: 'numeric',
      minute: 'numeric',
      hour12: false,
    }).formatToParts(now);
    const map = {};
    parts.forEach((p) => { map[p.type] = p.value; });
    const day = map.weekday;
    const mins = parseInt(map.hour, 10) * 60 + parseInt(map.minute, 10);
    const isWeekday = !['Sat', 'Sun'].includes(day);
    const isOpen = isWeekday && mins >= 570 && mins < 960;
    const dot = document.getElementById('marketStatusDot');
    const txt = document.getElementById('marketStatusText');
    if (isOpen) {
      dot.classList.add('open');
      txt.textContent = 'MARKET OPEN';
    } else {
      dot.classList.remove('open');
      txt.textContent = 'MARKET CLOSED';
    }
  } catch (_) {
    // keep default
  }
}

/* ---------------- ROUTING ---------------- */
const ROUTE_TITLES = {
  'markets': () => 'MARKETS',
  'heatmaps': () => 'HEAT MAPS',
  'rotation': () => 'SECTOR ROTATION',
  'technicals': () => 'TECHNICALS',
  'fixed-income': () => 'FIXED INCOME',
  'macro': () => 'MACRO',
  'valuation': () => `VALUATION & QUALITY · ${STATE.activeTicker}`,
  'financials': () => `FINANCIALS · ${STATE.activeTicker}`,
  'rel-value': () => `REL VALUE · ${STATE.activeTicker}`,
};

function updateRouteLabel() {
  const fn = ROUTE_TITLES[STATE.activeRoute] || ROUTE_TITLES.technicals;
  document.getElementById('activeRouteLabel').textContent = fn();
}

async function switchRoute(route, forceReload = false) {
  if (!ROUTE_TITLES[route]) return;
  STATE.activeRoute = route;
  updateRouteLabel();

  document.querySelectorAll('.page-view').forEach((sec) => {
    sec.classList.toggle('hidden', sec.id !== `page-${route}`);
  });
  document.querySelectorAll('#routeMenu button, #quickNav button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.route === route);
  });
  document.getElementById('routeMenu').classList.add('hidden');

  if (!STATE.loadedPages[route] || forceReload) {
    STATE.loadedPages[route] = true;
    if (route === 'markets') await loadMarketsPage();
    if (route === 'heatmaps') await loadHeatmapPage();
    if (route === 'rotation') await loadRotationPage();
    if (route === 'technicals') {
      await Promise.all([loadRatioModule(), loadSingleModule()]);
    }
    if (route === 'fixed-income') await loadFixedIncomePage();
    if (route === 'macro') await loadMacroPage();
    if (route === 'valuation') await loadFundamentalsPages(STATE.activeTicker);
    if (route === 'financials') await loadFundamentalsPages(STATE.activeTicker);
    if (route === 'rel-value') await loadRelValuePage(STATE.activeTicker);
  }
  setTimeout(resizeVisibleCharts, 40);
}

function inspectTicker(sym, targetRoute = 'technicals') {
  syncGlobalTicker(sym);
  const stInp = document.getElementById('stTicker');
  if (stInp) stInp.value = (sym || 'NVDA').trim().toUpperCase();
  STATE.loadedPages.valuation = false;
  STATE.loadedPages.financials = false;
  STATE.loadedPages['rel-value'] = false;
  if (targetRoute === 'technicals') {
    switchRoute('technicals').then(() => loadSingleModule());
  } else {
    switchRoute(targetRoute, true);
  }
}

/* =========================================================================
   PAGE 4: TECHNICALS (MODULE A: RATIO + 60/200MA + MACD 8/17/9, MODULE B: SINGLE)
   ========================================================================= */
async function resolveConceptInput(rawVal, fallback = 'SOXX') {
  const txt = (rawVal || '').trim();
  if (!txt) return fallback;
  // If plain ASCII ticker symbol, return directly
  if (/^[a-zA-Z0-9.\-^]{1,10}$/.test(txt)) {
    // Still check exact match or alias in concept search only if not standard uppercase ticker
    return txt.toUpperCase();
  }
  // Chinese or multi-word concept query -> resolve best matching symbol via /api/search
  try {
    const res = await apiGet(`/api/search?q=${encodeURIComponent(txt)}`);
    if (res && res.items && res.items.length > 0) {
      return res.items[0].symbol;
    }
  } catch (_) { /* ignore */ }
  return txt.toUpperCase();
}

async function loadRatioModule() {
  const numInput = document.getElementById('rsNum');
  const denInput = document.getElementById('rsDen');
  const num = await resolveConceptInput(numInput.value, 'SOXX');
  const den = await resolveConceptInput(denInput.value, 'SPY');
  numInput.value = num;
  denInput.value = den;

  const period = document.getElementById('rsPeriod').value || '1Y';
  const statusEl = document.getElementById('rsStatusText');
  statusEl.textContent = `Loading ${num}/${den}...`;

  // Highlight matching quick concept pill if any
  document.querySelectorAll('#conceptQuickPills button').forEach((b) => {
    b.classList.toggle('active', b.dataset.num === num && b.dataset.den === den);
  });

  const data = await apiGet(`/api/technicals/ratio?numerator=${encodeURIComponent(num)}&denominator=${encodeURIComponent(den)}&period=${encodeURIComponent(period)}`);
  STATE.ratioData = data;

  const titleLabel = data.num_concept && data.num_concept !== data.numerator
    ? `${data.pair} (${data.num_concept} vs ${data.denominator}) RATIO + 60/200-DAY MA`
    : `${data.pair} RATIO + 60/200-DAY MOVING AVERAGE`;
  document.getElementById('rsChartTitle').textContent = titleLabel;
  statusEl.textContent = `Loaded ${data.pair} as of ${data.as_of}.`;

  renderRatioMainChart();

  const chMacd = getChart('chartRsMacd');
  chMacd.setOption({
    animation: false,
    grid: baseGrid(28, 12, 52, STATE.rsShowSrBands && (data.sr_bands || []).length ? 128 : 20),
    tooltip: baseTooltip('axis'),
    xAxis: {
      type: 'category',
      data: data.dates,
      axisLine: { lineStyle: { color: '#22262f' } },
      axisLabel: { color: COLORS.axis, fontFamily: FONT_MONO, fontSize: 10 },
    },
    yAxis: {
      type: 'value',
      scale: true,
      splitLine: { lineStyle: { color: COLORS.grid } },
      axisLabel: {
        color: COLORS.axis,
        fontFamily: FONT_MONO,
        fontSize: 10,
        formatter: (v) => Number(v).toFixed(2),
      },
    },
    series: [
      {
        name: 'Histogram',
        type: 'bar',
        data: data.hist.map((v) => ({
          value: v,
          itemStyle: { color: (v || 0) >= 0 ? COLORS.teal : COLORS.red },
        })),
        barMaxWidth: 5,
      },
      {
        name: 'MACD',
        type: 'line',
        data: data.macd,
        showSymbol: false,
        lineStyle: { width: 1.4, color: COLORS.blue },
        itemStyle: { color: COLORS.blue },
      },
      {
        name: 'Signal',
        type: 'line',
        data: data.signal,
        showSymbol: false,
        lineStyle: { width: 1.4, color: COLORS.amber },
        itemStyle: { color: COLORS.amber },
      },
    ],
  }, true);
}

function renderRatioMainChart() {
  const data = STATE.ratioData;
  if (!data) return;
  const chRatio = getChart('chartRsRatio');
  const bands = STATE.rsShowSrBands ? (data.sr_bands || []) : [];

  const markAreas = [];
  const markLines = [];
  bands.forEach((b) => {
    const isRes = b.kind === 'RES';
    const pad = Math.max(0.0015, b.mid * 0.004);
    const yLo = Math.abs(b.high - b.low) < 0.0005 ? b.mid - pad : b.low;
    const yHi = Math.abs(b.high - b.low) < 0.0005 ? b.mid + pad : b.high;
    const badgeTxt = Math.abs(b.high - b.low) < 0.0008
      ? `${b.kind} ${b.mid.toFixed(3)}`
      : `${b.kind} ${b.low.toFixed(3)}–${b.high.toFixed(3)}`;

    markAreas.push([
      {
        yAxis: yLo,
        itemStyle: {
          color: isRes ? 'rgba(220, 53, 69, 0.13)' : 'rgba(32, 182, 148, 0.13)',
          borderColor: isRes ? 'rgba(220, 53, 69, 0.5)' : 'rgba(32, 182, 148, 0.5)',
          borderWidth: 1,
          borderType: 'dashed',
        },
      },
      { yAxis: yHi },
    ]);
    markLines.push({
      yAxis: b.mid,
      lineStyle: { color: isRes ? 'rgba(220, 53, 69, 0.65)' : 'rgba(32, 182, 148, 0.65)', type: 'dotted', width: 1 },
      label: {
        show: true,
        position: 'end',
        formatter: badgeTxt,
        backgroundColor: isRes ? '#c93b4b' : '#1b9e82',
        color: '#fff',
        fontFamily: FONT_MONO,
        fontSize: 9.5,
        fontWeight: 700,
        padding: [2, 5],
        borderRadius: 2,
      },
    });
  });

  const baseMark = bands.length
    ? { markArea: { silent: true, data: markAreas }, markLine: { silent: true, symbol: 'none', data: markLines } }
    : {};

  const primarySeries = STATE.rsCandleMode && data.ohlc
    ? {
        name: 'Ratio',
        type: 'candlestick',
        data: data.ohlc,
        itemStyle: { color: COLORS.teal, color0: COLORS.red, borderColor: COLORS.teal, borderColor0: COLORS.red },
        ...baseMark,
      }
    : {
        name: 'Ratio',
        type: 'line',
        data: data.ratio,
        showSymbol: false,
        lineStyle: { width: 1.6, color: COLORS.blue },
        itemStyle: { color: COLORS.blue },
        ...baseMark,
      };

  chRatio.setOption({
    animation: false,
    grid: baseGrid(40, 14, 52, bands.length ? 128 : 20),
    tooltip: baseTooltip('axis'),
    legend: {
      bottom: 2,
      icon: 'rect',
      itemWidth: 10,
      itemHeight: 10,
      textStyle: { color: '#9ca3af', fontFamily: FONT_MONO, fontSize: 10.5 },
      data: ['Ratio', '60MA', '200MA'],
    },
    xAxis: {
      type: 'category',
      data: data.dates,
      axisLine: { lineStyle: { color: '#22262f' } },
      axisLabel: { color: COLORS.axis, fontFamily: FONT_MONO, fontSize: 10 },
    },
    yAxis: {
      type: 'value',
      scale: true,
      splitLine: { lineStyle: { color: COLORS.grid } },
      axisLabel: {
        color: COLORS.axis,
        fontFamily: FONT_MONO,
        fontSize: 10,
        formatter: (v) => Number(v).toFixed(3),
      },
    },
    series: [
      primarySeries,
      {
        name: '60MA',
        type: 'line',
        data: data.ma60,
        showSymbol: false,
        lineStyle: { width: 1.5, color: COLORS.amber },
        itemStyle: { color: COLORS.amber },
      },
      {
        name: '200MA',
        type: 'line',
        data: data.ma200,
        showSymbol: false,
        lineStyle: { width: 1.3, color: COLORS.gray },
        itemStyle: { color: COLORS.gray },
      },
    ],
  }, true);
}

async function loadSingleModule() {
  const stInp = document.getElementById('stTicker');
  const sym = await resolveConceptInput(stInp.value, 'SOXX');
  stInp.value = sym;
  const mas = document.getElementById('stMas').value.trim() || '20,50,200';
  const sw = document.getElementById('stSlopeWin').value || '5';
  const period = document.getElementById('stPeriod').value || '5Y';
  const statusEl = document.getElementById('stStatusText');
  statusEl.textContent = `Loading ${sym}...`;

  const url = `/api/technicals/single?ticker=${encodeURIComponent(sym)}&ma_periods=${encodeURIComponent(mas)}&slope_window=${encodeURIComponent(sw)}&period=${encodeURIComponent(period)}`;
  const data = await apiGet(url);
  STATE.singleData = data;
  STATE.stHiddenMas = {};

  statusEl.textContent = `Loaded ${data.ticker} as of ${data.as_of}.`;
  const asOfEl = document.getElementById('stAsOfClose');
  if (asOfEl) asOfEl.textContent = `AS OF CLOSE ${data.as_of}`;

  const k = data.kpis;
  const annSlope = k.slope_200_ann !== undefined && k.slope_200_ann !== null ? k.slope_200_ann : (k.slope_200 || 0) * 252;
  const kpiItems = [
    { lbl: 'PRICE', val: `$${fmtNum(k.price, 2)}` },
    { lbl: 'LAST DAY', val: fmtSigned(k.day_chg_pct, 2, '%'), cls: clsSigned(k.day_chg_pct) },
    { lbl: '52W HIGH', val: `$${fmtNum(k.high_52w, 2)}` },
    { lbl: '52W LOW', val: `$${fmtNum(k.low_52w, 2)}` },
    { lbl: 'REL VOL', val: `${fmtNum(k.rel_vol, 2)}x` },
    { lbl: '20 DMA', val: k.dma_20 ? `$${fmtNum(k.dma_20, 2)}` : '—' },
    { lbl: '50 DMA', val: k.dma_50 ? `$${fmtNum(k.dma_50, 2)}` : '—' },
    { lbl: '200 DMA', val: k.dma_200 ? `$${fmtNum(k.dma_200, 2)}` : '—' },
    { lbl: 'DIST vs 200', val: fmtSigned(k.dist_200, 2, '%'), cls: clsSigned(k.dist_200) },
    { lbl: 'Z-SCORE', val: fmtSigned(k.z_score, 2, ''), cls: clsSigned(k.z_score) },
    { lbl: '200 DMA SLOPE (ANN., 20D)', val: fmtSigned(annSlope, 2, '%'), cls: clsSigned(annSlope) },
  ];
  document.getElementById('singleKpiStrip').innerHTML = kpiItems.map((it) => `
    <div class="kpi-card">
      <div class="kpi-label">${it.lbl}</div>
      <div class="kpi-val ${it.cls || ''}">${it.val}</div>
    </div>
  `).join('');

  renderMaChips();
  renderSinglePriceChart();
  renderSrBandsPanel();

  // SMA Slopes
  const chSlopes = getChart('chartSingleSlopes');
  chSlopes.setOption({
    animation: false,
    grid: baseGrid(34, 14, 52, 18),
    tooltip: baseTooltip('axis'),
    legend: {
      bottom: 0,
      textStyle: { color: '#9ca3af', fontFamily: FONT_MONO, fontSize: 10 },
    },
    xAxis: { type: 'category', data: data.dates, axisLabel: { color: COLORS.axis, fontSize: 9.5 } },
    yAxis: { type: 'value', splitLine: { lineStyle: { color: COLORS.grid } }, axisLabel: { color: COLORS.axis, fontSize: 9.5 } },
    series: [
      { name: '20D Slope', type: 'line', data: data.slopes['20D'], showSymbol: false, lineStyle: { width: 1.3, color: COLORS.cyan } },
      { name: '50D Slope', type: 'line', data: data.slopes['50D'], showSymbol: false, lineStyle: { width: 1.4, color: COLORS.amber } },
      { name: '200D Slope', type: 'line', data: data.slopes['200D'], showSymbol: false, lineStyle: { width: 1.6, color: '#e5e7eb' } },
    ],
  }, true);

  // Z-Score vs 200 DMA
  const chZ = getChart('chartSingleZscore');
  chZ.setOption({
    animation: false,
    grid: baseGrid(28, 14, 48, 18),
    tooltip: baseTooltip('axis'),
    visualMap: {
      show: false,
      pieces: [
        { lt: 0, color: COLORS.red },
        { gte: 0, color: COLORS.teal },
      ],
    },
    xAxis: { type: 'category', data: data.dates, axisLabel: { color: COLORS.axis, fontSize: 9.5 } },
    yAxis: { type: 'value', min: -3.2, max: 3.2, splitLine: { lineStyle: { color: COLORS.grid } }, axisLabel: { color: COLORS.axis, fontSize: 9.5 } },
    series: [
      {
        name: 'Z-Score vs 200D',
        type: 'line',
        data: data.zscore,
        showSymbol: false,
        lineStyle: { width: 1.4 },
        areaStyle: { opacity: 0.22 },
        markLine: {
          silent: true,
          symbol: 'none',
          lineStyle: { type: 'dashed', color: '#525866' },
          data: [{ yAxis: 2 }, { yAxis: 0 }, { yAxis: -2 }],
        },
      },
    ],
  }, true);

  // 40-Day Forward Return Table
  document.getElementById('zBacktestSample').textContent = data.forward_40d.sample;
  const rowsHtml = data.forward_40d.rows.map((r) => `
    <tr>
      <td><strong>${r.band}</strong></td>
      <td>${r.count}</td>
      <td class="${clsSigned(r.mean_return)}">${r.mean_return !== null ? fmtSigned(r.mean_return, 2, '%') : '—'}</td>
      <td class="${clsSigned(r.median_return)}">${r.median_return !== null ? fmtSigned(r.median_return, 2, '%') : '—'}</td>
      <td class="${r.win_prob !== null && r.win_prob >= 55 ? 'teal-text' : ''}">${r.win_prob !== null ? fmtNum(r.win_prob, 1, '%') : '—'}</td>
    </tr>
  `).join('');
  document.getElementById('tableZscoreForward').innerHTML = `
    <table class="term-table">
      <thead>
        <tr>
          <th>Z-SCORE BAND</th>
          <th>COUNT</th>
          <th>MEAN RETURN % (40D)</th>
          <th>MEDIAN RETURN % (40D)</th>
          <th>IMPLIED PROBABILITY (% &gt; 0)</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  `;
}

function maColorFor(periodStr, idx) {
  if (periodStr === '20') return COLORS.amber;
  if (periodStr === '50') return COLORS.blue;
  if (periodStr === '200') return COLORS.green;
  const extra = [COLORS.cyan, COLORS.purple, '#eab308', '#f472b6'];
  return extra[idx % extra.length];
}

function renderMaChips() {
  const wrap = document.getElementById('stMaChips');
  const data = STATE.singleData;
  if (!wrap || !data) return;
  const entries = Object.keys(data.mas);
  wrap.innerHTML = entries
    .filter((p) => !STATE.stHiddenMas[p])
    .map((p, idx) => {
      const col = maColorFor(p, idx);
      return `<button type="button" class="ma-chip" data-ma="${p}" title="Remove SMA ${p}">
        <span class="chip-dot" style="background:${col}"></span>SMA ${p} &times;
      </button>`;
    })
    .join('');
  wrap.querySelectorAll('.ma-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      STATE.stHiddenMas[btn.dataset.ma] = true;
      renderMaChips();
      renderSinglePriceChart();
    });
  });
}

function renderSrBandsPanel() {
  const el = document.getElementById('srBandsPanel');
  const data = STATE.singleData;
  if (!el || !data) return;
  const bands = data.sr_bands || [];
  if (!STATE.stShowSrBands || !bands.length) {
    el.classList.toggle('hidden', !STATE.stShowSrBands);
    if (!bands.length) el.innerHTML = '<div class="sr-header"><strong>SUPPORT / RESISTANCE BANDS</strong> · No confluence zones detected</div>';
    return;
  }
  el.classList.remove('hidden');
  const dotsHtml = (n) => '●'.repeat(Math.min(3, n)) + '○'.repeat(Math.max(0, 3 - n));
  const rangeTxt = (b) => (Math.abs(b.high - b.low) < 0.05 ? `$${b.mid.toFixed(2)}` : `$${b.low.toFixed(2)} – $${b.high.toFixed(2)}`);

  el.innerHTML = `
    <div class="sr-header">
      <strong>SUPPORT / RESISTANCE BANDS</strong>
      as of ${data.as_of} &middot; ${bands.length} confluence zones &middot; strength = number of distinct signal types (swing / volume / drawdown)
    </div>
    ${bands.map((b) => `
      <div class="sr-row">
        <span class="sr-tag ${b.kind === 'RES' ? 'res' : 'sup'}"><span class="sr-sq"></span>${b.kind}</span>
        <span class="sr-price">${rangeTxt(b)}</span>
        <span class="${b.kind === 'RES' ? 'muted' : 'teal-text'}">${fmtSigned(b.dist_pct, 2, '%')}</span>
        <span class="sr-dots">${dotsHtml(b.strength)} ${b.code}</span>
        <span class="sr-reasons" title="${b.reasons}">${b.reasons}</span>
      </div>
    `).join('')}
  `;
}

function sliceSingleZoom(data) {
  const z = STATE.stZoom || '1Y';
  const dates = data.dates;
  let start = 0;
  if (z === 'YTD') {
    const yr = dates[dates.length - 1].slice(0, 4);
    const idx = dates.findIndex((d) => d.startsWith(yr));
    start = idx >= 0 ? idx : Math.max(0, dates.length - 200);
  } else {
    const barMap = { '1M': 22, '3M': 64, '6M': 128, '1Y': 253, '3Y': 758, '5Y': 1260, '10Y': 2520 };
    const n = barMap[z] || 253;
    start = Math.max(0, dates.length - n);
  }
  const mas = {};
  Object.entries(data.mas).forEach(([k, arr]) => { mas[k] = arr.slice(start); });
  return {
    dates: dates.slice(start),
    close: data.close.slice(start),
    ohlc: data.ohlc.slice(start),
    mas,
  };
}

function renderSinglePriceChart() {
  const data = STATE.singleData;
  if (!data) return;
  const view = sliceSingleZoom(data);
  const ch = getChart('chartSinglePrice');
  const series = [];

  const bands = STATE.stShowSrBands ? (data.sr_bands || []) : [];
  const markAreas = [];
  const markLines = [];

  bands.forEach((b) => {
    const isRes = b.kind === 'RES';
    const pad = Math.max(0.25, b.mid * 0.0035);
    const yLo = Math.abs(b.high - b.low) < 0.05 ? b.mid - pad : b.low;
    const yHi = Math.abs(b.high - b.low) < 0.05 ? b.mid + pad : b.high;
    const badgeTxt = Math.abs(b.high - b.low) < 0.05
      ? `${b.kind} ${b.mid.toFixed(2)}`
      : `${b.kind} ${b.low.toFixed(2)}–${b.high.toFixed(2)}`;

    markAreas.push([
      {
        yAxis: yLo,
        itemStyle: {
          color: isRes ? 'rgba(220, 53, 69, 0.14)' : 'rgba(32, 182, 148, 0.14)',
          borderColor: isRes ? 'rgba(220, 53, 69, 0.55)' : 'rgba(32, 182, 148, 0.55)',
          borderWidth: 1,
          borderType: 'dashed',
        },
      },
      { yAxis: yHi },
    ]);

    markLines.push({
      yAxis: b.mid,
      lineStyle: {
        color: isRes ? 'rgba(220, 53, 69, 0.65)' : 'rgba(32, 182, 148, 0.65)',
        type: 'dotted',
        width: 1,
      },
      label: {
        show: true,
        position: 'end',
        formatter: badgeTxt,
        backgroundColor: isRes ? '#c93b4b' : '#1b9e82',
        color: '#ffffff',
        fontFamily: FONT_MONO,
        fontSize: 9.5,
        fontWeight: 700,
        padding: [2, 5],
        borderRadius: 2,
      },
    });
  });

  const baseMark = bands.length
    ? {
        markArea: { silent: true, data: markAreas },
        markLine: { silent: true, symbol: 'none', data: markLines },
      }
    : {};

  if (STATE.stCandleMode) {
    series.push({
      name: data.ticker,
      type: 'candlestick',
      data: view.ohlc,
      itemStyle: {
        color: COLORS.teal,
        color0: COLORS.red,
        borderColor: COLORS.teal,
        borderColor0: COLORS.red,
      },
      ...baseMark,
    });
  } else {
    series.push({
      name: data.ticker,
      type: 'line',
      data: view.close,
      showSymbol: false,
      lineStyle: { width: 1.6, color: '#e5e7eb' },
      itemStyle: { color: '#e5e7eb' },
      ...baseMark,
    });
  }

  Object.entries(view.mas).forEach(([p, arr], idx) => {
    if (STATE.stHiddenMas[p]) return;
    const col = maColorFor(p, idx);
    series.push({
      name: `SMA ${p}`,
      type: 'line',
      data: arr,
      showSymbol: false,
      lineStyle: { width: 1.3, color: col },
      itemStyle: { color: col },
    });
  });

  // Include band range in y-axis domain when close enough so overhead resistance / nearby support stays visible
  let yMin = null, yMax = null;
  if (bands.length && !STATE.stLog) {
    const lows = view.ohlc.map((x) => x[2]).filter(Number.isFinite);
    const highs = view.ohlc.map((x) => x[3]).filter(Number.isFinite);
    const bandHighs = bands.map((b) => b.high);
    const bandLows = bands.map((b) => b.low);
    yMin = Math.floor(Math.min(...lows, ...bandLows) * 0.96);
    yMax = Math.ceil(Math.max(...highs, ...bandHighs) * 1.03);
  }

  ch.setOption({
    animation: false,
    grid: baseGrid(32, 16, 52, bands.length ? 132 : 22),
    tooltip: baseTooltip('axis'),
    xAxis: { type: 'category', data: view.dates, axisLabel: { color: COLORS.axis, fontSize: 10 } },
    yAxis: {
      type: STATE.stLog ? 'log' : 'value',
      scale: true,
      min: yMin,
      max: yMax,
      splitLine: { lineStyle: { color: COLORS.grid } },
      axisLabel: { color: COLORS.axis, fontSize: 10 },
    },
    series,
  }, true);
}

/* =========================================================================
   PAGE 1: MARKETS
   ========================================================================= */
async function loadMarketsPage() {
  const data = await apiGet('/api/markets');
  STATE.marketsData = data;
  document.getElementById('marketsMeta').textContent = `As of ${data.as_of} · Source: ${data.source}`;

  const k = data.kpis;
  const quoteCard = (q) => `
    <div class="kpi-card">
      <div class="kpi-label">${q.ticker}</div>
      <div class="kpi-val">$${fmtNum(q.price, 2)} <span class="${clsSigned(q.chg_pct)}" style="font-size:11.5px">${fmtSigned(q.chg_pct, 2, '%')}</span></div>
      <div class="kpi-sub">Reg ${fmtSigned(q.chg, 2)} · AH $${fmtNum(q.ah_price, 2)} (${fmtSigned(q.ah_pct, 2, '%')})</div>
    </div>
  `;
  const ddCard = (d) => `
    <div class="kpi-card">
      <div class="kpi-label">${d.label}</div>
      <div class="kpi-val ${clsSigned(d.drawdown_pct)}">${fmtSigned(d.drawdown_pct, 2, '%')}</div>
      <div class="kpi-sub">${d.trading_days} TRADING DAYS (HIGH ${d.high_date})</div>
    </div>
  `;
  const adCard = (lbl, ad) => `
    <div class="kpi-card">
      <div class="kpi-label">${lbl}</div>
      <div class="kpi-val">${ad.adv} / ${ad.dec} / ${ad.unc}</div>
      <div class="kpi-sub">ADV/DEC RATIO: <strong class="${ad.ratio >= 1 ? 'pos' : 'neg'}">${fmtNum(ad.ratio, 2)}</strong></div>
    </div>
  `;

  document.getElementById('marketsKpiStrip').innerHTML = [
    quoteCard(k.spy),
    quoteCard(k.qqq),
    quoteCard(k.iwm),
    ddCard(k.spx_dd),
    ddCard(k.ndx_dd),
    adCard('SPX ADV / DEC', k.spx_adv_dec),
    adCard('NDX ADV / DEC', k.ndx_adv_dec),
  ].join('');

  renderMarketsIndexCharts();

  const renderMoverTable = (rows) => `
    <table class="term-table">
      <thead><tr><th>TICKER</th><th>SECTOR</th><th>SUB-SECTOR</th><th>PRICE</th><th>% CHG</th></tr></thead>
      <tbody>
        ${rows.map((r) => `
          <tr class="clickable-row" onclick="inspectTicker('${r.ticker}', 'technicals')">
            <td><div class="tkr-cell"><span class="tkr-sym">${r.ticker}</span><span class="tkr-name">${r.name}</span></div></td>
            <td>${r.sector}</td>
            <td class="muted">${r.sub}</td>
            <td>$${fmtNum(r.price, 2)}</td>
            <td class="${clsSigned(r.d1)}">${fmtSigned(r.d1, 2, '%')}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
  document.getElementById('tableGainers').innerHTML = renderMoverTable(data.gainers);
  document.getElementById('tableLosers').innerHTML = renderMoverTable(data.losers);

  // Sector performance table
  document.getElementById('tableSectorPerf').innerHTML = `
    <table class="term-table">
      <thead>
        <tr><th>SECTOR (ETF)</th><th>WT %</th><th>CONTRIB</th><th>1D</th><th>1W</th><th>1M</th><th>3M</th><th>YTD</th><th>1Y</th></tr>
      </thead>
      <tbody>
        ${data.sectors.map((s) => `
          <tr>
            <td><strong>${s.sector}</strong> <span class="muted">(${s.etf})</span></td>
            <td>${fmtNum(s.weight, 1)}%</td>
            <td class="${clsSigned(s.contrib)}">${fmtSigned(s.contrib, 3)}</td>
            <td class="${clsSigned(s.d1)}">${fmtSigned(s.d1, 2, '%')}</td>
            <td class="${clsSigned(s.w1)}">${fmtSigned(s.w1, 2, '%')}</td>
            <td class="${clsSigned(s.m1)}">${fmtSigned(s.m1, 2, '%')}</td>
            <td class="${clsSigned(s.m3)}">${fmtSigned(s.m3, 2, '%')}</td>
            <td class="${clsSigned(s.ytd)}">${fmtSigned(s.ytd, 1, '%')}</td>
            <td class="${clsSigned(s.y1)}">${fmtSigned(s.y1, 1, '%')}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;

  // Sectors 5Y multi-line chart
  const ch5y = getChart('chartSectors5y');
  const s5Series = Object.entries(data.sectors_5y.series).map(([name, vals]) => ({
    name,
    type: 'line',
    data: vals,
    showSymbol: false,
    lineStyle: { width: 1.3 },
  }));
  ch5y.setOption({
    animation: false,
    grid: baseGrid(54, 14, 50, 16),
    tooltip: baseTooltip('axis'),
    legend: { bottom: 0, type: 'scroll', textStyle: { color: '#9ca3af', fontSize: 9.5, fontFamily: FONT_MONO } },
    xAxis: { type: 'category', data: data.sectors_5y.dates, axisLabel: { color: COLORS.axis, fontSize: 9.5 } },
    yAxis: { type: 'value', splitLine: { lineStyle: { color: COLORS.grid } }, axisLabel: { color: COLORS.axis, fontSize: 9.5, formatter: '{value}%' } },
    series: s5Series,
  }, true);

  // Market breadth by sector
  const breadthBg = (v) => {
    if (v >= 65) return 'background: rgba(34, 197, 94, 0.18); color: #4ade80;';
    if (v <= 35) return 'background: rgba(239, 68, 68, 0.18); color: #f87171;';
    return '';
  };
  document.getElementById('tableSectorBreadth').innerHTML = `
    <table class="term-table">
      <thead><tr><th>SECTOR</th><th>N</th><th>% &gt;5D</th><th>% &gt;20D</th><th>% &gt;50D</th><th>% &gt;100D</th><th>% &gt;200D</th></tr></thead>
      <tbody>
        ${data.breadth_by_sector.map((b) => `
          <tr>
            <td>${b.sector}</td>
            <td class="muted">${b.n}</td>
            <td style="${breadthBg(b.gt_5d)}">${fmtNum(b.gt_5d, 1)}%</td>
            <td style="${breadthBg(b.gt_20d)}">${fmtNum(b.gt_20d, 1)}%</td>
            <td style="${breadthBg(b.gt_50d)}">${fmtNum(b.gt_50d, 1)}%</td>
            <td style="${breadthBg(b.gt_100d)}">${fmtNum(b.gt_100d, 1)}%</td>
            <td style="${breadthBg(b.gt_200d)}">${fmtNum(b.gt_200d, 1)}%</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;

  document.getElementById('tableSectorSlopes').innerHTML = `
    <table class="term-table">
      <thead><tr><th>SECTOR</th><th>5D</th><th>20D</th><th>50D</th><th>100D</th><th>200D</th></tr></thead>
      <tbody>
        ${data.ma_slopes.map((s) => `
          <tr>
            <td>${s.sector}</td>
            <td class="${clsSigned(s.s_5d)}">${fmtSigned(s.s_5d, 3, '%')}</td>
            <td class="${clsSigned(s.s_20d)}">${fmtSigned(s.s_20d, 3, '%')}</td>
            <td class="${clsSigned(s.s_50d)}">${fmtSigned(s.s_50d, 3, '%')}</td>
            <td class="${clsSigned(s.s_100d)}">${fmtSigned(s.s_100d, 3, '%')}</td>
            <td class="${clsSigned(s.s_200d)}">${fmtSigned(s.s_200d, 3, '%')}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

function sliceByPeriodBars(dates, arrays, p) {
  const mapBars = { '3M': 63, '6M': 126, 'YTD': 230, '1Y': 252, '3Y': 756, '5Y': 1260 };
  const n = mapBars[p] || 252;
  const start = Math.max(0, dates.length - n);
  return {
    dates: dates.slice(start),
    arrays: arrays.map((a) => a.slice(start)),
  };
}

function renderMarketsIndexCharts() {
  const data = STATE.marketsData;
  if (!data) return;

  const spxSlice = sliceByPeriodBars(data.spx.dates, [data.spx.price, data.spx.pct_above_200], STATE.spxPeriod);
  const ndxSlice = sliceByPeriodBars(data.ndx.dates, [data.ndx.price, data.ndx.pct_above_200], STATE.spxPeriod);

  const drawPrice = (id, dts, vals) => {
    getChart(id).setOption({
      animation: false,
      grid: baseGrid(26, 12, 52, 16),
      tooltip: baseTooltip('axis'),
      xAxis: { type: 'category', data: dts, axisLabel: { color: COLORS.axis, fontSize: 9.5 } },
      yAxis: { type: STATE.spxLog ? 'log' : 'value', scale: true, splitLine: { lineStyle: { color: COLORS.grid } }, axisLabel: { color: COLORS.axis, fontSize: 9.5 } },
      series: [{
        type: 'line',
        data: vals,
        showSymbol: false,
        lineStyle: { color: COLORS.amber, width: 1.5 },
        areaStyle: { color: 'rgba(229, 133, 59, 0.12)' },
      }],
    }, true);
  };

  const drawBreadth = (id, dts, vals) => {
    getChart(id).setOption({
      animation: false,
      grid: baseGrid(26, 12, 46, 16),
      tooltip: baseTooltip('axis'),
      xAxis: { type: 'category', data: dts, axisLabel: { color: COLORS.axis, fontSize: 9.5 } },
      yAxis: { type: 'value', min: 0, max: 100, splitLine: { lineStyle: { color: COLORS.grid } }, axisLabel: { color: COLORS.axis, fontSize: 9.5, formatter: '{value}%' } },
      series: [{
        type: 'line',
        data: vals,
        showSymbol: false,
        lineStyle: { color: COLORS.amber, width: 1.4 },
        markLine: { silent: true, symbol: 'none', lineStyle: { type: 'dashed', color: '#6b7280' }, data: [{ yAxis: 50 }] },
      }],
    }, true);
  };

  drawPrice('chartSpyPrice', spxSlice.dates, spxSlice.arrays[0]);
  drawBreadth('chartSpxBreadth200', spxSlice.dates, spxSlice.arrays[1]);
  drawPrice('chartQqqPrice', ndxSlice.dates, ndxSlice.arrays[0]);
  drawBreadth('chartNdxBreadth200', ndxSlice.dates, ndxSlice.arrays[1]);
}

/* =========================================================================
   PAGE 2: HEAT MAPS (S&P 500 TREEMAP)
   ========================================================================= */
async function loadHeatmapPage() {
  if (!STATE.heatmapData) {
    STATE.heatmapData = await apiGet('/api/heatmap');
  }
  renderHeatmapChart();
}

function heatColor(ret, horizon) {
  const scale = horizon === 'd1' ? 3.5 : horizon === 'w1' ? 7 : horizon === 'm1' ? 14 : 35;
  const r = Math.max(-1, Math.min(1, (ret || 0) / scale));
  if (r >= 0) {
    const g = Math.round(55 + r * 135);
    return `rgb(18, ${g}, 58)`;
  }
  const rd = Math.round(65 + Math.abs(r) * 145);
  return `rgb(${rd}, 24, 30)`;
}

function renderHeatmapChart() {
  const data = STATE.heatmapData;
  if (!data) return;
  const h = STATE.heatmapHorizon;
  const treeNodes = data.sectors.map((sec) => ({
    name: sec.name,
    children: sec.children.map((c) => ({
      name: `${c.ticker}\n${fmtSigned(c[h], 1, '%')}`,
      value: c.weight,
      raw: c,
      itemStyle: { color: heatColor(c[h], h), borderColor: '#090b0e', borderWidth: 1 },
    })),
  }));

  const ch = getChart('chartHeatmap');
  ch.setOption({
    animation: false,
    tooltip: {
      backgroundColor: 'rgba(8, 10, 14, 0.96)',
      borderColor: COLORS.amber,
      textStyle: { color: '#e6e9ef', fontFamily: FONT_MONO, fontSize: 11 },
      formatter: (info) => {
        const c = info.data && info.data.raw;
        if (!c) return `<strong>${info.name}</strong>`;
        return [
          `<strong>${c.name} (${c.ticker})</strong>`,
          `Sector: ${c.sector} · Weight: ${c.weight}%`,
          `Price: $${fmtNum(c.price, 2)}`,
          `1D: ${fmtSigned(c.d1, 2, '%')} | 1W: ${fmtSigned(c.w1, 2, '%')} | 1M: ${fmtSigned(c.m1, 2, '%')}`,
          `3M: ${fmtSigned(c.m3, 1, '%')} | YTD: ${fmtSigned(c.ytd, 1, '%')} | 1Y: ${fmtSigned(c.y1, 1, '%')}`,
        ].join('<br/>');
      },
    },
    series: [{
      type: 'treemap',
      roam: false,
      nodeClick: false,
      breadcrumb: { show: false },
      upperLabel: {
        show: true,
        height: 20,
        backgroundColor: '#101319',
        color: COLORS.amber,
        fontFamily: FONT_MONO,
        fontSize: 10,
        fontWeight: 700,
      },
      label: {
        show: true,
        fontFamily: FONT_MONO,
        fontSize: 10,
        fontWeight: 700,
        color: '#f3f4f6',
        overflow: 'truncate',
      },
      levels: [
        { itemStyle: { borderColor: '#07080a', borderWidth: 3, gapWidth: 3 } },
        { itemStyle: { borderColor: '#1b1f27', borderWidth: 1, gapWidth: 1 } },
      ],
      data: treeNodes,
    }],
  }, true);

  ch.off('click');
  ch.on('click', (params) => {
    if (params.data && params.data.raw) {
      inspectTicker(params.data.raw.ticker, 'technicals');
    }
  });
}

/* =========================================================================
   PAGE 3: SECTOR ROTATION (4-QUADRANT RRG + RS vs SPX)
   ========================================================================= */
async function loadRotationPage() {
  const level = document.getElementById('rotLevel').value;
  const weighting = document.getElementById('rotWeighting').value;
  const lookback = document.getElementById('rotLookback').value;
  STATE.rotationData = await apiGet(`/api/rotation?level=${encodeURIComponent(level)}&weighting=${encodeURIComponent(weighting)}&lookback=${encodeURIComponent(lookback)}`);
  STATE.rotHighlight = null;
  renderRotationAll();
}

function renderRotationAll() {
  const data = STATE.rotationData;
  if (!data) return;
  document.getElementById('rotationMeta').textContent = `AS OF ${data.as_of} · ${data.group_count} groups · ${data.weighting} · ${data.lookback} window`;
  document.getElementById('rrgSubtitle').textContent = `RELATIVE ROTATION GRAPH (${data.level} · ${data.group_count} groups · ${data.weighting} · ${data.lookback} path)`;

  const showTails = document.getElementById('rotPathMode').value === 'Tails';
  const quadColor = { LEADING: '#22c55e', WEAKENING: '#f59e0b', LAGGING: '#ef4444', IMPROVING: '#3b82f6' };

  const rrgSeries = [];
  // Subtle quadrant background shading via markArea on invisible anchor series
  rrgSeries.push({
    type: 'scatter',
    data: [],
    markLine: {
      silent: true,
      symbol: 'none',
      lineStyle: { color: '#4b5563', type: 'dashed', width: 1 },
      data: [{ xAxis: 100 }, { yAxis: 100 }],
    },
    markArea: {
      silent: true,
      data: [
        [{ name: 'LEADING', xAxis: 100, yAxis: 100, itemStyle: { color: 'rgba(34,197,94,0.05)' }, label: { color: '#22c55e', position: 'insideTopRight', fontFamily: FONT_MONO, fontSize: 10 } }, { xAxis: 112, yAxis: 112 }],
        [{ name: 'WEAKENING', xAxis: 100, yAxis: 88, itemStyle: { color: 'rgba(245,158,11,0.05)' }, label: { color: '#f59e0b', position: 'insideBottomRight', fontFamily: FONT_MONO, fontSize: 10 } }, { xAxis: 112, yAxis: 100 }],
        [{ name: 'LAGGING', xAxis: 88, yAxis: 88, itemStyle: { color: 'rgba(239,68,68,0.05)' }, label: { color: '#ef4444', position: 'insideBottomLeft', fontFamily: FONT_MONO, fontSize: 10 } }, { xAxis: 100, yAxis: 100 }],
        [{ name: 'IMPROVING', xAxis: 88, yAxis: 100, itemStyle: { color: 'rgba(59,130,246,0.05)' }, label: { color: '#3b82f6', position: 'insideTopLeft', fontFamily: FONT_MONO, fontSize: 10 } }, { xAxis: 100, yAxis: 112 }],
      ],
    },
  });

  data.groups.forEach((g) => {
    const col = quadColor[g.quadrant] || COLORS.amber;
    const isDimmed = STATE.rotHighlight && STATE.rotHighlight !== g.name;
    const opacity = isDimmed ? 0.16 : 0.95;
    const width = STATE.rotHighlight === g.name ? 3.2 : 1.6;
    const pts = g.trail.map((p) => [p.x, p.y]);

    if (showTails && pts.length > 1) {
      rrgSeries.push({
        name: g.name,
        type: 'line',
        data: pts,
        showSymbol: true,
        symbol: 'circle',
        symbolSize: 4,
        lineStyle: { color: col, width, opacity },
        itemStyle: { color: col, opacity },
      });
    }
    const head = pts[pts.length - 1];
    rrgSeries.push({
      name: g.name,
      type: 'scatter',
      data: [[head[0], head[1], g.etf, g.name, g.quadrant]],
      symbol: 'triangle',
      symbolSize: STATE.rotHighlight === g.name ? 14 : 10,
      itemStyle: { color: col, opacity },
      label: {
        show: !isDimmed,
        formatter: () => g.etf,
        position: 'right',
        color: '#e5e7eb',
        fontFamily: FONT_MONO,
        fontSize: 10,
      },
      labelLayout: { hideOverlap: true },
    });
  });

  getChart('chartRRG').setOption({
    animation: false,
    grid: baseGrid(38, 18, 48, 26),
    tooltip: {
      ...baseTooltip('item'),
      formatter: (p) => `<strong>${p.seriesName}</strong><br/>RS-Ratio: ${p.value[0]}<br/>RS-Momentum: ${p.value[1]}`,
    },
    xAxis: {
      name: 'RS-Ratio',
      nameLocation: 'middle',
      nameGap: 24,
      nameTextStyle: { color: COLORS.axis, fontFamily: FONT_MONO, fontSize: 10 },
      type: 'value',
      min: 93,
      max: 107,
      splitLine: { lineStyle: { color: COLORS.grid } },
      axisLabel: { color: COLORS.axis, fontSize: 10 },
    },
    yAxis: {
      name: 'RS-Momentum',
      nameLocation: 'middle',
      nameGap: 34,
      nameTextStyle: { color: COLORS.axis, fontFamily: FONT_MONO, fontSize: 10 },
      type: 'value',
      min: 93,
      max: 107,
      splitLine: { lineStyle: { color: COLORS.grid } },
      axisLabel: { color: COLORS.axis, fontSize: 10 },
    },
    series: rrgSeries,
  }, true);

  // Relative Strength vs SPX line chart
  const rsSeries = Object.entries(data.rs_vs_spx.series).map(([name, vals]) => ({
    name,
    type: 'line',
    data: vals,
    showSymbol: false,
    lineStyle: { width: 1.6 },
  }));
  rsSeries.push({
    name: 'S&P 500 (=100)',
    type: 'line',
    data: data.rs_vs_spx.dates.map(() => 100),
    showSymbol: false,
    lineStyle: { type: 'dashed', color: '#6b7280', width: 1.2 },
  });

  getChart('chartRsVsSpx').setOption({
    animation: false,
    grid: baseGrid(50, 18, 48, 18),
    tooltip: baseTooltip('axis'),
    legend: { bottom: 0, type: 'scroll', textStyle: { color: '#9ca3af', fontSize: 9.5, fontFamily: FONT_MONO } },
    xAxis: { type: 'category', data: data.rs_vs_spx.dates, axisLabel: { color: COLORS.axis, fontSize: 9.5 } },
    yAxis: { type: 'value', scale: true, splitLine: { lineStyle: { color: COLORS.grid } }, axisLabel: { color: COLORS.axis, fontSize: 9.5 } },
    series: rsSeries,
  }, true);

  // Strongest / Weakest summary panels
  const cardList = (title, arr, cls) => `
    <div class="panel">
      <div class="panel-title ${cls}">${title}</div>
      ${arr.map((g) => `
        <div style="display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid #161920;">
          <span><strong>${g.name}</strong> <span class="muted">(${g.etf})</span></span>
          <span>RS ${fmtNum(g.rs_ratio, 2)} · Mom ${fmtNum(g.rs_momentum, 2)} · <strong class="${clsSigned(g.rel_return_pct)}">${fmtSigned(g.rel_return_pct, 2, '%')}</strong></span>
        </div>
      `).join('')}
    </div>
  `;
  document.getElementById('rotSummaryCards').innerHTML =
    cardList('STRONGEST vs SPX', data.strongest, 'pos') +
    cardList('WEAKEST vs SPX', data.weakest, 'neg');

  // Ranking table
  document.getElementById('tableRotationRank').innerHTML = `
    <table class="term-table">
      <thead>
        <tr><th>GICS GROUP</th><th>PROXY ETF</th><th>WEIGHT %</th><th>QUADRANT</th><th>RS-RATIO</th><th>RS-MOMENTUM</th><th>REL vs SPX (${data.lookback})</th></tr>
      </thead>
      <tbody>
        ${data.groups.map((g) => `
          <tr class="clickable-row ${STATE.rotHighlight === g.name ? 'target-highlight' : ''}" data-gname="${g.name}">
            <td><strong>${g.name}</strong></td>
            <td class="muted">${g.etf}</td>
            <td>${fmtNum(g.weight, 1)}%</td>
            <td><span class="quad-badge quad-${g.quadrant}">${g.quadrant}</span></td>
            <td>${fmtNum(g.rs_ratio, 2)}</td>
            <td>${fmtNum(g.rs_momentum, 2)}</td>
            <td class="${clsSigned(g.rel_return_pct)}">${fmtSigned(g.rel_return_pct, 2, '%')}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;

  document.querySelectorAll('#tableRotationRank tr.clickable-row').forEach((tr) => {
    tr.addEventListener('click', () => {
      const gname = tr.dataset.gname;
      STATE.rotHighlight = STATE.rotHighlight === gname ? null : gname;
      renderRotationAll();
    });
  });
}

/* =========================================================================
   PAGE 5: FIXED INCOME
   ========================================================================= */
async function loadFixedIncomePage() {
  const data = await apiGet('/api/fixed-income');
  const yc = data.yield_curve;

  getChart('chartYieldCurve').setOption({
    animation: false,
    grid: baseGrid(38, 16, 48, 18),
    tooltip: baseTooltip('axis'),
    legend: { bottom: 0, textStyle: { color: '#9ca3af', fontSize: 10, fontFamily: FONT_MONO } },
    xAxis: { type: 'category', data: yc.tenors, axisLabel: { color: COLORS.axis, fontSize: 10 } },
    yAxis: { type: 'value', scale: true, splitLine: { lineStyle: { color: COLORS.grid } }, axisLabel: { color: COLORS.axis, fontSize: 10, formatter: '{value}%' } },
    series: [
      { name: 'Latest Published', type: 'line', data: yc.latest, lineStyle: { color: COLORS.amber, width: 2.2 }, itemStyle: { color: COLORS.amber } },
      { name: '1 Week Ago', type: 'line', data: yc.w1_ago, lineStyle: { color: COLORS.blue, width: 1.5 }, itemStyle: { color: COLORS.blue } },
      { name: '1 Month Ago', type: 'line', data: yc.m1_ago, lineStyle: { color: '#cbd5e1', width: 1.3, type: 'dashed' }, itemStyle: { color: '#cbd5e1' } },
      { name: 'Start of Year', type: 'line', data: yc.start_of_year, lineStyle: { color: COLORS.green, width: 1.4 }, itemStyle: { color: COLORS.green } },
    ],
  }, true);

  document.getElementById('tableTreasuryYields').innerHTML = `
    <table class="term-table">
      <thead><tr><th>MATURITY</th><th>LATEST %</th><th>1D (BPS)</th><th>1W (BPS)</th><th>1M (BPS)</th><th>YTD (BPS)</th></tr></thead>
      <tbody>
        ${data.yield_table.map((r) => `
          <tr>
            <td><strong>${r.maturity}</strong></td>
            <td class="amber-text"><strong>${fmtNum(r.latest, 2)}%</strong></td>
            <td class="${clsSigned(r.d1_bps)}">${fmtSigned(r.d1_bps, 1)}</td>
            <td class="${clsSigned(r.w1_bps)}">${fmtSigned(r.w1_bps, 1)}</td>
            <td class="${clsSigned(r.m1_bps)}">${fmtSigned(r.m1_bps, 1)}</td>
            <td class="${clsSigned(r.ytd_bps)}">${fmtSigned(r.ytd_bps, 1)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;

  const h = data.history;
  getChart('chartCurveSlopes').setOption({
    animation: false,
    grid: baseGrid(36, 14, 48, 18),
    tooltip: baseTooltip('axis'),
    legend: { bottom: 0, textStyle: { color: '#9ca3af', fontSize: 10, fontFamily: FONT_MONO } },
    xAxis: { type: 'category', data: h.dates, axisLabel: { color: COLORS.axis, fontSize: 9.5 } },
    yAxis: { type: 'value', splitLine: { lineStyle: { color: COLORS.grid } }, axisLabel: { color: COLORS.axis, fontSize: 9.5, formatter: '{value}%' } },
    series: [
      { name: '2s10s (10Y - 2Y)', type: 'line', data: h.s_2s10s, showSymbol: false, lineStyle: { color: COLORS.blue, width: 1.6 }, markLine: { silent: true, symbol: 'none', lineStyle: { type: 'dashed', color: '#6b7280' }, data: [{ yAxis: 0 }] } },
      { name: '3m10s (10Y - 3M)', type: 'line', data: h.s_3m10s, showSymbol: false, lineStyle: { color: COLORS.amber, width: 1.6 } },
    ],
  }, true);

  const oasColors = { 'BBB (IG)': COLORS.blue, 'BB': COLORS.green, 'B': COLORS.amber, 'CCC & lower': COLORS.red, 'HY aggregate': '#9ca3af' };
  getChart('chartCreditSpreads').setOption({
    animation: false,
    grid: baseGrid(36, 14, 48, 18),
    tooltip: baseTooltip('axis'),
    legend: { bottom: 0, textStyle: { color: '#9ca3af', fontSize: 9.5, fontFamily: FONT_MONO } },
    xAxis: { type: 'category', data: h.dates, axisLabel: { color: COLORS.axis, fontSize: 9.5 } },
    yAxis: { type: 'value', scale: true, splitLine: { lineStyle: { color: COLORS.grid } }, axisLabel: { color: COLORS.axis, fontSize: 9.5, formatter: '{value}%' } },
    series: Object.entries(h.oas).map(([k, arr]) => ({
      name: k, type: 'line', data: arr, showSymbol: false, lineStyle: { width: 1.4, color: oasColors[k] }, itemStyle: { color: oasColors[k] },
    })),
  }, true);

  getChart('chartCorpYields').setOption({
    animation: false,
    grid: baseGrid(36, 14, 48, 18),
    tooltip: baseTooltip('axis'),
    legend: { bottom: 0, textStyle: { color: '#9ca3af', fontSize: 10, fontFamily: FONT_MONO } },
    xAxis: { type: 'category', data: h.dates, axisLabel: { color: COLORS.axis, fontSize: 9.5 } },
    yAxis: { type: 'value', scale: true, splitLine: { lineStyle: { color: COLORS.grid } }, axisLabel: { color: COLORS.axis, fontSize: 9.5, formatter: '{value}%' } },
    series: [
      { name: 'HY Corporate Yield', type: 'line', data: h.corp_yields['HY Corporate Yield'], showSymbol: false, lineStyle: { color: COLORS.amber, width: 1.6 } },
      { name: 'IG Corporate Yield', type: 'line', data: h.corp_yields['IG Corporate Yield'], showSymbol: false, lineStyle: { color: COLORS.blue, width: 1.6 } },
    ],
  }, true);

  getChart('chartRealYields').setOption({
    animation: false,
    grid: baseGrid(36, 14, 48, 18),
    tooltip: baseTooltip('axis'),
    legend: { bottom: 0, textStyle: { color: '#9ca3af', fontSize: 10, fontFamily: FONT_MONO } },
    xAxis: { type: 'category', data: h.dates, axisLabel: { color: COLORS.axis, fontSize: 9.5 } },
    yAxis: { type: 'value', scale: true, splitLine: { lineStyle: { color: COLORS.grid } }, axisLabel: { color: COLORS.axis, fontSize: 9.5, formatter: '{value}%' } },
    series: [
      { name: '10Y TIPS Real Yield', type: 'line', data: h.real_inflation['10Y TIPS Real Yield'], showSymbol: false, lineStyle: { color: COLORS.cyan, width: 1.6 } },
      { name: '10Y Breakeven Inflation', type: 'line', data: h.real_inflation['10Y Breakeven Inflation'], showSymbol: false, lineStyle: { color: COLORS.amber, width: 1.6 } },
    ],
  }, true);
}

/* =========================================================================
   PAGE 6: MACRO
   ========================================================================= */
function renderMacroHeatTable(months, rows) {
  const cellStyle = (val, row) => {
    if (val === null || val === undefined) return 'color:#4b5563;';
    const diff = (val - row.center) * row.polarity;
    if (diff > 0) {
      const alpha = Math.min(0.28, 0.06 + Math.abs(diff) * 0.05);
      return `background: rgba(59, 130, 246, ${alpha.toFixed(2)}); color: #e5e7eb;`;
    }
    if (diff < 0) {
      const alpha = Math.min(0.28, 0.06 + Math.abs(diff) * 0.05);
      return `background: rgba(239, 68, 68, ${alpha.toFixed(2)}); color: #fca5a5;`;
    }
    return '';
  };

  return `
    <table class="term-table">
      <thead>
        <tr>
          <th>METRIC</th>
          <th>UNIT</th>
          ${months.map((m) => `<th>${m}</th>`).join('')}
        </tr>
      </thead>
      <tbody>
        ${rows.map((r) => `
          <tr>
            <td><strong>${r.metric}</strong></td>
            <td class="muted">${r.unit}</td>
            ${r.values.map((v) => `<td style="${cellStyle(v, r)}">${v === null ? '—' : v}</td>`).join('')}
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

async function loadMacroPage() {
  const data = await apiGet('/api/macro');

  document.getElementById('tableMacroGrowth').innerHTML = renderMacroHeatTable(data.months, data.growth);
  document.getElementById('tableMacroLabor').innerHTML = renderMacroHeatTable(data.months, data.labor);
  document.getElementById('tableMacroInflation').innerHTML = renderMacroHeatTable(data.months, data.inflation);

  const fed = data.fed;
  document.getElementById('fedKpiInline').innerHTML = `
    <span>Current Target: <strong class="amber-text">${fed.current_target}</strong></span>
    <span>EFFR: <strong>${fed.effr}%</strong></span>
    <span>SOFR: <strong>${fed.sofr}%</strong></span>
    <span class="muted">AS OF ${fed.as_of}</span>
  `;

  const hLabels = fed.horizons.map((h) => h.horizon);
  const p25 = fed.horizons.map((h) => h.p25);
  const bandSpan = fed.horizons.map((h) => Number((h.p75 - h.p25).toFixed(2)));
  const implied = fed.horizons.map((h) => h.implied);

  getChart('chartFedPath').setOption({
    animation: false,
    grid: baseGrid(34, 16, 48, 18),
    tooltip: baseTooltip('axis'),
    xAxis: { type: 'category', data: hLabels, axisLabel: { color: COLORS.axis, fontSize: 10 } },
    yAxis: { type: 'value', min: 2.8, max: 4.8, splitLine: { lineStyle: { color: COLORS.grid } }, axisLabel: { color: COLORS.axis, fontSize: 10, formatter: '{value}%' } },
    series: [
      { name: '25th Pct', type: 'line', data: p25, stack: 'band', symbol: 'none', lineStyle: { opacity: 0 } },
      { name: '25th–75th Band', type: 'line', data: bandSpan, stack: 'band', symbol: 'none', lineStyle: { opacity: 0 }, areaStyle: { color: 'rgba(59, 130, 246, 0.20)' } },
      {
        name: 'Implied Mean Rate',
        type: 'line',
        data: implied,
        lineStyle: { color: COLORS.blue, width: 2.2 },
        itemStyle: { color: COLORS.blue },
        markLine: { silent: true, symbol: 'none', lineStyle: { type: 'dashed', color: COLORS.amber }, data: [{ yAxis: fed.current_mid }] },
      },
    ],
  }, true);

  document.getElementById('tableFedHorizons').innerHTML = `
    <table class="term-table">
      <thead><tr><th>HORIZON</th><th>IMPLIED %</th><th>VS NOW</th><th>CUT %</th><th>HOLD %</th><th>HIKE %</th></tr></thead>
      <tbody>
        ${fed.horizons.map((h) => `
          <tr>
            <td><strong>${h.horizon}</strong></td>
            <td class="amber-text"><strong>${fmtNum(h.implied, 2)}%</strong></td>
            <td class="${clsSigned(h.vs_now_bps)}">${fmtSigned(h.vs_now_bps, 0, ' bp')} (${fmtSigned(h.moves_25bp, 1)}x)</td>
            <td class="teal-text">${fmtNum(h.cut_pct, 0)}%</td>
            <td>${fmtNum(h.hold_pct, 0)}%</td>
            <td class="neg">${fmtNum(h.hike_pct, 0)}%</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;

  const st = data.stress;
  const stressChart = (id, name, arr, col) => {
    getChart(id).setOption({
      animation: false,
      grid: baseGrid(28, 14, 48, 18),
      tooltip: baseTooltip('axis'),
      xAxis: { type: 'category', data: st.dates, axisLabel: { color: COLORS.axis, fontSize: 9.5 } },
      yAxis: { type: 'value', splitLine: { lineStyle: { color: COLORS.grid } }, axisLabel: { color: COLORS.axis, fontSize: 9.5 } },
      series: [{
        name,
        type: 'line',
        data: arr,
        showSymbol: false,
        lineStyle: { color: col, width: 1.6 },
        areaStyle: { color: 'rgba(229, 133, 59, 0.08)' },
        markLine: { silent: true, symbol: 'none', lineStyle: { type: 'dashed', color: '#6b7280' }, data: [{ yAxis: 0 }] },
      }],
    }, true);
  };
  stressChart('chartNfci', 'Chicago Fed NFCI', st.nfci, COLORS.blue);
  stressChart('chartOfr', 'OFR Financial Stress Index', st.ofr, COLORS.amber);
}

/* =========================================================================
   PAGES 7 & 8: VALUATION & QUALITY + FINANCIALS
   ========================================================================= */
async function loadFundamentalsPages(ticker) {
  const sym = (ticker || STATE.activeTicker || 'NVDA').trim().toUpperCase();
  syncGlobalTicker(sym);

  const data = await apiGet(`/api/fundamentals/${encodeURIComponent(sym)}`);
  STATE.fundamentalsData = data;

  // Page 7 header & tiles
  document.getElementById('vqHeadline').textContent = `${data.ticker} · $${fmtNum(data.price, 2)}`;
  document.getElementById('vqMeta').textContent = `${data.name} · ${data.industry} · As of ${data.as_of}`;

  document.getElementById('vqValuationTiles').innerHTML = data.valuation.map((t) => `
    <div class="metric-tile">
      <div class="m-lbl">${t.label}</div>
      <div class="m-val">${t.value}</div>
    </div>
  `).join('');

  document.getElementById('vqQualityTiles').innerHTML = data.quality.map((t) => {
    const arrow = t.delta > 0 ? '▲' : t.delta < 0 ? '▼' : '•';
    const dCls = t.delta > 0 ? 'pos' : t.delta < 0 ? 'neg' : 'muted';
    const dTxt = t.delta !== 0 ? `${arrow} ${fmtSigned(t.delta, 1, 'pp')} YoY` : 'Stable';
    return `
      <div class="metric-tile teal">
        <div class="m-lbl">${t.label}</div>
        <div class="m-val">${t.value}</div>
        <div class="m-delta ${dCls}">${dTxt}</div>
      </div>
    `;
  }).join('');

  renderFundamentalTrendCharts();
  renderFinancialsTables();
}

function renderFundamentalTrendCharts() {
  const data = STATE.fundamentalsData;
  if (!data) return;
  const tr = data.trends[STATE.vqFreq] || data.trends.annual;

  // 1. Revenue & Growth
  getChart('chartVqRev').setOption({
    animation: false,
    grid: baseGrid(32, 18, 48, 46),
    tooltip: baseTooltip('axis'),
    xAxis: { type: 'category', data: tr.labels, axisLabel: { color: COLORS.axis, fontSize: 10 } },
    yAxis: [
      { type: 'value', splitLine: { lineStyle: { color: COLORS.grid } }, axisLabel: { color: COLORS.axis, fontSize: 9.5, formatter: '${value}B' } },
      { type: 'value', splitLine: { show: false }, axisLabel: { color: COLORS.amber, fontSize: 9.5, formatter: '{value}%' } },
    ],
    series: [
      { name: 'Revenue ($B)', type: 'bar', data: tr.revenue_b, barMaxWidth: 28, itemStyle: { color: COLORS.blue } },
      { name: 'Growth YoY %', type: 'line', yAxisIndex: 1, data: tr.rev_growth, lineStyle: { color: COLORS.amber, width: 2 }, itemStyle: { color: COLORS.amber } },
    ],
  }, true);

  // 2. Margins
  getChart('chartVqMargins').setOption({
    animation: false,
    grid: baseGrid(36, 18, 48, 18),
    tooltip: baseTooltip('axis'),
    legend: { bottom: 0, textStyle: { color: '#9ca3af', fontSize: 9.5, fontFamily: FONT_MONO } },
    xAxis: { type: 'category', data: tr.labels, axisLabel: { color: COLORS.axis, fontSize: 10 } },
    yAxis: { type: 'value', splitLine: { lineStyle: { color: COLORS.grid } }, axisLabel: { color: COLORS.axis, fontSize: 9.5, formatter: '{value}%' } },
    series: [
      { name: 'Gross %', type: 'line', data: tr.gross_m, lineStyle: { color: COLORS.purple, width: 1.8 }, itemStyle: { color: COLORS.purple } },
      { name: 'Operating %', type: 'line', data: tr.oper_m, lineStyle: { color: COLORS.blue, width: 1.8 }, itemStyle: { color: COLORS.blue } },
      { name: 'Net %', type: 'line', data: tr.net_m, lineStyle: { color: COLORS.cyan, width: 1.8 }, itemStyle: { color: COLORS.cyan } },
    ],
  }, true);

  // 3. Net Income & EPS
  getChart('chartVqNi').setOption({
    animation: false,
    grid: baseGrid(32, 18, 48, 46),
    tooltip: baseTooltip('axis'),
    xAxis: { type: 'category', data: tr.labels, axisLabel: { color: COLORS.axis, fontSize: 10 } },
    yAxis: [
      { type: 'value', splitLine: { lineStyle: { color: COLORS.grid } }, axisLabel: { color: COLORS.axis, fontSize: 9.5, formatter: '${value}B' } },
      { type: 'value', splitLine: { show: false }, axisLabel: { color: COLORS.cyan, fontSize: 9.5, formatter: '${value}' } },
    ],
    series: [
      { name: 'Net Income ($B)', type: 'bar', data: tr.net_income_b, barMaxWidth: 28, itemStyle: { color: '#2563eb' } },
      { name: 'Diluted EPS ($)', type: 'line', yAxisIndex: 1, data: tr.eps, lineStyle: { color: COLORS.cyan, width: 2 }, itemStyle: { color: COLORS.cyan } },
    ],
  }, true);

  // 4. FCF & FCF Margin
  getChart('chartVqFcf').setOption({
    animation: false,
    grid: baseGrid(32, 18, 48, 46),
    tooltip: baseTooltip('axis'),
    xAxis: { type: 'category', data: tr.labels, axisLabel: { color: COLORS.axis, fontSize: 10 } },
    yAxis: [
      { type: 'value', splitLine: { lineStyle: { color: COLORS.grid } }, axisLabel: { color: COLORS.axis, fontSize: 9.5, formatter: '${value}B' } },
      { type: 'value', splitLine: { show: false }, axisLabel: { color: COLORS.amber, fontSize: 9.5, formatter: '{value}%' } },
    ],
    series: [
      { name: 'Free Cash Flow ($B)', type: 'bar', data: tr.fcf_b, barMaxWidth: 28, itemStyle: { color: COLORS.teal } },
      { name: 'FCF Margin %', type: 'line', yAxisIndex: 1, data: tr.fcf_m, lineStyle: { color: COLORS.amber, width: 2 }, itemStyle: { color: COLORS.amber } },
    ],
  }, true);
}

function renderFinancialsTables() {
  const data = STATE.fundamentalsData;
  if (!data) return;
  document.getElementById('finHeadline').textContent = `${data.ticker} — ${data.name} ($ in millions)`;

  const fin = data.financials;
  const colsHead = fin.columns.map((c) => `<th>${c}</th>`).join('');

  const buildStmt = (rows) => `
    <table class="term-table">
      <thead><tr><th>LINE ITEM</th>${colsHead}</tr></thead>
      <tbody>
        ${rows.map((r) => `
          <tr>
            <td>${r.bold ? `<strong>${r.item}</strong>` : r.item}</td>
            ${r.values.map((v, i) => {
              const valStr = r.is_eps ? `$${Number(v).toFixed(2)}` : Number(v).toLocaleString();
              const yoyVal = r.yoy ? r.yoy[i] : null;
              const yoyHtml = (yoyVal !== null && yoyVal !== undefined)
                ? `<span class="yoy-sub ${clsSigned(yoyVal)}">${fmtSigned(yoyVal, 1, '%')}</span>`
                : '';
              return `<td>${r.bold ? `<strong>${valStr}</strong>` : valStr}${yoyHtml}</td>`;
            }).join('')}
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;

  document.getElementById('tableIncomeStmt').innerHTML = buildStmt(fin.income_statement);
  document.getElementById('tableBalanceSheet').innerHTML = buildStmt(fin.balance_sheet);
  document.getElementById('tableCashFlow').innerHTML = buildStmt(fin.cash_flow);

  document.getElementById('tableMarginsGrowth').innerHTML = `
    <table class="term-table">
      <thead><tr><th>RATIO / GROWTH</th>${colsHead}</tr></thead>
      <tbody>
        ${fin.margins_growth.map((r) => `
          <tr>
            <td>${r.item}</td>
            ${r.values.map((v) => `<td class="${r.item.includes('growth') ? clsSigned(v) : ''}">${v === null || v === undefined ? '—' : fmtNum(v, 1, '%')}</td>`).join('')}
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

/* =========================================================================
   PAGE 9: REL VALUE · <TICKER> (MATCHES SCREENSHOT 2 PIXEL-FOR-PIXEL)
   ========================================================================= */
async function loadRelValuePage(ticker) {
  const sym = (ticker || document.getElementById('rvTicker').value || STATE.activeTicker || 'NVDA').trim().toUpperCase();
  syncGlobalTicker(sym);
  const group = document.getElementById('rvGroup').value || 'GICS ind';

  STATE.peersData = await apiGet(`/api/peers/${encodeURIComponent(sym)}?group=${encodeURIComponent(group)}`);
  STATE.peerSort = { key: null, asc: false };
  renderPeerComparablesTable();
}

function renderPeerComparablesTable() {
  const data = STATE.peersData;
  if (!data) return;

  document.getElementById('rvCountNote').textContent = `${data.ticker} · ${data.peer_count} peers`;
  document.getElementById('rvSummaryLine').innerHTML =
    `<strong>${data.ticker} &mdash; ${data.target_name}</strong> &middot; <span class="amber-text">${data.industry}</span> (${data.peer_count} peers &middot; ${data.peer_group_mode} &middot; as of ${data.as_of})`;

  let rows = [...data.rows];
  if (STATE.peerSort.key) {
    const k = STATE.peerSort.key;
    const dir = STATE.peerSort.asc ? 1 : -1;
    const target = rows.find((r) => r.is_target);
    const others = rows.filter((r) => !r.is_target);
    others.sort((a, b) => {
      const va = a[k] === null || a[k] === undefined ? -Infinity : a[k];
      const vb = b[k] === null || b[k] === undefined ? -Infinity : b[k];
      return (va - vb) * dir;
    });
    rows = target ? [target, ...others] : others;
  }

  const cols = [
    { key: 'mkt_cap', label: 'MKT CAP', pct: false },
    { key: 'pe', label: 'P/E', pct: false },
    { key: 'ev_ebitda', label: 'EV/EBITDA', pct: false },
    { key: 'ev_sales', label: 'EV/SALES', pct: false },
    { key: 'ps', label: 'P/S', pct: false },
    { key: 'pb', label: 'P/B', pct: false },
    { key: 'gross', label: 'GROSS%', pct: true },
    { key: 'oper', label: 'OPER%', pct: true },
    { key: 'net', label: 'NET%', pct: true },
    { key: 'roe', label: 'ROE%', pct: true },
    { key: 'roic', label: 'ROIC%', pct: true },
    { key: 'rev_gr', label: 'REV GR%', pct: true },
  ];

  const m = data.median;
  const fmtCell = (val, pct) => {
    if (val === null || val === undefined) return '—';
    return pct ? `${Number(val).toFixed(1)}%` : Number(val).toFixed(1);
  };

  document.getElementById('tablePeerComparables').innerHTML = `
    <table class="term-table">
      <thead>
        <tr>
          <th>TICKER</th>
          ${cols.map((c) => `<th class="sortable" data-sort="${c.key}">${c.label}${STATE.peerSort.key === c.key ? (STATE.peerSort.asc ? ' ▲' : ' ▼') : ''}</th>`).join('')}
        </tr>
      </thead>
      <tbody>
        ${rows.map((r) => `
          <tr class="clickable-row ${r.is_target ? 'target-highlight' : ''}" data-sym="${r.ticker}">
            <td>
              <div class="tkr-cell">
                <span class="tkr-sym">${r.ticker}</span>
                <span class="tkr-name">${r.name}</span>
              </div>
            </td>
            <td>${r.mkt_cap_fmt}</td>
            <td>${fmtCell(r.pe, false)}</td>
            <td>${fmtCell(r.ev_ebitda, false)}</td>
            <td>${fmtCell(r.ev_sales, false)}</td>
            <td>${fmtCell(r.ps, false)}</td>
            <td>${fmtCell(r.pb, false)}</td>
            <td>${fmtCell(r.gross, true)}</td>
            <td>${fmtCell(r.oper, true)}</td>
            <td class="${r.net < 0 ? 'neg' : ''}">${fmtCell(r.net, true)}</td>
            <td class="${r.roe < 0 ? 'neg' : ''}">${fmtCell(r.roe, true)}</td>
            <td>${fmtCell(r.roic, true)}</td>
            <td class="${r.rev_gr < 0 ? 'neg' : ''}">${fmtCell(r.rev_gr, true)}</td>
          </tr>
        `).join('')}
        <tr class="median-row">
          <td>MEDIAN</td>
          <td>—</td>
          <td>${fmtCell(m.pe, false)}</td>
          <td>${fmtCell(m.ev_ebitda, false)}</td>
          <td>${fmtCell(m.ev_sales, false)}</td>
          <td>${fmtCell(m.ps, false)}</td>
          <td>${fmtCell(m.pb, false)}</td>
          <td>${fmtCell(m.gross, true)}</td>
          <td>${fmtCell(m.oper, true)}</td>
          <td>${fmtCell(m.net, true)}</td>
          <td>${fmtCell(m.roe, true)}</td>
          <td>${fmtCell(m.roic, true)}</td>
          <td>${fmtCell(m.rev_gr, true)}</td>
        </tr>
      </tbody>
    </table>
  `;

  document.querySelectorAll('#tablePeerComparables th.sortable').forEach((th) => {
    th.addEventListener('click', () => {
      const k = th.dataset.sort;
      if (STATE.peerSort.key === k) {
        STATE.peerSort.asc = !STATE.peerSort.asc;
      } else {
        STATE.peerSort.key = k;
        STATE.peerSort.asc = false;
      }
      renderPeerComparablesTable();
    });
  });

  document.querySelectorAll('#tablePeerComparables tr.clickable-row').forEach((tr) => {
    tr.addEventListener('click', () => {
      const sym = tr.dataset.sym;
      if (sym && sym !== data.ticker) {
        document.getElementById('rvTicker').value = sym;
        loadRelValuePage(sym);
      }
    });
  });
}

/* =========================================================================
   EVENT WIRING & BOOTSTRAP
   ========================================================================= */
document.addEventListener('DOMContentLoaded', () => {
  updateMarketOpenStatus();
  setInterval(updateMarketOpenStatus, 60000);

  // Route dropdown & quick nav
  const routeBtn = document.getElementById('routeDropdownBtn');
  const routeMenu = document.getElementById('routeMenu');
  routeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    routeMenu.classList.toggle('hidden');
    document.getElementById('extToolsMenu').classList.add('hidden');
  });

  const extBtn = document.getElementById('extToolsBtn');
  const extMenu = document.getElementById('extToolsMenu');
  extBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    extMenu.classList.toggle('hidden');
    routeMenu.classList.add('hidden');
  });

  document.addEventListener('click', () => {
    routeMenu.classList.add('hidden');
    extMenu.classList.add('hidden');
  });

  document.querySelectorAll('[data-route]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      switchRoute(btn.dataset.route);
    });
  });

  document.getElementById('brandHome').addEventListener('click', () => switchRoute('markets'));

  // Info modal
  const modal = document.getElementById('infoModal');
  document.getElementById('openInfoModal').addEventListener('click', () => modal.classList.remove('hidden'));
  document.getElementById('closeInfoModal').addEventListener('click', () => modal.classList.add('hidden'));
  modal.addEventListener('click', (e) => { if (e.target === modal) modal.classList.add('hidden'); });

  // TECHNICALS — Ratio controls & Concept Search
  function triggerRatioAndOptionalSync() {
    loadRatioModule().then(() => {
      const syncChk = document.getElementById('syncSingleChk');
      if (syncChk && syncChk.checked) {
        const numSym = document.getElementById('rsNum').value.trim().toUpperCase();
        if (numSym) {
          document.getElementById('stTicker').value = numSym;
          loadSingleModule();
        }
      }
    });
  }

  document.querySelectorAll('#conceptQuickPills button').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('rsNum').value = btn.dataset.num;
      document.getElementById('rsDen').value = btn.dataset.den;
      document.getElementById('rsPreset').value = 'custom';
      triggerRatioAndOptionalSync();
    });
  });

  document.getElementById('rsPreset').addEventListener('change', (e) => {
    const val = e.target.value;
    if (val !== 'custom' && val.includes('/')) {
      const [n, d] = val.split('/');
      document.getElementById('rsNum').value = n;
      document.getElementById('rsDen').value = d;
      triggerRatioAndOptionalSync();
    }
  });
  document.getElementById('btnLoadRatio').addEventListener('click', triggerRatioAndOptionalSync);
  ['rsNum', 'rsDen'].forEach((id) => {
    document.getElementById(id).addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        document.getElementById('rsPreset').value = 'custom';
        closeAllAutocompletes();
        triggerRatioAndOptionalSync();
      }
    });
  });

  document.getElementById('rsModeLine').addEventListener('click', () => {
    STATE.rsCandleMode = false;
    document.getElementById('rsModeLine').classList.add('active');
    document.getElementById('rsModeCandles').classList.remove('active');
    renderRatioMainChart();
  });
  document.getElementById('rsModeCandles').addEventListener('click', () => {
    STATE.rsCandleMode = true;
    document.getElementById('rsModeCandles').classList.add('active');
    document.getElementById('rsModeLine').classList.remove('active');
    renderRatioMainChart();
  });
  document.getElementById('rsSrBandsBtn').addEventListener('click', (e) => {
    STATE.rsShowSrBands = !STATE.rsShowSrBands;
    e.currentTarget.classList.toggle('active', STATE.rsShowSrBands);
    renderRatioMainChart();
    loadRatioModule();
  });

  // Concept & Ticker Live Autocomplete Attachment
  function closeAllAutocompletes() {
    document.querySelectorAll('.ac-dropdown').forEach((d) => d.remove());
  }
  document.addEventListener('click', closeAllAutocompletes);

  function attachConceptAutocomplete(inputEl, onSelect) {
    if (!inputEl) return;
    let timer = null;

    async function openList() {
      const q = inputEl.value.trim();
      const res = await apiGet(`/api/search?q=${encodeURIComponent(q)}`);
      const items = (res && res.items) || [];
      closeAllAutocompletes();
      if (!items.length) return;

      const box = document.createElement('div');
      box.className = 'ac-dropdown';
      box.innerHTML = items.map((it) => `
        <div class="ac-item" data-sym="${it.symbol}" data-bench="${it.bench || 'SPY'}">
          <div>
            <span class="ac-sym">${it.symbol}</span>
            <span class="ac-concept">${it.concept || ''}</span>
            <span class="ac-name">${it.name || ''}</span>
          </div>
          <span class="ac-bench">vs ${it.bench || 'SPY'}</span>
        </div>
      `).join('');
      box.addEventListener('click', (ev) => ev.stopPropagation());
      box.querySelectorAll('.ac-item').forEach((row) => {
        row.addEventListener('click', () => {
          const sym = row.dataset.sym;
          const bench = row.dataset.bench || 'SPY';
          closeAllAutocompletes();
          onSelect(sym, bench);
        });
      });
      inputEl.parentElement.appendChild(box);
    }

    inputEl.addEventListener('focus', () => openList());
    inputEl.addEventListener('click', (ev) => { ev.stopPropagation(); openList(); });
    inputEl.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(openList, 160);
    });
  }

  attachConceptAutocomplete(document.getElementById('globalConceptSearch'), (sym, bench) => {
    document.getElementById('globalConceptSearch').value = '';
    document.getElementById('rsNum').value = sym;
    document.getElementById('rsDen').value = bench;
    document.getElementById('rsPreset').value = 'custom';
    document.getElementById('stTicker').value = sym;
    syncGlobalTicker(sym);
    switchRoute('technicals').then(() => {
      loadRatioModule();
      loadSingleModule();
    });
  });

  attachConceptAutocomplete(document.getElementById('rsNum'), (sym, bench) => {
    document.getElementById('rsNum').value = sym;
    if (bench && bench !== sym) document.getElementById('rsDen').value = bench;
    document.getElementById('rsPreset').value = 'custom';
    triggerRatioAndOptionalSync();
  });

  attachConceptAutocomplete(document.getElementById('rsDen'), (sym) => {
    document.getElementById('rsDen').value = sym;
    document.getElementById('rsPreset').value = 'custom';
    loadRatioModule();
  });

  attachConceptAutocomplete(document.getElementById('stTicker'), (sym) => {
    document.getElementById('stTicker').value = sym;
    loadSingleModule();
  });

  attachConceptAutocomplete(document.getElementById('vqTicker'), (sym) => {
    document.getElementById('vqTicker').value = sym;
    loadFundamentalsPages(sym);
  });

  attachConceptAutocomplete(document.getElementById('rvTicker'), (sym) => {
    document.getElementById('rvTicker').value = sym;
    loadRelValuePage(sym);
  });

  // TECHNICALS — Single-ticker controls
  document.getElementById('btnLoadSingle').addEventListener('click', loadSingleModule);
  ['stTicker', 'stMas', 'stSlopeWin'].forEach((id) => {
    document.getElementById(id).addEventListener('keydown', (e) => {
      if (e.key === 'Enter') loadSingleModule();
    });
  });
  document.getElementById('stModeLine').addEventListener('click', () => {
    STATE.stCandleMode = false;
    document.getElementById('stModeLine').classList.add('active');
    document.getElementById('stModeCandles').classList.remove('active');
    renderSinglePriceChart();
  });
  document.getElementById('stModeCandles').addEventListener('click', () => {
    STATE.stCandleMode = true;
    document.getElementById('stModeCandles').classList.add('active');
    document.getElementById('stModeLine').classList.remove('active');
    renderSinglePriceChart();
  });
  document.getElementById('stLogBtn').addEventListener('click', (e) => {
    STATE.stLog = !STATE.stLog;
    e.currentTarget.classList.toggle('active', STATE.stLog);
    renderSinglePriceChart();
  });
  document.querySelectorAll('#stZoomGroup button[data-z]').forEach((btn) => {
    btn.addEventListener('click', () => {
      STATE.stZoom = btn.dataset.z;
      document.querySelectorAll('#stZoomGroup button[data-z]').forEach((b) => b.classList.toggle('active', b === btn));
      renderSinglePriceChart();
    });
  });
  document.getElementById('stSrBandsBtn').addEventListener('click', (e) => {
    STATE.stShowSrBands = !STATE.stShowSrBands;
    e.currentTarget.classList.toggle('active', STATE.stShowSrBands);
    renderSinglePriceChart();
    renderSrBandsPanel();
  });
  document.getElementById('stAddIndBtn').addEventListener('click', () => {
    // Restore hidden MAs if any, or prompt for a new SMA period
    if (Object.keys(STATE.stHiddenMas).length > 0) {
      STATE.stHiddenMas = {};
      renderMaChips();
      renderSinglePriceChart();
      return;
    }
    const addP = window.prompt('輸入想新增的 SMA 均線天數 (例如 10 或 100):', '100');
    if (addP && /^\d+$/.test(addP.trim())) {
      const inp = document.getElementById('stMas');
      const parts = inp.value.split(',').map((x) => x.trim()).filter(Boolean);
      if (!parts.includes(addP.trim())) {
        parts.push(addP.trim());
        inp.value = parts.join(',');
        loadSingleModule();
      }
    }
  });

  // MARKETS timeframe & log toggles
  document.querySelectorAll('#spxPeriodGroup button[data-p]').forEach((btn) => {
    btn.addEventListener('click', () => {
      STATE.spxPeriod = btn.dataset.p;
      document.querySelectorAll('#spxPeriodGroup button[data-p]').forEach((b) => b.classList.toggle('active', b === btn));
      renderMarketsIndexCharts();
    });
  });
  document.getElementById('spxLogBtn').addEventListener('click', (e) => {
    STATE.spxLog = !STATE.spxLog;
    e.currentTarget.classList.toggle('active', STATE.spxLog);
    renderMarketsIndexCharts();
  });

  // HEAT MAPS horizon pills
  document.querySelectorAll('#heatmapHorizonGroup button').forEach((btn) => {
    btn.addEventListener('click', () => {
      STATE.heatmapHorizon = btn.dataset.h;
      document.querySelectorAll('#heatmapHorizonGroup button').forEach((b) => b.classList.toggle('active', b === btn));
      renderHeatmapChart();
    });
  });

  // SECTOR ROTATION controls
  document.getElementById('btnLoadRotation').addEventListener('click', loadRotationPage);
  document.getElementById('rotPathMode').addEventListener('change', renderRotationAll);
  document.getElementById('btnClearRotHighlight').addEventListener('click', () => {
    STATE.rotHighlight = null;
    renderRotationAll();
  });

  // VALUATION & FINANCIALS & REL VALUE controls
  document.getElementById('btnLoadValuation').addEventListener('click', () => {
    loadFundamentalsPages(document.getElementById('vqTicker').value);
  });
  document.getElementById('vqTicker').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') loadFundamentalsPages(e.target.value);
  });
  document.querySelectorAll('#vqFreqGroup button').forEach((btn) => {
    btn.addEventListener('click', () => {
      STATE.vqFreq = btn.dataset.freq;
      document.querySelectorAll('#vqFreqGroup button').forEach((b) => b.classList.toggle('active', b === btn));
      renderFundamentalTrendCharts();
    });
  });

  document.getElementById('btnLoadFinancials').addEventListener('click', () => {
    loadFundamentalsPages(document.getElementById('finTicker').value);
  });
  document.getElementById('finTicker').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') loadFundamentalsPages(e.target.value);
  });

  document.getElementById('btnLoadRelValue').addEventListener('click', () => {
    loadRelValuePage(document.getElementById('rvTicker').value);
  });
  document.getElementById('rvTicker').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') loadRelValuePage(e.target.value);
  });

  // Initial load on default route (TECHNICALS — matching user's screenshot!)
  switchRoute('technicals', true);
});
