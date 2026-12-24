/* Chartsee – App-Logik (UI, Datenquelle, Watchlist, Einstellungen) */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const { fmt, autoDec } = window.TradseeFmt;

  /* ---------- Speicher ---------- */
  const store = {
    get(k, d) { try { const v = localStorage.getItem('tradsee.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('tradsee.' + k, JSON.stringify(v)); } catch (e) { } if (window.__tsStored) window.__tsStored(k); }
  };

  /* ---------- Konfiguration ---------- */
  const TFS = [
    { id: '1m', label: '1m', sec: 60 }, { id: '5m', label: '5m', sec: 300 }, { id: '15m', label: '15m', sec: 900 },
    { id: '1h', label: '1h', sec: 3600 }, { id: '4h', label: '4h', sec: 14400 },
    { id: '1d', label: EN ? '1D' : '1T', sec: 86400 }, { id: '1w', label: '1W', sec: 604800 }
  ];
  const TYPES = [
    { id: 'candles', name: (EN ? 'Candles' : 'Kerzen'), sub: (EN ? 'Classic candlesticks' : 'Klassische Candlesticks') },
    { id: 'bars', name: (EN ? 'Bars' : 'Balken'), sub: (EN ? 'OHLC bars' : 'OHLC-Bars') },
    { id: 'line', name: (EN ? 'Line' : 'Linie'), sub: (EN ? 'Closing prices' : 'Schlusskurse') },
    { id: 'area', name: (EN ? 'Area' : 'Fläche'), sub: (EN ? 'Line with gradient' : 'Linie mit Verlauf') },
    { id: 'ha', name: 'Heikin Ashi', sub: (EN ? 'Smoothed candles' : 'Geglättete Kerzen') }
  ];
  const BASES = ['BTC', 'ETH', 'BNB', 'SOL', 'XRP', 'ADA', 'DOGE', 'AVAX', 'DOT', 'LINK', 'LTC', 'TRX', 'ATOM', 'UNI', 'NEAR',
    'APT', 'ARB', 'OP', 'INJ', 'SUI', 'TON', 'SHIB', 'PEPE', 'FIL', 'AAVE', 'ETC', 'XLM', 'BCH', 'HBAR', 'POL'];
  const SYMBOLS = BASES.map(b => b + 'USDT').concat(['BTCEUR', 'ETHEUR', 'SOLEUR', 'XRPEUR']);
  const DEFAULT_FAVS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT', 'BNBUSDT', 'DOGEUSDT'];
  const IND = window.TradseeInd;   // Prüfung und Vorgaben der Indikator-Einstellungen (chart.js)

  const QUOTES = ['USDT', 'USDC', 'FDUSD', 'EUR', 'BTC', 'ETH', 'BNB', 'TRY', 'BRL', 'JPY', 'TUSD', 'DAI', 'USD1', 'PLN', 'ARS', 'MXN', 'ZAR', 'UAH', 'RON', 'COP', 'CZK', 'IDR', 'XRP', 'DOGE', 'SOL', 'TRX', 'BUSD'];
  const XC = window.ChartseeEx;   // weitere Börsen (ab 1.60, exchanges.js)
  const splitSym = s => {
    const p = XC.parse(s);
    if (p) return [p.b, p.q];
    const m = Markets.map[s];
    if (m) return [m.b, m.q];
    for (const q of QUOTES) if (s.endsWith(q) && s.length > q.length) return [s.slice(0, -q.length), q];
    return [s, ''];
  };
  const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- Ausweich-Datenquellen (ab 1.50): liefern nur Kerzen, wenn Binance nicht erreichbar ist ---------- */
  const fetchJSON = async (url, ms) => {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), ms || 7000);
    try {
      const r = await fetch(url, { signal: ctl.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } finally { clearTimeout(to); }
  };
  const ALT = [
    {
      name: 'Bybit', iv: { '1m': '1', '5m': '5', '15m': '15', '1h': '60', '4h': '240', '1d': 'D', '1w': 'W' },
      async klines(symbol, tf, endMs, limit) {
        let u = `https://api.bybit.com/v5/market/kline?category=spot&symbol=${encodeURIComponent(symbol)}&interval=${this.iv[tf]}&limit=${Math.min(limit || 1000, 1000)}`;
        if (endMs) u += `&end=${endMs}`;
        const j = await fetchJSON(u);
        if (!j || j.retCode !== 0 || !j.result || !Array.isArray(j.result.list)) throw new Error('Bybit ' + ((j && j.retMsg) || ''));
        return j.result.list.map(k => ({ t: Math.floor(+k[0] / 1000), o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] })).sort((x, y) => x.t - y.t);
      }
    },
    {
      name: 'OKX', iv: { '1m': '1m', '5m': '5m', '15m': '15m', '1h': '1H', '4h': '4H', '1d': '1Dutc', '1w': '1Wutc' },
      async klines(symbol, tf, endMs, limit) {
        const [b, q] = splitSym(symbol);
        if (!q) throw new Error('OKX: Symbol');
        const want = Math.min(limit || 900, 900), out = [];
        let after = endMs ? endMs + 1 : 0;
        const mk = (ep, n) => `https://www.okx.com/api/v5/market/${ep}?instId=${encodeURIComponent(b + '-' + q)}&bar=${this.iv[tf]}&limit=${n}` + (after ? `&after=${after}` : '');
        for (let page = 0; page < 3 && out.length < want; page++) {
          let j;
          try {
            j = await fetchJSON(mk('candles', Math.min(300, want)));
            if (j && j.code === '0' && Array.isArray(j.data) && !j.data.length && after) j = await fetchJSON(mk('history-candles', 100));
            if (!j || j.code !== '0' || !Array.isArray(j.data)) throw new Error('OKX ' + ((j && j.msg) || ''));
          } catch (e) { if (out.length) break; throw e; }
          if (!j.data.length) break;
          for (const k of j.data) out.push({ t: Math.floor(+k[0] / 1000), o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] });
          after = +j.data[j.data.length - 1][0];
        }
        return out.sort((x, y) => x.t - y.t);
      }
    }
  ];

  /* ---------- Datenquelle (Binance, öffentlich, ohne API-Key; Ausweichquellen siehe oben) ---------- */
  const Provider = {
    altUntil: 0,   // bis dahin zuerst die Ausweichquelle fragen (Binance war eben nicht erreichbar)
    rest: ['https://api.binance.com', 'https://data-api.binance.vision'],
    ws: ['wss://stream.binance.com:9443', 'wss://data-stream.binance.vision'],
    async getJSON(path, ms) {
      let err;
      for (const base of this.rest) {
        try {
          const ctl = new AbortController();
          const to = setTimeout(() => ctl.abort(), ms || 8000);
          const r = await fetch(base + path, { signal: ctl.signal });
          clearTimeout(to);
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return await r.json();
        } catch (e) { err = e; }
      }
      throw err;
    },
    async bnKlines(symbol, tf, endMs) {
      let p = `/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${tf}&limit=1000`;
      if (endMs) p += `&endTime=${endMs}`;
      const a = await this.getJSON(p);
      return a.map(k => ({ t: Math.floor(k[0] / 1000), o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] }));
    },
    /* Kerzen laden. Ist Binance nicht erreichbar (kein „Symbol unbekannt“), werden nacheinander die Ausweichquellen
       gefragt. Das Ergebnis trägt in .src den Namen der Quelle. want = nur diese Quelle (Nachladen älterer Kerzen). */
    async klines(symbol, tf, endMs, want) {
      if (XC.isExt(symbol)) return XC.klines(symbol, tf, endMs);   // Markt einer weiteren Börse: immer direkt dort
      const viaAlt = async () => {
        if (navigator.onLine === false) return null;
        for (const A of ALT) {
          if (want && want !== A.name) continue;
          try { const r = await A.klines(symbol, tf, endMs); if (r.length || endMs) { r.src = A.name; r.fb = true; return r; } } catch (e) { }
        }
        return null;
      };
      if (want && want !== 'Binance') { const r = await viaAlt(); if (r) return r; throw new Error((EN ? 'Source not reachable' : 'Quelle nicht erreichbar')); }
      if (!want && Date.now() < this.altUntil) { const r = await viaAlt(); if (r) return r; }
      try {
        const r = await this.bnKlines(symbol, tf, endMs);
        r.src = 'Binance'; this.altUntil = 0;
        return r;
      } catch (e) {
        if (want || /HTTP 4(00|04)/.test(String(e.message))) throw e;
        const r = await viaAlt();
        if (r) { this.altUntil = Date.now() + 120000; return r; }
        throw e;
      }
    },
    /* Live-Kurs einer Ausweichquelle: alle 5 s die letzten Kerzen abfragen (kein WebSocket) */
    poll(symbol, tf, onBar, onState, src) {
      const A = ALT.find(x => x.name === src);
      const get = XC.isExt(symbol) ? () => XC.klines(symbol, tf, 0, 3) : () => A.klines(symbol, tf, 0, 3);
      let closed = false, timer;
      const tick = async () => {
        if (closed) return;
        try { const r = await get(); if (closed) return; r.slice(-2).forEach(onBar); onState && onState(true); }
        catch (e) { onState && onState(false); }
        if (!closed) timer = setTimeout(tick, 5000);
      };
      timer = setTimeout(tick, 5000);
      return { close() { closed = true; clearTimeout(timer); } };
    },
    async tickers(symbols) {
      const ext = symbols.filter(s => XC.isExt(s));
      if (ext.length) {
        const got = (await Promise.all(ext.map(s => XC.ticker(s).catch(() => null)))).filter(Boolean);
        const bn = symbols.filter(s => !XC.isExt(s));
        return bn.length ? got.concat(await this.tickers(bn).catch(() => [])) : got;
      }
      let a;
      try {
        a = await this.getJSON('/api/v3/ticker/24hr?symbols=' + encodeURIComponent(JSON.stringify(symbols)));
      } catch (e) {
        // Ein ungültiges Symbol lässt den Sammelabruf scheitern: dann alle Ticker laden und filtern
        if (!/HTTP 4/.test(String(e.message))) throw e;
        const set = new Set(symbols);
        a = (await this.getJSON('/api/v3/ticker/24hr')).filter(x => set.has(x.symbol));
      }
      return a.map(x => ({ symbol: x.symbol, price: +x.lastPrice, pct: +x.priceChangePercent, qv: +x.quoteVolume, o: +x.openPrice, h: +x.highPrice, l: +x.lowPrice, chg: +x.priceChange }));
    },
    /* Tageswerte seit 0 Uhr Ortszeit (ab 1.58): 15-Minuten-Kerzen ab Mitternacht des Geräts. Jede Zeitzone mit
       Viertelstunden-Versatz fällt auf eine Kerzengrenze; Eröffnung = Kurs um 0 Uhr, dazu Tageshoch und -tief. */
    async dayStats(symbol, t0) {
      if (XC.isExt(symbol)) return XC.dayStats(symbol, t0);
      const a = await this.getJSON(`/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=15m&startTime=${t0}&limit=100`);
      if (!Array.isArray(a) || !a.length) return null;
      let h = -Infinity, l = Infinity;
      for (const k of a) { if (+k[2] > h) h = +k[2]; if (+k[3] < l) l = +k[3]; }
      return { o: +a[0][1], h, l, from: +a[0][0] };
    },
    /* Alle Spot-Ticker (24h) auf einmal */
    async allTickers() {
      const a = await this.getJSON('/api/v3/ticker/24hr', 25000);
      return a.map(x => ({ symbol: x.symbol, price: +x.lastPrice, pct: +x.priceChangePercent, qv: +x.quoteVolume }));
    },
    /* Alle handelbaren Spot-Märkte von Binance */
    async markets() {
      let d;
      try { d = await this.getJSON('/api/v3/exchangeInfo?symbolStatus=TRADING&showPermissionSets=false', 30000); }
      catch (e) { d = await this.getJSON('/api/v3/exchangeInfo', 30000); }
      return (d.symbols || [])
        .filter(x => x.status === 'TRADING' && x.isSpotTradingAllowed !== false)
        .map(x => [x.symbol, x.baseAsset, x.quoteAsset]);
    },
    /* Live-Mini-Ticker aller Märkte (1 Nachricht/s mit den geänderten Märkten) */
    allStream(onTicks) {
      let ws, closed = false, idx = 0, retry = 0, timer;
      const schedule = () => { if (closed) return; idx++; retry++; timer = setTimeout(open, Math.min(1000 * retry, 8000)); };
      const open = () => {
        if (closed) return;
        try { ws = new WebSocket(`${this.ws[idx % this.ws.length]}/ws/!miniTicker@arr`); } catch (e) { schedule(); return; }
        ws.onopen = () => { retry = 0; };
        ws.onmessage = ev => {
          try {
            const a = JSON.parse(ev.data);
            if (Array.isArray(a)) onTicks(a.map(x => ({ symbol: x.s, price: +x.c, pct: +x.o ? (x.c - x.o) / x.o * 100 : 0, qv: +x.q })));
          } catch (e) { }
        };
        ws.onclose = () => schedule();
        ws.onerror = () => { try { ws.close(); } catch (e) { } };
      };
      open();
      return { close() { closed = true; clearTimeout(timer); try { ws && ws.close(); } catch (e) { } } };
    },
    stream(symbol, tf, onBar, onState, src) {
      if (XC.isExt(symbol)) return this.poll(symbol, tf, onBar, onState, src);   // weitere Börsen: alle 5 s abfragen
      if (src && src !== 'Binance' && ALT.some(x => x.name === src)) return this.poll(symbol, tf, onBar, onState, src);
      let ws, closed = false, idx = 0, retry = 0, timer;
      const schedule = () => { if (closed) return; idx++; retry++; timer = setTimeout(open, Math.min(1000 * retry, 8000)); };
      const open = () => {
        if (closed) return;
        try { ws = new WebSocket(`${this.ws[idx % this.ws.length]}/ws/${symbol.toLowerCase()}@kline_${tf}`); } catch (e) { schedule(); return; }
        ws.onopen = () => { retry = 0; onState && onState(true); };
        ws.onmessage = ev => {
          try { const k = JSON.parse(ev.data).k; if (k) onBar({ t: Math.floor(k.t / 1000), o: +k.o, h: +k.h, l: +k.l, c: +k.c, v: +k.v }); } catch (e) { }
        };
        ws.onclose = () => { onState && onState(false); schedule(); };
        ws.onerror = () => { try { ws.close(); } catch (e) { } };
      };
      open();
      return { close() { closed = true; clearTimeout(timer); try { ws && ws.close(); } catch (e) { } } };
    }
  };

  /* ---------- Marktliste (alle Binance-Spot-Märkte, lokal zwischengespeichert) ---------- */
  // Eigener Schlüssel ohne Präfix „tradsee.“, damit die Liste nicht in Sicherungen landet
  const MKEY = 'chartsee.cache.markets', MAX_AGE = 12 * 3600 * 1000;
  // Ab 1.60 enthält die Liste auch die Märkte der weiteren Börsen (Eintrag x = Börsen-Kennung, leer = Binance-Spot)
  const Markets = {
    bn: [], list: [], map: {}, t: 0, loading: null, listeners: [],
    set(l, t) { this.bn = l; this.t = t || Date.now(); this.rebuild(); },
    rebuild() {
      this.list = this.bn.map(([s, b, q]) => ({ s, b, q, x: '' })).concat(XC.allMarkets());
      this.map = {}; this.list.forEach(m => { this.map[m.s] = m; });
    },
    init() {
      try { const c = JSON.parse(localStorage.getItem(MKEY) || 'null'); if (c && Array.isArray(c.l) && c.l.length) { this.bn = c.l; this.t = c.t; } } catch (e) { }
      this.rebuild();
    },
    ensure(force) {
      if (this.loading) return this.loading;
      const notify = () => this.listeners.forEach(f => { try { f(); } catch (e) { } });
      const bnFresh = !force && this.bn.length && Date.now() - this.t < MAX_AGE;
      const pBn = bnFresh ? Promise.resolve(true) : Provider.markets().then(l => {
        if (l.length) {
          this.set(l);
          try { localStorage.setItem(MKEY, JSON.stringify({ t: this.t, l })); } catch (e) { }
          notify();
        }
        return true;
      }).catch(() => false);
      const pX = XC.ensureAll(force, () => { this.rebuild(); notify(); });
      this.loading = Promise.all([pBn, pX]).then(r => r[0]).finally(() => { this.loading = null; });
      return this.loading;
    },
    symbols() { return this.list.length ? this.list.map(m => m.s) : SYMBOLS; }
  };
  Markets.init();
  Markets.ensure().then(ok => { if (ok) { try { updateHeader(); } catch (e) { } } });

  /* Demo-Daten (nur wenn keine Verbindung besteht, deutlich gekennzeichnet) */
  function demoBars(tfSec, n) {
    n = n || 800;
    let seed = 20261025;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    let t = Math.floor(Date.now() / 1000 / tfSec) * tfSec - (n - 1) * tfSec;
    let p = 100, drift = 0;
    const out = [];
    for (let i = 0; i < n; i++) {
      drift = drift * 0.92 + (rnd() - 0.5) * 0.004;
      const o = p, c = o * (1 + drift + (rnd() - 0.5) * 0.012);
      const h = Math.max(o, c) * (1 + rnd() * 0.004), l = Math.min(o, c) * (1 - rnd() * 0.004);
      out.push({ t, o, h, l, c, v: 100 + rnd() * 900 });
      p = c; t += tfSec;
    }
    return out;
  }

  /* ---------- Zustand ---------- */
  const state = {
    symbol: store.get('symbol', 'BTCUSDT'),
    tf: store.get('tf', '1h'),
    type: store.get('type', 'candles'),
    favs: store.get('favs', DEFAULT_FAVS),
    magnet: store.get('magnet', true),
    log: store.get('logy', false)
  };
  const ind = IND.norm(store.get('ind', null));   // bringt auch Einstellungen aus Versionen bis 1.49 auf das neue Format
  if (!TFS.some(t => t.id === state.tf)) state.tf = '1h';
  const tfSec = () => TFS.find(t => t.id === state.tf).sec;

  /* ---------- Chart ---------- */
  const cv = $('#cv');
  const legendEl = $('#legend');
  const chart = new window.TradseeChart(cv, {
    onLegend(l) {
      if (!l) { legendEl.innerHTML = ''; return; }
      const cls = l.up ? 'up' : 'down';
      legendEl.innerHTML =
        `<div class="ohlc"><span>O<b class="${cls}">${l.o}</b></span><span>H<b class="${cls}">${l.h}</b></span><span>L<b class="${cls}">${l.l}</b></span><span>C<b class="${cls}">${l.c}</b></span><span class="${cls}">${l.chg}</span></div>` +
        (l.vals.length ? `<div class="ind">${l.vals.map(v => `<span style="color:${v.color}">${v.name} ${v.text}</span>`).join('')}</div>` : '');
    },
    onView(off) { $('#to-now').classList.toggle('hidden', off >= -1); },
    onNeedMore() { loadMore(); },
    onDrawings(list) { store.set('draw.' + state.symbol, list); },
    onSelect(id) {
      const t = $('#trash'); t.disabled = !id; t.classList.toggle('armed', !!id);
      const d = id ? chart.selected() : null;
      $('#text-btn').classList.toggle('hint', !!d);
      $('#text-btn span').textContent = d && d.type !== 'text' ? (EN ? 'Label' : 'Beschr.') : 'Text';
    },
    onToolDone() { setToolUI(null); },
    onTextPlace(pt) { textSheet({ type: 'text', a: pt }, true); },
    onEditText(d) { textSheet(d); },
    onLastTagTap() { lastTagSheet(); },
    onAxisTagTap(info) { axisTagSheet(info); },
    onCapTap(info) { capSheet(info); }
  });
  chart.setType(state.type);
  chart.setIndicators(ind);
  chart.setLog(state.log);
  chart.magnet = state.magnet;
  new ResizeObserver(() => chart.resize()).observe($('#chart-wrap'));
  window.addEventListener('resize', () => chart.resize());

  /* ---------- Laden ---------- */
  let lastGood = state.symbol, reqId = 0, streamH = null, demo = false, dataSrc = 'Binance', dataFb = false, moreBusy = false, noMore = false, wvReady = false, wvT0 = 0, wvFit = null, retryTimer = null, tickTimer = null;
  const TOASTS = {
    trend: (EN ? 'Tap the start point, then the end point' : 'Startpunkt antippen, dann Endpunkt'),
    hline: (EN ? 'Tap a price level' : 'Preislevel antippen'),
    fib: (EN ? 'Tap the start and end point' : 'Start- und Endpunkt antippen'),
    rect: (EN ? 'Tap two opposite corners' : 'Zwei gegenüberliegende Ecken antippen'),
    text: (EN ? 'Tap where the text should go' : 'Stelle antippen, an der der Text stehen soll')
  };

  function banner(text) {
    const b = $('#banner');
    b.textContent = text || '';
    b.classList.toggle('hidden', !text);
  }
  function busy(on) { $('#busy').classList.toggle('hidden', !on); }
  let toastT;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), 2600);
  }

  /* Kopfzeile: Kurs, 24h-Änderung und Änderung seit 0 Uhr Ortszeit (ab 1.58) */
  const midnight = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
  let tick24 = null, dayRef = null, dayBusy = false, dayTry = 0, chgMode = store.get('chgmode', '24h'), ddOpen = false;
  // Tages- und 24h-Werte gibt es von Binance und von den weiteren Börsen, nicht aber von den Ausweichquellen
  const srcLive = () => dataSrc === 'Binance' || XC.isExt(state.symbol);
  const srcLabel = () => XC.isExt(state.symbol) ? XC.label(state.symbol) : dataFb ? dataSrc : 'Binance';
  const sgn = (v, dec) => (v >= 0 ? '+' : '') + fmt(v, dec == null ? 2 : dec);
  // Tagesbasis: von Binance (15-Minuten-Kerzen ab 0 Uhr), sonst aus den geladenen Kerzen, wenn sie 0 Uhr treffen
  function dayBase() {
    const t0 = midnight();
    if (dayRef && dayRef.sym === state.symbol && dayRef.t0 === t0) return dayRef;
    if (!demo && srcLive() && !dayBusy && Date.now() - dayTry > 15000) fetchDay();
    const d = chart.data, s = tfSec();
    if (!demo && d.length && s <= 3600) {
      for (let i = d.length - 1; i >= 0; i--) {
        if (d[i].t * 1000 < t0) {
          const b = d[i + 1];
          if (b && b.t * 1000 === t0) {
            let h = -Infinity, l = Infinity;
            for (let k = i + 1; k < d.length; k++) { if (d[k].h > h) h = d[k].h; if (d[k].l < l) l = d[k].l; }
            return { sym: state.symbol, t0, o: b.o, h, l, src: 'chart' };
          }
          break;
        }
      }
    }
    return null;
  }
  async function fetchDay() {
    const sym = state.symbol, t0 = midnight();
    dayBusy = true; dayTry = Date.now();
    try {
      const r = await Provider.dayStats(sym, t0);
      if (r && sym === state.symbol) { dayRef = { sym, t0, o: r.o, h: r.h, l: r.l, late: r.from > t0, src: 'Binance' }; updateHeader(); }
    } catch (e) { }
    dayBusy = false;
  }
  function updateHeader(pct) {
    const d = chart.data;
    if (!d.length) return;
    const last = d[d.length - 1];
    const [b, q] = splitSym(state.symbol);
    $('#sym-name').innerHTML = `${esc(b)}<i>${q ? '/' + esc(q) : ''}</i><small class="xsrc">${esc(srcLabel())}</small>`;
    $('#price').textContent = fmt(last.c, autoDec(last.c)) + (demo ? ' (Demo)' : '');
    const el = $('#change');
    if (typeof pct === 'number') updateHeader.pct = pct;
    let p = updateHeader.pct;
    // Zwischen den Ticker-Abrufen (30 s) mit dem Live-Kurs gegen den Kurs vor 24 h rechnen
    if (typeof p === 'number' && tick24 && tick24.symbol === state.symbol && tick24.o > 0) p = (last.c - tick24.o) / tick24.o * 100;
    if (typeof p !== 'number') {
      const first = d[Math.max(0, d.length - 25)];
      p = (last.c - first.c) / first.c * 100;
    }
    // Bezugsbasis nennen (ab 1.45). Ab 1.58: eine Zeile, per Dropdown wählbar – 24h oder Heute (seit 0 Uhr Ortszeit)
    const l24 = (typeof updateHeader.pct === 'number' ? '24h ' : (EN ? '24 c. ' : '24 K. '));
    const base = dayBase();
    let dp = null;
    if (base && base.o > 0) {
      if (last.c > base.h) base.h = last.c;
      if (last.c < base.l) base.l = last.c;
      dp = (last.c - base.o) / base.o * 100;
    }
    updateHeader.vals = { l24, p, dp };
    const showDay = chgMode === 'day';
    const v = showDay ? dp : p;
    el.innerHTML = esc(showDay ? (EN ? 'Today ' : 'Heute ') : l24) + (v == null ? '–' : sgn(v) + ' %') + '<span class="dd-car">▾</span>';
    el.title = showDay ? (EN ? 'Change since 00:00 local time' : 'Änderung seit 0 Uhr Ortszeit') : typeof updateHeader.pct === 'number' ? (EN ? 'Change over the last 24 hours' : 'Änderung der letzten 24 Stunden') : (EN ? 'Change over the last 24 candles' : 'Änderung über die letzten 24 Kerzen');
    el.className = 'chg ' + (v == null ? '' : v >= 0 ? 'up' : 'down');
    if (ddOpen) drawDD();
  }

  async function load() {
    const id = ++reqId;
    clearTimeout(retryTimer);
    if (streamH) { streamH.close(); streamH = null; }
    noMore = false; moreBusy = false; wvReady = false; wvT0 = 0; wvFit = null; updateHeader.pct = undefined; tick24 = null; dayRef = null;
    busy(true);
    let bars = null, bad = false;
    try { bars = await Provider.klines(state.symbol, state.tf); } catch (e) { bars = null; bad = /HTTP 4(00|04)/.test(String(e.message)); }
    if (id !== reqId) return;
    dataSrc = (bars && bars.src) || 'Binance';
    dataFb = !!(bars && bars.fb);
    if (bad && state.symbol !== lastGood) {
      toast((EN ? 'Symbol "' : 'Symbol „') + state.symbol + (EN ? '" not found' : '“ nicht gefunden'));
      state.symbol = lastGood; store.set('symbol', lastGood);
      return load();
    }
    if (!bad) lastGood = state.symbol;
    demo = !bars || !bars.length;
    if (demo) bars = demoBars(tfSec());
    chart.setData(bars, tfSec(), true);
    chart.setDrawings(store.get('draw.' + state.symbol, []));
    wvFit = viewOf();
    refreshWaves();          // zeigt bis zum Ende von prepareWaves nur den Hinweis „Wellen werden gezählt“
    refreshPatterns();
    if (pat.on && !ew.on) focusBestPattern();
    updateHeader();
    banner(demo ? (EN ? 'No connection – demo data (tap to retry)' : 'Keine Verbindung – Demo-Daten (antippen für neuen Versuch)') : dataFb ? (EN ? 'Binance not reachable – prices from ' : 'Binance nicht erreichbar – Kurse von ') + dataSrc + (EN ? ' (tap to retry)' : ' (antippen für neuen Versuch)') : '');
    busy(false);
    if (demo) { retryTimer = setTimeout(load, 20000); return; }
    const sym = state.symbol;
    streamH = Provider.stream(sym, state.tf, bar => { chart.updateBar(bar); updateHeader(); tickWaves(); tickPatterns(); }, null, dataSrc);
    prepareWaves(id);
    if (srcLive()) fetchTicker();
  }
  async function fetchTicker() {
    const sym = state.symbol;
    try {
      const [t] = await Provider.tickers([sym]);
      if (t && sym === state.symbol) { tick24 = t; updateHeader(t.pct); }
    } catch (e) { }
    // Tagesbasis alle 30 s mit auffrischen (Tageshoch/-tief, Datumswechsel um Mitternacht)
    if (sym === state.symbol && !demo && srcLive()) fetchDay();
    clearTimeout(tickTimer);
    tickTimer = setTimeout(() => { if (!demo) fetchTicker(); }, 30000);
  }
  /* Kursdetails (ab 1.58): Antippen von Kurs/Änderung im Kopf */
  /* Dropdown an der Änderung (ab 1.58): Basis wählen (24h / Heute), Kursdetails öffnen – ohne zusätzliche Kopfzeile */
  const dd = $('#chg-dd');
  function drawDD() {
    const v = updateHeader.vals || {};
    const val = x => x == null ? '<b>–</b>' : `<b class="${x >= 0 ? 'up' : 'down'}">${sgn(x)} %</b>`;
    const it = (k, n, sub, x) => `<button class="dd-it ${chgMode === k ? 'on' : ''}" data-mode="${k}"><span>${n}<small>${sub}</small></span>${val(x)}</button>`;
    dd.innerHTML = it('24h', (v.l24 || '24h ').trim(), EN ? 'rolling, last 24 hours' : 'gleitend, letzte 24 Stunden', v.p) +
      it('day', EN ? 'Today' : 'Heute', EN ? 'since 00:00 local time' : 'seit 0 Uhr Ortszeit', v.dp) +
      `<button class="dd-it dd-more" data-det="1"><span>${EN ? 'Price details …' : 'Kursdetails …'}</span></button>`;
  }
  function closeDD() { ddOpen = false; dd.classList.add('hidden'); }
  $('#quote').addEventListener('click', e => {
    e.stopPropagation();
    if (ddOpen) { closeDD(); return; }
    ddOpen = true; drawDD(); dd.classList.remove('hidden');
    if (srcLive() && !demo && !dayBusy) fetchDay();
  });
  dd.addEventListener('click', e => {
    e.stopPropagation();
    const m = e.target.closest('[data-mode]');
    if (m) { chgMode = m.dataset.mode; store.set('chgmode', chgMode); closeDD(); updateHeader(); return; }
    if (e.target.closest('[data-det]')) { closeDD(); quoteSheet(); }
  });
  document.addEventListener('pointerdown', e => { if (ddOpen && !e.target.closest('#chg-dd, #quote')) closeDD(); }, true);
  function quoteSheet() {
    const d = chart.data;
    if (!d.length) return;
    const root = el('<div class="ewcard qcard"></div>');
    const render = () => {
      const last = chart.data[chart.data.length - 1].c, dec = autoDec(last), t = tick24, b = dayBase();
      const cls = v => v >= 0 ? 'up' : 'down';
      const kv = (k, v) => `<div class="kv"><span>${k}</span><span>${v}</span></div>`;
      const pr = v => fmt(v, dec);
      const tz = -new Date().getTimezoneOffset() / 60;
      const tzs = 'UTC' + (tz >= 0 ? '+' : '−') + String(Math.abs(tz)).replace('.', EN ? '.' : ',');
      let h = `<h3>${esc(splitSym(state.symbol).join('/').replace(/\/$/, ''))} · ${pr(last)} <small class="xsrc">${esc(srcLabel())}</small></h3>`;
      h += `<div class="sec">${EN ? 'Today (since 00:00 local time, ' : 'Heute (seit 0 Uhr Ortszeit, '}${tzs})</div>`;
      if (b && b.o > 0) {
        const ch = last - b.o, pc = ch / b.o * 100;
        h += kv(EN ? 'Price at 00:00' : 'Kurs um 0 Uhr', pr(b.o) + (b.late ? (EN ? ' <small>(first trade after 00:00)</small>' : ' <small>(erster Handel nach 0 Uhr)</small>') : ''));
        h += kv(EN ? 'Change' : 'Änderung', `<b class="${cls(ch)}">${sgn(ch, dec)} · ${sgn(pc)} %</b>`);
        h += kv(EN ? 'High today' : 'Tageshoch', pr(b.h) + ` <small>${sgn((last - b.h) / b.h * 100)} %</small>`);
        h += kv(EN ? 'Low today' : 'Tagestief', pr(b.l) + ` <small>${sgn((last - b.l) / b.l * 100)} %</small>`);
        h += kv(EN ? 'Range today' : 'Tagesspanne', fmt((b.h - b.l) / b.l * 100, 2) + ' %');
      } else h += kv(EN ? 'Change' : 'Änderung', EN ? 'not available' : 'nicht verfügbar');
      h += `<div class="sec">${EN ? 'Last 24 hours (rolling)' : 'Letzte 24 Stunden (gleitend)'}</div>`;
      if (t) {
        const ch = last - t.o, pc = t.o ? ch / t.o * 100 : t.pct;
        h += kv(EN ? 'Price 24h ago' : 'Kurs vor 24 h', pr(t.o));
        h += kv(EN ? 'Change' : 'Änderung', `<b class="${cls(ch)}">${sgn(ch, dec)} · ${sgn(pc)} %</b>`);
        h += kv(EN ? '24h high' : '24h-Hoch', isFinite(t.h) ? pr(Math.max(t.h, last)) : '–');
        h += kv(EN ? '24h low' : '24h-Tief', isFinite(t.l) ? pr(Math.min(t.l, last)) : '–');
        h += kv(EN ? '24h volume' : '24h-Umsatz', fmt(t.qv, t.qv >= 1000 ? 0 : 2) + ' ' + esc(splitSym(state.symbol)[1] || ''));
      } else h += kv(EN ? 'Change' : 'Änderung', EN ? 'not available' : 'nicht verfügbar');
      const utcH = new Date(Date.UTC(2000, 0, 1)).toLocaleTimeString(LOC, { hour: '2-digit', minute: '2-digit' });
      h += `<p class="disc">${EN ? `The daily candle (1D) and the % in the candle legend use the exchange day, which starts at 00:00 UTC (${utcH} local time).` : `Die Tageskerze (1T) und die % in der Kerzen-Legende beziehen sich auf den Börsentag, der um 0 Uhr UTC beginnt (${utcH} Uhr Ortszeit).`}</p>`;
      root.innerHTML = h;
    };
    render();
    const iv = setInterval(() => { if (sheetOpen && root.isConnected) render(); }, 1000);
    openSheet(EN ? 'Price details' : 'Kursdetails', root, () => clearInterval(iv));
    if (srcLive() && !demo) fetchDay();
  }
  /* Erst laden, dann zählen (ab 1.61). Vorher lief die erste Zählung sofort auf den ersten 1000 Kerzen und nach dem
     Nachladen der Historie (bzw. der Wochenkerzen) noch einmal – nach einigen Sekunden stand ohne Zutun eine andere
     Zählung im Chart (gemeldet: KAS/USDT Bitget 1T). Jetzt gibt es genau eine Zählung, sobald alle Kerzen da sind. */
  async function prepareWaves(id) {
    await loadHistory(id);
    if (id !== reqId) return;
    wvT0 = chart.data.length ? chart.data[0].t : 0;
    wvReady = true;
    refreshWaves(); refreshPatterns();
  }
  // Ältere Kerzen im Hintergrund bis HIST_BARS nachladen (höchstens 4 Abrufe, wie withHistory)
  async function loadHistory(id) {
    let pages = 0, fails = 0;
    while (pages < 4 && id === reqId && !noMore && chart.data.length < HIST_BARS) {
      const n0 = chart.data.length;
      if (moreBusy) await new Promise(r => setTimeout(r, 200));   // Nutzer scrollt gerade zurück: dessen Abruf zählt mit
      else {
        await loadMore();
        if (id === reqId && !noMore && chart.data.length <= n0) {
          if (++fails > 1) break;                                   // Netzfehler: einmal wiederholen
          await new Promise(r => setTimeout(r, 800));
        }
      }
      if (chart.data.length > n0) pages++;
    }
  }
  async function loadMore() {
    if (demo || moreBusy || noMore || chart.data.length >= 6000) return;
    moreBusy = true;
    const id = reqId, first = chart.data[0], n0 = chart.data.length;
    try {
      const older = await Provider.klines(state.symbol, state.tf, first.t * 1000 - 1, dataSrc);
      if (id === reqId) { if (older.length) chart.prepend(older); if (chart.data.length <= n0) noMore = true; }
    } catch (e) { }
    if (id === reqId) moreBusy = false;
  }
  $('#banner').addEventListener('click', () => { Provider.altUntil = 0; load(); });

  /* ---------- Zeitrahmen ---------- */
  const tfBox = $('#tfs');
  tfBox.innerHTML = TFS.map(t => `<button data-tf="${t.id}">${t.label}</button>`).join('');
  function markTf() { tfBox.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.tf === state.tf)); }
  tfBox.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || b.dataset.tf === state.tf) return;
    state.tf = b.dataset.tf; store.set('tf', state.tf); markTf(); load();
  });
  markTf();
  // Weicher Rand zeigt an, dass die Zeitrahmenleiste weiterscrollt; der aktive Zeitrahmen wird sichtbar gehalten
  function tfEdges() {
    const l = tfBox.scrollLeft > 2, r = tfBox.scrollLeft + tfBox.clientWidth < tfBox.scrollWidth - 2;
    tfBox.classList.toggle('more-l', l); tfBox.classList.toggle('more-r', r);
  }
  tfBox.addEventListener('scroll', tfEdges, { passive: true });
  window.addEventListener('resize', tfEdges);
  { const on = tfBox.querySelector('button.on'); if (on && on.scrollIntoView) try { on.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) { } }
  setTimeout(tfEdges, 0);

  /* ---------- Werkzeugleiste ---------- */
  function setToolUI(t) {
    document.querySelectorAll('#tools .tool[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === (t || '')));
  }
  $('#tools').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    // Text-Knopf bei markierter Zeichnung: Beschriftung bearbeiten
    if (b.id === 'text-btn' && chart.selected()) { textSheet(chart.selected()); return; }
    if (b.dataset.tool !== undefined) {
      const t = b.dataset.tool || null;
      chart.setTool(t); chart.select(null); setToolUI(t);
      if (t) toast(TOASTS[t]);
    }
  });
  $('#magnet').classList.toggle('on', state.magnet);
  $('#magnet').addEventListener('click', () => {
    state.magnet = !state.magnet; chart.magnet = state.magnet; store.set('magnet', state.magnet);
    $('#magnet').classList.toggle('on', state.magnet);
    toast(state.magnet ? (EN ? 'Magnet on: snaps to candle values' : 'Magnet an: rastet an Kerzenwerten ein') : (EN ? 'Magnet off' : 'Magnet aus'));
  });
  $('#trash').addEventListener('click', () => chart.deleteSelected());
  $('#trash').addEventListener('contextmenu', e => { e.preventDefault(); });
  let trashHold;
  $('#trash').addEventListener('pointerdown', () => { trashHold = setTimeout(() => { if (confirm((EN ? 'Delete all drawings for this market?' : 'Alle Zeichnungen für diesen Markt löschen?'))) chart.clearDrawings(); }, 900); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => $('#trash').addEventListener(ev, () => clearTimeout(trashHold)));
  $('#to-now').addEventListener('click', () => { chart.rightOff = 6; chart._viewChanged(); chart.dirty = true; });

  /* ---------- Text und Beschriftung ---------- */
  const LBL_COLORS = ['#e8eefb', '#8b7cff', '#4cc9f0', '#2ee6a6', '#ffb547', '#ff5d73', '#f472b6'];
  const LBL_DEF = { hline: '#ffb547', trend: '#8b7cff', rect: '#4cc9f0', fib: '#c5cddb', text: '#e8eefb' };
  const TYPE_NAME = { hline: (EN ? 'Line' : 'Linie'), trend: (EN ? 'Trend line' : 'Trendlinie'), rect: (EN ? 'Zone' : 'Zone'), fib: (EN ? 'Fibonacci' : 'Fibonacci') };
  // d: vorhandene Zeichnung oder (isNew) Entwurf { type: 'text', a }
  function textSheet(d, isNew) {
    const isText = d.type === 'text';
    const cur = isText ? { t: d.text || '', c: d.color, z: d.size || 'm' } : { t: d.label || '', c: d.lcolor, z: d.lsize || 's' };
    let col = cur.c || LBL_DEF[d.type] || LBL_COLORS[0], size = cur.z;
    const node = el((EN ? `<div>
      <textarea id="lbl-t" class="ask" rows="${isText ? 3 : 2}" maxlength="200" placeholder="${isText ? 'Text, e.g. "Resistance" or "Breakout expected"' : 'Label, e.g. "Support 1" or "Head and shoulders"'}"></textarea>
      <div class="lbl-row"><span class="k">Color</span>${LBL_COLORS.map(c => `<button class="lbl-col" data-c="${c}" style="background:${c}" aria-label="Color ${c}"></button>`).join('')}</div>
      <div class="lbl-row"><span class="k">Size</span>${[['s', 'Small'], ['m', 'Medium'], ['l', 'Large']].map(([k, n]) => `<button class="lbl-sz" data-z="${k}">${n}</button>`).join('')}</div>
      <div class="lbl-btns">
        <button class="cta" id="lbl-ok">${isNew ? 'Place text' : 'Apply'}</button>
        ${!isNew && (isText || d.label) ? `<button class="cta ghost del" id="lbl-del">${isText ? 'Delete' : 'Remove'}</button>` : ''}
      </div>
      ${!isText ? '<p><small style="color:var(--muted)">The label stays attached to the drawing and moves with it. Empty field = no label.</small></p>' : '<p><small style="color:var(--muted)">Drag the selected text with your finger, tap it to edit. Multiple lines possible.</small></p>'}
    </div>` : `<div>
      <textarea id="lbl-t" class="ask" rows="${isText ? 3 : 2}" maxlength="200" placeholder="${isText ? 'Text, z. B. „Widerstand“ oder „Ausbruch erwartet“' : 'Beschriftung, z. B. „Unterstützung 1“ oder „Schulter-Kopf-Schulter“'}"></textarea>
      <div class="lbl-row"><span class="k">Farbe</span>${LBL_COLORS.map(c => `<button class="lbl-col" data-c="${c}" style="background:${c}" aria-label="Farbe ${c}"></button>`).join('')}</div>
      <div class="lbl-row"><span class="k">Größe</span>${[['s', 'Klein'], ['m', 'Mittel'], ['l', 'Groß']].map(([k, n]) => `<button class="lbl-sz" data-z="${k}">${n}</button>`).join('')}</div>
      <div class="lbl-btns">
        <button class="cta" id="lbl-ok">${isNew ? 'Text setzen' : 'Übernehmen'}</button>
        ${!isNew && (isText || d.label) ? `<button class="cta ghost del" id="lbl-del">${isText ? 'Löschen' : 'Entfernen'}</button>` : ''}
      </div>
      ${!isText ? '<p><small style="color:var(--muted)">Die Beschriftung bleibt an der Zeichnung und wandert beim Verschieben mit. Leeres Feld = keine Beschriftung.</small></p>' : '<p><small style="color:var(--muted)">Markierten Text mit dem Finger verschieben, antippen zum Bearbeiten. Mehrere Zeilen möglich.</small></p>'}
    </div>`));
    const ta = $('#lbl-t', node);
    ta.value = cur.t;
    const paint = () => {
      node.querySelectorAll('.lbl-col').forEach(b => b.classList.toggle('on', b.dataset.c.toLowerCase() === String(col).toLowerCase()));
      node.querySelectorAll('.lbl-sz').forEach(b => b.classList.toggle('on', b.dataset.z === size));
    };
    node.querySelectorAll('.lbl-col').forEach(b => b.onclick = () => { col = b.dataset.c; paint(); });
    node.querySelectorAll('.lbl-sz').forEach(b => b.onclick = () => { size = b.dataset.z; paint(); });
    paint();
    const apply = () => {
      let t = ta.value.replace(/\r/g, '').trim();
      if (!isText) t = t.replace(/\s*\n\s*/g, ' ');
      const c = col === LBL_DEF[d.type] ? null : col;
      if (isText) {
        if (!t) { if (!isNew) { chart.select(d.id); chart.deleteSelected(); } closeSheet(); return; }
        if (isNew) chart.addText(d.a, { text: t, color: c || undefined, size });
        else chart.updateDrawing(d.id, { text: t, color: c, size });
      } else {
        chart.updateDrawing(d.id, t ? { label: t, lcolor: c, lsize: size === 's' ? null : size } : { label: null, lcolor: null, lsize: null });
        chart.select(null);   // danach ist der Text-Knopf wieder frei für freien Text
      }
      closeSheet();
    };
    $('#lbl-ok', node).onclick = apply;
    const del = $('#lbl-del', node);
    if (del) del.onclick = () => {
      if (isText) { chart.select(d.id); chart.deleteSelected(); }
      else chart.updateDrawing(d.id, { label: null, lcolor: null, lsize: null });
      closeSheet();
    };
    if (!isText) ta.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
    openSheet(isText ? (isNew ? (EN ? 'Insert text' : 'Text einfügen') : (EN ? 'Edit text' : 'Text bearbeiten')) : (EN ? 'Label · ' : 'Beschriftung · ') + (TYPE_NAME[d.type] || (EN ? 'Drawing' : 'Zeichnung')), node);
    setTimeout(() => { try { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } catch (_) { } }, 120);
  }

  /* ---------- Sheets ---------- */
  let sheetOpen = false, sheetCleanup = null;
  function openSheet(title, node, cleanup) {
    $('#sheet-title').textContent = title;
    if (sheetCleanup) { const c = sheetCleanup; sheetCleanup = null; try { c(); } catch (e) { } }
    const body = $('#sheet-body');
    body.innerHTML = '';
    body.appendChild(node);
    resetSheetPos();
    body.scrollTop = 0;
    $('#sheet').classList.remove('hidden');
    $('#backdrop').classList.remove('hidden');
    sheetOpen = true; sheetCleanup = cleanup || null;
  }
  function closeSheet() {
    clearTimeout(sheetAnimT);
    $('#sheet').classList.add('hidden');
    $('#backdrop').classList.add('hidden');
    resetSheetPos();
    sheetOpen = false;
    if (sheetCleanup) { sheetCleanup(); sheetCleanup = null; }
  }
  $('#backdrop').addEventListener('click', closeSheet);

  /* Fenster nach unten wegziehen: am Griff/Titel jederzeit, im Inhalt sobald er ganz oben steht */
  let sheetAnimT = 0;
  function resetSheetPos() {
    const s = $('#sheet'), b = $('#backdrop');
    s.style.transition = ''; s.style.transform = '';
    b.style.transition = ''; b.style.opacity = '';
  }
  function setSheetPos(dy, animate) {
    const s = $('#sheet'), b = $('#backdrop');
    const tr = animate ? 'transform 0.2s ease-out' : 'none';
    s.style.transition = tr; b.style.transition = animate ? 'opacity 0.2s ease-out' : 'none';
    s.style.transform = dy > 0 ? 'translateY(' + dy + 'px)' : '';
    b.style.opacity = String(Math.max(0, 1 - dy / Math.max(1, s.offsetHeight)));
  }
  function dismissSheetAnimated() {
    const s = $('#sheet');
    setSheetPos(s.offsetHeight + 20, true);
    clearTimeout(sheetAnimT);
    sheetAnimT = setTimeout(() => { if (sheetOpen) closeSheet(); }, 210);
  }
  (function initSheetDrag() {
    const sheet = $('#sheet'), body = $('#sheet-body');
    let startY = 0, startX = 0, lastY = 0, lastT = 0, vel = 0;
    let mode = null; // null = noch offen, 'drag' = Fenster ziehen, 'scroll' = Inhalt scrollen
    let fromHeader = false, tracking = false;
    sheet.addEventListener('touchstart', e => {
      if (!sheetOpen || e.touches.length !== 1) { tracking = false; return; }
      const t = e.touches[0];
      tracking = true; mode = null;
      fromHeader = !body.contains(e.target);
      startY = lastY = t.clientY; startX = t.clientX; lastT = e.timeStamp; vel = 0;
      clearTimeout(sheetAnimT);
    }, { passive: true });
    sheet.addEventListener('touchmove', e => {
      if (!tracking) return;
      if (e.touches.length !== 1) { if (mode === 'drag') setSheetPos(0, true); tracking = false; return; }
      const t = e.touches[0], dy = t.clientY - startY, dx = t.clientX - startX;
      if (mode === null) {
        if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
        const sel = window.getSelection && window.getSelection();
        const selecting = sel && !sel.isCollapsed && String(sel).length > 0;
        const atTop = body.scrollTop <= 0;
        if (dy > 0 && Math.abs(dy) > Math.abs(dx) && !selecting && (fromHeader || atTop)) {
          mode = 'drag'; startY = t.clientY; // ab hier gleichmäßig mitziehen
        } else {
          mode = 'scroll';
        }
      }
      if (mode !== 'drag') return;
      e.preventDefault();
      const d = Math.max(0, t.clientY - startY);
      const dt = Math.max(1, e.timeStamp - lastT);
      vel = 0.7 * vel + 0.3 * ((t.clientY - lastY) / dt);
      lastY = t.clientY; lastT = e.timeStamp;
      setSheetPos(d, false);
    }, { passive: false });
    const end = () => {
      if (!tracking) return;
      tracking = false;
      if (mode !== 'drag') return;
      const d = Math.max(0, lastY - startY);
      const h = sheet.offsetHeight;
      if (d > Math.min(160, h * 0.3) || (vel > 0.5 && d > 20)) dismissSheetAnimated();
      else setSheetPos(0, true);
      mode = null;
    };
    sheet.addEventListener('touchend', end);
    sheet.addEventListener('touchcancel', end);
  })();
  const el = html => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d; };

  /* Märkte / Watchlist */
  const tickCache = {};
  $('#sym-btn').addEventListener('click', openSymbols);
  function openSymbols() {
    const root = el((EN ? `<div><input class="search" id="q" placeholder="Search market, e.g. KAS or PEPEUSDT" autocomplete="off" autocapitalize="characters" spellcheck="false"><div id="mtools" class="mtools"></div><div id="mstat" class="mstat"></div><div id="list"></div></div>` : `<div><input class="search" id="q" placeholder="Markt suchen, z. B. KAS oder PEPEUSDT" autocomplete="off" autocapitalize="characters" spellcheck="false"><div id="mtools" class="mtools"></div><div id="mstat" class="mstat"></div><div id="list"></div></div>`));
    const input = $('#q', root), list = $('#list', root), mstat = $('#mstat', root), mtools = $('#mtools', root);
    /* Sortierung und Quote-Filter (ab 1.58, gemerkt): vol = 24h-Umsatz, up = 24h-% absteigend, down = 24h-% aufsteigend.
       Bei %-Sortierung zählen alle Märkte (auch die der Watchlist) und jede Zeile trägt ihren Rang. */
    const SORTS = [['vol', EN ? 'Volume' : 'Umsatz'], ['up', EN ? '% ▲ Gainers' : '% ▲ Gewinner'], ['down', EN ? '% ▼ Losers' : '% ▼ Verlierer']];
    const QF = ['', 'USDT', 'USDC', 'FDUSD', 'EUR', 'USD', 'BTC', 'ETH', 'BNB', 'TRY'];
    // Börsen-Filter (ab 1.60): alle Börsen, nur Binance-Spot oder eine der weiteren Börsen
    const XF = [['', EN ? 'All exchanges' : 'Alle Börsen'], ['binance', 'Binance']].concat(XC.list.map(x => [x.id, x.short]));
    let sortBy = store.get('msort', 'vol'), qf = store.get('mquote', ''), xf = store.get('mexch', '');
    if (!SORTS.some(x => x[0] === sortBy)) sortBy = 'vol';
    if (!QF.includes(qf)) qf = '';
    if (!XF.some(x => x[0] === xf)) xf = '';
    const drawTools = () => {
      mtools.innerHTML = `<div class="seg">${SORTS.map(([k, n]) => `<button data-sort="${k}" class="${k === sortBy ? 'on' : ''}">${n}</button>`).join('')}</div>` +
        `<div class="chips">${QF.map(q => `<button class="chip ${q === qf ? 'on' : ''}" data-qf="${q}">${q || (EN ? 'All' : 'Alle')}</button>`).join('')}</div>` +
        `<div class="chips">${XF.map(([k, n]) => `<button class="chip ${k === xf ? 'on' : ''}" data-xf="${k}">${esc(n)}</button>`).join('')}</div>`;
    };
    drawTools();
    mtools.addEventListener('click', e => {
      const a = e.target.closest('[data-sort]'), c = e.target.closest('[data-qf]'), x = e.target.closest('[data-xf]');
      if (a) { sortBy = a.dataset.sort; store.set('msort', sortBy); }
      else if (c) { qf = c.dataset.qf; store.set('mquote', qf); }
      else if (x) { xf = x.dataset.xf; store.set('mexch', xf); }
      else return;
      limit = PAGE; drawTools(); render(); $('#sheet-body').scrollTop = 0;
    });
    const exOf = s => { const p = XC.parse(s); return p ? p.ex.id : 'binance'; };
    const qOk = s => (!qf || splitSym(s)[1] === qf) && (!xf || exOf(s) === xf);
    const pctOf = s => { const t = tickCache[s]; return t && isFinite(t.pct) && t.qv > 0 ? t.pct : null; };
    // Märkte ohne Kurs oder ohne Umsatz stehen bei %-Sortierung am Ende
    const byPct = (a, b) => {
      const x = pctOf(a), y = pctOf(b);
      if (x == null || y == null) return x == null && y == null ? vol(b) - vol(a) : x == null ? 1 : -1;
      return (sortBy === 'up' ? y - x : x - y) || vol(b) - vol(a);
    };
    let ranks = null;
    const PAGE = 150;
    let timer, live = null, limit = PAGE, patchT = null;
    const qPrio = q => { const i = QUOTES.indexOf(q); return i < 0 ? 99 : i; };
    const vol = s => (tickCache[s] && tickCache[s].qv) || 0;
    const priceCells = s => {
      const t = tickCache[s], cls = t ? (t.pct >= 0 ? 'up' : 'down') : '';
      return `<div class="rp">${t ? fmt(t.price, autoDec(t.price)) : '–'}</div>` +
        `<div class="rc ${cls}">${t ? (t.pct >= 0 ? '+' : '') + fmt(t.pct, 2) + ' %' : '–'}</div>`;
    };
    const row = s => {
      const [b, q] = splitSym(s), fav = state.favs.includes(s), e = esc(s);
      const rk = ranks && ranks.has(s) ? `<div class="rk">${ranks.get(s)}</div>` : '';
      return `<div class="row" data-s="${e}">${rk}<div class="rs">${esc(b)}<i>${q ? '/' + esc(q) : ''}</i><span class="xb">${esc(XC.label(s))}</span></div>` + priceCells(s) +
        (EN ? `<button class="star ${fav ? 'on' : ''}" data-star="${e}" aria-label="Favorite">${fav ? '★' : '☆'}</button></div>` : `<button class="star ${fav ? 'on' : ''}" data-star="${e}" aria-label="Favorit">${fav ? '★' : '☆'}</button></div>`);
    };
    const more = n => n > 0 ? `<button class="cta ghost more" data-more="1">${EN ? 'Show ' + n + ' more' : n + ' weitere anzeigen'}</button>` : '';
    const status = () => {
      const n = Markets.list.length, nx = XC.loadedCount() + (Markets.bn.length ? 1 : 0);
      mstat.textContent = n ? (EN ? `${n.toLocaleString(LOC)} markets on ${nx} exchange${nx === 1 ? '' : 's'}` : `${n.toLocaleString(LOC)} Märkte von ${nx} Börse${nx === 1 ? '' : 'n'}`) + (Markets.loading ? (EN ? ' · updating …' : ' · wird aktualisiert …') : '')
        : (Markets.loading ? (EN ? 'Loading all markets …' : 'Lade alle Märkte …') : (EN ? 'Market list not loaded – default selection only' : 'Marktliste nicht geladen – nur Standardauswahl'));
    };
    const norm = v => v.trim().toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');
    const render = () => {
      status();
      const q = norm(input.value);
      const all = Markets.symbols();
      let html = '';
      const pctMode = sortBy !== 'vol';
      // Rangliste über das gesamte Angebot (mit Quote-Filter), unabhängig von Suche und Watchlist
      ranks = null;
      if (pctMode) { ranks = new Map(); all.filter(qOk).sort(byPct).forEach((s, i) => { if (pctOf(s) != null) ranks.set(s, i + 1); }); }
      const qTxt = qf ? ' · ' + qf : '';
      const sortTxt = sortBy === 'up' ? (EN ? 'by 24h change, highest first' : 'nach 24h-Änderung, höchste zuerst') : sortBy === 'down' ? (EN ? 'by 24h change, lowest first' : 'nach 24h-Änderung, niedrigste zuerst') : (EN ? 'by 24h volume' : 'nach 24h-Umsatz');
      if (!q) {
        if (!pctMode) html += `<div class="sec">Watchlist</div>` + (state.favs.length ? state.favs.map(row).join('') : (EN ? '<div class="row">Still empty – tap ☆ on a market</div>' : '<div class="row">Noch leer – tippe ☆ bei einem Markt</div>'));
        const rest = all.filter(s => qOk(s) && (pctMode || !state.favs.includes(s))).sort(pctMode ? byPct : (a, b) => vol(b) - vol(a) || (a < b ? -1 : 1));
        html += (EN ? `<div class="sec">All markets (${rest.length.toLocaleString(LOC)}${qTxt}, ${sortTxt})</div>` : `<div class="sec">Alle Märkte (${rest.length.toLocaleString(LOC)}${qTxt}, ${sortTxt})</div>`) + rest.slice(0, limit).map(row).join('') + more(rest.length - limit);
        if (pctMode && !Object.keys(tickCache).length) html += (EN ? '<div class="row">Loading prices …</div>' : '<div class="row">Lade Kurse …</div>');
      } else {
        // Verglichen wird Basis + Gegenwährung (z. B. KASUSDT), damit Märkte aller Börsen gleich behandelt werden
        const score = s => {
          const [b, qt] = splitSym(s), k = b + qt;
          if (k === q) return 0; if (b === q) return 1; if (k.startsWith(q)) return 2; if (b.startsWith(q)) return 3;
          if (k.includes(q)) return 4; return -1;
        };
        const hits = [];
        for (const s of all) { if (!qOk(s)) continue; const sc = score(s); if (sc >= 0) hits.push([sc, s]); }
        if (pctMode) hits.sort((x, y) => byPct(x[1], y[1]));
        else hits.sort((x, y) => x[0] - y[0] || qPrio(splitSym(x[1])[1]) - qPrio(splitSym(y[1])[1]) || vol(y[1]) - vol(x[1]) || (x[1] < y[1] ? -1 : 1));
        if (hits.length) html += (EN ? `<div class="sec">${hits.length} result${hits.length === 1 ? '' : 's'}${qTxt}${pctMode ? ', ' + sortTxt : ''}</div>` : `<div class="sec">${hits.length} Treffer${qTxt}${pctMode ? ', ' + sortTxt : ''}</div>`) + hits.slice(0, limit).map(h => row(h[1])).join('') + more(hits.length - limit);
        if (!all.includes(q) && q.length >= 5) html += (EN ? `<div class="sec">Custom symbol</div>` : `<div class="sec">Eigenes Symbol</div>`) + row(q);
        if (!html) html = (EN ? '<div class="row">Nothing found</div>' : '<div class="row">Nichts gefunden</div>');
      }
      list.innerHTML = html;
    };
    const rerender = () => { if (!sheetOpen || !list.isConnected) return; const y = $('#sheet-body').scrollTop; render(); $('#sheet-body').scrollTop = y; };
    // Nur Preis/Änderung der angezeigten Zeilen aktualisieren (kein Neuaufbau der Liste)
    const patch = () => {
      patchT = null;
      if (!sheetOpen || !list.isConnected) return;
      list.querySelectorAll('.row[data-s]').forEach(r => {
        const t = tickCache[r.dataset.s]; if (!t) return;
        const p = r.querySelector('.rp'), c = r.querySelector('.rc');
        const pt = fmt(t.price, autoDec(t.price)), ct = (t.pct >= 0 ? '+' : '') + fmt(t.pct, 2) + ' %';
        if (p && p.textContent !== pt) p.textContent = pt;
        if (c && c.textContent !== ct) { c.textContent = ct; c.className = 'rc ' + (t.pct >= 0 ? 'up' : 'down'); }
      });
    };
    // Kurse aller Börsen parallel holen; jede Antwort fließt sofort ein (Neuaufbau höchstens alle 0,4 s)
    let soonT = null;
    const soon = () => { if (!soonT) soonT = setTimeout(() => { soonT = null; rerender(); }, 400); };
    const take = a => { a.forEach(t => { tickCache[t.symbol] = t; }); soon(); };
    const refreshExt = () => Promise.all(XC.list.map(x => XC.tickersOf(x.id).then(take).catch(() => { })));
    const refresh = async () => {
      const bn = Provider.allTickers().then(take).catch(async () => {
        try { take(await Provider.tickers(state.favs.length ? state.favs : DEFAULT_FAVS)); } catch (e2) { }
      });
      await Promise.all([bn, refreshExt()]);
      timer = setTimeout(refresh, 60000);
    };
    const onMarkets = () => { rerender(); refreshExt(); };
    Markets.listeners.push(onMarkets);
    list.addEventListener('click', e => {
      if (e.target.closest('[data-more]')) { limit += 300; rerender(); return; }
      const star = e.target.closest('[data-star]');
      if (star) {
        const s = star.dataset.star;
        state.favs = state.favs.includes(s) ? state.favs.filter(x => x !== s) : state.favs.concat(s);
        store.set('favs', state.favs);
        rerender();
        return;
      }
      const r = e.target.closest('.row[data-s]');
      if (!r) return;
      closeSheet();
      if (r.dataset.s !== state.symbol) { state.symbol = r.dataset.s; store.set('symbol', state.symbol); load(); }
    });
    input.addEventListener('input', () => { limit = PAGE; render(); $('#sheet-body').scrollTop = 0; });
    render();
    openSheet((EN ? 'Markets' : 'Märkte'), root, () => {
      clearTimeout(timer); clearTimeout(patchT); clearTimeout(soonT); clearInterval(resortIv);
      if (live) { live.close(); live = null; }
      Markets.listeners = Markets.listeners.filter(f => f !== onMarkets);
    });
    Markets.ensure().then(status);
    status();
    refresh();
    live = Provider.allStream(a => {
      a.forEach(t => { const o = tickCache[t.symbol]; tickCache[t.symbol] = o ? Object.assign({}, o, t) : t; });
      if (!patchT) patchT = setTimeout(patch, 1000);
    });
    // Bei %-Sortierung die Reihenfolge alle 15 s neu bilden (Live-Kurse verschieben die Ränge), nicht während der Finger scrollt
    let touching = false;
    root.addEventListener('touchstart', () => { touching = true; }, { passive: true });
    root.addEventListener('touchend', () => { touching = false; }, { passive: true });
    const resortIv = setInterval(() => { if (sortBy !== 'vol' && !touching) rerender(); }, 15000);
  }

  /* Indikatoren (ab 1.50: mehrere Durchschnitte, Quelle, Farbe, Stärke; Zahnrad klappt die Einstellungen auf) */
  $('#ind-btn').addEventListener('click', () => {
    const root = el('<div class="indsheet"></div>'), open = {};
    const apply = () => { store.set('ind', ind); chart.setIndicators(ind); };
    const sel = (path, cur, opts) => `<select data-p="${path}">${opts.map(([v, t]) => `<option value="${v}"${String(v) === String(cur) ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
    const num = (path, v, min, max, step) => `<input type="number" inputmode="${step < 1 ? 'decimal' : 'numeric'}" min="${min}" max="${max}" step="${step}" value="${v}" data-p="${path}">`;
    const cols = (path, cur) => (EN ? `<div class="lbl-row"><span class="k">Color</span>${IND.COLORS.map(c => `<button class="lbl-col${c.toLowerCase() === String(cur).toLowerCase() ? ' on' : ''}" style="background:${c}" data-col="${path}" data-v="${c}" aria-label="Color"></button>`).join('')}</div>` : `<div class="lbl-row"><span class="k">Farbe</span>${IND.COLORS.map(c => `<button class="lbl-col${c.toLowerCase() === String(cur).toLowerCase() ? ' on' : ''}" style="background:${c}" data-col="${path}" data-v="${c}" aria-label="Farbe"></button>`).join('')}</div>`);
    const SRCS = Object.keys(IND.SRC_NAMES).map(k => [k, IND.SRC_NAMES[k]]);
    const WIDTHS = [[1, (EN ? 'thin' : 'dünn')], [1.4, 'normal'], [2, (EN ? 'bold' : 'kräftig')], [3, (EN ? 'thick' : 'dick')]];
    const MAT = [['sma', 'SMA'], ['ema', 'EMA'], ['wma', 'WMA'], ['hma', 'HMA']];
    const gear = (id, on) => (EN ? `<button class="gear${on ? ' on' : ''}" data-tg="${id}" aria-label="Settings">⚙</button>` : `<button class="gear${on ? ' on' : ''}" data-tg="${id}" aria-label="Einstellungen">⚙</button>`);
    const de = v => String(v).replace('.', EN ? '.' : ',');
    const FIX = [
      { k: 'bb', name: (EN ? 'Bollinger Bands' : 'Bollinger-Bänder'), sub: g => (EN ? `Period ${g.n} · ${de(g.k)} σ · ${IND.SRC_NAMES[g.src]}` : `Periode ${g.n} · ${de(g.k)} σ · ${IND.SRC_NAMES[g.src]}`), f: [['n', (EN ? 'Period' : 'Periode'), 2, 1000, 1], ['k', (EN ? 'Factor σ' : 'Faktor σ'), 0.1, 10, 0.1]], src: 1, col: 1 },
      { k: 'vwap', name: 'VWAP', sub: () => (EN ? 'Volume-weighted average price' : 'Volumengewichteter Durchschnittskurs'), anchor: 1, col: 1, w: 1 },
      { k: 'ichi', name: 'Ichimoku', sub: g => `Tenkan ${g.a} · Kijun ${g.b} · Senkou B ${g.c}`, f: [['a', 'Tenkan', 1, 1000, 1], ['b', 'Kijun', 1, 1000, 1], ['c', 'Senkou B', 1, 1000, 1]] },
      { k: 'vol', name: (EN ? 'Volume' : 'Volumen'), sub: () => (EN ? 'Trading volume at the bottom of the chart' : 'Handelsvolumen am Chartboden') },
      { k: 'rsi', name: 'RSI', sub: g => (EN ? `Period ${g.n} · ${IND.SRC_NAMES[g.src]} (separate pane)` : `Periode ${g.n} · ${IND.SRC_NAMES[g.src]} (eigenes Fenster)`), f: [['n', (EN ? 'Period' : 'Periode'), 2, 1000, 1]], src: 1, col: 1 },
      { k: 'macd', name: 'MACD', sub: g => (EN ? `${g.f} / ${g.s} / ${g.sig} · ${IND.SRC_NAMES[g.src]} (separate pane)` : `${g.f} / ${g.s} / ${g.sig} · ${IND.SRC_NAMES[g.src]} (eigenes Fenster)`), f: [['f', (EN ? 'Fast' : 'Schnell'), 1, 1000, 1], ['s', (EN ? 'Slow' : 'Langsam'), 2, 1000, 1], ['sig', 'Signal', 1, 1000, 1]], src: 1 },
      { k: 'stoch', name: (EN ? 'Stochastic' : 'Stochastik'), sub: g => (EN ? `%K ${g.n} · Smoothing ${g.s} · %D ${g.d} (separate pane)` : `%K ${g.n} · Glättung ${g.s} · %D ${g.d} (eigenes Fenster)`), f: [['n', '%K', 1, 1000, 1], ['s', (EN ? 'Smoothing' : 'Glättung'), 1, 1000, 1], ['d', '%D', 1, 1000, 1]] },
      { k: 'atr', name: 'ATR', sub: g => (EN ? `Period ${g.n} · volatility range (separate pane)` : `Periode ${g.n} · Schwankungsbreite (eigenes Fenster)`), f: [['n', (EN ? 'Period' : 'Periode'), 1, 1000, 1]], col: 1 }
    ];
    const FCOL = { vol: '#7b8598', ichi: '#4cc9f0', macd: '#4cc9f0', stoch: '#4cc9f0' };
    const render = () => {
      let h = (EN ? '<div class="sec">Moving averages</div>' : '<div class="sec">Gleitende Durchschnitte</div>');
      ind.ma.forEach((m, i) => {
        const id = 'ma.' + i;
        h += `<div class="opt indrow"><span class="dot" style="background:${m.color}"></span>${sel(id + '.type', m.type, MAT)}${num(id + '.n', m.n, 2, 1000, 1)}<span class="nm"></span>${gear(id, open[id])}<div class="sw ${m.on ? 'on' : ''}" data-sw="${id}"></div></div>`;
        if (open[id]) h += (EN ? `<div class="inddet"><div class="lbl-row"><span class="k">Source</span>${sel(id + '.src', m.src, SRCS)}<span class="k">Width</span>${sel(id + '.w', m.w, WIDTHS)}</div>${cols(id + '.color', m.color)}<button class="lbl-sz del" data-del="${i}">Remove line</button></div>` : `<div class="inddet"><div class="lbl-row"><span class="k">Quelle</span>${sel(id + '.src', m.src, SRCS)}<span class="k">Stärke</span>${sel(id + '.w', m.w, WIDTHS)}</div>${cols(id + '.color', m.color)}<button class="lbl-sz del" data-del="${i}">Linie entfernen</button></div>`);
      });
      h += ind.ma.length < 10 ? (EN ? '<button class="cta ghost more" data-add="1">+ Add moving average</button>' : '<button class="cta ghost more" data-add="1">+ Durchschnitt hinzufügen</button>') : (EN ? '<div class="mstat">At most 10 moving averages.</div>' : '<div class="mstat">Höchstens 10 Durchschnitte.</div>');
      h += (EN ? '<div class="sec">More indicators</div>' : '<div class="sec">Weitere Indikatoren</div>');
      for (const d of FIX) {
        const g = ind[d.k], has = d.f || d.src || d.col || d.anchor;
        h += `<div class="opt"><span class="dot" style="background:${g.color || FCOL[d.k] || '#7b8598'}"></span><div class="nm">${d.name}<small>${d.sub(g)}</small></div>${has ? gear(d.k, open[d.k]) : ''}<div class="sw ${g.on ? 'on' : ''}" data-sw="${d.k}"></div></div>`;
        if (!open[d.k] || !has) continue;
        h += '<div class="inddet">';
        if (d.f) h += `<div class="lbl-row">${d.f.map(([key, lab, mn, mx, st]) => `<span class="k">${lab}</span>${num(d.k + '.' + key, g[key], mn, mx, st)}`).join('')}</div>`;
        if (d.src || d.anchor || d.w) h += '<div class="lbl-row">' + (d.src ? (EN ? `<span class="k">Source</span>${sel(d.k + '.src', g.src, SRCS)}` : `<span class="k">Quelle</span>${sel(d.k + '.src', g.src, SRCS)}`) : '') +
          (d.anchor ? (EN ? `<span class="k">Reset</span>${sel(d.k + '.anchor', g.anchor, [['auto', 'Automatic'], ['d', 'Daily'], ['w', 'Weekly'], ['m', 'Monthly'], ['y', 'Yearly']])}` : `<span class="k">Neustart</span>${sel(d.k + '.anchor', g.anchor, [['auto', 'Automatisch'], ['d', 'Täglich'], ['w', 'Wöchentlich'], ['m', 'Monatlich'], ['y', 'Jährlich']])}`) : '') +
          (d.w ? (EN ? `<span class="k">Width</span>${sel(d.k + '.w', g.w, WIDTHS)}` : `<span class="k">Stärke</span>${sel(d.k + '.w', g.w, WIDTHS)}`) : '') + '</div>';
        if (d.anchor) h += (EN ? '<div class="mstat">Automatic: below 1D daily, on 1D monthly, on 1W yearly. Each reset at 00:00 UTC. The line only starts once the section is loaded from its beginning.</div>' : '<div class="mstat">Automatisch: unter 1T täglich, bei 1T monatlich, bei 1W jährlich. Neustart jeweils 00:00 UTC. Die Linie beginnt erst, wenn der Abschnitt von Anfang an geladen ist.</div>');
        if (d.col) h += cols(d.k + '.color', g.color);
        h += '</div>';
      }
      h += (EN ? `<div class="sec">Scale</div><div class="opt"><div class="nm">Fit scale to indicators<small>Lines in the price pane count towards the automatic price scale</small></div><div class="sw ${ind.fit ? 'on' : ''}" data-sw="fit"></div></div>` : `<div class="sec">Skala</div><div class="opt"><div class="nm">Skala an Indikatoren anpassen<small>Linien im Kursfenster zählen für die automatische Preisskala mit</small></div><div class="sw ${ind.fit ? 'on' : ''}" data-sw="fit"></div></div>`);
      const y = $('#sheet-body').scrollTop;
      root.innerHTML = h;
      $('#sheet-body').scrollTop = y;
    };
    const at = path => { const p = path.split('.'); let o = ind; for (let i = 0; i < p.length - 1; i++) o = o[p[i]]; return [o, p[p.length - 1]]; };
    root.addEventListener('click', e => {
      const t = e.target;
      const sw = t.closest('[data-sw]'), tg = t.closest('[data-tg]'), col = t.closest('[data-col]'), del = t.closest('[data-del]');
      if (sw) {
        if (sw.dataset.sw === 'fit') ind.fit = !ind.fit;
        else { const [o, k] = at(sw.dataset.sw + '.on'); o[k] = !o[k]; }
        apply(); render();
      } else if (tg) { open[tg.dataset.tg] = !open[tg.dataset.tg]; render(); }
      else if (col) { const [o, k] = at(col.dataset.col); o[k] = col.dataset.v; apply(); render(); }
      else if (del) { ind.ma.splice(+del.dataset.del, 1); for (const k in open) if (k.startsWith('ma.')) delete open[k]; apply(); render(); }
      else if (t.closest('[data-add]')) {
        const used = ind.ma.map(m => m.color.toLowerCase());
        ind.ma.push({ type: 'ema', n: 200, src: 'c', color: IND.COLORS.find(c => !used.includes(c)) || IND.COLORS[ind.ma.length % IND.COLORS.length], w: 1.4, on: true });
        open['ma.' + (ind.ma.length - 1)] = true;
        apply(); render();
      }
    });
    root.addEventListener('change', e => {
      const n = e.target.closest('[data-p]');
      if (!n) return;
      const [o, k] = at(n.dataset.p);
      if (n.tagName === 'SELECT') o[k] = k === 'w' ? parseFloat(n.value) : n.value;
      else {
        const mn = +n.min, mx = +n.max, int = +n.step >= 1;
        let v = parseFloat(String(n.value).replace(',', '.'));
        if (!isFinite(v)) v = o[k];
        v = Math.max(mn, Math.min(mx, int ? Math.round(v) : Math.round(v * 10) / 10));
        o[k] = v;
      }
      apply(); render();
    });
    render();
    openSheet((EN ? 'Indicators' : 'Indikatoren'), root);
  });

  /* Chart-Typ */
  $('#type-btn').addEventListener('click', () => {
    const root = el('<div></div>');
    root.innerHTML = TYPES.map(t => `<div class="opt ${t.id === state.type ? 'sel' : ''}" data-t="${t.id}"><span class="radio"></span><div class="nm">${t.name}<small>${t.sub}</small></div></div>`).join('') +
      (EN ? `<div class="sec">Price scale</div><div class="opt" data-log="1"><div class="nm">Logarithmic price scale<small>Equal distances mean equal percentage change</small></div><div class="sw ${state.log ? 'on' : ''}"></div></div>` : `<div class="sec">Preisskala</div><div class="opt" data-log="1"><div class="nm">Logarithmische Preisskala<small>Gleiche Abstände bedeuten gleiche prozentuale Änderung</small></div><div class="sw ${state.log ? 'on' : ''}"></div></div>`);
    root.addEventListener('click', e => {
      const lg = e.target.closest('[data-log]');
      if (lg) { state.log = !state.log; store.set('logy', state.log); chart.setLog(state.log); $('.sw', lg).classList.toggle('on', state.log); return; }
      const o = e.target.closest('[data-t]');
      if (!o) return;
      state.type = o.dataset.t; store.set('type', state.type); chart.setType(state.type); closeSheet();
    });
    openSheet((EN ? 'Chart type' : 'Chart-Typ'), root);
  });

  /* ---------- Elliott-Wellen ---------- */
  const EW = window.TradseeElliott, WV = window.TradseeWaves;
  const ew = Object.assign({ on: store.get('ew', false), mult: store.get('ewmult', 'auto') }, {
    scen: store.get('ewscen', 'both'), deg: store.get('ewdeg', [true, true, true, true]), levels: store.get('ewlev', true), channel: store.get('ewch', true), ctx: store.get('ewctx', true)
  });
  const HORIZONS = [
    { id: 'm1', name: 'Scalping', tf: '1m', sub: (EN ? '1m · minutes to hours' : '1m · Minuten bis Stunden') },
    { id: 'm5', name: (EN ? 'Short intraday' : 'Intraday kurz'), tf: '5m', sub: (EN ? '5m · hours' : '5m · Stunden') },
    { id: 'm15', name: 'Intraday', tf: '15m', sub: (EN ? '15m · hours to days' : '15m · Stunden bis Tage') },
    { id: 'short', name: (EN ? 'Short term' : 'Kurzfristig'), tf: '1h', sub: (EN ? '1h · hours to days' : '1h · Stunden bis Tage') },
    { id: 'swing', name: 'Swing', tf: '4h', sub: (EN ? '4h · days to weeks' : '4h · Tage bis Wochen') },
    { id: 'mid', name: (EN ? 'Medium term' : 'Mittelfristig'), tf: '1d', sub: (EN ? '1D · weeks to months' : '1T · Wochen bis Monate') },
    { id: 'long', name: (EN ? 'Long term' : 'Langfristig'), tf: '1w', sub: (EN ? '1W · months to years' : '1W · Monate bis Jahre') }
  ];
  const DEG_COL = ['#9aa7c0', '#f472b6', '#ffd23f', '#4cc9f0'];
  const DEG_TXT = ['1 2 3', 'i ii iii', '(1) (2)', '(i) (ii)'];
  const horizonOfTf = tf => (HORIZONS.find(h => h.tf === tf) || HORIZONS[3]).id;
  const scaleOf = () => ew.mult === 'auto' ? 1 : Math.max(0.15, ew.mult / 3);
  const ewOpts = () => ({ deg: ew.deg, scen: ew.scen, levels: ew.levels, channel: ew.channel, ctx: ew.ctx });
  const ewCache = {};
  // Struktur der letzten Analyse je Markt und Zeitrahmen: wird der Engine als „prev“ übergeben (Stabilitäts-Bonus),
  // damit die Zählung nicht bei jeder neuen Kerze zwischen gleichwertigen Lesarten springt
  const ewAnchor = {};
  const anchorKey = (sym, sec) => sym + '|' + sec;
  // Schwellen je Markt und Zeitrahmen (ab 1.56, dauerhaft gespeichert): Die Kalibrierung behält sie, solange sich der neue
  // Wert um höchstens eine Rasterstufe unterscheidet. So verschwinden knappe Wellen nicht, nur weil eine Kerze dazukommt.
  // Ab 1.61 mit Kerzenzahl: Schwellen aus einer anderen Datenbasis (z. B. 1000 statt 1800 Kerzen) werden nicht übernommen.
  const thrKey = (sym, sec) => 'ew.thr2.' + sym + '|' + sec;
  const prevThr = (sym, sec, n) => { const o = store.get(thrKey(sym, sec), null); return o && Array.isArray(o.t) && o.t.length === 4 && Math.abs(o.n - n) <= n * 0.03 ? o.t : null; };
  const keepAnchor = (r, sym, sec, n) => {
    if (r && r.ok && !r.none) ewAnchor[anchorKey(sym, sec)] = r.anchor || null;
    if (r && r.ok && Array.isArray(r.thrRaw) && !demo) { const o = prevThr(sym, sec, n); if (!o || o.some((x, g) => x !== r.thrRaw[g])) store.set(thrKey(sym, sec), { t: r.thrRaw, n }); }
    return r;
  };
  // Eine Zählung für Chart und Elliott-Fenster (ab 1.61): gleiche Kerzen, gleiche Einstellungen
  const countWaves = (bars, sym, sec) => keepAnchor(attachCtx(WV.analyze(bars, { scale: scaleOf(), tfSec: sec, deferHarmonize: true, prev: ewAnchor[anchorKey(sym, sec)], prevThr: prevThr(sym, sec, bars.length) }), sym), sym, sec, bars.length);
  // Feste Datenbasis der Zählung: Beim Zurückscrollen nachgeladene Kerzen ändern sie nicht
  const waveBars = () => { const d = chart.data; let i = 0; while (i < d.length && d[i].t < wvT0) i++; return d.slice(Math.max(i, d.length - HIST_BARS)); };
  // Historie für die Wellenanalyse (ab 1.56): Binance liefert höchstens 1000 Kerzen pro Abfrage. Ältere Kerzen werden
  // bis HIST_BARS nachgeladen, damit die Analyse nicht nur auf den letzten 1000 Kerzen beruht.
  const HIST_BARS = 3000;
  async function withHistory(sym, tf, bars, src) {
    let out = bars;
    for (let k = 0; k < 4 && out.length && out.length < HIST_BARS; k++) {
      let older;
      try { older = await Provider.klines(sym, tf, out[0].t * 1000 - 1, src); } catch (e) { break; }
      const first = out[0].t, add = (older || []).filter(b => b.t < first);
      if (!add.length) break;
      out = add.concat(out);
    }
    out = out.slice(-HIST_BARS);
    if (bars.src) out.src = bars.src;
    return out;
  }
  let ewLast = 0, ewTok = 0, ewSel = 'swing';

  /* ---------- Übergeordnete Zählung: Wochenkerzen der gesamten Historie (je Markt, 6 h zwischengespeichert) ---------- */
  const ctxStore = {};
  // Neu laden nach 6 h oder (ab 1.62) sobald die letzte Wochenkerze abgelaufen ist – sonst fehlte nach dem Wochenwechsel bis zu 6 h
  // lang die neue Woche. Nach einem Abruf frühestens 10 min später erneut (falls die Börse die neue Kerze noch nicht liefert).
  const ctxOld = c => {
    if (c.retry) return Date.now() >= c.retry;                 // letzter Abruf fehlgeschlagen: nach 30 min erneut
    const age = Date.now() - c.t, b = c.bars && c.bars[c.bars.length - 1];
    return age >= 6 * 3600e3 || (!!b && age >= 600e3 && Date.now() / 1000 >= b.t + 7 * 86400);
  };
  async function loadCtx(sym) {
    const c = ctxStore[sym];
    if (c && c.busy) return c.busy;                          // läuft bereits: auf denselben Abruf warten (ab 1.61, vorher sofort „keine“)
    if (c && !ctxOld(c)) return c.bars || null;
    const run = (async () => {
      try {
        const bars = await Provider.klines(sym, '1w');
        ctxStore[sym] = { t: Date.now(), bars, memo: {} };
        return bars;
      } catch (e) { ctxStore[sym] = { t: Date.now(), retry: Date.now() + 1800e3, bars: c && c.bars, memo: {} }; return null; }
    })();
    ctxStore[sym] = Object.assign({ memo: {} }, c, { busy: run });
    return run;
  }
  function ctxFor(sym, last) {
    const c = ctxStore[sym]; if (!c || !c.bars || !WV.context) return null;
    const k = String(last);                                    // ab 1.62 genauer Kurs; vorher auf 0,000001 gerundet – bei Kursen wie 0,0000166 blieb die Zählung stehen
    if (!(k in c.memo)) {
      let dn = null, up = null;
      try { dn = WV.context(c.bars, last); } catch (e) { dn = null; }
      try { up = WV.contextUp ? WV.contextUp(c.bars, last) : null; } catch (e) { up = null; }
      c.memo = { [k]: { dn, up } };
    }
    return c.memo[k];
  }
  // Übergeordnete Zählung abwärts (r.ctx, oberste Ebene der verschachtelten Zählung) und aufwärts (r.ctxUp, gleichwertige
  // zweite Lesart derselben Wochenkerzen, ab Version 1.36)
  const ctxPair = (sym, last) => ctxFor(sym, last) || { dn: null, up: null };
  function attachCtx(r, sym) {
    if (!r || !r.ok || r.none) return r;
    const cp = ctxPair(sym, r.lastPrice);
    r.ctx = cp.dn; r.ctxUp = cp.up;
    // Verschachtelte Gesamtzählung (waves5.js): erst jetzt, damit die 1W-Zählung als oberste Ebene einfließt
    if (WV.harmonize && !r._harm && r._bars) WV.harmonize(r, r._bars);
    // Erweiterte Welle 4 (ab 1.59): laufende (iv) als W-X-Y mit X über (iii) prüfen
    if (WV.ext4 && !r._ext4 && r._bars) WV.ext4(r, r._bars);
    // Führende 1W-Zählung (ab 1.42): Abwärts- und Aufwärtszählung widersprechen sich (beide nennen ihre laufende Welle [v],
    // in entgegengesetzter Richtung). Im Chart wird nur eine gezeigt, die andere bleibt im Elliott-Fenster und im Text.
    // Reihenfolge der Entscheidung:
    //  1. Die Abwärtszählung ist oberste Ebene der verschachtelten Zählung (r.ctxTop), ihr Ziel ist das Primärziel
    //     (r.ctxZoneUsed) oder es gilt nach der laufenden Gegenbewegung (r.ctxZoneDeferred) → abwärts. Die Wellen des
    //     Zeitrahmens sind dann Teilwellen der Abwärtszählung; eine Aufwärtszählung darüber widerspräche ihnen.
    //  2. Sonst die höhere Passung. Bewusst NICHT die Richtung des Primärpfades: Der zeigt oft nur die nächste Gegenbewegung
    //     (z. B. Welle 2 oder 4 aufwärts innerhalb eines Rückgangs) und würde die 1W-Lesart bei jeder Erholung umschalten.
    r.ctxLead = null; r.ctxLeadWhy = '';
    if (r.ctx && r.ctxUp) {
      if ((r.ctxTop && !r.ctxHide) || r.ctxZoneUsed || r.ctxZoneDeferred) {
        r.ctxLead = 'dn';
        r.ctxLeadWhy = r.ctxZoneUsed ? (EN ? 'its target is the target of the primary scenario' : 'ihr Ziel ist das Ziel des Primärszenarios') : r.ctxZoneDeferred ? (EN ? 'its target applies after the current counter-move' : 'ihr Ziel gilt nach der laufenden Gegenbewegung') : (EN ? 'the waves of this timeframe are its sub-waves' : 'die Wellen dieses Zeitrahmens sind ihre Teilwellen');
      } else {
        const sd = Math.min(1, r.ctx.score || 0), su = Math.min(1, r.ctxUp.score || 0);
        r.ctxLead = sd >= su ? 'dn' : 'up';
        r.ctxLeadWhy = (EN ? 'higher fit (' : 'höhere Passung (') + Math.round(Math.max(sd, su) * 100) + (EN ? ' % vs. ' : ' % gegenüber ') + Math.round(Math.min(sd, su) * 100) + ' %)';
      }
    } else if (r.ctx) r.ctxLead = 'dn'; else if (r.ctxUp) r.ctxLead = 'up';
    capToCtx(r);
    if ((r.ctx || r.ctxUp) && WV.contextText && !r._ctxTxt) {
      const dec = (WV.priceDec || (v => v >= 100 ? 2 : v >= 1 ? 3 : 5))(r.lastPrice), F = v => fmt(v, dec);
      const altTxt = (a, nm) => nm + ': ' + a.state + (EN ? ' (pivots ' : ' (Wendepunkte ') + a.pts.map(q => q.label + ' ' + F(q.p)).join(' · ') + ')' + (a.zone ? (EN ? ', target zone ' : ', Zielzone ') + WV.zoneText(a.zone, F) : '') + '.';
      if (r.ctx) {
        r.text = (r.text || []).concat(WV.contextText(r.ctx, F));
        if (r.ctx.alt) r.text.push(altTxt(r.ctx.alt, (EN ? 'Alternative higher-degree count' : 'Alternative übergeordnete Zählung')));
      }
      if (r.ctxUp) {
        r.text = (r.text || []).concat(WV.contextText(r.ctxUp, F).map(t => t.replace(/^(Übergeordnete Zählung|Higher-degree count)/, (EN ? 'Higher-degree upward count' : 'Übergeordnete Aufwärtszählung'))));
        if (r.ctxUp.alt) r.text.push(altTxt(r.ctxUp.alt, (EN ? 'Alternative higher-degree upward count' : 'Alternative übergeordnete Aufwärtszählung')));
      }
      if (r.ctx && r.ctxUp) r.text.push((EN ? 'Shown in the chart: ' : 'Im Chart gezeigt: ') + (r.ctxLead === 'up' ? (EN ? 'upward count' : 'Aufwärtszählung') : (EN ? 'downward count' : 'Abwärtszählung')) + ' (' + r.ctxLeadWhy + (EN ? '); the ' : '); die ') + (r.ctxLead === 'up' ? (EN ? 'downward count' : 'Abwärtszählung') : (EN ? 'upward count' : 'Aufwärtszählung')) + (EN ? ' is the counter-scenario and hidden in the chart.' : ' ist das Gegenszenario und im Chart ausgeblendet.'));
      if (r.ctx && r.ctxUp) r.text.push((EN ? 'Higher-degree fit compared: downward ' : 'Übergeordnete Passung im Vergleich: abwärts ') + Math.round(Math.min(1, r.ctx.score) * 100) + (EN ? ' % · upward ' : ' % · aufwärts ') + Math.round(Math.min(1, r.ctxUp.score) * 100) + ' %.');
      r._ctxTxt = true;
    }
    return r;
  }

  /* Teilziel jenseits des Endziels (ab 1.45): Ist die abwärts gezählte 1W-Zählung die gezeigte und läuft ihre letzte Welle,
     ist ihre Zielzone das Endziel. Ein Abwärtsziel der Zeitrahmen-Zählung darunter wäre ein Teilziel jenseits des Endziels –
     ein Widerspruch. Marken jenseits der 1W-Zone (Toleranz 3 %) entfallen; bleibt keine, endet der Pfad in der 1W-Zone.
     Vorher: SUI 1T zeigte (iii) 161,8 % = 0,284 unter dem 1W-Ziel [v] 0,409–0,414. */
  function capToCtx(r) {
    try {
      const x = r && r.ctx, p = r && r.primary;
      if (!x || !x.zone || r.ctxLead !== 'dn' || r.ctxZoneUsed || r._ctxCap || !p || !p.down || !p.zone || !p.path || p.path.length < 2) return;
      const cz = x.zone, lim = cz.lo * 0.97, last = r.lastPrice;
      if (!(p.zone.lo < lim) || !(last > cz.hi)) return;
      r._ctxCap = true;
      const dec = (WV.priceDec || (v => v >= 100 ? 2 : v >= 1 ? 3 : 5))(last), F = v => fmt(v, dec);
      const drop = p.zone.levels.filter(l => l.p < lim), keep = p.zone.levels.filter(l => l.p >= lim);
      const useCtx = !keep.length;
      const zone = useCtx
        ? { lo: cz.lo, hi: cz.hi, w: cz.w, levels: cz.levels.map(l => ({ p: l.p, label: '1W ' + l.label })) }
        : { lo: Math.min(...keep.map(l => l.p)), hi: Math.max(...keep.map(l => l.p)), w: keep.length, levels: keep };
      const tgt = (zone.lo + zone.hi) / 2, path = p.path.map(q => Object.assign({}, q));
      const endI = path.length - 1, prevP = path[endI - 1].p;
      path[endI] = Object.assign(path[endI], { p: tgt, label: useCtx ? x.run : path[endI].label });
      let rv = p.reversal;
      if (rv) {
        const up = useCtx ? Math.abs(prevP - tgt) * 0.8 : Math.min(rv.b.p > tgt ? rv.b.p - tgt : Infinity, 0.382 * (prevP - tgt));
        rv = { a: { t: path[endI].t, p: tgt }, b: { t: rv.b.t, p: tgt + Math.max(up, 0) } };
      }
      Object.assign(p, { zone, path, reversal: rv });
      if (r.best) r.best.targets = zone.levels.map(l => ({ p: l.p, label: l.label }));
      r.ctxCapped = { useCtx, dropped: drop.map(l => ({ p: l.p, label: l.label })) };
      r.text = (r.text || []).concat([(EN ? 'Note: ' : 'Hinweis: ') + drop.map(l => l.label + ' = ' + F(l.p)).join(', ') + (EN ? ' would lie below the target of the higher-degree wave ' : ' läge unter dem Ziel der übergeordneten Welle ') + x.run + ' (' + WV.zoneText(cz, F) + (EN ? ') – a partial target beyond the final target. The level' : ') – ein Teilziel jenseits des Endziels. Die Marke') + (drop.length > 1 ? (EN ? 's are dropped' : 'n entfallen') : (EN ? ' is dropped' : ' entfällt')) + '; ' + (useCtx ? (EN ? 'The target of the primary scenario is the 1W target zone.' : 'Ziel des Primärszenarios ist die 1W-Zielzone.') : (EN ? 'Target zone: ' : 'Zielzone: ') + WV.zoneText(zone, F) + '.') + (EN ? ' If the 1W target is clearly undercut, the 1W count should be checked.' : ' Wird das 1W-Ziel deutlich unterschritten, ist die 1W-Zählung zu prüfen.')]);
      if (useCtx) r.ctxZoneUsed = true;
    } catch (e) { /* Szenario bleibt unverändert */ }
  }

  function setEwBtn() { $('#ew-btn').classList.toggle('on', ew.on); }
  let ctxWait = 0;
  const viewOf = () => chart.bw + '|' + chart.rightOff;
  $('#wv-wait').textContent = EN ? 'Counting waves …' : 'Wellen werden gezählt …';
  function waveHint(on) { $('#wv-wait').classList.toggle('hidden', !on); }
  function refreshWaves() {
    setEwBtn();
    chart.setWaves(null);
    if (!ew.on || demo || chart.data.length < 80) { waveHint(false); chart.setWaves2(null); return null; }
    // Erst zählen, wenn Historie und Wochenkerzen da sind (ab 1.61) – sonst entstünde eine vorläufige, abweichende Zählung
    const sym = state.symbol, id = reqId, cs = ctxStore[sym], needCtx = !cs || (cs.busy && !cs.bars);
    if (needCtx && ctxWait !== id) {
      ctxWait = id;
      loadCtx(sym).then(() => { ctxWait = 0; if (wvReady && id === reqId) refreshWaves(); });
    }
    if (!wvReady || needCtx) { waveHint(true); chart.setWaves2(null); return null; }
    waveHint(false);
    // Bei lange geöffnetem Chart die Wochenkerzen im Hintergrund auffrischen (ab 1.62; vorher blieben sie bis zum Marktwechsel oder
    // Öffnen des Elliott-Fensters auf dem alten Stand). Gezählt wird solange mit den vorhandenen, der Kurs selbst ist aktuell.
    if (cs && !cs.busy && ctxOld(cs)) loadCtx(sym);
    const r = countWaves(waveBars(), sym, tfSec());
    chart.setWaves2(r, ewOpts());
    // Ansicht einpassen, wenn der Nutzer sie seit dem Laden nicht selbst verändert hat
    if (wvFit !== null) { if (chart.wv && wvFit === viewOf()) chart.fitWaves2(); wvFit = null; if (pat.on && !chart.wv) focusBestPattern(); }
    return r;
  }
  function tickWaves() {
    if (ew.on && Date.now() - ewLast > 5000) { ewLast = Date.now(); refreshWaves(); }
  }
  async function ewAnalyze(h) {
    const key = state.symbol + '|' + h.tf + '|' + ew.mult;
    const c = ewCache[key];
    if (c && Date.now() - c.t < 60000) return c.r;
    let bars;
    if (h.tf === state.tf && !demo && chart.data.length >= 80) {
      const id = reqId;
      while (!wvReady && id === reqId) await new Promise(r => setTimeout(r, 200));   // dieselben Kerzen wie im Chart
      if (id !== reqId) return { error: true };
      bars = waveBars();
    } else {
      try { bars = await Provider.klines(state.symbol, h.tf); } catch (e) { return { error: true }; }
      bars = await withHistory(state.symbol, h.tf, bars, bars.src);
    }
    const sec = TFS.find(t => t.id === h.tf).sec;
    await loadCtx(state.symbol);
    const r = countWaves(bars, state.symbol, sec);
    r._bars = bars;
    ewCache[key] = { t: Date.now(), r };
    return r;
  }

  const pctTxt = x => (x >= 0 ? '+' : '') + fmt(x, 1) + ' %';
  function ewRowState(r) {
    if (!r) return (EN ? 'Loading …' : 'Lade …');
    if (r.error) return (EN ? 'No connection' : 'Keine Verbindung');
    if (!r.ok) return r.reason.replace(/ – .*/, '').replace(/ \(.*\)/, '');
    if (r.none) return (EN ? 'No clear count' : 'Keine klare Zählung');
    const p = r.primary, endDown = p.path.length > 1 && p.path[p.path.length - 1].p < p.path[0].p;
    return `<b class="${endDown ? 'down' : 'up'}">${endDown ? '▼' : '▲'}</b>${p.state}`;
  }
  /* ----- Info-Erklärungen zu den Zeilen der Elliott-Karte (ab 1.16) ----- */
  const ewInfoOpen = new Set();
  // Herkunft einer Fibonacci-Marke (Label aus der Engine) in Worten
  function fibWhy(label, up) {
    const t = fibWhy0(label);
    if (!up || !t) return t;
    // Aufwärtszählung: Seiten vertauschen (Hoch ↔ Tief)
    if (EN) return t.replace(/lowest low/g, '\u0001').replace(/intermediate high/g, 'intermediate low').replace(/\bhigh\b/g, '\u0002').replace(/\blow\b/g, 'high').replace(/\u0002/g, 'low').replace(/\u0001/g, 'highest high').replace(/\[iv\] − /g, '[iv] + ');
    return t.replace(/tiefstes Tief/g, '\u0001').replace(/Zwischenhoch/g, 'Zwischentief').replace(/Hoch/g, '\u0002').replace(/Tief/g, 'Hoch').replace(/\u0002/g, 'Tief').replace(/\u0001/g, 'höchstes Hoch').replace(/\[iv\] − /g, '[iv] + ');
  }
  function fibWhy0(label) {
    const L = String(label).replace(/^1W /, '');
    if (/^\[ii\] = .*\[i\] \(log\)/.test(L)) return (EN ? `Retracement of ${(L.match(/(\d+(?:[.,]\d+)?)\s*%/) || [])[1] || ''} % of wave [i], measured logarithmically, projected from the end of [i]` : `Rücklauf ${(L.match(/(\d+(?:[.,]\d+)?)\s*%/) || [])[1] || ''} % von Welle [i], logarithmisch gemessen, abgetragen ab dem Ende von [i]`);
    if (/^\[ii\] = .*\[i\]/.test(L)) return (EN ? `Retracement of ${(L.match(/(\d+(?:[.,]\d+)?)\s*%/) || [])[1] || ''} % of wave [i] in price units (Fibonacci retracement): end of [i] − ratio × length of [i]` : `Rücklauf ${(L.match(/(\d+(?:[.,]\d+)?)\s*%/) || [])[1] || ''} % von Welle [i] in Kurseinheiten (Fibonacci-Retracement): Ende [i] − Anteil × Länge [i]`);
    const pc = (L.match(/(\d+(?:[.,]\d+)?)\s*%/) || [])[1];
    const r = pc ? pc + ' %' : '';
    if (/^\[v\] = 61[.,]8% \[i\]–\[iii\]/.test(L)) return (EN ? 'Wave [v] = 61.8 % of the distance start → end of [iii] (logarithmic), projected from the high of [iv]' : 'Welle [v] = 61,8 % der Strecke Start → Ende [iii] (logarithmisch), abgetragen ab dem Hoch von [iv]');
    if (/^\[v\] = .*\[iii\] \(linear\)/.test(L)) return (EN ? `Wave [v] = ${r} of the length of [iii] in price units, projected from the high of [iv]` : `Welle [v] = ${r} der Länge von [iii] in Kurseinheiten, abgetragen ab dem Hoch von [iv]`);
    if (/^\[v\] = .*\[iii\]/.test(L)) return (EN ? `Wave [v] = ${r} of the length of [iii] (logarithmic), projected from the high of [iv]` : `Welle [v] = ${r} der Länge von [iii] (logarithmisch), abgetragen ab dem Hoch von [iv]`);
    if (/^\[v\] = .*\[i\]/.test(L)) return (EN ? `Wave [v] = ${r} of the length of [i] (logarithmic), projected from the high of [iv]` : `Welle [v] = ${r} der Länge von [i] (logarithmisch), abgetragen ab dem Hoch von [iv]`);
    if (/^\[iii\] = .*\[i\]/.test(L)) return (EN ? `Wave [iii] = ${r} of the length of [i] (logarithmic), projected from the high of [ii]` : `Welle [iii] = ${r} der Länge von [i] (logarithmisch), abgetragen ab dem Hoch von [ii]`);
    if (/^Ext .*(Teilwelle 1 von|sub-wave 1 of) \[iv\]/.test(L)) return (EN ? `External retracement ${r}: first sub-wave of [iv] (low of [iii] → first intermediate high), extended beyond its start` : `Externer Rücklauf ${r}: erste Teilwelle von [iv] (Tief [iii] → erstes Zwischenhoch), über ihren Start hinaus verlängert`);
    if (/^Ext .*\[iv\] \(linear\)/.test(L)) return (EN ? `External retracement ${r} of wave [iv] (low of [iii] → high of [iv]) in price units: high of [iv] − ${r} × length of [iv]` : `Externer Rücklauf ${r} von Welle [iv] (Tief [iii] → Hoch [iv]) in Kurseinheiten: Hoch [iv] − ${r} × Länge [iv]`);
    if (/^Ext .*\[iv\]/.test(L)) return (EN ? `Wave [v] = ${r} of the length of [iv] (logarithmic), projected from the high of [iv]` : `Welle [v] = ${r} der Länge von [iv] (logarithmisch), abgetragen ab dem Hoch von [iv]`);
    if (/^(Zyklus-Rücklauf|Cycle retracement)/.test(L)) return (EN ? `Retracement ${r} of the previous cycle (lowest low before the start → start of the count)` : `Rücklauf ${r} des vorherigen Zyklus (tiefstes Tief vor dem Start → Start der Zählung)`);
    if (/^(Korr|Corr)/.test(L)) return (EN ? `Retracement ${r} of the previous move (Fibonacci retracement)` : `Rücklauf ${r} der vorherigen Bewegung (Fibonacci-Retracement)`);
    if (/^(Erholung|Rücksetzer|Recovery|Pullback)/.test(L)) return (EN ? `Counter-move of ${r} of the entire counted structure` : `Gegenbewegung von ${r} der gesamten gezählten Struktur`);
    if (/^W3/.test(L)) return (EN ? `Wave 3 = ${r} of the length of wave 1, projected from the end of wave 2` : `Welle 3 = ${r} der Länge von Welle 1, abgetragen ab dem Ende von Welle 2`);
    if (/^W5=W3×(.*)/.test(L)) return (EN ? `Wave 5 = ${L.split('×')[1]} × length of wave 3, projected from the end of wave 4` : `Welle 5 = ${L.split('×')[1]} × Länge von Welle 3, abgetragen ab dem Ende von Welle 4`);
    if (/^W5/.test(L)) return (EN ? `Wave 5 = ${r} of the length of wave 1, projected from the end of wave 4` : `Welle 5 = ${r} der Länge von Welle 1, abgetragen ab dem Ende von Welle 4`);
    if (/^W4/.test(L)) return (EN ? `Wave 4 retraces ${r} of wave 3` : `Welle 4 korrigiert ${r} von Welle 3`);
    if (/^C /.test(L)) return (EN ? `Wave C = ${r} of the length of wave A, projected from the end of wave B` : `Welle C = ${r} der Länge von Welle A, abgetragen ab dem Ende von Welle B`);
    if (/^Y /.test(L)) return (EN ? `Wave Y = ${r} of the length of wave W, projected from the end of wave X` : `Welle Y = ${r} der Länge von Welle W, abgetragen ab dem Ende von Welle X`);
    if (/^(Teilwelle c|Sub-wave c)/.test(L)) return (EN ? 'Projection from the subdivision of the current wave on the next finer degree (sub-wave c = 100 / 161.8 % of sub-wave a)' : 'Projektion aus der Unterteilung der laufenden Welle auf dem nächstfeineren Grad (Teilwelle c = 100 / 161,8 % von Teilwelle a)');
    if (/^Ext/.test(L)) return (EN ? `Extension ${r} of the first wave (fallback target when no other level lies below the price)` : `Verlängerung ${r} der ersten Welle (Ersatzziel, wenn keine andere Marke unter dem Kurs liegt)`);
    // Ausgedehnte Welle 3 (ab 1.57): „(5) = 100% (1)“, „(iii) = 200% (i)“
    { const m = L.match(/^(\([^)]+\)) = (\d+(?:[.,]\d+)?)% (\([^)]+\))$/); if (m) return (EN ? `Wave ${m[1]} = ${m[2]} % of the length of wave ${m[3]}, projected from the start of ${m[1]}` : `Welle ${m[1]} = ${m[2]} % der Länge von Welle ${m[3]}, abgetragen ab dem Start von ${m[1]}`); }
    if (/^Retr/.test(L)) return (EN ? `Retracement ${r} of the higher-degree move` : `Rücklauf ${r} der übergeordneten Bewegung`);
    return '';
  }
  function zoneInfo(z, f, intro, up) {
    const lv = z.levels.slice().sort((a, b) => b.p - a.p).map(l => `<li><b>${f(l.p)}</b> · ${l.label}${fibWhy(l.label, up) ? '<br><small>' + fibWhy(l.label, up) + '</small>' : ''}</li>`).join('');
    return (EN ? `${intro}<ul>${lv}</ul>Confluence: all projections are calculated; the group with the highest weight whose levels lie close together forms the zone. The zone ranges from the lowest to the highest level of this group.` : `${intro}<ul>${lv}</ul>Konfluenz: Alle Projektionen werden berechnet; die Gruppe mit dem höchsten Gewicht, deren Marken nahe beieinander liegen, bildet die Zone. Die Zone reicht von der untersten bis zur obersten Marke dieser Gruppe.`);
  }
  function ewCardHtml(r) {
    if (!r) return (EN ? '<div class="ew-note">Analyzing …</div>' : '<div class="ew-note">Analysiere …</div>');
    if (r.error) return (EN ? '<div class="ew-note"><b>No connection.</b><br>Current price data is required for the analysis.</div>' : '<div class="ew-note"><b>Keine Verbindung.</b><br>Für die Analyse werden aktuelle Kursdaten benötigt.</div>');
    if (!r.ok) return `<div class="ew-note"><b>${r.reason}</b></div>`;
    if (r.none) return (EN ? `<div class="ew-note"><b>${r.state}</b><br>Currently no wave count fits the rules cleanly. This is normal in sideways phases.</div>` : `<div class="ew-note"><b>${r.state}</b><br>Aktuell passt keine Wellenzählung sauber zu den Regeln. Das ist bei Seitwärtsphasen normal.</div>`);
    const p = r.primary, last = r.lastPrice, dec = autoDec(last), dist = v => pctTxt((v - last) / last * 100), f = v => fmt(v, dec);
    const pct = Math.round(Math.min(1, p.score) * 100), names = r.degNames || WV.DEG_NAME;
    // Zeile mit Info-Knopf links; die Erklärung klappt darunter auf
    const kv = (key, label, value, info, after) => {
      const open = ewInfoOpen.has(key);
      return (EN ? `<div class="kv kvi"><button class="ibtn${open ? ' on' : ''}" data-i="${key}" aria-label="Explanation">i</button><span>${label}</span><span>${value}</span></div>` : `<div class="kv kvi"><button class="ibtn${open ? ' on' : ''}" data-i="${key}" aria-label="Erklärung">i</button><span>${label}</span><span>${value}</span></div>`) + (after || '') +
        `<div class="kvinfo" data-i="${key}"${open ? '' : ' hidden'}>${info}</div>`;
    };
    let h = `<div class="ewcard"><h3>${p.title}</h3>`;
    h += kv('stand', (EN ? 'Status' : 'Stand'), p.state,
      (EN ? `Which wave of the primary count completed last and which is currently running. The primary count is the coarsest still-running structure in which at least one sub-wave is complete: here <b>${p.title}</b> on the degree ${names[r.gp]}.<br>A wave counts as complete when its pivot is the extreme up to today. A "?" after a label means: the pivot lies within the last candles and is still provisional.` : `Welche Welle der primären Zählung zuletzt abgeschlossen ist und welche gerade läuft. Primäre Zählung ist die gröbste noch laufende Struktur, in der mindestens eine Teilwelle abgeschlossen ist: hier <b>${p.title}</b> auf dem Grad ${names[r.gp]}.<br>Eine Welle gilt als abgeschlossen, wenn ihr Wendepunkt das Extrem bis heute ist. Ein „?“ hinter einem Label bedeutet: Der Wendepunkt liegt in den letzten Kerzen und ist noch vorläufig.`));
    h += kv('pass', (EN ? `Rule fit<br><small>${names[r.gp]} · this timeframe</small>` : `Regel-Passung<br><small>${names[r.gp]} · dieser Zeitrahmen</small>`), pct + ' %',
      (EN ? `How well the count fits the ideal Elliott proportions (0–100 %). The value applies to the running structure of this timeframe named above (degree ${names[r.gp]})${r.ctx ? ` – not to the weekly count, which has its own fit (${Math.round(Math.min(1, r.ctx.score) * 100)} %)` : ''}.<br><b>Hard rules</b> must always be met, otherwise the count is discarded: wave 2 never below the start of 1, wave 3 never the shortest of 1/3/5, wave 4 never in the range of 1 (except diagonals).<br><b>Soft proportions</b> make up the percentage: wave 2 ideally 50–66 % of 1, wave 3 ideally 1.4–2.7 × wave 1, wave 4 ideally 23.6–50 % of 3, alternation between deep and shallow correction; for A-B-C: B ideally 50–79 % of A (allowed 20–100 %), C close to 0.618 / 1 / 1.618 × A; if B lasts less than a quarter as long as A, A-B-C is downgraded (down to × 0.7).<br>Running structures with few finished sub-waves are downgraded (1 wave × 0.5 · 2 × 0.7 · 3 × 0.85 · 4 × 0.95), as are very small sub-waves.` : `Wie gut die Zählung zu den idealen Elliott-Proportionen passt (0–100 %). Der Wert gilt für die oben genannte laufende Struktur dieses Zeitrahmens (Grad ${names[r.gp]})${r.ctx ? ` – nicht für die Wochenzählung, die eine eigene Passung hat (${Math.round(Math.min(1, r.ctx.score) * 100)} %)` : ''}.<br><b>Harte Regeln</b> müssen immer erfüllt sein, sonst wird die Zählung verworfen: Welle 2 nie unter den Start von 1, Welle 3 nie die kürzeste von 1/3/5, Welle 4 nie im Bereich von 1 (außer Diagonale).<br><b>Weiche Proportionen</b> ergeben die Prozentzahl: Welle 2 ideal 50–66 % von 1, Welle 3 ideal 1,4–2,7 × Welle 1, Welle 4 ideal 23,6–50 % von 3, Wechsel zwischen tiefer und flacher Korrektur (Alternation); bei A-B-C: B ideal 50–79 % von A (zulässig 20–100 %), C nahe 0,618 / 1 / 1,618 × A; dauert B weniger als ein Viertel so lange wie A, wird A-B-C abgewertet (bis × 0,7).<br>Laufende Strukturen mit wenigen fertigen Teilwellen werden abgewertet (1 Welle × 0,5 · 2 × 0,7 · 3 × 0,85 · 4 × 0,95), sehr kleine Teilwellen ebenfalls.`),
      `<div class="meter"><i style="width:${pct}%"></i></div>`);
    h += kv('next', (EN ? 'Expected next' : 'Danach erwartet'), p.next,
      (EN ? 'The next wave according to the structure: after impulse waves 1 and 3 comes a correction (2 or 4), after a correction the next impulse wave. A is followed by B (counter-move), B by C. After wave 5 or C the structure is complete, then a larger counter-move follows on the next higher degree.' : 'Die nächste Welle laut Struktur: Nach den Impulswellen 1 und 3 folgt eine Korrektur (2 bzw. 4), nach einer Korrektur die nächste Impulswelle. Nach A folgt B (Gegenbewegung), nach B folgt C. Nach Welle 5 bzw. C ist die Struktur fertig, dann folgt eine größere Gegenbewegung auf dem nächsthöheren Grad.'));
    const thr = (r.thr || []).map((x, g) => `${DEG_TXT[g]}: ${fmt(x, 1)} × ATR`).join(' · ');
    h += kv('grad', (EN ? 'Main degree' : 'Hauptgrad'), `<span style="color:${DEG_COL[r.gp]}">${names[r.gp]} · ${DEG_TXT[r.gp]}</span>`,
      (EN ? `Wave degree of the primary count. The app counts four nested degrees, fine → coarse: <b>1 2 3</b> (gray), <b>i ii iii</b> (pink), <b>(1) (2) (3)</b> (yellow), <b>(i) (ii) (iii)</b> (blue); above that the 1W count <b>[i] [ii]</b>. Each wave consists of the sub-waves of the next finer degree.<br>A pivot counts on a degree when price afterwards has moved at least that degree's threshold in the opposite direction. ATR(14) is the average candle range of the last 14 candles.${thr ? '<br>Current thresholds: ' + thr + '.' : ''}<br>The degree names (${names.join(', ')}) depend on the timeframe.` : `Wellengrad der primären Zählung. Die App zählt vier ineinander verschachtelte Grade, fein → grob: <b>1 2 3</b> (grau), <b>i ii iii</b> (rosa), <b>(1) (2) (3)</b> (gelb), <b>(i) (ii) (iii)</b> (blau); darüber die 1W-Zählung <b>[i] [ii]</b>. Jede Welle besteht aus den Teilwellen des nächstfeineren Grades.<br>Ein Wendepunkt zählt auf einem Grad, wenn der Kurs danach mindestens die Schwelle dieses Grades gegenläufig gelaufen ist. ATR(14) ist die durchschnittliche Kerzenspanne der letzten 14 Kerzen.${thr ? '<br>Aktuelle Schwellen: ' + thr + '.' : ''}<br>Die Gradnamen (${names.join(', ')}) richten sich nach dem Zeitrahmen.`));
    if (r.down) {
      const dn = r.down;
      h += kv('down', (EN ? 'Downtrend<br><small>decline from the high</small>' : 'Abwärtstrend<br><small>Rückgang vom Hoch</small>'), (EN ? `<span class="down">${f(dn.top.p)} → ${f(last)}<br><small>${pctTxt(dn.dropPct)} · low ${f(dn.low.p)}</small></span>` : `<span class="down">${f(dn.top.p)} → ${f(last)}<br><small>${pctTxt(dn.dropPct)} · Tief ${f(dn.low.p)}</small></span>`),
        (EN ? `Decline from the high where the counted downward structure begins: ${f(dn.top.p)} → current price ${f(last)} = ${pctTxt(dn.dropPct)} (price ÷ high − 1).<br>Low ${f(dn.low.p)} is the lowest price since this high.` : `Rückgang vom Hoch, an dem die gezählte Abwärtsstruktur beginnt: ${f(dn.top.p)} → aktueller Kurs ${f(last)} = ${pctTxt(dn.dropPct)} (Kurs ÷ Hoch − 1).<br>Tief ${f(dn.low.p)} ist der tiefste Kurs seit diesem Hoch.`));
      h += kv('dnpts', (EN ? `Count of the decline<br><small>${names[dn.deg]}</small>` : `Zählung Rückgang<br><small>${names[dn.deg]}</small>`), dn.points.slice(1).map(q => `<b style="color:${DEG_COL[dn.deg]}">${q.label}</b> ${f(q.p)}`).join('<br>'),
        (EN ? `Pivots of the downward structure from the high ${f(dn.top.p)}. Each number is the price at the end of the named wave (high or low).<br>${dn.points.slice(1).map((q, i) => `${q.label}: ${q.type === 'H' ? 'high' : 'low'} ${f(q.p)}, wave from ${f(dn.points[i].p)} = ${fmt(Math.abs(q.p - dn.points[i].p), dec)} (${pctTxt((q.p - dn.points[i].p) / dn.points[i].p * 100)})`).join('<br>')}` : `Wendepunkte der Abwärtsstruktur ab dem Hoch ${f(dn.top.p)}. Jede Zahl ist der Kurs am Ende der genannten Welle (Hoch bzw. Tief).<br>${dn.points.slice(1).map((q, i) => `${q.label}: ${q.type === 'H' ? 'Hoch' : 'Tief'} ${f(q.p)}, Welle von ${f(dn.points[i].p)} = ${fmt(Math.abs(q.p - dn.points[i].p), dec)} (${pctTxt((q.p - dn.points[i].p) / dn.points[i].p * 100)})`).join('<br>')}`));
      if (dn.ratios.length) h += kv('ratio', (EN ? `Proportions<br><small>${dn.logR ? 'logarithmic' : 'linear'}</small>` : `Proportionen<br><small>${dn.logR ? 'logarithmisch' : 'linear'}</small>`), dn.ratios.join('<br>'),
        (EN ? 'Length ratios of the waves. Up to a doubling of the price within the structure they are linear in price units (price differences), with a larger span logarithmic (percentage) – as with price targets and retracements. A diagonal of the 1W count that is only valid in price units is measured that way too.<br><b>"retraces x %"</b> = length of the corrective wave ÷ length of the wave before it (e.g. wave 2 ÷ wave 1).<br><b>"= x × wave 1"</b> or <b>"x × A"</b> = length of the wave ÷ length of wave 1 or A.<br>These values feed into the rule fit.' : 'Längenverhältnisse der Wellen. Bis zu einer Verdopplung des Kurses innerhalb der Struktur linear in Kurseinheiten (Kursdifferenzen), bei größerer Spanne logarithmisch (prozentual) – wie bei Kurszielen und Rückläufen. Eine Diagonale der 1W-Zählung, die nur in Kurseinheiten gültig ist, wird auch so gemessen.<br><b>„korrigiert x %“</b> = Länge der Korrekturwelle ÷ Länge der Welle davor (z. B. Welle 2 ÷ Welle 1).<br><b>„= x × Welle 1“</b> bzw. <b>„x × A“</b> = Länge der Welle ÷ Länge von Welle 1 bzw. A.<br>Diese Werte gehen in die Regel-Passung ein.'));
      if (dn.adv) {
        const R = dn.top.p - dn.adv.p, x6 = dn.retr.find(x => Math.abs(x.r - 0.618) < 1e-6);
        const rl = dn.retr.length && dn.retr[0].log;
        h += kv('retr', (EN ? `Retracement of the rise<br><small>${f(dn.adv.p)} → ${f(dn.top.p)}${rl ? ' · logarithmic' : ''}</small>` : `Rücklauf des Anstiegs<br><small>${f(dn.adv.p)} → ${f(dn.top.p)}${rl ? ' · logarithmisch' : ''}</small>`), dn.retr.map(x => fmt(x.r * 100, 1) + ' % · ' + f(x.p)).join('<br>'),
          (EN ? `Fibonacci retracement of the upward move before the decline: ${f(dn.adv.p)} → ${f(dn.top.p)}, span ${fmt(R, dec)}.<br>${rl ? `The upward move is more than a doubling, so the calculation is logarithmic (percentage): level = high × (low ÷ high)<sup>ratio</sup>${x6 ? `, e.g. 61.8 %: ${f(dn.top.p)} × (${f(dn.adv.p)} ÷ ${f(dn.top.p)})<sup>0.618</sup> = ${f(x6.p)}. Calculated linearly this level would be at ${f(dn.top.p - 0.618 * R)}` : ''}` : `Level = high − ratio × span${x6 ? `, e.g. 61.8 %: ${f(dn.top.p)} − 0.618 × ${fmt(R, dec)} = ${f(x6.p)}` : ''}`}.<br>Levels below the price feed into the target zone with a weight (61.8 % the strongest).` : `Fibonacci-Rücklauf der Aufwärtsbewegung vor dem Rückgang: ${f(dn.adv.p)} → ${f(dn.top.p)}, Spanne ${fmt(R, dec)}.<br>${rl ? `Die Aufwärtsbewegung ist mehr als eine Verdopplung, deshalb wird logarithmisch (prozentual) gerechnet: Marke = Hoch × (Tief ÷ Hoch)<sup>Anteil</sup>${x6 ? `, z. B. 61,8 %: ${f(dn.top.p)} × (${f(dn.adv.p)} ÷ ${f(dn.top.p)})<sup>0,618</sup> = ${f(x6.p)}. Linear gerechnet läge diese Marke bei ${f(dn.top.p - 0.618 * R)}` : ''}` : `Marke = Hoch − Anteil × Spanne${x6 ? `, z. B. 61,8 %: ${f(dn.top.p)} − 0,618 × ${fmt(R, dec)} = ${f(x6.p)}` : ''}`}.<br>Marken unter dem Kurs fließen mit Gewicht in die Zielzone ein (61,8 % am stärksten).`));
      }
    }
    if (r.altCount) h += kv('dnalt', (EN ? `Alternative count<br><small>fit ${Math.round(Math.min(1, r.altCount.score) * 100)} %</small>` : `Alternative Zählung<br><small>Passung ${Math.round(Math.min(1, r.altCount.score) * 100)} %</small>`), r.altCount.title,
      (EN ? 'Second-best valid reading of the same running structure (same starting point, different type or different pivots, e.g. impulse 1-2-3 instead of correction A-B-C) with its own rule fit. Shown if it reaches at least 60 % of the fit of the primary count.' : 'Zweitbeste regelgerechte Lesart derselben laufenden Struktur (gleicher Startpunkt, andere Art oder andere Wendepunkte, z. B. Impuls 1-2-3 statt Korrektur A-B-C) mit ihrer eigenen Regel-Passung. Angezeigt, wenn sie mindestens 60 % der Passung der Primärzählung erreicht.'));
    if (r.ctx) {
      const x = r.ctx, a = x.alt;
      h += kv('ctx', (EN ? `Higher degree ${r.ctxUp ? 'downward ' : ''}(1W)${r.ctxUp && r.ctxLead === 'up' ? ' · counter-scenario, hidden in the chart' : ''}<br><small>${x.title} · fit ${Math.round(Math.min(1, x.score) * 100)} %</small>` : `Übergeordnet ${r.ctxUp ? 'abwärts ' : ''}(1W)${r.ctxUp && r.ctxLead === 'up' ? ' · Gegenszenario, im Chart ausgeblendet' : ''}<br><small>${x.title} · Passung ${Math.round(Math.min(1, x.score) * 100)} %</small>`), `<span style="color:#ffd27d">${x.pts.map(q => `<b>${q.label}</b> ${f(q.p)}`).join('<br>')}</span>`,
        (EN ? `Count on weekly candles over the entire available history. Pivots via percentage zigzag (reversal from 12 / 18 / 25 %), wave lengths logarithmic (percentage), diagonals additionally checked in price units.<br>The search is for a downward impulse or a downward diagonal: [i]–[iv] complete and [v] running, or [i]–[ii] complete and [iii] running. Counts that start at the highest high before the structure (cycle high) take precedence.<br>Wick filter: a single extreme wick (at least 60 % of the candle, at least 4 times the range of the neighboring weeks, at least 25 % beyond all neighboring weeks, e.g. the crash of 10 Oct 2025) does not count as a pivot; the candle body is used for the count.<br>"Start" is the high where the count begins.` : `Zählung auf Wochenkerzen über die gesamte verfügbare Historie. Wendepunkte per Prozent-Zigzag (Umkehr ab 12 / 18 / 25 %), Wellenlängen logarithmisch (prozentual), Diagonalen zusätzlich in Kurseinheiten geprüft.<br>Gesucht wird ein Abwärtsimpuls oder eine Abwärtsdiagonale: [i]–[iv] abgeschlossen und [v] läuft, oder [i]–[ii] abgeschlossen und [iii] läuft. Zählungen, die am höchsten Hoch vor der Struktur beginnen (Zyklushoch), haben Vorrang.<br>Docht-Filter: Ein einzelner extremer Docht (mind. 60 % der Kerze, mind. 4-fache Spanne der Nachbarwochen, mind. 25 % jenseits aller Nachbarwochen, z. B. Crash vom 10.10.2025) zählt nicht als Wendepunkt; für die Zählung gilt der Kerzenkörper.<br>„Start“ ist das Hoch, an dem die Zählung beginnt.`));
      h += kv('ctxst', (EN ? 'Status higher degree' : 'Stand übergeordnet'), `${x.state}<br><small>${x.ratios.join(' · ')}${x.notes && x.notes.length ? '<br>' + x.notes.join(' · ') : ''}${x.wickNotes && x.wickNotes.length ? '<br>' + x.wickNotes.join(' · ') : ''}</small>`,
        (EN ? `<b>[ii] = x % of [i]</b>: depth of the correction, measured logarithmically (ln ratio of the prices).<br><b>Internal structure</b>: each wave is subdivided on the finer degrees of the weekly candles. [i] and [iii] of an impulse must consist of five sub-waves, [ii] and [iv] of three; in a diagonal three or five are allowed. Waves without intermediate pivots count as not further resolvable. Every conflict downgrades the count: × 0.75 for a clearly different structure (e.g. [i] only in three parts), × 0.9 for an unclear structure.<br><b>[iii] = x × [i] (log)</b>: length of [iii] relative to [i].<br><b>overlaps [i]</b>: the high of [iv] lies above the low of [i]. This is only allowed in a diagonal.<br><b>Contracting</b>: [iii] shorter than [i] and [iv] shorter than [ii], then [v] must become shorter than [iii]. <b>Expanding</b>: the other way round, [v] must become longer than [iii].` : `<b>[ii] = x % von [i]</b>: Korrekturtiefe, logarithmisch gemessen (ln-Verhältnis der Kurse).<br><b>Innerer Aufbau</b>: Jede Welle wird auf den feineren Graden der Wochenkerzen unterteilt. [i] und [iii] eines Impulses müssen aus fünf Teilwellen bestehen, [ii] und [iv] aus drei; in einer Diagonale sind drei oder fünf zulässig. Wellen ohne Zwischen-Wendepunkte gelten als nicht weiter auflösbar. Jeder Konflikt wertet die Zählung ab: × 0,75 bei eindeutig anderem Aufbau (z. B. [i] nur dreiteilig), × 0,9 bei unklarem Aufbau.<br><b>[iii] = x × [i] (log)</b>: Länge von [iii] im Verhältnis zu [i].<br><b>überlappt [i]</b>: Das Hoch von [iv] liegt über dem Tief von [i]. Das ist nur in einer Diagonale erlaubt.<br><b>Kontrahierend</b>: [iii] kürzer als [i] und [iv] kürzer als [ii], dann muss [v] kürzer als [iii] werden. <b>Expandierend</b>: umgekehrt, [v] muss länger als [iii] werden.`));
      if (x.zone) h += kv('ctxz', (EN ? `Target wave ${x.run}<br><small>${x.zone.levels.map(q => q.label).join(' · ')}</small>` : `Ziel Welle ${x.run}<br><small>${x.zone.levels.map(q => q.label).join(' · ')}</small>`), `${x.zone.levels.length < 2 ? f(x.zone.lo) : f(x.zone.lo) + ' – ' + f(x.zone.hi)}<br><small>${dist(x.zone.lo)}${x.zone.levels.length < 2 ? '' : ' / ' + dist(x.zone.hi)}</small>`,
        zoneInfo(x.zone, f, (EN ? `Target zone of the current wave ${x.run} from the weekly count. The percentages on the right are the distance to the current price. Levels:` : `Zielzone der laufenden Welle ${x.run} aus der Wochenzählung. Die Prozentangaben rechts sind der Abstand zum aktuellen Kurs. Marken:`)) + (EN ? ' Tolerance: 5 % of the current low. Projections more than 85 % below the starting point of the current wave (end of [iv] or [ii]) are discarded.' : ' Toleranz: 5 % des aktuellen Tiefs. Projektionen mehr als 85 % unter dem Ausgangspunkt der laufenden Welle (Ende von [iv] bzw. [ii]) werden verworfen.'));
      if (x.cap) h += kv('cap', (EN ? `Limit<br><small>${x.capText}</small>` : `Grenze<br><small>${x.capText}</small>`), f(x.cap),
        (EN ? `Limit from the rule "wave 3 is never the shortest" or from the diagonal rules: ${x.capText}. A target beyond this limit would break the rule and is not used.` : `Grenze aus der Regel „Welle 3 ist nie die kürzeste“ bzw. aus den Diagonal-Regeln: ${x.capText}. Ein Ziel jenseits dieser Grenze würde die Regel verletzen und wird nicht verwendet.`));
      h += kv('ctxinv', (EN ? 'Higher degree invalid' : 'Übergeordnet ungültig'), (EN ? `<span class="down">above ${f(x.invalid.p)}<br><small>against the rules: ${x.hard.text} (${f(x.hard.p)})</small></span>` : `<span class="down">über ${f(x.invalid.p)}<br><small>regelwidrig ${x.hard.text} (${f(x.hard.p)})</small></span>`),
        (EN ? `<b>Above ${f(x.invalid.p)}</b>: a new high above the end of ${x.pts[x.pts.length - 1].label} would mean that this wave is not yet complete. The count would then not be valid in this form.<br><b>Against the rules: ${x.hard.text} (${f(x.hard.p)})</b>: from this level a hard Elliott rule would be broken, and the structure is then ruled out.` : `<b>Über ${f(x.invalid.p)}</b>: Ein neues Hoch über dem Ende von ${x.pts[x.pts.length - 1].label} hieße, dass diese Welle noch nicht abgeschlossen ist. Die Zählung wäre dann so nicht gültig.<br><b>Regelwidrig ${x.hard.text} (${f(x.hard.p)})</b>: Ab dieser Marke wäre eine harte Elliott-Regel verletzt, die Struktur ist dann ausgeschlossen.`));
      if (a) h += kv('ctxalt', (EN ? `Alternative higher degree<br><small>fit ${Math.round(Math.min(1, a.score) * 100)} %</small>` : `Alternative übergeordnet<br><small>Passung ${Math.round(Math.min(1, a.score) * 100)} %</small>`), (EN ? `${a.state}<br><small>${a.pts.map(q => q.label + ' ' + f(q.p)).join(' · ')}${a.zone ? '<br>Target ' + (a.zone.levels.length < 2 ? f(a.zone.lo) : f(a.zone.lo) + ' – ' + f(a.zone.hi)) : ''}${a.notes && a.notes.length ? '<br>' + a.notes.join(' · ') : ''}</small>` : `${a.state}<br><small>${a.pts.map(q => q.label + ' ' + f(q.p)).join(' · ')}${a.zone ? '<br>Ziel ' + (a.zone.levels.length < 2 ? f(a.zone.lo) : f(a.zone.lo) + ' – ' + f(a.zone.hi)) : ''}${a.notes && a.notes.length ? '<br>' + a.notes.join(' · ') : ''}</small>`),
        (EN ? 'Second-best weekly count, preferably with the other structure (3 instead of 5 waves or vice versa), with its own pivots, its own target and its own fit.' : 'Zweitbeste Wochenzählung, bevorzugt mit der jeweils anderen Struktur (3 statt 5 Wellen oder umgekehrt), mit eigenen Wendepunkten, eigenem Ziel und eigener Passung.') + (a.zone ? (EN ? ' Target: ' : ' Ziel: ') + a.zone.levels.map(l => l.label + ' = ' + f(l.p) + (fibWhy(l.label) ? ' (' + fibWhy(l.label) + ')' : '')).join('; ') + '.' : ''));
    }
    if (r.ctxUp) {
      // Aufwärtszählung (ab 1.36): gleichwertige zweite Lesart derselben Wochenkerzen, gleiche Regeln mit vertauschten Seiten
      const x = r.ctxUp, a = x.alt, UC = '#2ee6a6', zr = z => z.levels.length < 2 ? f(z.lo) : f(z.lo) + ' – ' + f(z.hi);
      h += kv('ctxu', (EN ? `Higher degree upward (1W)${r.ctx && r.ctxLead === 'dn' ? ' · counter-scenario, hidden in the chart' : ''}<br><small>${x.title} · fit ${Math.round(Math.min(1, x.score) * 100)} %</small>` : `Übergeordnet aufwärts (1W)${r.ctx && r.ctxLead === 'dn' ? ' · Gegenszenario, im Chart ausgeblendet' : ''}<br><small>${x.title} · Passung ${Math.round(Math.min(1, x.score) * 100)} %</small>`), `<span style="color:${UC}">${x.pts.map(q => `<b>${q.label}</b> ${f(q.p)}`).join('<br>')}</span>`,
        (EN ? `Count on the same weekly candles as the downward count, with the same rules and ratios, just with the sides swapped: the search is for an upward impulse or an upward diagonal: [i]–[iv] complete and [v] running, [i]–[ii] complete and [iii] running, or [i] complete and the counter-move [ii] running. Counts that start at the lowest low before the structure (cycle low) take precedence.<br>"Start" is the low where the count begins.<br>Fit: the same rule scoring as downward; with only one finished wave ([i], [ii] running) a fixed base value of 0.6 × 0.6, because a single wave has hardly any proportions – what matters then is its internal structure (five parts).` : `Zählung auf denselben Wochenkerzen wie die Abwärtszählung, mit denselben Regeln und Verhältnissen, nur mit vertauschten Seiten: Gesucht wird ein Aufwärtsimpuls oder eine Aufwärtsdiagonale: [i]–[iv] abgeschlossen und [v] läuft, [i]–[ii] abgeschlossen und [iii] läuft, oder [i] abgeschlossen und die Gegenbewegung [ii] läuft. Zählungen, die am tiefsten Tief vor der Struktur beginnen (Zyklustief), haben Vorrang.<br>„Start“ ist das Tief, an dem die Zählung beginnt.<br>Passung: dieselbe Regel-Bewertung wie abwärts; bei nur einer fertigen Welle ([i], [ii] läuft) fester Grundwert 0,6 × 0,6, weil eine einzelne Welle kaum Proportionen hat – maßgeblich ist dann ihr innerer Aufbau (fünfteilig).`));
      h += kv('ctxust', (EN ? 'Status upward' : 'Stand aufwärts'), `${x.state}<br><small>${x.ratios.join(' · ')}${x.notes && x.notes.length ? '<br>' + x.notes.join(' · ') : ''}${x.wickNotes && x.wickNotes.length ? '<br>' + x.wickNotes.join(' · ') : ''}</small>`,
        (EN ? `Ratios as in the downward count (logarithmic, diagonals additionally in price units). With [ii] running: how far the counter-move has retraced [i] so far, linear (price difference) and logarithmic, as well as its low so far.` : `Verhältnisse wie bei der Abwärtszählung (logarithmisch, Diagonalen zusätzlich in Kurseinheiten). Bei laufender [ii]: wie weit die Gegenbewegung [i] bisher zurückgenommen hat, linear (Kursdifferenz) und logarithmisch, sowie ihr bisheriges Tief.`));
      if (x.zone) h += kv('ctxuz', (EN ? `Target wave ${x.run} upward<br><small>${x.zone.levels.map(q => q.label).join(' · ')}</small>` : `Ziel Welle ${x.run} aufwärts<br><small>${x.zone.levels.map(q => q.label).join(' · ')}</small>`), `${zr(x.zone)}<br><small>${dist(x.zone.lo)}${x.zone.levels.length < 2 ? '' : ' / ' + dist(x.zone.hi)}</small>`,
        zoneInfo(x.zone, f, x.early ? (EN ? `Target zone of the current counter-move [ii]: Fibonacci retracements of [i] not yet reached. The percentages on the right are the distance to the current price. Levels:` : `Zielzone der laufenden Gegenbewegung [ii]: Fibonacci-Rückläufe von [i], soweit noch nicht erreicht. Die Prozentangaben rechts sind der Abstand zum aktuellen Kurs. Marken:`) : (EN ? `Target zone of the current wave ${x.run} from the upward count. The percentages on the right are the distance to the current price. Levels:` : `Zielzone der laufenden Welle ${x.run} aus der Aufwärtszählung. Die Prozentangaben rechts sind der Abstand zum aktuellen Kurs. Marken:`), true) + (EN ? ' Tolerance: 5 % of the current extreme.' : ' Toleranz: 5 % des aktuellen Extrems.') + (x.early ? '' : (EN ? ' Projections above 6.7 times the starting low are discarded (counterpart to "85 % below the starting point").' : ' Projektionen über dem 6,7-Fachen des Ausgangstiefs werden verworfen (Gegenstück zu „85 % unter dem Ausgangspunkt“).')));
      if (x.cap) h += kv('capu', (EN ? `Upward limit<br><small>${x.capText}</small>` : `Grenze aufwärts<br><small>${x.capText}</small>`), f(x.cap),
        (EN ? `Limit from the rule "wave 3 is never the shortest" or from the diagonal rules: ${x.capText}.` : `Grenze aus der Regel „Welle 3 ist nie die kürzeste“ bzw. aus den Diagonal-Regeln: ${x.capText}.`));
      h += kv('ctxuinv', (EN ? 'Upward invalid' : 'Aufwärts ungültig'), (EN ? `<span>below ${f(x.invalid.p)}<br><small>against the rules: ${x.hard.text} (${f(x.hard.p)})</small></span>` : `<span>unter ${f(x.invalid.p)}<br><small>regelwidrig ${x.hard.text} (${f(x.hard.p)})</small></span>`),
        (EN ? `<b>Below ${f(x.invalid.p)}</b>: ${x.invalid.text}.<br><b>Against the rules: ${x.hard.text} (${f(x.hard.p)})</b>: from this level a hard Elliott rule would be broken, and the structure is then ruled out.` : `<b>Unter ${f(x.invalid.p)}</b>: ${x.invalid.text}.<br><b>Regelwidrig ${x.hard.text} (${f(x.hard.p)})</b>: Ab dieser Marke wäre eine harte Elliott-Regel verletzt, die Struktur ist dann ausgeschlossen.`));
      if (a) h += kv('ctxualt', (EN ? `Alternative upward<br><small>fit ${Math.round(Math.min(1, a.score) * 100)} %</small>` : `Alternative aufwärts<br><small>Passung ${Math.round(Math.min(1, a.score) * 100)} %</small>`), (EN ? `${a.state}<br><small>${a.pts.map(q => q.label + ' ' + f(q.p)).join(' · ')}${a.zone ? '<br>Target ' + zr(a.zone) : ''}${a.notes && a.notes.length ? '<br>' + a.notes.join(' · ') : ''}</small>` : `${a.state}<br><small>${a.pts.map(q => q.label + ' ' + f(q.p)).join(' · ')}${a.zone ? '<br>Ziel ' + zr(a.zone) : ''}${a.notes && a.notes.length ? '<br>' + a.notes.join(' · ') : ''}</small>`),
        (EN ? 'Second-best upward count, preferably with a different number of finished waves, with its own pivots, its own target and its own fit.' : 'Zweitbeste Aufwärtszählung, bevorzugt mit einer anderen Zahl fertiger Wellen, mit eigenen Wendepunkten, eigenem Ziel und eigener Passung.') + (a.zone ? (EN ? ' Target: ' : ' Ziel: ') + a.zone.levels.map(l => l.label + ' = ' + f(l.p) + (fibWhy(l.label, true) ? ' (' + fibWhy(l.label, true) + ')' : '')).join('; ') + '.' : ''));
    }
    if (p.zone) {
      const one = p.zone.levels.length < 2 || Math.abs(p.zone.hi - p.zone.lo) < 1e-12;
      const fromCtx = !!r.ctxZoneUsed;
      const intro = r.ctxCapped && r.ctxCapped.useCtx
        ? (EN ? `The downward targets of this timeframe's count would lie below the target of the higher-degree wave ${r.ctx ? r.ctx.run : ''} – a partial target cannot lie beyond the final target. Therefore the 1W target zone is the target of the primary scenario. Levels:` : `Die Abwärtsziele der Zählung dieses Zeitrahmens lägen unter dem Ziel der übergeordneten Welle ${r.ctx ? r.ctx.run : ''} – ein Teilziel kann nicht jenseits des Endziels liegen. Deshalb ist die 1W-Zielzone das Ziel des Primärszenarios. Marken:`)
        : fromCtx
        ? (EN ? `The primary structure lies within the current wave ${r.ctx ? r.ctx.run : ''} of the weekly count. Therefore its target zone is the target of the primary scenario; the next partial target of the structure is in the text below. Levels:` : `Die primäre Struktur liegt in der laufenden Welle ${r.ctx ? r.ctx.run : ''} der Wochenzählung. Deshalb ist deren Zielzone das Ziel des Primärszenarios; das nächste Teilziel der Struktur steht im Text unten. Marken:`)
        : (EN ? 'Target of the current wave of the primary count. The percentages on the right are the distance to the current price. Levels:' : 'Ziel der laufenden Welle der primären Zählung. Die Prozentangaben rechts sind der Abstand zum aktuellen Kurs. Marken:');
      h += one
        ? kv('zone', (EN ? `Target level<br><small>${p.zone.levels.map(x => x.label).join(' · ')} · no confluence</small>` : `Zielmarke<br><small>${p.zone.levels.map(x => x.label).join(' · ')} · keine Konfluenz</small>`), `${f(p.zone.lo)}<br><small>${dist(p.zone.lo)}</small>`,
          zoneInfo(p.zone, f, intro) + (EN ? ' Here there is only a single level (no second level nearby).' : ' Hier liegt nur eine einzelne Marke vor (keine zweite Marke in der Nähe).'))
        : kv('zone', (EN ? `Target zone<br><small>${p.zone.levels.map(x => x.label).join(' · ')}</small>` : `Zielzone<br><small>${p.zone.levels.map(x => x.label).join(' · ')}</small>`), `${f(p.zone.lo)} – ${f(p.zone.hi)}<br><small>${dist(p.zone.lo)} / ${dist(p.zone.hi)}</small>`,
          zoneInfo(p.zone, f, intro) + (fromCtx ? (EN ? ' Tolerance: 5 % of the current low.' : ' Toleranz: 5 % des aktuellen Tiefs.') : (EN ? ' Tolerance: 2.5 × ATR, at least 1.5 % and at most 3.5 % of the price.' : ' Toleranz: 2,5 × ATR, mindestens 1,5 % und höchstens 3,5 % des Kurses.')));
    }
    if (p.invalid) h += kv('inv', (EN ? 'Count invalid' : 'Zählung ungültig'), `<span class="down">${f(p.invalid.p)} (${dist(p.invalid.p)})<br><small>${p.invalid.text}</small></span>`,
      (EN ? `If the price reaches ${f(p.invalid.p)} (${dist(p.invalid.p)} from the current price), the primary count is no longer valid in this form: ${p.invalid.text}.<br>It is based on the hard rules: wave 2 never beyond the start of 1, wave 4 never into the range of wave 1, B not clearly beyond the start of A (max. 130 %).` : `Erreicht der Kurs ${f(p.invalid.p)} (${dist(p.invalid.p)} vom aktuellen Kurs), ist die primäre Zählung in dieser Form nicht mehr gültig: ${p.invalid.text}.<br>Grundlage sind die harten Regeln: Welle 2 nie über den Start von 1 hinaus, Welle 4 nie in den Bereich von Welle 1, B nicht deutlich über den Start von A (max. 130 %).`));
    if (r.alt && r.alt.zone) h += kv('alt', (EN ? `Alternative<br><small>${r.alt.reached ? 'Zone already reached' : (r.alt.short || 'Counter-move first')}</small>` : `Alternative<br><small>${r.alt.reached ? 'Zone bereits erreicht' : (r.alt.short || 'Gegenbewegung zuerst')}</small>`), (EN ? `${(r.alt.kind || 'bounce') === 'bounce' ? 'Typical retracement zone' : 'Zone'}<br>${f(r.alt.zone.lo)} – ${f(r.alt.zone.hi)}` : `${(r.alt.kind || 'bounce') === 'bounce' ? 'Regelanlaufzone' : 'Zone'}<br>${f(r.alt.zone.lo)} – ${f(r.alt.zone.hi)}`),
      (EN ? `${r.alt.title || 'Alternative scenario'}.<br>${(r.alt.kind || 'bounce') === 'bounce' ? '<b>Typical retracement zone</b> = 50 to 78.6 % retracement of the last wave. According to the Fibonacci rules, counter-moves most often end in this range.' : r.alt.kind === 'deep' ? 'The counter-move has already reached the usual zone. Zone = deep retracement level (78.6 % or 50 %) up to the invalidation level of the count.' : r.alt.kind === 'direct' ? 'Zone = the same target zone as in the primary scenario, but without a larger counter-move beforehand.' : r.alt.kind === 'done2' ? 'Zone = target of the next wave in the trend direction (100 to 161.8 % of the first wave), projected from the previous extreme of the counter-move – in case it has already completed there.' : 'Zone of the alternative continuation.'}${r.alt.reached ? '<br>"Already reached": the price is already in or beyond the zone.' : ''}${r.alt.limits && r.alt.limits.length ? '<br><b>When the alternative becomes void:</b><br>' + r.alt.limits.map(x => `${f(x.p)} (${dist(x.p)}): ${x.text}`).join('<br>') : ''}${r.alt.moving ? '<br>The zone is measured from the previous extreme of the current wave. It shifts with every new extreme.' : ''}${(r.alt.kind || 'bounce') === 'bounce' ? '<br>After the counter-move, the dashed path leads to the same target as the primary scenario: the alternative only changes the order, not the count.' : ''}` : `${r.alt.title || 'Alternativszenario'}.<br>${(r.alt.kind || 'bounce') === 'bounce' ? '<b>Regelanlaufzone</b> = 50 bis 78,6 % Rücklauf der letzten Welle. In diesem Bereich enden Gegenbewegungen nach den Fibonacci-Regeln am häufigsten.' : r.alt.kind === 'deep' ? 'Die Gegenbewegung hat die übliche Zone schon erreicht. Zone = tiefe Rücklaufmarke (78,6 % bzw. 50 %) bis zur Ungültigkeitsmarke der Zählung.' : r.alt.kind === 'direct' ? 'Zone = dieselbe Zielzone wie im Primärszenario, aber ohne vorherige größere Gegenbewegung.' : r.alt.kind === 'done2' ? 'Zone = Ziel der nächsten Welle in Trendrichtung (100 bis 161,8 % der ersten Welle), abgetragen ab dem bisherigen Extrem der Gegenbewegung – falls diese dort schon abgeschlossen ist.' : 'Zone der alternativen Fortsetzung.'}${r.alt.reached ? '<br>„Bereits erreicht“: Der Kurs liegt schon in bzw. jenseits der Zone.' : ''}${r.alt.limits && r.alt.limits.length ? '<br><b>Ab wann die Alternative entfällt:</b><br>' + r.alt.limits.map(x => `${f(x.p)} (${dist(x.p)}): ${x.text}`).join('<br>') : ''}${r.alt.moving ? '<br>Die Zone wird vom bisherigen Extrem der laufenden Welle aus gemessen. Mit jedem neuen Extrem verschiebt sie sich.' : ''}${(r.alt.kind || 'bounce') === 'bounce' ? '<br>Der gestrichelte Pfad führt nach der Gegenbewegung zum selben Ziel wie das Primärszenario: Die Alternative ändert nur die Reihenfolge, nicht die Zählung.' : ''}`));
    if (r.alt && r.alt.rev) h += kv('rev', (EN ? `Further alternative<br><small>${r.alt.rev.short}</small>` : `Weitere Alternative<br><small>${r.alt.rev.short}</small>`), (EN ? `from ${f(r.alt.rev.confirm)}<br><small>${dist(r.alt.rev.confirm)}</small>` : `ab ${f(r.alt.rev.confirm)}<br><small>${dist(r.alt.rev.confirm)}</small>`),
      (EN ? `${r.alt.rev.title}.<br>Dotted in the chart: from the previous extreme ${f(r.alt.rev.from)} via the confirmation level ${f(r.alt.rev.confirm)} to the starting point of the structure ${f(r.alt.rev.target)}.<br>This reading is shown when the move can already be read as a complete structure: three waves with a third of at least 0.95 × the first, or an impulse whose wave 5 has exceeded the end of wave 3.<br>${r.alt.rev.limits.map(x => `${f(x.p)} (${dist(x.p)}): ${x.text}`).join('<br>')}<br>The primary count itself is only cancelled at its invalidation level.` : `${r.alt.rev.title}.<br>Im Chart gepunktet: vom bisherigen Extrem ${f(r.alt.rev.from)} über die Bestätigungsmarke ${f(r.alt.rev.confirm)} zum Ausgangspunkt der Struktur ${f(r.alt.rev.target)}.<br>Gezeigt wird diese Lesart, wenn die Bewegung schon als vollständige Struktur lesbar ist: drei Wellen mit einer dritten von mindestens 0,95 × der ersten, oder ein Impuls, dessen Welle 5 das Ende von Welle 3 überschritten hat.<br>${r.alt.rev.limits.map(x => `${f(x.p)} (${dist(x.p)}): ${x.text}`).join('<br>')}<br>Die primäre Zählung selbst wird erst an ihrer Ungültigkeitsmarke aufgehoben.`));
    if (r.channel) h += kv('chan', (EN ? 'Channel' : 'Kanal'), r.channel.status === 'intakt' ? (EN ? 'intact' : 'intakt') : r.channel.status === 'bearish' ? (EN ? 'broken to the downside' : 'nach unten aufgelöst') : (EN ? 'broken to the upside' : 'nach oben aufgelöst'),
      (EN ? 'Channel from the last two to three highs and lows of the finest wave degree, each connected by a straight line (both lines in the same direction).<br><b>intact</b>: price inside the channel. <b>broken</b>: price more than 0.3 × ATR outside.' : 'Kanal aus den letzten zwei bis drei Hochs und Tiefs des feinsten Wellengrades, je durch eine Gerade verbunden (beide Geraden in dieselbe Richtung).<br><b>intakt</b>: Kurs innerhalb des Kanals. <b>aufgelöst</b>: Kurs mehr als 0,3 × ATR außerhalb.'));
    const up = r.levels.filter(x => x.kind === 'up').map(x => f(x.p)), dn = r.levels.filter(x => x.kind === 'down').map(x => f(x.p));
    if (up.length || dn.length) h += kv('lev', (EN ? 'Key levels' : 'Schlüsselmarken'), `${up.length ? '<span class="up">' + up.join(' · ') + '</span><br>' : ''}<span class="down">${dn.join(' · ')}</span>`,
      (EN ? `Price levels where pivots of the middle wave degrees cluster (pivots within 0.8 × ATR or 0.4 % of the price are merged into one level).<br><span class="up">Green</span>: up to three nearest levels above the price. <span class="down">Red</span>: up to three nearest below. Levels closer than 0.5 × ATR to the price are omitted.` : `Kursniveaus, an denen sich Wendepunkte der mittleren Wellengrade häufen (Wendepunkte innerhalb 0,8 × ATR bzw. 0,4 % des Kurses werden zu einer Marke zusammengefasst).<br><span class="up">Grün</span>: die bis zu drei nächsten Marken über dem Kurs. <span class="down">Rot</span>: die bis zu drei nächsten darunter. Marken näher als 0,5 × ATR am Kurs werden weggelassen.`));
    h += `<div class="ewtxt">${r.text.map(t => '<p>' + t + '</p>').join('')}</div>`;
    return h + '</div>';
  }

  /* ----- KI-Prompt ----- */
  async function copyText(t) {
    try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(t); return true; } } catch (e) { }
    try {
      const ta = document.createElement('textarea');
      ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return !!ok;
    } catch (e) { return false; }
  }
  function ewRatios(b) {
    const P = b.pts.map(x => x.p), d = b.dir, out = [];
    const x2 = v => fmt(v, 2), pc = v => fmt(v * 100, 1) + ' %';
    // Wellennamen aus den Labels der Zählung (z. B. [i], (iii), c), sonst generisch
    const nm = (i, def) => { const l = b.pts[i] && String(b.pts[i].label || '').replace(/\?$/, ''); return l && l !== '0' ? l : def; };
    if (b.kind === 'abc') {
      const A = d * (P[1] - P[0]);
      if (P.length >= 3 && A) out.push((EN ? `Wave ${nm(2, 'B')} = ${pc(d * (P[1] - P[2]) / A)} of wave ${nm(1, 'A')}` : `Welle ${nm(2, 'B')} = ${pc(d * (P[1] - P[2]) / A)} von Welle ${nm(1, 'A')}`));
      if (P.length >= 4 && A) out.push((EN ? `Wave ${nm(3, 'C')} = ${x2(d * (P[3] - P[2]) / A)} × wave ${nm(1, 'A')}` : `Welle ${nm(3, 'C')} = ${x2(d * (P[3] - P[2]) / A)} × Welle ${nm(1, 'A')}`));
      return out;
    }
    const W1 = d * (P[1] - P[0]);
    if (P.length >= 3 && W1) out.push((EN ? `Wave ${nm(2, '2')} retraces ${pc(d * (P[1] - P[2]) / W1)} of wave ${nm(1, '1')}` : `Welle ${nm(2, '2')} korrigiert ${pc(d * (P[1] - P[2]) / W1)} von Welle ${nm(1, '1')}`));
    if (P.length >= 4 && W1) out.push((EN ? `Wave ${nm(3, '3')} = ${x2(d * (P[3] - P[2]) / W1)} × wave ${nm(1, '1')}` : `Welle ${nm(3, '3')} = ${x2(d * (P[3] - P[2]) / W1)} × Welle ${nm(1, '1')}`));
    if (P.length >= 5) { const W3 = d * (P[3] - P[2]); if (W3) out.push((EN ? `Wave ${nm(4, '4')} retraces ${pc(d * (P[3] - P[4]) / W3)} of wave ${nm(3, '3')}` : `Welle ${nm(4, '4')} korrigiert ${pc(d * (P[3] - P[4]) / W3)} von Welle ${nm(3, '3')}`)); }
    if (P.length >= 6 && W1) out.push((EN ? `Wave ${nm(5, '5')} = ${x2(d * (P[5] - P[4]) / W1)} × wave ${nm(1, '1')}` : `Welle ${nm(5, '5')} = ${x2(d * (P[5] - P[4]) / W1)} × Welle ${nm(1, '1')}`));
    if (P.length >= 7) { const T = d * (P[5] - P[0]); if (T) out.push((EN ? `Wave ${nm(6, 'A')} = ${pc(d * (P[5] - P[6]) / T)} of the total move 0–5` : `Welle ${nm(6, 'A')} = ${pc(d * (P[5] - P[6]) / T)} der Gesamtbewegung 0–5`)); }
    if (P.length >= 8) { const A = d * (P[5] - P[6]); if (A) out.push((EN ? `Wave ${nm(7, 'B')} = ${pc(d * (P[7] - P[6]) / A)} of wave ${nm(6, 'A')}` : `Welle ${nm(7, 'B')} = ${pc(d * (P[7] - P[6]) / A)} von Welle ${nm(6, 'A')}`)); }
    if (P.length >= 9) { const A = d * (P[5] - P[6]); if (A) out.push((EN ? `Wave ${nm(8, 'C')} = ${x2(d * (P[7] - P[8]) / A)} × wave ${nm(6, 'A')}` : `Welle ${nm(8, 'C')} = ${x2(d * (P[7] - P[8]) / A)} × Welle ${nm(6, 'A')}`)); }
    return out;
  }
  function ewPrompt(h, r, question) {
    const p2 = n => String(n).padStart(2, '0');
    const when = t => { const d = new Date(t * 1000); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
    const [base, quote] = splitSym(state.symbol);
    const bars = r._bars || [];
    const last = r.lastPrice || (bars.length ? bars[bars.length - 1].c : 0);
    const f = v => fmt(v, autoDec(last || v || 1));
    const tfName = h.sub.split(' · ');
    const mu = (r.thr && r.thr[1]) || 4 * scaleOf();
    const L = [];
    L.push((EN ? 'You are an experienced Elliott Wave analyst. I use the app "Chartsee", which automatically creates a rule-based Elliott count. Please review this count critically and discuss possible adjustments with me.' : 'Du bist ein erfahrener Elliott-Wellen-Analyst. Ich nutze die App „Chartsee“, die automatisch eine regelbasierte Elliott-Zählung erzeugt. Bitte prüfe diese Zählung kritisch und bespreche mit mir mögliche Anpassungen.'));
    L.push('', (EN ? '## Market' : '## Markt'));
    L.push(`- Symbol: ${base}/${quote} (Binance Spot)`);
    L.push((EN ? `- Horizon: ${h.name}, timeframe ${tfName[0]} (${tfName[1]})` : `- Horizont: ${h.name}, Zeitrahmen ${tfName[0]} (${tfName[1]})`));
    if (bars.length) L.push((EN ? `- Analyzed candles: ${bars.length} (${when(bars[0].t)} to ${when(bars[bars.length - 1].t)})` : `- Analysierte Kerzen: ${bars.length} (${when(bars[0].t)} bis ${when(bars[bars.length - 1].t)})`));
    if (last) L.push((EN ? `- Last price: ${f(last)} (as of ${when(Date.now() / 1000)})` : `- Letzter Kurs: ${f(last)} (Stand ${when(Date.now() / 1000)})`));
    L.push((EN ? `- Wave sensitivity: ${ew.mult === 'auto' ? 'Auto' : 'manual'} (scaling ${fmt(scaleOf(), 2)}; thresholds per degree fine → coarse: ${(r.thr || []).map(x => fmt(x, 1)).join(' / ')} × ATR(14), automatically calibrated to the timeframe)` : `- Wellen-Empfindlichkeit: ${ew.mult === 'auto' ? 'Auto' : 'manuell'} (Skalierung ${fmt(scaleOf(), 2)}; Schwellen je Grad fein → grob: ${(r.thr || []).map(x => fmt(x, 1)).join(' / ')} × ATR(14), automatisch auf den Zeitrahmen kalibriert)`));
    L.push('', (EN ? '## The app\'s count' : '## Zählung der App'));
    if (r.ok && r.best) {
      const b = r.best;
      const art = b.kind === 'abc' ? (b.struct === 'erste Welle' ? (EN ? 'first downward wave (A or 1)' : 'erste Abwärtswelle (A bzw. 1)') : (EN ? 'Correction ' : 'Korrektur ') + (b.struct || 'A-B-C')) : b.diag ? (EN ? 'Diagonal (5 waves, wedge; wave 4 may overlap wave 1)' : 'Diagonale (5 Wellen, Keil; Welle 4 darf Welle 1 überlappen)') : (EN ? '5-wave impulse' : '5-Wellen-Impuls');
      L.push((EN ? `- Status: ${b.state}` : `- Stand: ${b.state}`));
      L.push((EN ? `- Type: ${art}, direction ${b.dir > 0 ? 'upward' : 'downward'}` : `- Art: ${art}, Richtung ${b.dir > 0 ? 'aufwärts' : 'abwärts'}`));
      L.push((EN ? `- Rule fit (running structure of this timeframe, degree ${(r.degNames || WV.DEG_NAME)[r.gp]}; the weekly count has its own fit): ${Math.round(Math.min(1, b.score) * 100)} %` : `- Regel-Passung (laufende Struktur dieses Zeitrahmens, Grad ${(r.degNames || WV.DEG_NAME)[r.gp]}; die Wochenzählung hat eine eigene Passung): ${Math.round(Math.min(1, b.score) * 100)} %`));
      L.push((EN ? '- Pivots:' : '- Wendepunkte:'));
      for (const q of b.pts) L.push((EN ? `  - ${q.label}: ${q.type === 'H' ? 'high' : 'low'}, ${when(q.t)}, ${f(q.p)}${q.tentative ? ' (provisional, price still moving)' : ''}` : `  - ${q.label}: ${q.type === 'H' ? 'Hoch' : 'Tief'}, ${when(q.t)}, ${f(q.p)}${q.tentative ? ' (vorläufig, Kurs läuft noch)' : ''}`));
      const rt = ewRatios(b);
      if (r.ratios && r.ratios.length) { L.push((EN ? `- Proportions (${r.ratiosLog ? 'logarithmic, percentage' : 'linear, in price units'}):` : `- Proportionen (${r.ratiosLog ? 'logarithmisch, prozentual' : 'linear, in Kurseinheiten'}):`)); r.ratios.forEach(x => L.push('  - ' + x)); }
      else if (rt.length) { L.push((EN ? '- Proportions (linear, in price units):' : '- Proportionen (linear, in Kurseinheiten):')); rt.forEach(x => L.push('  - ' + x)); }
      if (b.targets.length) L.push((EN ? '- Targets: ' : '- Ziele: ') + b.targets.map(t => `${t.label} → ${f(t.p)}`).join('; '));
      if (b.invalid) L.push((EN ? `- Count invalid at: ${f(b.invalid.p)} (${b.invalid.text})` : `- Zählung ungültig bei: ${f(b.invalid.p)} (${b.invalid.text})`));
      const pz = r.primary.zone;
      if (pz) L.push(pz.levels.length < 2 ? (EN ? `- Target level (no confluence, single Fibonacci level): ${f(pz.lo)} (${pz.levels.map(x => x.label).join(', ')})` : `- Zielmarke (keine Konfluenz, einzelne Fibonacci-Marke): ${f(pz.lo)} (${pz.levels.map(x => x.label).join(', ')})`) : (EN ? `- Target zone (Fibonacci confluence): ${f(pz.lo)} – ${f(pz.hi)} (${pz.levels.map(x => x.label).join(', ')})` : `- Zielzone (Fibonacci-Konfluenz): ${f(pz.lo)} – ${f(pz.hi)} (${pz.levels.map(x => x.label).join(', ')})`));
      if (r.ctxCapped) L.push((EN ? `- Capped at the 1W target: ${r.ctxCapped.dropped.map(x => `${x.label} = ${f(x.p)}`).join(', ')} would lie below the target of the higher-degree wave ${r.ctx.run} and is dropped (partial target beyond the final target)` : `- Begrenzt auf das 1W-Ziel: ${r.ctxCapped.dropped.map(x => `${x.label} = ${f(x.p)}`).join(', ')} läge unter dem Ziel der übergeordneten Welle ${r.ctx.run} und entfällt (Teilziel jenseits des Endziels)`));
      if (r.down) {
        const dn = r.down;
        L.push((EN ? `- Downtrend analysis: decline from the high ${f(dn.top.p)} (${when(dn.top.t)}) to ${f(last)} (${fmt(dn.dropPct, 1)} %), lowest point so far ${f(dn.low.p)}` : `- Abwärtstrend-Analyse: Rückgang vom Hoch ${f(dn.top.p)} (${when(dn.top.t)}) auf ${f(last)} (${fmt(dn.dropPct, 1)} %), bisher tiefster Punkt ${f(dn.low.p)}`));
        L.push((EN ? `  - Count of the decline (degree ${(r.degNames || WV.DEG_NAME)[dn.deg]}): ${dn.title}; ${dn.state}; expected: ${dn.next}` : `  - Zählung des Rückgangs (Grad ${(r.degNames || WV.DEG_NAME)[dn.deg]}): ${dn.title}; ${dn.state}; erwartet: ${dn.next}`));
        if (dn.adv) L.push((EN ? `  - Retracement levels of the previous upward move ${f(dn.adv.p)} → ${f(dn.top.p)}${dn.retr.length && dn.retr[0].log ? ' (calculated logarithmically)' : ' (calculated linearly)'}: ` : `  - Rücklaufmarken der vorherigen Aufwärtsbewegung ${f(dn.adv.p)} → ${f(dn.top.p)}${dn.retr.length && dn.retr[0].log ? ' (logarithmisch gerechnet)' : ' (linear gerechnet)'}: `) + dn.retr.map(x => `${fmt(x.r * 100, 1)} % = ${f(x.p)}`).join(', '));
      }
      if (r.altCount) L.push((EN ? `- Alternative count (fit ${Math.round(Math.min(1, r.altCount.score) * 100)} %): ${r.altCount.title}` : `- Alternative Zählung (Passung ${Math.round(Math.min(1, r.altCount.score) * 100)} %): ${r.altCount.title}`));
      if (r.ctx) {
        const x = r.ctx;
        L.push((EN ? `- Higher-degree count (weekly candles, full history, fit ${Math.round(Math.min(1, x.score) * 100)} %): ${x.state}` : `- Übergeordnete Zählung (Wochenkerzen, gesamte Historie, Passung ${Math.round(Math.min(1, x.score) * 100)} %): ${x.state}`));
        L.push((EN ? '  - Pivots: ' : '  - Wendepunkte: ') + x.pts.map(q => `${q.label} ${when(q.t).slice(0, 10)} ${f(q.p)}`).join(', '));
        L.push((EN ? '  - Proportions: ' : '  - Proportionen: ') + x.ratios.join('; '));
        if (x.notes && x.notes.length) L.push((EN ? '  - Internal structure: ' : '  - Innerer Aufbau: ') + x.notes.join('; ') + (EN ? ' (count downgraded)' : ' (Zählung abgewertet)'));
        if (x.wickNotes && x.wickNotes.length) L.push((EN ? '  - Wick filter: ' : '  - Docht-Filter: ') + x.wickNotes.join('; '));
        if (x.zone) L.push((EN ? `  - Target wave ${x.run}: ${x.zone.levels.length < 2 ? f(x.zone.lo) : f(x.zone.lo) + ' – ' + f(x.zone.hi)} (${x.zone.levels.map(q => q.label).join(', ')})` : `  - Ziel Welle ${x.run}: ${x.zone.levels.length < 2 ? f(x.zone.lo) : f(x.zone.lo) + ' – ' + f(x.zone.hi)} (${x.zone.levels.map(q => q.label).join(', ')})`));
        if (x.cap) L.push((EN ? `  - ${x.capText}: limit ${f(x.cap)}` : `  - ${x.capText}: Grenze ${f(x.cap)}`));
        L.push((EN ? `  - Invalid above ${f(x.invalid.p)}; against the rules: ${x.hard.text} (${f(x.hard.p)})` : `  - Ungültig über ${f(x.invalid.p)}; regelwidrig ${x.hard.text} (${f(x.hard.p)})`));
        if (x.alt) L.push((EN ? `  - Alternative higher-degree count (fit ${Math.round(Math.min(1, x.alt.score) * 100)} %): ${x.alt.state}; ` : `  - Alternative übergeordnete Zählung (Passung ${Math.round(Math.min(1, x.alt.score) * 100)} %): ${x.alt.state}; `) + x.alt.pts.map(q => `${q.label} ${f(q.p)}`).join(', ') + (x.alt.zone ? (EN ? `; target ${x.alt.zone.levels.length < 2 ? f(x.alt.zone.lo) : f(x.alt.zone.lo) + ' – ' + f(x.alt.zone.hi)}` : `; Ziel ${x.alt.zone.levels.length < 2 ? f(x.alt.zone.lo) : f(x.alt.zone.lo) + ' – ' + f(x.alt.zone.hi)}`) : '') + (x.alt.notes && x.alt.notes.length ? (EN ? `; internal structure: ${x.alt.notes.join('; ')}` : `; innerer Aufbau: ${x.alt.notes.join('; ')}`) : ''));
      }
      if (r.ctxUp) {
        const x = r.ctxUp;
        L.push((EN ? `- Higher-degree upward count (weekly candles, full history, fit ${Math.round(Math.min(1, x.score) * 100)} %): ${x.state}` : `- Übergeordnete Aufwärtszählung (Wochenkerzen, gesamte Historie, Passung ${Math.round(Math.min(1, x.score) * 100)} %): ${x.state}`));
        L.push((EN ? '  - Pivots: ' : '  - Wendepunkte: ') + x.pts.map(q => `${q.label} ${when(q.t).slice(0, 10)} ${f(q.p)}`).join(', '));
        L.push((EN ? '  - Proportions: ' : '  - Proportionen: ') + x.ratios.join('; '));
        if (x.notes && x.notes.length) L.push((EN ? '  - Internal structure: ' : '  - Innerer Aufbau: ') + x.notes.join('; ') + (EN ? ' (count downgraded)' : ' (Zählung abgewertet)'));
        if (x.wickNotes && x.wickNotes.length) L.push((EN ? '  - Wick filter: ' : '  - Docht-Filter: ') + x.wickNotes.join('; '));
        if (x.zone) L.push((EN ? `  - Target wave ${x.run}: ${x.zone.levels.length < 2 ? f(x.zone.lo) : f(x.zone.lo) + ' – ' + f(x.zone.hi)} (${x.zone.levels.map(q => q.label).join(', ')})` : `  - Ziel Welle ${x.run}: ${x.zone.levels.length < 2 ? f(x.zone.lo) : f(x.zone.lo) + ' – ' + f(x.zone.hi)} (${x.zone.levels.map(q => q.label).join(', ')})`));
        if (x.cap) L.push((EN ? `  - ${x.capText}: limit ${f(x.cap)}` : `  - ${x.capText}: Grenze ${f(x.cap)}`));
        L.push((EN ? `  - Invalid below ${f(x.invalid.p)}; against the rules: ${x.hard.text} (${f(x.hard.p)})` : `  - Ungültig unter ${f(x.invalid.p)}; regelwidrig ${x.hard.text} (${f(x.hard.p)})`));
        if (x.alt) L.push((EN ? `  - Alternative upward count (fit ${Math.round(Math.min(1, x.alt.score) * 100)} %): ${x.alt.state}; ` : `  - Alternative Aufwärtszählung (Passung ${Math.round(Math.min(1, x.alt.score) * 100)} %): ${x.alt.state}; `) + x.alt.pts.map(q => `${q.label} ${f(q.p)}`).join(', ') + (x.alt.zone ? (EN ? `; target ${x.alt.zone.levels.length < 2 ? f(x.alt.zone.lo) : f(x.alt.zone.lo) + ' – ' + f(x.alt.zone.hi)}` : `; Ziel ${x.alt.zone.levels.length < 2 ? f(x.alt.zone.lo) : f(x.alt.zone.lo) + ' – ' + f(x.alt.zone.hi)}`) : '') + (x.alt.notes && x.alt.notes.length ? (EN ? `; internal structure: ${x.alt.notes.join('; ')}` : `; innerer Aufbau: ${x.alt.notes.join('; ')}`) : ''));
      }
      if (r.alt && r.alt.zone) L.push((EN ? `- Alternative scenario: ${(r.alt.title || 'Counter-move into the typical retracement zone').replace(/^Alternative:\s*/, '')}, zone ${f(r.alt.zone.lo)} – ${f(r.alt.zone.hi)}${r.alt.reached ? ' (already reached)' : ''}` : `- Alternativszenario: ${(r.alt.title || 'Gegenbewegung bis zur Regelanlaufzone').replace(/^Alternative:\s*/, '')}, Zone ${f(r.alt.zone.lo)} – ${f(r.alt.zone.hi)}${r.alt.reached ? ' (bereits erreicht)' : ''}`));
      if (r.alt && r.alt.limits && r.alt.limits.length) L.push((EN ? '  - Void or reached from: ' : '  - Entfällt bzw. erreicht ab: ') + r.alt.limits.map(x => `${f(x.p)} (${x.text})`).join('; ') + (r.alt.moving ? (EN ? '; the zone shifts with every new extreme of the current wave' : '; die Zone verschiebt sich mit jedem neuen Extrem der laufenden Welle') : ''));
      if (r.alt && r.alt.rev) L.push(`- ${r.alt.rev.title}: ` + r.alt.rev.limits.map(x => `${f(x.p)} (${x.text})`).join('; '));
      if (r.channel) L.push((EN ? `- Channel of the latest swings: ${r.channel.status === 'intakt' ? 'intact' : r.channel.status}` : `- Kanal der letzten Schwankungen: ${r.channel.status}`));
      { const ku = r.levels.filter(x => x.kind === 'up').map(x => f(x.p)), kd = r.levels.filter(x => x.kind === 'down').map(x => f(x.p));
        if (ku.length || kd.length) L.push((EN ? `- Key levels (clusters of earlier pivots, in the chart green above / red below the price): above ${ku.join(', ') || '–'}; below ${kd.join(', ') || '–'}` : `- Schlüsselmarken (Häufungen früherer Wendepunkte, im Chart grün über / rot unter dem Kurs): über ${ku.join(', ') || '–'}; unter ${kd.join(', ') || '–'}`)); }
      L.push((EN ? '- Count per wave degree (coarse → fine, pivots with labels; "?" = provisional):' : '- Zählung je Wellengrad (grob → fein, Wendepunkte mit Labels; „?“ = vorläufig):'));
      let nDeg = 0;
      if (r.ctxTop && r.ctxMap && r.ctxMap.length) { L.push((EN ? '  - 1W count (top level): ' : '  - 1W-Zählung (oberste Ebene): ') + r.ctxMap.map(q => `${q.label}@${f(q.p)}`).join(', ')); nDeg++; }
      for (const g of [3, 2, 1, 0]) {
        // Nur die jüngsten 8 Labels je Grad; gekürzte Listen mit „…“ kennzeichnen (ab 1.55) – vorher fehlte z. B. das erste
        // „(W)“ kommentarlos und die Zählung begann scheinbar mit „(X)“
        const lbAll = r.labels.filter(x => x.deg === g), lb = lbAll.slice(-8), cut = lbAll.length > lb.length;
        if (lb.length) { L.push((EN ? `  - Degree ${(r.degNames || WV.DEG_NAME)[g]}: ` : `  - Grad ${(r.degNames || WV.DEG_NAME)[g]}: `) + (cut ? (EN ? `… (${lbAll.length - lb.length} earlier omitted) ` : `… (${lbAll.length - lb.length} frühere ausgelassen) `) : '') + lb.map(x => `${x.text}@${when(x.t).slice(0, 10)} ${f(x.p)}`).join(', ')); nDeg++; }
      }
      if (!nDeg) L.push((EN ? '  - (no sub-waves: the waves cannot be resolved further on this timeframe)' : '  - (keine Teilwellen: Die Wellen sind auf diesem Zeitrahmen nicht weiter auflösbar)'));
      if (r.structNotes && r.structNotes.length) r.structNotes.forEach(t => L.push((EN ? '  - Note: ' : '  - Hinweis: ') + t));
    } else if (r.ok && r.none) {
      L.push((EN ? '- The app currently finds no clean count that fits its rules.' : '- Die App findet aktuell keine saubere Zählung, die zu ihren Regeln passt.'));
    } else {
      L.push('- ' + (r.reason || (EN ? 'No analysis possible.' : 'Keine Analyse möglich.')));
    }
    if (bars.length >= 30) {
      const piv = EW.zigzag(bars, mu).slice(-12);
      L.push('', (EN ? '## Latest pivots (ATR zigzag, unfiltered)' : '## Letzte Wendepunkte (ATR-Zigzag, ungefiltert)'));
      for (const q of piv) L.push((EN ? `- ${q.type === 'H' ? 'High' : 'Low'} ${when(q.t)} ${f(q.p)}${q.prov ? ' (provisional)' : ''}` : `- ${q.type === 'H' ? 'Hoch' : 'Tief'} ${when(q.t)} ${f(q.p)}${q.prov ? ' (vorläufig)' : ''}`));
    }
    L.push('', (EN ? '## Rules and heuristics of the app' : '## Regeln und Heuristiken der App'));
    L.push((EN ? '- Nesting: all wave degrees are counted top-down. Each wave is subdivided on the next finer degree only within its own section: waves 1, 3, 5 and C into five sub-waves (impulse or diagonal), waves 2, 4, B, W, X, Y into three (A-B-C, W-X-Y) or five (triangle), wave A into five or three. The top level is the 1W count if its waves can be subdivided validly on the timeframe, otherwise the best count of the coarsest degree.' : '- Verschachtelung: Alle Wellengrade werden von oben nach unten gezählt. Jede Welle wird nur innerhalb ihres eigenen Abschnitts auf dem nächstfeineren Grad unterteilt: Wellen 1, 3, 5 und C in fünf Teilwellen (Impuls oder Diagonale), Wellen 2, 4, B, W, X, Y in drei (A-B-C, W-X-Y) bzw. fünf (Dreieck), Welle A in fünf oder drei. Oberste Ebene ist die 1W-Zählung, wenn sich ihre Wellen auf dem Zeitrahmen regelgerecht unterteilen lassen, sonst die beste Zählung des gröbsten Grades.'));
    L.push((EN ? '- Impulse: wave 2 never falls below the start of wave 1; wave 3 is never the shortest of waves 1, 3 and 5; wave 4 does not overlap the range of wave 1. Exception diagonal (wedge): wave 4 may run into the range of wave 1; contracting 3 < 1, 4 < 2, 5 < 3, expanding the other way round; wave 3 beyond the end of 1, wave 5 beyond the end of 3.' : '- Impuls: Welle 2 fällt nie unter den Start von Welle 1; Welle 3 ist nie die kürzeste der Wellen 1, 3 und 5; Welle 4 überlappt den Bereich von Welle 1 nicht. Ausnahme Diagonale (Keil): Welle 4 darf in den Bereich von Welle 1 laufen; kontrahierend 3 < 1, 4 < 2, 5 < 3, expandierend umgekehrt; Welle 3 über das Ende von 1, Welle 5 über das Ende von 3.'));
    L.push((EN ? '- Scoring: wave 2 ideally 0.5–0.66 of wave 1 (allowed 0.2–0.95); wave 3 ideally 1.4–2.7 × wave 1; wave 4 ideally 0.236–0.5 of wave 3 (allowed 0.1–0.8); wave 5 close to 0.618, 1 or 1.618 × wave 1; alternation of waves 2 and 4 is rewarded. A running wave 2 with more than 0.95 retracement is discarded, from 0.886 downgraded.' : '- Bewertung: Welle 2 ideal 0,5–0,66 von Welle 1 (zulässig 0,2–0,95); Welle 3 ideal 1,4–2,7 × Welle 1; Welle 4 ideal 0,236–0,5 von Welle 3 (zulässig 0,1–0,8); Welle 5 nahe 0,618, 1 oder 1,618 × Welle 1; Alternation von Welle 2 und 4 wird belohnt. Eine laufende Welle 2 mit mehr als 0,95 Rücklauf wird verworfen, ab 0,886 abgewertet.'));
    L.push((EN ? '- Projection path: a running counter-wave (2, 4, B) never ends below its previous extreme; if its rule zone is already exceeded, its projected end lies at the next Fibonacci level beyond (up to 88.6 %), and targets of the following wave are projected from there. The reversal arrow after wave 3 is wave 4 (38.2 % of wave 3) and stays outside the range of wave 1. Targets of the timeframe count beyond the target of the shown 1W downward count are dropped (a partial target is never beyond the final target).' : '- Projektionspfad: Eine laufende Gegenwelle (2, 4, B) endet nie unter ihrem bisherigen Extrem; ist ihre Regelzone schon überschritten, liegt ihr projiziertes Ende auf der nächsten Fibonacci-Marke darüber (bis 88,6 %), Ziele der Folgewelle werden ab dort abgetragen. Der Wendepfeil nach Welle 3 ist Welle 4 (38,2 % von Welle 3) und bleibt außerhalb des Bereichs von Welle 1. Ziele der Zeitrahmen-Zählung jenseits des Ziels der gezeigten 1W-Abwärtszählung entfallen (Teilziel nie jenseits des Endziels).'));
    L.push((EN ? '- Correction A-B-C (one rule for all counts): zigzag with B below 100 % of A, ideally 0.5–0.79 (allowed 0.2–1), C close to 0.618, 1 or 1.618 × A; flat with B from 0.9 × A, expanded up to 2 × A. Time: if B lasts less than a quarter as long as A, A-B-C is downgraded (linearly down to × 0.7).' : '- Korrektur A-B-C (eine Regel für alle Zählungen): Zickzack mit B unter 100 % von A, ideal 0,5–0,79 (zulässig 0,2–1), C nahe 0,618, 1 oder 1,618 × A; Flat mit B ab 0,9 × A, expandiert bis 2 × A. Zeit: Dauert B weniger als ein Viertel so lange wie A, wird A-B-C abgewertet (linear bis × 0,7).'));
    if (r.ctx) L.push((EN ? '- Higher-degree count: weekly candles of the full history, percentage zigzag (12 / 18 / 25 %), logarithmic wave lengths. The search is for a downward impulse [i]-[iv] with [v] running or [i]-[ii] with [iii] running; [iv] may overlap [i] only as a diagonal (contracting: [iii] < [i] and [iv] < [ii]; expanding: [iii] > [i] and [iv] > [ii]; checked logarithmically and in price units). Counts from the cycle high (highest high before the structure) take precedence. Internal structure: each wave is subdivided on the finer degrees of the weekly candles ([i]/[iii] of an impulse in five parts, [ii]/[iv] in three parts, diagonal in three or five parts); a clearly different structure downgrades the count (× 0.75), an unclear one slightly (× 0.9). Targets for [v] – impulse: 61.8 / 100 / 161.8 % of [i]; contracting diagonal: 38.2 / 50 % of [iii], expanding: 100 / 123.6 / 161.8 % of [iii]; also 61.8 % of [i]–[iii], 127.2 / 161.8 % of [iv] (log), 123.6 / 161.8 % external retracement of [iv] and of its first sub-wave, 78.6 / 88.6 % retracement of the previous cycle. If [iii] is shorter than [i] (or contracting diagonal), [v] must stay shorter than [iii]; with an expanding diagonal longer. Projections more than 85 % below the starting point of the current wave (end of [iv] or [ii]) are discarded. If the 1W wave is running in the chart, its target zone is the target of the primary scenario; the timeframe count provides the next partial target.' : '- Übergeordnete Zählung: Wochenkerzen der gesamten Historie, Prozent-Zigzag (12 / 18 / 25 %), logarithmische Wellenlängen. Gesucht wird ein Abwärtsimpuls [i]-[iv] mit laufender [v] oder [i]-[ii] mit laufender [iii]; [iv] darf [i] nur als Diagonale überlappen (kontrahierend: [iii] < [i] und [iv] < [ii]; expandierend: [iii] > [i] und [iv] > [ii]; geprüft logarithmisch und in Kurseinheiten). Zählungen ab dem Zyklushoch (höchstes Hoch vor der Struktur) haben Vorrang. Innerer Aufbau: Jede Welle wird auf den feineren Graden der Wochenkerzen unterteilt ([i]/[iii] eines Impulses fünfteilig, [ii]/[iv] dreiteilig, Diagonale drei- oder fünfteilig); ein eindeutig anderer Aufbau wertet die Zählung ab (× 0,75), ein unklarer leicht (× 0,9). Ziele für [v] – Impuls: 61,8 / 100 / 161,8 % von [i]; Diagonale kontrahierend: 38,2 / 50 % von [iii], expandierend: 100 / 123,6 / 161,8 % von [iii]; außerdem 61,8 % von [i]–[iii], 127,2 / 161,8 % von [iv] (log), 123,6 / 161,8 % externer Rücklauf von [iv] und von dessen erster Teilwelle, 78,6 / 88,6 % Rücklauf des vorherigen Zyklus. Ist [iii] kürzer als [i] (oder kontrahierende Diagonale), muss [v] kürzer als [iii] bleiben; bei expandierender Diagonale länger. Projektionen mehr als 85 % unter dem Ausgangspunkt der laufenden Welle (Ende von [iv] bzw. [ii]) werden verworfen. Läuft die 1W-Welle im Chart, ist ihre Zielzone das Ziel des Primärszenarios; die Zählung des Zeitrahmens liefert das nächste Teilziel.'));
    if (r.ctxUp) L.push((EN ? '- Higher-degree upward count: the same weekly candles, rules and ratios as the downward count with the sides swapped (start = low, [i]/[iii]/[v] = highs). Additionally the variant "[i] complete, [ii] running" with targets from the retracements 38.2 / 50 / 61.8 / 78.6 % of [i] (linear) and 50 / 61.8 % (log); fit there base value 0.6 × 0.6 × downgrade of the internal structure. Projections above 6.7 times the starting low are discarded. The nested overall count of the timeframe still uses the downward count as the top level.' : '- Übergeordnete Aufwärtszählung: dieselben Wochenkerzen, Regeln und Verhältnisse wie die Abwärtszählung mit vertauschten Seiten (Start = Tief, [i]/[iii]/[v] = Hochs). Zusätzlich Variante „[i] abgeschlossen, [ii] läuft“ mit Zielen aus den Rückläufen 38,2 / 50 / 61,8 / 78,6 % von [i] (linear) und 50 / 61,8 % (log); Passung dort Grundwert 0,6 × 0,6 × Abwertung des inneren Aufbaus. Projektionen über dem 6,7-Fachen des Ausgangstiefs werden verworfen. Die verschachtelte Gesamtzählung des Zeitrahmens nutzt weiterhin die Abwärtszählung als oberste Ebene.'));
    if (r.down) L.push((EN ? '- Downtrend analysis: the highest high of the latest pivots counts as the beginning of the decline; the decline is counted on the degree on which a valid structure (impulse 1-5, A-B-C, W-X-Y or first wave) exists. For A-B-C the same rule as above applies to B, C approx. 0.4–2.8 × A (ideally 0.618–1.7); if C is shorter than 0.95 × A and the counter-move is small, C counts as not yet complete. Target zone = confluence of projections of the current wave and the retracement levels 38.2 / 50 / 61.8 / 78.6 % of the previous upward move (linear, logarithmic from a doubling).' : '- Abwärtstrend-Analyse: Das höchste Hoch der letzten Wendepunkte gilt als Beginn des Rückgangs; der Rückgang wird auf dem Grad gezählt, auf dem eine regelgerechte Struktur (Impuls 1-5, A-B-C, W-X-Y oder erste Welle) vorliegt. Bei A-B-C gilt für B dieselbe Regel wie oben, C ca. 0,4–2,8 × A (ideal 0,618–1,7); ist C kürzer als 0,95 × A und die Gegenbewegung klein, gilt C als noch nicht abgeschlossen. Zielzone = Konfluenz aus Projektionen der laufenden Welle und den Rücklaufmarken 38,2 / 50 / 61,8 / 78,6 % der vorherigen Aufwärtsbewegung (linear, ab einer Verdopplung logarithmisch).'));
    if (r.alt) L.push((EN ? '- Alternatives: "Counter-move first" only changes the order and then leads to the same target as the primary scenario. The further alternative "Trend reversal" appears when the move can already be read as a complete structure (third wave at least 0.95 × the first, or wave 5 beyond wave 3); it is confirmed at the start of the current wave.' : '- Alternativen: „Gegenbewegung zuerst“ ändert nur die Reihenfolge und führt danach zum selben Ziel wie das Primärszenario. Die weitere Alternative „Trendwende“ erscheint, wenn die Bewegung schon als vollständige Struktur lesbar ist (dritte Welle mindestens 0,95 × die erste, oder Welle 5 jenseits von Welle 3); bestätigt wird sie am Start der laufenden Welle.'));
    L.push((EN ? '- The pivots come from an ATR zigzag. The most recent pivot is often still provisional.' : '- Die Wendepunkte stammen aus einem ATR-Zigzag. Der jüngste Wendepunkt ist oft noch vorläufig.'));
    L.push((EN ? '- The app counts four nested wave degrees (1-5, i-v, (1)-(5), (i)-(v)); impulse waves also as diagonals (contracting or expanding), corrections as A-B-C, W-X-Y or triangle. Time is only checked as the duration of B compared to A. Not covered: volume, further time ratios.' : '- Die App zählt vier verschachtelte Wellengrade (1-5, i-v, (1)-(5), (i)-(v)); Impulswellen auch als Diagonale (kontrahierend oder expandierend), Korrekturen als A-B-C, W-X-Y oder Dreieck. Zeit wird nur als Dauer von B gegenüber A geprüft. Nicht abgedeckt: Volumen, weitere Zeitverhältnisse.'));
    L.push('', (EN ? '## Task' : '## Aufgabe'));
    L.push((EN ? '1. Check the count for rule violations and plausibility (proportions, alternation, time).' : '1. Prüfe die Zählung auf Regelverstöße und Plausibilität (Proportionen, Alternation, Zeit).'));
    L.push((EN ? '2. Name the most likely alternative counts and what speaks for and against each.' : '2. Nenne die wahrscheinlichsten Alternativzählungen und was jeweils dafür und dagegen spricht.'));
    L.push((EN ? '3. Suggest concrete adjustments (different sensitivity or wave degree, different starting points) and name price levels that confirm or invalidate a count.' : '3. Schlage konkrete Anpassungen vor (andere Empfindlichkeit oder Wellengrad, andere Startpunkte) und nenne Kursmarken, die eine Zählung bestätigen oder ungültig machen.'));
    if (r.down) L.push((EN ? '3a. Pay particular attention to the count of the downtrend: does the decline really start at the named high? Is it an impulse, an A-B-C or W-X-Y correction? Which level ends the downward move?' : '3a. Prüfe besonders die Zählung des Abwärtstrends: Beginnt der Rückgang wirklich am genannten Hoch? Ist es ein Impuls, eine Korrektur A-B-C oder W-X-Y? Welche Marke beendet die Abwärtsbewegung?'));
    L.push((EN ? '4. Outline a bullish and a bearish scenario with price levels, without a buy or sell recommendation.' : '4. Skizziere ein bullisches und ein bärisches Szenario mit Kursmarken, ohne Kauf- oder Verkaufsempfehlung.'));
    L.push((EN ? '5. Answer in English, structured and concise, and name uncertainties. This is not investment advice.' : '5. Antworte auf Deutsch, strukturiert und knapp, und benenne Unsicherheiten. Das ist keine Anlageberatung.'));
    L.push('', (EN ? '## My question or adjustment' : '## Meine Frage oder Anpassung'));
    L.push(question || (EN ? '(none – please start with a critical overall assessment of the count)' : '(keine – bitte beginne mit einer kritischen Gesamtbewertung der Zählung)'));
    return L.join('\n');
  }

  $('#ew-btn').addEventListener('click', openEw);
  const SENS = [{ v: 'auto', l: 'Auto' }, { v: 2, l: (EN ? 'Fine' : 'Fein') }, { v: 3, l: 'Normal' }, { v: 4.5, l: (EN ? 'Coarse' : 'Grob') }, { v: 8, l: (EN ? 'Very coarse' : 'Sehr grob') }];
  function openEw() {
    ewSel = horizonOfTf(state.tf);
    let res = {};
    const ATR_SVG = (EN ? '<svg class="atr-fig" viewBox="20 95 330 270" role="img" aria-label="Four candles with range 90, 60, 90 and 30; average = ATR = 67.5">' : '<svg class="atr-fig" viewBox="20 95 330 270" role="img" aria-label="Vier Kerzen mit Schwankung 90, 60, 90 und 30; Durchschnitt = ATR = 67,5">') +
      '<g style="stroke-width:1.5">' +
      '<line x1="70" y1="145" x2="70" y2="235" style="stroke:var(--up)"/><rect x="59" y="160" width="22" height="60" rx="2" style="fill:var(--up)"/>' +
      '<line x1="145" y1="150" x2="145" y2="210" style="stroke:var(--down)"/><rect x="134" y="160" width="22" height="40" rx="2" style="fill:var(--down)"/>' +
      '<line x1="156" y1="200" x2="245" y2="200" style="stroke:var(--muted);stroke-width:1;stroke-dasharray:3 3"/>' +
      '<line x1="220" y1="110" x2="220" y2="150" style="stroke:var(--up)"/><rect x="209" y="120" width="22" height="20" rx="2" style="fill:var(--up)"/>' +
      '<line x1="295" y1="105" x2="295" y2="135" style="stroke:var(--down)"/><rect x="284" y="120" width="22" height="10" rx="2" style="fill:var(--down)"/>' +
      '<g style="stroke:var(--accent);fill:none"><path d="M86 145H92V235H86"/><path d="M161 150H167V210H161"/><path d="M236 110H242V200H236"/><path d="M311 105H317V135H311"/></g></g>' +
      (EN ? '<g style="fill:var(--muted);font-size:13px" text-anchor="middle"><text x="80" y="262">90</text><text x="155" y="262">60</text><text x="230" y="262">90</text><text x="230" y="279">with gap</text><text x="305" y="262">30</text></g>' : '<g style="fill:var(--muted);font-size:13px" text-anchor="middle"><text x="80" y="262">90</text><text x="155" y="262">60</text><text x="230" y="262">90</text><text x="230" y="279">mit Sprung</text><text x="305" y="262">30</text></g>') +
      '<rect x="40" y="298" width="300" height="56" rx="8" style="fill:rgba(139,124,255,.14);stroke:var(--accent);stroke-width:.6"/>' +
      (EN ? '<text x="190" y="321" text-anchor="middle" style="fill:var(--text);font-size:14px;font-weight:600">Average = ATR</text>' : '<text x="190" y="321" text-anchor="middle" style="fill:var(--text);font-size:14px;font-weight:600">Durchschnitt = ATR</text>') +
      '<text x="190" y="341" text-anchor="middle" style="fill:var(--muted);font-size:13px">(90 + 60 + 90 + 30) / 4 = ' + (EN ? '67.5' : '67,5') + '</text></svg>';
    const secI = (key, title, info, st) => (EN ? `<div class="sec seci"${st ? ' style="' + st + '"' : ''}><button class="ibtn${ewInfoOpen.has(key) ? ' on' : ''}" data-i="${key}" aria-label="Explanation">i</button>${title}</div><div class="kvinfo" data-i="${key}"${ewInfoOpen.has(key) ? '' : ' hidden'}>${info}</div>` : `<div class="sec seci"${st ? ' style="' + st + '"' : ''}><button class="ibtn${ewInfoOpen.has(key) ? ' on' : ''}" data-i="${key}" aria-label="Erklärung">i</button>${title}</div><div class="kvinfo" data-i="${key}"${ewInfoOpen.has(key) ? '' : ' hidden'}>${info}</div>`);
    const root = el('<div>' + secI('sens', (EN ? 'Wave sensitivity' : 'Wellen-Empfindlichkeit'), (EN ? 'Determines from which counter-move a high or low counts as a pivot. It is measured in multiples of the ATR(14), the average candle range of the last 14 candles.<br><b>Auto</b>: the thresholds of the four wave degrees are set per timeframe so that each degree yields a countable number of pivots (scaling 1).<br><b>Fine / Normal / Coarse / Very coarse</b> and the <b>custom threshold</b> scale these thresholds (3 equals Auto, larger = fewer, larger waves; smaller = more, smaller waves).' : 'Legt fest, ab welcher Gegenbewegung ein Hoch oder Tief als Wendepunkt zählt. Gemessen wird in Vielfachen der ATR(14), der durchschnittlichen Kerzenspanne der letzten 14 Kerzen.<br><b>Auto</b>: Die Schwellen der vier Wellengrade werden je Zeitrahmen so bestimmt, dass jeder Grad eine zählbare Anzahl Wendepunkte liefert (Skalierung 1).<br><b>Fein / Normal / Grob / Sehr grob</b> und die <b>eigene Schwelle</b> skalieren diese Schwellen (3 entspricht Auto, größer = weniger, größere Wellen; kleiner = mehr, kleinere Wellen).'), 'margin-top:0') + '<div class="seg" id="ew-sens"></div>' +
      (EN ? '<div class="manual"><label for="ew-mult">Custom threshold (3 = Auto, larger = coarser)</label><div class="stepper"><button id="ew-minus" aria-label="Smaller">−</button>' : '<div class="manual"><label for="ew-mult">Eigene Schwelle (3 = Auto, größer = gröber)</label><div class="stepper"><button id="ew-minus" aria-label="Kleiner">−</button>') +
      (EN ? '<input id="ew-mult" type="text" inputmode="decimal" autocomplete="off" placeholder="e.g. 7.5"><button id="ew-plus" aria-label="Larger">+</button><button id="ew-set" class="set">Set</button></div></div>' : '<input id="ew-mult" type="text" inputmode="decimal" autocomplete="off" placeholder="z. B. 7,5"><button id="ew-plus" aria-label="Größer">+</button><button id="ew-set" class="set">Setzen</button></div></div>') +
      secI('atr', (EN ? 'What is ATR?' : 'Was ist ATR?'), (EN ? 'The <b>ATR</b> (<b>Average True Range</b>) shows <b>how much the price fluctuates per candle on average</b>.' : 'Die <b>ATR</b> (<b>Average True Range</b>, auf Deutsch: durchschnittliche wahre Schwankungsbreite) zeigt, <b>wie stark der Kurs pro Kerze im Schnitt schwankt</b>.') +
        ATR_SVG +
        (EN ? '<b>How it is calculated:</b><ul><li>For each candle, measure the distance from the highest to the lowest point (purple bracket).</li>' : '<b>So wird gerechnet:</b><ul><li>Bei jeder Kerze misst man den Abstand vom höchsten zum tiefsten Punkt (violette Klammer).</li>') +
        (EN ? '<li>If the price jumps between two candles (candle 3, dashed), the gap counts too.</li>' : '<li>Springt der Kurs zwischen zwei Kerzen (Kerze 3, gestrichelt), zählt der Sprung mit.</li>') +
        (EN ? '<li>The average is taken over the last 14 candles. That is the ATR.</li></ul>' : '<li>Aus den letzten 14 Kerzen wird der Durchschnitt gebildet. Das ist die ATR.</li></ul>') +
        (EN ? '<b>What is it used for in the app?</b> Small wiggles should not count as a wave. Only when the price moves a good distance in the opposite direction (e.g. 3 × ATR) does a new wave begin.' : '<b>Wozu in der App?</b> Kleine Wackler sollen nicht als Welle zählen. Erst wenn der Kurs ein gutes Stück in die Gegenrichtung läuft (z. B. 3 × ATR), beginnt eine neue Welle.') +
        (EN ? '<br><small>Example: ATR = 250 USDT → a new wave only from a 750 USDT counter-move.</small>' : '<br><small>Beispiel: ATR = 250 USDT → eine neue Welle erst ab 750 USDT Gegenbewegung.</small>') +
        (EN ? '<br><br><b>How accurate is the measurement?</b> That depends mainly on how many candles are averaged:<ul>' : '<br><br><b>Wie genau ist die Messung?</b> Das hängt vor allem davon ab, über wie viele Kerzen gemittelt wird:<ul>') +
        (EN ? '<li><b>Few candles</b> (e.g. 5): reacts quickly when the market gets more volatile. Drawback: a single outlier candle makes the value jump a lot.</li>' : '<li><b>Wenige Kerzen</b> (z. B. 5): reagiert schnell, wenn der Markt unruhiger wird. Nachteil: Eine einzelne Ausreißer-Kerze lässt den Wert stark springen.</li>') +
        (EN ? '<li><b>Many candles</b> (e.g. 50): a very calm value. Drawback: notices only late when volatility really changes.</li>' : '<li><b>Viele Kerzen</b> (z. B. 50): sehr ruhiger Wert. Nachteil: merkt erst spät, wenn sich die Schwankung wirklich ändert.</li>') +
        (EN ? '<li><b>14 candles</b>: the usual middle ground. This app always uses 14.</li></ul>' : '<li><b>14 Kerzen</b>: der übliche Mittelweg. Diese App nutzt immer 14.</li></ul>') +
        (EN ? '<b>What is a stable average?</b> One that a single outlier candle hardly moves. Example: the ATR is 100, then a candle with 500 comes along:' : '<b>Was ist ein stabiler Mittelwert?</b> Einer, den eine einzelne Ausreißer-Kerze kaum verschiebt. Beispiel: Die ATR liegt bei 100, dann kommt eine Kerze mit 500:') +
        (EN ? '<table class="atr-tab"><tr><th>Averaged over</th><th>new ATR</th><th>Jump</th></tr>' : '<table class="atr-tab"><tr><th>Gemittelt über</th><th>neue ATR</th><th>Sprung</th></tr>') +
        (EN ? '<tr><td>5 candles</td><td>180</td><td>+80 %</td></tr><tr><td>14 candles</td><td>129</td><td>+29 %</td></tr><tr><td>50 candles</td><td>108</td><td>+8 %</td></tr></table>' : '<tr><td>5 Kerzen</td><td>180</td><td>+80 %</td></tr><tr><td>14 Kerzen</td><td>129</td><td>+29 %</td></tr><tr><td>50 Kerzen</td><td>108</td><td>+8 %</td></tr></table>') +
        (EN ? 'The longer the period, the more stable the value, but the slower it reacts.<br>' : 'Je länger der Zeitraum, desto stabiler der Wert, aber desto träger reagiert er.<br>') +
        (EN ? '<b>The measurement is most accurate</b> when there is enough price data (well over 14 candles) and the market has not just had a single extreme spike. ' : '<b>Am genauesten ist die Messung,</b> wenn genug Kursdaten vorliegen (deutlich mehr als 14 Kerzen) und der Markt nicht gerade einen einzelnen Extremausschlag hatte. ') +
        (EN ? 'The ATR always applies only to the selected timeframe: the ATR on 1h is different from the one on 4h.' : 'Die ATR gilt immer nur für den eingestellten Zeitrahmen: Die ATR auf 1h ist eine andere als auf 4h.') +
        (EN ? '<br><small>The app also smooths it: new ATR = (old ATR × 13 + new candle) / 14. Old candles thus gradually lose weight instead of suddenly dropping out.</small>' : '<br><small>Die App glättet zusätzlich: neue ATR = (alte ATR × 13 + neue Kerze) / 14. Alte Kerzen verlieren so langsam an Gewicht, statt plötzlich herauszufallen.</small>')) +
      secI('view', (EN ? 'Display in the chart' : 'Anzeige im Chart'), (EN ? '<b>Both / Primary / Alternative</b>: which scenario paths are drawn in the chart (solid = primary, dashed = alternative, dotted = further alternative "Trend reversal") If the app projects a running extended wave 3, the primary path is drawn solid in the colors of the wave degrees, e.g. yellow (5), then blue (iv) and (v), and ends with an arrow; the alternative stays green or red dashed and is labeled "Alternative".<br><b>1 2 3 · i ii iii · (1) (2) · (i) (ii)</b>: show or hide the four wave degrees (fine → coarse). If a wave of several degrees ends at one pivot, only the coarsest shown degree is labeled.<br><b>Key levels</b>: price levels with clustered pivots. <b>Channel</b>: trend channel of the latest swings. <b>Higher degree (1W)</b>: labels [i]…[v], target zone and limit of the weekly counts (yellow = downward, green = upward).' : '<b>Beide / Primär / Alternativ</b>: welche Szenario-Pfade im Chart gezeichnet werden (durchgezogen = primär, gestrichelt = Alternative, gepunktet = weitere Alternative „Trendwende“) Projiziert die App eine laufende, ausgedehnte Welle 3, ist der Primärpfad durchgezogen in den Farben der Wellengrade, z. B. gelb (5), danach blau (iv) und (v), und endet mit einem Pfeil; die Alternative bleibt grün bzw. rot gestrichelt und ist mit „Alternative“ beschriftet.<br><b>1 2 3 · i ii iii · (1) (2) · (i) (ii)</b>: die vier Wellengrade ein- oder ausblenden (fein → grob). Endet an einem Wendepunkt eine Welle mehrerer Grade, wird nur der gröbste eingeblendete Grad beschriftet.<br><b>Schlüsselmarken</b>: Kursniveaus mit gehäuften Wendepunkten. <b>Kanal</b>: Trendkanal der letzten Schwankungen. <b>Übergeordnet (1W)</b>: Labels [i]…[v], Zielzone und Grenze der Wochenzählungen (gelb = abwärts, grün = aufwärts).')) + '<div class="seg" id="ew-scen"></div><div class="chips" id="ew-degs"></div>' +
      '<div class="chips" id="ew-opts"></div>' +
      '<div id="ew-rows"></div><div id="ew-card"></div><button class="cta" id="ew-show"></button>' +
      (EN ? '<div class="ai"><h3>Discuss with AI</h3>' : '<div class="ai"><h3>Mit KI besprechen</h3>') +
      (EN ? '<p class="disc" style="margin-top:0">Creates a ready-made prompt with the count, pivots, proportions, targets and the rules of this app. The AI reviews the count and suggests adjustments, which you can apply above via the sensitivity.</p>' : '<p class="disc" style="margin-top:0">Erzeugt einen fertigen Prompt mit Zählung, Wendepunkten, Proportionen, Zielen und den Regeln dieser App. Die KI prüft die Zählung und schlägt Anpassungen vor, die du oben über die Empfindlichkeit umsetzen kannst.</p>') +
      (EN ? '<textarea id="ew-ask" class="ask" rows="3" placeholder="Your question or adjustment, e.g. &quot;I see the last low as wave 2. Does that fit?&quot;"></textarea>' : '<textarea id="ew-ask" class="ask" rows="3" placeholder="Deine Frage oder Anpassung, z. B. „Ich sehe das letzte Tief als Welle 2. Passt das?“"></textarea>') +
      (EN ? '<div class="aibtns"><button class="cta ghost" id="ai-copy">Copy prompt</button><button class="cta ghost" id="ai-claude">Open in Claude</button><button class="cta ghost" id="ai-gpt">Open in ChatGPT</button></div>' : '<div class="aibtns"><button class="cta ghost" id="ai-copy">Prompt kopieren</button><button class="cta ghost" id="ai-claude">In Claude öffnen</button><button class="cta ghost" id="ai-gpt">In ChatGPT öffnen</button></div>') +
      '<div class="disc" id="ai-msg"></div></div>' +
      (EN ? '<p class="disc">Automatic, rule-based count according to the classic Elliott rules (wave 2 above the start of 1, wave 3 never the shortest, wave 4 without overlap). ' : '<p class="disc">Automatische, regelbasierte Zählung nach den klassischen Elliott-Regeln (Welle 2 unter Start von 1, Welle 3 nie die kürzeste, Welle 4 ohne Überlappung). ') +
      (EN ? 'Elliott analyses are subjective: the same price series often allows several counts, and counts can change with new candles. Not investment advice.</p></div>' : 'Elliott-Analysen sind subjektiv: dieselbe Kursreihe lässt oft mehrere Zählungen zu, und Zählungen können sich mit neuen Kerzen ändern. Keine Anlageberatung.</p></div>'));
    const sens = $('#ew-sens', root), rows = $('#ew-rows', root), card = $('#ew-card', root), cta = $('#ew-show', root);
    const ask = $('#ew-ask', root), msg = $('#ai-msg', root);
    const multIn = $('#ew-mult', root);
    const MIN_M = 0.5, MAX_M = 30;
    const fmtM = v => String(Math.round(v * 100) / 100).replace('.', EN ? '.' : ',');
    const renderSens = () => {
      sens.innerHTML = SENS.map(o => `<button data-m="${o.v}" class="${o.v === ew.mult ? 'on' : ''}">${o.l}</button>`).join('');
      multIn.value = ew.mult === 'auto' ? '' : fmtM(ew.mult);
      multIn.classList.toggle('on', ew.mult !== 'auto' && !SENS.some(o => o.v === ew.mult));
    };
    const render = () => {
      rows.innerHTML = HORIZONS.map(h => `<div class="ewrow ${h.id === ewSel ? 'sel' : ''}" data-h="${h.id}"><div class="ewh">${h.name}<small>${h.sub}</small></div><div class="ewst">${ewRowState(res[h.id])}</div></div>`).join('');
      card.innerHTML = ewCardHtml(res[ewSel]);
      const h = HORIZONS.find(x => x.id === ewSel);
      const shown = ew.on && state.tf === h.tf;
      cta.textContent = shown ? (EN ? 'Hide waves in the chart' : 'Wellen im Chart ausblenden') : (EN ? 'Show in the chart (' : 'Im Chart anzeigen (') + h.sub.split(' · ')[0] + ')';
      cta.classList.toggle('ghost', shown);
    };
    const run = () => {
      const my = ++ewTok;
      HORIZONS.forEach(h => ewAnalyze(h).then(r => {
        if (my !== ewTok || !sheetOpen) return;
        res[h.id] = r; render();
      }));
    };
    const applyMult = v => {
      if (v !== 'auto') { if (!(v >= MIN_M)) v = MIN_M; if (v > MAX_M) v = MAX_M; v = Math.round(v * 100) / 100; }
      if (v === ew.mult) { renderSens(); return; }
      ew.mult = v; store.set('ewmult', v);
      res = {}; renderSens(); render(); run();
      if (ew.on) { wvFit = viewOf(); refreshWaves(); }
    };
    const readM = () => parseFloat(String(multIn.value).trim().replace(',', '.'));
    const curM = () => { const x = readM(); return x > 0 ? x : (ew.mult === 'auto' ? (res[ewSel] && res[ewSel].mult) || 3 : ew.mult); };
    sens.addEventListener('click', e => {
      const b = e.target.closest('[data-m]');
      if (!b) return;
      applyMult(b.dataset.m === 'auto' ? 'auto' : parseFloat(b.dataset.m));
    });
    $('#ew-set', root).addEventListener('click', () => { const x = readM(); if (x > 0) applyMult(x); else renderSens(); try { multIn.blur(); } catch (e) { } });
    multIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#ew-set', root).click(); } });
    $('#ew-minus', root).addEventListener('click', () => { const c = curM(); applyMult(c > 5 ? Math.round((c - 1) * 100) / 100 : c - 0.5); });
    $('#ew-plus', root).addEventListener('click', () => { const c = curM(); applyMult(c >= 5 ? Math.round((c + 1) * 100) / 100 : c + 0.5); });
    // Info-Knöpfe: Erklärung unter der Zeile auf-/zuklappen (bleibt beim Neuaufbau der Karte offen)
    root.addEventListener('click', e => {
      const b = e.target.closest('.ibtn'); if (!b) return;
      e.stopPropagation();
      const k = b.dataset.i, box = b.closest('.kv, .sec, .ewrow').parentNode.querySelector(`.kvinfo[data-i="${k}"]`);
      if (!box) return;
      const open = box.hidden; box.hidden = !open; b.classList.toggle('on', open);
      if (open) ewInfoOpen.add(k); else ewInfoOpen.delete(k);
    }, true);
    rows.addEventListener('click', e => {
      const r = e.target.closest('.ewrow');
      if (!r) return;
      ewSel = r.dataset.h; render();
    });
    cta.addEventListener('click', () => {
      const h = HORIZONS.find(x => x.id === ewSel);
      if (ew.on && state.tf === h.tf) {
        ew.on = false; store.set('ew', false); refreshWaves(); closeSheet(); return;
      }
      ew.on = true; store.set('ew', true);
      closeSheet();
      if (state.tf !== h.tf) { state.tf = h.tf; store.set('tf', h.tf); markTf(); load(); }
      else {
        wvFit = viewOf();
        const r = refreshWaves();
        if (r && !chart.wv) toast((EN ? 'No clean count detectable' : 'Keine saubere Zählung erkennbar'));
      }
    });
    const ai = async kind => {
      const r = res[ewSel];
      if (!r) { msg.textContent = (EN ? 'The analysis is still running, one moment please.' : 'Die Analyse läuft noch, einen Moment bitte.'); return; }
      const prompt = ewPrompt(HORIZONS.find(x => x.id === ewSel), r, ask.value.trim());
      const copied = await copyText(prompt);
      if (kind === 'copy') {
        if (copied) msg.textContent = (EN ? 'Prompt copied. Now paste it into your AI app.' : 'Prompt kopiert. Füge ihn jetzt in deiner KI-App ein.');
        else { ask.value = prompt; try { ask.focus(); ask.select(); } catch (e) { } msg.textContent = (EN ? 'Automatic copying not possible. The prompt is in the text field, please copy it manually.' : 'Automatisches Kopieren nicht möglich. Der Prompt steht im Textfeld, bitte manuell kopieren.'); }
        return;
      }
      const url = (kind === 'claude' ? 'https://claude.ai/new?q=' : 'https://chatgpt.com/?q=') + encodeURIComponent(prompt);
      if (url.length > 7500) {
        msg.textContent = copied ? (EN ? 'The prompt is too long to open directly. It has been copied, please paste it into the AI app.' : 'Prompt ist zu lang zum direkten Öffnen. Er wurde kopiert, bitte in der KI-App einfügen.') : (EN ? 'The prompt is too long to open directly. Please use "Copy prompt".' : 'Prompt ist zu lang zum direkten Öffnen. Bitte „Prompt kopieren“ nutzen.');
        return;
      }
      msg.textContent = (copied ? (EN ? 'Prompt copied. ' : 'Prompt kopiert. ') : '') + (EN ? 'Opening ' : 'Öffne ') + (kind === 'claude' ? 'Claude' : 'ChatGPT') + ' …';
      window.location.href = url;
    };
    $('#ai-copy', root).addEventListener('click', () => ai('copy'));
    $('#ai-claude', root).addEventListener('click', () => ai('claude'));
    $('#ai-gpt', root).addEventListener('click', () => ai('gpt'));
    const scenEl = $('#ew-scen', root), degEl = $('#ew-degs', root), optEl = $('#ew-opts', root);
    const SC = [['both', (EN ? 'Both' : 'Beide')], ['primary', (EN ? 'Primary' : 'Primär')], ['alt', (EN ? 'Alternative' : 'Alternativ')]];
    const applyView = () => { store.set('ewscen', ew.scen); store.set('ewdeg', ew.deg); store.set('ewlev', ew.levels); store.set('ewch', ew.channel); store.set('ewctx', ew.ctx); if (chart.wv) chart.setWaves2(chart.wv, ewOpts()); renderView(); };
    const renderView = () => {
      scenEl.innerHTML = SC.map(x => `<button data-s="${x[0]}" class="${ew.scen === x[0] ? 'on' : ''}">${x[1]}</button>`).join('');
      degEl.innerHTML = DEG_COL.map((c, g) => `<button data-g="${g}" class="chip ${ew.deg[g] ? 'on' : ''}" style="--c:${c}">${DEG_TXT[g]}</button>`).join('');
      optEl.innerHTML = (EN ? `<button data-o="levels" class="chip ${ew.levels ? 'on' : ''}" style="--c:#2ee6a6">Key levels</button><button data-o="channel" class="chip ${ew.channel ? 'on' : ''}" style="--c:#f472b6">Channel</button><button data-o="ctx" class="chip ${ew.ctx ? 'on' : ''}" style="--c:#ffd27d">Higher degree (1W)</button>` : `<button data-o="levels" class="chip ${ew.levels ? 'on' : ''}" style="--c:#2ee6a6">Schlüsselmarken</button><button data-o="channel" class="chip ${ew.channel ? 'on' : ''}" style="--c:#f472b6">Kanal</button><button data-o="ctx" class="chip ${ew.ctx ? 'on' : ''}" style="--c:#ffd27d">Übergeordnet (1W)</button>`);
    };
    scenEl.addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (b) { ew.scen = b.dataset.s; applyView(); } });
    degEl.addEventListener('click', e => { const b = e.target.closest('[data-g]'); if (b) { ew.deg = ew.deg.slice(); ew.deg[+b.dataset.g] = !ew.deg[+b.dataset.g]; applyView(); } });
    optEl.addEventListener('click', e => { const b = e.target.closest('[data-o]'); if (b) { ew[b.dataset.o] = !ew[b.dataset.o]; applyView(); } });
    renderView();
    renderSens(); render();
    openSheet((EN ? 'Elliott Waves · ' : 'Elliott-Wellen · ') + splitSym(state.symbol)[0], root, () => { ewTok++; });
    run();
  }
  setEwBtn();


  /* ---------- Chartmuster ---------- */
  const PT = window.TradseePatterns;
  const pat = {
    on: store.get('pat', false), sens: store.get('patsens', 'all'), minq: store.get('patminq', 0.65),
    groups: Object.assign({ rev: true, tri: true, chan: true, flag: true }, store.get('patgroups', {}))
  };
  const TF_NAME = { '1m': '1 Minute', '5m': (EN ? '5 minutes' : '5 Minuten'), '15m': (EN ? '15 minutes' : '15 Minuten'), '1h': (EN ? '1 hour' : '1 Stunde'), '4h': (EN ? '4 hours' : '4 Stunden'), '1d': (EN ? '1 day' : '1 Tag'), '1w': (EN ? '1 week' : '1 Woche') };
  const PAT_HINT = {
    dtop: (EN ? 'Confirmed as soon as a candle closes below the neckline. Target: pattern height from the neckline downward.' : 'Bestätigt, sobald eine Kerze unter der Nackenlinie schließt. Ziel: Musterhöhe ab Nackenlinie nach unten.'),
    dbot: (EN ? 'Confirmed as soon as a candle closes above the neckline. Target: pattern height from the neckline upward.' : 'Bestätigt, sobald eine Kerze über der Nackenlinie schließt. Ziel: Musterhöhe ab Nackenlinie nach oben.'),
    ttop: (EN ? 'Confirmed below the lower of the two troughs. Target: pattern height downward.' : 'Bestätigt unter der tieferen der beiden Talsohlen. Ziel: Musterhöhe nach unten.'),
    tbot: (EN ? 'Confirmed above the lower of the two intermediate highs. Target: pattern height upward.' : 'Bestätigt über dem niedrigeren der beiden Zwischenhochs. Ziel: Musterhöhe nach oben.'),
    hs: (EN ? 'Confirmed when the price closes below the neckline. Target: distance head–neckline from the breakout downward.' : 'Bestätigt, wenn der Kurs unter die Nackenlinie schließt. Ziel: Abstand Kopf–Nackenlinie ab Ausbruch nach unten.'),
    ihs: (EN ? 'Confirmed when the price closes above the neckline. Target: distance head–neckline from the breakout upward.' : 'Bestätigt, wenn der Kurs über die Nackenlinie schließt. Ziel: Abstand Kopf–Nackenlinie ab Ausbruch nach oben.'),
    asc: (EN ? 'Usually a breakout upward above the horizontal resistance line. Target: widest part of the triangle.' : 'Meist Ausbruch nach oben über die waagerechte Widerstandslinie. Ziel: größte Breite des Dreiecks.'),
    desc: (EN ? 'Usually a breakout downward through the horizontal support. Target: widest part of the triangle.' : 'Meist Ausbruch nach unten durch die waagerechte Unterstützung. Ziel: größte Breite des Dreiecks.'),
    sym: (EN ? 'Breakout direction open, often in the direction of the previous trend. Target: widest part of the triangle.' : 'Ausbruchsrichtung offen, oft in Richtung des vorherigen Trends. Ziel: größte Breite des Dreiecks.'),
    rwedge: (EN ? 'Rising wedge: often a breakout downward. Target: width of the wedge.' : 'Steigender Keil: häufig Ausbruch nach unten. Ziel: Breite des Keils.'),
    fwedge: (EN ? 'Falling wedge: often a breakout upward. Target: width of the wedge.' : 'Fallender Keil: häufig Ausbruch nach oben. Ziel: Breite des Keils.'),
    upch: (EN ? 'Uptrend in the channel. A close below the lower line would be a warning signal.' : 'Aufwärtstrend im Kanal. Ein Schluss unter der unteren Linie wäre ein Warnsignal.'),
    dnch: (EN ? 'Downtrend in the channel. A close above the upper line would be a warning signal.' : 'Abwärtstrend im Kanal. Ein Schluss über der oberen Linie wäre ein Warnsignal.'),
    rect: (EN ? 'Sideways range. The breakout from the range determines the direction. Target: range height.' : 'Seitwärtsrange. Ausbruch aus der Range bestimmt die Richtung. Ziel: Rangehöhe.'),
    bflag: (EN ? 'Trend continuation upward. Target: length of the flagpole from the breakout.' : 'Trendfortsetzung nach oben. Ziel: Länge der Fahnenstange ab Ausbruch.'),
    sflag: (EN ? 'Trend continuation downward. Target: length of the flagpole from the breakout.' : 'Trendfortsetzung nach unten. Ziel: Länge der Fahnenstange ab Ausbruch.'),
    bpen: (EN ? 'Trend continuation upward. Target: length of the flagpole from the breakout.' : 'Trendfortsetzung nach oben. Ziel: Länge der Fahnenstange ab Ausbruch.'),
    spen: (EN ? 'Trend continuation downward. Target: length of the flagpole from the breakout.' : 'Trendfortsetzung nach unten. Ziel: Länge der Fahnenstange ab Ausbruch.')
  };
  let patRes = null, patSel = null, patLast = 0;
  const patCache = {};
  const patOpts = sec => ({ sens: pat.sens, minScore: pat.minq, groups: pat.groups, tfSec: sec });
  const patKey = tf => [state.symbol, tf, pat.sens, pat.minq, JSON.stringify(pat.groups)].join('|');
  const patCls = p => p.dir > 0 ? 'up' : p.dir < 0 ? 'down' : '';

  function setPatBtn() { $('#pat-btn').classList.toggle('on', pat.on); }
  function refreshPatterns() {
    setPatBtn();
    if (!pat.on || demo || chart.data.length < 60) { patRes = null; chart.setPatterns(null); return null; }
    const r = PT.detect(chart.data, patOpts(tfSec()));
    patRes = r;
    let list = r.ok ? r.patterns.slice(0, 8) : [];
    const sel = r.ok ? r.patterns.find(p => p.id === patSel) : null;
    if (!sel) patSel = null; else if (!list.includes(sel)) list.push(sel);
    chart.setPatterns(list, patSel);
    return r;
  }
  /* Ansicht auf das gewählte bzw. wichtigste aktive Muster setzen */
  function focusBestPattern() {
    if (!patRes || !patRes.ok || !patRes.patterns.length) return;
    chart.focusPattern(patRes.patterns.find(x => x.id === patSel) || patRes.patterns.find(x => x.active) || patRes.patterns[0]);
  }
  function tickPatterns() {
    if (pat.on && Date.now() - patLast > 6000) { patLast = Date.now(); refreshPatterns(); }
  }
  /* Analyse eines beliebigen Zeitrahmens (aktueller Chart ohne Netzwerk, sonst mit eigenen Kursdaten) */
  async function patScan(tfo) {
    const key = patKey(tfo.id);
    const c = patCache[key];
    if (c && Date.now() - c.t < 60000) return c.r;
    let bars;
    if (tfo.id === state.tf && !demo && chart.data.length >= 60) bars = chart.data;
    else { try { bars = await Provider.klines(state.symbol, tfo.id); } catch (e) { return { error: true }; } }
    const r = PT.detect(bars, patOpts(tfo.sec));
    patCache[key] = { t: Date.now(), r };
    return r;
  }
  function patTfState(r) {
    if (!r) return (EN ? 'Loading …' : 'Lade …');
    if (r.error) return (EN ? 'No connection' : 'Keine Verbindung');
    if (!r.ok) return r.reason.replace(/ \(.*\)/, '');
    if (!r.patterns.length) return (EN ? 'No patterns' : 'Keine Muster');
    const b = r.patterns.find(p => p.active) || r.patterns[0], n = r.patterns.length;
    return `<b class="${patCls(b)}">${b.arrow}</b>${b.name}${n > 1 ? ' +' + (n - 1) : ''}`;
  }
  function patRowHtml(p) {
    return `<div class="patrow ${p.id === patSel ? 'sel' : ''}" data-id="${p.id}"><b class="arr ${patCls(p)}">${p.arrow}</b>` +
      `<div class="pn">${p.name}<small>${p.statusText} · ${p.info}</small></div><div class="pp">${p.pct} %</div></div>`;
  }
  function patCardHtml(p, dec) {
    const last = (patRes && patRes.ok ? chart.data[chart.data.length - 1].c : null);
    const dist = v => last ? ' (' + pctTxt((v - last) / last * 100) + ')' : '';
    const dirTxt = p.dir > 0 ? (EN ? '▲ bullish' : '▲ bullisch') : p.dir < 0 ? (EN ? '▼ bearish' : '▼ bärisch') : (EN ? '◆ direction open' : '◆ Richtung offen');
    let h = `<div class="ewcard"><h3>${p.name}</h3>`;
    h += (EN ? `<div class="kv"><span>Expectation</span><span class="${patCls(p)}">${dirTxt}</span></div>` : `<div class="kv"><span>Erwartung</span><span class="${patCls(p)}">${dirTxt}</span></div>`);
    h += `<div class="kv"><span>Status</span><span>${p.statusText}</span></div>`;
    h += (EN ? `<div class="kv"><span>Fit</span><span>${p.pct} %</span></div><div class="meter"><i style="width:${p.pct}%"></i></div>` : `<div class="kv"><span>Passung</span><span>${p.pct} %</span></div><div class="meter"><i style="width:${p.pct}%"></i></div>`);
    if (p.level != null) h += (EN ? `<div class="kv"><span>${p.group === 'rev' ? 'Neckline' : 'Breakout level'}</span><span>${fmt(p.level, dec)}${dist(p.level)}</span></div>` : `<div class="kv"><span>${p.group === 'rev' ? 'Nackenlinie' : 'Ausbruchsmarke'}</span><span>${fmt(p.level, dec)}${dist(p.level)}</span></div>`);
    if (p.target != null) h += (EN ? `<div class="kv"><span>Price target</span><span>${fmt(p.target, dec)}${dist(p.target)}</span></div>` : `<div class="kv"><span>Kursziel</span><span>${fmt(p.target, dec)}${dist(p.target)}</span></div>`);
    else h += (EN ? `<div class="kv"><span>Price target</span><span>after breakout</span></div>` : `<div class="kv"><span>Kursziel</span><span>nach Ausbruch</span></div>`);
    h += `<div class="ew-note" style="padding:8px 0 0">${PAT_HINT[p.type] || ''}</div>`;
    return h + '</div>';
  }

  $('#pat-btn').addEventListener('click', openPatterns);
  const P_SENS = [{ v: 'all', l: (EN ? 'All degrees' : 'Alle Grade') }, { v: 'fine', l: (EN ? 'Fine' : 'Fein') }, { v: 'normal', l: 'Normal' }, { v: 'coarse', l: (EN ? 'Coarse' : 'Grob') }];
  const P_QUAL = [{ v: 0.55, l: (EN ? 'Loose' : 'Locker') }, { v: 0.65, l: 'Normal' }, { v: 0.8, l: (EN ? 'Strict' : 'Streng') }];
  function openPatterns() {
    const res = {};
    let myTok = ++patTok;
    const root = el('<div><button class="cta" id="pt-show"></button>' +
      (EN ? '<div class="sec">In the current chart</div><div id="pt-list"></div><div id="pt-card"></div>' : '<div class="sec">Im aktuellen Chart</div><div id="pt-list"></div><div id="pt-card"></div>') +
      (EN ? '<div class="sec">All timeframes</div><div id="pt-tfs"></div>' : '<div class="sec">Alle Zeitrahmen</div><div id="pt-tfs"></div>') +
      (EN ? '<div class="sec">Sensitivity</div><div class="seg" id="pt-sens"></div>' : '<div class="sec">Empfindlichkeit</div><div class="seg" id="pt-sens"></div>') +
      (EN ? '<div class="sec" style="margin-top:0">Minimum fit</div><div class="seg" id="pt-qual"></div>' : '<div class="sec" style="margin-top:0">Mindest-Passung</div><div class="seg" id="pt-qual"></div>') +
      (EN ? '<div class="sec" style="margin-top:0">Pattern groups</div><div id="pt-groups"></div>' : '<div class="sec" style="margin-top:0">Mustergruppen</div><div id="pt-groups"></div>') +
      (EN ? '<p class="disc">Chart patterns are calculated automatically from the price pivots, on every timeframe from 1m to 1W with the same rules adapted to volatility (ATR). ' : '<p class="disc">Chartmuster werden automatisch aus den Wendepunkten des Kurses berechnet, auf jedem Zeitrahmen von 1m bis 1W mit denselben, an die Schwankung (ATR) angepassten Regeln. ') +
      (EN ? 'A pattern is only confirmed by a close beyond the neckline or trend line, and even then price targets are not reliably reached. The fit only shows how clean the geometry is, not the probability of success. Not investment advice.</p></div>' : 'Ein Muster ist erst mit einem Schlusskurs jenseits der Nacken- bzw. Trendlinie bestätigt, und auch dann treffen Kursziele nicht zuverlässig ein. Die Passung zeigt nur, wie sauber die Geometrie ist, nicht die Erfolgswahrscheinlichkeit. Keine Anlageberatung.</p></div>'));
    const show = $('#pt-show', root), list = $('#pt-list', root), card = $('#pt-card', root), tfs = $('#pt-tfs', root);
    const sensEl = $('#pt-sens', root), qualEl = $('#pt-qual', root), grpEl = $('#pt-groups', root);
    const decOf = () => autoDec(chart.data.length ? chart.data[chart.data.length - 1].c : 1);
    const cur = () => res[state.tf];

    const render = () => {
      const r = cur();
      show.textContent = pat.on ? (EN ? 'Hide patterns in the chart' : 'Muster im Chart ausblenden') : (EN ? 'Show patterns in the chart' : 'Muster im Chart anzeigen');
      show.classList.toggle('ghost', pat.on);
      if (demo) list.innerHTML = (EN ? '<div class="ew-note">No connection – real price data is required for pattern detection.</div>' : '<div class="ew-note">Keine Verbindung – für die Mustererkennung werden echte Kursdaten benötigt.</div>');
      else if (!r) list.innerHTML = (EN ? '<div class="ew-note">Analyzing …</div>' : '<div class="ew-note">Analysiere …</div>');
      else if (r.error) list.innerHTML = (EN ? '<div class="ew-note">No connection.</div>' : '<div class="ew-note">Keine Verbindung.</div>');
      else if (!r.ok) list.innerHTML = `<div class="ew-note"><b>${r.reason}</b></div>`;
      else if (!r.patterns.length) list.innerHTML = (EN ? `<div class="ew-note"><b>No patterns detected at the moment.</b><br>On the ${TFS.find(t => t.id === state.tf).label} timeframe no formation currently fits the rules. Try another timeframe or "Loose".</div>` : `<div class="ew-note"><b>Aktuell keine Muster erkannt.</b><br>Im Zeitrahmen ${TFS.find(t => t.id === state.tf).label} passt gerade keine Formation zu den Regeln. Probiere einen anderen Zeitrahmen oder „Locker“.</div>`);
      else list.innerHTML = r.patterns.slice(0, 12).map(patRowHtml).join('');
      const sel = r && r.ok ? r.patterns.find(p => p.id === patSel) : null;
      card.innerHTML = sel ? patCardHtml(sel, decOf()) : '';
      tfs.innerHTML = TFS.map(t => `<div class="ewrow ${t.id === state.tf ? 'sel' : ''}" data-tf="${t.id}"><div class="ewh">${t.label}<small>${TF_NAME[t.id]}</small></div><div class="ewst">${patTfState(res[t.id])}</div></div>`).join('');
      sensEl.innerHTML = P_SENS.map(o => `<button data-v="${o.v}" class="${o.v === pat.sens ? 'on' : ''}">${o.l}</button>`).join('');
      qualEl.innerHTML = P_QUAL.map(o => `<button data-v="${o.v}" class="${o.v === pat.minq ? 'on' : ''}">${o.l}</button>`).join('');
      grpEl.innerHTML = Object.keys(PT.GROUPS).map(k => `<div class="opt"><div class="nm">${PT.GROUPS[k].name}<small>${PT.GROUPS[k].sub}</small></div><div class="sw ${pat.groups[k] ? 'on' : ''}" data-g="${k}"></div></div>`).join('');
    };
    const run = () => {
      const my = ++patTok; myTok = my;
      TFS.forEach(t => patScan(t).then(r => { if (my !== patTok || !sheetOpen) return; res[t.id] = r; render(); }));
    };
    const changed = () => {
      store.set('patsens', pat.sens); store.set('patminq', pat.minq); store.set('patgroups', pat.groups);
      for (const k in res) delete res[k];
      refreshPatterns(); render(); run();
    };
    show.addEventListener('click', () => {
      pat.on = !pat.on; store.set('pat', pat.on);
      if (pat.on) {
        closeSheet(); refreshPatterns(); focusBestPattern();
        if (patRes && patRes.ok && !patRes.patterns.length) toast((EN ? 'No patterns detected' : 'Keine Muster erkannt'));
      } else { patSel = null; refreshPatterns(); render(); }
    });
    list.addEventListener('click', e => {
      const row = e.target.closest('.patrow');
      if (!row) return;
      const r = cur(), p = r && r.ok ? r.patterns.find(x => x.id === row.dataset.id) : null;
      if (!p) return;
      if (patSel === p.id) { patSel = null; refreshPatterns(); render(); return; }
      patSel = p.id;
      if (!pat.on) { pat.on = true; store.set('pat', true); }
      refreshPatterns();
      chart.focusPattern(p);
      closeSheet();
    });
    tfs.addEventListener('click', e => {
      const row = e.target.closest('.ewrow');
      if (!row) return;
      const id = row.dataset.tf;
      if (id === state.tf) return;
      pat.on = true; store.set('pat', true); patSel = null;
      state.tf = id; store.set('tf', id); markTf(); closeSheet(); load();
    });
    sensEl.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b) return; pat.sens = b.dataset.v; changed(); });
    qualEl.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b) return; pat.minq = parseFloat(b.dataset.v); changed(); });
    grpEl.addEventListener('click', e => {
      const sw = e.target.closest('[data-g]');
      if (!sw) return;
      pat.groups[sw.dataset.g] = !pat.groups[sw.dataset.g]; changed();
    });
    render();
    openSheet((EN ? 'Chart patterns · ' : 'Chartmuster · ') + splitSym(state.symbol)[0], root, () => { patTok++; });
    if (!demo) run();
  }
  let patTok = 0;
  setPatBtn();

  /* Info */
  const APP_VERSION = '1.62';   // mit versionName in app/build.gradle.kts synchron halten

  /* ---------- Sicherung als Datei (ab 1.36) ----------
     Alles, was die App unter „tradsee.*“ im lokalen Speicher hält: Favoriten, Zeichnungen je Markt (Trendlinien, Linien,
     Fibonacci, Zonen), Indikatoren, Chart-Typ, Zeitrahmen, Einstellungen der Wellen- und Musteranalyse.
     Auf Android über die Dateiauswahl des Systems (MainActivity.Bridge), im Browser als Download bzw. Dateiauswahl. */
  const Backup = (() => {
    const N = window.TradseeNative || null, PFX = 'tradsee.', META = 'bk.', FORMAT = 1;
    const own = k => k && k.startsWith(PFX) && !k.startsWith(PFX + META) && k !== PFX + 'news.seen';   // news.seen: gerätebezogen, nicht sichern (ab 1.43)
    const handlers = {};
    window.tradseeFileResult = r => { const h = handlers[r && r.op]; if (h) { delete handlers[r.op]; h(r); } else if (r && r.op === 'auto') autoDone(r); };
    function collect() {
      const data = {};
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (own(k)) data[k.slice(PFX.length)] = localStorage.getItem(k); }
      return { app: 'Chartsee', format: FORMAT, version: APP_VERSION, created: new Date().toISOString(), data };
    }
    const parse = v => { try { return JSON.parse(v); } catch (e) { return null; } };
    function summary(data) {
      const favs = parse(data.favs);
      let draws = 0, mk = 0;
      for (const k in data) if (k.startsWith('draw.')) { const a = parse(data[k]); if (Array.isArray(a) && a.length) { draws += a.length; mk++; } }
      const other = Object.keys(data).filter(k => k !== 'favs' && !k.startsWith('draw.')).length;
      return { favs: Array.isArray(favs) ? favs.length : 0, draws, mk, other };
    }
    const sumText = x => (EN ? `${x.favs} favorite${x.favs === 1 ? '' : 's'} · ${x.draws} drawing${x.draws === 1 ? '' : 's'} in ${x.mk} market${x.mk === 1 ? '' : 's'} · ${x.other} setting${x.other === 1 ? '' : 's'}` : `${x.favs} Favorit${x.favs === 1 ? '' : 'en'} · ${x.draws} Zeichnung${x.draws === 1 ? '' : 'en'} in ${x.mk} ${x.mk === 1 ? 'Markt' : 'Märkten'} · ${x.other} Einstellung${x.other === 1 ? '' : 'en'}`);
    function validate(text) {
      if (typeof text !== 'string' || text.length > 20 * 1024 * 1024) throw new Error((EN ? 'File is empty or too large' : 'Datei ist leer oder zu groß'));
      const o = parse(text.replace(/^﻿/, ''));
      if (!o || o.app !== 'Chartsee' || typeof o.data !== 'object' || !o.data) throw new Error((EN ? 'Not a Chartsee backup' : 'Keine Chartsee-Sicherung'));
      if (!(o.format <= FORMAT)) throw new Error((EN ? 'The backup comes from a newer app version (format ' : 'Sicherung stammt aus einer neueren App-Version (Format ') + o.format + ')');
      const data = {};
      for (const [k, v] of Object.entries(o.data)) {
        if (!/^[A-Za-z0-9._-]{1,120}$/.test(k) || k.startsWith(META) || typeof v !== 'string' || parse(v) === null && v !== 'null') continue;
        data[k] = v;
      }
      if (!Object.keys(data).length) throw new Error((EN ? 'The backup contains no data' : 'Die Sicherung enthält keine Daten'));
      return { meta: o, data };
    }
    function apply(data, mode) {
      if (mode === 'replace') {
        const del = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (own(k)) del.push(k); }
        del.forEach(k => localStorage.removeItem(k));
        for (const k in data) localStorage.setItem(PFX + k, data[k]);
        return;
      }
      // Zusammenführen: Favoriten und Zeichnungen ergänzen, vorhandene Einstellungen behalten
      for (const k in data) {
        const cur = localStorage.getItem(PFX + k);
        if (cur === null) { localStorage.setItem(PFX + k, data[k]); continue; }
        if (k === 'favs') {
          const a = parse(cur) || [], b = parse(data[k]) || [];
          if (Array.isArray(a) && Array.isArray(b)) localStorage.setItem(PFX + k, JSON.stringify(a.concat(b.filter(x => !a.includes(x)))));
        } else if (k.startsWith('draw.')) {
          const a = parse(cur) || [], b = parse(data[k]) || [];
          if (Array.isArray(a) && Array.isArray(b)) {
            const ids = new Set(a.map(d => d && d.id)), key = d => JSON.stringify([d.type, d.a, d.b]), same = new Set(a.map(key));
            localStorage.setItem(PFX + k, JSON.stringify(a.concat(b.filter(d => d && !ids.has(d.id) && !same.has(key(d))))));
          }
        }
      }
    }
    const fname = () => 'chartsee-sicherung-' + new Date().toISOString().slice(0, 10) + '.json';
    function save(cb) {
      const txt = JSON.stringify(collect(), null, 1);
      if (N) { handlers.save = cb; N.saveFile(fname(), txt); return; }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([txt], { type: 'application/json' })); a.download = fname();
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      cb({ ok: true, name: a.download });
    }
    function open(cb) {
      if (N) { handlers.open = cb; N.openFile(); return; }
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json,text/plain';
      inp.onchange = () => { const f = inp.files && inp.files[0]; if (!f) return cb({ ok: false, cancelled: true }); f.text().then(t => cb({ ok: true, text: t, name: f.name }), e => cb({ ok: false, err: String(e) })); };
      inp.click();
    }
    // Automatische Sicherung: nach jeder Änderung (3 s gesammelt) in die einmal gewählte Datei
    const autoInfo = () => { if (!N || !N.autoInfo) return { on: false, avail: false }; const o = parse(N.autoInfo()) || {}; return { on: !!o.on, name: o.name || '', avail: true }; };
    let autoT = null, autoErrShown = false;
    function autoNow() { clearTimeout(autoT); autoT = null; if (autoInfo().on) N.autoWrite(JSON.stringify(collect(), null, 1)); }
    window.__tsStored = k => { if (!N || String(k).startsWith(META)) return; clearTimeout(autoT); autoT = setTimeout(autoNow, 3000); };
    document.addEventListener('visibilitychange', () => { if (document.hidden && autoT) autoNow(); });
    function autoDone(r) {
      if (r.ok) { try { localStorage.setItem(PFX + META + 'last', JSON.stringify(Date.now())); } catch (e) { } autoErrShown = false; }
      else if (!autoErrShown) { autoErrShown = true; toast((EN ? 'Automatic backup failed: ' : 'Automatische Sicherung fehlgeschlagen: ') + (r.err || (EN ? 'unknown' : 'unbekannt'))); }
    }
    function autoOn(cb) { handlers.autopick = r => { if (r.ok) autoDone(r); cb(r); }; N.autoPick('chartsee-autosicherung.json', JSON.stringify(collect(), null, 1)); }
    function autoOff() { clearTimeout(autoT); autoT = null; N.autoOff(); }
    const lastAuto = () => parse(localStorage.getItem(PFX + META + 'last'));
    return { collect, summary, sumText, validate, apply, save, open, autoInfo, autoOn, autoOff, lastAuto };
  })();

  function backupSheet() {
    const root = el('<div class="about bk"></div>');
    const render = () => {
      const cur = Backup.summary(Backup.collect().data), ai = Backup.autoInfo(), la = Backup.lastAuto();
      const when = t => new Date(t).toLocaleString(LOC, { dateStyle: 'short', timeStyle: 'short' });
      root.innerHTML = (EN ? `
        <p><b>Stored on the device:</b><br>${Backup.sumText(cur)}</p>
        <p>The app already saves this continuously in internal storage. This data is lost when uninstalling, clearing the app data or reinstalling with a different signature. A backup file is kept, e.g. in the Download or Documents folder.</p>
        <button class="cta" id="bk-save">Save backup</button>
        <button class="cta ghost" id="bk-open" style="margin-top:8px">Load backup</button>
        ${ai.avail ? `<div class="bk-auto">
          <p><b>Automatic backup:</b> ${ai.on ? `on · ${ai.name || 'selected file'}${la ? '<br><small>last ' + when(la) + '</small>' : ''}` : 'off'}</p>
          <p><small>Choose a file once. After that the app overwrites it after every change (drawing, favorite, setting).</small></p>
          <button class="cta ghost" id="bk-auto">${ai.on ? 'Turn off automatic backup' : 'Choose file for automatic backup'}</button>
        </div>` : ''}
        <details><summary>What is backed up?</summary>
          <p>Favorites, all drawings per market (trend lines, horizontal lines, Fibonacci, zones), indicators, chart type, timeframe, selected market and the settings of the wave and pattern analysis (degrees, sensitivity, filters, display).</p>
          <p>Elliott counts and chart patterns themselves are not saved but recalculated from the prices on every load.</p>
          <p>Format: JSON text file. When loading, you choose "Replace" (take over the state of the file) or "Merge" (add missing favorites and drawings, keep your own settings).</p>
        </details>` : `
        <p><b>Auf dem Gerät gespeichert:</b><br>${Backup.sumText(cur)}</p>
        <p>Die App speichert das schon laufend intern. Diese Daten gehen beim Deinstallieren, beim Löschen der App-Daten oder bei einer Neuinstallation mit anderer Signatur verloren. Eine Sicherungsdatei bleibt erhalten, z. B. im Ordner Download oder Dokumente.</p>
        <button class="cta" id="bk-save">Sicherung speichern</button>
        <button class="cta ghost" id="bk-open" style="margin-top:8px">Sicherung laden</button>
        ${ai.avail ? `<div class="bk-auto">
          <p><b>Automatisch sichern:</b> ${ai.on ? `an · ${ai.name || 'gewählte Datei'}${la ? '<br><small>zuletzt ' + when(la) + '</small>' : ''}` : 'aus'}</p>
          <p><small>Einmal eine Datei wählen. Danach überschreibt die App sie nach jeder Änderung (Zeichnung, Favorit, Einstellung).</small></p>
          <button class="cta ghost" id="bk-auto">${ai.on ? 'Automatisch sichern ausschalten' : 'Datei für automatische Sicherung wählen'}</button>
        </div>` : ''}
        <details><summary>Was wird gesichert?</summary>
          <p>Favoriten, alle Zeichnungen je Markt (Trendlinien, horizontale Linien, Fibonacci, Zonen), Indikatoren, Chart-Typ, Zeitrahmen, gewählter Markt sowie die Einstellungen der Wellen- und Musteranalyse (Grade, Empfindlichkeit, Filter, Anzeige).</p>
          <p>Elliott-Zählungen und Chartmuster selbst werden nicht gespeichert, sondern bei jedem Laden aus den Kursen neu berechnet.</p>
          <p>Format: JSON-Textdatei. Beim Laden wählst du „Ersetzen“ (Stand der Datei übernehmen) oder „Zusammenführen“ (fehlende Favoriten und Zeichnungen ergänzen, eigene Einstellungen behalten).</p>
        </details>`);
      $('#bk-save', root).onclick = () => Backup.save(r => {
        if (r.ok) toast((EN ? 'Saved' : 'Gesichert') + (r.name ? ': ' + r.name : ''));
        else if (!r.cancelled) toast((EN ? 'Saving failed: ' : 'Speichern fehlgeschlagen: ') + (r.err || (EN ? 'unknown' : 'unbekannt')));
      });
      $('#bk-open', root).onclick = () => Backup.open(r => {
        if (!r.ok) { if (!r.cancelled) toast((EN ? 'Loading failed: ' : 'Laden fehlgeschlagen: ') + (r.err || (EN ? 'unknown' : 'unbekannt'))); return; }
        let v; try { v = Backup.validate(r.text); } catch (e) { toast(e.message); return; }
        confirmRestore(v, r.name);
      });
      const ab = $('#bk-auto', root);
      if (ab) ab.onclick = () => {
        if (Backup.autoInfo().on) { Backup.autoOff(); render(); toast((EN ? 'Automatic backup off' : 'Automatische Sicherung aus')); return; }
        Backup.autoOn(r => {
          if (r.ok) toast((EN ? 'Automatic backup on: ' : 'Automatische Sicherung an: ') + (r.name || ''));
          else if (!r.cancelled) toast((EN ? 'Failed: ' : 'Fehlgeschlagen: ') + (r.err || (EN ? 'unknown' : 'unbekannt')));
          render();
        });
      };
    };
    function confirmRestore(v, name) {
      const fs = Backup.summary(v.data), created = v.meta.created ? new Date(v.meta.created) : null;
      root.innerHTML = (EN ? `
        <p><b>Backup${name ? ' "' + name.replace(/[<>&"]/g, '') + '"' : ''}</b><br>${created && !isNaN(created) ? 'from ' + created.toLocaleString(LOC, { dateStyle: 'short', timeStyle: 'short' }) + ' · ' : ''}App version ${String(v.meta.version || '?').replace(/[<>&"]/g, '')}</p>
        <p>Contents: ${Backup.sumText(fs)}</p>
        <p>Currently on the device: ${Backup.sumText(Backup.summary(Backup.collect().data))}</p>
        <button class="cta" id="bk-rep">Replace</button>
        <p><small>All app data is replaced by the state of the file.</small></p>
        <button class="cta ghost" id="bk-mrg">Merge</button>
        <p><small>Missing favorites and drawings are added, existing ones stay, your own settings stay.</small></p>
        <button class="cta ghost" id="bk-no" style="margin-top:4px">Cancel</button>` : `
        <p><b>Sicherung${name ? ' „' + name.replace(/[<>&"]/g, '') + '“' : ''}</b><br>${created && !isNaN(created) ? 'vom ' + created.toLocaleString(LOC, { dateStyle: 'short', timeStyle: 'short' }) + ' · ' : ''}App-Version ${String(v.meta.version || '?').replace(/[<>&"]/g, '')}</p>
        <p>Inhalt: ${Backup.sumText(fs)}</p>
        <p>Aktuell auf dem Gerät: ${Backup.sumText(Backup.summary(Backup.collect().data))}</p>
        <button class="cta" id="bk-rep">Ersetzen</button>
        <p><small>Alle Daten der App werden durch den Stand der Datei ersetzt.</small></p>
        <button class="cta ghost" id="bk-mrg">Zusammenführen</button>
        <p><small>Fehlende Favoriten und Zeichnungen werden ergänzt, vorhandene bleiben, eigene Einstellungen bleiben.</small></p>
        <button class="cta ghost" id="bk-no" style="margin-top:4px">Abbrechen</button>`);
      const go = mode => { Backup.apply(v.data, mode); toast(mode === 'replace' ? (EN ? 'Backup restored' : 'Sicherung übernommen') : (EN ? 'Backup merged' : 'Sicherung ergänzt')); setTimeout(() => location.reload(), 600); };
      $('#bk-rep', root).onclick = () => go('replace');
      $('#bk-mrg', root).onclick = () => go('merge');
      $('#bk-no', root).onclick = render;
    }
    render();
    openSheet((EN ? 'Back up data' : 'Daten sichern'), root);
  }
  /* ---------- Infofenster zum Kursschild (Antippen des Preisschilds rechts) ---------- */
  function lastTagSheet() {
    const F = window.TradseeFmt;
    const dt = t => { const d = new Date(t * 1000); return d.toLocaleDateString(LOC, { day: '2-digit', month: '2-digit', year: 'numeric' }) + ' · ' + d.toLocaleTimeString(LOC, { hour: '2-digit', minute: '2-digit' }) + (EN ? '' : ' Uhr'); };
    const dur = s => { const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), x = s % 60, q = n => String(n).padStart(2, '0');
      return (d ? d + ' T ' : '') + (d || h ? (d ? q(h) : h) + ':' + q(m) + ':' + q(x) : q(m) + ':' + q(x)); };
    const tfName = (TFS.find(t => t.id === state.tf) || {}).label || state.tf;
    const node = el((EN ? `<div>
      <div class="kv"><span>Market · timeframe</span><span>${esc(state.symbol)} · ${esc(tfName)}</span></div>
      <div class="kv"><span>Last price (upper number)</span><span id="lt-p"></span></div>
      <div class="kv"><span>Open of the current candle</span><span id="lt-o"></span></div>
      <div class="kv"><span>Change since open</span><span id="lt-c"></span></div>
      <div class="kv"><span>Candle started</span><span id="lt-s"></span></div>
      <div class="kv"><span>Candle closes</span><span id="lt-e"></span></div>
      <div class="kv"><span>Time left (lower number)</span><span id="lt-r"></span></div>
      <div class="kvinfo">
        <b>What does the price tag show?</b>
        <ul>
          <li><b>Upper number:</b> the last traded price (live price). The dashed line marks exactly this price across the chart.</li>
          <li><b>Lower number:</b> countdown until the current candle closes, format hours:minutes:seconds (below one hour only minutes:seconds). The time counts down. At 0 the candle is closed, a new candle begins and the countdown starts again with the full candle length.</li>
          <li><b>Candle length per timeframe:</b> 1m = 1 minute, 5m = 5 minutes, 15m = 15 minutes, 1h = 1 hour, 4h = 4 hours, 1D = 1 day, 1W = 1 week.</li>
          <li><b>Closing times:</b> candles follow UTC. Daily candles (1D) close at 00:00 UTC = 01:00 Central European winter time or 02:00 summer time. Weekly candles (1W) close on Monday 00:00 UTC. 4h candles close at 00, 04, 08, 12, 16 and 20 UTC.</li>
          <li><b>Color:</b> <span class="up">green</span> = price is above the open of the current candle, <span class="down">red</span> = below. The percentage at the top right next to the symbol is the 24-hour change and has nothing to do with the tag color.</li>
          <li><b>Without countdown:</b> the candle has expired, but the new candle has not been loaded yet (e.g. shortly after the change or without a connection).</li>
        </ul>
        <small id="lt-ha" hidden>Heikin Ashi: the upper number in the tag shows the smoothed Heikin Ashi close; the values at the top of this window are the real prices.</small>
      </div>
    </div>` : `<div>
      <div class="kv"><span>Markt · Zeitrahmen</span><span>${esc(state.symbol)} · ${esc(tfName)}</span></div>
      <div class="kv"><span>Letzter Kurs (obere Zahl)</span><span id="lt-p"></span></div>
      <div class="kv"><span>Eröffnung der laufenden Kerze</span><span id="lt-o"></span></div>
      <div class="kv"><span>Änderung seit Eröffnung</span><span id="lt-c"></span></div>
      <div class="kv"><span>Kerze begonnen</span><span id="lt-s"></span></div>
      <div class="kv"><span>Kerze schließt</span><span id="lt-e"></span></div>
      <div class="kv"><span>Restzeit (untere Zahl)</span><span id="lt-r"></span></div>
      <div class="kvinfo">
        <b>Was zeigt das Kursschild?</b>
        <ul>
          <li><b>Obere Zahl:</b> der zuletzt gehandelte Kurs (Live-Kurs). Die gestrichelte Linie markiert genau diesen Kurs quer durch den Chart.</li>
          <li><b>Untere Zahl:</b> Countdown bis zum Schließen der laufenden Kerze, Format Stunden:Minuten:Sekunden (unter einer Stunde nur Minuten:Sekunden). Die Zeit läuft rückwärts. Bei 0 ist die Kerze abgeschlossen, eine neue Kerze beginnt und der Countdown startet wieder mit der vollen Kerzenlänge.</li>
          <li><b>Kerzenlänge je Zeitrahmen:</b> 1m = 1 Minute, 5m = 5 Minuten, 15m = 15 Minuten, 1h = 1 Stunde, 4h = 4 Stunden, 1T = 1 Tag, 1W = 1 Woche.</li>
          <li><b>Schlusszeiten:</b> Die Kerzen richten sich nach UTC. Tageskerzen (1T) schließen um 00:00 UTC = 01:00 Uhr deutscher Winterzeit bzw. 02:00 Uhr Sommerzeit. Wochenkerzen (1W) schließen Montag 00:00 UTC. 4h-Kerzen schließen um 00, 04, 08, 12, 16 und 20 Uhr UTC.</li>
          <li><b>Farbe:</b> <span class="up">grün</span> = Kurs liegt über der Eröffnung der laufenden Kerze, <span class="down">rot</span> = darunter. Die Prozentzahl oben rechts neben dem Symbol ist die 24-Stunden-Änderung und hat mit der Schildfarbe nichts zu tun.</li>
          <li><b>Ohne Countdown:</b> Die Kerze ist abgelaufen, die neue Kerze ist aber noch nicht geladen (z. B. kurz nach dem Wechsel oder ohne Verbindung).</li>
        </ul>
        <small id="lt-ha" hidden>Heikin Ashi: Die obere Zahl im Schild zeigt den geglätteten Heikin-Ashi-Schlusskurs, die Werte oben in diesem Fenster sind die echten Kurse.</small>
      </div>
    </div>`));
    const upd = () => {
      const i = chart.lastTagInfo(); if (!i) return;
      const ch = i.open ? (i.price - i.open) / i.open * 100 : 0, cls = i.price >= i.open ? 'up' : 'down';
      $('#lt-p', node).textContent = F.fmt(i.price, i.dec);
      $('#lt-o', node).textContent = F.fmt(i.open, i.dec);
      $('#lt-c', node).innerHTML = `<b class="${cls}">${ch >= 0 ? '+' : ''}${ch.toFixed(2).replace('.', EN ? '.' : ',')} %</b>`;
      $('#lt-s', node).textContent = dt(i.start);
      $('#lt-e', node).textContent = dt(i.end);
      $('#lt-r', node).textContent = i.rem ? dur(i.rem) : '–';
      $('#lt-ha', node).hidden = i.type !== 'ha';
    };
    upd();
    const iv = setInterval(upd, 1000);
    openSheet((EN ? 'Price tag' : 'Kursschild'), node, () => clearInterval(iv));
  }

  /* ---------- Infofenster zu den Preisschildern der Marken an der Skala (ab 1.46) ----------
     Ungültigkeitsmarke (rot gestrichelte Linie), Schlüsselmarken (grün über / rot unter dem Kurs), Zielzone der 1W-Zählung
     (gold, aufwärts grün) und eigene waagerechte Linien. Erklärt jeweils, woher der Preis stammt. */
  function axisTagSheet(info) {
    const r = chart.wv, lt = chart.lastTagInfo(), last = lt ? lt.price : null;
    const dec = lt ? lt.dec : autoDec(info.p), f = v => fmt(v, dec);
    const day = t => new Date(t * 1000).toLocaleDateString(LOC, { day: '2-digit', month: '2-digit', year: 'numeric' });
    const row = (k, v) => `<div class="kv"><span>${k}</span><span>${v}</span></div>`;
    const near = (a, b) => Math.abs(a - b) <= Math.max(Math.abs(b) * 1e-6, 1e-12);
    let title = (EN ? 'Price level' : 'Preismarke'), rows = row((EN ? 'Price' : 'Preis'), `<b>${f(info.p)}</b>`), expl = '';
    if (last) {
      const d = (info.p - last) / last * 100;
      rows += row((EN ? 'Distance to price' : 'Abstand zum Kurs'), (EN ? `${d >= 0 ? '+' : ''}${fmt(d, 2)} % (${info.p >= last ? 'above' : 'below'} ${f(last)})` : `${d >= 0 ? '+' : ''}${fmt(d, 2)} % (${info.p >= last ? 'über' : 'unter'} ${f(last)})`));
    }
    const src = info.src || info.kind;
    if (src === 'inv' && r && r.primary && r.primary.invalid) {
      const p = r.primary, iv = p.invalid, above = last === null || iv.p > last;
      const wp = r.best && (r.best.pts || []).find(q => near(q.p, iv.p));
      title = (EN ? 'Invalidation level' : 'Ungültigkeitsmarke');
      rows += row((EN ? 'Count' : 'Zählung'), esc(p.title || '')) + row((EN ? 'Status' : 'Stand'), esc(p.state || '')) + row((EN ? 'Rule' : 'Regel'), esc(iv.text || ''));
      if (wp) rows += row((EN ? 'Pivot' : 'Wendepunkt'), (EN ? `${esc(wp.label === '0' ? 'Start (0)' : wp.label)} · ${wp.type === 'H' ? 'high' : 'low'} of ${day(wp.t)}` : `${esc(wp.label === '0' ? 'Start (0)' : wp.label)} · ${wp.type === 'H' ? 'Hoch' : 'Tief'} vom ${day(wp.t)}`));
      expl = (EN ? `<b>Where does the price come from?</b> From the automatic Elliott count (primary scenario). It is the price of a pivot of this count to which an Elliott rule is tied: ${esc(iv.text || '')}.
        <ul><li>${above ? 'If the price rises above' : 'If the price falls below'} ${f(iv.p)}, the primary count breaks the rules. The app then counts again.</li>
        <li>Red dashed line = invalidation level. It changes as soon as the count changes.</li>
        <li>The level is not a Fibonacci level and not a price target.</li></ul>` : `<b>Woher stammt der Preis?</b> Aus der automatischen Elliott-Zählung (primäres Szenario). Es ist der Kurs eines Wendepunkts dieser Zählung, an dem eine Elliott-Regel hängt: ${esc(iv.text || '')}.
        <ul><li>${above ? 'Steigt der Kurs über' : 'Fällt der Kurs unter'} ${f(iv.p)}, ist die primäre Zählung regelwidrig. Die App zählt dann neu.</li>
        <li>Rot gestrichelte Linie = Ungültigkeitsmarke. Sie wechselt, sobald sich die Zählung ändert.</li>
        <li>Die Marke ist keine Fibonacci-Marke und kein Kursziel.</li></ul>`);
    } else if ((src === 'up' || src === 'down') && info.pts) {
      const res = info.p > (last || 0);
      const dn = (r && r.degNames) || WV.DEG_NAME;
      title = (EN ? 'Key level (' : 'Schlüsselmarke (') + (res ? (EN ? 'above the price' : 'über dem Kurs') : (EN ? 'below the price' : 'unter dem Kurs')) + ')';
      rows += row((EN ? 'Formed from' : 'Gebildet aus'), info.n === 1 ? (EN ? '1 pivot' : '1 Wendepunkt') : (EN ? `${info.n} pivots` : `${info.n} Wendepunkten`));
      rows += info.pts.map(q => row((EN ? `${q.type === 'H' ? 'High' : 'Low'} ${day(q.t)}` : `${q.type === 'H' ? 'Hoch' : 'Tief'} ${day(q.t)}`), f(q.p))).join('');
      if (info.tol) rows += row((EN ? 'Merge distance' : 'Zusammenfassungs-Abstand'), '± ' + f(info.tol));
      expl = (EN ? `<b>Where does the price come from?</b> From earlier pivots of the price history, not from the wave count and not from Fibonacci.
        <ul><li>The app takes the pivots of the degrees ${esc(dn[1])} and ${esc(dn[2])} (ATR zigzag). If several of them are at most ${info.tol ? f(info.tol) : '0.8 × ATR'} apart (0.8 × ATR, at least 0.4 % of the price), they are merged into one level. The price is their average.</li>
        <li>Shown on each side are the three nearest levels that are at least 0.5 × ATR away from the price: <span class="up">green</span> above the price, <span class="down">red</span> below.</li>
        <li>The market has turned at these prices before.${info.n === 1 ? ' This level is based on a single pivot.' : ''}</li></ul>` : `<b>Woher stammt der Preis?</b> Aus früheren Wendepunkten des Kursverlaufs, nicht aus der Wellenzählung und nicht aus Fibonacci.
        <ul><li>Die App nimmt die Wendepunkte der Grade ${esc(dn[1])} und ${esc(dn[2])} (ATR-Zigzag). Liegen mehrere davon höchstens ${info.tol ? f(info.tol) : '0,8 × ATR'} auseinander (0,8 × ATR, mindestens 0,4 % des Kurses), werden sie zu einer Marke zusammengefasst. Der Preis ist ihr Mittelwert.</li>
        <li>Gezeigt werden je Seite die drei nächstgelegenen Marken, die mindestens 0,5 × ATR vom Kurs entfernt sind: <span class="up">grün</span> über dem Kurs, <span class="down">rot</span> darunter.</li>
        <li>An diesen Kursen hat der Markt früher gedreht.${info.n === 1 ? ' Diese Marke beruht auf einem einzelnen Wendepunkt.' : ''}</li></ul>`);
    } else if ((src === 'ctx' || src === 'ctxup') && r && (src === 'ctx' ? r.ctx : r.ctxUp) && (src === 'ctx' ? r.ctx : r.ctxUp).zone) {
      const x = src === 'ctx' ? r.ctx : r.ctxUp, z = x.zone, up = src === 'ctxup';
      const edge = z.levels.length > 1 ? (near(info.p, z.lo) ? (EN ? 'Lower bound' : 'Untere Grenze') : near(info.p, z.hi) ? (EN ? 'Upper bound' : 'Obere Grenze') : (EN ? 'Level' : 'Marke')) : (EN ? 'Single level' : 'Einzelne Marke');
      title = (EN ? 'Target of the weekly count (1W' : 'Ziel der Wochenzählung (1W') + (up ? (EN ? ', upward' : ', aufwärts') : '') + ')';
      rows += row((EN ? 'Count' : 'Zählung'), esc(x.title || '')) + row((EN ? 'Status' : 'Stand'), esc(x.state || '')) + row((EN ? 'Fit' : 'Passung'), Math.round(Math.min(1, x.score || 0) * 100) + ' %');
      rows += row((EN ? 'Target zone wave ' : 'Zielzone Welle ') + esc(x.run || ''), z.levels.length > 1 ? `${f(z.lo)} – ${f(z.hi)} · ${edge}` : f(z.lo));
      const lis = z.levels.slice().sort((a, b) => b.p - a.p).map(l => `<li><b>${f(l.p)}</b> · ${esc(l.label)}${fibWhy(l.label, up) ? '<br><small>' + fibWhy(l.label, up) + '</small>' : ''}</li>`).join('');
      expl = (EN ? `<b>Where does the price come from?</b> From the higher-degree Elliott count on weekly candles over the entire price history (measured logarithmically). Fibonacci projections are calculated for the current wave ${esc(x.run || '')}. The target zone is the densest group of these levels (tolerance 5 %); the tag sits at its ${edge === 'Upper bound' ? 'upper' : edge === 'Lower bound' ? 'lower' : ''} bound.
        <ul>${lis}</ul>
        <small>${up ? 'Green' : 'Gold'} = target of the weekly count. It is a calculated result from the wave proportions, not a forecast.</small>` : `<b>Woher stammt der Preis?</b> Aus der übergeordneten Elliott-Zählung auf Wochenkerzen über die gesamte Kurshistorie (logarithmisch gemessen). Für die laufende Welle ${esc(x.run || '')} werden Fibonacci-Projektionen berechnet. Die Zielzone ist die dichteste Gruppe dieser Marken (Toleranz 5 %), das Schild steht an ihrer ${edge === 'Obere Grenze' ? 'oberen' : edge === 'Untere Grenze' ? 'unteren' : ''} Grenze.
        <ul>${lis}</ul>
        <small>${up ? 'Grün' : 'Gold'} = Ziel der Wochenzählung. Es ist ein Rechenergebnis aus den Wellenproportionen, keine Vorhersage.</small>`);
    } else if (src === 'hline') {
      title = (EN ? 'Custom line' : 'Eigene Linie');
      if (info.label) rows += row((EN ? 'Label' : 'Beschriftung'), esc(info.label));
      expl = (EN ? '<b>Where does the price come from?</b> You drew this horizontal line yourself. The tag shows its level. The app calculates nothing here.' : '<b>Woher stammt der Preis?</b> Diese waagerechte Linie hast du selbst gezeichnet. Das Schild zeigt ihre Höhe. Die App berechnet hier nichts.');
    } else {
      expl = (EN ? 'There is no explanation for this level (the analysis has changed in the meantime). Please reload the Elliott analysis and tap again.' : 'Zu dieser Marke liegt keine Erklärung vor (die Analyse hat sich inzwischen geändert). Bitte die Elliott-Analyse neu laden und erneut antippen.');
    }
    openSheet(title, el(`<div>${rows}<div class="kvinfo">${expl}</div></div>`));
  }

  /* ---------- Infofenster zur Beschriftung „1W-Grenze“ im Chart (ab 1.48) ----------
     Die gepunktete Linie mit „1W-Grenze …“ stammt aus einer Elliott-Regel der Wochenzählung. Antippen erklärt, was sie bedeutet. */
  function capSheet(info) {
    const r = chart.wv, up = info.src === 'capup', x = r ? (up ? r.ctxUp : r.ctx) : null;
    const lt = chart.lastTagInfo(), last = lt ? lt.price : null;
    const dec = lt ? lt.dec : autoDec(info.p), f = v => fmt(v, dec);
    const row = (k, v) => `<div class="kv"><span>${k}</span><span>${v}</span></div>`;
    const cap = x && x.cap ? x.cap : info.p, txt = (x && x.capText) || '';
    let rows = row((EN ? 'Price' : 'Preis'), `<b>${f(cap)}</b>`);
    if (last) {
      const d = (cap - last) / last * 100;
      rows += row((EN ? 'Distance to price' : 'Abstand zum Kurs'), (EN ? `${d >= 0 ? '+' : ''}${fmt(d, 2)} % (${cap >= last ? 'above' : 'below'} ${f(last)})` : `${d >= 0 ? '+' : ''}${fmt(d, 2)} % (${cap >= last ? 'über' : 'unter'} ${f(last)})`));
    }
    if (x) rows += row((EN ? 'Count' : 'Zählung'), esc(x.title || '')) + row((EN ? 'Status' : 'Stand'), esc(x.state || '')) + row((EN ? 'Current wave' : 'Laufende Welle'), esc(x.run || ''));
    if (txt) rows += row((EN ? 'Rule' : 'Regel'), esc(txt));
    const dir = up ? (EN ? 'rise' : 'steigen') : (EN ? 'fall' : 'fallen'), pastW = up ? (EN ? 'above' : 'über') : (EN ? 'below' : 'unter');
    let rule, meaning;
    if (/Expandierende/.test(txt)) {
      rule = (EN ? 'The weekly count is an <b>expanding diagonal</b>. In it, each wave in the trend direction becomes longer than the previous one. Wave [v] must therefore become <b>longer</b> than wave [iii].' : 'Die Wochenzählung ist eine <b>expandierende Diagonale</b>. Bei ihr wird jede Welle in Trendrichtung länger als die vorherige. Welle [v] muss deshalb <b>länger</b> werden als Welle [iii].');
      meaning = (EN ? `<li>The limit is the price at which [v] would be exactly as long as [iii] (measured from the end of [iv], logarithmically).</li>
        <li>For the count to be correct, the price must ${dir} <b>${pastW} ${f(cap)}</b>. If the move stops before that, the reading "expanding diagonal" does not fit.</li>
        <li>The price targets for [v] therefore all lie beyond this limit.</li>` : `<li>Die Grenze ist der Kurs, an dem [v] genau so lang wäre wie [iii] (vom Ende von [iv] aus gemessen, logarithmisch).</li>
        <li>Damit die Zählung stimmt, muss der Kurs <b>${pastW} ${f(cap)}</b> ${dir}. Bleibt die Bewegung davor stehen, passt die Lesart „expandierende Diagonale“ nicht.</li>
        <li>Die Kursziele für [v] liegen deshalb alle jenseits dieser Grenze.</li>`);
    } else {
      rule = /Diagonale/.test(txt)
        ? (EN ? 'The weekly count is a <b>contracting diagonal</b>. In it, each wave in the trend direction becomes shorter than the previous one. Wave [v] must therefore stay <b>shorter</b> than wave [iii].' : 'Die Wochenzählung ist eine <b>kontrahierende Diagonale</b>. Bei ihr wird jede Welle in Trendrichtung kürzer als die vorherige. Welle [v] muss deshalb <b>kürzer</b> bleiben als Welle [iii].')
        : (EN ? 'Basic Elliott rule: <b>wave [iii] is never the shortest</b> of waves [i], [iii] and [v]. In this count [iii] is already shorter than [i]. So that [iii] does not become the shortest, [v] must stay <b>shorter</b> than [iii].' : 'Elliott-Grundregel: <b>Welle [iii] ist nie die kürzeste</b> der Wellen [i], [iii] und [v]. In dieser Zählung ist [iii] schon kürzer als [i]. Damit [iii] nicht die kürzeste wird, muss [v] <b>kürzer</b> bleiben als [iii].');
      meaning = (EN ? `<li>The limit is the price at which [v] would be exactly as long as [iii] (measured from the end of [iv], logarithmically).</li>
        <li>If the price ${up ? 'rises' : 'falls'} ${pastW} <b>${f(cap)}</b>, [v] would be longer than [iii]. The count would then break the rules and the weekly count would be re-evaluated.</li>
        <li>Price targets beyond this limit are therefore not used. The target zone for [v] lies before the limit${x && x.zone ? ' (' + f(x.zone.lo) + (x.zone.levels.length > 1 ? '–' + f(x.zone.hi) : '') + ')' : ''}.</li>` : `<li>Die Grenze ist der Kurs, an dem [v] genau so lang wäre wie [iii] (vom Ende von [iv] aus gemessen, logarithmisch).</li>
        <li>${up ? 'Steigt' : 'Fällt'} der Kurs ${pastW} <b>${f(cap)}</b>, wäre [v] länger als [iii]. Die Zählung wäre dann regelwidrig und die Wochenzählung würde neu bewertet.</li>
        <li>Kursziele jenseits dieser Grenze werden deshalb nicht verwendet. Die Zielzone für [v] liegt vor der Grenze${x && x.zone ? ' (' + f(x.zone.lo) + (x.zone.levels.length > 1 ? '–' + f(x.zone.hi) : '') + ')' : ''}.</li>`);
    }
    const expl = (EN ? `<b>What is the 1W limit?</b> A limit level of the higher-degree Elliott count on weekly candles (1W = 1 week). It is not a price target and not support or resistance, but follows from a wave rule.
      <p>${rule}</p>
      <ul>${meaning}
      <li>Dotted ${up ? 'green' : 'yellow'} line = limit, ${up ? 'green' : 'yellow'} = ${up ? 'upward count' : 'downward count'} of the weekly candles. The limit changes as soon as the weekly count changes.</li></ul>` : `<b>Was ist die 1W-Grenze?</b> Eine Grenzmarke der übergeordneten Elliott-Zählung auf Wochenkerzen (1W = 1 Woche). Sie ist kein Kursziel und keine Unterstützung oder Widerstand, sondern folgt aus einer Wellenregel.
      <p>${rule}</p>
      <ul>${meaning}
      <li>Gepunktete ${up ? 'grüne' : 'gelbe'} Linie = Grenze, ${up ? 'grün' : 'gelb'} = ${up ? 'Aufwärtszählung' : 'Abwärtszählung'} der Wochenkerzen. Die Grenze ändert sich, sobald sich die Wochenzählung ändert.</li></ul>`);
    openSheet((EN ? '1W limit' : '1W-Grenze') + (up ? (EN ? ' (upward)' : ' (aufwärts)') : ''), el(`<div>${rows}<div class="kvinfo">${expl}</div></div>`));
  }

  /* ---------- Sprache (ab 1.54) ----------
     Auswahl Deutsch / Englisch im Neuigkeiten-Fenster und unter Info. Gespeichert unter „chartsee.lang“ (i18n.js, nicht
     Teil der Datensicherung). Beim Umschalten wird die App neu geladen, damit alle Texte (auch im Chart) wechseln;
     das offene Fenster erscheint danach wieder in der neuen Sprache. */
  const langPicker = () => `<div class="lang-pick"><div class="lang-t">Sprache · Language</div><div class="seg lang-seg">${[['de', 'Deutsch'], ['en', 'English']].map(([k, n]) => `<button data-lang="${k}" class="${LANG === k ? 'on' : ''}">${n}</button>`).join('')}</div></div>`;
  function wireLang(node, reopen) {
    node.querySelectorAll('[data-lang]').forEach(b => b.addEventListener('click', () => {
      const l = b.getAttribute('data-lang');
      if (l === LANG) return;
      setLang(l);
      try { sessionStorage.setItem('chartsee.reopen', JSON.stringify(reopen)); } catch (e) { }
      location.reload();
    }));
  }

  function showInfo() {
    const node = el(EN ? `<div class="about">
      <p><b>Chartsee</b> · Version ${APP_VERSION}</p>
      ${langPicker()}
      <button class="cta" id="info-bk" style="margin:6px 0 6px">Back up and load data</button>
      <button class="cta ghost" id="info-news" style="margin:0 0 10px">What's new</button>
      <p>Chartsee is an independent chart app with its own chart engine. It is not affiliated with TradingView or any other provider.</p>
      <p><b>How to use:</b> swipe to pan, pinch with two fingers to zoom, long-press to show the crosshair. Double-tap (or double-click) resets the view. The trash can deletes the selected drawing, a long press deletes all of them. <b>Text:</b> with nothing selected, the button places free text where you tap; if a line, zone or Fibonacci is selected, it gets a label.</p>
      <p><b>Data:</b> public price data from Binance (crypto). Since 1.60 the market search also contains the markets of Binance Futures, Bybit, MEXC, Gate, KuCoin, Bitget, HTX, Kraken, Bitvavo, OKX, Coinbase and Crypto.com; each row and the header name the exchange. On these exchanges live prices are refreshed every 5 seconds, and HTX and Kraken only provide their most recent candles. If Binance is not reachable for a Binance market, the candles come from Bybit or OKX; a note in the chart then names the source. In that case the change since midnight is taken from the loaded candles (timeframes up to 1h). Drawings and settings stay locally on your device. Via "Back up and load data" they can be saved to a file on the device and restored.</p>
      <p>Not investment advice. Prices may be delayed or incorrect. Elliott counts and chart patterns are heuristic and subjective.</p>
      <details><summary>Legal notice</summary>
        <p>Peter Walter</p>
        <p>WhatsApp Chartsee Community: <a href="https://chat.whatsapp.com/DySBCjfeiYZCTpc17YVRkj">https://chat.whatsapp.com/DySBCjfeiYZCTpc17YVRkj</a></p>
      </details>
      <details><summary>Privacy</summary>
        <p>Chartsee has no user account and does not send any usage data to the developer. Drawings, symbols and settings are only stored locally on your device.</p>
        <p>To load prices, the app retrieves public market data directly from Binance and, in the market search and for their markets, from the other exchanges listed above. For technical reasons these exchanges may process your IP address in the process. No account data is transmitted.</p>
        <p>The "Open in Claude" and "Open in ChatGPT" functions pass the generated analysis prompt to the respective website or app. Their privacy policies apply. This only happens when you take that action.</p>
        <p class="todo">Before publishing in the store: link a full privacy policy as a web page.</p>
      </details>
      <details><summary>Licenses and sources</summary>
        <p>The chart engine, the Elliott analysis, the chart pattern detection and the user interface were developed in-house by Peter Walter. No third-party libraries are included.</p>
        <p>Price data: public APIs of Binance and the other exchanges named. Binance and other brands mentioned belong to their respective owners.</p>
      </details>
      <p class="copy">© 2026 Peter Walter. All rights reserved.</p>
    </div>` : `<div class="about">
      <p><b>Chartsee</b> · Version ${APP_VERSION}</p>
      ${langPicker()}
      <button class="cta" id="info-bk" style="margin:6px 0 6px">Daten sichern und laden</button>
      <button class="cta ghost" id="info-news" style="margin:0 0 10px">Neuigkeiten</button>
      <p>Chartsee ist eine unabhängige Chart-App mit eigener Chart-Engine. Sie steht in keiner Verbindung zu TradingView oder anderen Anbietern.</p>
      <p><b>Bedienung:</b> Wischen verschiebt, Zwei-Finger-Geste zoomt, langes Drücken zeigt das Fadenkreuz. Doppeltippen (oder Doppelklick) setzt die Ansicht zurück. Der Papierkorb löscht die markierte Zeichnung, langes Drücken löscht alle. <b>Text:</b> ohne Markierung setzt der Knopf einen freien Text an die angetippte Stelle; ist eine Linie, Zone oder Fibonacci markiert, wird sie beschriftet.</p>
      <p><b>Daten:</b> Öffentliche Kursdaten von Binance (Krypto). Seit 1.60 enthält die Marktsuche auch die Märkte von Binance Futures, Bybit, MEXC, Gate, KuCoin, Bitget, HTX, Kraken, Bitvavo, OKX, Coinbase und Crypto.com; jede Zeile und die Kopfzeile nennen die Börse. Bei diesen Börsen wird der Live-Kurs alle 5 Sekunden abgefragt, HTX und Kraken liefern nur ihre jüngsten Kerzen. Ist Binance bei einem Binance-Markt nicht erreichbar, kommen die Kerzen von Bybit oder OKX; ein Hinweis im Chart nennt dann die Quelle. In diesem Fall wird die Änderung seit 0 Uhr aus den geladenen Kerzen berechnet (Zeitrahmen bis 1h). Zeichnungen und Einstellungen bleiben lokal auf deinem Gerät. Über „Daten sichern und laden“ lassen sie sich als Datei auf dem Gerät sichern und wiederherstellen.</p>
      <p>Keine Anlageberatung. Kurse können verzögert oder fehlerhaft sein. Elliott-Zählungen und Chartmuster sind heuristisch und subjektiv.</p>
      <details><summary>Impressum</summary>
        <p>Peter Walter</p>
        <p>WhatsApp Chartsee Community: <a href="https://chat.whatsapp.com/DySBCjfeiYZCTpc17YVRkj">https://chat.whatsapp.com/DySBCjfeiYZCTpc17YVRkj</a></p>
      </details>
      <details><summary>Datenschutz</summary>
        <p>Chartsee hat kein Benutzerkonto und sendet keine Nutzungsdaten an den Entwickler. Zeichnungen, Symbole und Einstellungen werden nur lokal auf deinem Gerät gespeichert.</p>
        <p>Zum Laden der Kurse ruft die App öffentliche Marktdaten direkt bei Binance ab sowie – in der Marktsuche und für deren Märkte – bei den oben genannten weiteren Börsen. Dabei können diese Börsen technisch bedingt deine IP-Adresse verarbeiten. Es werden keine Kontodaten übertragen.</p>
        <p>Die Funktionen „In Claude öffnen“ und „In ChatGPT öffnen“ übergeben den erzeugten Analyse-Prompt an die jeweilige Website bzw. App. Dafür gelten deren Datenschutzbestimmungen. Das passiert nur auf deine Aktion hin.</p>
        <p class="todo">Vor Veröffentlichung im Store: vollständige Datenschutzerklärung als Webseite verlinken.</p>
      </details>
      <details><summary>Lizenzen und Quellen</summary>
        <p>Die Chart-Engine, die Elliott-Analyse, die Chartmustererkennung und die Oberfläche sind Eigenentwicklungen von Peter Walter. Es werden keine Drittanbieter-Bibliotheken eingebunden.</p>
        <p>Kursdaten: öffentliche Schnittstellen von Binance und den genannten weiteren Börsen. Binance und weitere genannte Marken gehören ihren jeweiligen Inhabern.</p>
      </details>
      <p class="copy">© 2026 Peter Walter. Alle Rechte vorbehalten.</p>
    </div>`);
    $('#info-bk', node).onclick = backupSheet;
    $('#info-news', node).onclick = () => showNews(true);
    wireLang(node, { k: 'info' });
    openSheet(EN ? 'About Chartsee' : 'Über Chartsee', node);
  }
  $('#info-btn').addEventListener('click', showInfo);

  /* ---------- Neuigkeiten nach einem Update (ab 1.43) ----------
     Beim ersten Öffnen einer neuen Version erscheint ein Fenster mit allen Änderungen seit der zuletzt gesehenen Version
     (Daten: changelog.js). Gespeichert wird die gesehene Version unter „tradsee.news.seen“ (nicht Teil der Datensicherung).
     Erstinstallation bzw. Update von einer Version ohne diese Funktion: nur die aktuelle Version. Über Info → „Neuigkeiten“
     jederzeit wieder aufrufbar (dann alle Einträge). */
  const verNum = v => String(v || '0').split('.').reduce((a, x, i) => a + (parseInt(x, 10) || 0) / Math.pow(1000, i), 0);
  function showNews(all, seenOverride) {
    const log = Array.isArray(window.ChartseeChangelog) ? window.ChartseeChangelog : [];
    const seen = seenOverride !== undefined ? seenOverride : store.get('news.seen', null), cur = verNum(APP_VERSION);
    let list = all ? log
      : seen ? log.filter(e => verNum(e.v) > verNum(seen) && verNum(e.v) <= cur)
      : log.filter(e => e.v === APP_VERSION);
    if (!all) list = list.slice(0, 8);
    store.set('news.seen', APP_VERSION);
    if (!list.length) return false;
    // Einträge: [Typ, deutscher Text, englischer Text] (englisch ab 1.54; fehlt er, wird der deutsche gezeigt)
    const TAG = EN ? { neu: ['New', 'nw-new'], fix: ['Fixed', 'nw-fix'], info: ['Changed', 'nw-info'] }
      : { neu: ['Neu', 'nw-new'], fix: ['Behoben', 'nw-fix'], info: ['Geändert', 'nw-info'] };
    const intro = EN
      ? (all ? 'All changes of the latest versions.' : seen ? 'Chartsee has been updated: version ' + esc(seen) + ' → ' + esc(APP_VERSION) + '.' : 'New in version ' + esc(APP_VERSION) + '.')
      : (all ? 'Alle Änderungen der letzten Versionen.' : seen ? 'Chartsee wurde aktualisiert: Version ' + esc(seen) + ' → ' + esc(APP_VERSION) + '.' : 'Neu in Version ' + esc(APP_VERSION) + '.');
    const node = el(`<div class="about news">
      ${langPicker()}
      <p>${intro}</p>
      ${list.map(e => `<div class="nw-ver"><b>Version ${esc(e.v)}</b>${e.date ? ' <small>· ' + esc(e.date) + '</small>' : ''}</div>
        <ul class="nw-list">${(e.items || []).map(([t, de, en]) => { const g = TAG[t] || TAG.info; return `<li><span class="nw-tag ${g[1]}">${g[0]}</span>${esc(EN && en ? en : de)}</li>`; }).join('')}</ul>`).join('')}
      <button class="cta" id="news-ok" style="margin-top:10px">${EN ? 'Got it' : 'Verstanden'}</button>
    </div>`);
    $('#news-ok', node).onclick = closeSheet;
    wireLang(node, { k: 'news', all: !!all, seen });
    openSheet(all ? (EN ? 'What\'s new' : 'Neuigkeiten') : (EN ? 'What\'s new · version ' : 'Was ist neu · Version ') + APP_VERSION, node);
    return true;
  }
  // Nach einem Sprachwechsel (Neustart der Seite) das zuvor offene Fenster wieder öffnen
  let reopen = null;
  try { reopen = JSON.parse(sessionStorage.getItem('chartsee.reopen') || 'null'); sessionStorage.removeItem('chartsee.reopen'); } catch (e) { }
  if (reopen && reopen.k === 'news') setTimeout(() => showNews(reopen.all, reopen.seen === undefined ? null : reopen.seen), 400);
  else if (reopen && reopen.k === 'info') setTimeout(showInfo, 400);
  // nach dem Start kurz warten, damit Chart und Kopfzeile zuerst erscheinen
  else if (store.get('news.seen', null) !== APP_VERSION) setTimeout(() => { if (!sheetOpen) showNews(false); else setTimeout(() => showNews(false), 4000); }, 900);

  /* Android-Zurück-Taste */
  window.tradseeBack = function () {
    if (sheetOpen) { closeSheet(); return true; }
    if (chart.tool || chart.pending) { chart.setTool(null); setToolUI(null); return true; }
    if (chart.selId) { chart.select(null); return true; }
    return false;
  };

  load();
})();
