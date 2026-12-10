/* Chartsee – eigene Canvas-Chart-Engine (keine Fremdbibliotheken) */
(function (root) {
  'use strict';

  const THEME = {
    bg: '#0b0f17', grid: 'rgba(148,163,184,0.09)', axis: '#7b8598', text: '#c5cddb',
    up: '#2ee6a6', down: '#ff5d73', line: '#e8eefb', accent: '#8b7cff', amber: '#ffb547',
    cyan: '#4cc9f0', pink: '#f472b6', cross: 'rgba(200,210,230,0.55)', tag: '#1c2438'
  };
  const FONT = '11px -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  const PINCH_MIN = 40;  // px: Mindestabstand fuer stabile Pinch-Skalierung
  const V_START = 12;    // px: ab dieser Vertikalbewegung greift 2-Finger-Vertikal-Zoom/-Verschiebung
  const TEXT_SIZE = { s: 11, m: 14, l: 18 };
  function roundRect(c, x, y, w, h, r) {
    c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  const FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
  const FIB_COL = ['#7b8598', '#ff5d73', '#ffb547', '#2ee6a6', '#4cc9f0', '#8b7cff', '#7b8598'];
  // Farben der Wellengrade (fein → grob) und der 1W-Zählung – auch für die Beschriftung der Prognose-Pfade (ab 1.57)
  const WAVE_COL = ['#9aa7c0', '#f472b6', '#ffd23f', '#4cc9f0'], CTX_COL = '#ffd27d';
  /* Teile einer Pfad-Beschriftung: q.parts = [{ t: '(5)', g: 2 }, { t: '(iii)', g: 3 }] oder ein einzelnes Label.
     Jeder Teil in der Farbe seines Wellengrades ([…] = 1W-Zählung); ohne Grad in der Pfadfarbe. */
  function labelParts(q, col) {
    const one = (t, g) => ({ t, c: g === 'ctx' || /^\[/.test(t) ? CTX_COL : g !== null && g >= 0 && g <= 3 ? WAVE_COL[g] : col });
    if (q.parts && q.parts.length) return q.parts.map(x => one(x.t, x.g));
    return q.label ? [one(q.label, q.g)] : [];
  }

  /* ---------- Indikator-Berechnung ---------- */
  const calc = {
    sma(v, n) {
      const out = new Array(v.length).fill(NaN);
      let s = 0;
      for (let i = 0; i < v.length; i++) {
        s += v[i];
        if (i >= n) s -= v[i - n];
        if (i >= n - 1) out[i] = s / n;
      }
      return out;
    },
    ema(v, n) {
      const out = new Array(v.length).fill(NaN);
      let start = 0;
      while (start < v.length && isNaN(v[start])) start++;
      if (v.length - start < n) return out;
      const k = 2 / (n + 1);
      let sum = 0;
      for (let i = start; i < start + n; i++) sum += v[i];
      let e = sum / n;
      out[start + n - 1] = e;
      for (let i = start + n; i < v.length; i++) {
        e = v[i] * k + e * (1 - k);
        out[i] = e;
      }
      return out;
    },
    /* Gewichteter Durchschnitt (WMA): jüngste Kerze Gewicht n, älteste Gewicht 1; Teiler n·(n+1)/2 */
    wma(v, n) {
      const out = new Array(v.length).fill(NaN);
      if (!(n >= 1) || v.length < n) return out;
      const den = n * (n + 1) / 2;
      let sum = 0, num = 0;
      for (let i = 0; i < v.length; i++) {
        if (i < n) { sum += v[i]; num += v[i] * (i + 1); }
        else { num += n * v[i] - sum; sum += v[i] - v[i - n]; }
        if (i >= n - 1) out[i] = num / den;
      }
      return out;
    },
    /* vorn fehlende Werte (NaN) überspringen: fn rechnet auf dem Rest */
    _lead(v, fn) {
      let s = 0;
      while (s < v.length && isNaN(v[s])) s++;
      if (!s) return fn(v);
      const r = fn(v.slice(s)), out = new Array(v.length).fill(NaN);
      for (let i = 0; i < r.length; i++) out[s + i] = r[i];
      return out;
    },
    /* Hull-Durchschnitt: WMA(2·WMA(n/2) − WMA(n), √n) */
    hma(v, n) {
      const h = Math.max(1, Math.floor(n / 2)), q = Math.max(1, Math.round(Math.sqrt(n)));
      const a = this.wma(v, h), b = this.wma(v, n);
      const d = v.map((_, i) => (isNaN(a[i]) || isNaN(b[i])) ? NaN : 2 * a[i] - b[i]);
      return this._lead(d, x => this.wma(x, q));
    },
    ma(type, v, n) {
      if (type === 'ema') return this.ema(v, n);
      if (type === 'hma') return this.hma(v, n);
      return this._lead(v, x => type === 'wma' ? this.wma(x, n) : this.sma(x, n));
    },
    /* höchstes Hoch / tiefstes Tief der letzten n Kerzen (laufendes Fenster) */
    hilo(d, n) {
      const N = d.length, hh = new Array(N).fill(NaN), ll = new Array(N).fill(NaN);
      const qh = [], ql = [];
      let ah = 0, al = 0;
      for (let i = 0; i < N; i++) {
        while (qh.length > ah && d[qh[qh.length - 1]].h <= d[i].h) qh.pop();
        qh.push(i); if (qh[ah] <= i - n) ah++;
        while (ql.length > al && d[ql[ql.length - 1]].l >= d[i].l) ql.pop();
        ql.push(i); if (ql[al] <= i - n) al++;
        if (i >= n - 1) { hh[i] = d[qh[ah]].h; ll[i] = d[ql[al]].l; }
      }
      return { hh, ll };
    },
    /* ATR nach Wilder */
    atr(d, n) {
      const out = new Array(d.length).fill(NaN);
      if (d.length <= n) return out;
      let a = 0;
      for (let i = 1; i < d.length; i++) {
        const tr = Math.max(d[i].h - d[i].l, Math.abs(d[i].h - d[i - 1].c), Math.abs(d[i].l - d[i - 1].c));
        if (i <= n) { a += tr; if (i === n) { a /= n; out[i] = a; } }
        else { a = (a * (n - 1) + tr) / n; out[i] = a; }
      }
      return out;
    },
    /* Stochastik: %K über n Kerzen, geglättet mit s, %D = Durchschnitt von %K über dn */
    stoch(d, n, s, dn) {
      const { hh, ll } = this.hilo(d, n);
      const raw = d.map((b, i) => isNaN(hh[i]) ? NaN : (hh[i] === ll[i] ? 50 : (b.c - ll[i]) / (hh[i] - ll[i]) * 100));
      const k = s > 1 ? this._lead(raw, x => this.sma(x, s)) : raw;
      return { k, d: this._lead(k, x => this.sma(x, dn)) };
    },
    /* Ichimoku: Wolke um b Kerzen nach vorn, Chikou um b Kerzen zurück versetzt */
    ichi(d, a, b, cN) {
      const N = d.length, mid = n => { const { hh, ll } = this.hilo(d, n); return hh.map((x, i) => (x + ll[i]) / 2); };
      const ten = mid(a), kij = mid(b), sB = mid(cN);
      const sa = new Array(N + b).fill(NaN), sb = new Array(N + b).fill(NaN), chi = new Array(N).fill(NaN);
      for (let i = 0; i < N; i++) {
        sa[i + b] = (ten[i] + kij[i]) / 2; sb[i + b] = sB[i];
        if (i - b >= 0) chi[i - b] = d[i].c;
      }
      return { ten, kij, sa, sb, chi };
    },
    /* VWAP: volumengewichteter Durchschnitt aus (H+L+C)/3, Neustart je Tag/Woche/Monat/Jahr (UTC).
       Ein am Datenanfang angeschnittener Abschnitt bleibt leer (der Wert wäre sonst falsch). */
    vwap(d, mode, tfSec) {
      const out = new Array(d.length).fill(NaN), seg = new Array(d.length).fill(0);
      const key = t => {
        if (mode === 'd') return Math.floor(t / 86400);
        if (mode === 'w') return Math.floor((t / 86400 + 3) / 7);
        const x = new Date(t * 1000);
        return mode === 'm' ? x.getUTCFullYear() * 12 + x.getUTCMonth() : x.getUTCFullYear();
      };
      if (!d.length) return { v: out, seg };
      let k0 = null, pv = 0, vv = 0, ok = key(d[0].t - (tfSec || 60)) !== key(d[0].t);
      for (let i = 0; i < d.length; i++) {
        const k = key(d[i].t);
        if (k !== k0) { if (k0 !== null) ok = true; k0 = k; pv = 0; vv = 0; }
        pv += (d[i].h + d[i].l + d[i].c) / 3 * d[i].v; vv += d[i].v;
        seg[i] = k;
        if (ok && vv > 0) out[i] = pv / vv;
      }
      return { v: out, seg };
    },
    boll(v, n, m) {
      const mid = this.sma(v, n);
      const up = new Array(v.length).fill(NaN);
      const lo = new Array(v.length).fill(NaN);
      for (let i = n - 1; i < v.length; i++) {
        let s = 0;
        for (let j = i - n + 1; j <= i; j++) { const d = v[j] - mid[i]; s += d * d; }
        const sd = Math.sqrt(s / n);
        up[i] = mid[i] + m * sd;
        lo[i] = mid[i] - m * sd;
      }
      return { mid, up, lo };
    },
    rsi(v, n) {
      const out = new Array(v.length).fill(NaN);
      if (v.length <= n) return out;
      let g = 0, l = 0;
      for (let i = 1; i <= n; i++) {
        const d = v[i] - v[i - 1];
        if (d >= 0) g += d; else l -= d;
      }
      g /= n; l /= n;
      out[n] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
      for (let i = n + 1; i < v.length; i++) {
        const d = v[i] - v[i - 1];
        g = (g * (n - 1) + Math.max(d, 0)) / n;
        l = (l * (n - 1) + Math.max(-d, 0)) / n;
        out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
      }
      return out;
    },
    macd(v, f, s, sig) {
      const ef = this.ema(v, f), es = this.ema(v, s);
      const m = v.map((_, i) => (isNaN(ef[i]) || isNaN(es[i])) ? NaN : ef[i] - es[i]);
      const sg = this.ema(m, sig);
      const hist = m.map((x, i) => (isNaN(x) || isNaN(sg[i])) ? NaN : x - sg[i]);
      return { macd: m, signal: sg, hist };
    }
  };

  /* ---------- Indikator-Einstellungen (ab 1.50) ---------- */
  const SRC = {
    c: b => b.c, o: b => b.o, h: b => b.h, l: b => b.l,
    hl2: b => (b.h + b.l) / 2, hlc3: b => (b.h + b.l + b.c) / 3, ohlc4: b => (b.o + b.h + b.l + b.c) / 4
  };
  const SRC_NAMES = { c: (EN ? 'Close' : 'Schluss'), o: (EN ? 'Open' : 'Eröffnung'), h: (EN ? 'High' : 'Hoch'), l: (EN ? 'Low' : 'Tief'), hl2: 'HL2', hlc3: 'HLC3', ohlc4: 'OHLC4' };
  const MA_TYPES = ['sma', 'ema', 'wma', 'hma'];
  const IND_COLORS = ['#ffb547', '#4cc9f0', '#a3e635', '#f472b6', '#8b7cff', '#ff5d73', '#2ee6a6', '#e8eefb', '#e879f9', '#38bdf8'];
  const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };
  /* Gespeicherte Einstellungen prüfen und auf das aktuelle Format bringen (bis 1.49: je ein SMA, EMA, WMA) */
  function normInd(s) {
    s = s && typeof s === 'object' ? s : {};
    const num = (v, d, lo, hi, int) => { v = +v; if (!isFinite(v)) v = d; v = Math.max(lo, Math.min(hi, v)); return int ? Math.round(v) : v; };
    const col = (v, d) => /^#[0-9a-f]{6}$/i.test(v) ? v : d;
    const src = v => SRC[v] ? v : 'c';
    const g = k => (s[k] && typeof s[k] === 'object') ? s[k] : {};
    const on = (k, d) => g(k).on === undefined ? d : !!g(k).on;
    const o = { ma: [] };
    let list = Array.isArray(s.ma) ? s.ma : null;
    if (!list) {
      const old = (k, n, d) => ({ type: k, n: g(k).n === undefined ? n : g(k).n, on: on(k, d) });
      list = [old('sma', 20, true), old('ema', 50, false), old('wma', 30, false)];
    }
    list.slice(0, 10).forEach((m, i) => {
      if (!m || typeof m !== 'object') return;
      o.ma.push({ type: MA_TYPES.includes(m.type) ? m.type : 'sma', n: num(m.n, 20, 2, 1000, true), src: src(m.src), color: col(m.color, IND_COLORS[i % IND_COLORS.length]), w: num(m.w, 1.4, 0.5, 4), on: !!m.on });
    });
    o.bb = { on: on('bb', false), n: num(g('bb').n, 20, 2, 1000, true), k: num(g('bb').k, 2, 0.1, 10), src: src(g('bb').src), color: col(g('bb').color, '#8b7cff') };
    o.vwap = { on: on('vwap', false), anchor: ['auto', 'd', 'w', 'm', 'y'].includes(g('vwap').anchor) ? g('vwap').anchor : 'auto', color: col(g('vwap').color, '#e879f9'), w: num(g('vwap').w, 1.4, 0.5, 4) };
    o.ichi = { on: on('ichi', false), a: num(g('ichi').a, 9, 1, 1000, true), b: num(g('ichi').b, 26, 1, 1000, true), c: num(g('ichi').c, 52, 1, 1000, true) };
    o.vol = { on: on('vol', true) };
    o.rsi = { on: on('rsi', false), n: num(g('rsi').n, 14, 2, 1000, true), src: src(g('rsi').src), color: col(g('rsi').color, '#f472b6') };
    o.macd = { on: on('macd', false), f: num(g('macd').f, 12, 1, 1000, true), s: num(g('macd').s, 26, 2, 1000, true), sig: num(g('macd').sig, 9, 1, 1000, true), src: src(g('macd').src) };
    o.stoch = { on: on('stoch', false), n: num(g('stoch').n, 14, 1, 1000, true), s: num(g('stoch').s, 3, 1, 1000, true), d: num(g('stoch').d, 3, 1, 1000, true) };
    o.atr = { on: on('atr', false), n: num(g('atr').n, 14, 1, 1000, true), color: col(g('atr').color, '#ffb547') };
    o.fit = s.fit === undefined ? true : !!s.fit;
    return o;
  }

  /* ---------- Hilfsfunktionen ---------- */
  const MON = EN ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] : ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
  const DOW = EN ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] : ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  const p2 = n => String(n).padStart(2, '0');
  const nfCache = {};
  function fmt(p, d) {
    if (!nfCache[d]) nfCache[d] = new Intl.NumberFormat(LOC, { minimumFractionDigits: d, maximumFractionDigits: d });
    return nfCache[d].format(p);
  }
  function autoDec(p) {
    const a = Math.abs(p);
    return a >= 100 ? 2 : a >= 10 ? 3 : a >= 1 ? 4 : a >= 0.1 ? 5 : a >= 0.01 ? 6 : 8;
  }
  function fmtTime(t, tfSec) {
    const d = new Date(t * 1000);
    const date = `${DOW[d.getDay()]} ${p2(d.getDate())}${EN ? '' : '.'} ${MON[d.getMonth()]} '${String(d.getFullYear()).slice(2)}`;
    return tfSec >= 86400 ? date : `${date}  ${p2(d.getHours())}:${p2(d.getMinutes())}`;
  }
  function niceStep(range, target) {
    const raw = range / target;
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const f = raw / p;
    return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
  }
  function distSeg(p, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const l2 = dx * dx + dy * dy;
    let t = l2 ? ((p.x - x1) * dx + (p.y - y1) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (x1 + t * dx), p.y - (y1 + t * dy));
  }
  const uid = () => 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const TICKS = [60, 300, 900, 1800, 3600, 7200, 14400, 21600, 43200, 86400, 172800, 604800, 1209600];

  /* ---------- Chart ---------- */
  class TradseeChart {
    constructor(cv, cb) {
      this.cv = cv;
      this.ctx = cv.getContext('2d');
      this.cb = cb || {};
      this.data = []; this.ha = [];
      this.tfSec = 3600; this.type = 'candles';
      this.bw = 8; this.rightOff = 6;
      this.drawings = []; this.selId = null; this.waves = null; this.wv = null; this.wvOpt = null; this.patterns = null; this.patSel = null;
      this.tool = null; this.pending = null; this.magnet = true;
      this.cross = null; this.dirty = true; this.indDirty = true;
      this.dpr = 1; this.W = 300; this.H = 300; this.axisW = 56; this.timeH = 24;
      this.panes = []; this.plotW = 244; this.I = {};
      this.ind = normInd(null);
      this.logY = false;      // logarithmische Preisskala (ab 1.50)
      this.ptrs = new Map(); this.mode = null;
      this.yManual = null; // {lo,hi} wenn Preisskala manuell gezoomt, sonst Auto
      this._bind();
      this.resize();
      const loop = () => { if (this.dirty) { this.dirty = false; this.draw(); } requestAnimationFrame(loop); };
      loop();
      setInterval(() => { this.dirty = true; }, 1000);
    }

    /* --- Daten --- */
    setData(data, tfSec, reset) {
      this.data = data; this.tfSec = tfSec;
      if (reset) { this.yManual = null; this.rightOff = 6; this.bw = this.bw || 8; this.cross = null; this.pending = null; }
      this._buildHA(); this.indDirty = true; this.dirty = true;
      this._viewChanged();
    }
    prepend(older) {
      if (!older.length) return;
      const first = this.data[0] ? this.data[0].t : Infinity;
      older = older.filter(b => b.t < first);
      if (!older.length) return;
      this.data = older.concat(this.data);
      this._buildHA(); this.indDirty = true; this.dirty = true;
    }
    updateBar(bar) {
      const n = this.data.length;
      const last = this.data[n - 1];
      if (!last || bar.t > last.t) {
        this.data.push(bar);
        if (this.rightOff < 0) this.rightOff -= 1;
      } else if (bar.t === last.t) {
        this.data[n - 1] = bar;
      } else return;
      if (this.type === 'ha') this._buildHA();
      this.indDirty = true; this.dirty = true;
    }
    _buildHA() {
      const d = this.data, ha = [];
      for (let i = 0; i < d.length; i++) {
        const c = (d[i].o + d[i].h + d[i].l + d[i].c) / 4;
        const o = i ? (ha[i - 1].o + ha[i - 1].c) / 2 : (d[i].o + d[i].c) / 2;
        ha.push({ t: d[i].t, o, c, h: Math.max(d[i].h, o, c), l: Math.min(d[i].l, o, c), v: d[i].v });
      }
      this.ha = ha;
    }
    setType(t) { this.type = t; if (t === 'ha') this._buildHA(); this.dirty = true; }
    setIndicators(ind) { this.ind = normInd(ind); this.indDirty = true; this.dirty = true; }
    setLog(on) { this.logY = !!on; this.yManual = null; this.dirty = true; }
    _vwapMode() { const a = this.ind.vwap.anchor; return a !== 'auto' ? a : this.tfSec < 86400 ? 'd' : this.tfSec < 604800 ? 'm' : 'y'; }
    get src() { return this.type === 'ha' ? this.ha : this.data; }

    _ensureInd() {
      if (!this.indDirty) return;
      this.indDirty = false;
      const d = this.data, I = {}, g = this.ind, S = {};
      const src = k => S[k] || (S[k] = d.map(SRC[k] || SRC.c));
      I.ma = g.ma.filter(m => m.on).map(m => ({ m, a: calc.ma(m.type, src(m.src), m.n) }));
      if (g.bb.on) I.bb = calc.boll(src(g.bb.src), g.bb.n, g.bb.k);
      if (g.vwap.on) {
        I.vwap = calc.vwap(d, this._vwapMode(), this.tfSec);
        // laufender Abschnitt am Datenanfang angeschnitten: ältere Kerzen nachladen
        if (d.length && isNaN(I.vwap.v[d.length - 1]) && this.cb.onNeedMore) this.cb.onNeedMore();
      }
      if (g.ichi.on) I.ichi = calc.ichi(d, g.ichi.a, g.ichi.b, g.ichi.c);
      if (g.rsi.on) I.rsi = calc.rsi(src(g.rsi.src), g.rsi.n);
      if (g.macd.on) I.macd = calc.macd(src(g.macd.src), g.macd.f, g.macd.s, g.macd.sig);
      if (g.atr.on) I.atr = calc.atr(d, g.atr.n);
      if (g.stoch.on) I.stoch = calc.stoch(d, g.stoch.n, g.stoch.s, g.stoch.d);
      this.I = I;
    }

    /* --- Koordinaten --- */
    resize() {
      const r = this.cv.getBoundingClientRect();
      this.dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
      this.W = Math.max(50, Math.floor(r.width));
      this.H = Math.max(50, Math.floor(r.height));
      this.cv.width = Math.round(this.W * this.dpr);
      this.cv.height = Math.round(this.H * this.dpr);
      this.dirty = true;
    }
    iRight() { return this.data.length - 1 + this.rightOff; }
    iLeft() { return this.iRight() - this.plotW / this.bw; }
    x(i) { return this.plotW - (this.iRight() - i + 0.5) * this.bw; }
    idxAt(x) { return this.iRight() + 0.5 - (this.plotW - x) / this.bw; }
    timeToIdx(t) {
      const d = this.data, n = d.length;
      if (!n) return 0;
      if (t >= d[n - 1].t) return n - 1 + (t - d[n - 1].t) / this.tfSec;
      if (t <= d[0].t) return (t - d[0].t) / this.tfSec;
      let lo = 0, hi = n - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (d[m].t <= t) lo = m; else hi = m; }
      return lo + (t - d[lo].t) / (d[hi].t - d[lo].t);
    }
    idxToTime(i) {
      const d = this.data, n = d.length;
      if (!n) return 0;
      if (i >= n - 1) return d[n - 1].t + Math.round(i - (n - 1)) * this.tfSec;
      if (i <= 0) return d[0].t + Math.round(i) * this.tfSec;
      return d[Math.round(i)].t;
    }
    timeToX(t) { return this.x(this.timeToIdx(t)); }
    priceToY(v, pane) {
      pane = pane || this.panes[0];
      if (pane.log) {
        const a = Math.log(pane.lo), b = Math.log(pane.hi);
        return pane.top + (b - Math.log(Math.max(v, pane.lo * 1e-6))) / (b - a) * pane.h;
      }
      return pane.top + (pane.hi - v) / (pane.hi - pane.lo) * pane.h;
    }
    yToPrice(y, pane) {
      pane = pane || this.panes[0];
      if (pane.log) { const a = Math.log(pane.lo), b = Math.log(pane.hi); return Math.exp(b - (y - pane.top) / pane.h * (b - a)); }
      return pane.hi - (y - pane.top) / pane.h * (pane.hi - pane.lo);
    }
    /* Spanne der Preisskala: linear in Kurseinheiten, logarithmisch als ln(hoch/tief) */
    _yr(m) { return m.log ? Math.log(m.hi / m.lo) : m.hi - m.lo; }
    /* Marken der Preisskala (Raster und Beschriftung) */
    _yTicks(m) {
      const tgt = Math.max(3, m.h / 60);
      if (!m.log || m.hi / m.lo < 3) {
        const step = niceStep(m.hi - m.lo, tgt), dec = Math.max(0, Math.min(8, Math.ceil(-Math.log10(step) - 1e-9))), out = [];
        for (let v0 = Math.ceil(m.lo / step) * step, k = 0; v0 < m.hi && k < 400; v0 += step, k++) out.push({ v: Math.abs(v0) < step * 1e-6 ? 0 : v0, dec });
        return out;
      }
      const out = [], e0 = Math.floor(Math.log10(m.lo)), e1 = Math.ceil(Math.log10(m.hi));
      const mul = (e1 - e0) <= tgt / 2 ? [1, 1.5, 2, 3, 4, 5, 6, 8] : [1, 2, 5];
      let lastY = Infinity;
      for (let e = e0; e <= e1; e++) for (const k of mul) {
        const v = k * Math.pow(10, e);
        if (v <= m.lo || v >= m.hi) continue;
        const y = this.priceToY(v, m);
        if (lastY - y < 26) continue;
        let dec = Math.max(0, 1 - Math.floor(Math.log10(v) + 1e-9));
        if (dec > 0) { const x = v * Math.pow(10, dec - 1); if (Math.abs(x - Math.round(x)) < 1e-6) dec--; }
        out.push({ v, dec: Math.min(8, dec) }); lastY = y;
      }
      return out;
    }
    paneAt(y) { for (const p of this.panes) if (y >= p.top && y < p.top + p.h) return p; return null; }

    _clampView() {
      const n = this.data.length;
      const maxOff = this.plotW / this.bw - 5;
      const minOff = 5 - (n - 1);
      this.rightOff = Math.max(minOff, Math.min(maxOff, this.rightOff));
      this.bw = Math.max(0.35, Math.min(60, this.bw));
    }
    _viewChanged() {
      this._clampView();
      if (this.cb.onView) this.cb.onView(this.rightOff);
      if (this.iLeft() < 30 && this.cb.onNeedMore) this.cb.onNeedMore();
    }
    zoomTo(bw, ax) {
      const iA = this.idxAt(ax);
      this.bw = Math.max(0.35, Math.min(60, bw));
      const iR = iA - 0.5 + (this.plotW - ax) / this.bw;
      this.rightOff = iR - (this.data.length - 1);
      this._viewChanged(); this.dirty = true;
    }
    /* Preisskala manuell zoomen: Bereich auf newRange setzen, Preis 'pa' liegt bei Bildschirm-y 'yA' */
    _setYRange(newRange, pa, yA) {
      const m = this.panes[0];
      const f = Math.max(0, Math.min(1, (yA - m.top) / m.h));
      if (m.log) {
        newRange = Math.max(1e-6, Math.min(newRange, 40));
        const hiL = Math.log(pa) + f * newRange;
        this.yManual = { lo: Math.exp(hiL - newRange), hi: Math.exp(hiL) };
        this.dirty = true;
        return;
      }
      newRange = Math.max(Math.abs(pa) * 1e-7 || 1e-9, Math.min(newRange, 1e12));
      const hi = pa + f * newRange;
      this.yManual = { lo: hi - newRange, hi };
      this.dirty = true;
    }
    resetView() { this.yManual = null; this.bw = 8; this.rightOff = 6; this._viewChanged(); this.dirty = true; }

    /* --- Layout & Skalen --- */
    _layout() {
      const c = this.ctx;
      c.font = FONT;
      const last = this.data.length ? this.data[this.data.length - 1].c : 1;
      this.dec = autoDec(last);
      this.axisW = Math.max(52, Math.ceil(c.measureText(fmt(last * 1.001, this.dec)).width) + 16);
      this.plotW = this.W - this.axisW;
      const subs = [];
      if (this.ind.rsi.on) subs.push('rsi');
      if (this.ind.macd.on) subs.push('macd');
      if (this.ind.stoch.on) subs.push('stoch');
      if (this.ind.atr.on) subs.push('atr');
      const avail = this.H - this.timeH;
      // ab drei Unterfenstern teilen sie sich die halbe Höhe, damit der Kurs sichtbar bleibt
      const subH = subs.length ? Math.max(44, Math.min(120, Math.floor(avail * Math.min(0.2, 0.5 / subs.length)))) : 0;
      const mainH = avail - subH * subs.length;
      this.panes = [{ id: 'main', top: 0, h: mainH, lo: 0, hi: 1 }];
      subs.forEach((id, k) => this.panes.push({ id, top: mainH + k * subH, h: subH, lo: 0, hi: 1 }));
      this.timeTop = avail;
    }
    _scales() {
      const n = this.data.length;
      const iL = Math.max(0, Math.floor(this.iLeft())), iR = Math.min(n - 1, Math.ceil(this.iRight()));
      this.vis = [iL, iR];
      const s = this.src, line = this.type === 'line' || this.type === 'area';
      let lo = Infinity, hi = -Infinity;
      const ov = [], J = this.I;
      if (this.ind.fit) {
        if (J.ma) for (const x of J.ma) ov.push(x.a);
        if (J.bb) ov.push(J.bb.up, J.bb.lo);
        if (J.vwap) ov.push(J.vwap.v);
        if (J.ichi) ov.push(J.ichi.ten, J.ichi.kij, J.ichi.sa, J.ichi.sb);
      } else if (J.bb) ov.push(J.bb.up, J.bb.lo);
      for (let i = iL; i <= iR; i++) {
        const b = s[i];
        if (line) { if (b.c < lo) lo = b.c; if (b.c > hi) hi = b.c; }
        else { if (b.l < lo) lo = b.l; if (b.h > hi) hi = b.h; }
        // Indikatorlinien im Kursfenster zählen für die Auto-Skalierung mit (abschaltbar, ab 1.50)
        for (const a of ov) { const v = a[i]; if (v < lo && v > 0) lo = v; if (v > hi) hi = v; }
      }
      if (!isFinite(lo)) { lo = 0; hi = 1; }
      if (hi === lo) { hi += 1; lo -= 1; }
      const r = hi - lo;
      const m = this.panes[0];
      const padLo = this.ind.vol.on ? 0.2 : 0.08;
      m.log = !!this.logY && lo > 0 && (!this.yManual || this.yManual.lo > 0);
      if (m.log) {
        const L = Math.log(lo), R = Math.log(hi) - L;
        m.lo = Math.exp(L - R * padLo); m.hi = Math.exp(L + R * 1.08);
      } else {
        m.lo = lo - r * padLo;
        m.hi = hi + r * 0.08;
      }
      if (this.wv && this.wvOpt && !this.yManual) {
        const pr = this.wv.primary, ex = [];
        if (pr.zone) ex.push(pr.zone.lo, pr.zone.hi);
        if (pr.reversal) ex.push(pr.reversal.b.p);
        for (const q of ex) {
          if (m.log) { if (q > 0 && q < m.lo) m.lo = q * 0.97; if (q > m.hi) m.hi = q * 1.03; }
          else { if (q < m.lo + r * 0.0) m.lo = q - r * 0.04; if (q > m.hi) m.hi = q + r * 0.04; }
        }
      }
      if (this.yManual) { m.lo = this.yManual.lo; m.hi = this.yManual.hi; }
      for (const p of this.panes) {
        if (p.id === 'rsi' || p.id === 'stoch') { p.lo = -4; p.hi = 104; }
        if (p.id === 'atr') {
          let a = Infinity, b = -Infinity;
          const T = this.I.atr;
          if (T) for (let i = iL; i <= iR; i++) { const v = T[i]; if (v < a) a = v; if (v > b) b = v; }
          if (!isFinite(a)) { a = 0; b = 1; }
          if (b === a) b = a + Math.max(Math.abs(a) * 0.01, 1e-12);
          p.lo = a - (b - a) * 0.18; p.hi = b + (b - a) * 0.18; p.ticks = [a, b];
        }
        if (p.id === 'macd') {
          let mx = 1e-12;
          const M = this.I.macd;
          if (M) for (let i = iL; i <= iR; i++) {
            for (const a of [M.macd[i], M.signal[i], M.hist[i]]) if (!isNaN(a) && Math.abs(a) > mx) mx = Math.abs(a);
          }
          p.lo = -mx * 1.2; p.hi = mx * 1.2;
        }
      }
    }

    /* --- Zeichnen --- */
    draw() {
      const c = this.ctx;
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      c.fillStyle = THEME.bg;
      c.fillRect(0, 0, this.W, this.H);
      if (!this.data.length) { this._legend(-1); return; }
      this._layout();
      this._ensureInd();
      this._scales();
      c.font = FONT;
      this._grid();
      this._mainPane();
      for (const p of this.panes.slice(1)) this._subPane(p);
      this._capHits = [];                                  // Beschriftungen „1W-Grenze“ im Chart (Antippen → Infofenster, ab 1.48)
      this._waves();
      this._wv();
      this._patterns();
      this._drawings();
      this._axTags = [];                                   // Schilder an der Preisskala (für Antippen → Infofenster, ab 1.46)
      this._axes();
      this._wvAxis();
      this._lastTag();
      this._crosshair();
      this._legend(this.cross ? this._crossIdx() : this.data.length - 1);
    }

    _grid() {
      const c = this.ctx;
      c.strokeStyle = THEME.grid; c.lineWidth = 1;
      c.beginPath();
      const m = this.panes[0];
      for (const tk of this._yTicks(m)) {
        const y = Math.round(this.priceToY(tk.v, m)) + 0.5;
        c.moveTo(0, y); c.lineTo(this.plotW, y);
      }
      for (const t of this._timeTicks()) {
        const x = Math.round(t.x) + 0.5;
        c.moveTo(x, 0); c.lineTo(x, this.timeTop);
      }
      for (let k = 1; k < this.panes.length; k++) {
        const y = Math.round(this.panes[k].top) + 0.5;
        c.moveTo(0, y); c.lineTo(this.W, y);
      }
      c.stroke();
      c.strokeStyle = 'rgba(148,163,184,0.16)';
      c.beginPath();
      c.moveTo(this.plotW + 0.5, 0); c.lineTo(this.plotW + 0.5, this.H);
      c.moveTo(0, this.timeTop + 0.5); c.lineTo(this.W, this.timeTop + 0.5);
      c.stroke();
    }

    _timeTicks() {
      const out = [];
      if (!this.data.length) return out;
      const tL = this.idxToTime(this.iLeft()), tR = this.idxToTime(this.iRight());
      const minPx = 78;
      const secPerPx = this.tfSec / this.bw;
      const needSec = minPx * secPerPx;
      if (needSec > 1209600) {
        // Monatsabstand so wählen, dass auch der kürzeste Abstand (28 Tage je Monat) den Mindestabstand einhält
        const months = [1, 2, 3, 6, 12, 24, 60].find(mo => mo * 28 * 86400 >= needSec) || 120;
        const d = new Date(tL * 1000);
        d.setDate(1); d.setHours(0, 0, 0, 0);
        d.setMonth(d.getMonth() - (d.getMonth() % months));
        for (let k = 0; k < 400 && d.getTime() / 1000 <= tR; k++) {
          const t = d.getTime() / 1000;
          const lbl = months >= 12 ? String(d.getFullYear()) : `${MON[d.getMonth()]} '${String(d.getFullYear()).slice(2)}`;
          if (t >= tL) out.push({ x: this.timeToX(t), label: lbl });
          d.setMonth(d.getMonth() + months);
        }
        return out;
      }
      let cand = TICKS[TICKS.length - 1];
      for (const t of TICKS) if (t >= needSec) { cand = t; break; }
      const off = -new Date(((tL + tR) / 2) * 1000).getTimezoneOffset() * 60;
      for (let t = Math.ceil((tL + off) / cand) * cand - off, k = 0; t <= tR && k < 200; t += cand, k++) {
        const d = new Date(t * 1000);
        let label;
        if (cand < 86400) label = (d.getHours() === 0 && d.getMinutes() === 0) ? `${d.getDate()}${EN ? '' : '.'} ${MON[d.getMonth()]}` : `${p2(d.getHours())}:${p2(d.getMinutes())}`;
        else label = `${d.getDate()}${EN ? '' : '.'} ${MON[d.getMonth()]}`;
        out.push({ x: this.timeToX(t), label });
      }
      return out;
    }

    _clip(pane) {
      const c = this.ctx;
      c.save(); c.beginPath(); c.rect(0, pane.top, this.plotW, pane.h); c.clip();
    }

    /* to: letzter Index (für nach vorn versetzte Linien); seg: Abschnittskennung, bei Wechsel wird die Linie unterbrochen */
    _poly(arr, pane, color, w, to, seg) {
      const c = this.ctx, [iL, iR] = this.vis;
      c.strokeStyle = color; c.lineWidth = w; c.lineJoin = 'round';
      c.beginPath();
      let pen = false;
      for (let i = Math.max(0, iL - 1); i <= Math.min(arr.length - 1, to === undefined ? iR + 1 : to); i++) {
        if (seg && i && seg[i] !== seg[i - 1]) pen = false;
        if (isNaN(arr[i])) { pen = false; continue; }
        const x = this.x(i), y = this.priceToY(arr[i], pane);
        if (pen) c.lineTo(x, y); else { c.moveTo(x, y); pen = true; }
      }
      c.stroke();
    }

    _mainPane() {
      const c = this.ctx, m = this.panes[0], s = this.src, [iL, iR] = this.vis;
      const bw = this.bw;
      this._clip(m);
      // Volumen
      if (this.ind.vol.on) {
        let mv = 0;
        for (let i = iL; i <= iR; i++) if (this.data[i].v > mv) mv = this.data[i].v;
        const vh = m.h * 0.16;
        const w = Math.max(1, bw * 0.7);
        for (let i = iL; i <= iR; i++) {
          const b = this.data[i], h = mv ? b.v / mv * vh : 0;
          c.fillStyle = b.c >= b.o ? 'rgba(46,230,166,0.22)' : 'rgba(255,93,115,0.22)';
          c.fillRect(Math.round(this.x(i) - w / 2), m.top + m.h - h, Math.max(1, Math.round(w)), h);
        }
      }
      // Bollinger-Fläche
      if (this.I.bb) {
        const B = this.I.bb;
        const bc = this.ind.bb.color;
        c.fillStyle = rgba(bc, 0.08);
        c.beginPath();
        let started = false;
        for (let i = iL; i <= iR; i++) if (!isNaN(B.up[i])) { const x = this.x(i), y = this.priceToY(B.up[i], m); if (started) c.lineTo(x, y); else { c.moveTo(x, y); started = true; } }
        for (let i = iR; i >= iL; i--) if (!isNaN(B.lo[i])) c.lineTo(this.x(i), this.priceToY(B.lo[i], m));
        c.closePath(); c.fill();
        this._poly(B.up, m, rgba(bc, 0.7), 1);
        this._poly(B.lo, m, rgba(bc, 0.7), 1);
        this._poly(B.mid, m, rgba(bc, 0.45), 1);
      }
      if (this.I.ichi) this._ichimoku(m);
      // Kurs
      const t = this.type;
      if (t === 'line' || t === 'area') {
        const closes = s.map(b => b.c);
        if (t === 'area') {
          const g = c.createLinearGradient(0, m.top, 0, m.top + m.h);
          g.addColorStop(0, 'rgba(139,124,255,0.35)'); g.addColorStop(1, 'rgba(139,124,255,0)');
          c.fillStyle = g;
          c.beginPath();
          c.moveTo(this.x(iL), m.top + m.h);
          for (let i = iL; i <= iR; i++) c.lineTo(this.x(i), this.priceToY(closes[i], m));
          c.lineTo(this.x(iR), m.top + m.h);
          c.closePath(); c.fill();
        }
        this._poly(closes, m, THEME.accent, 2);
      } else {
        const w = Math.max(1, Math.round(bw * 0.72));
        for (let i = iL; i <= iR; i++) {
          const b = s[i], up = b.c >= b.o;
          const col = up ? THEME.up : THEME.down;
          const x = Math.round(this.x(i)), yo = this.priceToY(b.o, m), yc = this.priceToY(b.c, m);
          const yh = this.priceToY(b.h, m), yl = this.priceToY(b.l, m);
          c.strokeStyle = col; c.fillStyle = col; c.lineWidth = 1;
          if (t === 'bars') {
            const tick = Math.max(2, bw * 0.35);
            c.beginPath();
            c.moveTo(x + 0.5, yh); c.lineTo(x + 0.5, yl);
            c.moveTo(x - tick, yo); c.lineTo(x + 0.5, yo);
            c.moveTo(x + 0.5, yc); c.lineTo(x + tick, yc);
            c.stroke();
          } else {
            c.beginPath(); c.moveTo(x + 0.5, yh); c.lineTo(x + 0.5, yl); c.stroke();
            const top = Math.min(yo, yc), h = Math.max(1, Math.abs(yc - yo));
            if (bw < 3) { /* nur Docht */ }
            else if (up && t === 'candles') {
              // Steigende Kerzen: Rahmen mit dunkler Füllung (eigener Look)
              c.fillStyle = 'rgba(46,230,166,0.16)';
              c.fillRect(x - w / 2 + 0.5, top, w, h);
              c.strokeRect(x - w / 2 + 0.5, top + 0.5, w, Math.max(0, h - 1));
            } else c.fillRect(x - w / 2 + 0.5, top, w, h);
          }
        }
      }
      // Overlays
      if (this.I.ichi) {
        const K = this.I.ichi;
        this._poly(K.chi, m, 'rgba(163,230,53,0.7)', 1);
        this._poly(K.kij, m, '#ff5d73', 1.2);
        this._poly(K.ten, m, '#4cc9f0', 1.2);
      }
      if (this.I.vwap) this._poly(this.I.vwap.v, m, this.ind.vwap.color, this.ind.vwap.w, undefined, this.I.vwap.seg);
      for (const x of this.I.ma) this._poly(x.a, m, x.m.color, x.m.w);
      // letzter Kurs
      const lb = s[s.length - 1];
      const ly = this.priceToY(lb.c, m);
      if (ly >= m.top && ly <= m.top + m.h) {
        c.setLineDash([3, 3]);
        c.strokeStyle = lb.c >= lb.o ? THEME.up : THEME.down;
        c.globalAlpha = 0.7; c.lineWidth = 1;
        c.beginPath(); c.moveTo(0, Math.round(ly) + 0.5); c.lineTo(this.plotW, Math.round(ly) + 0.5); c.stroke();
        c.setLineDash([]); c.globalAlpha = 1;
      }
      c.restore();
    }

    /* Ichimoku-Wolke (zwischen Senkou A und B, nach vorn versetzt) */
    _ichimoku(m) {
      const c = this.ctx, K = this.I.ichi, iL = this.vis[0];
      const end = Math.min(K.sa.length - 1, Math.ceil(this.iRight()) + 1);
      const ok = i => !isNaN(K.sa[i]) && !isNaN(K.sb[i]);
      let i = Math.max(0, iL - 1);
      while (i <= end) {
        if (!ok(i)) { i++; continue; }
        const up = K.sa[i] >= K.sb[i];
        let j = i;
        while (j + 1 <= end && ok(j + 1) && (K.sa[j + 1] >= K.sb[j + 1]) === up) j++;
        const e = (j + 1 <= end && ok(j + 1)) ? j + 1 : j;      // bis zum Kreuzungspunkt weiterzeichnen (keine Lücke)
        if (e > i) {
          c.fillStyle = up ? 'rgba(46,230,166,0.10)' : 'rgba(255,93,115,0.10)';
          c.beginPath();
          for (let k = i; k <= e; k++) { const x = this.x(k), y = this.priceToY(K.sa[k], m); if (k === i) c.moveTo(x, y); else c.lineTo(x, y); }
          for (let k = e; k >= i; k--) c.lineTo(this.x(k), this.priceToY(K.sb[k], m));
          c.closePath(); c.fill();
        }
        i = j + 1;
      }
      this._poly(K.sa, m, 'rgba(46,230,166,0.55)', 1, end);
      this._poly(K.sb, m, 'rgba(255,93,115,0.55)', 1, end);
    }

    _subPane(p) {
      const c = this.ctx, [iL, iR] = this.vis;
      this._clip(p);
      if (p.id === 'rsi') {
        const R = this.I.rsi;
        c.fillStyle = 'rgba(139,124,255,0.06)';
        c.fillRect(0, this.priceToY(70, p), this.plotW, this.priceToY(30, p) - this.priceToY(70, p));
        c.setLineDash([3, 4]); c.strokeStyle = 'rgba(148,163,184,0.35)'; c.lineWidth = 1;
        c.beginPath();
        for (const v of [30, 70]) { const y = Math.round(this.priceToY(v, p)) + 0.5; c.moveTo(0, y); c.lineTo(this.plotW, y); }
        c.stroke(); c.setLineDash([]);
        if (R) this._poly(R, p, this.ind.rsi.color, 1.4);
      } else if (p.id === 'stoch') {
        const T = this.I.stoch;
        c.fillStyle = 'rgba(139,124,255,0.06)';
        c.fillRect(0, this.priceToY(80, p), this.plotW, this.priceToY(20, p) - this.priceToY(80, p));
        c.setLineDash([3, 4]); c.strokeStyle = 'rgba(148,163,184,0.35)'; c.lineWidth = 1;
        c.beginPath();
        for (const v of [20, 80]) { const y = Math.round(this.priceToY(v, p)) + 0.5; c.moveTo(0, y); c.lineTo(this.plotW, y); }
        c.stroke(); c.setLineDash([]);
        if (T) { this._poly(T.d, p, THEME.amber, 1.2); this._poly(T.k, p, THEME.cyan, 1.4); }
      } else if (p.id === 'atr') {
        if (this.I.atr) this._poly(this.I.atr, p, this.ind.atr.color, 1.4);
      } else if (p.id === 'macd') {
        const M = this.I.macd;
        const y0 = Math.round(this.priceToY(0, p)) + 0.5;
        c.strokeStyle = 'rgba(148,163,184,0.25)'; c.lineWidth = 1;
        c.beginPath(); c.moveTo(0, y0); c.lineTo(this.plotW, y0); c.stroke();
        if (M) {
          const w = Math.max(1, Math.round(this.bw * 0.6));
          for (let i = iL; i <= iR; i++) {
            const h = M.hist[i];
            if (isNaN(h)) continue;
            c.fillStyle = h >= 0 ? 'rgba(46,230,166,0.55)' : 'rgba(255,93,115,0.55)';
            const y = this.priceToY(h, p);
            c.fillRect(Math.round(this.x(i) - w / 2), Math.min(y, y0), w, Math.max(1, Math.abs(y - y0)));
          }
          this._poly(M.macd, p, THEME.cyan, 1.3);
          this._poly(M.signal, p, THEME.amber, 1.3);
        }
      }
      c.restore();
    }

    _tag(x, y, text, bg, fg, align) {
      const c = this.ctx;
      const w = Math.ceil(c.measureText(text).width) + 10, h = 17;
      let x0 = align === 'center' ? x - w / 2 : x;
      c.fillStyle = bg;
      c.beginPath();
      if (c.roundRect) c.roundRect(x0, y - h / 2, w, h, 4); else c.rect(x0, y - h / 2, w, h);
      c.fill();
      c.fillStyle = fg; c.textBaseline = 'middle'; c.textAlign = 'left';
      c.fillText(text, x0 + 5, y + 0.5);
      return w;
    }

    _axes() {
      const c = this.ctx, m = this.panes[0];
      c.fillStyle = THEME.bg;
      c.fillRect(this.plotW + 1, 0, this.axisW, this.H);
      c.fillRect(0, this.timeTop + 1, this.W, this.timeH);
      c.fillStyle = THEME.axis; c.textBaseline = 'middle'; c.textAlign = 'left';
      // Preis
      const occ = [];
      const lt = this._lastTagBox(); if (lt) occ.push(lt);
      if (this.wv && this.wvOpt && this.wvOpt.levels) for (const lv of this.wv.levels) { const y = this.priceToY(lv.p, m); occ.push({ y1: y - 9, y2: y + 9 }); }
      for (const d of this.drawings) if (d.type === 'hline') { const y = this.priceToY(d.a.p, m); occ.push({ y1: y - 9, y2: y + 9 }); }
      if (this.wv && this.wv.ctx && this.wv.ctx.zone && this.wvOpt && this.wvOpt.ctx && this._ctxOn(false)) for (const v of [this.wv.ctx.zone.lo, this.wv.ctx.zone.hi]) { const y = this.priceToY(v, m); occ.push({ y1: y - 9, y2: y + 9 }); }
      if (this.wv && this.wv.ctxUp && this.wv.ctxUp.zone && this.wvOpt && this.wvOpt.ctx && this._ctxOn(true)) for (const v of [this.wv.ctxUp.zone.lo, this.wv.ctxUp.zone.hi]) { const y = this.priceToY(v, m); occ.push({ y1: y - 9, y2: y + 9 }); }
      for (const tk of this._yTicks(m)) {
        const v = tk.v;                                         // kein „-0“ durch Rundung (ab 1.41)
        if (v < 0) continue;                                    // keine negativen Kurse auf der Preisachse
        const y = this.priceToY(v, m);
        if (y < 8 || y > m.h - 6) continue;
        if (occ.some(o => y + 6 > o.y1 && y - 6 < o.y2)) continue;
        c.fillText(fmt(v, tk.dec), this.plotW + 8, y);
      }
      for (const p of this.panes.slice(1)) {
        const vals = p.id === 'rsi' ? [30, 70] : p.id === 'stoch' ? [20, 80] : [];
        for (const v of vals) c.fillText(String(v), this.plotW + 8, this.priceToY(v, p));
        if (p.id === 'atr' && p.ticks) for (const v of p.ticks) c.fillText(fmt(v, this.dec), this.plotW + 8, this.priceToY(v, p));
        // Name des Unterfensters oben links
        c.fillStyle = 'rgba(123,133,152,0.75)';
        c.fillText(p.id === 'rsi' ? 'RSI' : p.id === 'macd' ? 'MACD' : p.id === 'stoch' ? 'Stoch' : 'ATR', 6, p.top + 9);
        c.fillStyle = THEME.axis;
      }
      // Zeit
      c.textAlign = 'center';
      for (const t of this._timeTicks()) {
        if (t.x < 14 || t.x > this.plotW - 14) continue;
        c.fillText(t.label, t.x, this.timeTop + this.timeH / 2 + 1);
      }
      // Preis-Labels waagerechter Linien
      for (const d of this.drawings) {
        if (d.type !== 'hline') continue;
        const y = this.priceToY(d.a.p, m);
        if (y < m.top || y > m.top + m.h) continue;
        c.textAlign = 'left';
        this._tag(this.plotW + 1, y, fmt(d.a.p, this.dec), d.id === this.selId ? '#ffd27d' : THEME.amber, '#1a1205');
        this._axTags.push({ y1: y - 9, y2: y + 9, info: { src: 'hline', p: d.a.p, id: d.id, label: d.label || d.text || '' } });
      }
    }

    /* Schild des letzten Kurses (mit Countdown); wird nach allen anderen Achsenschildern gezeichnet, damit es nie verdeckt wird */
    _lastTag() {
      const c = this.ctx, m = this.panes[0];
      if (!this.data.length) return;
      const s = this.data, lb = s[s.length - 1];
      const ly = this.priceToY(this.src[this.src.length - 1].c, m);
      if (ly >= 10 && ly <= m.h - 10) {
        const col = lb.c >= lb.o ? THEME.up : THEME.down;
        const rem = this.tfSec - (Math.floor(Date.now() / 1000) - lb.t);
        let cd = '';
        if (rem > 0 && rem <= this.tfSec) {
          const h = Math.floor(rem / 3600), mi = Math.floor(rem % 3600 / 60), se = rem % 60;
          cd = h ? `${h}:${p2(mi)}:${p2(se)}` : `${p2(mi)}:${p2(se)}`;
        }
        c.textAlign = 'left';
        const txt = fmt(lb.c, this.dec);
        c.fillStyle = col;
        c.beginPath(); c.rect(this.plotW + 1, ly - (cd ? 15 : 9), this.axisW - 1, cd ? 30 : 18); c.fill();
        c.fillStyle = '#04120d'; c.font = 'bold 11px ' + FONT.split('px ')[1];
        c.fillText(txt, this.plotW + 6, ly - (cd ? 5 : 0));
        if (cd) { c.font = FONT; c.fillText(cd, this.plotW + 6, ly + 8); }
        c.font = FONT;
      }
    }
    /* senkrechter Bereich des Kursschilds (für Kollisionsprüfung) */
    _lastTagBox() {
      const m = this.panes[0], s = this.data; if (!s.length) return null;
      const lb = s[s.length - 1], ly = this.priceToY(this.src[this.src.length - 1].c, m);
      const rem = this.tfSec - (Math.floor(Date.now() / 1000) - lb.t), cd = rem > 0 && rem <= this.tfSec;
      return { y1: ly - (cd ? 15 : 9), y2: ly + (cd ? 15 : 9) };
    }
    /* liegt der Punkt auf dem (sichtbaren) Kursschild? */
    _hitLastTag(p) {
      const m = this.panes[0]; if (!m || !this.data.length || p.x <= this.plotW) return false;
      const ly = this.priceToY(this.src[this.src.length - 1].c, m);
      if (ly < 10 || ly > m.h - 10) return false;
      const b = this._lastTagBox();
      return !!b && p.y >= b.y1 - 6 && p.y <= b.y2 + 6;
    }
    /* Schild einer Marke an der Preisskala unter dem Punkt (Ungültigkeit, Schlüsselmarke, 1W-Ziel, eigene Linie)? */
    _hitAxisTag(p) {
      if (!this._axTags || !this._axTags.length || p.x <= this.plotW) return null;
      let best = null, bd = Infinity;
      for (const t of this._axTags) {
        if (p.y < t.y1 - 4 || p.y > t.y2 + 4) continue;
        const dd = Math.abs(p.y - (t.y1 + t.y2) / 2);
        if (dd < bd) { bd = dd; best = t.info; }
      }
      return best;
    }
    /* Beschriftung „1W-Grenze“ im Chartbereich unter dem Punkt? (ab 1.48) */
    _hitCapLabel(p) {
      if (!this._capHits || !this._capHits.length || p.x > this.plotW) return null;
      for (const b of this._capHits) if (p.x >= b.x1 && p.x <= b.x2 && p.y >= b.y1 && p.y <= b.y2) return b.info;
      return null;
    }
    /* Angaben zum Kursschild (für das Infofenster) */
    lastTagInfo() {
      if (!this.data.length) return null;
      // lb = angezeigte Kerze (bei Heikin Ashi geglättet), raw = echte Kerze. Bis 1.51 vertauscht: Das Fenster zum
      // Kursschild bekam bei Heikin Ashi den geglätteten statt des echten Kurses.
      const lb = this.src[this.src.length - 1], raw = this.data[this.data.length - 1];
      const now = Math.floor(Date.now() / 1000);
      const rem = this.tfSec - (now - lb.t);
      return {
        price: raw.c, open: raw.o, shown: lb.c, up: lb.c >= lb.o, start: lb.t, tfSec: this.tfSec,
        end: lb.t + this.tfSec, rem: rem > 0 && rem <= this.tfSec ? rem : 0, dec: this.dec, type: this.type
      };
    }

    _crossIdx() {
      return Math.max(0, Math.min(this.data.length - 1, Math.round(this.idxAt(this.cross.x))));
    }
    _crosshair() {
      if (!this.cross) return;
      const c = this.ctx, { x, y } = this.cross;
      if (x < 0 || x > this.plotW) return;
      const i = this._crossIdx();
      const cx = Math.round(this.x(i)) + 0.5;
      c.save();
      c.strokeStyle = THEME.cross; c.lineWidth = 1; c.setLineDash([4, 4]);
      c.beginPath();
      c.moveTo(cx, 0); c.lineTo(cx, this.timeTop);
      const pane = this.paneAt(y);
      if (pane) { c.moveTo(0, Math.round(y) + 0.5); c.lineTo(this.plotW, Math.round(y) + 0.5); }
      c.stroke(); c.setLineDash([]);
      c.restore();
      if (pane) {
        const v = this.yToPrice(y, pane);
        c.textAlign = 'left';
        this._tag(this.plotW + 1, y, pane.id === 'main' || pane.id === 'atr' ? fmt(v, this.dec) : fmt(v, 2), THEME.tag, THEME.text);
      }
      const label = fmtTime(this.data[i].t, this.tfSec);
      c.font = FONT;
      const w = c.measureText(label).width + 12;
      const lx = Math.max(w / 2, Math.min(this.plotW - w / 2, cx));
      this._tag(lx, this.timeTop + this.timeH / 2 + 1, label, THEME.tag, THEME.text, 'center');
    }

    _legend(i) {
      if (!this.cb.onLegend) return;
      if (i < 0 || !this.data.length) { this.cb.onLegend(null); return; }
      const b = this.data[i], prev = this.data[i - 1];
      const chg = prev ? (b.c - prev.c) / prev.c * 100 : 0;
      const vals = [];
      const I = this.I, g = this.ind, f = (a, d) => (a && !isNaN(a[i])) ? fmt(a[i], d === undefined ? this.dec : d) : '–';
      const sn = k => k && k !== 'c' ? ' ' + SRC_NAMES[k] : '';
      const md = Math.max(3, Math.min(8, this.dec + 1));      // MACD-Werte: eine Stelle mehr als der Kurs
      for (const x of I.ma || []) vals.push({ name: `${x.m.type.toUpperCase()} ${x.m.n}${sn(x.m.src)}`, color: x.m.color, text: f(x.a) });
      if (g.bb.on) vals.push({ name: `BB ${g.bb.n}/${fmt(g.bb.k, g.bb.k % 1 ? 1 : 0)}${sn(g.bb.src)}`, color: g.bb.color, text: I.bb ? `${f(I.bb.up)} / ${f(I.bb.lo)}` : '–' });
      if (g.vwap.on) vals.push({ name: 'VWAP ' + ({ d: (EN ? 'Day' : 'Tag'), w: (EN ? 'Week' : 'Woche'), m: (EN ? 'Month' : 'Monat'), y: (EN ? 'Year' : 'Jahr') })[this._vwapMode()], color: g.vwap.color, text: I.vwap ? f(I.vwap.v) : '–' });
      if (g.ichi.on) vals.push({ name: `Ichimoku ${g.ichi.a}/${g.ichi.b}/${g.ichi.c}`, color: THEME.cyan, text: I.ichi ? `${f(I.ichi.ten)} · ${f(I.ichi.kij)}` : '–' });
      if (g.rsi.on) vals.push({ name: `RSI ${g.rsi.n}${sn(g.rsi.src)}`, color: g.rsi.color, text: f(I.rsi, 1) });
      if (g.macd.on) vals.push({ name: `MACD ${g.macd.f}/${g.macd.s}/${g.macd.sig}${sn(g.macd.src)}`, color: THEME.cyan, text: I.macd ? `${f(I.macd.macd, md)} · ${f(I.macd.signal, md)} · ${f(I.macd.hist, md)}` : '–' });
      if (g.stoch.on) vals.push({ name: `Stoch ${g.stoch.n}/${g.stoch.s}/${g.stoch.d}`, color: THEME.cyan, text: I.stoch ? `${f(I.stoch.k, 1)} · ${f(I.stoch.d, 1)}` : '–' });
      if (g.atr.on) vals.push({ name: `ATR ${g.atr.n}`, color: g.atr.color, text: f(I.atr) });
      this.cb.onLegend({
        o: fmt(b.o, this.dec), h: fmt(b.h, this.dec), l: fmt(b.l, this.dec), c: fmt(b.c, this.dec),
        chg: (chg >= 0 ? '+' : '') + fmt(chg, 2) + ' %', up: chg >= 0, vals
      });
    }

    /* --- Elliott-Wellen-Overlay --- */
    setWaves(w) { this.waves = w || null; this.dirty = true; }
    /* Ansicht so wählen, dass die ganze Wellenzählung sichtbar ist */
    fitWaves() {
      const w = this.waves;
      if (!w || !w.pts || !w.pts.length || !this.data.length) return;
      this._layout();
      const i0 = this.timeToIdx(w.pts[0].t);
      const span = (this.data.length - 1 + 8) - (i0 - 4);
      this.bw = Math.max(0.35, Math.min(60, this.plotW / span));
      this.rightOff = 8;
      this._viewChanged(); this.dirty = true;
    }
    _waves() {
      const w = this.waves;
      if (!w || !w.pts || w.pts.length < 2 || !this.data.length) return;
      const c = this.ctx, m = this.panes[0], pts = w.pts;
      const WAVE = '#c9b8ff';
      const X = pts.map(p => this.timeToX(p.t)), Y = pts.map(p => this.priceToY(p.p, m));
      const xLast = X[X.length - 1];
      this._clip(m);
      c.font = '10px ' + FONT.split('px ')[1];
      c.textBaseline = 'bottom'; c.textAlign = 'right';
      // Invalidierung
      if (w.invalid) {
        const y = Math.round(this.priceToY(w.invalid.p, m)) + 0.5;
        c.strokeStyle = 'rgba(255,93,115,0.75)'; c.lineWidth = 1; c.setLineDash([2, 4]);
        c.beginPath(); c.moveTo(Math.max(0, Math.min(X[0], xLast)), y); c.lineTo(this.plotW, y); c.stroke();
        c.fillStyle = THEME.down;
        c.fillText((EN ? 'Invalid ' : 'Ungültig ') + fmt(w.invalid.p, this.dec), this.plotW - 4, y - 2);
      }
      // Ziele
      for (const t of (w.targets || [])) {
        const y = Math.round(this.priceToY(t.p, m)) + 0.5;
        c.strokeStyle = 'rgba(76,201,240,0.7)'; c.lineWidth = 1; c.setLineDash([6, 4]);
        c.beginPath(); c.moveTo(Math.max(0, xLast), y); c.lineTo(this.plotW, y); c.stroke();
        c.fillStyle = THEME.cyan;
        c.fillText(t.label + '  ' + fmt(t.p, this.dec), this.plotW - 4, y - 2);
      }
      // Wellenlinie
      c.lineWidth = 2; c.lineJoin = 'round';
      for (let i = 1; i < pts.length; i++) {
        c.strokeStyle = WAVE;
        c.setLineDash(pts[i].tentative ? [5, 4] : []);
        c.beginPath(); c.moveTo(X[i - 1], Y[i - 1]); c.lineTo(X[i], Y[i]); c.stroke();
      }
      c.setLineDash([]);
      c.restore();
      // Beschriftungen (außerhalb des Clips, damit sie nicht abgeschnitten werden)
      c.font = FONT;
      for (let i = 0; i < pts.length; i++) {
        if (X[i] < 4 || X[i] > this.plotW - 4 || Y[i] < m.top || Y[i] > m.top + m.h) continue;
        const above = pts[i].type === 'H';
        this._tag(X[i], Y[i] + (above ? -14 : 14), pts[i].label, pts[i].tentative ? 'rgba(36,29,69,0.7)' : '#241d45', WAVE, 'center');
      }
    }

    /* --- Elliott v2: Mehrgrad-Overlay (Szenarien, Zielzonen, Marken, Kanal) --- */
    setWaves2(r, opt) { this.wv = r && r.ok && !r.none ? r : null; this.wvOpt = Object.assign({ deg: [true, true, true, true], scen: 'both', levels: true, channel: true }, opt || {}); this.dirty = true; }
    fitWaves2() {
      const r = this.wv; if (!r || !this.data.length) return;
      this._layout();
      let t0 = Infinity, t1 = -Infinity;
      for (const g of r.lines.slice(r.gp).concat([])) for (const it of g) for (const q of it) { t0 = Math.min(t0, q.t); }
      const pr = r.primary; (pr.path || []).forEach(q => { t1 = Math.max(t1, q.t); });
      if (pr.reversal) t1 = Math.max(t1, pr.reversal.b.t);
      if (!isFinite(t0)) t0 = this.data[Math.max(0, this.data.length - 200)].t;
      const i0 = this.timeToIdx(t0), i1 = Math.max(this.data.length - 1, isFinite(t1) ? this.timeToIdx(t1) : 0);
      const span = (i1 + 6) - (i0 - 4);
      this.bw = Math.max(0.35, Math.min(60, this.plotW / span));
      this.rightOff = Math.max(8, i1 - (this.data.length - 1) + 5);
      this.yManual = null;
      this._viewChanged(); this.dirty = true;
    }
    _arrow(c, x1, y1, x2, y2, col, w, dash) {
      c.strokeStyle = col; c.fillStyle = col; c.lineWidth = w; c.setLineDash(dash || []);
      c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); c.setLineDash([]);
      const a = Math.atan2(y2 - y1, x2 - x1), h = 9 + w;
      c.beginPath(); c.moveTo(x2, y2);
      c.lineTo(x2 - h * Math.cos(a - 0.4), y2 - h * Math.sin(a - 0.4));
      c.lineTo(x2 - h * Math.cos(a + 0.4), y2 - h * Math.sin(a + 0.4)); c.closePath(); c.fill();
    }
    /* Labels des Szenario-Pfades neben die Linie setzen: Kandidaten rund um den Wendepunkt, gewählt wird die erste
       Position, deren Box keinen Pfadabschnitt schneidet (bevorzugt außen am Knick bzw. unter Tiefs / über Hochs). */
    _pathLabels(c, P, X, Y, col, extra, avoid) {
      const m = this.panes[0], out = [], busy = (avoid || []).slice();   // busy: bereits belegte Textflächen (Zielzone, Rücklaufmarken)
      const segs = (extra || []).slice();
      for (let i = 1; i < P.length; i++) segs.push([X(P[i - 1].t), Y(P[i - 1].p), X(P[i].t), Y(P[i].p)]);
      const segHit = (b, s) => {                                 // Liang-Barsky: schneidet Strecke s das Rechteck b?
        let t0 = 0, t1 = 1; const dx = s[2] - s[0], dy = s[3] - s[1];
        const chk = (pp, q) => { if (pp === 0) return q >= 0; const r = q / pp; if (pp < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; } return true; };
        return chk(-dx, s[0] - b.x1) && chk(dx, b.x2 - s[0]) && chk(-dy, s[1] - b.y1) && chk(dy, b.y2 - s[1]);
      };
      c.font = 'bold 11px ' + FONT.split('px ')[1]; c.textAlign = 'center'; c.textBaseline = 'middle';
      for (let i = 1; i < P.length; i++) {
        const parts = labelParts(P[i], col);
        if (!parts.length) continue;
        const px = X(P[i].t), py = Y(P[i].p);
        if (px < -40 || px > this.plotW + 40 || py < m.top - 20 || py > m.top + m.h + 20) continue;
        const GAP = 5, pw = parts.map(x => c.measureText(x.t).width);
        const w = pw.reduce((a, b) => a + b, 0) + GAP * (parts.length - 1) + 8, h = 16;
        // Richtung „außen“: Gegenrichtung der Summe der Einheitsvektoren zu den Nachbarpunkten
        const unit = (dx, dy) => { const l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; };
        const a = unit(X(P[i - 1].t) - px, Y(P[i - 1].p) - py);
        const b = i + 1 < P.length ? unit(X(P[i + 1].t) - px, Y(P[i + 1].p) - py) : [-a[0], -a[1]];
        let ox = -(a[0] + b[0]), oy = -(a[1] + b[1]);
        const low = (i + 1 < P.length ? P[i + 1].p > P[i].p : P[i].p < P[i - 1].p) && P[i].p <= P[i - 1].p;
        if (Math.hypot(ox, oy) < 0.35) { ox = -(a[1]); oy = a[0]; if ((oy > 0) !== low) { ox = -ox; oy = -oy; } }   // fast gerade: senkrecht, Seite nach Hoch/Tief
        const base = Math.atan2(oy, ox), cand = [];
        for (const d of [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2.2, -2.2, Math.PI]) cand.push(base + d);
        let box = null;
        for (const rad of [14, 22, 32, 46, 62]) {
          for (const ang of cand) {
            const cx = px + Math.cos(ang) * (rad + w / 2 - 4), cy = py + Math.sin(ang) * (rad + h / 2 - 2);
            const bb = { x1: cx - w / 2, x2: cx + w / 2, y1: cy - h / 2, y2: cy + h / 2, ty: cy, cx };
            if (bb.x1 < 2 || bb.x2 > this.plotW - 2 || bb.y1 < m.top + 2 || bb.y2 > m.top + m.h - 2) continue;
            if (segs.some(s => segHit(bb, s)) || busy.some(q => bb.x1 < q.x2 && bb.x2 > q.x1 && bb.y1 < q.y2 && bb.y2 > q.y1) || out.some(q => bb.x1 < q.x2 && bb.x2 > q.x1 && bb.y1 < q.y2 && bb.y2 > q.y1)) continue;
            box = bb; break;
          }
          if (box) break;
        }
        if (!box) {                                              // zweiter Durchgang: Linie kreuzen ist besser als Text verdecken (ab 1.41)
          const hitBox = bb => busy.concat(out).some(q => bb.x1 < q.x2 && bb.x2 > q.x1 && bb.y1 < q.y2 && bb.y2 > q.y1);
          for (const rad of [14, 22, 32, 46, 62]) {
            for (const ang of cand) {
              const cx = px + Math.cos(ang) * (rad + w / 2 - 4), cy = py + Math.sin(ang) * (rad + h / 2 - 2);
              const bb = { x1: cx - w / 2, x2: cx + w / 2, y1: cy - h / 2, y2: cy + h / 2, ty: cy, cx };
              if (bb.x1 < 2 || bb.x2 > this.plotW - 2 || bb.y1 < m.top + 2 || bb.y2 > m.top + m.h - 2 || hitBox(bb)) continue;
              box = bb; break;
            }
            if (box) break;
          }
        }
        if (!box) {                                              // Notlösung: an der Außenseite, notfalls über der Linie
          const cx = Math.max(2 + w / 2, Math.min(this.plotW - 2 - w / 2, px + Math.cos(base) * (14 + w / 2)));
          const cy = py + Math.sin(base) * (14 + h / 2);
          box = { x1: cx - w / 2, x2: cx + w / 2, y1: cy - h / 2, y2: cy + h / 2, ty: cy, cx };
        }
        out.push(box);
        c.fillStyle = 'rgba(11,15,23,0.8)';
        c.beginPath(); if (c.roundRect) c.roundRect(box.x1, box.y1, w, h, 4); else c.rect(box.x1, box.y1, w, h); c.fill();
        // Teile nebeneinander, jeder in seiner Gradfarbe
        let tx = box.x1 + 4;
        parts.forEach((x, k) => { c.fillStyle = x.c; c.fillText(x.t, tx + pw[k] / 2, box.ty + 0.5); tx += pw[k] + GAP; });
      }
      return out;
    }
    /* Lage der Zielzonen: verankert an EINEM Zeitpunkt – dort, wo der Szenario-Pfad die Zone erreicht (Wendepunkt [v] /
       Beginn des Umkehrpfeils). Die Breite ist fest in Pixeln: Beim Verschieben wandert die Box mit dem Chart,
       beim Zoomen bleibt ihre Länge gleich (nur der Mittelpunkt folgt dem Zeitpunkt). Rückgabe: [xLinks, xRechts]. */
    _zoneX(zone) {
      const d = this.data, tLast = d[d.length - 1].t, dt = d.length > 1 ? d[d.length - 1].t - d[d.length - 2].t : 60;
      const pr = this.wv && this.wv.primary;
      let tc = null;
      if (pr && pr.reversal) tc = pr.reversal.a.t;
      else if (pr && zone) {
        const lo = Math.min(zone.lo, zone.hi), hi = Math.max(zone.lo, zone.hi), tol = (hi - lo) * 0.25 + 1e-12;
        for (const q of pr.path || []) if (q.t > tLast && q.p >= lo - tol && q.p <= hi + tol) tc = Math.max(tc === null ? -Infinity : tc, q.t);
      }
      if (tc === null || tc <= tLast) tc = tLast + 20 * dt;
      const xc = this.timeToX(tc), HALF = 70;
      return [xc - HALF, xc + HALF];
    }
    _wv() {
      const r = this.wv; if (!r) return;
      const o = this.wvOpt, c = this.ctx, m = this.panes[0], DC = ['#9aa7c0', '#f472b6', '#ffd23f', '#4cc9f0'];
      const X = t => this.timeToX(t), Y = p => this.priceToY(p, m);
      const f = p => fmt(p, this.dec);
      const rgba = (hex, a) => { const v = parseInt(hex.slice(1), 16); return `rgba(${v >> 16},${(v >> 8) & 255},${v & 255},${a})`; };
      const pr = r.primary, alt = r.alt, down = pr.dir > 0 ? false : true;
      const endDown = pr.path.length > 1 && pr.path[pr.path.length - 1].p < pr.path[0].p;
      const mainCol = endDown ? THEME.down : THEME.up, revCol = endDown ? THEME.up : THEME.down;
      this._clip(m);
      c.lineJoin = 'round';
      c.font = '10px ' + FONT.split('px ')[1]; c.textBaseline = 'bottom';
      // Kanal
      if (o.channel && r.channel) {
        const ch = r.channel, col = ch.status === 'intakt' ? '#f472b6' : ch.status === 'bearish' ? THEME.down : THEME.up;
        c.strokeStyle = rgba(col, 0.9); c.lineWidth = 1.5;
        for (const L of [ch.upper, ch.lower]) { c.beginPath(); c.moveTo(X(L.a.t), Y(L.a.p)); c.lineTo(X(L.b.t), Y(L.b.p)); c.stroke(); }
      }
      // Schlüsselmarken
      if (o.levels) for (const lv of r.levels) {
        const y = Math.round(Y(lv.p)) + 0.5;
        c.strokeStyle = lv.kind === 'up' ? 'rgba(46,230,166,0.8)' : 'rgba(255,93,115,0.85)'; c.lineWidth = 1;
        c.setLineDash(lv.kind === 'inv' ? [2, 4] : []);
        c.beginPath(); c.moveTo(0, y); c.lineTo(this.plotW, y); c.stroke();
      }
      c.setLineDash([]);
      // Gegenbewegungs-Zonen (Regelanlaufzone) als Box: Alternativszenario bzw. Primärszenario, wenn die Gegenbewegung zuerst erwartet wird
      const boxes = [], textBoxes = [];                       // textBoxes: belegte Textflächen (Wellenmarken weichen ihnen aus, ab 1.41)
      if (alt && (o.scen === 'both' || o.scen === 'alt')) boxes.push(...(alt.boxes || []));
      if (o.scen === 'both' || o.scen === 'primary') boxes.push(...(pr.boxes || []));
      for (const b of boxes) {
        // Zielbereiche (hellblau) nie über den Kursverlauf legen: sie beginnen frühestens rechts der letzten Kerze
        // (zukünftiger Bereich) und sind mindestens 30 Kerzen breit
        const tLast = bars0(this), t0 = Math.max(b.t0, tLast), dt = this.data.length > 1 ? this.data[this.data.length - 1].t - this.data[this.data.length - 2].t : 60;
        // Box bis zu dem Punkt ziehen, an dem ein gezeichneter Szenario-Pfad (gestrichelt bzw. durchgezogen) die Zone
        // erreicht – sonst endet die Box vor der Wendemarke des Pfades und liegt optisch daneben
        const bp = b.levels.map(l => l.p), blo = Math.min(...bp), bhi = Math.max(...bp), tolB = (bhi - blo) * 0.25 + 1e-12;
        let tHit = -Infinity;
        for (const P of [alt && (o.scen === 'both' || o.scen === 'alt') && !alt.reached ? alt.path : null, (o.scen === 'both' || o.scen === 'primary') ? pr.path : null]) {
          if (P) for (const q of P) if (q.t > tLast && q.p >= blo - tolB && q.p <= bhi + tolB) tHit = Math.max(tHit, q.t);
        }
        const t1 = Math.max(b.t1, t0 + 30 * dt, isFinite(tHit) ? tHit + 6 * dt : -Infinity);
        const x0 = X(t0) + 6, x1 = X(t1), ys = b.levels.map(l => Y(l.p));
        c.fillStyle = 'rgba(76,201,240,0.10)';
        c.fillRect(x0, Math.min(...ys), x1 - x0, Math.max(...ys) - Math.min(...ys));
        b.levels.forEach((l, i) => {
          c.strokeStyle = 'rgba(76,201,240,0.55)'; c.lineWidth = 1;
          c.beginPath(); c.moveTo(x0, ys[i]); c.lineTo(x1, ys[i]); c.stroke();
        });
        // Beschriftungen von oben nach unten ohne Überlappung (ab 1.41): liegen Marken dicht beieinander, rutscht der
        // nächste Text eine Zeile tiefer statt über den vorherigen; Hintergrund für Lesbarkeit
        c.textAlign = 'left'; c.textBaseline = 'bottom';
        let lastB = -1e9;
        for (const i of b.levels.map((_, k) => k).sort((p1, p2) => ys[p1] - ys[p2])) {
          const l = b.levels[i], tw = c.measureText(l.label).width;
          const ty = Math.max(ys[i] - 2, lastB + 12);
          if (ty > m.top + m.h - 2) continue;
          lastB = ty;
          const tx = Math.max(2, Math.min(x0 + 4, this.plotW - 4 - tw));
          c.fillStyle = rgba(THEME.bg, 0.7); c.fillRect(tx - 2, ty - 11, tw + 4, 12);
          c.fillStyle = '#4cc9f0'; c.fillText(l.label, tx, ty);
          textBoxes.push({ x1: tx - 2, x2: tx + tw + 2, y1: ty - 11, y2: ty + 1 });
        }
      }
      // Zielzone des Primärszenarios
      if (pr.zone && (o.scen === 'both' || o.scen === 'primary')) {
        // Zone am Wendepunkt [v] verankert, feste Breite in Pixeln (siehe _zoneX)
        const z = pr.zone, [xl, xr] = this._zoneX(z), y1 = Y(z.hi), y2 = Y(z.lo);
        c.fillStyle = rgba(mainCol, 0.12);
        c.fillRect(xl, Math.min(y1, y2) - 3, xr - xl, Math.abs(y2 - y1) + 6);
        c.textAlign = 'left';
        let lastTy = -1e9;
        for (const l of z.levels.slice().sort((p1, p2) => p2.p - p1.p)) {     // von oben nach unten, Texte ohne Überlappung
          const y = Math.round(Y(l.p)) + 0.5;
          c.strokeStyle = rgba(mainCol, 0.7); c.lineWidth = 1;
          c.beginPath(); c.moveTo(xl, y); c.lineTo(xr, y); c.stroke();
          const ty = Math.max(y + 4, lastTy + 12);
          if (ty > m.top + m.h - 2) continue;
          lastTy = ty;
          // Text rechts neben der Box, fest mit ihr verbunden (scrollt mit). Reicht der Platz bis zur Preisachse nicht,
          // steht er links neben der Box; passt auch das nicht, wird er in den sichtbaren Bereich geschoben (mit Hintergrund).
          const txt = l.label + ' (' + f(l.p) + ')', tw = c.measureText(txt).width;
          let tx = xr + 6;
          if (tx + tw > this.plotW - 4) tx = xl - 6 - tw >= 4 ? xl - 6 - tw : Math.max(4, this.plotW - 4 - tw);
          c.fillStyle = rgba(THEME.bg, 0.7); c.fillRect(tx - 2, ty - 11, tw + 4, 12);
          c.fillStyle = mainCol; c.fillText(txt, tx, ty);
          textBoxes.push({ x1: tx - 2, x2: tx + tw + 2, y1: ty - 11, y2: ty + 1 });
        }
      }
      // Wellenlinien je Grad (fein → grob)
      for (let g = 0; g <= 3; g++) {
        if (!o.deg[g]) continue;
        c.strokeStyle = rgba(DC[g], g === r.gp ? 0.95 : 0.55); c.lineWidth = 1 + g * 0.4;
        for (const it of r.lines[g]) {
          c.beginPath(); it.forEach((q, i) => { const x = X(q.t), y = Y(q.p); if (i) c.lineTo(x, y); else c.moveTo(x, y); }); c.stroke();
        }
      }
      // Szenario-Pfade
      if (alt && (o.scen === 'both' || o.scen === 'alt') && !alt.reached) {
        c.strokeStyle = rgba(alt.dir < 0 ? THEME.down : THEME.up, 0.9); c.lineWidth = 2; c.setLineDash([6, 5]);
        c.beginPath(); alt.path.forEach((q, i) => { const x = X(q.t), y = Y(q.p); if (i) c.lineTo(x, y); else c.moveTo(x, y); }); c.stroke();
        c.setLineDash([]);
        // Pfeilspitze am Ende der Alternative (Richtung des letzten Abschnitts)
        const AP = alt.path;
        if (AP && AP.length >= 2) {
          const a = AP[AP.length - 2], b = AP[AP.length - 1];
          const x1 = X(a.t), y1 = Y(a.p), x2 = X(b.t), y2 = Y(b.p);
          if (Math.hypot(x2 - x1, y2 - y1) > 4) {
            const ang = Math.atan2(y2 - y1, x2 - x1), h = 12;
            c.fillStyle = c.strokeStyle;
            c.beginPath(); c.moveTo(x2, y2);
            c.lineTo(x2 - h * Math.cos(ang - 0.4), y2 - h * Math.sin(ang - 0.4));
            c.lineTo(x2 - h * Math.cos(ang + 0.4), y2 - h * Math.sin(ang + 0.4)); c.closePath(); c.fill();
          }
        }
      }
      // Weitere Alternative „Trendwende“ (ab 1.49): gepunkteter Pfad vom bisherigen Extrem über die Bestätigungsmarke zum
      // Ausgangspunkt der Struktur. Unabhängig davon, ob die Zone der ersten Alternative schon erreicht ist.
      const rev = alt && alt.rev;
      if (rev && rev.path && rev.path.length >= 2 && (o.scen === 'both' || o.scen === 'alt')) {
        const RP = rev.path, upw = RP[RP.length - 1].p > RP[0].p;
        c.strokeStyle = rgba(upw ? THEME.up : THEME.down, 0.75); c.lineWidth = 1.5; c.setLineDash([2, 5]);
        c.beginPath(); RP.forEach((q, i) => { const x = X(q.t), y = Y(q.p); if (i) c.lineTo(x, y); else c.moveTo(x, y); }); c.stroke();
        c.setLineDash([]);
        const a = RP[RP.length - 2], b = RP[RP.length - 1];
        const x1 = X(a.t), y1 = Y(a.p), x2 = X(b.t), y2 = Y(b.p);
        if (Math.hypot(x2 - x1, y2 - y1) > 4) {
          const ang = Math.atan2(y2 - y1, x2 - x1), h = 9;
          c.fillStyle = c.strokeStyle;
          c.beginPath(); c.moveTo(x2, y2);
          c.lineTo(x2 - h * Math.cos(ang - 0.4), y2 - h * Math.sin(ang - 0.4));
          c.lineTo(x2 - h * Math.cos(ang + 0.4), y2 - h * Math.sin(ang + 0.4)); c.closePath(); c.fill();
        }
        // Beschriftung an der Bestätigungsmarke
        const q = RP[1], txt = (EN ? 'Reversal above ' : 'Wende ab ') + f(rev.confirm), tw = c.measureText(txt).width;
        const tx = Math.max(2, Math.min(X(q.t) + 6, this.plotW - 4 - tw)), ty = Y(q.p) + (upw ? 14 : -4);
        if (ty > m.top + 12 && ty < m.top + m.h - 2) {
          c.textAlign = 'left'; c.textBaseline = 'bottom';
          c.fillStyle = rgba(THEME.bg, 0.7); c.fillRect(tx - 2, ty - 11, tw + 4, 12);
          c.fillStyle = rgba(upw ? THEME.up : THEME.down, 0.9); c.fillText(txt, tx, ty);
          textBoxes.push({ x1: tx - 2, x2: tx + tw + 2, y1: ty - 11, y2: ty + 1 });
        }
      }
      let pathLabels = [];
      if (o.scen === 'both' || o.scen === 'primary') {
        const P = pr.path;
        // Pfad in Gradfarben (ab 1.57, pr.degPath): jeder Abschnitt in der Farbe der Welle, die er projiziert – so setzt die
        // Prognose die gezählten Wellen sichtbar fort (z. B. gelb (4) → (5), danach blau (iv), (v)). Sonst Richtungsfarbe.
        const segCol = q => { if (!pr.degPath) return mainCol; const pp = labelParts(q, mainCol); return pp.length ? pp[0].c : mainCol; };
        for (let i = 1; i < P.length; i++) {
          const a = P[i - 1], b = P[i], sc = segCol(b);
          // Primärpfad immer durchgezogen (gestrichelt = Alternative); in Gradfarben etwas kräftiger, mit Pfeilspitze am Ende
          const lw = pr.degPath ? 2.6 : 2;
          if (i === P.length - 1) this._arrow(c, X(a.t), Y(a.p), X(b.t), Y(b.p), sc, pr.degPath ? 2.6 : 2.2);
          else { c.strokeStyle = sc; c.lineWidth = lw; c.beginPath(); c.moveTo(X(a.t), Y(a.p)); c.lineTo(X(b.t), Y(b.p)); c.stroke(); }
        }
        if (pr.reversal) this._arrow(c, X(pr.reversal.a.t), Y(pr.reversal.a.p), X(pr.reversal.b.t), Y(pr.reversal.b.p), revCol, 2.6);
        pathLabels = this._pathLabels(c, P, X, Y, mainCol, pr.reversal ? [[X(pr.reversal.a.t), Y(pr.reversal.a.p), X(pr.reversal.b.t), Y(pr.reversal.b.p)]] : [], textBoxes);
      }
      // Beschriftung der Alternative (ab 1.57): „Alternative (4)“ am Wendepunkt, in der Farbe der Alternative
      if (alt && alt.labeled && !alt.reached && (o.scen === 'both' || o.scen === 'alt')) {
        const aCol = alt.dir < 0 ? THEME.down : THEME.up;
        pathLabels = pathLabels.concat(this._pathLabels(c, alt.path.map(q => q.parts ? Object.assign({}, q, { parts: q.parts.map(x => x.g === undefined ? Object.assign({}, x, { g: null }) : x) }) : q), X, Y, aCol, [], pathLabels.concat(textBoxes)));
      }
      c.restore();
      // Beschriftungen: gröbster Grad zuerst, gestapelt, mit Kollisionsvermeidung
      const placed = pathLabels.concat(textBoxes), offs = new Map();
      // Verschachtelte Zählung: Ein Wendepunkt beendet Wellen mehrerer Grade (z. B. (c) und (5)). Gezeigt wird nur das
      // Label des gröbsten eingeblendeten Grades; liegt dort ein Wendepunkt der 1W-Zählung, hat deren Label Vorrang.
      const ctxOn = r.ctxTop && r.ctxMap && o.ctx !== false && this._ctxOn(false);
      const ctxKeys = new Set(ctxOn ? r.ctxMap.map(q => q.t + ':' + q.type) : []);
      const topDeg = new Map();
      for (const l of r.labels) if (o.deg[l.deg]) { const k = l.t + ':' + l.type; topDeg.set(k, Math.max(topDeg.has(k) ? topDeg.get(k) : -1, l.deg)); }
      const L = r.labels.filter(l => o.deg[l.deg] && (!r.harmonized || (topDeg.get(l.t + ':' + l.type) === l.deg && !ctxKeys.has(l.t + ':' + l.type)))).sort((a, b) => b.deg - a.deg);
      for (const l of L) {
        const x = X(l.t), y = Y(l.p);
        if (x < 4 || x > this.plotW - 4 || y < m.top + 4 || y > m.top + m.h - 4) continue;
        const key = l.t + ':' + l.p, k = offs.get(key) || 0;
        const fs = 10 + l.deg;
        c.font = (l.deg >= 2 ? 'bold ' : '') + fs + 'px ' + FONT.split('px ')[1];
        const w = c.measureText(l.text).width + 2, hgt = fs + 2;
        const lx = Math.max(2 + w / 2, Math.min(this.plotW - 2 - w / 2, x));   // nicht unter die Preisachse rutschen
        const hit = b => placed.some(q => b.x1 < q.x2 && b.x2 > q.x1 && b.y1 < q.y2 && b.y2 > q.y1);
        let box = null, kk = k;
        for (let tries = 0; tries < 3; tries++, kk += hgt) {
          const ty = l.type === 'H' ? y - 8 - kk - hgt / 2 : y + 8 + kk + hgt / 2;
          const b = { x1: lx - w / 2, x2: lx + w / 2, y1: ty - hgt / 2, y2: ty + hgt / 2, ty };
          if (b.y1 < m.top || b.y2 > m.top + m.h) break;
          if (!hit(b)) { box = b; break; }
        }
        if (!box) continue;                                    // kein freier Platz: Label entfällt statt zu überlappen
        placed.push(box); offs.set(key, kk + hgt);
        c.fillStyle = l.down ? rgba(THEME.down, 0.22) : rgba(THEME.bg, 0.55); c.fillRect(box.x1, box.y1, w, hgt);
        c.fillStyle = DC[l.deg]; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(l.text, lx, box.ty + 0.5);
      }
      c.textBaseline = 'middle';
      this._ctxDraw(placed);
    }
    /* Übergeordnete Zählung (Wochenkerzen): Labels [i]…[v] an sichtbaren Wendepunkten, Zielzone der laufenden Welle, Grenze */
    _ctxDraw(placed) {
      const r = this.wv; if (!r || !this.wvOpt.ctx) return;
      // gelb: Abwärtszählung (oberste Ebene der verschachtelten Zählung), grün: Aufwärtszählung (ab 1.36, gleichwertige zweite Lesart)
      if (r.ctx && this._ctxOn(false)) this._ctxDrawOne(placed, r.ctx, true);
      if (r.ctxUp && this._ctxOn(true)) this._ctxDrawOne(placed, r.ctxUp, false);
    }
    /* Wird die 1W-Zählung dieser Richtung im Chart gezeigt? (ab 1.42) Nur die führende Zählung (r.ctxLead, gesetzt in app.js
       passend zur Richtung des Primärszenarios). Sonst stünden z. B. ein Abwärtsziel [v] und ein Aufwärtsziel [v] gleichzeitig im Chart. */
    _ctxOn(up) {
      const r = this.wv; if (!r) return false;
      if (!r.ctxLead) return true;                              // ältere Ergebnisse ohne Auswahl: wie bisher
      return up ? r.ctxLead === 'up' : r.ctxLead === 'dn';
    }
    _ctxDrawOne(placed, x, main) {
      const r = this.wv;
      const c = this.ctx, m = this.panes[0], COL = main ? '#ffd27d' : '#2ee6a6', RGB = main ? '255,210,125' : '46,230,166', TAG = main ? '1W' : '1W↑';
      const zoneUsed = main && r.ctxZoneUsed, hide = main && r.ctxHide, topMap = main && r.ctxTop && r.ctxMap;
      const X = t => this.timeToX(t), Y = p => this.priceToY(p, m);
      const t0 = this.data[0].t, f = p => fmt(p, this.dec);
      this._clip(m);
      // Zielzone und Grenze
      // Zielzone und Grenze fest in der Zeit verankert (nicht am Bildrand geklemmt)
      const [xl, xr] = this._zoneX(x.zone);
      const zVis = xr > 0 && xl < this.plotW;
      if (x.zone && !zoneUsed && zVis) {                  // sonst schon als Zielzone des Primärszenarios gezeichnet
        const y1 = Y(x.zone.hi), y2 = Y(x.zone.lo);
        c.fillStyle = 'rgba(' + RGB + ',0.10)'; c.fillRect(xl, Math.min(y1, y2) - 3, xr - xl, Math.abs(y2 - y1) + 6);
        c.strokeStyle = 'rgba(' + RGB + ',0.75)'; c.lineWidth = 1; c.setLineDash([6, 3]);
        for (const l of x.zone.levels) { const y = Math.round(Y(l.p)) + 0.5; c.beginPath(); c.moveTo(xl, y); c.lineTo(xr, y); c.stroke(); }
        c.setLineDash([]);
        c.font = 'bold 10px ' + FONT.split('px ')[1]; c.fillStyle = COL; c.textAlign = 'left'; c.textBaseline = 'bottom';
        { const zt = TAG + (EN ? ': Target ' : ': Ziel ') + x.run + (x.zone.levels.length < 2 ? ' ' + f(x.zone.lo) : ' ' + f(x.zone.lo) + '–' + f(x.zone.hi)); // rechtsbündig in der Zone, aber nie über die Preisachse hinaus (sonst abgeschnitten) und nie über den oberen Rand (ab 1.41)
          const ztw = c.measureText(zt).width, ztx = Math.max(4, Math.min(Math.max(Math.max(xl, 0) + 4, Math.min(xr, this.plotW) - 4 - ztw), this.plotW - 4 - ztw)), zty = Math.max(m.top + 14, Math.min(y1, y2) - 4);
          c.fillText(zt, ztx, zty); if (placed) placed.push({ x1: ztx - 2, x2: ztx + ztw + 2, y1: zty - 12, y2: zty + 1 }); }
      }
      const zLabY = x.zone && !zoneUsed && zVis ? Math.min(Y(x.zone.hi), Y(x.zone.lo)) - 4 : null;
      if (x.cap && zVis) {
        const y = Math.round(Y(x.cap)) + 0.5;
        // Beschriftung der Grenze nicht über die Ziel-Beschriftung legen (bei expandierender Diagonale liegen beide dicht beieinander)
        const capTy = zLabY !== null && Math.abs((y - 2) - zLabY) < 14 ? Math.min(y - 2, zLabY) - 14 : y - 2;
        c.strokeStyle = 'rgba(' + RGB + ',0.5)'; c.setLineDash([2, 4]); c.beginPath(); c.moveTo(xl, y); c.lineTo(xr, y); c.stroke(); c.setLineDash([]);
        c.font = FONT; c.fillStyle = COL; c.textAlign = 'right'; c.textBaseline = 'bottom'; const ct = TAG + (EN ? ' limit ' : '-Grenze ') + f(x.cap), ctw = c.measureText(ct).width, ctr = Math.min(xr, this.plotW) - 4;
        c.fillText(ct, ctr, capTy); if (placed) placed.push({ x1: ctr - ctw - 2, x2: ctr + 2, y1: capTy - 12, y2: capTy + 1 });
        if (this._capHits) this._capHits.push({ x1: ctr - ctw - 6, x2: ctr + 6, y1: capTy - 16, y2: Math.max(capTy + 4, y + 6), info: { src: main ? 'cap' : 'capup', p: x.cap } });
      }
      // Verbindungslinie und Labels der Wendepunkte, soweit im geladenen Zeitraum.
      // Passt die 1W-Zählung nicht zur Unterteilung auf diesem Zeitrahmen (r.ctxHide), wird sie im Chartbereich nicht
      // über die eigene Zählung gelegt. Ist sie oberste Ebene (r.ctxTop), sitzen die Labels auf den Extremen dieses Charts.
      const vis = hide ? [] : topMap ? r.ctxMap : x.pts.filter(q => q.t >= t0);
      if (vis.length > 1) {
        c.strokeStyle = 'rgba(' + RGB + ',0.45)'; c.lineWidth = 2; c.setLineDash([8, 5]);
        c.beginPath(); vis.forEach((q, i) => { const px = X(q.t), py = Y(q.p); if (i) c.lineTo(px, py); else c.moveTo(px, py); }); c.stroke(); c.setLineDash([]);
      }
      c.font = 'bold 12px ' + FONT.split('px ')[1]; c.textAlign = 'center'; c.textBaseline = 'middle';
      for (const q of vis) {
        if (!q.label || q.label === 'Start') continue;
        const px = X(q.t), py = Y(q.p); if (px < 4 || px > this.plotW - 4) continue;
        const w = c.measureText(q.label).width + 8, hgt = 16;
        const lx = Math.max(2 + w / 2, Math.min(this.plotW - 2 - w / 2, px));
        let box = null;
        for (let k = 0; k < 4 && !box; k++) {
          let up = q.type === 'H';
          if (up && py - 10 - (k + 1) * hgt < m.top + 44) up = false;          // oben ist die Legende: dann unter den Punkt
          if (!up && py + 10 + (k + 1) * hgt > m.top + m.h - 2) up = true;
          const ty = up ? py - 10 - k * hgt - hgt / 2 : py + 10 + k * hgt + hgt / 2;
          const b = { x1: lx - w / 2, x2: lx + w / 2, y1: ty - hgt / 2, y2: ty + hgt / 2, ty };
          if (!(placed || []).some(p2 => b.x1 < p2.x2 && b.x2 > p2.x1 && b.y1 < p2.y2 && b.y2 > p2.y1)) box = b;
        }
        if (!box) continue;
        (placed || []).push(box);
        c.fillStyle = 'rgba(11,15,23,0.85)'; c.strokeStyle = COL; c.lineWidth = 1;
        c.beginPath(); if (c.roundRect) c.roundRect(box.x1, box.y1, w, hgt, 4); else c.rect(box.x1, box.y1, w, hgt); c.fill(); c.stroke();
        c.fillStyle = COL; c.fillText(q.label, lx, box.ty + 0.5);
      }
      c.restore();
    }
    _wvAxis() {
      const r = this.wv; if (!r || !this.wvOpt.levels) return;
      const m = this.panes[0], c = this.ctx;
      c.font = FONT; c.textAlign = 'left';
      const used = [], lt = this._lastTagBox();
      if (lt) used.push(lt);
      // wichtigste Marke (Invalidierung) zuerst, dann nach Nähe zum Kurs; überlappende Schilder entfallen (Linie bleibt sichtbar)
      const lastP = this.src.length ? this.src[this.src.length - 1].c : 0;
      const extra = (r.ctx && this.wvOpt.ctx && this._ctxOn(false) && r.ctx.zone && !r.ctxZoneUsed) ? [{ p: r.ctx.zone.lo, kind: 'ctx' }].concat(r.ctx.zone.levels.length > 1 ? [{ p: r.ctx.zone.hi, kind: 'ctx' }] : []) : [];
      if (r.ctxUp && this.wvOpt.ctx && this._ctxOn(true) && r.ctxUp.zone) extra.push({ p: r.ctxUp.zone.lo, kind: 'ctxup' }, ...(r.ctxUp.zone.levels.length > 1 ? [{ p: r.ctxUp.zone.hi, kind: 'ctxup' }] : []));
      const L = r.levels.concat(extra).slice().sort((a, b) => (b.kind === 'inv') - (a.kind === 'inv') || Math.abs(a.p - lastP) - Math.abs(b.p - lastP));
      for (const lv of L) {
        const y = this.priceToY(lv.p, m);
        if (y < m.top + 6 || y > m.top + m.h - 6) continue;
        const box = { y1: y - 9, y2: y + 9 };
        if (used.some(u => box.y1 < u.y2 && box.y2 > u.y1)) continue;
        used.push(box);
        this._tag(this.plotW + 1, y, fmt(lv.p, this.dec), lv.kind === 'up' || lv.kind === 'ctxup' ? '#2ee6a6' : lv.kind === 'ctx' ? '#ffd27d' : '#ff5d73', '#06130e');
        if (this._axTags) this._axTags.push({ y1: box.y1, y2: box.y2, info: Object.assign({ src: lv.kind }, lv) });
      }
    }

    /* --- Chartmuster-Overlay --- */
    setPatterns(list, sel) { this.patterns = list && list.length ? list : null; this.patSel = sel || null; this.dirty = true; }
    /* Ansicht so wählen, dass das Muster bis zur aktuellen Kerze sichtbar ist */
    focusPattern(p) {
      if (!p || !this.data.length) return;
      this._layout();
      const i0 = this.timeToIdx(p.t0);
      const span = (this.data.length - 1 + 10) - (i0 - 6);
      this.bw = Math.max(0.35, Math.min(60, this.plotW / span));
      this.rightOff = 10;
      this._viewChanged(); this.dirty = true;
    }
    _patterns() {
      const list = this.patterns;
      if (!list || !this.data.length) return;
      const c = this.ctx, m = this.panes[0], sel = this.patSel;
      const colOf = p => p.dir > 0 ? THEME.up : p.dir < 0 ? THEME.down : THEME.amber;
      const rgba = (hex, a) => {
        const v = parseInt(hex.slice(1), 16);
        return `rgba(${v >> 16},${(v >> 8) & 255},${v & 255},${a})`;
      };
      const alphaOf = p => {
        const base = (p.status === 'failed' || p.status === 'hit') ? 0.5 : 1;
        return sel && p.id !== sel ? base * 0.35 : base;
      };
      const order = list.slice().sort((a, b) => (a.id === sel) - (b.id === sel));
      this._clip(m);
      c.lineJoin = 'round';
      for (const p of order) {
        const col = colOf(p), al = alphaOf(p), isSel = p.id === sel;
        const XY = q => [this.timeToX(q.t), this.priceToY(q.p, m)];
        // Fläche zwischen oberer und unterer Linie
        if (p.fill && p.lines.length === 2) {
          const [u, l] = p.lines;
          const a = XY(u.a), b = XY(u.b), d = XY(l.a), e = XY(l.b);
          c.fillStyle = rgba(col, 0.09 * al * (isSel ? 1.6 : 1));
          c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.lineTo(e[0], e[1]); c.lineTo(d[0], d[1]); c.closePath(); c.fill();
        }
        // Verbindung der Wendepunkte
        c.strokeStyle = rgba(col, 0.75 * al); c.lineWidth = isSel ? 1.8 : 1.3; c.setLineDash([2, 3]);
        c.beginPath();
        p.pts.forEach((q, i) => { const [x, y] = XY(q); if (i) c.lineTo(x, y); else c.moveTo(x, y); });
        c.stroke();
        // Muster-Linien (Nackenlinie, Trendlinien)
        c.setLineDash([]); c.lineWidth = isSel ? 2.4 : 1.8;
        for (const ln of p.lines) {
          const a = XY(ln.a), b = XY(ln.b);
          c.strokeStyle = rgba(col, 0.95 * al);
          c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
        }
        // Wendepunkte markieren
        c.fillStyle = rgba(col, al);
        for (const q of p.pts) { const [x, y] = XY(q); c.beginPath(); c.arc(x, y, isSel ? 3.4 : 2.6, 0, Math.PI * 2); c.fill(); }
        // Kursziel (nur für aktive bzw. gewählte Muster)
        if (p.target != null && (isSel || (p.active && !sel))) {
          const y = Math.round(this.priceToY(p.target, m)) + 0.5;
          const x0 = Math.max(0, p.breakT != null ? this.timeToX(p.breakT) : this.timeToX(p.t1));
          c.strokeStyle = rgba(col, 0.8 * al); c.lineWidth = 1; c.setLineDash([6, 4]);
          c.beginPath(); c.moveTo(x0, y); c.lineTo(this.plotW, y); c.stroke(); c.setLineDash([]);
          c.font = '10px ' + FONT.split('px ')[1]; c.textBaseline = 'bottom'; c.textAlign = 'right';
          c.fillStyle = rgba(col, al);
          c.fillText((EN ? 'Target ' : 'Ziel ') + fmt(p.target, this.dec), this.plotW - 4, y - 2);
        }
      }
      c.setLineDash([]);
      c.restore();
      // Beschriftungen mit einfacher Kollisionsvermeidung
      c.font = FONT;
      const placed = [];
      for (const p of list.slice(0, 8)) {
        const ys = p.pts.map(q => this.priceToY(q.p, m)), xs = p.pts.map(q => this.timeToX(q.t));
        const w = Math.ceil(c.measureText(p.label).width) + 10;
        let cx = (Math.min.apply(null, xs) + Math.max.apply(null, xs)) / 2;
        cx = Math.max(w / 2 + 2, Math.min(this.plotW - w / 2 - 2, cx));
        const below = p.dir > 0 && p.group === 'rev';
        let y = below ? Math.max.apply(null, ys) + 16 : Math.min.apply(null, ys) - 14;
        const yMin = m.top + 66, yMax = m.top + m.h - 12;          // oben bleibt Platz für die Legende (OHLC, Indikatoren)
        y = Math.max(yMin, Math.min(yMax, y));
        // freie Stelle suchen: abwechselnd in bevorzugter und entgegengesetzter Richtung verschieben
        const y0 = y;
        for (let k = 1; k <= 12; k++) {
          if (!placed.some(r => Math.abs(r.y - y) < 19 && Math.abs(r.x - cx) < (r.w + w) / 2 + 2)) break;
          const step = Math.ceil(k / 2) * 19 * ((k % 2 ? 1 : -1) * (below ? 1 : -1));
          const cand = y0 + step;
          if (cand >= yMin && cand <= yMax) y = cand;
        }
        placed.push({ x: cx, y, w });
        const col = colOf(p), al = alphaOf(p);
        this._tag(cx, y, p.label, `rgba(11,15,23,${0.82 * Math.max(al, 0.5)})`, rgba(col, Math.max(al, 0.55)), 'center');
      }
    }

    /* --- Zeichenwerkzeuge --- */
    _geom(d) {
      const xa = this.timeToX(d.a.t), ya = this.priceToY(d.a.p);
      if (d.type === 'hline' || d.type === 'text') return { xa, ya };
      return { xa, ya, xb: this.timeToX(d.b.t), yb: this.priceToY(d.b.p) };
    }
    _drawings() {
      const c = this.ctx, m = this.panes[0];
      this._clip(m);
      const list = this.drawings.slice();
      if (this.pending && this.cross) {
        const pt = this._pointAt(this.cross);
        if (pt) list.push({ id: '_prev', type: this.pending.type, a: this.pending.a, b: pt, preview: true });
      }
      this._lblBox = {};
      for (const d of list) this._drawOne(d, d.id === this.selId);
      c.restore();
    }
    _drawOne(d, sel) {
      const c = this.ctx, m = this.panes[0], g = this._geom(d);
      c.lineWidth = sel ? 2.2 : 1.6; c.setLineDash(d.preview ? [5, 4] : []);
      const handle = (x, y) => {
        c.setLineDash([]);
        c.fillStyle = THEME.bg; c.strokeStyle = THEME.line; c.lineWidth = 2;
        c.beginPath(); c.arc(x, y, 6, 0, Math.PI * 2); c.fill(); c.stroke();
      };
      if (d.type === 'hline') {
        c.strokeStyle = THEME.amber;
        c.beginPath(); c.moveTo(0, g.ya); c.lineTo(this.plotW, g.ya); c.stroke();
        if (sel) handle(this.plotW * 0.5, g.ya);
      } else if (d.type === 'trend') {
        c.strokeStyle = THEME.accent;
        c.beginPath(); c.moveTo(g.xa, g.ya); c.lineTo(g.xb, g.yb); c.stroke();
        if (sel || d.preview) { handle(g.xa, g.ya); if (!d.preview) handle(g.xb, g.yb); }
      } else if (d.type === 'rect') {
        const x = Math.min(g.xa, g.xb), y = Math.min(g.ya, g.yb), w = Math.abs(g.xb - g.xa), h = Math.abs(g.yb - g.ya);
        c.fillStyle = 'rgba(76,201,240,0.12)'; c.strokeStyle = THEME.cyan;
        c.fillRect(x, y, w, h); c.strokeRect(x, y, w, h);
        if (sel) { handle(g.xa, g.ya); handle(g.xb, g.yb); }
      } else if (d.type === 'fib') {
        const x1 = Math.min(g.xa, g.xb), x2 = this.plotW;
        const lv = FIB.map(L => d.b.p + (d.a.p - d.b.p) * L);
        c.font = '10px ' + FONT.split('px ')[1];
        for (let k = 0; k < FIB.length; k++) {
          const y = this.priceToY(lv[k]);
          if (k < FIB.length - 1) {
            const y2 = this.priceToY(lv[k + 1]);
            c.fillStyle = FIB_COL[k] + '14';
            c.fillRect(x1, Math.min(y, y2), x2 - x1, Math.abs(y2 - y));
          }
          c.strokeStyle = FIB_COL[k]; c.lineWidth = 1;
          c.beginPath(); c.moveTo(x1, y); c.lineTo(x2, y); c.stroke();
          c.fillStyle = FIB_COL[k]; c.textAlign = 'left'; c.textBaseline = 'bottom';
          c.fillText(`${FIB[k]}  (${fmt(lv[k], this.dec)})`, x1 + 4, y - 2);
        }
        c.font = FONT; c.textBaseline = 'middle';
        c.strokeStyle = 'rgba(200,210,230,0.45)'; c.setLineDash([4, 4]);
        c.beginPath(); c.moveTo(g.xa, g.ya); c.lineTo(g.xb, g.yb); c.stroke();
        if (sel || d.preview) { handle(g.xa, g.ya); if (!d.preview) handle(g.xb, g.yb); }
      } else if (d.type === 'text') {
        this._textBox(d, g.xa, g.ya, sel);
      }
      c.setLineDash([]);
      if (d.label && d.type !== 'text' && !d.preview) this._label(d, g, sel);
    }
    _fontPx(px, bold) { return (bold ? '600 ' : '') + px + 'px ' + FONT.split('px ')[1]; }
    _lines(txt) { return String(txt || '').split('\n').map(s => s.trimEnd()).filter((s, i, a) => s || a.length === 1); }
    // freier Text: Ankerpunkt = linke Mitte der ersten Zeile
    _textBox(d, x, y, sel) {
      const c = this.ctx, px = TEXT_SIZE[d.size] || TEXT_SIZE.m, col = d.color || THEME.line;
      const lines = this._lines(d.text), lh = Math.round(px * 1.3), pad = 5;
      c.font = this._fontPx(px, true);
      let w = 0; for (const s of lines) w = Math.max(w, c.measureText(s).width);
      const bx = x - pad, by = y - lh / 2 - pad + 1, bw = w + pad * 2, bh = lines.length * lh + pad * 2 - 2;
      c.fillStyle = 'rgba(11,15,23,0.72)';
      roundRect(c, bx, by, bw, bh, 5); c.fill();
      c.strokeStyle = sel ? col : col + '55'; c.lineWidth = sel ? 1.6 : 1; c.setLineDash(sel ? [4, 3] : []);
      roundRect(c, bx, by, bw, bh, 5); c.stroke(); c.setLineDash([]);
      c.fillStyle = col; c.textAlign = 'left'; c.textBaseline = 'middle';
      lines.forEach((s, k) => c.fillText(s, x, y + k * lh));
      this._lblBox[d.id] = { x1: bx, y1: by, x2: bx + bw, y2: by + bh, move: true };
      c.font = FONT;
    }
    // Beschriftung einer Linie, Zone oder Fibonacci
    _label(d, g, sel) {
      const c = this.ctx, px = TEXT_SIZE[d.lsize] || TEXT_SIZE.s;
      const col = d.lcolor || ({ hline: THEME.amber, trend: THEME.accent, rect: THEME.cyan, fib: THEME.text })[d.type] || THEME.line;
      const txt = this._lines(d.label).join('  ');
      c.font = this._fontPx(px, true);
      const w = c.measureText(txt).width, pad = 4, h = px + 6;
      let cx, cy, ang = 0;
      if (d.type === 'hline') {
        cx = this.plotW - 12 - w / 2 - pad; cy = g.ya - h / 2 - 3;
      } else if (d.type === 'trend') {
        cx = (g.xa + g.xb) / 2; cy = (g.ya + g.yb) / 2;
        ang = Math.atan2(g.yb - g.ya, g.xb - g.xa);
        if (ang > Math.PI / 2) ang -= Math.PI; else if (ang < -Math.PI / 2) ang += Math.PI;
        // ueber die Linie versetzen
        cx += Math.sin(ang) * (h / 2 + 3); cy -= Math.cos(ang) * (h / 2 + 3);
      } else if (d.type === 'rect') {
        const x = Math.min(g.xa, g.xb), y = Math.min(g.ya, g.yb);
        cx = x + w / 2 + pad + 4; cy = y + h / 2 + 4;
      } else if (d.type === 'fib') {
        const x1 = Math.min(g.xa, g.xb), yTop = Math.min(g.ya, g.yb);
        cx = x1 + w / 2 + pad + 4; cy = yTop - h / 2 - 16;
      } else return;
      c.save();
      c.translate(cx, cy); c.rotate(ang);
      c.fillStyle = 'rgba(11,15,23,0.72)';
      roundRect(c, -w / 2 - pad, -h / 2, w + pad * 2, h, 4); c.fill();
      if (sel) { c.strokeStyle = col; c.lineWidth = 1; c.setLineDash([3, 3]); roundRect(c, -w / 2 - pad, -h / 2, w + pad * 2, h, 4); c.stroke(); c.setLineDash([]); }
      c.fillStyle = col; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(txt, 0, 1);
      c.restore();
      // Trefferflaeche (achsparallel um die gedrehte Box)
      const hw = ang ? Math.abs(Math.cos(ang)) * (w / 2 + pad) + Math.abs(Math.sin(ang)) * h / 2 : w / 2 + pad;
      const hh = ang ? Math.abs(Math.sin(ang)) * (w / 2 + pad) + Math.abs(Math.cos(ang)) * h / 2 : h / 2;
      this._lblBox[d.id] = { x1: cx - hw, y1: cy - hh, x2: cx + hw, y2: cy + hh };
      c.font = FONT;
    }

    _pointAt(p, free) {
      if (!this.data.length) return null;
      const m = this.panes[0];
      const y = Math.max(m.top, Math.min(m.top + m.h, p.y));
      const i = Math.max(-200, Math.min(this.data.length + 200, Math.round(this.idxAt(p.x))));
      let price = this.yToPrice(y);
      if (this.magnet && !free && i >= 0 && i < this.data.length) {
        const b = this.data[i];
        let best = null, bd = 16;
        for (const v of [b.o, b.h, b.l, b.c]) {
          const dd = Math.abs(this.priceToY(v) - y);
          if (dd < bd) { bd = dd; best = v; }
        }
        if (best !== null) price = best;
      }
      return { t: this.idxToTime(i), p: price };
    }
    setTool(t) { this.tool = t; this.pending = null; this.dirty = true; }
    setDrawings(list) { this.drawings = list || []; this.selId = null; this.dirty = true; }
    select(id) {
      this.selId = id; this.dirty = true;
      if (this.cb.onSelect) this.cb.onSelect(id);
    }
    deleteSelected() {
      if (!this.selId) return;
      this.drawings = this.drawings.filter(d => d.id !== this.selId);
      this.select(null); this._changed();
    }
    clearDrawings() { this.drawings = []; this.select(null); this._changed(); }
    selected() { return this.drawings.find(d => d.id === this.selId) || null; }
    // Beschriftung / Text einer Zeichnung aendern (props: label, lcolor, lsize bzw. text, color, size)
    updateDrawing(id, props) {
      const d = this.drawings.find(x => x.id === id);
      if (!d) return;
      for (const k in props) { if (props[k] === null || props[k] === '') delete d[k]; else d[k] = props[k]; }
      this._changed();
    }
    addText(pt, props) {
      const d = Object.assign({ id: uid(), type: 'text', a: pt }, props);
      this.drawings.push(d); this._changed(); this.select(d.id);
      return d;
    }
    _changed() { this.dirty = true; if (this.cb.onDrawings) this.cb.onDrawings(this.drawings); }

    _place(p) {
      const pt = this._pointAt(p, this.tool === 'text');
      if (!pt) return;
      if (this.tool === 'text') {
        this.tool = null; this.pending = null; this.cross = null; this.dirty = true;
        if (this.cb.onToolDone) this.cb.onToolDone();
        if (this.cb.onTextPlace) this.cb.onTextPlace(pt);
        return;
      }
      if (this.tool === 'hline') {
        const d = { id: uid(), type: 'hline', a: pt };
        this.drawings.push(d); this._finishTool(d);
      } else if (!this.pending) {
        this.pending = { type: this.tool, a: pt };
        this.cross = { x: p.x, y: p.y };
      } else {
        const d = { id: uid(), type: this.tool, a: this.pending.a, b: pt };
        this.drawings.push(d); this._finishTool(d);
      }
      this.dirty = true;
    }
    _finishTool(d) {
      this.tool = null; this.pending = null; this.cross = null;
      this._changed();
      this.select(d.id);
      if (this.cb.onToolDone) this.cb.onToolDone();
    }
    _hitDrawing(p) {
      const m = this.panes[0];
      if (!m || p.y > m.top + m.h || p.x > this.plotW) return null;
      const B = this._lblBox || {};
      for (let k = this.drawings.length - 1; k >= 0; k--) {
        const b = B[this.drawings[k].id];
        if (b && p.x >= b.x1 - 6 && p.x <= b.x2 + 6 && p.y >= b.y1 - 6 && p.y <= b.y2 + 6) return this.drawings[k];
      }
      for (let k = this.drawings.length - 1; k >= 0; k--) {
        const d = this.drawings[k], g = this._geom(d);
        if (d.type === 'text') continue;
        if (d.type === 'hline') { if (Math.abs(p.y - g.ya) < 14) return d; }
        else if (d.type === 'trend') { if (distSeg(p, g.xa, g.ya, g.xb, g.yb) < 14) return d; }
        else if (d.type === 'rect') {
          const x1 = Math.min(g.xa, g.xb), x2 = Math.max(g.xa, g.xb), y1 = Math.min(g.ya, g.yb), y2 = Math.max(g.ya, g.yb);
          if (p.x >= x1 - 8 && p.x <= x2 + 8 && p.y >= y1 - 8 && p.y <= y2 + 8) return d;
        } else if (d.type === 'fib') {
          const x1 = Math.min(g.xa, g.xb);
          if (p.x >= x1 - 8) for (const L of FIB) if (Math.abs(p.y - this.priceToY(d.b.p + (d.a.p - d.b.p) * L)) < 12) return d;
        }
      }
      return null;
    }
    _hitHandle(p) {
      const d = this.drawings.find(x => x.id === this.selId);
      if (!d) return null;
      const g = this._geom(d);
      if (d.type === 'text') {
        const b = (this._lblBox || {})[d.id];
        return b && p.x >= b.x1 - 10 && p.x <= b.x2 + 10 && p.y >= b.y1 - 10 && p.y <= b.y2 + 10 ? { d, which: 'a', off: { x: p.x - g.xa, y: p.y - g.ya } } : null;
      }
      if (d.type === 'hline') return Math.abs(p.y - g.ya) < 18 ? { d, which: 'a' } : null;
      if (Math.hypot(p.x - g.xa, p.y - g.ya) < 22) return { d, which: 'a' };
      if (Math.hypot(p.x - g.xb, p.y - g.yb) < 22) return { d, which: 'b' };
      return null;
    }

    /* --- Eingabe --- */
    _pos(e) {
      const r = this.cv.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    _bind() {
      const cv = this.cv;
      cv.style.touchAction = 'none';
      cv.addEventListener('pointerdown', e => this._down(e));
      cv.addEventListener('pointermove', e => this._move(e));
      cv.addEventListener('pointerup', e => this._up(e));
      cv.addEventListener('pointercancel', e => this._up(e, true));
      cv.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && !this.ptrs.size && !this.pending) { this.cross = null; this.dirty = true; } });
      cv.addEventListener('wheel', e => {
        e.preventDefault();
        const p = this._pos(e);
        if (p.x > this.plotW && this.panes[0]) {
          const m = this.panes[0];
          this._setYRange(this._yr(m) * Math.exp(e.deltaY * 0.0015), this.yToPrice(p.y, m), p.y);
          return;
        }
        if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
          this.rightOff -= (e.deltaX || e.deltaY) / this.bw; this._viewChanged(); this.dirty = true;
        } else this.zoomTo(this.bw * Math.exp(-e.deltaY * 0.0015), p.x);
      }, { passive: false });
      cv.addEventListener('dblclick', e => { if (this._pos(e).x > this.plotW) { this.yManual = null; this.dirty = true; } else this.resetView(); });
      cv.addEventListener('contextmenu', e => e.preventDefault());
    }
    _down(e) {
      try { this.cv.setPointerCapture(e.pointerId); } catch (_) { }
      const p = this._pos(e);
      this.ptrs.set(e.pointerId, { x: p.x, y: p.y });
      if (this.ptrs.size === 2) {
        const [a, b] = [...this.ptrs.values()];
        if (a.x > this.plotW && b.x > this.plotW) {
          // Zwei Finger auf der Preisskala: vertikal zoomen
          const m = this.panes[0], my = (a.y + b.y) / 2;
          this.ypinch = { d: Math.abs(a.y - b.y) || 1, range: this._yr(m), pa: this.yToPrice(my, m) };
          this.mode = 'ypinch'; clearTimeout(this.lp); return;
        }
        // Zwei Finger im Chart: horizontal UND vertikal verschieben/skalieren
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, m = this.panes[0];
        this.pinch = {
          dx: Math.max(Math.abs(a.x - b.x), PINCH_MIN), bw: this.bw, iA: this.idxAt(mx),
          inMain: !!(m && my >= m.top && my < m.top + m.h), vOn: false,
          my0: my, dy0: Math.abs(a.y - b.y)
        };
        this.mode = 'pinch'; clearTimeout(this.lp); return;
      }
      if (this.ptrs.size > 2) return;
      this.down = { x: p.x, y: p.y };
      if (p.x > this.plotW && this.panes[0] && p.y < this.timeTop) {
        // Ein Finger auf der Skala: ziehen = zoomen (wie TradingView)
        this.mode = 'axis';
        const m = this.panes[0];
        // auf dem Kursschild: erst nach deutlicher Bewegung zoomen, sonst gilt es als Antippen (Infofenster)
        this.axisStart = { y: p.y, range: this._yr(m), pa: this.yToPrice(p.y, m), ya: p.y, tag: this._hitLastTag(p) || this._hitAxisTag(p) };
        return;
      }
      const h = (!this.tool) ? this._hitHandle(p) : null;
      if (h) { this.mode = 'handle'; this.dragH = h; return; }
      this.mode = 'tap';
      this.panStart = { x: p.x, rightOff: this.rightOff };
      if (e.pointerType !== 'mouse') {
        clearTimeout(this.lp);
        this.lp = setTimeout(() => {
          if (this.mode === 'tap') {
            this.mode = 'cross'; this.cross = { x: p.x, y: p.y }; this.dirty = true;
            if (navigator.vibrate) try { navigator.vibrate(12); } catch (_) { }
          }
        }, 380);
      }
    }
    _move(e) {
      const p = this._pos(e);
      const o = this.ptrs.get(e.pointerId);
      if (!o) {
        if (e.pointerType === 'mouse') { this.cross = { x: p.x, y: p.y }; this.dirty = true; }
        return;
      }
      o.x = p.x; o.y = p.y;
      if (this.mode === 'ypinch' && this.ptrs.size >= 2) {
        const [a, b] = [...this.ptrs.values()];
        const d = Math.abs(a.y - b.y) || 1;
        this._setYRange(this.ypinch.range * this.ypinch.d / d, this.ypinch.pa, (a.y + b.y) / 2);
        return;
      }
      if (this.mode === 'axis') {
        const A = this.axisStart;
        if (A.tag) {
          if (Math.hypot(p.x - this.down.x, p.y - this.down.y) <= 8) return;
          A.tag = false; A.y = p.y; A.ya = p.y; A.pa = this.yToPrice(p.y, this.panes[0]);
        }
        this._setYRange(A.range * Math.exp((p.y - A.y) * -0.006), A.pa, A.ya);
        return;
      }
      if (this.mode === 'pinch' && this.ptrs.size >= 2) {
        const [a, b] = [...this.ptrs.values()];
        const P = this.pinch, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const dx = Math.max(Math.abs(a.x - b.x), PINCH_MIN), dy = Math.abs(a.y - b.y);
        // horizontal: Kerze unter der Startmitte bleibt unter der aktuellen Fingermitte
        this.bw = Math.max(0.35, Math.min(60, P.bw * dx / P.dx));
        this.rightOff = (P.iA - 0.5 + (this.plotW - mx) / this.bw) - (this.data.length - 1);
        this._viewChanged(); this.dirty = true;
        // vertikal: erst nach deutlicher Vertikalbewegung aktiv (sonst bleibt Auto-Skalierung erhalten)
        if (P.inMain && this.panes[0]) {
          const m = this.panes[0];
          if (!P.vOn && (Math.abs(my - P.my0) > V_START || Math.abs(dy - P.dy0) > V_START)) {
            P.vOn = true;
            P.vy = my; P.vd = Math.max(dy, PINCH_MIN);
            P.vRange = this._yr(m); P.vPa = this.yToPrice(my, m);
          }
          if (P.vOn) this._setYRange(P.vRange * P.vd / Math.max(dy, PINCH_MIN), P.vPa, my);
        }
        return;
      }
      if (this.mode === 'handle') {
        const { d, which, off } = this.dragH;
        const pt = d.type === 'text' ? this._pointAt({ x: p.x - off.x, y: p.y - off.y }, true) : this._pointAt(p);
        if (pt) {
          d[which] = d.type === 'hline' ? { t: d.a.t, p: pt.p } : pt;
          this.dirty = true;
        }
        return;
      }
      if (this.mode === 'cross') { this.cross = { x: p.x, y: p.y }; this.dirty = true; return; }
      if (this.mode === 'tap' && Math.hypot(p.x - this.down.x, p.y - this.down.y) > 8) {
        this.mode = 'pan'; clearTimeout(this.lp);
      }
      if (this.mode === 'pan') {
        this.rightOff = this.panStart.rightOff - (p.x - this.panStart.x) / this.bw;
        this._viewChanged(); this.dirty = true;
      }
      if (e.pointerType === 'mouse' && this.pending) { this.cross = { x: p.x, y: p.y }; this.dirty = true; }
    }
    _up(e, cancel) {
      clearTimeout(this.lp);
      const p = this._pos(e);
      const was = this.mode;
      this.ptrs.delete(e.pointerId);
      if (was === 'ypinch') { this.mode = this.ptrs.size ? 'none' : null; return; }
      if (was === 'axis') {
        this.mode = null;
        const tg = !cancel && this.axisStart && this.axisStart.tag;
        if (tg === true && this.cb.onLastTagTap) this.cb.onLastTagTap();
        else if (tg && typeof tg === 'object' && this.cb.onAxisTagTap) this.cb.onAxisTagTap(tg);
        return;
      }
      if (was === 'pinch') { this.mode = this.ptrs.size ? 'none' : null; return; }
      if (was === 'handle') {
        this.mode = null;
        // Text nur angetippt (nicht verschoben): zum Bearbeiten oeffnen
        if (this.dragH && this.dragH.d.type === 'text' && !cancel && Math.hypot(p.x - this.down.x, p.y - this.down.y) < 8) {
          if (this.cb.onEditText) this.cb.onEditText(this.dragH.d);
          return;
        }
        this._changed(); return;
      }
      if (was === 'tap' && !cancel) {
        if (this.tool) this._place(p);
        else {
          const capHit = !this.selId && this._hitCapLabel(p);
          if (capHit && this.cb.onCapTap) { this.cb.onCapTap(capHit); if (!this.ptrs.size) this.mode = null; return; }
          const hit = this._hitDrawing(p);
          if (hit) this.select(hit.id);
          else if (this.selId) this.select(null);
          else if (this.cross && e.pointerType !== 'mouse') { this.cross = null; this.dirty = true; }
        }
      }
      if (!this.ptrs.size) this.mode = null;
    }
  }

  root.TradseeChart = TradseeChart;
  root.TradseeCalc = calc;
  root.TradseeInd = { norm: normInd, COLORS: IND_COLORS, SRC_NAMES, MA_TYPES };
  function bars0(ch) { return ch.data[ch.data.length - 1].t; }
  root.TradseeFmt = { fmt, autoDec, fmtTime };
})(typeof window !== 'undefined' ? window : globalThis);

