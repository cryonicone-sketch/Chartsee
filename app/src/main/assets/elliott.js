/* Chartsee – Elliott-Grundbausteine: ATR und ATR-Zigzag (Wendepunkte). Die Analyse selbst steckt in waves*.js. */
(function (root) {
  'use strict';

  /* ---------- Pivots (ATR-Zigzag) ---------- */
  function atr(b, n) {
    const out = new Array(b.length).fill(NaN);
    if (!b.length) return out;
    const tr = [];
    let prev = b[0].c;
    for (let i = 0; i < b.length; i++) {
      tr.push(Math.max(b[i].h - b[i].l, Math.abs(b[i].h - prev), Math.abs(b[i].l - prev)));
      prev = b[i].c;
    }
    n = Math.min(n, b.length);
    let a = 0;
    for (let i = 0; i < n; i++) a += tr[i];
    a /= n;
    for (let i = 0; i < n; i++) out[i] = a;
    for (let i = n; i < b.length; i++) { a = (a * (n - 1) + tr[i]) / n; out[i] = a; }
    return out;
  }

  /* A (ab 1.62): schon berechnete ATR-Reihe derselben Kerzen. Die Kalibrierung ruft das Zickzack rund 65-mal auf und rechnete
     den ATR vorher jedes Mal neu (etwa ein Viertel der Rechenzeit einer Analyse). */
  function zigzag(b, mult, A) {
    if (!A || A.length !== b.length) A = atr(b, 14);
    const piv = [];
    let dir = 0, hi = { i: 0, p: b[0].h }, lo = { i: 0, p: b[0].l };
    const push = (o, type, prov) => piv.push({ i: o.i, t: b[o.i].t, p: o.p, type, prov: !!prov });
    for (let i = 1; i < b.length; i++) {
      // Schwelle nie 0 (ab 1.62): Stehen die Kurse still (ATR 0, z. B. am Handelsstart ohne Umsatz), erzeugte vorher jede
      // Kerze einen Wendepunkt – die Kalibrierung lief dann bis zum Höchstwert und es kam keine Zählung zustande.
      const thr = Math.max(mult * A[i], b[i].c * 1e-6);
      if (dir >= 0 && b[i].h > hi.p) hi = { i, p: b[i].h };
      if (dir <= 0 && b[i].l < lo.p) lo = { i, p: b[i].l };
      if (dir === 0) {
        if (hi.p - b[i].l >= thr && hi.i < i) { push(hi, 'H'); dir = -1; lo = { i, p: b[i].l }; }
        else if (b[i].h - lo.p >= thr && lo.i < i) { push(lo, 'L'); dir = 1; hi = { i, p: b[i].h }; }
      } else if (dir === 1) {
        // Hoch und Tief derselben Kerze: Umkehr nur, wenn die Kerze rot ist (Hoch vor Tief). Bei einer grünen Kerze kam
        // das Tief zuerst – sonst entstünde ein Hoch und danach ein Tief auf ein und derselben Kerze (falsche Reihenfolge).
        if (hi.p - b[i].l >= thr && !(hi.i === i && b[i].c >= b[i].o)) { push(hi, 'H'); dir = -1; lo = { i, p: b[i].l }; }
      } else if (b[i].h - lo.p >= thr && !(lo.i === i && b[i].c < b[i].o)) { push(lo, 'L'); dir = 1; hi = { i, p: b[i].h }; }
    }
    if (dir === 1) push(hi, 'H', true);
    else if (dir === -1) push(lo, 'L', true);
    return piv;
  }

  /* Die frühere Einzelgrad-Analyse (analyze/project) wurde mit Version 1.34 entfernt: Die App nutzt seit der
     Engine v2 (waves*.js) nur noch zigzag und atr aus diesem Modul. */
  root.TradseeElliott = { zigzag, atr };
})(typeof window !== 'undefined' ? window : globalThis);
