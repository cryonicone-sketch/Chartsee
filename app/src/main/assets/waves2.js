/* Chartsee – Elliott-Engine v2, Teil 2: Szenarien, Zielzonen, Schlüsselmarken, Kanäle, Analysetext */
(function (root) {
  'use strict';
  const W = root.TradseeWaves, EW = root.TradseeElliott;
  const { clamp, avg } = W;
  const fx = W.fx, priceDec = W.priceDec;
  const pcs = r => fx(r * 100, 1) + ' %';
  /* Fibonacci-Marke zwischen a (Anfang) und b (Ende) bei Anteil r von b zurück Richtung a – bei mehr als Verdopplung logarithmisch */
  const fibBack = (a, b, r) => (Math.max(a, b) / Math.min(a, b) > 2 && a > 0 && b > 0) ? b * Math.pow(a / b, r) : b - r * (b - a);

  /* Konfluenz: dichteste Gruppe von Kandidatenpreisen innerhalb tol.
     Bei gleichem Gewicht gewinnt die Gruppe näher am aktuellen Kurs (ref). Besteht die beste Gruppe nur aus einer
     einzigen Marke, wird mit doppelter Toleranz nach einer echten Konfluenz gesucht. */
  function confluence(c, tol, ref) {
    if (!c.length) return null;
    c = c.slice().sort((a, b) => a.p - b.p);
    const pick = tl => {
      let best = null;
      for (let i = 0; i < c.length; i++) {
        let w = 0; const mem = [];
        for (let j = i; j < c.length && c[j].p - c[i].p <= tl; j++) { w += c[j].w; mem.push(c[j]); }
        const mid = (mem[0].p + mem[mem.length - 1].p) / 2, d = ref > 0 ? Math.abs(mid - ref) : 0;
        if (!best || w > best.w + 1e-9 || (Math.abs(w - best.w) <= 1e-9 && d < best.d)) best = { w, mem, d };
      }
      return best;
    };
    let best = pick(tol);
    if (best.mem.length < 2) { const b2 = pick(tol * 2); if (b2.mem.length >= 2) best = b2; }
    const ps = best.mem.map(x => x.p);
    return { lo: Math.min(...ps), hi: Math.max(...ps), w: best.w, levels: best.mem.map(x => ({ p: x.p, label: x.label })) };
  }

  /* Text einer Zielzone: eine einzelne Marke wird als Marke ausgegeben, nicht als Spanne "x – x" */
  function zoneText(z, f) {
    if (!z) return '';
    const n = z.levels ? z.levels.length : 0, lbl = n ? z.levels.map(x => x.label).join(', ') : '';
    if (n <= 1 || Math.abs(z.hi - z.lo) < 1e-12) return f(z.lo) + (lbl ? (EN ? ' (single Fibonacci level: ' : ' (einzelne Fibonacci-Marke: ') + lbl + ')' : '');
    return f(z.lo) + ' – ' + f(z.hi) + (EN ? ' (confluence of ' : ' (Konfluenz aus ') + n + (EN ? ' Fibonacci levels: ' : ' Fibonacci-Marken: ') + lbl + ')';
  }

  function analyze(bars, opts) {
    opts = opts || {};
    const n = bars ? bars.length : 0;
    if (n < 80) return { ok: false, reason: (EN ? 'Not enough price data (' : 'Zu wenig Kursdaten (') + n + (EN ? ' candles)' : ' Kerzen)') };
    const scale = opts.scale > 0 ? opts.scale : 1;
    const tfSec = opts.tfSec || (bars[n - 1].t - bars[n - 2].t) || 60;
    const Ls = W._nest(bars, scale, tfSec, null, opts.prevThr);
    const A = EW.atr(bars, 14), atr = A[n - 1] || 0, last = bars[n - 1].c;
    const counts = [0, 1, 2, 3].map(g => W._count(Ls[g], g, null, bars));
    // primärer Grad: gröbster mit ausreichender Passung, der ein laufendes Ende hat
    let gp = -1;
    for (const g of [3, 2, 1, 0]) { const c = counts[g]; if (c.ok && c.score >= 0.5 && Ls[g].length >= 5) { gp = g; break; } }
    if (gp < 0) for (const g of [2, 1, 0]) if (counts[g].ok) { gp = g; break; }
    if (gp < 0) return { ok: true, none: true, state: (EN ? 'No clean Elliott count detectable' : 'Keine saubere Elliott-Zählung erkennbar'), lastPrice: last, atr, thrRaw: Ls.raw };

    const L = Ls[gp], H = counts[gp].last, m = L.length;
    const provEnd = L[m - 1].prov;
    // Beschriftungen aller Grade.
    // Am Primärgrad wird NUR der Impuls H gezeigt, auf dem die Marken (iv-Tief, Korr %) und das Szenario beruhen –
    // nicht die komplette History-Kette dieses Grades. Sonst stammen gezeichnete Labels und Marken aus verschiedenen
    // Strukturen (z. B. ein altes „v" plus ein frisches „iv-Tief"), was als Verschiebung/Unterbrechung der Zählung erscheint.
    const labels = [];
    for (const c of counts) for (const it of c.items) {
      if (c.g === gp && it.h !== H) continue;
      for (const p of it.pts) {
        if (!p.label) continue;
        const tent = p.i === L[m - 1].i && L[m - 1].prov;
        labels.push({ t: p.t, p: p.p, type: p.type, text: p.label + (tent && p.deg === gp ? '?' : ''), deg: p.deg, tent: tent && p.deg === gp });
      }
    }
    // Wellenlinien je Grad (nur Struktur-Verbindungen, gröbster Grad kräftig). Primärgrad analog nur H.
    const lines = counts.map(c => {
      if (!c.ok) return [];
      const items = c.g === gp ? c.items.filter(it => it.h === H) : c.items;
      return items.map(it => it.pts.map(p => ({ t: p.t, p: p.p })));
    });

    const P = L.slice(H.s, H.e + 1).map(x => x.p), T = L.slice(H.s, H.e + 1).map(x => x.t);
    const d = H.d, up = d > 0, k = H.k, nW = k - 1;
    const wl = i => W.lab(gp, H.kind === 'imp' ? 'imp' : H.kind, i);
    // Dauer-Schätzung für projizierte Wellen
    const legs = []; for (let i = Math.max(1, m - 5); i < m; i++) legs.push({ b: L[i].i - L[i - 1].i, p: Math.abs(L[i].p - L[i - 1].p) });
    const avgB = Math.max(3, avg(legs.map(x => x.b))), avgP = avg(legs.map(x => x.p)) || 1;
    const dur = pr => Math.round(clamp(avgB * Math.abs(pr) / avgP, avgB * 0.5, avgB * 2.5));
    let tCur = bars[n - 1].t + 0;

    /* ---- Szenario aufbauen ---- */
    const sc = { kind: H.kind, dir: d, n: nW, score: counts[gp].score, deg: gp, path: [], zone: null, boxes: [], invalid: null, title: '', state: '', next: '' };
    const cand = [];
    const add = (p, label, w) => { if (p > 0 && isFinite(p)) cand.push({ p, label, w: w || 1 }); };
    // Projektion „r × Strecke a→b ab base“: linear, bei großer Spanne der Struktur (mehr als Verdopplung) logarithmisch; aufwärts nur bis
    // zum 10-Fachen, wie in waves5.js (ab 1.62). Vorher rechnete dieses Szenario immer linear, z. B. 100 → 45 → 80: Welle 3 bei -8,99.
    const pMax = Math.max(...P, last), pMin = Math.min(...P, last), LG = pMin > 0 && pMax / pMin > 2 && (!up || pMax / pMin <= 10);
    const prj = (base, a, b, r) => LG ? base * Math.pow(b / a, r) : base + r * (b - a);
    let endDir = 0, startPt = { t: T[T.length - 1], p: P[P.length - 1] };
    const lastPivot = L[m - 1];
    // Gegenbewegung seit Ende der Zählung (Kerzen + spätere Pivots): bei Welle 3 → laufende Welle 4
    const counterExt = W.extremeAfter(L, H.e, d, bars);
    const p4Theo = nW === 3 ? prj(P[3], P[3], P[2], 0.382) : null;
    const p4Act = nW === 3 && counterExt !== null && (d > 0 ? counterExt < p4Theo : counterExt > p4Theo) ? counterExt : null;
    if (H.kind === 'imp' && nW <= 4) {
      // Impuls läuft noch: restliche Wellen projizieren
      endDir = d;
      if (nW === 2) { [1, 1.618, 2.618].forEach(r => add(prj(P[2], P[0], P[1], r), 'W3 ' + fx(r * 100, 1) + '%', 1)); }
      if (nW <= 3) {
        const p3 = nW === 2 ? prj(P[2], P[0], P[1], 1.618) : P[3];
        if (p4Act === null) [0.236, 0.382, 0.5].forEach(r => add(prj(p3, p3, P[2], r), 'W4 ' + fx(r * 100, 1) + '%', 0.6));
        // Welle 4: tatsächliches Extrem, falls der Kurs schon tiefer (bzw. höher) gelaufen ist als die 38,2-%-Annahme
        const p4 = p4Act !== null ? p4Act : prj(p3, p3, P[2], 0.382);
        [0.618, 1, 1.618].forEach(r => add(prj(p4, P[0], P[1], r), 'W5 ' + fx(r * 100, 1) + '%', 1.2));
        [0.382, 0.618].forEach(r => add(prj(p4, P[2], p3, r), 'W5=W3×' + fx(r, 3), 0.9));
      } else {
        [0.618, 1, 1.618].forEach(r => add(prj(P[4], P[0], P[1], r), 'W5 ' + fx(r * 100, 1) + '%', 1.2));
        [0.382, 0.618, 1].forEach(r => add(prj(P[4], P[2], P[3], r), 'W5=W3×' + fx(r, 3), 0.9));
      }
      // Retracement der übergeordneten Bewegung (Grad+1) als zusätzliche Konfluenz
      const G = Ls[Math.min(3, gp + 1)];
      if (G.length >= 2) {
        const a = G[G.length - 2].p, b = G[G.length - 1].p;
        // nur wenn die übergeordnete Bewegung gegen die Impulsrichtung lief (Rücklauf einer Korrektur)
        if (Math.sign(b - a) === -d) [0.618, 0.786, 0.886].forEach(r => add(fibBack(a, b, r), 'Retr ' + fx(r * 100, 1) + '%', 0.8));
      }
      sc.title = (up ? (EN ? 'Upward' : 'Aufwärts') : (EN ? 'Downward' : 'Abwärts')) + (EN ? ' impulse ' : 'impuls ') + wl(1) + '–' + wl(5) + (EN ? ' (continuation)' : ' (Fortsetzung)');
      sc.state = (EN ? 'Wave ' : 'Welle ') + wl(nW) + (EN ? ' complete, wave ' : ' abgeschlossen, Welle ') + wl(nW + 1) + (EN ? ' running or next' : ' läuft bzw. folgt');
      sc.next = nW === 2 ? (EN ? 'Wave ' : 'Welle ') + wl(3) + (EN ? ' (usually the strongest), then ' : ' (meist stärkste), danach ') + wl(4) + (EN ? ' and ' : ' und ') + wl(5) : nW === 3 ? (EN ? 'Correction ' : 'Korrektur ') + wl(4) + (EN ? ', then ' : ', danach ') + wl(5) : (EN ? 'Final wave ' : 'Endwelle ') + wl(5);
      sc.invalid = { p: nW === 2 ? P[0] : P[1], text: nW === 2 ? (EN ? 'Above start of wave ' : 'Über Start von Welle ') + wl(1) : (EN ? 'Drop into the range of wave ' : 'Rückfall in den Bereich von Welle ') + wl(1) };
      if (!up) sc.invalid.text = sc.invalid.text.replace((EN ? 'Drop into' : 'Rückfall in'), (EN ? 'Rise into' : 'Anstieg in'));
      // Aufwärts liegt die Marke unter dem Start von Welle 1 (ab 1.62; vorher stand dort auch bei Aufwärtsimpulsen „Über Start“)
      else sc.invalid.text = sc.invalid.text.replace((EN ? 'Above start' : 'Über Start'), (EN ? 'Below start' : 'Unter Start'));
    } else if (H.kind === 'imp' || H.kind === 'diag') {
      // 5 Wellen fertig (Impuls oder Diagonale, ab 1.47) → Korrektur
      endDir = -d;
      const R = d * (P[5] - P[0]);
      [0.382, 0.5, 0.618, 0.786].forEach(r => add(fibBack(P[0], P[5], r), (EN ? 'Corr ' : 'Korr ') + fx(r * 100, 1) + '%', 1 + (r === 0.618 ? 0.4 : 0)));
      const wA = P[4]; add(wA, (EN ? 'Wave ' : 'Welle ') + wl(4) + (EN ? ' low' : '-Tief'), 1.2);
      const isDiag = H.kind === 'diag', dName = isDiag ? (up ? (EN ? 'Upward' : 'Aufwärts') : (EN ? 'Downward' : 'Abwärts')) + (EN ? ' diagonal' : 'diagonale') + (H.diag ? ' (' + H.diag + ')' : '') : '';
      sc.title = (EN ? 'A-B-C correction after ' : 'Korrektur A-B-C nach ') + (isDiag ? dName : (up ? (EN ? 'upward' : 'Aufwärts') : (EN ? 'downward' : 'Abwärts')) + (EN ? ' impulse' : 'impuls'));
      sc.state = (isDiag ? dName + ' ' : (EN ? 'Impulse ' : 'Impuls ')) + wl(1) + '–' + wl(5) + (EN ? ' probably complete' : ' vermutlich abgeschlossen'); sc.next = (EN ? 'A-B-C correction' : 'Korrektur A-B-C');
      sc.invalid = { p: P[5], text: (up ? (EN ? 'New high above' : 'Neues Hoch über') : (EN ? 'New low below' : 'Neues Tief unter')) + (EN ? ' end of wave ' : ' Ende Welle ') + wl(5) };
    } else {
      // Korrektur fertig → Gegenbewegung / neuer Impuls
      endDir = -d;
      const tot = Math.abs(P[P.length - 1] - P[0]);
      const a = Math.abs(P[1] - P[0]);
      [0.382, 0.5, 0.618, 1].forEach(r => add(fibBack(P[0], P[P.length - 1], r), (EN ? 'Recovery ' : 'Erholung ') + fx(r * 100, 1) + '%', 1));
      sc.title = (EN ? 'Trend reversal after correction' : 'Trendwende nach Korrektur');
      sc.state = (EN ? 'Correction probably complete' : 'Korrektur vermutlich abgeschlossen'); sc.next = (EN ? 'new impulse against the correction' : 'neuer Impuls gegen die Korrektur');
      sc.invalid = { p: P[P.length - 1], text: (d < 0 ? (EN ? 'New low below' : 'Neues Tief unter') : (EN ? 'New high above' : 'Neues Hoch über')) + (EN ? ' end of the correction' : ' Ende der Korrektur') };
    }
    // Konfluenzzone nur in Pfadrichtung
    const tol = W.zoneTol(atr, last);
    const ahead = cand.filter(c => endDir > 0 ? c.p > last : endDir < 0 ? c.p < last : true);
    sc.zone = ahead.length ? confluence(ahead, tol, last) : null;     // nie Ziele hinter dem Kurs
    // Pfad: beginnt beim jüngsten Wendepunkt (nie bei einem überholten, älteren Extrem).
    // Ausnahme Welle 3 abgeschlossen: Start am Ende von Welle 3, Welle 4 = tatsächliches Extrem, falls schon tiefer als die Annahme.
    const w4Run = H.kind === 'imp' && nW === 3;
    const startRef = w4Run ? { t: T[3], p: P[3] } : { t: lastPivot.t, p: lastPivot.p };
    sc.path.push({ t: startRef.t, p: startRef.p, label: '' });
    if (sc.zone) {
      const tgt = (sc.zone.lo + sc.zone.hi) / 2;
      const t0 = Math.max(startRef.t, bars[n - 1].t);
      let tt = t0 + dur(tgt - startRef.p) * tfSec;
      // Zwischenwellen (bei laufendem Impuls) einzeichnen
      if (H.kind === 'imp' && nW <= 3) {
        let cp = startRef.p, ct = t0;
        if (nW === 2) {
          // Welle-3-Ziel nie negativ: bei Abwärtsimpulsen mit großer Spanne logarithmisch projizieren
          let p3 = prj(P[2], P[0], P[1], 1.618);
          if (!(p3 > P[2] * 0.2) && d < 0) p3 = P[2] * Math.pow(P[1] / P[0], 1.618);
          ct += Math.round(dur(p3 - cp) * tfSec); cp = p3;
          sc.path.push({ t: ct, p: cp, label: wl(3) });
        }
        if (p4Act !== null) {
          // Welle 4 läuft bereits tiefer als die 38,2-%-Annahme: Extrem an seiner echten Stelle, Projektion ab heute
          let ti = bars.length - 1;
          for (let i = L[H.e].i + 1; i < n; i++) if ((d > 0 ? bars[i].l : bars[i].h) === p4Act) { ti = i; break; }
          sc.path.push({ t: bars[ti].t, p: p4Act, label: wl(4) + '?' });
          tt = bars[n - 1].t + Math.round(dur(tgt - p4Act) * tfSec);
        } else {
          let p4 = prj(cp, cp, P[2], 0.382);
          // Welle 4 nie in den Bereich von Welle 1 (Impulsregel, ab 1.45 auch für den gezeichneten Pfad)
          if (d > 0 ? p4 <= P[1] : p4 >= P[1]) p4 = P[1] + d * 0.1 * Math.abs(cp - P[1]);
          ct += Math.round(dur(p4 - cp) * tfSec);
          sc.path.push({ t: ct, p: p4, label: wl(4) });
          tt = ct + Math.round(dur(tgt - p4) * tfSec);
        }
      }
      sc.path.push({ t: tt, p: tgt, label: H.kind === 'imp' && nW <= 4 ? wl(5) : '' });
      // Wendepfeil: Umkehr nach Zielerreichung
      const ext = Math.abs(startRef.p - tgt) * 0.8;
      sc.reversal = { a: { t: tt, p: tgt }, b: { t: tt + Math.round(dur(ext) * tfSec), p: tgt - endDir * ext } };
    }

    /* ---- Alternativszenario: Gegenbewegung (Retracement der letzten Welle) zuerst ---- */
    const lp = L[m - 1], pp = L[m - 2];
    const leg = lp.p - pp.p;                           // letzte Bewegung (Vorzeichen = Richtung)
    const alt = { kind: 'bounce', dir: -Math.sign(leg), path: [], boxes: [], title: (EN ? 'Alternative: counter-move into the typical retracement zone' : 'Alternative: Gegenbewegung bis zur Regelanlaufzone'), zone: null };
    const rz = [0.5, 0.618, 0.786].map(r => ({ r, p: fibBack(pp.p, lp.p, r) }));
    // Box beginnt am Wendepunkt, an dem die Gegenbewegung startet (nicht am vorherigen Extrem → sonst überdeckt sie den Kursverlauf)
    alt.boxes.push({ t0: lp.t, t1: Math.max(lp.t, bars[n - 1].t) + 40 * tfSec, levels: rz.map(x => ({ p: x.p, label: fx(x.r * 100, 1) + '% (' + fx(x.p, priceDec(x.p)) + ')' })), kind: 'retr' });
    const midR = rz[1].p;
    alt.zone = { lo: Math.min(rz[0].p, rz[2].p), hi: Math.max(rz[0].p, rz[2].p) };
    alt.path.push({ t: lp.t, p: lp.p, label: '' });
    const tb = Math.max(lp.t, bars[n - 1].t) + dur(midR - lp.p) * tfSec;
    alt.path.push({ t: tb, p: midR, label: (H.kind === 'imp' && nW <= 4) ? wl(nW === 2 ? 2 : 4) : '' });
    if (sc.zone) alt.path.push({ t: tb + dur(((sc.zone.lo + sc.zone.hi) / 2) - midR) * tfSec, p: (sc.zone.lo + sc.zone.hi) / 2, label: '' });
    // Wurde die Zone schon erreicht / überschritten? Dann ist die Alternative erledigt
    alt.reached = (leg < 0 && last >= rz[0].p) || (leg > 0 && last <= rz[0].p);

    /* ---- Schlüsselmarken: Pivot-Cluster (Grad 1) ---- */
    const piv = Ls[1].concat(Ls[2]);
    const cl = [], ctol = Math.max(atr * 0.8, last * 0.004);
    for (const p of piv) {
      const c = cl.find(x => Math.abs(x.p - p.p) <= ctol);
      const q = { t: p.t, p: p.p, type: p.type };
      if (c) { c.p = (c.p * c.n + p.p) / (c.n + 1); c.n++; c.i = Math.max(c.i, p.i); c.mem.push(q); } else cl.push({ p: p.p, n: 1, i: p.i, mem: [q] });
    }
    const lv = cl.filter(c => Math.abs(c.p - last) > atr * 0.5).map(c => ({ p: c.p, n: c.n, rec: c.i / n, score: c.n + c.rec * 2, mem: c.mem }));
    const above = lv.filter(c => c.p > last).sort((a, b) => a.p - b.p).slice(0, 3);
    const below = lv.filter(c => c.p < last).sort((a, b) => b.p - a.p).slice(0, 3);
    // n und Wendepunkte der Häufung mitgeben: Infofenster beim Antippen des Schilds (ab 1.46)
    const lvOut = (c, kind) => {
      const seen = new Set(), pts = c.mem.filter(q => { const k = q.t + q.type; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => a.t - b.t);
      return { p: c.p, kind, n: pts.length, tol: ctol, pts };
    };
    const levels = above.map(c => lvOut(c, 'up')).concat(below.map(c => lvOut(c, 'down')));
    if (sc.invalid) levels.push({ p: sc.invalid.p, kind: 'inv' });

    /* ---- Kanal der letzten feinen Pivots ---- */
    let channel = null;
    const F = Ls[0].slice(-8), hs = F.filter(x => x.type === 'H').slice(-3), ls = F.filter(x => x.type === 'L').slice(-3);
    if (hs.length >= 2 && ls.length >= 2) {
      const ln = a => { const x = a[0], y = a[a.length - 1]; const s = (y.p - x.p) / ((y.i - x.i) || 1); return { s, at: i => x.p + s * (i - x.i) }; };
      const U = ln(hs), Lo = ln(ls), i0 = Math.min(hs[0].i, ls[0].i), i1 = n - 1;
      const w0 = U.at(i0) - Lo.at(i0), w1 = U.at(i1) - Lo.at(i1);
      if (w0 > 0 && w1 > 0 && Math.sign(U.s) === Math.sign(Lo.s) && Math.abs(U.s - Lo.s) < Math.abs(U.s + Lo.s) * 0.6 + 1e-12) {
        let st = 'intakt';
        if (last < Lo.at(i1) - atr * 0.3) st = 'bearish'; else if (last > U.at(i1) + atr * 0.3) st = 'bullish';
        channel = { upper: { a: { t: bars[i0].t, p: U.at(i0) }, b: { t: bars[i1].t, p: U.at(i1) } }, lower: { a: { t: bars[i0].t, p: Lo.at(i0) }, b: { t: bars[i1].t, p: Lo.at(i1) } }, status: st };
      }
    }

    /* ---- Analysetext (nur Sachstand, keine Empfehlung) ---- */
    const dec = priceDec(last), f = v => fx(v, dec);
    const txt = [];
    const degNames = W.degNames(tfSec), dg = degNames[gp];
    txt.push((EN ? 'Primary count (degree ' : 'Primäre Zählung (Grad ') + dg + '): ' + sc.title + '. ' + sc.state + '.');
    if (channel && channel.status !== 'intakt') txt.push((EN ? 'The most recently traded channel was broken ' : 'Der zuletzt gehandelte Kanal wurde ') + (channel.status === 'bearish' ? (EN ? 'to the downside' : 'nach unten') : (EN ? 'to the upside' : 'nach oben')) + (EN ? '.' : ' aufgelöst.'));
    if (sc.zone) txt.push((EN ? 'Expected target zone: ' : 'Erwartete Zielzone: ') + zoneText(sc.zone, f) + '.');
    if (sc.invalid) txt.push((EN ? 'Count invalid ' : 'Zählung ungültig ') + (up === (endDir > 0) ? (up ? (EN ? 'below ' : 'unter ') : (EN ? 'above ' : 'über ')) : (up ? (EN ? 'above ' : 'über ') : (EN ? 'below ' : 'unter '))) + f(sc.invalid.p) + ' (' + sc.invalid.text + ').');
    txt.push((EN ? 'Alternative: ' : 'Alternativ: ') + (alt.reached ? (EN ? 'Typical retracement zone (50–78.6 %: ' : 'Regelanlaufzone (50–78,6 %: ') + f(alt.zone.lo) + ' – ' + f(alt.zone.hi) + (EN ? ') already reached.' : ') bereits erreicht.') : (EN ? 'Counter-move into the typical retracement zone ' : 'Gegenbewegung bis zur Regelanlaufzone ') + f(alt.zone.lo) + ' – ' + f(alt.zone.hi) + (EN ? ', then continuation of the primary scenario.' : ', danach Fortsetzung des Primärszenarios.')));

    const res = {
      ok: true, none: false, lastPrice: last, atr, scale, thr: Ls.thr, thrRaw: Ls.raw, mult: 3 * scale, gp, labels, lines, primary: sc, alt, levels, channel, text: txt,
      degrees: counts.map((c, g) => ({ g, ok: c.ok, score: c.score || 0, pivots: Ls[g].length })),
      pivots: Ls[0].length, provEnd, tfSec, degNames,
      // Kompatibilität zum bisherigen Karten-/Prompt-Code
      best: { kind: H.kind === 'imp' || H.kind === 'diag' ? 'impulse' : 'abc', diag: H.kind === 'diag', dir: d, trendDir: endDir || d, n: nW, score: counts[gp].score, state: sc.state, next: sc.next,
        pts: L.slice(H.s, H.e + 1).map((p, i) => ({ t: p.t, p: p.p, type: p.type, label: i ? wl(i) : '0' })),
        targets: sc.zone ? sc.zone.levels.map(x => ({ p: x.p, label: x.label })) : [], invalid: sc.invalid }
    };
    // Abwärtstrend-Analyse (waves3.js): zählt den Rückgang nach einem Hoch und ersetzt bei Bedarf das Primärszenario
    if (W.applyDown) W.applyDown(res, { bars, Ls, atr, last, tfSec, n });
    // Für die verschachtelte Gesamtzählung (waves5.js), nicht aufzählbar, damit Kopien/Prompts schlank bleiben
    Object.defineProperty(res, '_Ls', { value: Ls, enumerable: false });
    Object.defineProperty(res, '_bars', { value: bars, enumerable: false, writable: true });
    // Struktur der vorigen Analyse (vom Aufrufer gemerkt): bekommt in der Gesamtzählung einen kleinen Stabilitäts-Bonus
    Object.defineProperty(res, '_prev', { value: opts.prev || null, enumerable: false });
    if (opts.harmonize !== false && W.harmonize && !opts.deferHarmonize) W.harmonize(res, bars);
    return res;
  }
  /* Toleranz einer Zielzone: 2,5 ATR, mindestens 1,5 % und höchstens 5 % vom Kurs. Ohne Obergrenze wurden die Zonen auf
     großen Zeitrahmen (großer ATR) im Rückblick-Test im Median 7–15 % und teils über 20 % breit. */
  W.zoneTol = (atr, last) => Math.min(Math.max(atr * 2.5, last * 0.015), last * 0.05);
  W.confluence = confluence;
  W.zoneText = zoneText;
  W.analyze = analyze;
})(typeof window !== 'undefined' ? window : globalThis);
