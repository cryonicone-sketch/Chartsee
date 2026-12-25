/* Chartsee – Elliott-Engine v2, Teil 4: Übergeordnete Zählung (Langfrist-Kontext)
   Zählt auf Wochenkerzen über die gesamte verfügbare Historie, ob der Markt in einem großen Abwärtsimpuls bzw. einer
   Abwärtsdiagonale steckt: [i]-[ii]-[iii]-[iv] abgeschlossen und [v] läuft (oder [i]-[ii] und [iii] läuft).
   Rechnet logarithmisch (prozentuale Wellenlängen), weil langfristige Krypto-Bewegungen ein Vielfaches des Kurses umfassen.
   Ergebnis: Wendepunkte mit Labels [i]…[v], Regelprüfung, Proportionen, Zielzone für die laufende Welle, Grenze aus
   "Welle 3 nie die kürzeste", Invalidierung. Reiner Sachstand, keine Empfehlung. */
(function (root) {
  'use strict';
  const W = root.TradseeWaves;
  const { tri, avg, near } = W;
  const ROM = ['', '[i]', '[ii]', '[iii]', '[iv]', '[v]'];
  const fx = W.fx || ((v, d) => (Math.round(v * Math.pow(10, d)) / Math.pow(10, d)).toString().replace('.', EN ? '.' : ','));
  const pd = W.priceDec || (v => v >= 100 ? 2 : v >= 1 ? 3 : 5);           // Nachkommastellen passend zum Kurs (ab 1.62 auch unter 0,01)
  const pc = r => fx(r * 100, 1) + '%';

  /* Prozent-Zigzag auf Hoch/Tief: Umkehr ab th (z. B. 0,18 = 18 %) */
  function zigzag(bars, th) {
    const out = []; if (bars.length < 3) return out;
    let dir = 0, ext = { i: 0, p: bars[0].h, type: 'H' }, extL = { i: 0, p: bars[0].l, type: 'L' };
    for (let i = 1; i < bars.length; i++) {
      const b = bars[i];
      if (dir >= 0) {
        if (b.h > ext.p) ext = { i, p: b.h, type: 'H' };
        if (dir === 0 && b.l < extL.p) extL = { i, p: b.l, type: 'L' };
        if (b.l <= ext.p * (1 - th) && (dir === 1 || ext.i >= extL.i) && !(ext.i === i && b.c >= b.o)) { out.push(ext); dir = -1; extL = { i, p: b.l, type: 'L' }; continue; }
      }
      if (dir <= 0) {
        if (b.l < extL.p) extL = { i, p: b.l, type: 'L' };
        if (dir === 0 && b.h > ext.p) ext = { i, p: b.h, type: 'H' };
        if (b.h >= extL.p * (1 + th) && (dir === -1 || extL.i >= ext.i) && !(extL.i === i && b.c < b.o)) { out.push(extL); dir = 1; ext = { i, p: b.h, type: 'H' }; }
      }
    }
    out.push(dir === 1 ? ext : extL);                        // letzter (vorläufiger) Extrempunkt
    out[out.length - 1].prov = true;
    return out.map(p => Object.assign(p, { t: bars[p.i].t }));
  }

  const hiIdx = (bars, a, b) => { let k = a; for (let i = a; i <= b; i++) if (bars[i].h > bars[k].h) k = i; return k; };
  const loIdx = (bars, a, b) => { let k = a; for (let i = a; i <= b; i++) if (bars[i].l < bars[k].l) k = i; return k; };

  /* Richtungs-Helfer (ab Version 1.36). d = -1: Abwärtsstruktur (bisheriges Verhalten), d = +1: Aufwärtsstruktur.
     „Gegenpunkte" sind Start, [ii] und [iv] (bei d = -1 Hochs), „Trendpunkte" [i], [iii], [v] (bei d = -1 Tiefs).
     Beide Richtungen rechnen mit denselben Regeln und Verhältnissen; nur die Seiten sind vertauscht. Gespiegelt wird
     bewusst nicht: Eine logarithmische Spiegelung verfälscht die linearen Prüfungen (Diagonale in Kurseinheiten,
     externe Rückläufe), eine lineare die logarithmischen Wellenlängen. */
  function dirOf(d) {
    const dn = d < 0;
    return {
      d, dn,
      CT: dn ? 'H' : 'L', TT: dn ? 'L' : 'H',                     // Typ der Gegen- bzw. Trendpunkte
      exC: dn ? hiIdx : loIdx, exT: dn ? loIdx : hiIdx,           // Extrem der Gegen- bzw. Trendseite in einem Bereich
      pC: (bars, i) => dn ? bars[i].h : bars[i].l, pT: (bars, i) => dn ? bars[i].l : bars[i].h,
      past: (a, b) => dn ? a < b : a > b,                         // a liegt in Trendrichtung jenseits von b
      wl: (a, b) => Math.abs(Math.log(a / b)),                    // Wellenlänge (log)
      Word: dn ? (EN ? 'Downward' : 'Abwärts') : (EN ? 'Upward' : 'Aufwärts'), over: dn ? (EN ? 'above' : 'über') : (EN ? 'below' : 'unter'), rise: dn ? (EN ? 'Rise above the high' : 'Anstieg über das Hoch') : (EN ? 'Drop below the low' : 'Rückgang unter das Tief')
    };
  }

  /* Bewertung einer Struktur aus Gegen-/Trendpunkten (log). Gibt null bei Regelverstoß zurück. d wie oben. */
  function scoreDown(P, d) {
    const D = dirOf(d || -1), k = P.length, L = Math.log;
    const g = (a, b) => D.dn ? L(a / b) : L(b / a);            // Bewegung von a nach b in Trendrichtung (log, mit Vorzeichen)
    const w1 = g(P[0], P[1]); if (!(w1 > 0)) return null;
    const w2 = g(P[2], P[1]), r2 = w2 / w1;
    if (!(r2 > 0 && r2 < 1)) return null;                       // [ii] nie jenseits des Starts von [i]
    const s = [tri(r2, 0.2, 0.5, 0.75, 0.99)];
    const res = { w1, w2, r2 };
    if (k >= 4) {
      if (!D.past(P[3], P[1])) return null;                     // [iii] muss über das Ende von [i] hinaus
      const w3 = g(P[2], P[3]);
      res.w3 = w3; s.push(tri(w3 / w1, 0.6, 1, 2.7, 4.8));
    }
    if (k >= 5) {
      const w4 = g(P[4], P[3]), r4 = w4 / res.w3;
      if (!(r4 > 0 && r4 < 1)) return null;                     // [iv] nie jenseits des Starts von [iii]
      res.w4 = w4; res.r4 = r4;
      res.overlap = D.past(P[1], P[4]);                        // [iv] reicht in den Bereich von [i]
      if (!res.overlap) {
        res.kind = 'imp';
        s.push(tri(r4, 0.1, 0.236, 0.5, 0.8));
        s.push((r2 > 0.5) !== (r4 > 0.5) ? 1 : 0.6);            // Alternation
      } else {
        // Überlappung von [iv] mit [i]: nur als Diagonale zulässig (kontrahierend: [iii] < [i], [iv] < [ii]; expandierend umgekehrt)
        let contr = res.w3 < w1 && w4 < w2, expd = res.w3 > w1 && w4 > w2;
        if (!contr && !expd) {
          // Diagonal-Regeln in Kurseinheiten (linear) – so werden Diagonalen üblicherweise im Chart gemessen.
          // Beispiel SOL: 295,83 → 95,26 → 253,51 → 60,13 → 124,95 ist linear eine kontrahierende Diagonale, logarithmisch nicht.
          const A = Math.abs, l1 = A(P[0] - P[1]), l2 = A(P[2] - P[1]), l3 = A(P[2] - P[3]), l4 = A(P[4] - P[3]);
          contr = l3 < l1 && l4 < l2; expd = l3 > l1 && l4 > l2;
          if (!contr && !expd) return null;
          res.lin = true; res.lw3 = l3;
        }
        res.kind = 'diag'; res.diag = contr ? 'kontrahierend' : 'expandierend';
        s.push(tri(r2, 0.4, 0.66, 0.886, 0.99), tri(r4, 0.3, 0.5, 0.886, 0.99));
        s.push(0.75);                                           // Diagonalen sind seltener als Impulse
      }
    } else if (k >= 3) res.kind = 'imp3';
    res.score = avg(s) * (res.lin ? 0.95 : 1);               // nur linear gültige Diagonale leicht abwerten
    return res;
  }

  /* Hauptfunktion je Richtung: bars = Wochenkerzen (aufsteigend), last = aktueller Kurs, d = -1 abwärts / +1 aufwärts.
     early = auch Variante C zählen ([i] abgeschlossen, [ii] läuft). */
  function contextDir(bars, last, d, early) {
    if (!bars || bars.length < 40) return null;
    const D = dirOf(d), n = bars.length;
    last = last > 0 ? last : bars[n - 1].c;
    const all = [];
    for (const th of [0.12, 0.18, 0.25]) {
      const Z = zigzag(bars, th);
      if (Z.length < 3) continue;
      // Variante C (nur mit early): [i] abgeschlossen, die Gegenbewegung [ii] läuft gerade. Das ist die Lage direkt nach
      // dem ersten Schub eines neuen Trends – ohne C gäbe es dafür keine übergeordnete Zählung.
      if (early && Z[Z.length - 1].type === D.CT && Z.length >= 3) {
        const e1 = Z[Z.length - 2];                              // Ende von [i]
        if (e1.type === D.TT && D.past(e1.p, last)) {
          for (const s0 of Z.slice(0, -2).filter(p => p.type === D.CT)) {
            if (D.exC(bars, s0.i, n - 1) !== s0.i || D.exT(bars, s0.i, n - 1) !== e1.i) continue;  // Start nicht unterschritten, [i] ist das Extrem
            if (Math.min(e1.i - s0.i, n - 1 - e1.i) < 2) continue;
            if (!D.past(last, D.pC(bars, s0.i))) continue;
            const P = [D.pC(bars, s0.i), D.pT(bars, e1.i)];
            const curC = D.exC(bars, e1.i, n - 1);
            all.push({ sc: 0.6 * 0.8 * (th === 0.18 ? 1 : 0.97), r: { kind: 'imp1', score: 0.6, w1: D.wl(P[0], P[1]) }, pts: [s0.i, e1.i], P, th, curLo: curC, early: true });
          }
        }
      }
      if (Z.length < 4) continue;
      // [iv] bzw. [ii] = letzter bestätigter Gegenpunkt vor der laufenden Trendwelle
      let e = Z.length - 1; if (Z[e].type === D.CT) e--;        // letzter Punkt ist das laufende Trend-Extrem
      const top = Z[e - 1]; if (!top || top.type !== D.CT || !D.past(last, top.p)) continue;
      // Ein Wendepunkt in den letzten zwei Kerzen ist noch kein abgeschlossenes Wellenende (ab 1.55, wie in der
      // Zeitrahmen-Zählung und in Variante C). Vorher galt z. B. bei XRP ein Tief von letzter Woche (0,893) nach nur
      // 12 % Erholung schon als Ende von [iv], und [v] „lief“ mit Ziel 5,37.
      if (n - 1 - top.i < 2) continue;
      const curLo = D.exT(bars, top.i, n - 1);
      const highs = Z.slice(0, e - 1).filter(p => p.type === D.CT && D.past(top.p, p.p));
      // Variante A: [i]-[iv] abgeschlossen, [v] läuft
      for (const h0 of highs) for (const h2 of Z.filter(p => p.type === D.CT && p.i > h0.i && p.i < top.i)) {
        const i1 = D.exT(bars, h0.i, h2.i), i3 = D.exT(bars, h2.i, top.i);
        if (i1 <= h0.i || i1 >= h2.i || i3 <= h2.i || i3 >= top.i) continue;
        if (D.exC(bars, h0.i, i1) !== h0.i || D.exC(bars, i1, i3) !== h2.i || D.exC(bars, i3, n - 1) !== top.i) continue;
        if (Math.min(i1 - h0.i, h2.i - i1, i3 - h2.i, top.i - i3) < 2) continue;
        const pts = [h0.i, i1, h2.i, i3, top.i];
        const P = [D.pC(bars, h0.i), D.pT(bars, i1), D.pC(bars, h2.i), D.pT(bars, i3), D.pC(bars, top.i)];
        const r = scoreDown(P, d); if (!r) continue;
        // Laufende [v] schon länger als [iii], obwohl sie kürzer bleiben muss ([iii] kürzer als [i] bzw. kontrahierende Diagonale):
        // Die Zählung ist regelwidrig und entfällt (ab 1.62). Vorher blieb sie stehen und nannte weiter ihre eigene, schon
        // unterschrittene Grenze – z. B. BTC am 29.11.2018: [v] bis 3.596 = 1,58 × [iii].
        if (r.w3 < r.w1 || r.diag === 'kontrahierend') {
          const x5 = D.pT(bars, curLo), len = r.lin ? Math.abs(P[4] - x5) : D.wl(P[4], x5);
          if (D.past(x5, P[4]) && len > (r.lin ? r.lw3 : r.w3)) continue;
        }
        all.push({ sc: r.score * (th === 0.18 ? 1 : 0.97), r, pts, P, th, curLo });
      }
      // Variante B: [i]-[ii] abgeschlossen, [iii] läuft
      for (const h0 of highs) {
        const i1 = D.exT(bars, h0.i, top.i);
        if (i1 <= h0.i || i1 >= top.i || D.exC(bars, h0.i, i1) !== h0.i || D.exC(bars, i1, n - 1) !== top.i) continue;
        if (Math.min(i1 - h0.i, top.i - i1) < 2) continue;
        const P = [D.pC(bars, h0.i), D.pT(bars, i1), D.pC(bars, top.i)];
        const r = scoreDown(P, d); if (!r) continue;
        all.push({ sc: r.score * 0.85, r, pts: [h0.i, i1, top.i], P, th, curLo });
      }
    }
    // Zählungen, die am Zyklus-Extrem vor der laufenden Struktur beginnen (abwärts: höchstes Hoch, aufwärts: tiefstes Tief),
    // haben Vorrang vor solchen, die an einem Zwischenpunkt starten
    for (const x of all) { const top = x.pts[x.pts.length - 1]; if (D.exC(bars, 0, top) === x.pts[0]) x.sc *= 1.2; }
    const uniq = all;
    uniq.sort((a, b) => b.sc - a.sc);
    // Innerer Aufbau der Wellen: [i] und [iii] eines Impulses müssen sich in fünf Teilwellen zerlegen lassen, [ii] und [iv]
    // in drei; in einer Diagonale sind drei oder fünf zulässig. Vorher wurde nur die Lage der Wendepunkte geprüft – ein
    // dreiteiliger Rückgang konnte so als Welle [i] eines Impulses gelten. Ein Konflikt wertet die Zählung ab: × 0,75 bei eindeutig anderem Aufbau, × 0,9 bei unklarem Aufbau.
    structCheck(bars, uniq.slice(0, 10), D);
    uniq.sort((a, b) => b.sc - a.sc);
    // Mindestpassung auf die Regel-Bewertung ohne Abwertung des inneren Aufbaus: die Abwertung ändert die Rangfolge,
    // soll aber nicht dazu führen, dass gar keine übergeordnete Zählung mehr gezeigt wird
    const ok = uniq.filter(x => (x.sc0 || x.sc) >= 0.45);
    if (!ok.length) return null;
    const key = x => x.pts.join(',');
    const out = build(bars, last, ok[0], D);
    // Alternative: bevorzugt die beste Zählung der anderen Struktur (5 Wellen gegenüber 3 Wellen), sonst die nächstbeste
    const a2 = ok.find(x => x.pts.length !== ok[0].pts.length) || ok.find(x => key(x) !== key(ok[0]) && x.pts[0] !== ok[0].pts[0]);
    if (a2) out.alt = build(bars, last, a2, D);
    return out;
  }

  /* Prüfung des inneren Aufbaus (Teilwellen auf den feineren Graden der Wochenkerzen, verschachtelte Zählung aus waves5.js) */
  function structCheck(bars, list, D) {
    if (!W._nest || !W._h5 || !list.length) return;
    D = D || dirOf(-1);
    let E;
    try { E = W._h5.make(bars, W._nest(bars, 1, 7 * 86400)); } catch (e) { if (root.console && root.TRADSEE_DEBUG) root.console.error(e); return; }
    for (const x of list) {
      const diag = x.r.kind === 'diag', notes = [];
      let pen = 1;
      for (let j = 1; j < x.pts.length; j++) {
        const a = { i: x.pts[j - 1], p: x.P[j - 1], type: (j - 1) % 2 ? D.TT : D.CT }, b = { i: x.pts[j], p: x.P[j], type: j % 2 ? D.TT : D.CT };
        const role = diag ? 'any' : j % 2 ? 'mot' : 'cor';
        let nd = null;
        try { nd = E.subdivide(a, b, role, 3); } catch (e) { if (root.console && root.TRADSEE_DEBUG) root.console.error(e); nd = { leaf: true }; }
        if (nd) continue;
        let got = null;
        try { got = E.subdivide(a, b, 'any', 3); } catch (e) { got = null; }
        const n = got && !got.leaf ? (got.kind === 'imp' || got.kind === 'diag' || got.kind === 'tri' ? (EN ? 'five' : 'fünf') : (EN ? 'three' : 'drei')) : null;
        notes.push(ROM[j] + (role === 'mot' ? (EN ? ' does not subdivide into five' : ' zerlegt sich nicht in fünf') : (EN ? ' does not subdivide into three' : ' zerlegt sich nicht in drei')) + (EN ? ' valid sub-waves' : ' regelgerechte Teilwellen') + (n ? (EN ? ' (counted: ' : ' (gezählt: ') + n + ')' : (EN ? ' (structure unclear)' : ' (Aufbau unklar)')));
        // klarer Gegenbefund (z. B. [i] eindeutig dreiteilig) wiegt schwerer als ein unklarer Aufbau (Rauschen)
        pen *= n ? 0.75 : 0.9;
      }
      x.pen = pen; x.notes = notes; x.sc0 = x.sc; x.sc *= pen;
    }
  }

  function build(bars, last, best, D) {
    D = D || dirOf(-1);
    const { r, pts, P } = best, five = pts.length === 5, one = pts.length === 2, L = Math.log, E = Math.exp, d = D.d;
    const Ptop = P[P.length - 1], loNow = D.pT(bars, best.curLo);
    const proj = (base, w) => base * E(d * w);                 // Projektion um w (log) in Trendrichtung
    const cand = [], add = (p, label, w) => { if (p > 0 && isFinite(p) && D.past(p, loNow)) cand.push({ p, label, w: w || 1 }); };
    const beyond = (p, cap) => D.past(p, cap);
    let cap = null, capText = '', zone = null;
    if (one) {
      // Variante C: [ii] läuft gegen den Trend. Zielmarken = Rücklauf von [i] (linear 38,2 / 50 / 61,8 / 78,6 %, log 50 / 61,8 %),
      // nur soweit noch nicht erreicht (jenseits des bisherigen Extrems von [ii]).
      const curC = D.pC(bars, best.curLo), c2 = [];
      const addC = (p, label, w) => { if (p > 0 && isFinite(p) && D.past(curC, p)) c2.push({ p, label, w: w || 1 }); };
      [0.382, 0.5, 0.618, 0.786].forEach(x => addC(P[1] - x * (P[1] - P[0]), '[ii] = ' + pc(x) + ' [i]', x === 0.618 ? 1.2 : 1));
      [0.5, 0.618].forEach(x => addC(P[1] * E(-d * x * r.w1), '[ii] = ' + pc(x) + ' [i] (log)', 1));
      zone = c2.length ? W.confluence(c2, Math.max(curC * 0.05, 1e-9), last) : null;
    } else if (five) {
      // Impuls: [v] im Verhältnis zu [i]. Diagonale: [v] im Verhältnis zu [iii] (kontrahierend 38,2 / 50 % von [iii],
      // bei linear gemessener Diagonale in Kurseinheiten; expandierend 100 / 123,6 / 161,8 %, siehe unten)
      if (r.kind !== 'diag') [0.618, 1, 1.618].forEach(x => add(proj(Ptop, x * r.w1), '[v] = ' + pc(x) + ' [i]', x === 1 ? 1.2 : 1));
      else if (r.diag === 'kontrahierend') [0.382, 0.5].forEach(x => add(r.lin ? Ptop + d * x * r.lw3 : proj(Ptop, x * r.w3), '[v] = ' + pc(x) + ' [iii]' + (r.lin ? ' (linear)' : ''), x === 0.382 ? 1.2 : 1));
      add(proj(Ptop, 0.618 * D.wl(P[0], P[3])), (EN ? '[v] = 61.8% [i]–[iii]' : '[v] = 61,8% [i]–[iii]'), 1.1);
      [1.272, 1.618].forEach(x => add(proj(Ptop, x * r.w4), 'Ext ' + pc(x) + ' [iv]', 0.9));
      // Externer Rücklauf von [iv] (linear): 123,6 / 161,8 %
      [1.236, 1.618].forEach(x => add(Ptop - x * (Ptop - P[3]), 'Ext ' + pc(x) + ' [iv] (linear)', x === 1.236 ? 1 : 0.7));
      // Externer Rücklauf der ersten Teilwelle von [iv] (vom Extrem [iii] zum ersten Zwischen-Gegenpunkt): 123,6 / 161,8 %
      const Zs = zigzag(bars, best.th), h1 = Zs.find(q => q.type === D.CT && q.i > pts[3] && q.i < pts[4]);
      if (h1 && D.past(P[3], h1.p)) [1.236, 1.618].forEach(x => add(h1.p - x * (h1.p - P[3]), (EN ? 'Ext ' : 'Ext ') + pc(x) + (EN ? ' sub-wave 1 of [iv]' : ' Teilwelle 1 von [iv]'), 1));
      // Rücklauf des vorherigen Zyklus (Trend-Extrem vor dem Start, bis zu zwei Strukturlängen zurück → Start): 78,6 / 88,6 %
      const span = pts[4] - pts[0], c0 = Math.max(0, pts[0] - 2 * span), cl = D.exT(bars, c0, pts[0]);
      if (cl < pts[0] && D.past(D.pT(bars, cl), P[0])) {
        const cyc = P[0] - D.pT(bars, cl);
        [0.786, 0.886].forEach(x => add(P[0] - x * cyc, (EN ? 'Cycle retracement ' : 'Zyklus-Rücklauf ') + pc(x), x === 0.886 ? 1 : 0.9));
      }
      if (r.lin && r.diag === 'kontrahierend') {                 // linear gemessen: [v] kürzer als [iii] (in Kurseinheiten)
        const cp = Ptop + d * r.lw3;
        if (cp > 0) { cap = cp; capText = (EN ? 'Contracting diagonal: [v] shorter than [iii]' : 'Kontrahierende Diagonale: [v] kürzer als [iii]'); for (let i = cand.length - 1; i >= 0; i--) if (beyond(cand[i].p, cap)) cand.splice(i, 1); }
      } else if (r.w3 < r.w1 || r.diag === 'kontrahierend') {         // [v] darf nicht länger als [iii] werden
        cap = proj(Ptop, r.w3); capText = r.kind === 'diag' ? (EN ? 'Contracting diagonal: [v] shorter than [iii]' : 'Kontrahierende Diagonale: [v] kürzer als [iii]') : (EN ? '[iii] shorter than [i]: [v] must stay shorter than [iii]' : '[iii] kürzer als [i]: [v] muss kürzer als [iii] bleiben');
        for (let i = cand.length - 1; i >= 0; i--) if (beyond(cand[i].p, cap)) cand.splice(i, 1);
      } else if (r.diag === 'expandierend') {
        // Expandierende Diagonale: [v] muss LÄNGER als [iii] werden → nur Ziele jenseits der Grenze; dazu [v] = 100 / 123,6 / 161,8 % von [iii]
        cap = proj(Ptop, r.w3); capText = (EN ? 'Expanding diagonal: [v] longer than [iii]' : 'Expandierende Diagonale: [v] länger als [iii]');
        for (let i = cand.length - 1; i >= 0; i--) if (!beyond(cand[i].p, cap)) cand.splice(i, 1);
        [1.0, 1.236, 1.618].forEach(x => add(proj(Ptop, x * r.w3), '[v] = ' + pc(x) + ' [iii]', x === 1.236 ? 1.2 : 1));
        const capT = cap * (1 - d * 1e-9);
        for (let i = cand.length - 1; i >= 0; i--) if (D.past(capT, cand[i].p)) cand.splice(i, 1);
      }
    } else {
      [1, 1.618, 2.618].forEach(x => add(proj(Ptop, x * r.w1), '[iii] = ' + pc(x) + ' [i]', x === 1.618 ? 1.2 : 1));
    }
    if (!one) {
      // Plausibilitätsgrenze: abwärts keine Projektion mehr als 85 % unter dem Ausgangspunkt der laufenden Welle
      // (logarithmische 161,8- / 261,8-%-Projektionen sehr großer Wellen ergäben sonst Ziele nahe null); aufwärts
      // spiegelbildlich (log) höchstens das 1/0,15-Fache (≈ 6,7-Fache) des Ausgangstiefs
      const lim = D.dn ? Ptop * 0.15 : Ptop / 0.15;
      for (let i = cand.length - 1; i >= 0; i--) if (D.past(cand[i].p, lim)) cand.splice(i, 1);
      const tol = Math.max(loNow * 0.05, 1e-9);               // vorher 8 % – Zonen bis 16 % breit
      zone = cand.length ? W.confluence(cand, tol, last) : null;
    }

    const lab = i => ROM[i];
    const ptsOut = pts.map((ix, j) => ({ t: bars[ix].t, p: P[j], type: j % 2 ? D.TT : D.CT, label: j ? lab(j) : 'Start' }));
    const runW = one ? 2 : five ? 5 : 3;
    const kindTxt = r.kind === 'imp' ? D.Word + (EN ? ' impulse' : 'impuls') : r.kind === 'diag' ? D.Word + (EN ? ' diagonal (' : 'diagonale (') + r.diag + ')' : D.Word + (EN ? ' impulse (beginning)' : 'impuls (Beginn)');
    // Proportionen logarithmisch; eine nur in Kurseinheiten gültige Diagonale wird auch in Kurseinheiten angegeben – sonst stünde
    // z. B. „[iii] = 1,27 × [i] (log)“ neben „kontrahierend“ ([iii] kürzer als [i]), ein scheinbarer Widerspruch
    let ratios;
    if (one) {
      const curC = D.pC(bars, best.curLo), lin = (P[1] - curC) / (P[1] - P[0]), lg = D.wl(P[1], curC) / r.w1;
      ratios = ['[i] = ' + fx((D.dn ? P[0] / P[1] : P[1] / P[0]), 2) + (EN ? '× (' : '-fach (') + (D.dn ? '−' : '+') + fx(Math.abs(P[1] / P[0] - 1) * 100, 1) + ' %)',
        (EN ? '[ii] so far ' : '[ii] bisher ') + pc(lin) + (EN ? ' of [i] (linear), ' : ' von [i] (linear), ') + pc(lg) + (EN ? ' (log); extreme so far ' : ' (log); Extrem bisher ') + fx(curC, pd(curC))];
    } else if (r.lin) {
      const A = Math.abs, l1 = A(P[0] - P[1]), l2 = A(P[2] - P[1]), l3 = A(P[2] - P[3]), l4 = A(P[4] - P[3]);
      ratios = [(EN ? '[ii] = ' : '[ii] = ') + pc(l2 / l1) + (EN ? ' of [i] (linear)' : ' von [i] (linear)'), (EN ? '[iii] = ' : '[iii] = ') + fx(l3 / l1, 2) + (EN ? ' × [i] (linear)' : ' × [i] (linear)'), (EN ? '[iv] = ' : '[iv] = ') + pc(l4 / l3) + (EN ? ' of [iii] (linear), overlaps [i]' : ' von [iii] (linear), überlappt [i]')];
    } else {
      ratios = [(EN ? '[ii] = ' : '[ii] = ') + pc(r.r2) + (EN ? ' of [i] (log)' : ' von [i] (log)')];
      if (r.w3) ratios.push('[iii] = ' + fx(r.w3 / r.w1, 2) + ' × [i] (log)');
      if (r.w4) ratios.push((EN ? '[iv] = ' : '[iv] = ') + pc(r.r4) + (EN ? ' of [iii] (log)' : ' von [iii] (log)') + (r.overlap ? (EN ? ', overlaps [i]' : ', überlappt [i]') : ''));
    }
    const ov = D.over;
    const invalid = one
      ? { p: P[0], text: (D.dn ? (EN ? 'Rise above' : 'Anstieg über') : (EN ? 'Drop below' : 'Rückgang unter')) + (EN ? ' the start of [i]: [ii] must not ' : ' den Start von [i]: [ii] darf den Start von [i] nicht ') + (D.dn ? (EN ? 'exceed the start of [i]' : 'überschreiten') : (EN ? 'fall below the start of [i]' : 'unterschreiten')) }
      : { p: Ptop, text: D.rise + (EN ? ' of ' : ' von ') + lab(runW - 1) + (EN ? ': wave ' : ': Welle ') + lab(runW - 1) + (EN ? ' would not be complete or the count would be wrong' : ' wäre nicht abgeschlossen bzw. die Zählung falsch') };
    const hard = one ? { p: P[0], text: ov + (EN ? ' the start of [i]' : ' dem Start von [i]') }
      : five ? (r.kind === 'imp' ? { p: P[1], text: ov + (EN ? ' the end of [i]: overlap, impulse ruled out' : ' dem Ende von [i]: Überlappung, Impuls ausgeschlossen') } : { p: P[2], text: ov + (EN ? ' the start of [iii]' : ' dem Start von [iii]') }) : { p: P[0], text: ov + (EN ? ' the start of [i]' : ' dem Start von [i]') };
    // Angezeigte Regel-Passung: nur die Regel-Bewertung, abgewertet nach Zahl der fertigen Wellen (1 Welle × 0,6,
    // 2 Wellen × 0,7, 4 Wellen × 0,95), höchstens 100 %. Zyklus-Bonus und Varianten-Gewichte in best.sc dienen nur der
    // Rangfolge der Kandidaten und fließen nicht in die Anzeige ein.
    const shown = r.score * (five ? 0.95 : one ? 0.6 : 0.7) * (best.pen || 1);
    const state = one ? kindTxt + (EN ? ': [i] complete, wave [ii] running (counter-move)' : ': [i] abgeschlossen, Welle [ii] läuft (Gegenbewegung)') : kindTxt + ': ' + lab(runW - 1) + (EN ? ' complete, wave ' : ' abgeschlossen, Welle ') + lab(runW) + (EN ? ' running' : ' läuft');
    return {
      tf: '1W', dir: d, kind: r.kind, diag: r.diag || null, lin: !!r.lin, score: Math.min(1, shown), rank: best.sc, notes: best.notes || [], th: best.th, pts: ptsOut, ratios, zone, cap, capText,
      run: lab(runW), state, early: one,
      low: { t: bars[best.curLo].t, p: one ? D.pC(bars, best.curLo) : loNow }, invalid, hard, title: kindTxt + ' ' + lab(1) + '–' + lab(one ? 2 : five ? 5 : 3)
    };
  }

  /* Bisherige Schnittstelle: Abwärtszählung (unverändert). Neu: Aufwärtszählung als gleichwertige zweite Lesart,
     zusätzlich mit Variante C ([i] aufwärts abgeschlossen, [ii] läuft). */
  /* Docht-Filter (ab Version 1.39): Einzelne Wochenkerzen mit extremem Docht (z. B. Crash vom 10.10.2025: SUI bei Binance
     bis 0,56, Wochenkörper 2,81–3,57, Nachbarwochen nicht unter 2,28) sind für die Wellenstruktur Ausreißer. Als Wendepunkt
     verhindern sie jede regelgerechte Zählung vom Zyklus-Extrem: Das Docht-Tief liegt tiefer als spätere Tiefs, und dieselbe
     Kerze enthält zugleich ein hohes Hoch. Gefiltert wird ein Docht, wenn er
       – mindestens 60 % der Kerzenspanne ausmacht,
       – (log) mindestens 4-mal so lang ist wie die mittlere Spanne der Nachbarkerzen (je 6 Wochen davor und danach) und
       – mindestens 25 % jenseits aller Nachbarkerzen liegt (Kurs kehrt nicht dorthin zurück).
     Die Kerze wird für die Zählung auf ihren Körper gekürzt. Die letzten zwei Wochen werden nie gefiltert (ein frischer
     Ausverkauf ist noch kein Ausreißer). Der echte Docht wird im Ergebnis als Hinweis ausgegeben. */
  const WK_N = 6, WK_SHARE = 0.6, WK_MULT = 4, WK_GAP = 0.25;
  function wickFilter(bars) {
    const n = bars.length, out = bars.slice(), cut = [], L = Math.log;
    const rng = bars.map(b => b.h > 0 && b.l > 0 ? L(b.h / b.l) : 0);
    for (let i = 0; i < n - 2; i++) {
      const b = bars[i]; if (!(b.l > 0)) continue;
      const lo0 = Math.max(0, i - WK_N), hi0 = Math.min(n - 1, i + WK_N);
      if (hi0 - i < 2) continue;
      const nb = []; let nLo = Infinity, nHi = -Infinity;
      for (let k = lo0; k <= hi0; k++) if (k !== i) { nb.push(rng[k]); nLo = Math.min(nLo, bars[k].l); nHi = Math.max(nHi, bars[k].h); }
      nb.sort((x, y) => x - y);
      const med = nb[nb.length >> 1] || 0; if (!(med > 0)) continue;
      const bLo = Math.min(b.o, b.c), bHi = Math.max(b.o, b.c), span = b.h - b.l || 1e-12;
      let l = b.l, h = b.h;
      if ((bLo - b.l) / span >= WK_SHARE && L(bLo / b.l) >= WK_MULT * med && b.l <= nLo * (1 - WK_GAP)) {
        l = bLo; cut.push({ t: b.t, p: b.l, to: bLo, side: 'L' });
      }
      if ((b.h - bHi) / span >= WK_SHARE && L(b.h / bHi) >= WK_MULT * med && b.h >= nHi * (1 + WK_GAP)) {
        h = bHi; cut.push({ t: b.t, p: b.h, to: bHi, side: 'H' });
      }
      if (l !== b.l || h !== b.h) out[i] = Object.assign({}, b, { l, h });
    }
    return { bars: out, cut };
  }
  /* Letzte Wochenkerze auf den aktuellen Kurs ziehen (ab 1.62): Die App hält die Wochenkerzen bis zu 6 h vor, der Kurs ist aktuell.
     Vorher fehlte ein neues Extrem der laufenden Woche in der Zählung (z. B. ein Ziel, das der Kurs schon unterschritten hatte). */
  function withLast(bars, last) {
    const n = bars ? bars.length : 0, b = n ? bars[n - 1] : null;
    if (!b || !(last > 0) || (last <= b.h && last >= b.l)) return bars;
    return bars.slice(0, -1).concat([Object.assign({}, b, { h: Math.max(b.h, last), l: Math.min(b.l, last), c: last })]);
  }
  function withFilter(bars, last, d, early) {
    if (!bars) return null;
    bars = withLast(bars, last);
    const F = wickFilter(bars);
    const r = contextDir(F.bars, last, d, early);
    if (r && F.cut.length) {
      const dt = t => new Date(t * 1000).toISOString().slice(0, 10).split('-').reverse().join('.');
      const fp = p => fx(p, p >= 1 && p < 100 ? 4 : pd(p));
      r.wicks = F.cut;
      r.wickNotes = F.cut.map(w => (EN ? 'Wick of the week from ' : 'Docht der Woche ab ') + dt(w.t) + ' (' + (w.side === 'L' ? (EN ? 'low ' : 'Tief ') : (EN ? 'high ' : 'Hoch ')) + fp(w.p) + (EN ? ') treated as an outlier, not counted as a pivot; candle body ' : ') als Ausreißer nicht als Wendepunkt gezählt, Kerzenkörper ') + fp(w.to));
      if (r.alt) { r.alt.wicks = r.wicks; r.alt.wickNotes = r.wickNotes; }
    }
    return r;
  }
  function context(bars, last) { return withFilter(bars, last, -1, false); }
  function contextUp(bars, last) {
    if (!bars || !bars.length) return null;
    let mn = Infinity; for (const b of bars) mn = Math.min(mn, b.l);
    if (!(mn > 0)) return null;
    return withFilter(bars, last, 1, true);
  }

  function contextText(ctx, f) {
    if (!ctx) return [];
    const t = [];
    t.push((EN ? 'Higher-degree count (weekly candles, full history): ' : 'Übergeordnete Zählung (Wochenkerzen, gesamte Historie): ') + ctx.state + (EN ? '. Pivots: ' : '. Wendepunkte: ') + ctx.pts.map(q => q.label + ' ' + f(q.p)).join(' · ') + '.');
    t.push((EN ? 'Proportions: ' : 'Proportionen: ') + ctx.ratios.join('; ') + '.');
    if (ctx.wickNotes && ctx.wickNotes.length) t.push(ctx.wickNotes.join('; ') + '.');
    if (ctx.notes && ctx.notes.length) t.push((EN ? 'Internal structure: ' : 'Innerer Aufbau: ') + ctx.notes.join('; ') + (EN ? ' – count downgraded.' : ' – Zählung abgewertet.'));
    if (ctx.zone) t.push((EN ? 'Target zone for wave ' : 'Zielzone für Welle ') + ctx.run + ': ' + W.zoneText(ctx.zone, f) + '.');
    if (ctx.cap) t.push(ctx.capText + (EN ? ' (limit ' : ' (Grenze ') + f(ctx.cap) + ').');
    t.push((EN ? 'Higher-degree count invalid ' : 'Übergeordnete Zählung ungültig ') + (ctx.dir > 0 ? (EN ? 'below ' : 'unter ') : (EN ? 'above ' : 'über ')) + f(ctx.invalid.p) + (EN ? ' or against the rules ' : ' bzw. regelwidrig ') + ctx.hard.text + ' (' + f(ctx.hard.p) + ').');
    return t;
  }

  W.context = context;
  W.contextUp = contextUp;
  W.contextText = contextText;
  W._zigzagPct = zigzag;
  W._wickFilter = wickFilter;
})(typeof window !== 'undefined' ? window : globalThis);
