/* Chartsee – Elliott-Engine v2, Teil 6: Erweiterte Welle 4 (ab Version 1.58)
   Problem vorher: Die Engine zählt nur aufeinanderfolgende Zickzack-Wendepunkte. Ein höheres Hoch nach dem Ende von (iii)
   war deshalb zwingend das Ende von (v). Die Lesart „(iv) ist eine komplexe Korrektur W-X-Y, deren X über das Ende von (iii)
   hinausläuft“ (erweiterte/irreguläre Korrektur) konnte nicht entstehen, z. B. INJ 4h im Okt./Nov. 2026.
   Jetzt: Nach der verschachtelten Gesamtzählung wird geprüft, ob die fertige Aufwärtszählung (i)…(v) mit anschließender
   Korrektur auch als laufende (iv) = (W)-(X)-(Y) lesbar ist:
     1. (X) = bisheriges (v) liegt über (iii), (W) = bisheriges (iv).
     2. Regel Welle 4: Das bisherige Tief des Rückgangs liegt über dem Hoch von (i) (keine Überlappung).
     3. Struktur von (X): Lässt sich der Anstieg (W)→(X) auf keinem feineren Grad als gültiger Fünfwellen-Impuls zählen
        (z. B. Welle 4 überlappt Welle 1 oder nur drei Wellen), ist er korrektiv – dann ist die erweiterte (iv) die
        Primärzählung und die bisherige Zählung (a)-(b)-(c) wird zur Alternative. Sonst nur Alternative.
   Ziel (v): Rücklauf-Extension des Schenkels (X)→Tief 123,6 % / 161,8 % und (v) = Länge (ii)→(iii) ab dem Tief.
   Ungültig: unter dem Hoch von (i). */
(function (root) {
  'use strict';
  const W = root.TradseeWaves;
  if (!W) return;
  const fx = (v, d) => (Math.round(v * Math.pow(10, d)) / Math.pow(10, d)).toString().replace('.', EN ? '.' : ',');

  function find(labels, g, txt) { return labels.filter(l => l.deg === g && l.text.replace('?', '') === txt).sort((a, b) => b.t - a.t)[0] || null; }

  /* Gültiger Fünfwellen-Impuls zwischen zwei Wendepunkten auf einem feineren Grad? */
  function isImpulse(Ls, g, a, b) {
    for (let k = g - 1; k >= 0; k--) {
      const L = (Ls[k] || []).filter(p => p.t >= a.t && p.t <= b.t);
      if (L.length < 6) continue;
      // alle Teilfolgen mit 6 Punkten, die bei a beginnen und bei b enden
      if (L[0].t !== a.t || L[L.length - 1].t !== b.t) continue;
      if (L.length === 6 && W.evalImp(L.map(p => p.p), 1) !== null) return { ok: true, g: k };
      if (L.length > 6) {
        const n = L.length;
        for (let i1 = 1; i1 < n - 4; i1 += 2) for (let i2 = i1 + 1; i2 < n - 3; i2 += 2) for (let i3 = i2 + 1; i3 < n - 2; i3 += 2) for (let i4 = i3 + 1; i4 < n - 1; i4 += 2) {
          const P = [L[0], L[i1], L[i2], L[i3], L[i4], L[n - 1]];
          if (P.every((p, j) => j === 0 || (j % 2 ? p.type === 'H' : p.type === 'L')) && W.evalImp(P.map(p => p.p), 1) !== null) return { ok: true, g: k };
        }
      }
    }
    return { ok: false };
  }

  function ext4(res, bars) {
    if (!res || !res.ok || res.none || res._ext4 || !res.labels || !res.primary) return res;
    res._ext4 = true;
    try {
      const g = res.gp, Ls = res._Ls, n = bars.length, last = res.lastPrice, tNow = bars[n - 1].t;
      const i1 = find(res.labels, g, W.lab(g, 'imp', 1)), i2 = find(res.labels, g, W.lab(g, 'imp', 2)),
        i3 = find(res.labels, g, W.lab(g, 'imp', 3)), i4 = find(res.labels, g, W.lab(g, 'imp', 4)), i5 = find(res.labels, g, W.lab(g, 'imp', 5));
      if (!i1 || !i2 || !i3 || !i4 || !i5) return res;
      if (!(i1.t < i2.t && i2.t < i3.t && i3.t < i4.t && i4.t < i5.t)) return res;
      if (!(i3.p > i1.p && i5.p > i3.p)) return res;                         // nur aufwärts, X über (iii)
      // Tief seit (X)
      let lowP = Infinity, lowT = 0;
      for (const b of bars) if (b.t > i5.t && b.l < lowP) { lowP = b.l; lowT = b.t; }
      if (!isFinite(lowP) || lowP >= i4.p) return res;                         // Rückgang muss unter (W) liegen (sonst normale Korrektur)
      if (!(lowP > i1.p) || !(last > i1.p)) return res;                        // Regel Welle 4: keine Überlappung mit (i)
      const sx = isImpulse(Ls, g, { t: i4.t }, { t: i5.t });
      const dec = last >= 100 ? 2 : last >= 1 ? 3 : 5, f = v => fx(v, dec);
      const leg = i5.p - lowP;
      const lv = [
        { p: i3.p - i2.p + lowP, label: (EN ? '(v) = (ii)→(iii)' : '(v) = (ii)→(iii)') },
        { p: lowP + 1.236 * leg, label: '123,6% (X)→(Y)' },
        { p: lowP + 1.618 * leg, label: '161,8% (X)→(Y)' }
      ].sort((a, b) => a.p - b.p);
      const core = lv.slice(0, 2), tgt = (core[0].p + core[1].p) / 2;
      const dur = Math.max(6 * res.tfSec, Math.round(0.618 * (i3.t - i2.t)));
      const lab5 = W.lab(g, 'imp', 5), lab4 = W.lab(g, 'imp', 4);
      const scen = {
        kind: 'ext4', dir: 1, n: 4, score: sx.ok ? 0.55 : 0.75, deg: g, down: false, degPath: false,
        path: [{ t: tNow, p: last, label: '' }, { t: tNow + dur, p: tgt, label: lab5, g }],
        zone: { lo: core[0].p, hi: core[1].p, w: 2, levels: core.map(l => ({ p: l.p, label: l.label })) },
        boxes: [{ t0: tNow, t1: tNow + dur, kind: 'retr', levels: lv.map(l => ({ p: l.p, label: l.label + ' (' + f(l.p) + ')' })) }],
        invalid: { p: i1.p, text: EN ? 'wave ' + lab4 + ' must not overlap wave ' + W.lab(g, 'imp', 1) : 'Welle ' + lab4 + ' darf nicht in Welle ' + W.lab(g, 'imp', 1) + ' laufen' },
        title: (EN ? 'Upward impulse, wave ' : 'Aufwärtsimpuls, Welle ') + lab4 + (EN ? ' as expanded W-X-Y' : ' als erweiterte W-X-Y'),
        state: (EN ? 'Wave ' : 'Welle ') + lab4 + (EN ? ' possibly complete at ' : ' möglicherweise abgeschlossen bei ') + f(lowP) + (EN ? ', wave ' : ', Welle ') + lab5 + (EN ? ' pending' : ' steht aus'),
        next: (EN ? 'Wave ' : 'Welle ') + lab5 + (EN ? ' above ' : ' über ') + f(i3.p),
        reversal: null
      };
      const old = res.primary;
      const altOld = {
        kind: 'prevPrimary', dir: old.dir, path: old.path && old.path.length ? [{ t: tNow, p: last, label: '' }, old.path[old.path.length - 1]] : [],
        boxes: [], zone: old.zone ? { lo: old.zone.lo, hi: old.zone.hi } : null, reached: false, limits: [],
        title: (EN ? 'Alternative: ' : 'Alternative: ') + old.title, short: old.title
      };
      res.ext4 = { primary: !sx.ok, scen, xImpulse: sx.ok, w: i4, x: i5, low: { t: lowT, p: lowP } };
      const why = sx.ok
        ? (EN ? 'the rise ' : 'der Anstieg ') + lab4 + '→' + lab5 + (EN ? ' counts as a valid five-wave impulse on a finer degree' : ' lässt sich auf einem feineren Grad als gültiger Fünfwellen-Impuls zählen')
        : (EN ? 'the rise ' : 'der Anstieg ') + f(i4.p) + '→' + f(i5.p) + (EN ? ' is not a valid five-wave impulse on any finer degree (corrective) – it is read as wave (X)' : ' ist auf keinem feineren Grad ein gültiger Fünfwellen-Impuls (korrektiv) – er wird als Welle (X) gelesen');
      if (!sx.ok) {
        // Primär: erweiterte (iv). Bisheriges Primärszenario wird Alternative.
        res.prevPrimary = old; res.prevAlt = res.alt;
        res.primary = scen; res.alt = altOld;
        // Beschriftung: (iv)→(W), (v)→(X), Rückgang danach (a)/(b) → a/b von (Y); feinere Labels im Bereich (Y) entfallen
        const yl = (W.lab(g - 1, 'wxy', 3)), oldLabels = res.labels.slice();
        res.labels = res.labels.filter(l => !(l.t > i4.t && l.deg < g) && !(l.t >= i4.t && l.deg === g));
        // Teilwellen von (W) (bisher eine Stufe gröber als Teilwellen von (iv)) eine Stufe feiner beschriften
        res.labels = res.labels.filter(l => !(l.t > i3.t && l.t <= i4.t && l.deg < g - 1)).map(l => {
          if (!(l.t > i3.t && l.t <= i4.t && l.deg === g - 1)) return l;
          const m = /([A-EWXY])/i.exec(l.text.replace(/[()]/g, '')); if (!m || g < 2) return l;
          const set = 'ABCDE', ws = 'WXY', ch = m[1].toUpperCase(), kind = ws.includes(ch) ? 'wxy' : 'abc';
          const idx = (kind === 'wxy' ? ws : set).indexOf(ch) + 1;
          return Object.assign({}, l, { deg: g - 2, text: W.lab(g - 2, kind, idx) });
        });
        res.labels.push({ t: i4.t, p: i4.p, type: 'L', text: W.lab(g - 1, 'wxy', 1), deg: g - 1 });
        res.labels.push({ t: i5.t, p: i5.p, type: 'H', text: W.lab(g - 1, 'wxy', 2), deg: g - 1 });
        // Teilwellen von (Y): bisherige (a) und (b) des Rückgangs
        const oa = find(oldLabels, g, W.lab(g, 'abc', 1)), ob = find(oldLabels, g, W.lab(g, 'abc', 2));
        if (oa && ob && oa.t > i5.t && ob.t > oa.t && g >= 2) {
          res.labels.push({ t: oa.t, p: oa.p, type: 'L', text: W.lab(g - 2, 'abc', 1), deg: g - 2 });
          res.labels.push({ t: ob.t, p: ob.p, type: 'H', text: W.lab(g - 2, 'abc', 2), deg: g - 2 });
          res.lines[g - 2] = (res.lines[g - 2] || []).filter(sg => sg.every(q => q.t <= i5.t)).concat([[{ t: i5.t, p: i5.p }, { t: oa.t, p: oa.p }, { t: ob.t, p: ob.p }, { t: lowT, p: lowP }]]);
        }
        res.labels.push({ t: lowT, p: lowP, type: 'L', text: yl + ' ' + lab4 + '?', deg: g, tent: true });
        res.lines = res.lines.map((segs, k) => k === g ? [[i1, i2, i3].map(q => ({ t: q.t, p: q.p })).concat([{ t: lowT, p: lowP }])] : segs);   // (iv) läuft von (iii) bis zum bisherigen Tief
        res.lines[g - 1] = (res.lines[g - 1] || []).filter(s => s.every(q => q.t <= i4.t)).concat([[{ t: i3.t, p: i3.p }, { t: i4.t, p: i4.p }, { t: i5.t, p: i5.p }, { t: lowT, p: lowP }]]);
        if (res.text && res.text.length) res.text[0] = (EN ? 'Previous count (now alternative): ' : 'Bisherige Zählung (jetzt Alternative): ') + res.text[0].replace(/^[^:]*: /, '');
        res.text = (res.text || []).concat([
          (EN ? 'Primary count: ' : 'Primärzählung: ') + scen.title + '. ' + scen.state + '.',
          (EN ? 'Reason: ' : 'Grund: ') + why + '.',
          (EN ? 'Target zone ' : 'Zielzone ') + lab5 + ': ' + lv.map(l => l.label + ' = ' + f(l.p)).join(' · ') + '.',
          (EN ? 'Count invalid below ' : 'Zählung ungültig unter ') + f(i1.p) + ' (' + scen.invalid.text + ').',
          (EN ? 'Alternative: previous count – ' : 'Alternative: bisherige Zählung – ') + old.title + (old.zone ? ', ' + (EN ? 'target ' : 'Ziel ') + f(old.zone.lo) : '') + '.'
        ]);
      } else {
        res.text = (res.text || []).concat([(EN ? 'Further alternative: ' : 'Weitere Alternative: ') + scen.title + ' – ' + scen.state + (EN ? '; not primary because ' : '; nicht primär, weil ') + why + '.']);
      }
    } catch (e) { /* Zählung bleibt unverändert */ }
    return res;
  }
  W.ext4 = ext4;
})(typeof window !== 'undefined' ? window : globalThis);
