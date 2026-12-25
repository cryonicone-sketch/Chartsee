/* Chartsee – Elliott-Engine v2, Teil 6: Erweiterte Welle 4 (ab Version 1.59)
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
   Ab 1.62 in beide Richtungen (vorher nur aufwärts), nur innerhalb EINER gezählten Struktur (i)…(v), und die umgedeutete Zählung
   muss dieselbe Regelprüfung bestehen wie jede andere (Impuls bis (iv), W-X-Y).
   Ziel (v): Rücklauf-Extension des Schenkels (X)→Tief 123,6 % / 161,8 % und (v) = Länge (ii)→(iii) ab dem Tief.
   Ungültig: unter dem Hoch von (i) (abwärts: über dem Tief von (i)). */
(function (root) {
  'use strict';
  const W = root.TradseeWaves;
  if (!W) return;
  const fx = W.fx || ((v, d) => (Math.round(v * Math.pow(10, d)) / Math.pow(10, d)).toString().replace('.', EN ? '.' : ','));
  const pd = W.priceDec || (v => v >= 100 ? 2 : v >= 1 ? 3 : 5);

  function find(labels, g, txt) { return labels.filter(l => l.deg === g && l.text.replace('?', '') === txt).sort((a, b) => b.t - a.t)[0] || null; }

  /* Gültige Motivwelle (Impuls oder Diagonale) zwischen zwei Wendepunkten auf einem feineren Grad? Ab 1.62 zählt auch die Diagonale
     (als Welle 5 regelgerecht). seen = der Anstieg ist überhaupt in Teilwellen auflösbar: Ein einziger Schwung ohne Zwischen-
     Wendepunkte galt vorher als „korrektiv“, obwohl sein Aufbau unbekannt ist. */
  function isMotive(Ls, g, a, b, d) {
    let seen = false;
    const ok = P => { const x = P.map(p => p.p); return W.evalImp(x, d) !== null || W.evalDiag(x, d) !== null; };
    for (let k = g - 1; k >= 0; k--) {
      const L = (Ls[k] || []).filter(p => p.t >= a.t && p.t <= b.t), n = L.length;
      if (n < 4 || L[0].t !== a.t || L[n - 1].t !== b.t) continue;
      seen = true;
      if (n < 6) continue;
      // alle Teilfolgen mit 6 Punkten, die bei a beginnen und bei b enden (Hoch/Tief wechseln, daher ungerade Schritte)
      for (let i1 = 1; i1 < n - 4; i1 += 2) for (let i2 = i1 + 1; i2 < n - 3; i2 += 2) for (let i3 = i2 + 1; i3 < n - 2; i3 += 2) for (let i4 = i3 + 1; i4 < n - 1; i4 += 2)
        if (ok([L[0], L[i1], L[i2], L[i3], L[i4], L[n - 1]])) return { ok: true, g: k, seen };
    }
    return { ok: false, seen };
  }

  function ext4(res, bars) {
    if (!res || !res.ok || res.none || res._ext4 || !res.labels || !res.primary) return res;
    res._ext4 = true;
    try {
      const g = res.gp, Ls = res._Ls, n = bars.length, last = res.lastPrice, tNow = bars[n - 1].t;
      if (!(g >= 1)) return res;
      // Alle fünf Wellen aus einer gezeichneten Struktur (ab 1.62). Vorher das jeweils jüngste Label (i), (ii) … – bei zwei Zählungen
      // auf demselben Grad konnten sie aus verschiedenen Strukturen stammen, und der Start von (i) fehlte in der neuen Linie.
      const L6 = i => W.lab(g, 'imp', i), at = (q, i) => res.labels.find(l => l.deg === g && l.t === q.t && l.text.replace('?', '') === L6(i));
      const seg = (res.lines[g] || []).filter(sg => sg.length === 6 && [1, 2, 3, 4, 5].every(i => at(sg[i], i))).pop();
      if (!seg) return res;
      const [i0, i1, i2, i3, i4, i5] = seg, d = i1.p > i0.p ? 1 : -1, up = d > 0;
      if (!(d * (i3.p - i1.p) > 0 && d * (i5.p - i3.p) > 0)) return res;          // X über (iii) hinaus
      // Extrem gegen die Zählrichtung seit (X)
      let lowP = null, lowT = 0;
      for (const b of bars) if (b.t > i5.t) { const v = up ? b.l : b.h; if (lowP === null || d * (v - lowP) < 0) { lowP = v; lowT = b.t; } }
      if (lowP === null || d * (lowP - i4.p) >= 0) return res;                    // Rückgang muss unter (W) liegen (sonst normale Korrektur)
      if (!(d * (lowP - i1.p) > 0) || !(d * (last - i1.p) > 0)) return res;       // Regel Welle 4: keine Überlappung mit (i)
      // Dieselbe Regelprüfung wie für jede andere Zählung (ab 1.62): (i)–(iv) als Impuls, (iv) als W-X-Y. Vorher ungeprüft, z. B.
      // ETH 1T: (X) = 2,4 × (W), SOL 1W: (iv) mit 97,6 % Rücklauf von (iii).
      if (W.evalImp([i0.p, i1.p, i2.p, i3.p, lowP], d) === null || W.evalWxy([i3.p, i4.p, i5.p, lowP], -d) === null) return res;
      const sx = isMotive(Ls, g, i4, i5, d);
      // Primär nur, wenn (X) nachweislich korrektiv ist und keine 1W-Zählung die oberste Ebene bildet: Deren laufende Welle gibt dann
      // Richtung und Ziel vor (ab 1.62; vorher stand z. B. BTC 1T am 07.11.2026 ein Aufwärtsziel über der laufenden 1W-Welle [v] abwärts).
      const asMain = sx.seen && !sx.ok && !res.ctxTop && !res.ctxZoneUsed;
      const f = v => fx(v, pd(last)), leg = Math.abs(i5.p - lowP);
      const log = Math.max(i0.p, i1.p, i3.p, i5.p) / Math.min(i0.p, i1.p, i3.p, i5.p) > 2;   // große Spanne: prozentual projizieren
      const lab5 = W.lab(g, 'imp', 5), lab4 = W.lab(g, 'imp', 4), wx = i => W.lab(g - 1, 'wxy', i);
      const lv = [
        { p: log ? lowP * i3.p / i2.p : lowP + i3.p - i2.p, label: lab5 + ' = ' + W.lab(g, 'imp', 2) + '→' + W.lab(g, 'imp', 3) },
        ...[1.236, 1.618].map(r => ({ p: log ? lowP * Math.pow(i5.p / lowP, r) : lowP + d * r * leg, label: fx(r * 100, 1) + '% ' + wx(2) + '→' + wx(3) }))
      ].filter(l => l.p > 0 && d * (l.p - last) > 0).sort((a, b) => d * (a.p - b.p));
      if (!lv.length) return res;                                                  // alle Marken schon erreicht: kein Ziel mehr
      const core = lv.slice(0, 2), tgt = (core[0].p + core[core.length - 1].p) / 2;
      const dur = Math.max(6 * res.tfSec, Math.round(0.618 * (i3.t - i2.t)));
      const scen = {
        kind: 'ext4', dir: d, n: 4, score: asMain ? 0.75 : 0.55, deg: g, down: !up, degPath: false,
        path: [{ t: tNow, p: last, label: '' }, { t: tNow + dur, p: tgt, label: lab5, g }],
        zone: { lo: Math.min(...core.map(l => l.p)), hi: Math.max(...core.map(l => l.p)), w: core.length, levels: core.map(l => ({ p: l.p, label: l.label })) },
        boxes: [{ t0: tNow, t1: tNow + dur, kind: 'retr', levels: lv.map(l => ({ p: l.p, label: l.label + ' (' + f(l.p) + ')' })) }],
        invalid: { p: i1.p, text: EN ? 'wave ' + lab4 + ' must not overlap wave ' + W.lab(g, 'imp', 1) : 'Welle ' + lab4 + ' darf nicht in Welle ' + W.lab(g, 'imp', 1) + ' laufen' },
        title: (up ? (EN ? 'Upward impulse, wave ' : 'Aufwärtsimpuls, Welle ') : (EN ? 'Downward impulse, wave ' : 'Abwärtsimpuls, Welle ')) + lab4 + (EN ? ' as expanded W-X-Y' : ' als erweiterte W-X-Y'),
        state: (EN ? 'Wave ' : 'Welle ') + lab4 + (EN ? ' possibly complete at ' : ' möglicherweise abgeschlossen bei ') + f(lowP) + (EN ? ', wave ' : ', Welle ') + lab5 + (EN ? ' pending' : ' steht aus'),
        next: (EN ? 'Wave ' : 'Welle ') + lab5 + (up ? (EN ? ' above ' : ' über ') : (EN ? ' below ' : ' unter ')) + f(i3.p),
        reversal: null
      };
      const old = res.primary;
      const altOld = {
        kind: 'prevPrimary', dir: old.dir, path: old.path && old.path.length ? [{ t: tNow, p: last, label: '' }, old.path[old.path.length - 1]] : [],
        boxes: [], zone: old.zone ? { lo: old.zone.lo, hi: old.zone.hi } : null, reached: false, limits: [],
        title: (EN ? 'Alternative: ' : 'Alternative: ') + old.title, short: old.title
      };
      res.ext4 = { primary: asMain, dir: d, scen, xImpulse: sx.ok, w: i4, x: i5, low: { t: lowT, p: lowP } };
      const move = up ? (EN ? 'the rise ' : 'der Anstieg ') : (EN ? 'the decline ' : 'der Rückgang ');
      const why = sx.ok
        ? move + lab4 + '→' + lab5 + (EN ? ' counts as a valid motive wave (five waves) on a finer degree' : ' lässt sich auf einem feineren Grad als gültige Motivwelle (fünf Wellen) zählen')
        : !sx.seen ? move + lab4 + '→' + lab5 + (EN ? ' cannot be resolved into sub-waves on this timeframe' : ' lässt sich auf diesem Zeitrahmen nicht in Teilwellen auflösen')
        : !asMain ? (EN ? 'the running wave of the 1W count determines direction and target' : 'die laufende Welle der 1W-Zählung Richtung und Ziel vorgibt')
        : move + f(i4.p) + '→' + f(i5.p) + (EN ? ' is not a valid five-wave move on any finer degree (corrective) – it is read as wave ' : ' ist auf keinem feineren Grad eine gültige Fünfwellen-Bewegung (korrektiv) – er wird als Welle ') + wx(2) + (EN ? '' : ' gelesen');
      if (asMain) {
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
        const TL = up ? 'L' : 'H', TH = up ? 'H' : 'L';
        res.labels.push({ t: i4.t, p: i4.p, type: TL, text: W.lab(g - 1, 'wxy', 1), deg: g - 1 });
        res.labels.push({ t: i5.t, p: i5.p, type: TH, text: W.lab(g - 1, 'wxy', 2), deg: g - 1 });
        // Teilwellen von (Y): bisherige (a) und (b) des Rückgangs
        const oa = find(oldLabels, g, W.lab(g, 'abc', 1)), ob = find(oldLabels, g, W.lab(g, 'abc', 2));
        if (oa && ob && oa.t > i5.t && ob.t > oa.t && lowT > ob.t && g >= 2 && W.evalAbc([i5.p, oa.p, ob.p, lowP], -d) !== null) {
          res.labels.push({ t: oa.t, p: oa.p, type: TL, text: W.lab(g - 2, 'abc', 1), deg: g - 2 });
          res.labels.push({ t: ob.t, p: ob.p, type: TH, text: W.lab(g - 2, 'abc', 2), deg: g - 2 });
          res.lines[g - 2] = (res.lines[g - 2] || []).filter(sg => sg.every(q => q.t <= i5.t)).concat([[{ t: i5.t, p: i5.p }, { t: oa.t, p: oa.p }, { t: ob.t, p: ob.p }, { t: lowT, p: lowP }]]);
        }
        res.labels.push({ t: lowT, p: lowP, type: TL, text: yl + ' ' + lab4 + '?', deg: g, tent: true });
        res.lines = res.lines.map((segs, k) => k === g ? [[i0, i1, i2, i3].map(q => ({ t: q.t, p: q.p })).concat([{ t: lowT, p: lowP }])] : segs);   // (iv) läuft von (iii) bis zum bisherigen Extrem; ab 1.62 mit dem Start von (i)
        res.lines[g - 1] = (res.lines[g - 1] || []).filter(s => s.every(q => q.t <= i4.t)).concat([[{ t: i3.t, p: i3.p }, { t: i4.t, p: i4.p }, { t: i5.t, p: i5.p }, { t: lowT, p: lowP }]]);
        if (res.text && res.text.length) res.text[0] = (EN ? 'Previous count (now alternative): ' : 'Bisherige Zählung (jetzt Alternative): ') + res.text[0].replace(/^[^:]*: /, '');
        res.text = (res.text || []).concat([
          (EN ? 'Primary count: ' : 'Primärzählung: ') + scen.title + '. ' + scen.state + '.',
          (EN ? 'Reason: ' : 'Grund: ') + why + '.',
          (EN ? 'Target zone ' : 'Zielzone ') + lab5 + ': ' + lv.map(l => l.label + ' = ' + f(l.p)).join(' · ') + '.',
          (up ? (EN ? 'Count invalid below ' : 'Zählung ungültig unter ') : (EN ? 'Count invalid above ' : 'Zählung ungültig über ')) + f(i1.p) + ' (' + scen.invalid.text + ').',
          (EN ? 'Alternative: previous count – ' : 'Alternative: bisherige Zählung – ') + old.title + (old.zone ? ', ' + (EN ? 'target ' : 'Ziel ') + f(old.zone.lo) : '') + '.'
        ]);
      } else {
        res.text = (res.text || []).concat([(EN ? 'Further alternative: ' : 'Weitere Alternative: ') + scen.title + ' – ' + scen.state + (EN ? '; not primary because ' : '; nicht primär, weil ') + why + '.']);
      }
    } catch (e) { if (root.console && root.TRADSEE_DEBUG) root.console.error(e); }   // Zählung bleibt unverändert
    return res;
  }
  W.ext4 = ext4;
})(typeof window !== 'undefined' ? window : globalThis);
