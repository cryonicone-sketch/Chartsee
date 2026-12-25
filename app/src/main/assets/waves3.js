/* Chartsee – Elliott-Engine v2, Teil 3: Abwärtstrend-Analyse
   Findet das Hoch, von dem der Rückgang ausgeht, zählt den Rückgang je Wellengrad (Impuls 1-5, Korrektur A-B-C, W-X-Y oder
   erste Abwärtswelle), bestimmt Zielzone (Fibonacci-Konfluenz inkl. Rücklauf der vorherigen Aufwärtsbewegung), Gegenbewegung,
   Invalidierung und Alternativszenario. Das Ergebnis ersetzt das Primärszenario, wenn eine Abwärtsstruktur erkannt wurde. */
(function (root) {
  'use strict';
  const W = root.TradseeWaves;
  const { clamp, avg, tri } = W;
  const fx = W.fx, priceDec = W.priceDec;
  const pc = r => fx(r * 100, 1) + '%';
  const DW = [0.88, 0.94, 1, 1.06];                       // Vorrang gröberer Grade bei ähnlicher Passung
  /* Fibonacci-Marken zwischen zwei Kursen: linear, bei großer Spanne (mehr als Verdopplung) logarithmisch – wie bei den
     Kurszielen. fibUp: Anteil r der Spanne vom Tief aus nach oben, fibDn: vom Hoch aus nach unten. */
  const big = (a, b) => Math.max(a, b) / Math.min(a, b) > 2;
  const fibUp = (lo, hi, r) => big(lo, hi) && lo > 0 ? lo * Math.pow(hi / lo, r) : lo + r * (hi - lo);
  const fibDn = (hi, lo, r) => big(lo, hi) && lo > 0 ? hi * Math.pow(lo / hi, r) : hi - r * (hi - lo);

  /* Hoch, von dem der Rückgang ausgeht: höchstes Hoch der letzten Wendepunkte (Grad 2) */
  function topOf(Ls) {
    const L2 = Ls[2]; if (!L2 || L2.length < 3) return null;
    let top = null;
    for (const p of L2.slice(-14)) if (p.type === 'H' && (!top || p.p > top.p)) top = p;
    return top;
  }

  /* Korrektur A-B-C abwärts, großzügiger bewertet als die Aufwärts-Variante (C darf 0,5 – 2,6 × A sein) */
  /* Abwärts-A-B-C: harte Regeln nach Typ (Zickzack / Flat / Expanded / Running) aus waves.js (abcType, ab 1.47).
     Die eigene, breitere Proportions-Bewertung dieses Moduls bleibt für Zickzacks erhalten; Flats nutzen die Typ-Bewertung. */
  function scoreAbc(P) {
    const r = W.abcType(P, -1); if (!r) return null;
    if (r.type !== (EN ? 'Zigzag' : 'Zickzack')) return r.score;
    P = W.logP(P);
    const A = P[0] - P[1], B = P[2] - P[1];
    const s = [tri(B / A, ...W.ABC.zzB)];             // dieselbe B-Regel wie in der verschachtelten Zählung (ab 1.49)
    if (P.length >= 4) { const C = P[2] - P[3]; s.push(tri(C / A, 0.4, 0.618, 1.7, 2.8) * (C > B ? 1 : W.ABC.zzTrunc)); }
    return Math.max(avg(s), r.score);
  }

  /* Hypothesen für den Rückgang ab dem Hoch (Index ti) auf Grad g */
  function readings(L, ti, g) {
    const Q = L.slice(ti), n = Q.length - 1, out = [];
    if (n < 1 || n > 6) return out;
    const P = Q.map(x => x.p);
    const mk = (kind, k, score) => { if (score !== null && score > 0) out.push({ kind, g, k, score, Q: Q.slice(0, k), P: P.slice(0, k) }); };
    if (n === 1) mk('leg', 2, 0.5);
    else {
      // Der jeweils letzte Wendepunkt kann schon der Beginn der Gegenbewegung nach einer vollständigen Struktur sein
      // (n = 4: A-B-C + Gegenbewegung, n = 6: 5 Wellen + Gegenbewegung), daher werden auch kürzere Präfixe geprüft.
      const ki = n === 6 ? 6 : n + 1;
      { const si = W.evalImp(P.slice(0, ki), -1); if (si !== null) mk('imp', ki, si * [0, 0, 0, 0.55, 0.7, 0.85, 1][ki]); }
      const ka = n === 4 ? 4 : n + 1;
      if (n <= 4 && n >= 2) {
        const sa = scoreAbc(P.slice(0, ka)); if (sa !== null) mk('abc', ka, sa * (ka === 3 ? 0.6 : 0.85) * (n === 4 ? 0.95 : 1) * (W.abcTime ? W.abcTime(Q.slice(0, ka).map(x => x.i)) : 1));
        if (ka === 4) { const sw = W.evalWxy(P.slice(0, 4), -1); if (sw !== null) mk('wxy', 4, sw * 0.9 * (n === 4 ? 0.95 : 1)); }
      }
    }
    return out;
  }

  /* Zählung der Aufwärtsbewegung bis zum Hoch (rückwärts verkettet), damit die Beschriftung lückenlos weiterläuft */
  function chainTo(L, e, g) {
    const items = [];
    const ptsOf = h => L.slice(h.s, h.e + 1).map((p, i) => Object.assign({}, p, { label: i === 0 ? '' : W.lab(g, h.kind, i), deg: g }));
    let best = null;
    for (const h of W._hypsEnding(L, e)) if (h.k >= 4 && (!best || h.score > best.score)) best = h;
    if (!best || best.score < 0.4) return items;
    items.push({ h: best, pts: ptsOf(best) });
    let cur = best.s, guard = 0;
    while (cur >= 3 && guard++ < 6) {
      let nb = null;
      for (const h of W._hypsEnding(L, cur)) if (h.k >= 4 && (!nb || h.score > nb.score)) nb = h;
      if (!nb || nb.score < 0.45) { cur--; continue; }
      items.unshift({ h: nb, pts: ptsOf(nb) });
      cur = nb.s;
    }
    return items;
  }

  /* Szenario aus einer Hypothese aufbauen */
  function build(R, c) {
    const { g, kind, k, P, Q } = R, last = c.last, atr = c.atr, tf = c.tfSec, bars = c.bars, nb = bars.length;
    const lk = kind === 'imp' ? 'imp' : kind === 'wxy' ? 'wxy' : 'abc';
    const wl = i => W.lab(g, lk, i);
    const NW = kind === 'imp' ? 5 : 3;
    const lastQ = Q[k - 1], prevQ = Q[k - 2];
    // Abstände: bei großer Spanne der Struktur logarithmisch (prozentual), sonst linear – passend zur Messung der Proportionen
    const LG = big(Math.max(...P, last), Math.min(...P, last));
    const dst = (a, b) => LG ? Math.log(a / b) : a - b;    // vorzeichenbehaftet, a über b positiv
    const legLen = Math.abs(dst(lastQ.p, prevQ.p)) || 1e-12;
    const away = lastQ.type === 'L' ? dst(last, lastQ.p) : dst(lastQ.p, last);
    const done = away >= 0.2 * legLen;                     // Gegenbewegung bzw. Wendung hat bereits begonnen
    const cw = k - 1;                                      // zuletzt gezählte Welle
    const bounceWave = f => kind === 'imp' ? f % 2 === 0 : f === 2;
    // Korrektur mit zu kurzer Welle C (< 0,95 × A) und erst kleiner Gegenbewegung: Welle C gilt als noch nicht abgeschlossen
    const shortC = (kind === 'abc' || kind === 'wxy') && cw === 3 && dst(P[2], P[3]) / dst(P[0], P[1]) < 0.95 && away < 0.5 * legLen;
    const F = shortC ? 3 : done ? cw + 1 : cw;             // Welle im Fokus
    const complete = F > NW;
    const cRatio = cw >= 3 && P[0] > P[1] ? dst(P[2], P[3]) / dst(P[0], P[1]) : 0;
    const P0 = P[0], P1 = P[1];
    const cand = [], add = (p, label, w) => { if (p > 0 && isFinite(p)) cand.push({ p, label, w: w || 1 }); };
    // Abwärtsprojektion: linear; logarithmisch bei großer Bezugswelle (mehr als Verdopplung) oder wenn die lineare Projektion
    // mehr als die Hälfte des Ausgangskurses abziehen würde (vorher erst ab 80 % – ergab z. B. BTC-Ziele um 22.000 bei Kurs 78.000)
    const dnp = (base, hi, lo, r) => { const lin = base - r * (hi - lo); return (hi / lo > 2 || lin <= base * 0.5) ? base * Math.pow(lo / hi, r) : lin; };
    const declineTargets = (f, base) => {
      if (kind === 'imp') {
        if (f === 3) [1, 1.618, 2.618].forEach(r => add(dnp(base, P0, P1, r), 'W3 ' + pc(r), r === 1.618 ? 1.2 : 1));
        else if (f === 5) {
          [0.618, 1, 1.618].forEach(r => add(dnp(base, P0, P1, r), 'W5 ' + pc(r), 1.2));
          if (k >= 4) [0.382, 0.618, 1].forEach(r => add(dnp(base, P[2], P[3], r), 'W5=W3×' + fx(r, 3), 0.9));
        }
      } else if (f === 3) {
        const Y = kind === 'wxy';
        (Y ? [0.618, 1, 1.618] : [0.618, 1, 1.272, 1.618]).forEach(r => add(dnp(base, P0, P1, r), (Y ? 'Y ' : 'C ') + pc(r), r === 1 ? 1.2 : 1));
      }
    };
    let endDir = -1, bounceLv = null; const boxes = [];
    // Bisheriges Extrem der laufenden Gegenbewegung (höchstes Hoch seit dem letzten gezählten Tief). Eine laufende Welle 2/4/B
    // endet nie unter ihrem bereits erreichten Extrem – ihr projiziertes Ende muss mindestens dort liegen (ab 1.45; vorher
    // zeigte der Pfad z. B. bei SUI das Ende von (ii) bei 61,8 % = 1,045, obwohl (ii) schon 1,2947 erreicht hatte).
    let hiSince = -Infinity, hiSinceI = -1;
    if (lastQ.type === 'L') for (let i = (lastQ.i || 0) + 1; i < nb; i++) if (bars[i].h > hiSince) { hiSince = bars[i].h; hiSinceI = i; }
    // Laufende Welle B, die den Start von A erreicht oder überschritten hat (Flat, ab 1.62): Das ist erlaubt, solange B höchstens
    // ABC.bMax × A lang wird. Vorher blieb der Start die Ungültigkeitsmarke, obwohl der Kurs schon dort oder darüber stand.
    const flatB = kind !== 'imp' && F === 2 && Math.max(hiSince, last) >= P0, capB = flatB ? fibUp(P1, P0, W.ABC.bMax) : P0;
    let bounceEnd = null, bouncePast = false, recPast = false, recRatio = 0, recNext = 0;
    if (complete) {
      endDir = 1;
      // Erholung nach abgeschlossener Struktur (ab 1.55): Hat die Gegenbewegung die Regelzone (61,8 %) schon überschritten,
      // gelten nur noch Marken jenseits ihres bisherigen Extrems (78,6 / 88,6 / 100 %). Vorher blieb die Zone stur bei
      // 38,2–61,8 % und der Pfad zeigte vom Strukturende dorthin – z. B. XRP 1W: Rücksetzer-Ziel 1,46–2,30 und Pfeil ab
      // 3,66, obwohl der Kurs schon bei 0,98 stand (Tief 0,893, 77,8 % Rücklauf).
      const rl = r => fibUp(lastQ.p, P0, r), r618 = rl(0.618);
      if (hiSinceI >= 0 && hiSince > lastQ.p) {
        const lgR = big(lastQ.p, P0) && lastQ.p > 0;
        recRatio = lgR ? Math.log(hiSince / lastQ.p) / Math.log(P0 / lastQ.p) : (hiSince - lastQ.p) / (P0 - lastQ.p);
      }
      if (hiSince > r618) {
        recPast = true;
        // Ziel ist die nächste Marke jenseits des bisherigen Extrems (wie bei laufenden Gegenwellen 2/4/B)
        const nx = [0.786, 0.886, 1].map(r => ({ r, p: r === 1 ? P0 : rl(r) })).find(x => x.p > hiSince);
        if (nx) { recNext = nx.r; add(nx.p, nx.r === 1 ? (EN ? 'Recovery 100% (start of the structure)' : 'Erholung 100% (Start der Struktur)') : (EN ? 'Recovery ' : 'Erholung ') + pc(nx.r), 1); }
      } else {
        // Schon erreichte Marken entfallen (ab 1.62): nur Marken jenseits des bisherigen Extrems der Erholung, 61,8 % bleibt hier
        // immer übrig. Vorher blieb es bei 38,2–61,8 % – z. B. BTC 1W am 17.05.2021: Kurs 34.834 mitten in der Zone 27.234–41.586.
        const ref = Math.max(last, hiSince);
        [0.382, 0.5, 0.618].filter(r => rl(r) > ref || r === 0.618).forEach(r => add(rl(r), (EN ? 'Recovery ' : 'Erholung ') + pc(r), r === 0.618 ? 1.3 : 1));
      }
    } else if (bounceWave(F)) {
      const hi = F === 2 ? P0 : P[2], lo = F === 2 ? P1 : P[3];
      const rs = F === 2 ? [0.5, 0.618, 0.786] : [0.236, 0.382, 0.5];
      bounceLv = rs.map(r => ({ r, p: fibUp(lo, hi, r) }));
      // Projiziertes Ende der Gegenbewegung: 61,8 % (Welle 2) bzw. 38,2 % (Welle 4) – liegt das bisherige Extrem schon darüber,
      // die nächste Fibonacci-Marke jenseits davon (bis 88,6 % bzw. 50 %), sonst die Mitte zwischen Extrem und Ungültigkeitsmarke.
      // Die Ungültigkeitsmarke (Start von Welle 1 bzw. Ende von Welle 1 bei Welle 4) wird nie erreicht.
      const lim = F === 2 || kind !== 'imp' ? capB : P1;
      bounceEnd = Math.max(bounceLv[1].p, done ? last : lastQ.p);
      if (hiSince > bounceEnd) {
        bouncePast = true;
        const more = (flatB ? [1.236, 1.382] : F === 2 ? [0.618, 0.786, 0.886] : [0.382, 0.5]).map(r => fibUp(lo, hi, r)).filter(p => p > hiSince && p < lim);
        const mid = LG ? Math.sqrt(hiSince * lim) : (hiSince + lim) / 2;
        bounceEnd = more.length ? more[0] : Math.max(hiSince, Math.min(mid, lim - 0.25 * (lim - hiSince)));
      }
      if (F + 1 <= NW) declineTargets(F + 1, bounceEnd);
    } else if (F >= 3 && P[F - 1] !== undefined) declineTargets(F, P[F - 1]);
    else if (kind === 'leg' && g > 0) {
      // Erste Abwärtswelle: Projektionen aus der Unterteilung auf dem nächstfeineren Grad (letzte Teilwelle c = 100 / 161,8 % von a)
      const Lf = c.Ls[g - 1].filter(q => q.i >= c.top.i), m = Lf.length;
      if (m >= 4 && Lf[m - 1].type === 'L') {
        const Ha = Lf[m - 4], La = Lf[m - 3], Hb = Lf[m - 2];
        if (Ha.type === 'H' && Ha.p > La.p && Hb.p > La.p) [1, 1.618].forEach(r => add(dnp(Hb.p, Ha.p, La.p, r), (EN ? 'Sub-wave c ' : 'Teilwelle c ') + pc(r) + (EN ? ' of a' : ' von a'), r === 1 ? 0.7 : 0.6));
      }
    }

    // Rücklaufmarken der vorherigen Aufwärtsbewegung (Start → Hoch)
    const S = c.adv, top = c.top;
    let retr = [];
    if (S && top.p > S.p) {
      retr = [0.382, 0.5, 0.618, 0.786].map(r => ({ r, p: fibDn(top.p, S.p, r), label: (EN ? 'Corr ' : 'Korr ') + pc(r), log: big(S.p, top.p) }));
      if (endDir < 0) retr.forEach(x => { if (x.p < last - 0.3 * atr) add(x.p, x.label, x.r === 0.618 ? 1.2 : x.r === 0.5 ? 0.9 : x.r === 0.382 ? 0.7 : 0.8); });
    }
    // bisheriges Extrem der laufenden Welle. Läuft die Abwärtswelle ab einem Hoch (lastQ = Hoch), zählt ihr tiefstes Tief seither
    // (ab 1.45; vorher nur der aktuelle Kurs – Ziele konnten dann zwischen Kurs und bereits erreichtem Extrem liegen, z. B. ein
    // gespiegeltes Aufwärtsziel (c) bei 1,04, obwohl (c) schon 1,29 erreicht hatte)
    let lowRef = !done && lastQ.type === 'L' ? Math.min(last, lastQ.p) : last;
    if (lastQ.type === 'H' && !bounceLv) for (let i = (lastQ.i || 0) + 1; i < nb; i++) lowRef = Math.min(lowRef, bars[i].l);
    if (endDir < 0 && !cand.some(x => x.p < lowRef - 0.3 * atr)) {
      const base = Math.min(last, lastQ.p, lowRef);
      [0.618, 1].forEach(r => add(dnp(base, P0, P1, r), 'Ext ' + pc(r), 0.6));
    }
    // Plausibilitätsgrenze: keine Abwärtsprojektion mehr als 85 % unter dem Start der Struktur (sonst Ziele nahe null)
    // (Nicht bei logarithmisch gespiegelten Aufwärtsstrukturen: dort entspräche die Grenze einem Kursziel von höchstens 6,7 × Start.)
    // Die Grenze liegt höchstens bei 40 % des bisherigen Tiefs: Ist der Kurs schon mehr als 85 % gefallen (z. B. SUI
    // 5,37 → 0,63), wurden vorher alle Ziele unter dem Kurs verworfen und nur Marken über dem Kurs blieben übrig.
    const floorP = Math.min(P0 * 0.15, Math.min(last, lastQ.p) * 0.4);
    if (!c.mirLog) for (let i = cand.length - 1; i >= 0; i--) if (cand[i].p < floorP) cand.splice(i, 1);
    // Bei gespiegelten Aufwärtsstrukturen: keine Ziele über dem Dreifachen des aktuellen Kurses (gespiegelt: unter einem Drittel)
    if (c.mirLog) for (let i = cand.length - 1; i >= 0; i--) if (cand[i].p < last / 3) cand.splice(i, 1);
    const tol = W.zoneTol(atr, c.pctBase || last);
    // Läuft die zuletzt gezählte Abwärtswelle noch, zählen nur Marken jenseits ihres bisherigen Tiefs – eine Marke zwischen Tief und
    // Kurs ist schon erreicht (vorher zeigte der Pfad dann vom Tief aus leicht nach oben, beschriftet als laufende Welle)
    const ahead = cand.filter(x => endDir < 0 ? x.p < lowRef - 0.3 * atr : x.p > last);
    let zone;
    if (complete) {                                        // Erholung: ganze Spanne 38,2 – 61,8 % der Abwärtsbewegung als Zone
      const ps = cand.map(x => x.p);
      // Ohne Marke kein Ziel (ab 1.62): Hat die Erholung den Start der Struktur schon überschritten, bleibt keine Marke übrig; vorher
      // entstand dann eine Zone aus leeren Grenzen (gespiegelt „-0 – 0“, z. B. SOL 1T bei Kurs 66,46).
      zone = !ps.length ? null : { lo: Math.min(...ps), hi: Math.max(...ps), w: cand.length, levels: cand.map(x => ({ p: x.p, label: x.label })) };
    } else zone = ahead.length ? W.confluence(ahead, tol, last) : null;
    // Vorher: Lag keine Marke mehr in Laufrichtung (Welle hat alle üblichen Ziele schon überschritten), wurde die Zone aus
    // Marken HINTER dem Kurs gebildet – z. B. Ziel 1,42 über dem Kurs 0,85 für eine fallende Welle c, Pfad und Wendepfeil
    // zeigten dann nach oben. Jetzt gibt es in diesem Fall kein Ziel.

    // Dauer-Schätzung für den Pfad
    const Lg = c.Ls[g], legs = [];
    for (let i = Math.max(1, Lg.length - 5); i < Lg.length; i++) legs.push({ b: Lg[i].i - Lg[i - 1].i, p: Math.abs(Lg[i].p - Lg[i - 1].p) });
    const avgB = Math.max(3, avg(legs.map(x => x.b))), avgP = avg(legs.map(x => x.p)) || 1;
    const dur = pr => Math.round(clamp(avgB * Math.abs(pr) / avgP, avgB * 0.5, avgB * 2.5)) * tf;

    // Pfad
    const path = [{ t: lastQ.t, p: lastQ.p, label: '' }];
    const tgt = zone ? (zone.lo + zone.hi) / 2 : null;
    let tt = Math.max(bars[nb - 1].t, lastQ.t);
    if (bounceLv && endDir < 0) {
      const bp = bounceEnd !== null ? bounceEnd : Math.max(bounceLv[1].p, done ? last : lastQ.p);
      // Bisheriges Extrem der Gegenbewegung als Zwischenpunkt, damit der Pfad dem tatsächlichen Verlauf folgt
      if (bouncePast && hiSinceI >= 0) {
        path.push({ t: bars[hiSinceI].t, p: hiSince, label: '' });
        if (hiSinceI < nb - 1) path.push({ t: bars[nb - 1].t, p: last, label: '' });
      }
      tt += dur(bp - last); path.push({ t: tt, p: bp, label: wl(F) });
      if (tgt && tgt < bp) { tt += dur(bp - tgt); path.push({ t: tt, p: tgt, label: F + 1 <= NW ? wl(F + 1) : '' }); }
      boxes.push({ t0: lastQ.t, t1: Math.max(bars[nb - 1].t, lastQ.t) + 40 * tf, kind: 'retr',
        levels: bounceLv.map(x => ({ p: x.p, label: pc(x.r) + ' (' + fx(x.p, priceDec(x.p)) + ')' })) });
    } else if (endDir < 0) {
      if (tgt) { tt += dur(last - tgt); path.push({ t: tt, p: tgt, label: F >= 2 && F <= NW ? wl(F) : '' }); }
    } else if (tgt) {
      // Abgeschlossene Struktur, Erholung schon weit gelaufen: Pfad über das bisherige Extrem und den aktuellen Kurs (ab 1.55)
      if (recPast && hiSinceI >= 0) {
        path.push({ t: bars[hiSinceI].t, p: hiSince, label: '' });
        if (hiSinceI < nb - 1) path.push({ t: bars[nb - 1].t, p: last, label: '' });
      }
      tt += dur(tgt - last); path.push({ t: tt, p: tgt, label: '' });
    }
    let reversal = null;
    if (tgt && path.length > 1) {
      const a = path[path.length - 1], b = path[path.length - 2];
      let ext = Math.abs(a.p - b.p) * 0.8;
      if (endDir > 0) ext = Math.min(ext, a.p * 0.6);
      let rp = a.p + (endDir < 0 ? ext : -ext);
      // Endet der Pfad mit Welle 3 eines Impulses, ist der Wendepfeil Welle 4: 38,2 % von Welle 3 und nie in den Bereich von
      // Welle 1 (Impulsregel). Vorher zeigte der Pfeil pauschal 80 % zurück – z. B. bis 0,89, weit über das Ende von (i) bei 0,635.
      const endWave = bounceLv ? F + 1 : F;
      if (kind === 'imp' && endDir < 0 && endWave === 3) {
        const w4 = fibUp(a.p, b.p, 0.382), cap4 = LG ? P1 * 0.98 : P1 - 0.02 * (P1 - a.p);
        rp = Math.min(w4, cap4);
        if (!(rp > a.p)) rp = a.p + 0.5 * (P1 - a.p);
        ext = rp - a.p;
      }
      reversal = { a: { t: a.t, p: a.p }, b: { t: a.t + dur(ext), p: rp } };
    }

    // Invalidierung
    let invalid;
    if (endDir > 0) invalid = { p: lastQ.p, text: (EN ? 'New low below the end of the downward structure' : 'Neues Tief unter Ende der Abwärtsstruktur') };
    // Diagonale (R.diag, von waves5.js als kind 'imp' übergeben, ab 1.47): Welle 4 darf in Welle 1 laufen; harte Grenze
    // ist der Start von Welle 3 (Welle 4 < 100 % von Welle 3)
    else if (kind === 'imp' && F >= 4 && R.diag && P.length >= 3) invalid = { p: P[2], text: (EN ? 'Above start of wave ' : 'Über Start von Welle ') + wl(3) + (EN ? ' (diagonal: wave ' : ' (Diagonale: Welle ') + wl(4) + (EN ? ' shorter than ' : ' kürzer als ') + wl(3) + ')' };
    else if (kind === 'imp' && F >= 4) invalid = { p: P1, text: (EN ? 'Rise into the range of wave ' : 'Anstieg in den Bereich von Welle ') + wl(1) };
    // Flat bzw. W-X-Y mit B (X) jenseits des Starts (ab 1.62): Die Marke ist dann das Ende von B – der Start wurde schon überschritten,
    // vorher lag die Ungültigkeit damit auf der falschen Seite des Kurses bzw. mitten in der laufenden Welle C.
    else if (kind !== 'imp' && k >= 3 && P[2] > P0) invalid = { p: P[2], text: (EN ? 'Above start of wave ' : 'Über Start von Welle ') + wl(3) };
    else if (flatB) invalid = { p: capB, text: wl(2) + (EN ? ' longer than ' : ' länger als ') + fx(W.ABC.bMax * 100, 0) + (EN ? '% of ' : '% von ') + wl(1) };
    else invalid = { p: P0, text: kind === 'imp' ? (EN ? 'Above start of wave ' : 'Über Start von Welle ') + wl(1) : (EN ? 'New high above the high from which the decline started' : 'Neues Hoch über dem Hoch, von dem der Rückgang ausgeht') };

    // Titel, Stand, Ausblick
    let title;
    if (kind === 'imp') title = (R.diag ? (EN ? 'Downward diagonal ' : 'Abwärtsdiagonale ') : (EN ? 'Downward impulse ' : 'Abwärtsimpuls ')) + wl(1) + '–' + wl(5);
    else if (kind === 'wxy') title = (EN ? 'Correction ' : 'Korrektur ') + wl(1) + '-' + wl(2) + '-' + wl(3) + (EN ? ' (double zigzag) downward' : ' (Doppelzickzack) abwärts');
    else if (kind === 'abc') title = (EN ? 'Correction ' : 'Korrektur ') + wl(1) + '-' + wl(2) + '-' + wl(3) + (EN ? ' downward' : ' abwärts');
    else title = (EN ? 'First downward wave ' : 'Erste Abwärtswelle ') + wl(1);
    const wn = f => (EN ? 'Wave ' : 'Welle ') + wl(f);
    let state, next;
    if (complete && recPast) { state = (EN ? 'Decline ' : 'Rückgang ') + wl(1) + '–' + wl(NW) + (EN ? ' probably complete, recovery already beyond 61.8% (so far ' : ' vermutlich abgeschlossen, Erholung schon über 61,8% hinaus (bisher ') + pc(recRatio) + ')'; next = zone ? (EN ? 'Recovery up to the next Fibonacci level (' + pc(recNext) + '), then continuation or trend reversal' : 'Erholung bis zur nächsten Fibonacci-Marke (' + pc(recNext) + '), danach Fortsetzung oder Trendwende') : (EN ? 'Recovery has nearly retraced the whole structure – the count loses its meaning' : 'Erholung hat die Struktur fast vollständig zurückgelaufen – die Zählung verliert ihre Aussagekraft'); }
    else if (complete) { state = (EN ? 'Decline ' : 'Rückgang ') + wl(1) + '–' + wl(NW) + (EN ? ' probably complete, recovery possible' : ' vermutlich abgeschlossen, Erholung möglich'); next = (EN ? 'Counter-move (recovery), then continuation or trend reversal' : 'Gegenbewegung (Erholung), danach Fortsetzung oder Trendwende'); }
    else {
      state = shortC ? wn(3) + (EN ? ' so far only ' : ' bisher nur ') + fx(cRatio, 2) + ' × ' + wl(1) + (EN ? ', probably still running' : ', läuft vermutlich weiter') : done ? wn(cw) + (EN ? ' complete, ' : ' abgeschlossen, ') + (EN ? wn(F).replace(/^W/, 'w') : wn(F)) + (EN ? ' running' : ' läuft') : wn(cw) + (EN ? ' running' : ' läuft');
      if (bounceWave(F)) next = (EN ? 'Counter-move ' : 'Gegenbewegung ') + wl(F) + (F + 1 <= NW ? (EN ? ', then ' : ', danach ') + wn(F + 1) : (EN ? ', then end of the structure' : ', danach Ende der Struktur'));
      else if (kind === 'imp') next = F === 3 ? wn(3) + (EN ? ' (usually the strongest), then ' : ' (meist die stärkste), danach ') + wl(4) + (EN ? ' and ' : ' und ') + wl(5) : F === 5 ? (EN ? 'Final wave ' : 'Endwelle ') + wl(5) + (EN ? ', then recovery' : ', danach Erholung') : (EN ? 'Counter-move, then another downward wave' : 'Gegenbewegung, danach weitere Abwärtswelle');
      else next = F === 3 ? wn(3) + (EN ? ', then counter-move or trend reversal' : ', danach Gegenbewegung bzw. Trendwende') : (EN ? 'Counter-move, then another downward wave' : 'Gegenbewegung, danach weitere Abwärtswelle');
    }

    // Proportionen: bei großer Spanne der Struktur (mehr als Verdopplung) logarithmisch, sonst linear – dieselbe Regel wie
    // bei Zielen und Rückläufen, damit Text, Karte und 1W-Zählung für dieselben Wendepunkte dieselben Verhältnisse zeigen
    const logR = LG;
    const ln = (a, b) => logR ? Math.abs(Math.log(a / b)) : Math.abs(a - b);
    const ratios = [], A1 = P0 > P1 ? ln(P0, P1) : 0, sfx = logR ? ' (log)' : '';
    if (A1 > 0) {
      if (kind === 'imp') {
        if (k >= 3) ratios.push(wn(2) + (EN ? ' retraces ' : ' korrigiert ') + pc(ln(P[2], P1) / A1) + (EN ? ' of ' : ' von ') + wl(1) + sfx);
        if (k >= 4) ratios.push(wn(3) + ' = ' + fx(ln(P[2], P[3]) / A1, 2) + ' × ' + wl(1) + sfx);
        if (k >= 5) ratios.push(wn(4) + (EN ? ' retraces ' : ' korrigiert ') + pc(ln(P[4], P[3]) / ln(P[2], P[3])) + (EN ? ' of ' : ' von ') + wl(3) + sfx);
        if (k >= 6) ratios.push(wn(5) + ' = ' + fx(ln(P[4], P[5]) / A1, 2) + ' × ' + wl(1) + sfx);
      } else {
        if (k >= 3) ratios.push(wn(2) + ' = ' + pc(ln(P[2], P1) / A1) + (EN ? ' of ' : ' von ') + wl(1) + sfx);
        if (k >= 4) ratios.push(wn(3) + ' = ' + fx(ln(P[2], P[3]) / A1, 2) + ' × ' + wl(1) + sfx);
      }
    }

    // Zeitverhältnis der ersten Gegenwelle zur ersten Welle (ab 1.49): steht bei den Proportionen; eine sehr kurze Welle B
    // wertet A-B-C in der Bewertung ab (abcTime in waves.js)
    if (k >= 3 && Q[0].i !== undefined && Q[1].i !== undefined && Q[2].i !== undefined) {
      const tA = Q[1].i - Q[0].i, tB = Q[2].i - Q[1].i;
      if (tA > 0 && tB >= 0) ratios.push((EN ? 'Duration: ' : 'Dauer: ') + wn(2) + ' ' + tB + (EN ? ' candle' : ' Kerze') + (tB === 1 ? '' : (EN ? 's' : 'n')) + ' = ' + pc(tB / tA) + (EN ? ' of the duration of ' : ' der Dauer von ') + wl(1) + ' (' + tA + (EN ? ' candle' : ' Kerze') + (tA === 1 ? '' : (EN ? 's' : 'n')) + ')');
    }

    // Alternativszenario
    // alt.limits (ab 1.49): Marken, an denen die Alternative entfällt bzw. ihre Zone als erreicht gilt – für Karte und Text.
    // alt.rev (ab 1.49): weitere Alternative „Rückgang bereits abgeschlossen – Trendwende“ mit Bestätigungsmarke.
    const alt = { kind: 'bounce', dir: 1, path: [], boxes: [], title: '', zone: null, short: '', reached: false, limits: [], rev: null, moving: false };
    if (complete) {
      alt.kind = 'ext'; alt.dir = -1; alt.title = (EN ? 'Alternative: decline continues (extension)' : 'Alternative: Rückgang setzt sich fort (Erweiterung)');
      alt.short = (EN ? 'Decline continues' : 'Rückgang läuft weiter');
      const ep = dnp(lastQ.p, P0, lastQ.p, 0.382);
      alt.zone = { lo: Math.min(ep, lastQ.p), hi: Math.max(ep, lastQ.p) };
      // Ist die Erholung schon weit gelaufen, beginnt der Pfeil am aktuellen Kurs statt am Strukturende (ab 1.55)
      if (recPast) alt.path.push({ t: bars[nb - 1].t, p: last, label: '' }, { t: bars[nb - 1].t + dur(Math.abs(last - ep)), p: ep, label: '' });
      else alt.path.push({ t: lastQ.t, p: lastQ.p, label: '' }, { t: Math.max(bars[nb - 1].t, lastQ.t) + dur(lastQ.p - ep), p: ep, label: '' });
      alt.reached = last <= ep;
      alt.limits.push({ p: ep, text: (EN ? 'Zone reached' : 'Zone erreicht') });
    } else if (bouncePast && kind === 'imp' && F + 1 <= NW && hiSinceI >= 0 && last < hiSince) {
      // Die Gegenbewegung hat ihre Regelzone schon überschritten und das Primärszenario verlangt ein neues Extrem darüber.
      // Gegenlesart: Die Gegenbewegung ist am bisherigen Extrem bereits abgeschlossen, die nächste Abwärtswelle läuft schon.
      alt.kind = 'done2'; alt.dir = -1;
      alt.titleP = hiSince;                                  // Preis im Titel: bei gespiegelten Aufwärtsstrukturen zurückrechnen (waves5)
      alt.title = (EN ? 'Alternative: wave ' : 'Alternative: Welle ') + wl(F) + (EN ? ' already complete at ' : ' bereits bei ') + fx(hiSince, priceDec(hiSince)) + (EN ? ', wave ' : ' abgeschlossen, Welle ') + wl(F + 1) + (EN ? ' running' : ' läuft');
      alt.short = wl(F) + (EN ? ' already complete' : ' schon fertig');
      const ps = (F + 1 === 3 ? [1, 1.618] : [0.618, 1]).map(r => dnp(hiSince, P0, P1, r)).filter(p => p > 0 && p < last);
      if (ps.length) {
        alt.zone = { lo: Math.min(...ps), hi: Math.max(...ps) };
        const ta = (alt.zone.lo + alt.zone.hi) / 2;
        alt.path.push({ t: bars[hiSinceI].t, p: hiSince, label: '' }, { t: Math.max(bars[nb - 1].t, lastQ.t) + dur(last - ta), p: ta, label: '' });
      }
      alt.reached = false;
      alt.limits.push({ p: hiSince, text: (EN ? 'void as soon as the counter-move exceeds its previous extreme' : 'entfällt, sobald die Gegenbewegung ihr bisheriges Extrem überschreitet') });
    } else if (bounceWave(F) && bounceLv && (() => { let x = last; for (let i = (lastQ.i || 0) + 1; i < nb; i++) x = Math.max(x, bars[i].h); return x >= bounceLv[0].p; })()) {
      // Gegenbewegung hat die Regelzone schon erreicht: „ohne größere Gegenbewegung" wäre überholt.
      // Alternative ist dann die größere Gegenbewegung bis 78,6 % (Welle 2) bzw. 50 % (Welle 4) und weiter bis zur Ungültigkeitsmarke.
      const lim = F === 2 ? capB : kind === 'imp' ? P1 : P0, deep = bounceLv[2].p;
      alt.kind = 'deep'; alt.dir = 1; alt.title = (EN ? 'Alternative: counter-move gets larger (' : 'Alternative: Gegenbewegung wird größer (') + pc(F === 2 ? 0.786 : 0.5) + (EN ? ' up to the invalidation level)' : ' bis zur Ungültigkeitsmarke)');
      alt.short = (EN ? 'Larger counter-move' : 'Größere Gegenbewegung');
      alt.zone = { lo: Math.min(deep, lim), hi: Math.max(deep, lim) };
      alt.path.push({ t: lastQ.t, p: lastQ.p, label: '' }, { t: Math.max(bars[nb - 1].t, lastQ.t) + dur(Math.abs(deep - last)), p: deep, label: '' });
      alt.reached = last >= deep;
      alt.limits.push({ p: deep, text: (EN ? 'Zone reached' : 'Zone erreicht') });
    } else if (bounceWave(F)) {
      alt.kind = 'direct'; alt.dir = -1; alt.title = (EN ? 'Alternative: decline continues without a larger counter-move' : 'Alternative: Rückgang setzt sich ohne größere Gegenbewegung fort');
      alt.short = (EN ? 'Without a larger counter-move' : 'Ohne größere Gegenbewegung');
      if (tgt) {
        alt.zone = { lo: zone.lo, hi: zone.hi };
        alt.path.push({ t: lastQ.t, p: lastQ.p, label: '' }, { t: Math.max(bars[nb - 1].t, lastQ.t) + dur(last - tgt), p: tgt, label: '' });
      }
      alt.reached = bounceLv ? last >= bounceLv[0].p : false;
      if (bounceLv) alt.limits.push({ p: bounceLv[0].p, text: (EN ? 'void from ' : 'entfällt ab ') + pc(bounceLv[0].r) + (EN ? ' retracement (the counter-move is then no longer small)' : ' Rücklauf (die Gegenbewegung ist dann nicht mehr klein)') });
    } else {
      // Gegenbewegung der LAUFENDEN Abwärtswelle: gemessen vom letzten gezählten Hoch bis zum tiefsten Kurs seither.
      // (Vorher wurde bei einem Hoch als letztem Punkt die Spanne „aktueller Kurs → vorheriges Tief“ genommen und die Box
      // ab dem Hoch gezeichnet – sie lag dann mitten in der Abwärtsbewegung.)
      let hi, lo, t0;
      if (lastQ.type === 'H') {
        let li = -1; lo = Infinity;
        for (let i = (lastQ.i || 0) + 1; i < nb; i++) if (bars[i].l < lo) { lo = bars[i].l; li = i; }
        if (li < 0) { lo = last; li = nb - 1; }
        hi = lastQ.p; t0 = bars[li].t;
      } else { lo = lastQ.p; hi = prevQ.p; t0 = lastQ.t; }
      const rz = [0.5, 0.618, 0.786].map(r => ({ r, p: fibUp(lo, hi, r) }));
      alt.title = (EN ? 'Alternative: counter-move into the typical retracement zone' : 'Alternative: Gegenbewegung bis zur Regelanlaufzone');
      alt.short = (EN ? 'Counter-move first' : 'Gegenbewegung zuerst');
      alt.zone = { lo: Math.min(rz[0].p, rz[2].p), hi: Math.max(rz[0].p, rz[2].p) };
      alt.boxes.push({ t0, t1: Math.max(bars[nb - 1].t, t0) + 40 * tf, kind: 'retr', levels: rz.map(x => ({ p: x.p, label: pc(x.r) + ' (' + fx(x.p, priceDec(x.p)) + ')' })) });
      const tb = Math.max(bars[nb - 1].t, t0) + dur(rz[1].p - last);
      alt.path.push({ t: t0, p: lo, label: '' }, { t: tb, p: rz[1].p, label: '' });
      if (tgt && tgt < rz[1].p) alt.path.push({ t: tb + dur(rz[1].p - tgt), p: tgt, label: '' });
      alt.reached = last >= rz[0].p;
      alt.limits.push({ p: rz[0].p, text: (EN ? 'Zone reached – the arrow is dropped (' : 'Zone erreicht – der Pfeil entfällt (') + pc(0.5) + (EN ? ' retracement)' : ' Rücklauf)') });
      alt.moving = lastQ.type === 'H';                       // Zone wird vom bisherigen Extrem aus gemessen und wandert mit jedem neuen Extrem
      // Weitere Alternative: Der Rückgang ist am bisherigen Extrem schon abgeschlossen (Trendwende).
      //  – drei Wellen gezählt bzw. laufend und die dritte ist mindestens 0,95 × die erste: als A-B-C vollständig lesbar
      //  – Impuls: Welle 5 läuft und hat das Ende von Welle 3 schon unterschritten
      // Bestätigung: Kurs jenseits des Starts der laufenden Welle (lastQ). Vorher gab es in dieser Lage nur
      // „Gegenbewegung, danach wieder abwärts“ – die vorzeitige Wende fehlte als Lesart.
      if (lastQ.type === 'H') {
        const legA = Math.abs(dst(P0, P1)) || 1e-12, legRun = Math.abs(dst(lastQ.p, lo));
        const revAbc = k === 3 && legRun >= 0.95 * legA, revImp = kind === 'imp' && k === 5 && lo < P[3];
        if (revAbc || revImp) {
          const t1 = Math.max(bars[nb - 1].t, t0) + dur(lastQ.p - last);
          alt.rev = {
            title: revAbc ? (EN ? 'Further alternative: decline already complete as an A-B-C correction (third wave = ' : 'Weitere Alternative: Rückgang als Korrektur A-B-C bereits abgeschlossen (dritte Welle = ') + fx(legRun / legA, 2) + (EN ? ' × first) – trend reversal' : ' × erste) – Trendwende')
              : (EN ? 'Further alternative: decline with wave ' : 'Weitere Alternative: Rückgang mit Welle ') + wl(5) + (EN ? ' already complete – trend reversal' : ' bereits abgeschlossen – Trendwende'),
            short: (EN ? 'Trend reversal' : 'Trendwende'), from: lo, confirm: lastQ.p, target: P0,
            path: [{ t: t0, p: lo, label: '' }, { t: t1, p: lastQ.p, label: '' }, { t: t1 + dur(P0 - lastQ.p), p: P0, label: '' }],
            limits: [{ p: lastQ.p, text: (EN ? 'Confirmation of the trend reversal (start of the current wave)' : 'Bestätigung der Trendwende (Start der laufenden Welle)') }, { p: lo, text: (EN ? 'void as soon as the current wave makes a new extreme' : 'entfällt, sobald die laufende Welle ein neues Extrem bildet') }]
          };
        }
      }
    }
    if (endDir < 0 && invalid) alt.limits.push({ p: invalid.p, text: (EN ? 'Count invalid – the alternative becomes void with it' : 'Zählung ungültig – die Alternative entfällt mit ihr') });
    return { F, cw, NW, done, complete, recPast, recRatio, endDir, bounceLv, zone, path, reversal, boxes, invalid, title, state, next, ratios, logR, alt, retr, wl, lastQ };
  }

  function applyDown(res, c) {
    res.down = null;
    try {
      const { bars, Ls, atr, last, n } = c;
      const top = topOf(Ls); if (!top || top.i > n - 4) return;
      let lowAfter = Infinity, lowI = -1;
      for (let i = top.i + 1; i < n; i++) if (bars[i].l < lowAfter) { lowAfter = bars[i].l; lowI = i; }
      const D = top.p - lowAfter;
      // Mindestrückgang: 4 % und 3 × ATR, bzw. ab 12 % immer (großer ATR im Tageschart darf die Abwärtsanalyse nicht blockieren)
      if (!(D >= top.p * 0.04 && (D >= 3 * atr || D >= top.p * 0.12)) || last >= top.p) return;
      if ((last - lowAfter) / D > 0.786) return;           // Rückgang bereits weitgehend aufgeholt
      // Start der vorherigen Aufwärtsbewegung
      let adv = null;
      for (const p of Ls[2].filter(q => q.i < top.i).slice(-10)) if (p.type === 'L' && (!adv || p.p < adv.p)) adv = p;
      if (adv && !(adv.p < top.p)) adv = null;
      const degNames = res.degNames || W.degNames(c.tfSec);
      // Hypothesen je Grad
      const all = [];
      for (let g = 3; g >= 0; g--) {
        const L = Ls[g], ti = L.findIndex(p => p.i === top.i);
        if (ti < 0 || ti >= L.length - 1 || L[ti].type !== 'H') continue;
        for (const r of readings(L, ti, g)) {
          // Regel seit dem letzten gezählten Wendepunkt schon gebrochen (ab 1.62, wie in countDegree): keine gültige Zählung
          const h = { kind: r.kind, s: ti, e: ti + r.k - 1, k: r.k, d: -1 };
          if (W.brokenBy(L, h, W.extremeAfter(L, h.e, -1, bars))) continue;
          r.ws = r.score * DW[g]; r.ti = ti; all.push(r);
        }
      }
      all.sort((a, b) => b.ws - a.ws);
      const R = all[0];
      if (!R || R.score < 0.4) return;
      const alt2 = all.find(x => x !== R && (x.kind !== R.kind || x.g !== R.g) && x.score >= 0.4 && x.ws >= R.ws * 0.6) || null;
      // Rücklauf-Anker: Start der Aufwärtszählung bis zum Hoch (Beginn von Welle 1), sonst tiefstes Tief davor
      const chain = chainTo(Ls[R.g], R.ti, R.g);
      if (chain.length) {
        const s0 = chain[0].pts[0];
        if (s0 && s0.type === 'L' && s0.p < top.p && (!adv || s0.i <= adv.i || s0.p <= adv.p)) adv = s0;
      }
      const B = build(R, { bars, Ls, atr, last, tfSec: c.tfSec, adv, top });
      const g = R.g, wl = B.wl, kind = R.kind;
      const dec = priceDec(last), f = v => fx(v, dec);

      // Beschriftung: Aufwärtszählung bis zum Hoch + Rückgang lückenlos auf demselben Grad
      let lab = [], lines = [];
      if (chain.length) {
        // Nur die unmittelbare Aufwärtsstruktur, die am Hoch endet – keine älteren, losgelösten Vorgänger-Segmente.
        // Sonst steht am Primärgrad ein altes „v" neben dem frischen Rückgang und die Zählung wirkt verschoben.
        const it = chain[chain.length - 1];
        lines.push(it.pts.map(p => ({ t: p.t, p: p.p })));
        for (const p of it.pts) if (p.label) lab.push({ t: p.t, p: p.p, type: p.type, text: p.label, deg: g, tent: false });
      } else {
        // Keine saubere Aufwärtszählung zum Hoch gefunden: nur das JÜNGSTE vorhandene Segment bis zum Hoch als
        // Kontext übernehmen – nicht die komplette alte Grad-Historie, sonst steht am Primärgrad wieder ein
        // Patchwork aus mehreren losgelösten Strukturen (z. B. „a b c … i ii iii") neben dem Rückgang.
        const prev = (res.lines[g] || []).filter(it => it.length && it[it.length - 1].t <= top.t);
        const cand = prev.length ? prev[prev.length - 1] : null;
        // nur übernehmen, wenn das Segment direkt am Hoch andockt – sonst entsteht ein Spalt zum Rückgang
        const ctx = cand && cand[cand.length - 1].t === top.t ? cand : null;
        if (ctx) {
          lines.push(ctx);
          const t0 = ctx[0].t, t1 = ctx[ctx.length - 1].t;
          lab = res.labels.filter(l => l.deg === g && l.t >= t0 && l.t <= t1);
        }
      }
      const prov = R.Q[R.k - 1].prov && !B.done;
      for (let i = 1; i < R.k; i++) {
        const q = R.Q[i], tent = prov && i === R.k - 1;
        lab.push({ t: q.t, p: q.p, type: q.type, text: wl(i) + (tent ? '?' : ''), deg: g, tent, down: true });
      }
      lines.push(R.Q.map(q => ({ t: q.t, p: q.p })));
      // Läuft der Rückgang laut Primärszenario weiter, sind Labels anderer Grade am letzten Tief nur vorläufig
      const lq = R.Q[R.k - 1];
      const others = res.labels.filter(l => l.deg !== g).map(l => {
        if (B.endDir < 0 && !B.complete && l.type === lq.type && l.t === lq.t && !/\?$/.test(l.text)) return Object.assign({}, l, { text: l.text + '?', tent: true });
        return l;
      });
      res.labels = others.concat(lab);
      res.lines = res.lines.slice(); res.lines[g] = lines;
      res.gp = g;

      // Primärszenario
      const sc = {
        kind: kind === 'imp' ? 'imp' : 'abc', dir: -1, n: B.cw, score: R.score, deg: g, path: B.path, zone: B.zone, boxes: B.boxes,
        invalid: B.invalid, title: B.title, state: B.state, next: B.next, reversal: B.reversal, down: true
      };
      res.primary = sc; res.alt = B.alt;
      res.levels = res.levels.filter(l => l.kind !== 'inv');
      if (sc.invalid) res.levels.push({ p: sc.invalid.p, kind: 'inv' });
      res.best = {
        kind: kind === 'imp' ? 'impulse' : 'abc', struct: kind === 'wxy' ? 'W-X-Y' : kind === 'leg' ? 'erste Welle' : null, dir: -1, trendDir: B.endDir, n: B.cw, score: R.score,
        state: B.state, next: B.next,
        pts: R.Q.map((q, i) => ({ t: q.t, p: q.p, type: q.type, label: i ? wl(i) + ((i === R.k - 1 && prov) ? '?' : '') : '0', tentative: i === R.k - 1 && prov })),
        targets: B.zone ? B.zone.levels.map(x => ({ p: x.p, label: x.label })) : [], invalid: B.invalid
      };

      // Analysetext (nur Sachstand)
      const drop = (last - top.p) / top.p * 100;
      const txt = [];
      txt.push((EN ? 'Downtrend: decline from the high at ' : 'Abwärtstrend: Rückgang vom Hoch bei ') + f(top.p) + (EN ? ' to ' : ' auf ') + f(last) + ' (' + fx(drop, 1) + (EN ? ' %), lowest point so far ' : ' %), bisher tiefster Punkt ') + f(lowAfter) + '.');
      txt.push((EN ? 'Count (degree ' : 'Zählung (Grad ') + degNames[g] + '): ' + B.title + '. ' + B.state + '.');
      if (B.ratios.length) txt.push((EN ? 'Proportions: ' : 'Proportionen: ') + B.ratios.join('; ') + '.');
      if (alt2) txt.push((EN ? 'Alternative count (fit ' : 'Alternative Zählung (Passung ') + Math.round(Math.min(1, alt2.score) * 100) + ' %): ' + altTitle(alt2, degNames) + '.');
      if (B.zone) txt.push((B.endDir < 0 ? (EN ? 'Expected target zone: ' : 'Erwartete Zielzone: ') : (EN ? 'Expected recovery zone: ' : 'Erwartete Erholungszone: ')) + W.zoneText(B.zone, f) + '.');
      if (adv) txt.push((EN ? 'Retracement of the upward move ' : 'Rücklauf der Aufwärtsbewegung ') + f(adv.p) + ' → ' + f(top.p) + (B.retr.length && B.retr[0].log ? (EN ? ' (logarithmic)' : ' (logarithmisch)') : '') + ': ' + B.retr.map(x => fx(x.r * 100, 1) + ' % = ' + f(x.p)).join(' · ') + '.');
      if (res.channel && res.channel.status !== 'intakt') txt.push((EN ? 'The most recently traded channel was broken ' : 'Der zuletzt gehandelte Kanal wurde ') + (res.channel.status === 'bearish' ? (EN ? 'to the downside' : 'nach unten') : (EN ? 'to the upside' : 'nach oben')) + (EN ? '.' : ' aufgelöst.'));
      txt.push((EN ? 'Count invalid ' : 'Zählung ungültig ') + (B.endDir < 0 ? (EN ? 'above ' : 'über ') : (EN ? 'below ' : 'unter ')) + f(B.invalid.p) + ' (' + B.invalid.text + ').');
      txt.push(B.alt.title + (B.alt.zone && B.alt.kind !== 'direct' ? ' (' + f(B.alt.zone.lo) + ' – ' + f(B.alt.zone.hi) + ')' : '') + (B.alt.reached ? (EN ? ' – already reached' : ' – bereits erreicht') : '') + '.');
      W.altNotes(B.alt, f).forEach(t => txt.push(t));
      res.text = txt;

      res.down = {
        deg: g, kind, title: B.title, state: B.state, next: B.next, score: R.score,
        top: { t: top.t, p: top.p }, low: { i: lowI, p: lowAfter }, dropPct: drop, adv: adv ? { t: adv.t, p: adv.p } : null,
        retr: B.retr.map(x => ({ r: x.r, p: x.p, label: x.label, log: !!x.log })), ratios: B.ratios,
        points: R.Q.map((q, i) => ({ t: q.t, p: q.p, type: q.type, label: i ? wl(i) : (EN ? 'High' : 'Hoch') })),
        alt: alt2 ? { title: altTitle(alt2, degNames), score: alt2.score, deg: alt2.g } : null, endDir: B.endDir, complete: B.complete
      };
    } catch (e) { res.down = null; if (root.console && root.TRADSEE_DEBUG) root.console.error(e); }
  }

  function altTitle(r, names) {
    const wl = i => W.lab(r.g, r.kind === 'imp' ? 'imp' : r.kind === 'wxy' ? 'wxy' : 'abc', i);
    const kn = r.kind === 'imp' ? (EN ? 'Downward impulse ' : 'Abwärtsimpuls ') + wl(1) + '–' + wl(5) : r.kind === 'wxy' ? (EN ? 'Correction ' : 'Korrektur ') + wl(1) + '-' + wl(2) + '-' + wl(3) + (EN ? ' (double zigzag)' : ' (Doppelzickzack)') : r.kind === 'abc' ? (EN ? 'Correction ' : 'Korrektur ') + wl(1) + '-' + wl(2) + '-' + wl(3) : (EN ? 'first downward wave' : 'erste Abwärtswelle');
    return kn + (EN ? ', degree ' : ', Grad ') + (names || W.DEG_NAME)[r.g] + ', ' + (r.k - 1) + (EN ? ' wave' : ' Welle') + (r.k - 1 === 1 ? '' : (EN ? 's' : 'n')) + (EN ? ' counted' : ' gezählt');
  }

  /* Zusatzzeilen zum Alternativszenario (ab 1.49): ab welchen Marken es entfällt, und die Lesart „Trendwende“ */
  W.altNotes = (alt, f) => {
    const out = [];
    if (!alt) return out;
    if (alt.limits && alt.limits.length) out.push((EN ? 'Levels of the alternative: ' : 'Marken der Alternative: ') + alt.limits.map(x => f(x.p) + ' = ' + x.text).join(' · ') + (alt.moving ? (EN ? '. The zone is measured from the previous extreme and shifts with every new extreme' : '. Die Zone wird vom bisherigen Extrem aus gemessen und verschiebt sich mit jedem neuen Extrem') : '') + '.');
    if (alt.rev) out.push(alt.rev.title + '. ' + alt.rev.limits.map(x => f(x.p) + ' = ' + x.text).join(' · ') + '.');
    return out;
  };
  W.downtrend = { topOf, readings, build, chainTo };
  W.applyDown = applyDown;
})(typeof window !== 'undefined' ? window : globalThis);
