/* Chartsee – Elliott-Engine v2: verschachtelte Wellengrade, Szenarien, Zielzonen, Schlüsselmarken, Kanäle
   Teil 1: Pivots, Regelprüfung, Zählung je Grad. Teil 2 (unten): Szenarien. Nutzt TradseeElliott.zigzag/atr. */
(function (root) {
  'use strict';
  const EW = root.TradseeElliott;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
  const tri = (x, lo, i1, i2, hi) => (x <= lo || x >= hi) ? 0 : x < i1 ? (x - lo) / (i1 - lo) : x <= i2 ? 1 : (hi - x) / (hi - i2);
  const near = (x, t, tol) => Math.max(0, 1 - Math.abs(x - t) / tol);

  /* Zahl mit d Nachkommastellen als Text, ohne Exponentenschreibweise (vorher z. B. „8,5e-7“ bei sehr kleinen Kursen) */
  const fx = (v, d) => {
    const x = Math.round(v * Math.pow(10, d)) / Math.pow(10, d);
    return (Math.abs(x) >= 1e-6 || !x ? x.toString() : x.toFixed(Math.min(20, d)).replace(/0+$/, '')).replace('.', EN ? '.' : ',');
  };
  /* Nachkommastellen für Kurse in Texten: ab 100 zwei, ab 1 drei, darunter fünf; unter 0,01 so viele, dass vier gültige Ziffern
     bleiben (ab 1.62). Vorher standen bei einem Kurs von 0,0000085 alle Ziele und Marken gleich als „0,00001“ im Text. */
  const priceDec = v => v >= 100 ? 2 : v >= 1 ? 3 : v >= 0.01 || !(v > 0) ? 5 : Math.min(16, 3 - Math.floor(Math.log10(v)));

  /* Grade: 0 fein … 3 grob. Basis-Schwellen in ATR, werden mit "scale" skaliert */
  const BASE = [2, 4, 7, 12];
  const COL = ['#9aa7c0', '#f472b6', '#ffd23f', '#4cc9f0'];
  const ROM = ['i', 'ii', 'iii', 'iv', 'v'];
  const DEG_NAME = ['Minuette', 'Minor', 'Intermediate', 'Primary'];
  /* Elliott-Gradnamen passend zum Zeitrahmen (fein → grob). Die vier Grade der Engine sind relativ;
     ihr Name richtet sich danach, welche Wellengröße der Zeitrahmen typischerweise abbildet. */
  const DEG_ALL = ['Submicro', 'Micro', 'Subminuette', 'Minuette', 'Minute', 'Minor', 'Intermediate', 'Primary', 'Cycle', 'Supercycle'];
  function degNames(tfSec) {
    const top = !(tfSec > 0) ? 7 : tfSec <= 60 ? 3 : tfSec <= 300 ? 4 : tfSec <= 900 ? 4 : tfSec <= 3600 ? 5 : tfSec <= 14400 ? 6 : tfSec <= 86400 ? 7 : 8;
    return [top - 3, top - 2, top - 1, top].map(i => DEG_ALL[i]);
  }
  const wrap = (g, s) => g === 2 ? '(' + s + ')' : g === 3 ? '(' + s.toLowerCase() + ')' : s;
  function lab(g, kind, i) {
    if (kind === 'imp' || kind === 'diag') { const s = String(i); return g === 0 ? s : g === 1 ? ROM[i - 1] : g === 2 ? '(' + i + ')' : '(' + ROM[i - 1] + ')'; }
    const set = kind === 'wxy' ? ['W', 'X', 'Y'] : kind === 'tri' ? ['A', 'B', 'C', 'D', 'E'] : ['A', 'B', 'C'];
    const L = set[i - 1];
    return g === 0 ? L : g === 1 ? L.toLowerCase() : g === 2 ? '(' + L + ')' : '(' + L.toLowerCase() + ')';
  }

  /* ---------- automatische Schwellen je Zeitrahmen ----------
     Ziel: jeder Wellengrad liefert auf jedem Zeitrahmen eine zählbare Anzahl Wendepunkte (Schwingungsdichte), unabhängig von
     Rauschen und Trendcharakter des Zeitrahmens. Die Schwelle (ATR-Vielfaches) wird je Grad per Bisektion so bestimmt,
     dass im Analysefenster etwa fenster / (BPP[g] × Faktor) Wendepunkte entstehen. Untergrenzen verhindern, dass auf
     rauschigen kleinen Zeitrahmen Mikro-Schwankungen als Wellen gezählt werden. */
  const BPP = [9, 22, 50, 110];                         // Ziel: Ø Kerzen pro Wendepunkt je Grad (fein → grob)
  const MIN_PIV = [12, 8, 6, 5];                         // Mindestanzahl Wendepunkte im Fenster (bei kurzen Datenreihen)
  const RATIO = 1.45;                                    // Mindestabstand zwischen den Graden (Schwelle)
  const WINDOW = 3000;                                   // Kerzen, auf die kalibriert wird (ab 1.56; vorher 1500)
  /* Zeitrahmen-Profil: Rauschgrenze (min. ATR-Vielfaches des feinsten Grades) und Dichtefaktor (>1 = weniger Wendepunkte) */
  function profile(tfSec) {
    if (!(tfSec > 0)) return { floor: 2, dens: 1 };
    if (tfSec <= 60) return { floor: 3.0, dens: 1.35 };
    if (tfSec <= 300) return { floor: 2.6, dens: 1.25 };
    if (tfSec <= 900) return { floor: 2.3, dens: 1.15 };
    if (tfSec <= 3600) return { floor: 2.0, dens: 1.0 };
    if (tfSec <= 14400) return { floor: 1.8, dens: 1.0 };
    if (tfSec <= 86400) return { floor: 1.6, dens: 0.9 };
    return { floor: 1.4, dens: 0.8 };
  }
  const QSTEP = Math.log(1.06);                          // Quantisierung: verhindert Flackern der Zählung bei jeder neuen Kerze
  function calibrate(bars, tfSec, prev, A) {
    A = A || EW.atr(bars, 14);
    const n = bars.length, N = Math.min(n, WINDOW), i0 = n - N, pf = profile(tfSec);
    const cnt = m => { const z = EW.zigzag(bars, m, A); let c = 0; for (const p of z) if (p.i >= i0) c++; return c; };
    const thr = [];
    for (let g = 0; g < 4; g++) {
      const target = Math.max(MIN_PIV[g], N / (BPP[g] * pf.dens));
      let lo = Math.max(pf.floor * Math.pow(RATIO, g), g ? thr[g - 1] * RATIO : 0), hi = 90, m;
      if (cnt(lo) <= target) m = lo;
      else {
        for (let it = 0; it < 16; it++) { const mid = Math.sqrt(lo * hi); if (cnt(mid) >= target) lo = mid; else hi = mid; }
        m = lo;
      }
      m = Math.exp(Math.round(Math.log(m) / QSTEP) * QSTEP);
      // Hysterese (ab 1.56): Weicht der neue Wert nur um eine Rasterstufe (6 %) vom zuletzt verwendeten ab, bleibt der alte.
      // Vorher konnte jede neue Kerze (Fenster rückt weiter) die Schwelle um eine Stufe verschieben – eine knappe
      // Gegenbewegung verschwand dann rückwirkend, z. B. SOL 1T: (i)/(ii) des Rückgangs am 15.11. gezählt, am 20.11. weg.
      // Ab 1.62 zwei Stufen (rund 12 %) statt einer: Im Rückblick (BTC, ETH, SOL) wechselt die Zählung dadurch seltener.
      if (prev && prev[g] > 0 && Math.abs(Math.log(m / prev[g])) < 2.5 * QSTEP) m = prev[g];
      if (g) m = Math.max(m, thr[g - 1] * RATIO);
      thr.push(m);
    }
    return thr;
  }

  /* Zwei aufeinanderfolgende Wendepunkte auf derselben Kerze (z. B. Hoch und Tief einer langen roten Kerze) ergäben eine
     Welle ohne Dauer und zwei Labels an einer Kerze. Das Paar wird entfernt; der vorherige Wendepunkt wird durch den
     gleichartigen der Kerze ersetzt, wenn dieser extremer ist. Die Abfolge Hoch/Tief bleibt dabei abwechselnd. */
  function oneBar(L) {
    const out = [];
    for (let k = 0; k < L.length; k++) {
      const p = L[k], q = out[out.length - 1];
      if (q && q.i === p.i && q.type !== p.type) {
        out.pop();
        const x = out[out.length - 1];                    // gleicher Typ wie p
        if (x && x.type === p.type) { if (p.type === 'H' ? p.p > x.p : p.p < x.p) out[out.length - 1] = p; }
        else if (!x) out.push(p);
        continue;
      }
      out.push(p);
    }
    return out;
  }

  /* ---------- verschachtelte Pivots ---------- */
  function nest(bars, scale, tfSec, fixed, prev) {
    const Ls = [], A = EW.atr(bars, 14);
    const thr = fixed || (bars.length >= 30 ? calibrate(bars, tfSec, prev, A) : BASE.slice());
    Ls.raw = thr.slice();                               // unskalierte Schwellen – die App merkt sie sich je Markt/Zeitrahmen
    Ls.thr = thr.map(x => x * scale);
    for (let g = 3; g >= 0; g--) {
      let L = oneBar(EW.zigzag(bars, Ls.thr[g], A));
      if (g < 3) {
        const P = Ls[0];                              // nächstgröberer Grad
        const mp = new Map(P.map(p => [p.i, p]));
        const all = L.filter(p => !mp.has(p.i)).concat(P).sort((a, b) => a.i - b.i);
        const out = [];
        for (const p of all) {
          const q = out[out.length - 1];
          if (q && q.type === p.type) {
            const par = mp.has(p.i), qpar = mp.has(q.i);
            const better = p.type === 'H' ? p.p > q.p : p.p < q.p;
            if (qpar && !par) continue;
            if (par && !qpar) { out[out.length - 1] = p; continue; }
            if (better) out[out.length - 1] = p;
          } else out.push(p);
        }
        L = oneBar(out);
      }
      // „vorläufig“ gilt je Liste nur für ihren letzten Wendepunkt. Übernommene Wendepunkte des gröberen Grades
      // (dort noch unbestätigt) sind auf dem feineren Grad längst bestätigt, wenn danach weitere Wendepunkte folgen.
      // Kopien, damit das Flag der gröberen Liste unverändert bleibt.
      L = L.map((p, k) => (k < L.length - 1 && p.prov) ? Object.assign({}, p, { prov: false }) : p);
      Ls.unshift(L);
    }
    return Ls;                                          // Ls[g] = Pivots von Grad g, Ls.thr = verwendete Schwellen (× ATR)
  }

  /* ---------- Regelprüfung ---------- */
  /* Messart der Proportionen (ab 1.62): Bei großer Spanne (mehr als Verdopplung) werden Wellenlängen logarithmisch (prozentual)
     verglichen, sonst linear – dieselbe Regel wie bei Kurszielen, Rückläufen und den angezeigten Proportionen. Vorher prüfte die
     Zählung immer linear: ETH 1W 2021/22 4867 → 2176 → 3573 → 897 galt als Welle 3 = 0,99 × Welle 1, angezeigt wurde 1,72 ×. */
  function logP(P) { let a = Infinity, b = 0; for (const p of P) { if (p < a) a = p; if (p > b) b = p; } return a > 0 && b / a > 2 ? P.map(Math.log) : P; }
  function evalImp(P, d) {                              // P: 6 Preise 0..5 (oder weniger)
    P = logP(P);
    const k = P.length, mv = (a, b) => d * (b - a);
    const W1 = mv(P[0], P[1]); if (W1 <= 0) return null;
    const s = [], r2 = mv(P[2], P[1]) / W1;
    if (!(r2 > 0 && r2 < 1)) return null;
    s.push(tri(r2, 0.2, 0.5, 0.7, 0.99));
    let W3 = 0;
    let pen = 1;
    if (k >= 4) {
      W3 = mv(P[2], P[3]);
      if (mv(P[1], P[3]) <= 0) return null;
      const q3 = W3 / W1;
      // Unrealistische Proportion: Welle 3 mehr als 7 × Welle 1 ist praktisch immer eine falsch gezählte Welle 1
      // (z. B. ein winziger Ausschlag am Datenanfang). Ab 4,8 × wird die Zählung zusätzlich abgewertet.
      if (q3 > 7) return null;
      if (q3 > 4.8) pen *= 0.6;
      s.push(tri(q3, 0.9, 1.4, 2.7, 4.8));
    }
    if (k >= 5) {
      if (mv(P[1], P[4]) <= 0) return null;
      const r4 = mv(P[4], P[3]) / W3;
      if (!(r4 > 0 && r4 < 1)) return null;
      s.push(tri(r4, 0.1, 0.236, 0.5, 0.8));
      s.push((r2 > 0.5) !== (r4 > 0.5) ? 1 : 0.6);
    }
    if (k >= 6) {
      const W5 = mv(P[4], P[5]); if (W5 <= 0) return null;
      if (W3 < W1 && W3 < W5) return null;
      // Abgeschnittene Welle 5 (endet vor dem Ende von Welle 3, ab 1.62): Sie muss Welle 4 zu mindestens 61,8 % zurücklaufen und
      // wird abgewertet, weil sie selten ist. Vorher gab es keine Grenze: Schon ein Zucken von wenigen Prozent galt als Welle 5.
      // Die 61,8 % sind eine Plausibilitätsgrenze, keine Elliott-Regel.
      if (mv(P[3], P[5]) < 0) {
        const t = W5 / mv(P[4], P[3]);
        if (t < 0.618) return null;
        pen *= t < 0.786 ? 0.6 : 0.8;
      }
      // Welle 5 mehr als 4,25 × Welle 1 und zugleich länger als Welle 3: sehr seltene Extension, deutlich abwerten
      if (W5 / W1 > 4.25 && W5 > W3) pen *= 0.6;
      s.push(Math.max(near(W5 / W1, 0.618, 0.35), near(W5 / W1, 1, 0.4), near(W5 / W1, 1.618, 0.6), near(W5 / W3, 0.618, 0.3), near(W5 / W3, 1.618, 0.5) * 0.8));
    }
    return avg(s) * pen;
  }
  /* A-B-C-Korrektur nach Frost/Prechter, getrennt nach Typ (ab 1.47). Vorher galt für alle Korrekturen B ≤ 130 % von A;
     das ließ Zickzacks mit B jenseits des Starts von A zu und verwarf Expanded Flats mit B = 138,2 %.
     Harte Regeln:  Zickzack  – B nie jenseits des Starts von A (B < 100 % von A)
                    Flat      – B mindestens 90 % von A
                    regulär (B ≤ 105 %) und expandiert (B > 105 %): C endet jenseits des Endes von A
                    Running Flat: B > 100 %, C endet NICHT jenseits des Endes von A
     Richtlinien (Score): Zickzack B 50–79 % (ABC.zzB – gilt seit 1.49 auch für die Abwärtstrend-Analyse in waves3.js), C ≈ 0,618 / 1 / 1,618 × A, C fast immer jenseits von A (sonst abgewertet);
                    Expanded Flat B 123,6–138,2 %, C ≈ 1,618 (seltener 2,618) × A; Running Flat selten (× 0,8).
     Running Flat ab 1.61 nur bis B = 138,2 % (ABC.runMax): Läuft B weiter und erreicht C das Ende von A trotzdem nicht, ist
     „B“ der eigentliche Trend und keine Korrektur. Vorher zählte z. B. KAS 1T den Rückgang 0,0502 → 0,0196 als Welle b (167 % von a).
     ABC.bMax ist keine Elliott-Regel, sondern eine Plausibilitätsgrenze für B. */
  const ABC = { zzB: [0.2, 0.5, 0.79, 1], zzTrunc: 0.5, flatMin: 0.9, regMax: 1.05, expB: [1.0, 1.236, 1.382, 2.0], bMax: 2.0, runMax: 1.382, runW: 0.8 };
  function abcType(P, d) {                              // P: 0,A,B(,C) → { score, type } oder null
    P = logP(P);
    const k = P.length, A = d * (P[1] - P[0]); if (A <= 0) return null;
    const B = d * (P[1] - P[2]); if (B <= 0) return null;
    const b = B / A; if (b > ABC.bMax) return null;
    const C = k >= 4 ? d * (P[3] - P[2]) : null;
    if (C !== null && C <= 0) return null;
    const c = C === null ? null : C / A, pastA = C !== null && C > B;   // C endet jenseits des Endes von A
    const cand = [];
    if (b < 1) {                                        // Zickzack (5-3-5)
      const s = [tri(b, ...ABC.zzB)];
      if (c !== null) s.push(Math.max(near(c, 1, 0.3), near(c, 1.618, 0.45), near(c, 0.618, 0.2)) * (pastA ? 1 : ABC.zzTrunc));
      cand.push({ score: avg(s), type: (EN ? 'Zigzag' : 'Zickzack') });
    }
    if (b >= ABC.flatMin) {                             // Flat (3-3-5)
      const sb = b <= ABC.regMax ? 1 : tri(b, ...ABC.expB);
      if (c === null) cand.push({ score: sb, type: b <= ABC.regMax ? 'Flat' : 'Expanded Flat' });
      else if (pastA) {
        if (b <= ABC.regMax) cand.push({ score: avg([sb, Math.max(near(c, 1, 0.25), near(c, 1.236, 0.25))]), type: 'Flat' });
        else cand.push({ score: avg([sb, Math.max(near(c, 1.618, 0.5), near(c, 2.618, 0.6) * 0.8, near(c, 1.236, 0.25))]), type: 'Expanded Flat' });
      } else if (b > 1 && b <= ABC.runMax) cand.push({ score: avg([sb, Math.max(near(c, 0.618, 0.3), near(c, 1, 0.3))]) * ABC.runW, type: 'Running Flat' });
    }
    if (!cand.length) return null;
    return cand.reduce((x, y) => y.score > x.score ? y : x);
  }
  function evalAbc(P, d) { const r = abcType(P, d); return r ? r.score : null; }   // P: 0,A,B,C (d = Richtung von A)
  /* Zeitprüfung A-B-C (ab 1.49): Eine Welle B, die viel kürzer dauert als Welle A, ist meist nur eine Pause innerhalb eines
     Impulses und keine eigene Korrekturwelle. I = Kerzen-Indizes der Wendepunkte (0, A, B, …). Ab 25 % der Dauer von A keine
     Abwertung, darunter linear bis × 0,7. Nur bei mindestens 4 Kerzen für A (sonst ist das Verhältnis zufällig). */
  function abcTime(I) {
    if (!I || I.length < 3) return 1;
    const tA = I[1] - I[0], tB = I[2] - I[1];
    if (!(tA >= 4) || !(tB >= 0)) return 1;
    return clamp(0.7 + 1.2 * tB / tA, 0.7, 1);
  }
  function evalTri(P, d) {                              // 6 Pivots 0,a,b,c,d,e – konvergierend
    if (P.length < 6) return null;
    P = logP(P);
    const leg = []; for (let i = 1; i < 6; i++) leg.push(Math.abs(P[i] - P[i - 1]));
    let sc = 0;
    for (let i = 1; i < 5; i++) { const r = leg[i] / leg[i - 1]; if (r > 1.02 || r < 0.4) return null; sc += tri(r, 0.3, 0.6, 0.85, 1.02); }
    return sc / 4;
  }
  function evalWxy(P, d) {                              // 0,W,X,Y – X darf W > 100 % korrigieren
    P = logP(P);
    const W = d * (P[1] - P[0]); if (W <= 0) return null;
    const X = d * (P[1] - P[2]); if (X <= 0 || X / W > 1.8) return null;
    const Y = d * (P[3] - P[2]); if (Y <= 0) return null;
    // Y muss das Ende von W mindestens annähernd erreichen – sonst ist es keine Doppelkorrektur, sondern eine andere Struktur
    if (d * (P[3] - P[1]) < -0.15 * W) return null;
    return avg([tri(X / W, 0.3, 0.5, 1.2, 1.8), Math.max(near(Y / W, 1, 0.35), near(Y / W, 1.618, 0.5), near(Y / W, 0.618, 0.25))]) * 0.85;
  }
  /* Diagonale (Keil, Leading oder Ending): 5 Wellen, Welle 4 darf in den Bereich von Welle 1 laufen (ab 1.47 hier
     gemeinsam für waves.js und waves5.js). Harte Regeln nach Frost/Prechter: Welle 2 < 100 % von 1, Welle 4 < 100 % von 3,
     Welle 3 über das Ende von 1, Welle 5 über das Ende von 3 (Abschneiden wird nicht gezählt), Welle 3 nie die kürzeste;
     kontrahierend: 3 < 1, 5 < 3, 4 < 2 – expandierend: 3 > 1, 5 > 3, 4 > 2 (daraus folgt jeweils „3 nie die kürzeste").
     Score: Rückläufe der Wellen 2 und 4 (Richtlinie 66–88,6 %), Faktor 0,75. */
  function evalDiag(P, d) {
    if (P.length < 6) return null;
    P = logP(P);
    const m = (a, b) => d * (b - a);
    const w = [m(P[0], P[1]), m(P[2], P[1]), m(P[2], P[3]), m(P[4], P[3]), m(P[4], P[5])];
    if (w.some(x => !(x > 0))) return null;
    if (!(w[1] < w[0] && w[3] < w[2] && m(P[1], P[3]) > 0 && m(P[3], P[5]) > 0)) return null;
    const contr = w[2] < w[0] && w[4] < w[2] && w[3] < w[1];
    const expd = w[2] > w[0] && w[4] > w[2] && w[3] > w[1];
    if (!contr && !expd) return null;
    return avg([tri(w[1] / w[0], 0.4, 0.66, 0.886, 0.99), tri(w[3] / w[2], 0.4, 0.66, 0.886, 0.99)]) * 0.75;
  }

  /* Alle Hypothesen, die genau an Pivot e enden */
  function hypsEnding(L, e, lo) {
    const out = [];
    const mk = (kind, k, sc, extra) => {
      const s = e - k + 1; if (s < Math.max(0, lo || 0) || sc === null) return;
      out.push(Object.assign({ kind, s, e, k, score: sc }, extra || {}));
    };
    for (let k = 3; k <= 6; k++) {
      const s = e - k + 1; if (s < 0) continue;
      const P = L.slice(s, e + 1).map(x => x.p), d = Math.sign(P[1] - P[0]); if (!d) continue;
      const sc = evalImp(P, d);
      if (sc !== null) mk('imp', k, sc * [0, 0, 0, 0.55, 0.7, 0.85, 1][k], { d });
      // Fertige Diagonale (ab 1.47): Welle 4 darf Welle 1 überlappen; etwas schwächer gewichtet als der Impuls (seltener)
      if (k === 6) {
        const g = evalDiag(P, d);
        if (g !== null) mk('diag', 6, g * 0.85, { d, diag: d * (P[3] - P[2]) < d * (P[1] - P[0]) ? 'kontrahierend' : 'expandierend' });
      }
    }
    if (e >= 3) {
      const P = L.slice(e - 3, e + 1).map(x => x.p), d = Math.sign(P[1] - P[0]);
      if (d) {
        const a = evalAbc(P, d); if (a !== null) mk('abc', 4, a * 0.8 * abcTime(L.slice(e - 3, e + 1).map(x => x.i)), { d });
        const w = evalWxy(P, d); if (w !== null) mk('wxy', 4, w * 0.7, { d });
      }
    }
    if (e >= 5) {
      const P = L.slice(e - 5, e + 1).map(x => x.p), d = Math.sign(P[1] - P[0]);
      if (d) { const t = evalTri(P, d); if (t !== null) mk('tri', 6, t * 0.8, { d }); }
    }
    return out;
  }
  const ptsOf = (L, h, g) => {
    const n = h.k - 1;
    return L.slice(h.s, h.e + 1).map((p, i) => Object.assign({}, p, { label: i === 0 ? '' : lab(g, h.kind, i), deg: g }));
  };

  /* Ungültigkeitsmarke einer laufenden Impulszählung (null = keine harte Regel mehr offen).
     Diagonalen ('diag', nur fertig mit 5 Wellen) haben keine Marke: die Überlappungsregel gilt für sie nicht. */
  function invLevel(L, h) {
    if (h.kind !== 'imp') return null;
    const nW = h.k - 1, P0 = L[h.s].p, P1 = L[h.s + 1].p;
    if (nW <= 2) return P0;                                // Welle 2 / 3 darf nicht unter den Start von Welle 1
    if (nW <= 4) return P1;                                // Welle 4 darf nicht in den Bereich von Welle 1
    return null;
  }
  /* Hat der Kurs nach dem Ende der Zählung die Regel schon gebrochen? ext = Extrem gegen die Zählrichtung seit Ende */
  function brokenBy(L, h, ext) {
    const lv = invLevel(L, h);
    if (lv === null || ext === null || ext === undefined) return false;
    return h.d > 0 ? ext <= lv : ext >= lv;
  }
  /* Extrem gegen Richtung d nach Pivot-Index i (aus den Kerzen, sonst aus den Pivots) */
  function extremeAfter(L, e, d, bars) {
    const i0 = L[e].i;
    let x = null;
    if (bars) for (let i = i0 + 1; i < bars.length; i++) { const v = d > 0 ? bars[i].l : bars[i].h; if (x === null || (d > 0 ? v < x : v > x)) x = v; }
    for (let j = e + 1; j < L.length; j++) { const v = L[j].p; if (x === null || (d > 0 ? v < x : v > x)) x = v; }
    return x;
  }

  /* Hat der Kurs den Wendepunkt e danach überschritten (Hoch: höheres Hoch, Tief: tieferes Tief)? Dann ist er kein Wellenende
     mehr, auch wenn die Umkehr noch unter der Zickzack-Schwelle liegt (ab 1.62). Vorher blieb z. B. bei ETH 1T im Nov. 2017
     „(a)-(b)-(c) fertig bei 412,93“ stehen, obwohl der Kurs schon bei 482 war – jenseits der eigenen Ungültigkeitsmarke. */
  function passed(L, e, bars) {
    if (!bars) return false;
    const p = L[e], up = p.type === 'H';
    for (let i = p.i + 1; i < bars.length; i++) if (up ? bars[i].h > p.p : bars[i].l < p.p) return true;
    return false;
  }

  /* Zählung je Grad: bestes Ende + rückwärts verkettete Vorgänger (Historie) */
  function countDegree(L, g, ref, bars) {
    const m = L.length, out = { g, items: [], ok: false };
    if (m < 4) return out;
    const range = Math.max(...L.slice(-12).map(x => x.p)) - Math.min(...L.slice(-12).map(x => x.p)) || 1;
    let best = null;
    for (const e of [m - 1, m - 2]) {
      for (const h of hypsEnding(L, e)) {
        // Zählungen, deren Regel der Kurs danach schon gebrochen hat (z. B. Welle 4 im Bereich von Welle 1), sind ungültig
        if (brokenBy(L, h, extremeAfter(L, e, h.d, bars))) continue;
        if (e < m - 1 && passed(L, e, bars)) continue;
        const sig = clamp((Math.max(...L.slice(h.s, h.e + 1).map(x => x.p)) - Math.min(...L.slice(h.s, h.e + 1).map(x => x.p))) / range / 0.5, 0.4, 1);
        let sc = h.score * sig * (e === m - 1 ? 1 : 0.92);
        // Start auf der ersten Kerze der Daten: ob dort wirklich ein Wendepunkt liegt, ist unbekannt (Daten davor fehlen)
        if (L[h.s].i === 0) sc *= 0.85;
        // Stabilität: dieselbe Struktur wie bei der vorigen Analyse (gleicher Startpunkt, gleiche Art) bekommt einen
        // Bonus, damit die Zählung nicht bei jeder neuen Kerze zwischen gleichwertigen Lesarten springt
        if (ref && ref.t0 === L[h.s].t && ref.kind === h.kind) sc *= 1.12;
        if (!best || sc > best.sc) best = { h, sc };
      }
    }
    if (!best || best.sc < 0.3) return out;
    out.ok = true; out.score = Math.min(1, best.sc); out.last = best.h;
    out.items.push({ h: best.h, pts: ptsOf(L, best.h, g) });
    let cur = best.h.s, guard = 0;
    while (cur >= 3 && guard++ < 6) {
      let nb = null;
      for (const h of hypsEnding(L, cur)) if (h.k >= 4 && (!nb || h.score > nb.score)) nb = h;
      if (!nb || nb.score < 0.45) { cur--; continue; }
      out.items.unshift({ h: nb, pts: ptsOf(L, nb, g) });
      cur = nb.s;
    }
    return out;
  }

  root.TradseeWaves = { fx, priceDec, _nest: nest, _oneBar: oneBar, calibrate, profile, _count: countDegree, _hypsEnding: hypsEnding, invLevel, brokenBy, extremeAfter, logP, evalImp, evalAbc, abcType, abcTime, ABC, evalWxy, evalTri, evalDiag, BASE, COL, DEG_NAME, degNames, lab, wrap, tri, near, clamp, avg };
})(typeof window !== 'undefined' ? window : globalThis);
