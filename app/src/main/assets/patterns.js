/* Chartsee – automatische Chartmustererkennung (regelbasiert, zeitrahmen-unabhängig)
   Alle Schwellen sind relativ zur Musterhöhe bzw. zur ATR. Dadurch funktioniert dieselbe Logik auf 1m bis 1W.
   Erkannt werden: Doppel-/Dreifach-Top und -Boden, Kopf-Schulter-Formationen (auch invers),
   Dreiecke (auf-/absteigend/symmetrisch), Keile, Kanäle, Rechtecke, Flaggen und Wimpel. */
(function (root) {
  'use strict';

  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  const GROUPS = {
    rev:  { name: (EN ? 'Reversal patterns' : 'Umkehrformationen'), sub: (EN ? 'Double/triple top and bottom, head and shoulders' : 'Doppel-/Dreifach-Top und -Boden, Kopf-Schulter') },
    tri:  { name: (EN ? 'Triangles and wedges' : 'Dreiecke und Keile'), sub: (EN ? 'Ascending/descending, symmetrical, rising/falling wedge' : 'Auf-/absteigend, symmetrisch, steigender/fallender Keil') },
    chan: { name: (EN ? 'Channels and rectangles' : 'Kanäle und Rechtecke'), sub: (EN ? 'Trend channels and sideways range' : 'Trendkanäle und Seitwärtsrange') },
    flag: { name: (EN ? 'Flags and pennants' : 'Flaggen und Wimpel'), sub: (EN ? 'Trend continuation after a strong move' : 'Trendfortsetzung nach starker Bewegung') }
  };
  const SCALES = {
    all: [2.5, 4, 6.5, 10],
    fine: [2, 3],
    normal: [3.5, 5],
    coarse: [6.5, 10, 15]
  };
  const STATUS = { forming: (EN ? 'Forming' : 'Entsteht'), confirmed: (EN ? 'Broken out' : 'Ausgebrochen'), hit: (EN ? 'Target reached' : 'Ziel erreicht'), failed: (EN ? 'Failed' : 'Gescheitert') };

  function pivotsOf(bars, mult) {
    const EW = root.TradseeElliott;
    return EW.zigzag(bars, mult);
  }

  /* ---------- Hauptfunktion ---------- */
  function detect(bars, opts) {
    opts = opts || {};
    const EW = root.TradseeElliott;
    if (!EW) return { ok: false, reason: (EN ? 'Elliott module missing' : 'Elliott-Modul fehlt'), patterns: [] };
    const n = bars ? bars.length : 0;
    if (n < 60) return { ok: false, reason: (EN ? 'Not enough price data (' : 'Zu wenig Kursdaten (') + n + (EN ? ' candles)' : ' Kerzen)'), patterns: [] };
    const groups = Object.assign({ rev: true, tri: true, chan: true, flag: true }, opts.groups || {});
    const scales = SCALES[opts.sens] || SCALES.all;
    const minScore = opts.minScore == null ? 0.55 : opts.minScore;
    const maxAge = opts.maxAge || 150;
    const tfSec = opts.tfSec || (n > 1 ? bars[n - 1].t - bars[n - 2].t : 60) || 60;
    const A = EW.atr(bars, 14);
    const atrNow = A[n - 1] || 0;

    const tAt = i => i <= n - 1 ? bars[Math.max(0, Math.round(i))].t : bars[n - 1].t + Math.round(i - (n - 1)) * tfSec;
    const pt = (i, p) => ({ t: tAt(i), p });

    /* Status nach dem Muster: Ausbruch suchen. brk(j) liefert +1 / -1 / 0 für Bar j. */
    const scanBreak = (from, brk, stop) => {
      const end = Math.min(n - 1, stop == null ? n - 1 : stop);
      for (let j = from; j <= end; j++) { const r = brk(j); if (r) return { j, d: r }; }
      return null;
    };

    const cands = [];
    const add = c => { if (c.score >= minScore - 0.1) cands.push(c); };

    for (const mult of scales) {
      const L = pivotsOf(bars, mult);
      const m = L.length;
      if (m < 4) continue;

      /* ----- Umkehrformationen ----- */
      if (groups.rev) {
        for (let e = 2; e < m; e++) {
          doubleTop(L, e, 'H');
          doubleTop(L, e, 'L');
          if (e >= 4) { tripleTop(L, e, 'H'); tripleTop(L, e, 'L'); headShoulders(L, e, 'H'); headShoulders(L, e, 'L'); }
        }
      }
      /* ----- Linienmuster ----- */
      if (groups.tri || groups.chan || groups.flag) {
        for (let e = 3; e < m; e++) for (let k = 4; k <= 8; k++) { const s = e - k + 1; if (s >= 0) lineBased(L, s, e); }
      }
    }

    /* Doppel-Top / Doppel-Boden: a, b, c = Gipfel – Tal – Gipfel (bzw. gespiegelt) */
    function doubleTop(L, e, type) {
      const a = L[e - 2], b = L[e - 1], c = L[e];
      if (a.type !== type || c.type !== type) return;
      const top = type === 'H';
      const p1 = a.p, p2 = c.p, mid = b.p;
      const h = top ? Math.min(p1, p2) - mid : mid - Math.max(p1, p2);   // Höhe zwischen Gipfel und Tal
      if (!(h > 0) || h < 3.5 * atrNow) return;
      const diff = Math.abs(p1 - p2) / h;
      if (diff > 0.18) return;
      const span = c.i - a.i;
      if (span < 8) return;
      const r = (b.i - a.i) / Math.max(1, c.i - b.i);
      if (r < 0.3 || r > 3.3) return;
      const pre = e >= 3 ? L[e - 3] : null;
      if (!pre) return;
      const lead = top ? (a.p - pre.p) : (pre.p - a.p);          // Anlauf in Musterrichtung
      if (lead < 0.8 * h) return;
      const level = mid;
      const peak = top ? Math.max(p1, p2) : Math.min(p1, p2);
      const brk = scanBreak(c.i + 1, j => top ? (bars[j].c < level ? -1 : 0) : (bars[j].c > level ? 1 : 0));
      const fail = scanBreak(c.i + 1, j => (top ? bars[j].c > peak + 0.25 * h : bars[j].c < peak - 0.25 * h) ? 1 : 0);
      const target = top ? level - h : level + h;
      const dir = top ? -1 : 1;
      const st = statusOf(brk, fail, target, dir, c.i);
      const score = 0.38 * (1 - diff / 0.18) + 0.3 * clamp(lead / (1.5 * h), 0, 1) +
        0.16 * (1 - Math.min(1, Math.abs(Math.log(r)) / Math.log(3.3))) + 0.16 * clamp(h / (3 * atrNow), 0, 1);
      const endI = st.breakI != null ? st.breakI : n - 1;
      add({
        type: top ? 'dtop' : 'dbot', name: top ? (EN ? 'Double top' : 'Doppeltop') : (EN ? 'Double bottom' : 'Doppelboden'), group: 'rev', dir, status: st.status,
        score: score * (c.prov ? 0.92 : 1), i0: a.i, i1: c.i, iEnd: endI, breakI: st.breakI, level, target,
        pts: [a, b, c].map((q, idx) => ({ t: q.t, p: q.p, type: q.type, tentative: idx === 2 && !!c.prov })),
        lines: [{ kind: 'neck', a: pt(a.i, level), b: pt(Math.max(c.i, endI), level) }],
        info: (EN ? `Neckline ${fmtP(level)}` : `Nackenlinie ${fmtP(level)}`)
      });
    }

    /* Dreifach-Top / Dreifach-Boden */
    function tripleTop(L, e, type) {
      const q = L.slice(e - 4, e + 1);
      if (q[0].type !== type) return;
      const top = type === 'H';
      const peaks = [q[0].p, q[2].p, q[4].p], troughs = [q[1].p, q[3].p];
      const pMax = Math.max(...peaks), pMin = Math.min(...peaks);
      const tAvg = (troughs[0] + troughs[1]) / 2, pAvg = (peaks[0] + peaks[1] + peaks[2]) / 3;
      const h = top ? pAvg - tAvg : tAvg - pAvg;
      if (!(h > 0) || h < 3.5 * atrNow) return;
      if ((pMax - pMin) / h > 0.22) return;
      if (Math.abs(troughs[0] - troughs[1]) / h > 0.3) return;
      const pre = e >= 5 ? L[e - 5] : null;
      if (!pre) return;
      const lead = top ? (q[0].p - pre.p) : (pre.p - q[0].p);
      if (lead < 0.8 * h) return;
      const level = top ? Math.min(...troughs) : Math.max(...troughs);
      const ext = top ? pMax : pMin;
      const brk = scanBreak(q[4].i + 1, j => top ? (bars[j].c < level ? -1 : 0) : (bars[j].c > level ? 1 : 0));
      const fail = scanBreak(q[4].i + 1, j => (top ? bars[j].c > ext + 0.25 * h : bars[j].c < ext - 0.25 * h) ? 1 : 0);
      const target = top ? level - h : level + h;
      const dir = top ? -1 : 1;
      const st = statusOf(brk, fail, target, dir, q[4].i);
      const score = 1.05 * (0.4 * (1 - (pMax - pMin) / h / 0.22) + 0.2 * (1 - Math.abs(troughs[0] - troughs[1]) / h / 0.3) +
        0.25 * clamp(lead / (1.5 * h), 0, 1) + 0.15 * clamp(h / (3 * atrNow), 0, 1));
      const endI = st.breakI != null ? st.breakI : n - 1;
      add({
        type: top ? 'ttop' : 'tbot', name: top ? (EN ? 'Triple top' : 'Dreifachtop') : (EN ? 'Triple bottom' : 'Dreifachboden'), group: 'rev', dir, status: st.status,
        score: Math.min(0.98, score) * (q[4].prov ? 0.92 : 1), i0: q[0].i, i1: q[4].i, iEnd: endI, breakI: st.breakI, level, target,
        pts: q.map((x, idx) => ({ t: x.t, p: x.p, type: x.type, tentative: idx === 4 && !!x.prov })),
        lines: [{ kind: 'neck', a: pt(q[0].i, level), b: pt(Math.max(q[4].i, endI), level) }],
        info: (EN ? `Neckline ${fmtP(level)}` : `Nackenlinie ${fmtP(level)}`)
      });
    }

    /* Kopf-Schulter-Formation (type 'H' = klassisch, 'L' = invers) */
    function headShoulders(L, e, type) {
      const q = L.slice(e - 4, e + 1);
      if (q[0].type !== type) return;
      const top = type === 'H', sg = top ? 1 : -1;
      const [ls, b, hd, d, rs] = q;
      if (!(sg * hd.p > sg * ls.p && sg * hd.p > sg * rs.p)) return;
      const slope = (d.p - b.p) / (d.i - b.i);
      const neckAt = i => b.p + slope * (i - b.i);
      const h = sg * (hd.p - neckAt(hd.i));
      if (!(h > 0) || h < 4 * atrNow) return;
      const hLs = sg * (ls.p - neckAt(ls.i)), hRs = sg * (rs.p - neckAt(rs.i));
      if (hLs < 0.25 * h || hRs < 0.25 * h) return;               // Schultern müssen deutlich über der Nackenlinie liegen
      if (sg * hd.p - Math.max(sg * ls.p, sg * rs.p) < 0.12 * h) return;   // Kopf klar extremer als beide Schultern
      const shDiff = Math.abs(ls.p - rs.p) / h;
      if (shDiff > 0.3) return;
      if (Math.abs(slope * (d.i - b.i)) > 0.5 * h) return;         // Nackenlinie nicht zu steil
      const tl = hd.i - ls.i, tr = rs.i - hd.i;
      const tr1 = tl / Math.max(1, tr);
      if (tr1 < 0.4 || tr1 > 2.5) return;
      const pre = e >= 5 ? L[e - 5] : null;
      if (!pre) return;
      const lead = top ? (ls.p - pre.p) : (pre.p - ls.p);
      if (lead < 0.6 * h) return;
      const brk = scanBreak(rs.i + 1, j => top ? (bars[j].c < neckAt(j) ? -1 : 0) : (bars[j].c > neckAt(j) ? 1 : 0));
      const fail = scanBreak(rs.i + 1, j => (top ? bars[j].c > hd.p : bars[j].c < hd.p) ? 1 : 0);
      const ref = brk ? brk.j : n - 1;
      const target = neckAt(ref) - sg * h;
      const dir = top ? -1 : 1;
      const st = statusOf(brk, fail, target, dir, rs.i);
      const score = 0.3 * (1 - shDiff / 0.3) + 0.2 * clamp((hd.p * sg - Math.max(ls.p * sg, rs.p * sg)) / (0.5 * h), 0, 1) +
        0.15 * (1 - Math.abs(slope * (d.i - b.i)) / (0.5 * h)) + 0.15 * (1 - Math.min(1, Math.abs(Math.log(tr1)) / Math.log(2.5))) +
        0.1 * clamp(lead / (1.2 * h), 0, 1) + 0.1 * clamp(h / (3 * atrNow), 0, 1);
      const endI = st.breakI != null ? st.breakI : n - 1;
      const neckEnd = Math.max(rs.i + 1, endI);
      add({
        type: top ? 'hs' : 'ihs', name: top ? (EN ? 'Head and shoulders' : 'Kopf-Schulter-Formation') : (EN ? 'Inverse head and shoulders' : 'Inverse Kopf-Schulter'), group: 'rev', dir, status: st.status,
        score: Math.min(0.98, score * 1.06) * (rs.prov ? 0.92 : 1), i0: ls.i, i1: rs.i, iEnd: endI, breakI: st.breakI, level: neckAt(rs.i), target,
        pts: q.map((x, idx) => ({ t: x.t, p: x.p, type: x.type, tentative: idx === 4 && !!x.prov, label: ['LS', '', 'K', '', 'RS'][idx] })),
        lines: [{ kind: 'neck', a: pt(b.i, b.p), b: pt(neckEnd, neckAt(neckEnd)) }],
        info: (EN ? `Neckline ${fmtP(neckAt(rs.i))}` : `Nackenlinie ${fmtP(neckAt(rs.i))}`)
      });
    }

    /* Dreiecke, Keile, Kanäle, Rechtecke, Flaggen, Wimpel: Trendlinien durch die Hochs und Tiefs eines Pivot-Fensters */
    function lineBased(L, s, e) {
      const P = L.slice(s, e + 1);
      const H = P.filter(x => x.type === 'H'), Lo = P.filter(x => x.type === 'L');
      if (H.length < 2 || Lo.length < 2) return;
      const i0 = P[0].i, i1 = P[P.length - 1].i, len = i1 - i0;
      if (len < 12) return;
      const hA = H[0], hB = H[H.length - 1], lA = Lo[0], lB = Lo[Lo.length - 1];
      if (hB.i === hA.i || lB.i === lA.i) return;
      const us = (hB.p - hA.p) / (hB.i - hA.i), ls = (lB.p - lA.p) / (lB.i - lA.i);
      const up = i => hA.p + us * (i - hA.i), lo = i => lA.p + ls * (i - lA.i);
      const wS = up(i0) - lo(i0), wE = up(i1) - lo(i1);
      if (!(wS > 0) || !(wE > 0.08 * wS)) return;
      const avgW = (wS + wE) / 2;
      if (avgW < 2.5 * atrNow) return;
      /* mittlere Berührungspunkte müssen nahe an der jeweiligen Linie liegen */
      const tol = 0.14 * avgW;
      let dev = 0;
      for (const x of H) { const dv = x.p - up(x.i); if (dv > tol) return; dev = Math.max(dev, Math.abs(dv)); }
      for (const x of Lo) { const dv = lo(x.i) - x.p; if (dv > tol) return; dev = Math.max(dev, Math.abs(dv)); }
      /* Kurs bleibt (bis auf Ausreißer) zwischen den Linien */
      let out = 0;
      for (let i = i0; i <= i1; i++) { const cl = bars[i].c; if (cl > up(i) + 0.08 * avgW || cl < lo(i) - 0.08 * avgW) out++; }
      if (out / (len + 1) > 0.06) return;
      const su = (up(i1) - up(i0)) / avgW, sl = (lo(i1) - lo(i0)) / avgW, conv = wE / wS;
      let type = null, name = '', grp = 'tri', dir = 0;
      if (conv < 0.72) {
        if (Math.abs(su) < 0.18 && sl > 0.18) { type = 'asc'; name = (EN ? 'Ascending triangle' : 'Aufsteigendes Dreieck'); dir = 1; }
        else if (Math.abs(sl) < 0.18 && su < -0.18) { type = 'desc'; name = (EN ? 'Descending triangle' : 'Absteigendes Dreieck'); dir = -1; }
        else if (su < -0.18 && sl > 0.18) { type = 'sym'; name = (EN ? 'Symmetrical triangle' : 'Symmetrisches Dreieck'); dir = 0; }
        else if (su > 0.1 && sl > 0.1 && sl > su) { type = 'rwedge'; name = (EN ? 'Rising wedge' : 'Steigender Keil'); dir = -1; }
        else if (su < -0.1 && sl < -0.1 && su < sl) { type = 'fwedge'; name = (EN ? 'Falling wedge' : 'Fallender Keil'); dir = 1; }
      } else if (conv >= 0.75 && conv <= 1.3) {
        grp = 'chan';
        if (Math.abs(su) < 0.2 && Math.abs(sl) < 0.2) { type = 'rect'; name = (EN ? 'Rectangle (range)' : 'Rechteck (Range)'); dir = 0; }
        else if (su > 0.25 && sl > 0.25) { type = 'upch'; name = (EN ? 'Up channel' : 'Aufwärtskanal'); dir = 1; }
        else if (su < -0.25 && sl < -0.25) { type = 'dnch'; name = (EN ? 'Down channel' : 'Abwärtskanal'); dir = -1; }
      }
      if (!type) return;
      /* Flagge / Wimpel: starke Vorbewegung (Fahnenstange) unmittelbar vor dem Fenster */
      const lead = s > 0 ? L[s - 1] : null;
      let pole = 0, poleDir = 0;
      if (lead) {
        pole = Math.abs(P[0].p - lead.p); poleDir = Math.sign(P[0].p - lead.p);
        const poleBars = P[0].i - lead.i;
        if (pole >= 2.2 * avgW && len <= 2 * poleBars + 10 && poleDir) {
          const against = (poleDir > 0 && (su < 0.05 && sl < 0.05)) || (poleDir < 0 && (su > -0.05 && sl > -0.05));
          if ((type === 'dnch' || type === 'upch' || type === 'rect') && against && conv >= 0.75) {
            type = poleDir > 0 ? 'bflag' : 'sflag'; name = poleDir > 0 ? (EN ? 'Bull flag' : 'Bullische Flagge') : (EN ? 'Bear flag' : 'Bärische Flagge'); grp = 'flag'; dir = poleDir;
          } else if (type === 'sym') {
            type = poleDir > 0 ? 'bpen' : 'spen'; name = poleDir > 0 ? (EN ? 'Bull pennant' : 'Bullischer Wimpel') : (EN ? 'Bear pennant' : 'Bärischer Wimpel'); grp = 'flag'; dir = poleDir;
          }
        }
      }
      if (!groups[grp]) return;
      if (grp !== 'flag' && avgW < 4 * atrNow) return;            // Flaggen dürfen enger sein als andere Muster
      /* Ausbruch bzw. Ablauf */
      const apex = (us - ls) !== 0 ? i1 + (up(i1) - lo(i1)) / (ls - us) : Infinity;
      const stop = conv < 0.99 && isFinite(apex) && apex > i1 ? Math.floor(apex) : n - 1;
      const bd = 0.04 * avgW;
      const brk = scanBreak(i1 + 1, j => bars[j].c > up(j) + bd ? 1 : bars[j].c < lo(j) - bd ? -1 : 0, stop);
      if (!brk) {
        if (n - 1 > stop) return;                                  // Spitze erreicht, kein Ausbruch: Muster abgelaufen
        if (n - 1 - i1 > Math.max(len, 20)) return;                // zu lange ohne Folgekerzen: veraltet
      }
      const bi = brk ? brk.j : null;
      const bdir = brk ? brk.d : 0;
      let status = brk ? 'confirmed' : 'forming';
      const endI = bi != null ? bi : n - 1;
      const level = bdir > 0 ? up(endI) : bdir < 0 ? lo(endI) : null;
      const wBase = Math.max(wS, avgW);
      let target = null;
      if (bdir) {
        const flagBased = (grp === 'flag');
        target = flagBased ? (bdir > 0 ? level + pole : level - pole) : (bdir > 0 ? level + wBase : level - wBase);
        const reached = scanBreak(bi + 1, j => bdir > 0 ? (bars[j].h >= target ? 1 : 0) : (bars[j].l <= target ? 1 : 0));
        if (reached) status = 'hit';
        else if (bdir !== dir && dir !== 0) status = 'confirmed';
        /* Fehlausbruch: Kurs fällt zurück in die Formation und schließt jenseits der Gegenlinie */
        const back = scanBreak(bi + 1, j => bdir > 0 ? (bars[j].c < lo(j) ? 1 : 0) : (bars[j].c > up(j) ? 1 : 0), stop);
        if (back && status !== 'hit') status = 'failed';
      }                                                            // Ziel gibt es erst nach bestätigtem Ausbruch
      const touches = P.length;
      if (touches < 5 && (grp === 'chan' || len < 20)) return;    // Kanäle brauchen mindestens 5 Berührungspunkte
      const touchS = clamp((touches - 3) / 3, 0, 1);
      const fit = 1 - Math.min(1, dev / tol);
      const sizeS = clamp(avgW / (4 * atrNow), 0, 1);
      const cont = 1 - Math.min(1, (out / (len + 1)) / 0.06);
      let score = 0.32 * touchS + 0.3 * (0.4 + 0.6 * fit) + 0.14 * sizeS + 0.12 * cont + 0.12 * clamp(len / 30, 0, 1);
      if (grp === 'flag') score += 0.05;
      if (P[P.length - 1].prov) score *= 0.95;
      const lines = [
        { kind: 'upper', a: pt(i0, up(i0)), b: pt(endI, up(endI)) },
        { kind: 'lower', a: pt(i0, lo(i0)), b: pt(endI, lo(endI)) }
      ];
      add({
        type, name, group: grp, dir: bdir || dir, bias: dir, status, score: Math.min(0.97, score), i0, i1, iEnd: endI, breakI: bi,
        level, target,
        pts: P.map((x, idx) => ({ t: x.t, p: x.p, type: x.type, tentative: idx === P.length - 1 && !!x.prov })),
        lines, fill: true,
        info: (EN ? `Upper line ${fmtP(up(n - 1))} · lower line ${fmtP(lo(n - 1))}` : `Obere Linie ${fmtP(up(n - 1))} · untere Linie ${fmtP(lo(n - 1))}`)
      });
    }

    function statusOf(brk, fail, target, dir, fromI) {
      let status = 'forming', breakI = null;
      if (brk) {
        breakI = brk.j; status = 'confirmed';
        const reached = scanBreak(brk.j + 1, j => dir > 0 ? (bars[j].h >= target ? 1 : 0) : (bars[j].l <= target ? 1 : 0));
        if (reached) status = 'hit';
        if (fail && fail.j > brk.j && status !== 'hit') status = 'failed';
      } else if (fail) status = 'failed';
      return { status, breakI };
    }

    function fmtP(p) {
      const a = Math.abs(p), d = a >= 100 ? 2 : a >= 10 ? 3 : a >= 1 ? 4 : a >= 0.1 ? 5 : a >= 0.01 ? 6 : 8;
      return p.toFixed(d).replace('.', EN ? '.' : ',');
    }

    /* ---------- Auswahl: beste Muster, Überlappungen entfernen ---------- */
    cands.sort((a, b) => b.score - a.score);
    const kept = [];
    const family = c => c.group === 'rev' ? 'rev' : 'line';      // Dreiecke, Keile, Kanäle, Flaggen sind untereinander Alternativen
    for (const c of cands) {
      if (c.score < minScore) continue;
      const ref = c.breakI != null ? c.breakI : c.i1;
      if (n - 1 - ref > maxAge) continue;                                        // zu alt
      if (c.status === 'forming' && n - 1 - c.i1 > Math.max(40, c.i1 - c.i0)) continue;   // entsteht nicht mehr
      if (c.status === 'failed' && n - 1 - ref > maxAge / 2) continue;
      let drop = false;
      for (let q = 0; q < kept.length; q++) {
        const k = kept[q];
        const ov = Math.min(c.i1, k.i1) - Math.max(c.i0, k.i0);
        if (ov <= 0) continue;
        const f = ov / Math.max(1, Math.min(c.i1 - c.i0, k.i1 - k.i0));
        const ratio = (c.i1 - c.i0) / Math.max(1, k.i1 - k.i0);
        const same = c.type === k.type || family(c) === family(k);
        /* gleiche Familie: Alternativen, nur eine bleibt. Verschiedene Familien dürfen verschachtelt sein (z. B. Doppeltop im Dreieck) */
        if (same ? f > 0.55 : (f > 0.85 && ratio < 1.3 && ratio > 1 / 1.3)) { drop = true; break; }
      }
      if (!drop) kept.push(c);
    }
    const active = c => c.status === 'forming' || ((c.status === 'confirmed' || c.status === 'hit') && n - 1 - (c.breakI != null ? c.breakI : c.i1) <= 40);
    kept.sort((a, b) => (active(b) - active(a)) || (b.i1 - a.i1) || (b.score - a.score));
    for (const k of kept) {
      k.t0 = bars[k.i0].t; k.t1 = bars[k.i1].t; k.active = active(k);
      k.id = k.type + '@' + k.t0;                                  // stabil über Aktualisierungen hinweg
      k.breakT = k.breakI != null ? bars[k.breakI].t : null;
      k.statusText = STATUS[k.status];
      k.pct = Math.round(Math.min(1, k.score) * 100);
      k.arrow = k.dir > 0 ? '▲' : k.dir < 0 ? '▼' : '◆';
      k.label = `${k.name} ${k.pct} %` + (k.status === 'confirmed' ? (k.dir > 0 ? ' ↑' : k.dir < 0 ? ' ↓' : '') : k.status === 'hit' ? ' ✓' : k.status === 'failed' ? ' ✗' : '');
    }
    return { ok: true, patterns: kept, atr: atrNow, bars: n, cands: opts.debug ? cands : undefined };
  }

  root.TradseePatterns = { detect, GROUPS, SCALES, STATUS };
})(typeof window !== 'undefined' ? window : globalThis);
