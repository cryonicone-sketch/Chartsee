/* Chartsee – weitere Börsen (ab 1.60).
   Jede Börse liefert Marktliste, 24h-Ticker und Kerzen über ihre öffentliche API (ohne Konto, ohne API-Key).
   Symbol-Kennung eines Fremdmarkts: "<börse>:<BASIS>/<GEGENWÄHRUNG>", z. B. "bybit:KAS/USDT".
   Binance-Spot-Märkte behalten ihre bisherige Kennung (z. B. "BTCUSDT") – Watchlist und Zeichnungen bleiben gültig.
   Kerze: { t (Sekunden), o, h, l, c, v }. Ticker: { price, pct, qv, o, h, l, chg }. */
(function (root) {
  'use strict';
  const TFSEC = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400, '1w': 604800 };
  const WEEK0 = 345600;   // 05.01.1970 00:00 UTC = Montag; Wochenkerzen beginnen montags wie bei Binance

  /* ---------- Netz: erst fetch, bei CORS-/Netzfehler über die App (TradseeNative.httpGet), falls vorhanden ---------- */
  const pend = {};
  let seq = 0;
  root.__tsHttp = function (id, status, body) {
    const p = pend[id]; if (!p) return;
    delete pend[id]; clearTimeout(p.to);
    if (status >= 200 && status < 300) { try { p.ok(JSON.parse(body)); } catch (e) { p.fail(e); } }
    else p.fail(new Error('HTTP ' + status));
  };
  const nativeGet = (url, ms) => new Promise((ok, fail) => {
    const N = root.TradseeNative;
    if (!N || typeof N.httpGet !== 'function') { fail(new Error('no native')); return; }
    const id = 'h' + (++seq);
    pend[id] = { ok, fail, to: setTimeout(() => { delete pend[id]; fail(new Error('timeout')); }, ms) };
    try { N.httpGet(id, url); } catch (e) { delete pend[id]; fail(e); }
  });
  async function net(url, ms) {
    ms = ms || 12000;
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), ms);
    let r;
    try { r = await fetch(url, { signal: ctl.signal }); }
    catch (e) { clearTimeout(to); return nativeGet(url, ms); }   // fetch scheitert bei fehlender CORS-Freigabe ohne Statuscode
    clearTimeout(to);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }
  const qs = o => Object.keys(o).filter(k => o[k] != null && o[k] !== '').map(k => k + '=' + encodeURIComponent(o[k])).join('&');
  const asc = a => a.filter(b => isFinite(b.t) && isFinite(b.c)).sort((x, y) => x.t - y.t);
  const fix = s => { s = String(s || '').toUpperCase(); return s === 'XBT' ? 'BTC' : s === 'XDG' ? 'DOGE' : s; };
  // Ticker vereinheitlichen; fehlt der Eröffnungskurs, wird er aus der %-Änderung zurückgerechnet
  const tk = (price, o, h, l, qv, pct) => {
    price = +price; o = +o;
    if (!(o > 0) && isFinite(pct)) o = price / (1 + pct / 100);
    if (o > 0) pct = (price - o) / o * 100;
    return { price, pct: isFinite(pct) ? pct : 0, qv: +qv || 0, o: o > 0 ? o : NaN, h: +h, l: +l, chg: o > 0 ? price - o : NaN };
  };
  // Kerzen zu größerem Zeitrahmen zusammenfassen (z. B. 1h → 4h, 1T → 1W)
  function agg(bars, sec) {
    const off = sec === TFSEC['1w'] ? WEEK0 : 0, out = [];
    let cur = null;
    for (const b of bars) {
      const t = Math.floor((b.t - off) / sec) * sec + off;
      if (!cur || cur.t !== t) { cur = { t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }; out.push(cur); }
      else { if (b.h > cur.h) cur.h = b.h; if (b.l < cur.l) cur.l = b.l; cur.c = b.c; cur.v += b.v; }
    }
    return out;
  }
  const cut = (bars, endMs) => endMs ? bars.filter(b => b.t * 1000 <= endMs) : bars;

  /* ---------- Börsen ---------- */
  const EX = [
    {
      id: 'bnf', name: 'Binance Futures', short: 'Binance F', nat: (b, q) => b + q,
      async markets() {
        const j = await net('https://fapi.binance.com/fapi/v1/exchangeInfo', 30000);
        return (j.symbols || []).filter(s => s.status === 'TRADING' && s.contractType === 'PERPETUAL').map(s => [s.baseAsset, s.quoteAsset, s.symbol]);
      },
      async tickers() {
        const a = await net('https://fapi.binance.com/fapi/v1/ticker/24hr', 25000), m = {};
        for (const x of a) m[x.symbol] = tk(x.lastPrice, x.openPrice, x.highPrice, x.lowPrice, x.quoteVolume, +x.priceChangePercent);
        return m;
      },
      async klines(n, tf, endMs, lim) {
        const a = await net('https://fapi.binance.com/fapi/v1/klines?' + qs({ symbol: n, interval: tf, limit: Math.min(lim || 1500, 1500), endTime: endMs || null }));
        return asc(a.map(k => ({ t: Math.floor(k[0] / 1000), o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] })));
      }
    },
    {
      id: 'bybit', name: 'Bybit', short: 'Bybit', nat: (b, q) => b + q,
      iv: { '1m': '1', '5m': '5', '15m': '15', '1h': '60', '4h': '240', '1d': 'D', '1w': 'W' },
      async markets() {
        const out = [];
        let cur = '';
        for (let p = 0; p < 6; p++) {
          const j = await net('https://api.bybit.com/v5/market/instruments-info?' + qs({ category: 'spot', limit: 1000, cursor: cur }), 30000);
          const r = j && j.result; if (!r || !Array.isArray(r.list)) throw new Error('Bybit');
          for (const s of r.list) if (s.status === 'Trading') out.push([s.baseCoin, s.quoteCoin, s.symbol]);
          cur = r.nextPageCursor; if (!cur) break;
        }
        return out;
      },
      async tickers() {
        const j = await net('https://api.bybit.com/v5/market/tickers?category=spot', 25000), m = {};
        for (const x of (j.result && j.result.list) || []) m[x.symbol] = tk(x.lastPrice, x.prevPrice24h, x.highPrice24h, x.lowPrice24h, x.turnover24h, +x.price24hPcnt * 100);
        return m;
      },
      async klines(n, tf, endMs, lim) {
        const j = await net('https://api.bybit.com/v5/market/kline?' + qs({ category: 'spot', symbol: n, interval: this.iv[tf], limit: Math.min(lim || 1000, 1000), end: endMs || null }));
        if (!j || j.retCode !== 0 || !j.result || !Array.isArray(j.result.list)) throw new Error('Bybit ' + ((j && j.retMsg) || ''));
        return asc(j.result.list.map(k => ({ t: Math.floor(+k[0] / 1000), o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] })));
      }
    },
    {
      id: 'mexc', name: 'MEXC', short: 'MEXC', nat: (b, q) => b + q,
      iv: { '1m': '1m', '5m': '5m', '15m': '15m', '1h': '60m', '4h': '4h', '1d': '1d', '1w': '1W' },
      async markets() {
        const j = await net('https://api.mexc.com/api/v3/exchangeInfo', 30000);
        return (j.symbols || []).filter(s => (s.status == null || ['1', 'ENABLED', 'TRADING'].includes(String(s.status))) && s.isSpotTradingAllowed !== false)
          .map(s => [s.baseAsset, s.quoteAsset, s.symbol]);
      },
      async tickers() {
        const a = await net('https://api.mexc.com/api/v3/ticker/24hr', 25000), m = {};
        for (const x of a) m[x.symbol] = tk(x.lastPrice, x.openPrice, x.highPrice, x.lowPrice, x.quoteVolume, +x.priceChangePercent * 100);
        return m;
      },
      async klines(n, tf, endMs, lim) {
        const a = await net('https://api.mexc.com/api/v3/klines?' + qs({ symbol: n, interval: this.iv[tf], limit: Math.min(lim || 1000, 1000), endTime: endMs || null }));
        return asc(a.map(k => ({ t: Math.floor(k[0] / 1000), o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] })));
      }
    },
    {
      id: 'gate', name: 'Gate', short: 'Gate', nat: (b, q) => b + '_' + q,
      iv: { '1m': '1m', '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h', '1d': '1d', '1w': '7d' },
      async markets() {
        const a = await net('https://api.gateio.ws/api/v4/spot/currency_pairs', 30000);
        return a.filter(s => s.trade_status === 'tradable').map(s => [s.base, s.quote, s.id]);
      },
      async tickers() {
        const a = await net('https://api.gateio.ws/api/v4/spot/tickers', 25000), m = {};
        for (const x of a) m[x.currency_pair] = tk(x.last, NaN, x.high_24h, x.low_24h, x.quote_volume, +x.change_percentage);
        return m;
      },
      async klines(n, tf, endMs, lim) {
        const cnt = Math.min(lim || 1000, 1000), sec = TFSEC[tf], p = { currency_pair: n, interval: this.iv[tf] };
        // Gate: „limit“ ist nicht mit from/to kombinierbar – beim Nachladen Zeitfenster angeben
        if (endMs) { p.to = Math.floor(endMs / 1000); p.from = p.to - (cnt - 1) * sec; } else p.limit = cnt;
        const a = await net('https://api.gateio.ws/api/v4/spot/candlesticks?' + qs(p));
        return cut(asc(a.map(k => ({ t: +k[0], o: +k[5], h: +k[3], l: +k[4], c: +k[2], v: +k[6] }))), endMs);
      }
    },
    {
      id: 'kucoin', name: 'KuCoin', short: 'KuCoin', nat: (b, q) => b + '-' + q,
      iv: { '1m': '1min', '5m': '5min', '15m': '15min', '1h': '1hour', '4h': '4hour', '1d': '1day', '1w': '1week' },
      async markets() {
        const j = await net('https://api.kucoin.com/api/v2/symbols', 30000);
        return (j.data || []).filter(s => s.enableTrading).map(s => [s.baseCurrency, s.quoteCurrency, s.symbol]);
      },
      async tickers() {
        const j = await net('https://api.kucoin.com/api/v1/market/allTickers', 25000), m = {};
        for (const x of (j.data && j.data.ticker) || []) m[x.symbol] = tk(x.last, NaN, x.high, x.low, x.volValue, +x.changeRate * 100);
        return m;
      },
      async klines(n, tf, endMs, lim) {
        const cnt = Math.min(lim || 1500, 1500), sec = TFSEC[tf];
        const endAt = endMs ? Math.floor(endMs / 1000) : Math.floor(Date.now() / 1000) + sec;
        const j = await net('https://api.kucoin.com/api/v1/market/candles?' + qs({ type: this.iv[tf], symbol: n, startAt: endAt - cnt * sec, endAt }));
        if (!j || !Array.isArray(j.data)) throw new Error('KuCoin ' + ((j && j.msg) || ''));
        // [Zeit, Eröffnung, Schluss, Hoch, Tief, Menge, Umsatz] – neueste zuerst
        return cut(asc(j.data.map(k => ({ t: +k[0], o: +k[1], c: +k[2], h: +k[3], l: +k[4], v: +k[5] }))), endMs);
      }
    },
    {
      id: 'bitget', name: 'Bitget', short: 'Bitget', nat: (b, q) => b + q,
      // „1day“/„1week“ beginnen bei Bitget um 16 Uhr UTC; die „utc“-Varianten um 0 Uhr UTC wie bei Binance (ab 1.61)
      iv: { '1m': '1min', '5m': '5min', '15m': '15min', '1h': '1h', '4h': '4h', '1d': '1Dutc', '1w': '1Wutc' },
      async markets() {
        const j = await net('https://api.bitget.com/api/v2/spot/public/symbols', 30000);
        return (j.data || []).filter(s => s.status === 'online').map(s => [s.baseCoin, s.quoteCoin, s.symbol]);
      },
      async tickers() {
        const j = await net('https://api.bitget.com/api/v2/spot/market/tickers', 25000), m = {};
        for (const x of j.data || []) m[x.symbol] = tk(x.lastPr, x.open, x.high24h, x.low24h, x.quoteVolume, +x.change24h * 100);
        return m;
      },
      async klines(n, tf, endMs, lim) {
        const g = this.iv[tf];
        let j = await net('https://api.bitget.com/api/v2/spot/market/candles?' + qs({ symbol: n, granularity: g, limit: Math.min(lim || 1000, 1000), endTime: endMs || null }));
        // Ältere Kerzen liegen nur in den „history-candles“ (je Abruf höchstens 200)
        if (endMs && j && Array.isArray(j.data) && !j.data.length) j = await net('https://api.bitget.com/api/v2/spot/market/history-candles?' + qs({ symbol: n, granularity: g, endTime: endMs, limit: 200 }));
        if (!j || !Array.isArray(j.data)) throw new Error('Bitget ' + ((j && j.msg) || ''));
        return cut(asc(j.data.map(k => ({ t: Math.floor(+k[0] / 1000), o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] }))), endMs);
      }
    },
    {
      id: 'htx', name: 'HTX', short: 'HTX', nat: (b, q) => (b + q).toLowerCase(), noHistory: true,
      iv: { '1m': '1min', '5m': '5min', '15m': '15min', '1h': '60min', '4h': '4hour', '1d': '1day', '1w': '1week' },
      async markets() {
        const j = await net('https://api.huobi.pro/v1/common/symbols', 30000);
        return (j.data || []).filter(s => s.state === 'online').map(s => [String(s['base-currency']).toUpperCase(), String(s['quote-currency']).toUpperCase(), s.symbol]);
      },
      async tickers() {
        const j = await net('https://api.huobi.pro/market/tickers', 25000), m = {};
        for (const x of j.data || []) m[x.symbol] = tk(x.close, x.open, x.high, x.low, x.vol, NaN);
        return m;
      },
      async klines(n, tf, endMs, lim) {
        if (endMs) return [];   // HTX liefert nur die jüngsten Kerzen (höchstens 2000), kein Nachladen älterer
        const j = await net('https://api.huobi.pro/market/history/kline?' + qs({ symbol: n, period: this.iv[tf], size: Math.min(lim || 2000, 2000) }));
        if (!j || j.status !== 'ok' || !Array.isArray(j.data)) throw new Error('HTX ' + ((j && j['err-msg']) || ''));
        return asc(j.data.map(k => ({ t: +k.id, o: +k.open, h: +k.high, l: +k.low, c: +k.close, v: +k.amount })));
      }
    },
    {
      id: 'kraken', name: 'Kraken', short: 'Kraken', noHistory: true,
      nat: (b, q) => (b === 'BTC' ? 'XBT' : b === 'DOGE' ? 'XDG' : b) + (q === 'BTC' ? 'XBT' : q),
      iv: { '1m': 1, '5m': 5, '15m': 15, '1h': 60, '4h': 240, '1d': 1440, '1w': 10080 },
      async markets() {
        const j = await net('https://api.kraken.com/0/public/AssetPairs', 30000), out = [];
        for (const k in (j.result || {})) {
          const p = j.result[k];
          if (/\.d$/.test(k) || (p.status && p.status !== 'online') || !p.wsname) continue;
          const [b, q] = p.wsname.split('/');
          out.push([fix(b), fix(q), k]);
        }
        return out;
      },
      // Kraken: „o“ ist die Eröffnung des laufenden UTC-Tages, nicht der Kurs vor 24 h
      async tickers() {
        const j = await net('https://api.kraken.com/0/public/Ticker', 25000), m = {};
        for (const k in (j.result || {})) {
          const x = j.result[k];
          m[k] = tk(x.c[0], x.o, x.h[1], x.l[1], (+x.v[1]) * (+x.p[1]), NaN);
        }
        return m;
      },
      async klines(n, tf, endMs) {
        if (endMs) return [];   // Kraken liefert nur die letzten 720 Kerzen
        const j = await net('https://api.kraken.com/0/public/OHLC?' + qs({ pair: n, interval: this.iv[tf] }));
        if (!j || (j.error && j.error.length) || !j.result) throw new Error('Kraken ' + ((j && j.error && j.error[0]) || ''));
        const key = Object.keys(j.result).find(k => k !== 'last');
        return asc((j.result[key] || []).map(k => ({ t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[6] })));
      }
    },
    {
      id: 'bitvavo', name: 'Bitvavo', short: 'Bitvavo', nat: (b, q) => b + '-' + q,
      iv: { '1m': '1m', '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h', '1d': '1d' },
      async markets() {
        const a = await net('https://api.bitvavo.com/v2/markets', 30000);
        return a.filter(s => s.status === 'trading').map(s => [s.base, s.quote, s.market]);
      },
      async tickers() {
        const a = await net('https://api.bitvavo.com/v2/ticker/24h', 25000), m = {};
        for (const x of a) if (x.market && x.last != null) m[x.market] = tk(x.last, x.open, x.high, x.low, x.volumeQuote, NaN);
        return m;
      },
      async klines(n, tf, endMs, lim) {
        const wk = tf === '1w', iv = wk ? '1d' : this.iv[tf];   // Bitvavo hat keine Wochenkerzen: aus Tageskerzen bilden
        const a = await net(`https://api.bitvavo.com/v2/${encodeURIComponent(n)}/candles?` + qs({ interval: iv, limit: wk ? 1440 : Math.min(lim || 1440, 1440), end: endMs || null }));
        if (!Array.isArray(a)) throw new Error('Bitvavo ' + ((a && a.error) || ''));
        const bars = asc(a.map(k => ({ t: Math.floor(+k[0] / 1000), o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] })));
        return wk ? agg(bars, TFSEC['1w']) : bars;
      }
    },
    {
      id: 'okx', name: 'OKX', short: 'OKX', nat: (b, q) => b + '-' + q,
      iv: { '1m': '1m', '5m': '5m', '15m': '15m', '1h': '1H', '4h': '4H', '1d': '1Dutc', '1w': '1Wutc' },
      async markets() {
        const j = await net('https://www.okx.com/api/v5/public/instruments?instType=SPOT', 30000);
        return (j.data || []).filter(s => s.state === 'live').map(s => [s.baseCcy, s.quoteCcy, s.instId]);
      },
      async tickers() {
        const j = await net('https://www.okx.com/api/v5/market/tickers?instType=SPOT', 25000), m = {};
        for (const x of j.data || []) m[x.instId] = tk(x.last, x.open24h, x.high24h, x.low24h, x.volCcy24h, NaN);
        return m;
      },
      async klines(n, tf, endMs, lim) {
        const want = Math.min(lim || 900, 900), out = [];
        let after = endMs ? endMs + 1 : 0;
        const mk = (ep, c) => `https://www.okx.com/api/v5/market/${ep}?` + qs({ instId: n, bar: this.iv[tf], limit: c, after: after || null });
        for (let page = 0; page < 3 && out.length < want; page++) {
          let j;
          try {
            j = await net(mk('candles', Math.min(300, want)));
            if (j && j.code === '0' && Array.isArray(j.data) && !j.data.length && after) j = await net(mk('history-candles', 100));
            if (!j || j.code !== '0' || !Array.isArray(j.data)) throw new Error('OKX ' + ((j && j.msg) || ''));
          } catch (e) { if (out.length) break; throw e; }
          if (!j.data.length) break;
          for (const k of j.data) out.push({ t: Math.floor(+k[0] / 1000), o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] });
          after = +j.data[j.data.length - 1][0];
        }
        return asc(out);
      }
    },
    {
      id: 'coinbase', name: 'Coinbase', short: 'Coinbase', nat: (b, q) => b + '-' + q,
      async markets() {
        const a = await net('https://api.exchange.coinbase.com/products', 30000);
        return a.filter(s => s.status === 'online' && !s.trading_disabled).map(s => [s.base_currency, s.quote_currency, s.id]);
      },
      // Coinbase Exchange hat keinen Sammel-Ticker: Kurs und 24h-% aus der öffentlichen Produktliste von Coinbase Advanced
      async tickers() {
        const j = await net('https://api.coinbase.com/api/v3/brokerage/market/products?product_type=SPOT', 25000), m = {};
        for (const x of j.products || []) {
          const p = +x.price; if (!(p > 0)) continue;
          m[x.product_id] = tk(p, NaN, NaN, NaN, (+x.volume_24h) * p, +x.price_percentage_change_24h);
        }
        return m;
      },
      // Höchstens 300 Kerzen je Abruf, nur 1m/5m/15m/1h/1T – 4h und 1W werden aus 1h bzw. 1T gebildet
      async klines(n, tf, endMs) {
        const base = tf === '4h' ? '1h' : tf === '1w' ? '1d' : tf, g = TFSEC[base], pages = base === tf ? 1 : 4;
        let end = endMs ? Math.floor(endMs / 1000) : Math.floor(Date.now() / 1000) + g, all = [];
        for (let p = 0; p < pages; p++) {
          const start = end - 300 * g;
          const a = await net(`https://api.exchange.coinbase.com/products/${encodeURIComponent(n)}/candles?` + qs({ granularity: g, start: new Date(start * 1000).toISOString(), end: new Date(end * 1000).toISOString() }));
          if (!Array.isArray(a)) throw new Error('Coinbase ' + ((a && a.message) || ''));
          if (!a.length) break;
          all = a.map(k => ({ t: +k[0], l: +k[1], h: +k[2], o: +k[3], c: +k[4], v: +k[5] })).concat(all);
          end = start - 1;
        }
        const bars = cut(asc(all), endMs);
        return base === tf ? bars : agg(bars, TFSEC[tf]);
      }
    },
    {
      id: 'cdc', name: 'Crypto.com', short: 'Crypto.com', nat: (b, q) => b + '_' + q,
      iv: { '1m': '1m', '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h', '1d': '1D', '1w': '7D' },
      async markets() {
        const j = await net('https://api.crypto.com/exchange/v1/public/get-instruments', 30000);
        return ((j.result && j.result.data) || []).filter(s => s.inst_type === 'CCY_PAIR' && s.tradable !== false).map(s => [s.base_ccy, s.quote_ccy, s.symbol]);
      },
      async tickers() {
        const j = await net('https://api.crypto.com/exchange/v1/public/get-tickers', 25000), m = {};
        for (const x of (j.result && j.result.data) || []) if (x.i && x.a != null) m[x.i] = tk(x.a, NaN, x.h, x.l, x.vv, +x.c * 100);
        return m;
      },
      async klines(n, tf, endMs, lim) {
        const j = await net('https://api.crypto.com/exchange/v1/public/get-candlestick?' + qs({ instrument_name: n, timeframe: this.iv[tf], count: Math.min(lim || 300, 300), end_ts: endMs || null }));
        const d = j && j.result && j.result.data;
        if (!Array.isArray(d)) throw new Error('Crypto.com ' + ((j && j.message) || ''));
        return cut(asc(d.map(k => ({ t: Math.floor(+k.t / 1000), o: +k.o, h: +k.h, l: +k.l, c: +k.c, v: +k.v }))), endMs);
      }
    }
  ];
  const byId = {};
  EX.forEach(x => { byId[x.id] = x; });

  /* ---------- Marktlisten (je Börse 12 h im Speicher des Geräts, ohne Präfix „tradsee.“ → nicht in Sicherungen) ---------- */
  const MK = id => 'chartsee.cache.mk.' + id, MAX_AGE = 12 * 3600 * 1000;
  const mk = {}, natMap = {}, loading = {};
  function setMk(id, l, t) {
    mk[id] = { t: t || Date.now(), l };
    const m = {}; for (const [b, q, n] of l) m[b + '/' + q] = n;
    natMap[id] = m;
  }
  EX.forEach(x => { try { const c = JSON.parse(localStorage.getItem(MK(x.id)) || 'null'); if (c && Array.isArray(c.l) && c.l.length) setMk(x.id, c.l, c.t); } catch (e) { } });
  function ensureMarkets(id, force) {
    if (loading[id]) return loading[id];
    const c = mk[id];
    if (!force && c && Date.now() - c.t < MAX_AGE) return Promise.resolve(true);
    loading[id] = byId[id].markets().then(raw => {
      const l = raw.filter(r => r[0] && r[1] && r[2]).map(([b, q, n]) => [String(b).toUpperCase(), String(q).toUpperCase(), String(n)]);
      if (!l.length) return false;
      setMk(id, l);
      try { localStorage.setItem(MK(id), JSON.stringify({ t: mk[id].t, l })); } catch (e) { }
      return true;
    }).catch(() => false).finally(() => { delete loading[id]; });
    return loading[id];
  }

  /* ---------- Ticker (je Börse ein Sammelabruf, 20 s zwischengespeichert) ---------- */
  const tcache = {};
  function tickers(id) {
    const c = tcache[id] || (tcache[id] = { t: 0, m: null, p: null });
    if (c.p) return c.p;
    if (c.m && Date.now() - c.t < 20000) return Promise.resolve(c.m);
    c.p = byId[id].tickers().then(m => { c.t = Date.now(); c.m = m; return m; }).finally(() => { c.p = null; });
    return c.p;
  }

  /* ---------- Symbol-Kennungen ---------- */
  const key = (id, b, q) => id + ':' + b + '/' + q;
  function parse(s) {
    const m = /^([a-z0-9]+):([^/]+)\/(.+)$/.exec(String(s || ''));
    if (!m || !byId[m[1]]) return null;
    const x = byId[m[1]], b = m[2], q = m[3];
    return { ex: x, b, q, n: (natMap[x.id] && natMap[x.id][b + '/' + q]) || x.nat(b, q) };
  }
  // Fremdmärkte als Liste { s, b, q, x } für Suche und Watchlist
  function allMarkets() {
    const out = [];
    for (const x of EX) { const c = mk[x.id]; if (c) for (const [b, q] of c.l) out.push({ s: key(x.id, b, q), b, q, x: x.id }); }
    return out;
  }

  root.ChartseeEx = {
    list: EX, byId, parse, key, agg, net, TFSEC,
    isExt: s => !!parse(s),
    label: s => { const p = parse(s); return p ? p.ex.short : 'Binance'; },
    allMarkets,
    loadedCount: () => EX.filter(x => mk[x.id]).length,
    loading: () => Object.keys(loading).length > 0,
    ensureAll(force, onEach) {
      return Promise.all(EX.map(x => ensureMarkets(x.id, force).then(ok => { if (ok && onEach) try { onEach(x.id); } catch (e) { } return ok; })));
    },
    async klines(s, tf, endMs, lim) {
      const p = parse(s); if (!p) throw new Error('Symbol');
      const r = await p.ex.klines(p.n, tf, endMs || 0, lim);
      r.src = p.ex.name;
      return r;
    },
    async ticker(s) {
      const p = parse(s); if (!p) return null;
      const m = await tickers(p.ex.id), t = m && m[p.n];
      return t ? Object.assign({ symbol: s }, t) : null;
    },
    /* Alle Ticker einer Börse, umgeschlüsselt auf die App-Kennung */
    async tickersOf(id) {
      const m = await tickers(id), c = mk[id], out = [];
      if (!m || !c) return out;
      for (const [b, q, n] of c.l) { const t = m[n]; if (t) out.push(Object.assign({ symbol: key(id, b, q) }, t)); }
      return out;
    },
    /* Tageswerte seit 0 Uhr Ortszeit aus 15-Minuten-Kerzen der jeweiligen Börse */
    async dayStats(s, t0) {
      const n = Math.ceil((Date.now() - t0) / 900000) + 1;
      const a = (await this.klines(s, '15m', 0, Math.min(Math.max(n, 4), 100))).filter(b => b.t * 1000 >= t0);
      if (!a.length) return null;
      let h = -Infinity, l = Infinity;
      for (const b of a) { if (b.h > h) h = b.h; if (b.l < l) l = b.l; }
      return { o: a[0].o, h, l, from: a[0].t * 1000 };
    }
  };
})(window);
