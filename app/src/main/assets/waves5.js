/* Chartsee – Elliott-Engine v2, Teil 5: Konsistente, verschachtelte Gesamtzählung (ab Version 1.12)
   Problem vorher: Jeder Wellengrad wurde unabhängig gezählt. Derselbe Wendepunkt bekam dadurch widersprüchliche Labels
   (z. B. „(C)" und „(v)" am selben Hoch, „(A)" am Ende einer „(iii)"), und die übergeordnete 1W-Zählung ([i], [ii] …)
   passte nicht zu den Tageswellen darunter.
   Jetzt wird von oben nach unten gezählt:
     1. Oberste Struktur: übergeordnete 1W-Zählung (wenn ihr letzter Wendepunkt im geladenen Zeitraum liegt),
        sonst die beste Zählung des gröbsten Grades.
     2. Jede Welle wird auf dem nächstfeineren Grad nur IN IHREM EIGENEN ABSCHNITT unterteilt, mit der Struktur,
        die die Regeln verlangen: Impulswellen 1/3/5 und C in fünf Wellen (Impuls oder Diagonale), Korrekturwellen
        2/4, B, W/X/Y in drei Wellen (A-B-C, W-X-Y) bzw. Dreieck; Welle A in fünf oder drei.
     3. Die laufende Welle wird bis zum aktuellen Kurs als Präfix (bisher abgeschlossene Teilwellen) gezählt.
   Damit endet jede grobe Welle immer auf dem Ende ihrer letzten Teilwelle, und ein Wendepunkt trägt nie zwei
   widersprüchliche Labels. Das Primärszenario (Ziel, Pfad, Ungültigkeit, Alternative) wird aus genau dieser Zählung
   abgeleitet – Aufwärts über eine Spiegelung des Kursverlaufs mit denselben Regeln wie abwärts. */
(function (root) {
  'use strict';
  const W = root.TradseeWaves, EW = root.TradseeElliott;
  const { tri, avg, clamp } = W;
  const fx = W.fx || ((v, d) => (Math.round(v * Math.pow(10, d)) / Math.pow(10, d)).toString().replace('.', EN ? '.' : ','));
  const pd = W.priceDec || (v => v >= 100 ? 2 : v >= 1 ? 3 : 5);           // Nachkommastellen passend zum Kurs (ab 1.62 auch unter 0,01)
  /* Verhältnisse wie in der Regelprüfung messen (ab 1.62): bei großer Spanne (mehr als Verdopplung) logarithmisch, sonst linear */
  const LP = W.logP || (P => P);
  const MOT = 'mot', COR = 'cor', AW = 'a', ANY = 'any';
  const MAXPV = 26;                                        // max. Kandidaten-Wendepunkte je Abschnitt und Liste

  /* Bereichs-Extrema in O(1) (Sparse Table) */
  function rmq(arr, isMax) {
    const n = arr.length, lg = new Int32Array(n + 2);
    for (let i = 2; i <= n + 1; i++) lg[i] = lg[i >> 1] + 1;
    const st = [Float64Array.from(arr)];
    for (let k = 1; (1 << k) <= n; k++) {
      const p = st[k - 1], c = new Float64Array(n - (1 << k) + 1), h = 1 << (k - 1);
      for (let i = 0; i < c.length; i++) c[i] = isMax ? Math.max(p[i], p[i + h]) : Math.min(p[i], p[i + h]);
      st.push(c);
    }
    return (l, r) => {
      if (l < 0) l = 0; if (r > n - 1) r = n - 1;
      if (l > r) return isMax ? -Infinity : Infinity;
      const k = lg[r - l + 1], a = st[k][l], b = st[k][r - (1 << k) + 1];
      return isMax ? Math.max(a, b) : Math.min(a, b);
    };
  }

  /* Diagonale (Keil): 5 Wellen, Welle 4 darf in Welle 1 überlappen; kontrahierend oder expandierend.
     Gemeinsame Regelprüfung aus waves.js (ab 1.47 dorthin verschoben, Verhalten unverändert). */
  const evalDiag = W.evalDiag;

  /* Bewertung einer (Teil-)Struktur. P = Preise ab Start, k = Anzahl abgeschlossener Teilwellen. */
  const KW = [0, 0.5, 0.7, 0.85, 0.95, 1];
  function evaluate(role, P, d, k, running, I) {
    const out = [];
    if (k === 1) {
      if (d * (P[1] - P[0]) > 0 && running) out.push({ kind: role === COR ? 'abc' : role === AW ? 'abc' : 'imp', sc: 0.5 });
      return out;
    }
    const wantMot = role === MOT || role === AW || role === ANY, wantCor = role === COR || role === AW || role === ANY;
    if (wantMot && k <= 5) {
      const s = W.evalImp(P, d); if (s !== null && (running || k === 5)) out.push({ kind: 'imp', sc: s * KW[k] * (role === AW ? 0.95 : 1) });
      if (k === 5) { const g = evalDiag(P, d); if (g !== null) out.push({ kind: 'diag', sc: g * (role === MOT ? 1 : 0.9) }); }
    }
    if (wantCor) {                                             // ohne feste Rolle leichter Vorrang für Impulse: 0,94 (ab 1.62, vorher 0,9 – zu einseitig)
      if (k <= 3) {
        const a = W.evalAbc(P, d); if (a !== null && (running || k === 3)) out.push({ kind: 'abc', sc: a * (k === 3 ? 1 : 0.8) * (role === ANY ? 0.94 : 1) * (W.abcTime ? W.abcTime(I) : 1) });
        if (k === 3) { const x = W.evalWxy(P, d); if (x !== null) out.push({ kind: 'wxy', sc: x * 0.9 }); }
      }
      if (k === 5) { const t = W.evalTri ? W.evalTri(P, d) : null; if (t !== null) out.push({ kind: 'tri', sc: t * 0.75 }); }
    }
    return out;
  }
  const legsOf = role => role === MOT ? [5] : role === COR ? [3, 5] : [5, 3];
  function childRole(kind, j) {
    if (kind === 'imp') return j % 2 ? MOT : COR;
    if (kind === 'diag') return ANY;
    if (kind === 'abc') return j === 1 ? AW : j === 2 ? COR : MOT;
    return COR;                                               // wxy, tri
  }
  const labKind = kind => kind === 'diag' ? 'imp' : kind;
  const fullOf = kind => kind === 'imp' || kind === 'diag' || kind === 'tri' ? 5 : 3;   // Teilwellen einer fertigen Struktur

  function make(bars, Ls) {
    const n = bars.length;
    const maxH = rmq(bars.map(b => b.h), true), minL = rmq(bars.map(b => b.l), false);
    const eps = p => Math.abs(p) * 1e-9 + 1e-12;
    // ist x (Typ H/L) das Extrem zwischen den Indizes l und r?
    const isExt = (x, l, r) => x.type === 'H' ? maxH(l, r) <= x.p + eps(x.p) : minL(l, r) >= x.p - eps(x.p);
    const beyond = (x, y) => x.type === 'H' ? x.p > y.p : x.p < y.p;

    /* Struktur zwischen a und b (b = null: läuft bis jetzt) auf Kandidatenliste pv suchen */
    function searchList(pv, a, b, role, d, running, lim) {
      const endI = b ? b.i : n;
      const C = pv.filter(p => p.i > a.i && p.i < endI);
      if (C.length > MAXPV) return [];
      const legsList = legsOf(role);
      const maxLegs = Math.max(...legsList);
      const seq = [a];
      const found = [];
      const tryEval = (k, endPt, fac, okEv) => {
        const pts = endPt ? seq.concat([endPt]) : seq.slice();
        const P = pts.map(x => x.p);
        for (const ev of evaluate(role, P, d, k, running, pts.map(x => x.i))) {
          if (!running && legsList.indexOf(k) < 0) continue;
          if (okEv && !okEv(ev.kind)) continue;
          // Signifikanz: winzige Teilwellen gegenüber der größten abwerten
          let mn = Infinity, mx = 0;
          const M = LP(P);
          for (let i = 1; i < P.length; i++) { const l = Math.abs(M[i] - M[i - 1]); mn = Math.min(mn, l); mx = Math.max(mx, l); }
          const sig = clamp((mn / (mx || 1)) / 0.2, 0.35, 1);
          found.push({ kind: ev.kind, sc: ev.sc * sig * (fac || 1), pts, k });
        }
      };
      const need = t => t === 'H' ? 'L' : 'H';
      function dfs(start) {
        const j = seq.length, prev = seq[j - 1], k = j - 1;     // k = bisher gewählte Teilwellen-Enden
        if (running) {
          // Ende hier möglich, wenn prev das Extrem bis heute ist
          // ein Wendepunkt in den letzten zwei Kerzen ist noch kein abgeschlossenes Wellenende
          if (k >= 1 && !(prev.prov && prev.i > n - 3) && isExt(prev, seq[j - 2].i, n - 1) && beyond(prev, seq[j - 2])) {
            // Regeln der LAUFENDEN Welle, je nach Art der Lesart (ab 1.62). Vorher hingen sie an der verlangten Rolle: Ohne feste
            // Rolle (ANY) galten sie gar nicht – z. B. ETH 1T am 27.11.2017: „Welle (ii) läuft“ mit Start 412,93 bei Kurs 482 –,
            // bei Welle A verwarf die Regel für Welle 4 auch fertige A-B-C, für die sie nicht gilt.
            const ext = d > 0 ? minL(prev.i + 1, n - 1) : maxH(prev.i + 1, n - 1);       // Extrem gegen die Zählrichtung seit prev
            const cross = p => isFinite(ext) && (d > 0 ? ext <= p : ext >= p);
            let fac = 1, bad = null;
            if (k === 1) {
              if (role !== COR && cross(a.p)) bad = () => false;   // Start gebrochen
              // Laufende Welle 2: Tiefe des bisherigen Rücklaufs bewerten (ab 1.45). Vorher galt nur „nicht über den Start“ –
              // ein Rücklauf von 97 % (z. B. SUI Minute 2 bis 0,8309 bei Start 0,8277) wurde voll gezählt, obwohl die Regel
              // für Welle 2 höchstens 0,95 zulässt. Über 0,95: Zählung verworfen, ab 0,886 abgewertet.
              if (role !== COR && isFinite(ext)) {
                const M = LP([a.p, prev.p, ext]), w1 = Math.abs(M[1] - M[0]), r2 = w1 > 0 ? Math.abs(M[1] - M[2]) / w1 : 0;
                if (r2 > 0.95) bad = () => false; else if (r2 > 0.886) fac = 0.75;
              }
            } else if (k === 3) {
              if (cross(seq[1].p)) bad = kd => kd !== 'imp';     // laufende Welle 4 nie in den Bereich von Welle 1 (nur Impuls)
            } else if (k === 4) {
              // Welle 3 nie die kürzeste: ist sie kürzer als Welle 1, darf auch die laufende Welle 5 nicht länger als Welle 3 werden
              const x5 = d > 0 ? maxH(prev.i + 1, n - 1) : minL(prev.i + 1, n - 1), run5 = isFinite(x5) && (d > 0 ? x5 > prev.p : x5 < prev.p);
              const M = LP(seq.map(q => q.p).concat([run5 ? x5 : prev.p])), w3 = Math.abs(M[3] - M[2]);
              if (run5 && w3 < Math.abs(M[1] - M[0]) && Math.abs(M[5] - M[4]) > w3) bad = kd => kd !== 'imp';
            }
            tryEval(k, null, fac, bad);
          }
          if (k >= maxLegs) return;
        } else {
          // Abschluss mit b
          if (k >= 2 && legsList.indexOf(k + 1) >= 0 && b.type !== prev.type &&
              isExt(prev, seq[j - 2].i, b.i) && beyond(prev, seq[j - 2]) && beyond(b, prev) && isExt(b, prev.i, b.i)) tryEval(k + 1, b);
          if (k + 1 >= maxLegs) return;
        }
        const t = need(prev.type);
        for (let q = start; q < C.length; q++) {
          const x = C[q]; if (x.type !== t) continue;
          if (k >= 1 && !(isExt(prev, seq[j - 2].i, x.i) && beyond(prev, seq[j - 2]))) continue;
          if (x.i <= prev.i || !beyond(x, prev)) continue;
          seq.push(x); dfs(q + 1); seq.pop();
        }
      }
      if (a.type === (d > 0 ? 'L' : 'H')) dfs(0);
      found.sort((x, y) => y.sc - x.sc);
      return found.slice(0, lim || 8);                           // beste Kandidaten (für die Prüfung der Teilwellen; beim Lesarten-Vergleich mehr)
    }
    /* Grobe Liste zuerst; feinere Liste nur, wenn die gröbere keine regelgerechte Struktur liefert */
    function searchAll(a, b, role, d, gMax, running, every) {
      let all = [];
      for (let g = gMax, f = 1; g >= 0; g--, f *= 0.93) {
        const r = searchList(Ls[g], a, b, role, d, running, every ? 14 : 8);
        r.forEach(x => { x.sc *= f; });
        all = all.concat(r);
        if (!every && r.length && r[0].sc >= 0.4) break;
      }
      // gleiche Wendepunkte aus verschiedenen Listen nur einmal
      const seen = new Set();
      return all.sort((x, y) => y.sc - x.sc).filter(x => {
        const key = x.kind + ':' + x.pts.map(p => p.i).join(',');
        if (seen.has(key) || x.sc < 0.18) return false;
        seen.add(key); return true;
      });
    }
    function search(a, b, role, d, gMax, running) { return searchAll(a, b, role, d, gMax, running)[0] || null; }
    /* Liegt zwischen a und b auf einem der Grade 0…gMax überhaupt ein Wendepunkt? Sonst ist die Welle auf diesem
       Zeitrahmen nicht weiter auflösbar (ein einziger Schwung) – das ist kein Regelverstoß. */
    function resolvable(a, b, gMax) {
      for (let g = Math.min(gMax, Ls.length - 1); g >= 0; g--) if (Ls[g].some(p => p.i > a.i && p.i < b.i)) return true;
      return false;
    }

    /* abgeschlossene Welle a→b mit Rolle role auf Grad g unterteilen (Labels auf Grad g).
       Ergebnis: Knoten mit Teilwellen; { leaf: true } wenn die Welle hier nicht weiter auflösbar ist (kein Wendepunkt
       dazwischen); null, wenn Teilwellen vorhanden sind, sich aber nicht regelgerecht in der verlangten Struktur zählen lassen.
       Unter den Kandidaten wird derjenige gewählt, dessen Teilwellen sich ihrerseits regelgerecht unterteilen lassen
       (vorher zählte nur die Form der obersten Ebene; z. B. eine Welle C aus drei statt fünf Teilwellen wurde akzeptiert). */
    const memo = new Map();
    const KIDQ = k => !k ? 0.35 : k.leaf ? 1 : Math.min(1, 0.85 + 0.15 * (k.q === undefined ? 1 : k.q));
    function subdivide(a, b, role, g) {
      if (g < 0) return { leaf: true, g, kind: 'leg', pts: [a, b], kids: [], q: 1 };   // unterhalb des feinsten Grades
      const key = a.i + ':' + b.i + ':' + role + ':' + g;
      if (memo.has(key)) return memo.get(key);
      memo.set(key, null);                                        // Schutz gegen Rekursion auf denselben Abschnitt
      let res;
      if (b.i - a.i < 2 || !resolvable(a, b, g)) res = { leaf: true, g, kind: 'leg', pts: [a, b], kids: [], q: 1 };
      else {
        const d = b.p > a.p ? 1 : -1;
        let best = null;
        for (const r of searchAll(a, b, role, d, g, false).slice(0, 5)) {
          const kids = [];
          for (let j = 1; j < r.pts.length; j++) kids.push(subdivide(r.pts[j - 1], r.pts[j], childRole(r.kind, j), g - 1));
          const q = avg(kids.map(KIDQ)), sc = r.sc * q;
          if (!best || sc > best.sc) best = { g, kind: r.kind, d, pts: r.pts, sc, raw: r.sc, q, running: false, kids };
          if (q >= 0.95) break;                                   // Teilwellen passen: kein weiterer Kandidat nötig
        }
        res = best;
      }
      memo.set(key, res);
      return res;
    }
    /* laufende Welle ab a (Rolle role, Richtung d) auf Grad g zählen; depth begrenzt Fortsetzungen.
       Ab 1.57: Lesarten aller Wendepunkt-Listen werden verglichen (vorher gewann die gröbste Liste, sobald sie eine
       Passung ≥ 0,4 erreichte – z. B. „Welle (i) fertig“ aus einem einzigen Schwung). Bewertet wird die ganze
       verschachtelte Lesart wie bei einer manuellen Zählung: Regel-Passung der Wellen, Aufbau der abgeschlossenen
       Teilwellen, Passung der laufenden Teilwelle und wie weit die Struktur insgesamt fortgeschritten ist (eine laufende
       Welle 3 mit vier fertigen Teilwellen zählt fast so weit wie eine fertige Welle 3). Zusätzlich das Volumen:
       Eine Welle 3 hat meist das höchste Volumen; liegt das Volumenhoch im letzten Schwung einer angeblich fertigen
       Welle 3 (bzw. Welle C), ist dieser Schwung eher die Teilwelle 3 – die Welle läuft dann noch (Abwertung). */
    const KWc = x => { x = clamp(x, 1, 5); const i = Math.floor(x), f = x - i; return i >= 5 ? 1 : KW[i] + (KW[i + 1] - KW[i]) * f; };
    const vols = bars.map(b => +b.v || 0), hasVol = vols.some(v => v > 0);
    const volMax = hasVol ? rmq(vols, true) : null;
    /* Volumen-Regel: In einem Impuls hat Welle 3 meist das höchste Volumen, Welle 5 weniger. Liegt das Volumenhoch einer
       angeblich fertigen Fünferstruktur P (6 Punkte) in Welle 5 und übertrifft es Welle 3 deutlich, ist der letzte Schwung
       eher die Teilwelle 3 einer noch laufenden Welle → Abwertung dieser Lesart. */
    function volFac(P, endI) {
      if (!hasVol || !P || P.length < 5) return 1;
      const e = P.length >= 6 ? P[5].i : endI;
      if (!(e > P[4].i)) return 1;
      const all = volMax(P[0].i + 1, e), w5 = volMax(P[4].i + 1, e), w3 = volMax(P[2].i + 1, P[3].i);
      if (!(w3 > 0) || w5 < all) return 1;
      const x = w5 / w3;
      return x > 1.6 ? 0.65 : x > 1.25 ? 0.8 : 1;
    }
    /* Ausdehnungs-Regel: Eine laufende Welle 5 (bzw. C), die schon weit über 1,618 × der längsten Impulswelle davor hinausläuft,
       ist untypisch – meist ist dann die Zählung davor zu klein gewählt (z. B. kleine Wellen am Hoch als (i)–(iv)). */
    function extFac(r, d) {
      const k = r.pts.length - 1, xk = r.pts[k];
      const ext = d > 0 ? maxH(xk.i + 1, n - 1) : minL(xk.i + 1, n - 1);
      if (!isFinite(ext) || (d > 0 ? ext <= xk.p : ext >= xk.p)) return 1;
      const P = LP(r.pts.map(x => x.p).concat([ext])), run = Math.abs(P[k + 1] - P[k]);
      let ref = 0;
      if (r.kind === 'imp' && k === 4) ref = Math.max(Math.abs(P[1] - P[0]), Math.abs(P[3] - P[2]));
      else if (r.kind === 'abc' && k === 2) ref = Math.abs(P[1] - P[0]) * 1.618;
      if (!(ref > 0)) return 1;
      const x = run / ref;
      return x <= 1.618 ? 1 : x <= 2.618 ? 0.75 : 0.55;
    }
    /* Ebenmaß (ab 1.62): Wellen desselben Grades sind sich in Ausdehnung oder Dauer ähnlich. Ist eine Welle sowohl im Preis als auch
       in der Zeit kleiner als ein Drittel ihrer Nachbarwelle, stammt sie meist aus einem feineren Grad (bis × 0,5). Dasselbe für die
       beiden Korrekturwellen 2 und 4 eines Impulses (geometrisches Mittel aus Preis- und Zeitverhältnis unter 0,6). Vorher wurden
       oft die Teilwellen 3-4-5 einer laufenden Welle (iii) als (iii)-(iv)-(v) gezählt. Richtlinie, keine harte Regel. */
    function balFac(pts, kind) {
      const m = pts.length, M = LP(pts.map(q => q.p)), q = (x, y) => Math.min(x, y) / (Math.max(x, y) || 1);
      const pr = j => Math.abs(M[j] - M[j - 1]), tm = j => Math.max(1, pts[j].i - pts[j - 1].i);
      let f = 1;
      for (let j = 2; j < m; j++) { const b = Math.max(q(pr(j), pr(j - 1)), q(tm(j), tm(j - 1))); if (b < 1 / 3) f *= Math.max(0.5, b * 3); }
      if (kind === 'imp' && m >= 5) { const b = Math.sqrt(q(pr(2), pr(4)) * q(tm(2), tm(4))); if (b < 0.6) f *= Math.max(0.5, b / 0.6); }
      return f;
    }
    function build(r, role, d, g, depth, goal) {
      const k = r.pts.length - 1;
      const node = { g, kind: r.kind, d, pts: r.pts, sc: r.sc, running: true, kids: [], next: null };
      for (let j = 1; j <= k; j++) node.kids.push(subdivide(r.pts[j - 1], r.pts[j], childRole(r.kind, j), g - 1));
      const full = fullOf(r.kind), xk = r.pts[k];
      if (k < full) node.next = running(xk, childRole(r.kind, k + 1), (k + 1) % 2 ? d : -d, g - 1, depth + 1);
      else if (depth < 3) node.after = running(xk, r.kind === 'imp' || r.kind === 'diag' ? COR : ANY, -d, g, depth + 1);
      // Bewertung der Lesart
      const q = avg(node.kids.map(KIDQ));
      // Laufende Impulswelle 3 bzw. 5: ihr bisheriger Verlauf geht mit in die Proportionen ein (vorher zählten nur fertige Wellen –
      // eine laufende, schon 1,8-fach so lange Welle 3 blieb unberücksichtigt). Noch kurze laufende Wellen werden nicht bestraft.
// Regel-Passung ohne den Vollständigkeits-Faktor, den evaluate() je Art vergibt (ab 1.62: Korrekturen mit ihrem eigenen Faktor;
      // vorher wurde auch A-B-C durch den Impuls-Faktor geteilt und lag damit bis zu 18 % zu hoch, Passung über 1)
      let raw = r.sc / (r.kind === 'imp' ? KW[Math.min(5, Math.max(1, k))] : k >= full ? 1 : k === 1 ? 0.5 : 0.8);
      if (r.kind === 'imp' && (k === 2 || k === 4)) {
        const P = r.pts.map(x => x.p), ext = d > 0 ? maxH(xk.i + 1, n - 1) : minL(xk.i + 1, n - 1), on = isFinite(ext) && (d > 0 ? ext > xk.p : ext < xk.p);
        const M = LP(P.concat(on ? [ext] : [xk.p])), so = Math.abs(M[k + 1] - M[k]) / (Math.abs(M[1] - M[0]) || 1);
        const t = k === 2 ? (so >= 1.4 ? tri(so, 0.9, 1.4, 2.7, 4.8) : 0.8)
          : (so >= 0.618 ? Math.max(W.near(so, 0.618, 0.35), W.near(so, 1, 0.4), W.near(so, 1.618, 0.6)) : 0.8);
        const m = k === 2 ? 1 : 4;
        raw = raw * (m + t / (W.evalImp(P, d) || 1)) / (m + 1);
      }
      let compl = k, nq = 1;
      if (node.next && node.next.pts.length >= 2) {
        const nk = node.next.pts.length - 1, nf = fullOf(node.next.kind);
        compl += Math.min(0.9, nk / nf);
        nq = 0.6 + 0.4 * Math.min(1, (node.next.ev || 0) / 0.6);
      } else if (k < full) nq = Ls[0].some(p => p.i > xk.i && !p.prov) ? 0.9 : 1;   // ohne Wendepunkt seither ist noch kein Aufbau zu erwarten (ab 1.62)
      let vf = extFac(r, d) * balFac(r.pts, r.kind);
      if (r.kind === 'imp' && k >= 4) vf *= volFac(r.pts, n - 1);               // eigene Welle 5 (fertig oder laufend)
      if (r.kind === 'imp' && k <= 4) {                                          // zuletzt abgeschlossene Impulswelle (1 bzw. 3)
        const jm = k % 2 ? k : k - 1, kd = node.kids[jm - 1];
        if (kd && kd.kind === 'imp' && kd.pts.length === 6) vf *= volFac(kd.pts);
      }
      // Übergeordnetes Ziel (1W-Zielzone der laufenden Welle): Eine Lesart, die die Welle schon weit vor dem Ziel für fertig erklärt,
      // widerspricht der übergeordneten Zählung → Abwertung (ab 1.57)
      if (goal > 0 && k === full) {
        const M = LP([r.pts[0].p, xk.p, goal]), tot = Math.abs(M[2] - M[0]), got = Math.abs(M[1] - M[0]);
        if (tot > 0 && got < 0.618 * tot) vf *= 0.6;
      }
      node.ev = raw * KWc(compl) * (0.5 + 0.5 * q) * nq * vf;
      return node;
    }
    const fullRun = x => !!(x && x.next && x.next.pts.length > fullOf(x.next.kind));   // laufende Teilwelle hat schon alle Teilwellen
    const memoR = new Map();                                      // gleiche Teilabschnitte kommen bei mehreren Startpunkten vor
    function running(a, role, d, g, depth, goal) {
      if (g < 0 || a.i > n - 3) return null;
      const key = a.i + ':' + role + ':' + d + ':' + g + ':' + depth + ':' + (goal || 0);
      if (memoR.has(key)) return memoR.get(key);
      const r = running1(a, role, d, g, depth, goal);
      memoR.set(key, r); return r;
    }
    function running1(a, role, d, g, depth, goal) {
      const allC = searchAll(a, null, role, d, g, true, depth < 2), cands = allC.slice(0, depth === 0 ? 10 : depth === 1 ? 6 : 1);
      if (!cands.length) return depth < 4 ? running(a, role === COR ? AW : role, d, g - 1, depth + 1) : null;
      let best = null;
      const nodes = [];
      for (const r of cands) nodes.push(build(r, role, d, g, depth, depth === 0 ? goal : 0));
      // Laufende Teilwelle bereits vollständig (ab 1.62): „(iii) läuft, darin (1)–(5) fertig“ heißt, dass (iii) fertig ist. Gibt es
      // die Lesart mit genau diesem Wendepunkt als Wellenende (alle Regeln erfüllt), ersetzt sie die unfertige. Vorher blieb die
      // Zählung eine Welle zurück: Das Ende von (iii) trug nur das Label (5), und als Nächstes wurde wieder (iii) statt (iv) erwartet.
      for (let z = 0; z < nodes.length; z++) if (fullRun(nodes[z])) {
        const x = nodes[z], m = x.pts.length, e = x.next.pts[x.next.pts.length - 1];
        const hit = y => y.kind === x.kind && y.pts.length === m + 1 && y.pts[m].i === e.i && x.pts.every((q, j) => q.i === y.pts[j].i);
        let up = nodes.find(hit);
        if (!up) { const r = allC.find(hit); if (r) nodes.push(up = build(r, role, d, g, depth, depth === 0 ? goal : 0)); }
        if (up) x.sup = true;
      }
      for (const node of nodes) if (!node.sup && (!best || node.ev > best.ev)) best = node;
      // Gleichstand zugunsten der ausgedehnten Welle 3 (Elliott-Richtlinie: Welle 3 ist am häufigsten die ausgedehnte Welle).
      // Liegt die Lesart „Welle 3 läuft noch, darin Teilwellen 1–3 bzw. 1–4 fertig“ höchstens 10 % hinter der Lesart „Welle 3 schon
      // fertig“ mit denselben Wellen 1 und 2, gewinnt sie – die Struktur wird nicht vorzeitig für fertig erklärt.
      if (best && best.kind === 'imp' && best.pts.length >= 4) {
        const same = x => x.pts.length === 3 && [0, 1, 2].every(j => x.pts[j].i === best.pts[j].i);
        const ext = nodes.find(x => !x.sup && x.kind === 'imp' && same(x) && x.next && x.next.kind === 'imp' && x.next.pts.length >= 4 && !fullRun(x) && x.ev >= best.ev * 0.9);
        if (ext) { ext.extTie = true; best = ext; }
      }
      return best;
    }
    return { subdivide, running, search, searchAll, resolvable, maxH, minL, isExt };
  }

  /* Pivot an der Stelle des Extrems in einem Zeitfenster (Abbildung der Wochen-Wendepunkte auf den Chart) */
  function mapPoint(bars, q, spanSec) {
    const n = bars.length; let best = -1;
    // Zuerst nur innerhalb der Woche des Wendepunkts suchen. Das breite Fenster (eine Woche davor bis zwei danach) griff sonst
    // auf ein höheres Hoch der Nachbarwoche – z. B. SUI-Start 3,0168: Zuordnung scheiterte, die ganze verschachtelte Zählung fiel aus.
    for (let i = 0; i < n; i++) {
      const t = bars[i].t; if (t < q.t || t >= q.t + spanSec) continue;
      if (best < 0 || (q.type === 'H' ? bars[i].h > bars[best].h : bars[i].l < bars[best].l)) best = i;
    }
    if (best >= 0) {
      const p = q.type === 'H' ? bars[best].h : bars[best].l;
      if (Math.abs(p - q.p) / q.p <= 0.03) return { i: best, t: bars[best].t, p, type: q.type, label: q.label };
      best = -1;
    }
    for (let i = 0; i < n; i++) {
      const t = bars[i].t; if (t < q.t - spanSec || t > q.t + 2 * spanSec) continue;
      if (best < 0 || (q.type === 'H' ? bars[i].h > bars[best].h : bars[i].l < bars[best].l)) best = i;
    }
    if (best < 0) return null;
    const p = q.type === 'H' ? bars[best].h : bars[best].l;
    if (Math.abs(p - q.p) / q.p > 0.03) return null;           // Wochen-Extrem liegt nicht im geladenen Zeitraum
    return { i: best, t: bars[best].t, p, type: q.type, label: q.label };
  }

  /* Spiegelung p → C − p: macht aus einer Aufwärts- eine Abwärtsstruktur, Fibonacci-Abstände bleiben exakt erhalten */
  function mirror(C) {
    const mp = q => Object.assign({}, q, { p: C - q.p, type: q.type === 'H' ? 'L' : q.type === 'L' ? 'H' : q.type });
    return {
      bars: b => b.map(x => ({ t: x.t, o: C - x.o, h: C - x.l, l: C - x.h, c: C - x.c, v: x.v })),
      Ls: Ls => Ls.map(L => L.map(mp)), pt: mp,
      back: B => {
        const bp = p => C - p, pt = q => q && Object.assign({}, q, { p: bp(q.p) });
        const zone = z => z && Object.assign({}, z, { lo: bp(z.hi), hi: bp(z.lo), levels: (z.levels || []).map(pt) });
        const box = b => Object.assign({}, b, { levels: b.levels.map(l => ({ p: bp(l.p), label: l.label })) });
        const o = Object.assign({}, B);
        o.path = B.path.map(pt); o.zone = zone(B.zone); o.boxes = B.boxes.map(box);
        o.reversal = B.reversal && { a: pt(B.reversal.a), b: pt(B.reversal.b) };
        o.invalid = B.invalid && pt(B.invalid); o.endDir = -B.endDir;
        o.bounceLv = B.bounceLv && B.bounceLv.map(pt); o.retr = B.retr.map(pt); o.lastQ = pt(B.lastQ);
        o.alt = Object.assign({}, B.alt, { dir: -B.alt.dir, path: B.alt.path.map(pt), boxes: B.alt.boxes.map(box), zone: zone(B.alt.zone), limits: (B.alt.limits || []).map(pt),
          rev: B.alt.rev && Object.assign({}, B.alt.rev, { from: bp(B.alt.rev.from), confirm: bp(B.alt.rev.confirm), target: bp(B.alt.rev.target), path: B.alt.rev.path.map(pt), limits: B.alt.rev.limits.map(pt) }) });
        return o;
      }
    };
  }
  /* Logarithmische Spiegelung p → C / p: macht ebenfalls aus einer Aufwärts- eine Abwärtsstruktur, erhält aber Kursverhältnisse
     (prozentuale Wellenlängen) exakt. Wird bei großer Spanne (mehr als Verdopplung) verwendet, damit die Abwärts-Bausteine dort –
     wie bei echten Abwärtsstrukturen – logarithmisch rechnen. Mit der linearen Spiegelung wäre die Spanne im gespiegelten Raum nie
     groß, Aufwärtsziele und Rückläufe blieben dann immer linear. */
  function mirrorLog(C) {
    const mp = q => Object.assign({}, q, { p: C / q.p, type: q.type === 'H' ? 'L' : q.type === 'L' ? 'H' : q.type });
    return {
      bars: b => b.map(x => ({ t: x.t, o: C / x.o, h: C / x.l, l: C / x.h, c: C / x.c, v: x.v })),
      Ls: Ls => Ls.map(L => L.map(mp)), pt: mp,
      back: B => {
        const bp = p => C / p, pt = q => q && Object.assign({}, q, { p: bp(q.p) });
        const zone = z => z && Object.assign({}, z, { lo: bp(z.hi), hi: bp(z.lo), levels: (z.levels || []).map(pt) });
        const box = b => Object.assign({}, b, { levels: b.levels.map(l => ({ p: bp(l.p), label: l.label })) });
        const o = Object.assign({}, B);
        o.path = B.path.map(pt); o.zone = zone(B.zone); o.boxes = B.boxes.map(box);
        o.reversal = B.reversal && { a: pt(B.reversal.a), b: pt(B.reversal.b) };
        o.invalid = B.invalid && pt(B.invalid); o.endDir = -B.endDir;
        o.bounceLv = B.bounceLv && B.bounceLv.map(pt); o.retr = B.retr.map(pt); o.lastQ = pt(B.lastQ);
        o.alt = Object.assign({}, B.alt, { dir: -B.alt.dir, path: B.alt.path.map(pt), boxes: B.alt.boxes.map(box), zone: zone(B.alt.zone), limits: (B.alt.limits || []).map(pt),
          rev: B.alt.rev && Object.assign({}, B.alt.rev, { from: bp(B.alt.rev.from), confirm: bp(B.alt.rev.confirm), target: bp(B.alt.rev.target), path: B.alt.rev.path.map(pt), limits: B.alt.rev.limits.map(pt) }) });
        return o;
      }
    };
  }
  /* Texte der Abwärts-Bausteine für Aufwärtsstrukturen umformulieren */
  const SWAP = EN ? [['Downward impulse', 'Upward impulse'], ['Downward diagonal', 'Upward diagonal'], ['downward wave', 'upward wave'], ['downward structure', 'upward structure'], ['downward', 'upward'], ['Downward', 'Upward'],
    ['New low below', 'New high above'], ['New high above the high from which the decline started', 'New low below the low from which the rise started'],
    ['Rise into the range', 'Drop into the range'], ['Above start', 'Below start'], ['Decline', 'Rise'], ['decline', 'rise'], ['Recovery', 'Pullback'], ['recovery', 'pullback']] : [['Abwärtsimpuls', 'Aufwärtsimpuls'], ['Abwärtsdiagonale', 'Aufwärtsdiagonale'], ['Abwärtswelle', 'Aufwärtswelle'], ['Abwärtsstruktur', 'Aufwärtsstruktur'], ['abwärts', 'aufwärts'],
    ['Neues Tief unter', 'Neues Hoch über'], ['Neues Hoch über dem Hoch, von dem der Rückgang ausgeht', 'Neues Tief unter dem Tief, von dem der Anstieg ausgeht'],
    ['Anstieg in den Bereich', 'Rückfall in den Bereich'], ['Über Start', 'Unter Start'], ['Rückgang', 'Anstieg'], ['Erholung', 'Rücksetzer']];
  function upText(s) {
    if (!s) return s;
    const tok = [];
    SWAP.slice().sort((x, y) => y[0].length - x[0].length).forEach(([a, b]) => {
      s = s.split(a).join('\u0001' + tok.length + '\u0002'); tok.push(b);
    });
    return s.replace(/\u0001(\d+)\u0002/g, (m, i) => tok[+i]);
  }

  /* Keine verschachtelte Zählung möglich: nur den Hauptgrad zeigen, damit keine widersprüchlichen Labels anderer Grade
     (unabhängig gezählt) am selben Wendepunkt stehen */
  function onlyMain(res) {
    res.labels = (res.labels || []).filter(l => l.deg === res.gp);
    res.lines = (res.lines || []).map((x, g) => g === res.gp ? x : []);
    return res;
  }
  function harmonize(res, bars) {
    if (!res || !res.ok || res.none || res._harm || !res._Ls) return res;
    res._harm = true;
    try {
      const Ls = res._Ls, n = bars.length, tfSec = res.tfSec, last = res.lastPrice, atr = res.atr;
      const E = make(bars, Ls);
      const roots = [];                                          // { pts (mit Label), g, sub: [nodes], kind }
      let top = null, ctxMap = null, ctxConflict = false;

      // 1) Oberste Struktur: übergeordnete 1W-Zählung, falls ihr Beginn der laufenden Welle im Chart liegt
      const x = res.ctx;
      if (x && x.pts && x.pts.length >= 2) {
        const mp = x.pts.map(q => mapPoint(bars, q, 7 * 86400));
        const lastM = mp[mp.length - 1];
        if (lastM && lastM.i < n - 3 && lastM.type === 'H' && last < lastM.p) {
          ctxMap = mp;
          const five = x.pts.length === 6;
          const segRole = j => j % 2 ? MOT : COR;
          const sub = [];
          for (let j = 1; j < mp.length; j++) if (mp[j - 1] && mp[j]) {
            const role = x.kind === 'diag' ? ANY : segRole(j);
            let nd = E.subdivide(mp[j - 1], mp[j], role, 3);
            if (!nd && tfSec >= 7 * 86400) {
              // Auf dem Wochenchart ist die 1W-Zählung oberste Ebene. Lässt sich eine ihrer Wellen nicht in der verlangten
              // Struktur zählen, wird ihr tatsächlicher Aufbau gezeigt (statt gar keiner Teilwellen) und als Regelkonflikt benannt.
              nd = E.subdivide(mp[j - 1], mp[j], ANY, 3);
              if (nd) nd.mismatch = { wave: x.pts[j].label, want: role === MOT ? (EN ? 'five' : 'fünf') : (EN ? 'three' : 'drei'), got: nd.kind === 'imp' || nd.kind === 'diag' || nd.kind === 'tri' ? (EN ? 'five' : 'fünf') : (EN ? 'three' : 'drei') };
            }
            sub.push(nd);
          }
          const runNode = E.running(lastM, x.kind === 'diag' ? ANY : MOT, -1, 3, 0, x.zone ? (x.zone.lo + x.zone.hi) / 2 : 0);
          // Die 1W-Zählung wird nur dann oberste Ebene, wenn sich jede ihrer Wellen im Chart regelgerecht unterteilen lässt.
          // Sonst widerspricht sie der Struktur auf diesem Zeitrahmen: dann zählt der Chart eigenständig, und die
          // 1W-Labels werden im sichtbaren Bereich nicht über die Tageswellen gelegt (Angaben bleiben in Karte/Text).
          // Auf dem Wochenchart selbst wurde die 1W-Zählung auf genau diesen Kerzen ermittelt: dort gilt sie immer als oberste Ebene
          if ((sub.length && sub.every(Boolean)) || tfSec >= 7 * 86400) top = { ctx: true, g: 4, sub, run: runNode, pts: mp, runW: five ? 5 : 3 };
          else ctxConflict = true;
        }
      }
      // 2) sonst: beste Gesamtzählung ab einem der groben Wendepunkte (ab 1.62). Vorher kam die oberste Struktur aus der Einzelgrad-
      // Zählung: nur direkt aufeinanderfolgende Wendepunkte, und der erste passende Grad gewann, auch wenn eine andere Lesart besser
      // war. Jetzt wird jeder Startpunkt, den der Kurs seither nicht über- bzw. unterschritten hat, mit der vollständigen
      // verschachtelten Zählung durchgerechnet; es gewinnt die beste Passung, gewichtet mit der erfassten Kursspanne (log).
      const pv = res._prev;
      if (!top) {
        const lg = Math.log, starts = Ls[3].filter((q, k) => (k >= Ls[3].length - 10 || (pv && pv.t0 === q.t)) && q.i < n - 5 && E.isExt(q, q.i, n - 1));
        const span = i => lg(E.maxH(i, n - 1) / E.minL(i, n - 1)), full = starts.length ? Math.max(...starts.map(q => span(q.i))) || 1 : 1;
        let best = null;
        for (const q of starts) {
          const node = E.running(q, ANY, q.type === 'L' ? 1 : -1, 3, 0);
          if (!node || node.pts.length < 3) continue;
          let v = node.ev * Math.pow(span(q.i) / full, 0.7) * (q.i === 0 ? 0.85 : 1);   // Start auf der ersten Kerze: Daten davor fehlen
          // Stabilität: gleicher Start wie bei der vorigen Analyse × 1,15; dazu gleiche Art oder gleiche erste Wendepunkte × 1,3
          if (pv && pv.t0 === q.t) v *= pv.kind === node.kind || (pv.T && node.pts.slice(0, Math.min(3, pv.T.length)).every((x, j) => x.t === pv.T[j])) ? 1.3 : 1.15;
          if (!best || v > best.v) best = { v, node };
        }
        if (best) {
          const N = best.node;
          top = { ctx: false, g: N.g, node: N };
          res.anchor = { g: N.g, t0: N.pts[0].t, kind: N.kind, T: N.pts.map(x => x.t) };
        }
      }
      // 2b) Rückfall ohne verwertbaren Startpunkt: beste Zählung des gröbsten Grades mit Unterteilung und laufender Fortsetzung
      if (!top) {
        for (const g of [3, 2, 1]) {
          const pv = res._prev && res._prev.g === g ? res._prev : null;   // Stabilitäts-Bonus für die Struktur der vorigen Analyse
          const c = W._count(Ls[g], g, pv, bars);
          if (!c.ok) continue;
          const H = c.last, L = Ls[g], pts = L.slice(H.s, H.e + 1);
          const kind = H.kind, d = H.d, k = pts.length - 1;
          const node = { g, kind, d, pts, sc: c.score, running: true, kids: [] };
          for (let j = 1; j <= k; j++) node.kids.push(E.subdivide(pts[j - 1], pts[j], childRole(kind, j), g - 1));
          const full = kind === 'imp' || kind === 'diag' || kind === 'tri' ? 5 : 3;
          if (k < full) node.next = E.running(pts[k], childRole(kind, k + 1), (k + 1) % 2 ? d : -d, g - 1, 0);
          else node.after = E.running(pts[k], kind === 'imp' || kind === 'diag' ? COR : ANY, -d, g, 0);
          top = { ctx: false, g, node };
          res.anchor = { g, t0: pts[0].t, kind };
          break;
        }
      }
      if (!top) return onlyMain(res);
      // Führt vorübergehend die 1W-Zählung, bleibt die eigene Struktur gemerkt (ab 1.62) – sonst begann die Zählung danach neu
      if (top.ctx && pv && pv.t0) res.anchor = { g: pv.g, t0: pv.t0, kind: pv.kind, T: pv.T };

      // 3) Labels und Linien einsammeln
      const labels = [], lines = [[], [], [], []], runs = [];
      const lastPv = Ls[0][Ls[0].length - 1];
      const put = (node) => {
        if (!node || node.leaf) return;
        const lk = labKind(node.kind);
        lines[node.g].push(node.pts.map(p => ({ t: p.t, p: p.p })));
        node.pts.forEach((p, j) => {
          if (!j) return;
          const tent = node.running && j === node.pts.length - 1 && !!p.prov && p.i === lastPv.i;
          labels.push({ t: p.t, p: p.p, type: p.type, text: W.lab(node.g, lk, j) + (tent ? '?' : ''), deg: node.g, tent });
        });
        // Frisch erreichtes Extrem (ab 1.62): Ein Wendepunkt der letzten zwei Kerzen gilt noch nicht als Wellenende, die Welle „läuft“.
        // Sind ihre Teilwellen bis auf die letzte fertig, steht dort vorläufig „(v)?“ – die Zählung selbst ändert sich dadurch nicht.
        const nx = node.next, ek = node.pts.length, xk = node.pts[ek - 1];
        if (node.running && nx && nx.pts.length >= fullOf(nx.kind) && lastPv.prov && lastPv.i > n - 3 && lastPv.i > xk.i && lastPv.type !== xk.type && E.isExt(lastPv, xk.i, n - 1))
          labels.push({ t: lastPv.t, p: lastPv.p, type: lastPv.type, text: W.lab(node.g, lk, ek) + '?', deg: node.g, tent: true });
        node.kids.forEach(put);
        if (node.running) runs.push(node);
        if (node.next) put(node.next);
        if (node.after) put(node.after);
      };
      if (top.ctx) { top.sub.forEach(put); put(top.run); } else put(top.node);

      // 4) Szenario aus der Zählung: gröbste laufende Struktur mit mindestens einer abgeschlossenen Teilwelle
      runs.sort((a, b) => b.g - a.g || a.pts[0].i - b.pts[0].i);
      let F = null;
      for (const r of runs) {
        if (r.pts.length < 2 || r.kind === 'tri') continue;
        const done = r.pts.length - 1, full = r.kind === 'imp' || r.kind === 'diag' ? 5 : 3;
        // abgeschlossene Struktur mit bereits laufender Fortsetzung auf demselben Grad: die Fortsetzung hat Vorrang, sobald ihre
        // erste Welle bestätigt ist (ab 1.62; vorher sprang der Fokus bei jedem vorläufigen Wendepunkt hin und zurück)
        if (done >= full && r.after && r.after.pts.length >= 2 && !(r.after.pts.length === 2 && r.after.pts[1].prov)) continue;
        F = r; break;
      }
      // Stabilität des Fokus: Die Fokus-Struktur der vorigen Analyse bleibt Fokus, solange sie noch existiert. Gewechselt wird nur,
      // wenn die neue Struktur gröber ist oder die Folge-Struktur (nach einer abgeschlossenen) schon zwei Teilwellen hat.
      // Im Rückblick-Test (BTC 1D) sprang der Fokus sonst tageweise zwischen „Welle C läuft noch" und „neuer Impuls, Welle 1 fertig".
      const pf = res._prev && res._prev.focus;
      if (pf && F) {
        const keep = runs.find(r => r.g === pf.g && r.kind === pf.kind && r.pts[0].t === pf.t0 && r.pts.length >= 2);
        if (keep && keep !== F) {
          const kDone = keep.pts.length - 1, kFull = keep.kind === 'imp' || keep.kind === 'diag' ? 5 : 3;
          const switchOk = F.g > keep.g || (keep.after === F && F.pts.length >= 2) || (kDone >= kFull && keep.after && keep.after.pts.length >= 3);
          if (!switchOk && (keep.sc || 0) >= (F.sc || 0) * 0.85) F = keep;
        }
      }
      // Ausgedehnte Welle 3 (ab 1.57): Hat die gröbste laufende Impulsstruktur erst zwei fertige Teilwellen (1, 2) und läuft ihre
      // Welle 3 bereits mit mindestens drei fertigen Teilwellen, richtet sich das Szenario – wie bei einer manuellen Zählung – nach
      // dieser laufenden Welle 3: nächstes Ziel ist das Ende ihrer Teilwelle 5, danach folgen Welle 4 und 5 der groben Struktur.
      let par = null;
      if (F && !F.ctxF && (F.kind === 'imp') && F.pts.length === 3 && F.next && F.next.kind === 'imp' && F.next.pts.length >= 4 && F.next.running && F.next.d === F.d) {
        par = F; F = F.next;
      }
      // Keine abgeschlossene Teilwelle in der laufenden 1W-Welle (z. B. auf dem Wochenchart selbst): Szenario direkt aus der 1W-Zählung
      if (!F && top.ctx && ctxMap && ctxMap.every(Boolean) && ctxMap.length >= 3) F = { g: 3, kind: 'imp', pts: ctxMap, sc: x.score, running: true, ctxF: true };
      if (!F) return onlyMain(res);
      res.anchor = Object.assign({}, res.anchor || {}, { focus: { g: F.g, kind: F.kind, t0: F.pts[0].t } });

      const down = F.pts[0].type === 'H';
      const kind = F.kind === 'diag' ? 'imp' : F.kind === 'tri' ? 'abc' : F.kind;
      const Q = F.pts.map(p => ({ i: p.i, t: p.t, p: p.p, type: p.type, prov: p.prov }));
      // Vorherige Bewegung (für Rücklaufmarken): Start des vorangehenden Abschnitts auf dem Elterngrad
      let adv = null;
      const lowBefore = (i) => { let k = -1; for (let j = Math.max(0, i - 400); j < i; j++) if (k < 0 || (down ? bars[j].l < bars[k].l : bars[j].h > bars[k].h)) k = j; return k; };
      // Bezug: Start der Bewegung, die in Q[0] mündet – der vorherige gegenläufige Wendepunkt auf dem nächstgröberen Grad
      // (vorher pauschal das Extrem der letzten 400 Kerzen; auf großen Zeitrahmen z. B. der Kurs von 2013 als Rücklauf-Anker)
      {
        const want = down ? 'L' : 'H';
        for (let g = Math.min(3, F.g + 1); g >= F.g && !adv; g--) {
          const prv = Ls[g].filter(p => p.i < Q[0].i && p.type === want).pop();
          if (prv && (down ? prv.p < Q[0].p : prv.p > Q[0].p) && E.isExt(Q[0], prv.i, Q[0].i)) adv = { i: prv.i, t: prv.t, p: prv.p, type: want };
        }
        if (!adv) { const k = lowBefore(Q[0].i); if (k >= 0) adv = { i: k, t: bars[k].t, p: down ? bars[k].l : bars[k].h, type: want }; }
      }
      if (top.ctx && ctxMap) {                                    // Anker aus der 1W-Zählung, wenn vorhanden
        const ix = ctxMap.findIndex(q => q && q.i === Q[0].i);
        if (ix > 0 && ctxMap[ix - 1]) adv = ctxMap[ix - 1];
      }
      let B, R;
      if (down) {
        R = { kind, g: F.g, k: Q.length, P: Q.map(q => q.p), Q, diag: F.kind === 'diag' };
        B = W.downtrend.build(R, { bars, Ls, atr, last, tfSec, adv, top: Q[0] });
      } else {
        let mx = 0, mn = Infinity; for (const b of bars) { mx = Math.max(mx, b.h); mn = Math.min(mn, b.l); }
        const qs = Q.map(q => q.p).concat(adv ? [adv.p] : []);
        // Logarithmisch ab einer Verdopplung; über dem 10-Fachen (z. B. Anstieg seit Handelsstart) würden prozentuale Projektionen
        // absurd hohe Ziele ergeben (Welle C = 1,618 × eines 100-fachen Anstiegs) – dort bleibt es bei der linearen Rechnung
        const spanUp = Math.max(...qs) / Math.min(...qs), bigUp = spanUp > 2 && spanUp <= 10 && mn > 0;
        let M, cfg;
        if (bigUp) {                                              // logarithmisch spiegeln (Verhältnisse bleiben erhalten)
          const C = mx * mn;
          M = mirrorLog(C);
          cfg = { atr: atr * C / (last * last), last: C / last, mirLog: true };
        } else {
          M = mirror(mx * 4);
          cfg = { atr, last: mx * 4 - last, pctBase: last };       // Prozent-Toleranzen auf den echten Kurs beziehen
        }
        const Qm = Q.map(M.pt);
        R = { kind, g: F.g, k: Qm.length, P: Qm.map(q => q.p), Q: Qm, diag: F.kind === 'diag' };
        const Bm = W.downtrend.build(R, { bars: M.bars(bars), Ls: M.Ls(Ls), atr: cfg.atr, last: cfg.last, pctBase: cfg.pctBase, mirLog: cfg.mirLog, tfSec, adv: adv && M.pt(adv), top: Qm[0] });
        B = M.back(Bm);
        // Preis im Alternativ-Titel stammt aus dem gespiegelten Raum (vorher z. B. „Welle (ii) bereits bei 518,36 abgeschlossen“ bei Kurs 70)
        if (Bm.alt && Bm.alt.titleP > 0 && B.alt && B.alt.title) {
          const fm = v => fx(v, pd(v));
          B.alt.title = B.alt.title.split(fm(Bm.alt.titleP)).join(fm(M.pt({ p: Bm.alt.titleP }).p));
        }
        ['title', 'state', 'next'].forEach(k => { B[k] = upText(B[k]); });
        B.invalid = B.invalid && Object.assign({}, B.invalid, { text: upText(B.invalid.text) });
        B.alt.title = upText(B.alt.title); B.alt.short = upText(B.alt.short);
        if (B.alt.rev) B.alt.rev.title = upText(B.alt.rev.title);
        B.ratios = B.ratios.map(upText);
        if (B.zone) B.zone.levels = B.zone.levels.map(l => ({ p: l.p, label: upText(l.label) }));
        R = Object.assign({}, R, { Q, P: Q.map(q => q.p) });
      }
      // Box-Beschriftungen mit den echten Preisen neu setzen
      const dec = pd(last), f = v => fx(v, dec);
      const relab = b => Object.assign({}, b, { levels: b.levels.map(l => ({ p: l.p, label: l.label.replace(/\([^)]*\)\s*$/, '(' + fx(l.p, pd(l.p)) + ')') })) });
      B.boxes = B.boxes.map(relab); B.alt.boxes = B.alt.boxes.map(relab);
      if (F.ctxF) {                                             // Wellen der 1W-Zählung heißen [i]…[v]
        const br = t => t && t.replace(/\(([iv]+)\)/g, '[$1]');
        ['title', 'state', 'next'].forEach(k => { B[k] = br(B[k]); });
        B.title = x.title;
        if (B.invalid) B.invalid.text = br(B.invalid.text);
        // Proportionen wie in der 1W-Zählung messen (log bzw. bei linear gültiger Diagonale in Kurseinheiten)
        B.ratios = (x.ratios || []).slice(); B.logR = !x.lin; const wl0 = B.wl; B.wl = i => br(wl0(i));
        B.path = B.path.map(q => Object.assign({}, q, { label: br(q.label) }));
        // Ungültigkeit und Alternative nach den Regeln der 1W-Zählung (Diagonalen dürfen überlappen)
        B.invalid = { p: x.invalid.p, text: (EN ? 'Rise above the high of ' : 'Anstieg über das Hoch von ') + x.pts[x.pts.length - 1].label };
        B.retr = []; adv = null;
        let lo = Infinity, li = -1; const tp = ctxMap[ctxMap.length - 1];
        for (let i = tp.i + 1; i < n; i++) if (bars[i].l < lo) { lo = bars[i].l; li = i; }
        if (li > 0) {
          const rz = [0.5, 0.618, 0.786].map(r => ({ r, p: lo + r * (tp.p - lo) }));
          const lim0 = [{ p: rz[0].p, text: (EN ? 'Zone reached – the arrow is dropped (50.0% retracement)' : 'Zone erreicht – der Pfeil entfällt (50,0% Rücklauf)') }, { p: x.invalid.p, text: (EN ? 'Count invalid – the alternative becomes void with it' : 'Zählung ungültig – die Alternative entfällt mit ihr') }];
          const fl = v => fx(v, pd(v));
          B.alt = { kind: 'bounce', dir: 1, title: (EN ? 'Alternative: ' : 'Alternative: ') + x.pts[x.pts.length - 1].label + (EN ? ' not yet complete – counter-move into the typical retracement zone' : ' noch nicht abgeschlossen – Gegenbewegung bis zur Regelanlaufzone'), short: (EN ? 'Counter-move first' : 'Gegenbewegung zuerst'),
            zone: { lo: rz[0].p, hi: rz[2].p }, reached: last >= rz[0].p, limits: lim0, moving: true, rev: null,
            path: [{ t: bars[li].t, p: lo, label: '' }, { t: bars[n - 1].t + 12 * tfSec, p: rz[1].p, label: '' }],
            boxes: [{ t0: bars[li].t, t1: bars[n - 1].t + 40 * tfSec, kind: 'retr', levels: rz.map(z => ({ p: z.p, label: fx(z.r * 100, 1) + '% (' + fl(z.p) + ')' })) }] };
        }
      }
      const wl = B.wl, prov = Q[Q.length - 1].prov && !B.done;

      // Laufende Welle im Pfad beschriften: nur, wenn die Labels zum Fokusgrad passen (B.wl nutzt F.g)
      res.labels = labels; res.lines = lines; res.gp = F.g;
      const realEnd = B.endDir;
      // Übergeordnetes Ziel: Liegt die Fokus-Struktur in der laufenden 1W-Welle (z. B. [v]) und läuft in deren Richtung,
      // ist das Ziel der 1W-Welle das eigentliche Ziel des Primärszenarios. Der Pfad führt über die nächsten Teilwellen
      // (Teilziel der Fokus-Struktur, ggf. Gegenbewegung) bis in die 1W-Zielzone – wie bei einer manuellen Analyse.
      let nearZone = null;
      const cz = top.ctx && x && x.zone && x.zone.levels && x.zone.levels.length ? x.zone : null, lastCtx = top.ctx ? top.pts[top.pts.length - 1] : null;
      // Nur wenn die Fokus-Struktur selbst gerade abwärts läuft: Steht zuerst eine Gegenbewegung an (Welle 2/4/B) oder ist der
      // Rückgang abgeschlossen, bleibt das Ziel des Zeitrahmens das Primärziel; das 1W-Ziel steht dann nur als übergeordnetes
      // Ziel in Karte und Text. (Rückblick-Test BTC/SOL 1D: mit pauschaler Übernahme zeigte der Pfad während der großen
      // Gegenbewegung [iv] wochenlang auf das 1W-Ziel, die Richtung stimmte deutlich seltener.)
      const ctxAgrees = F.ctxF || (realEnd < 0 && !B.bounceLv && !B.complete);
      if (cz && lastCtx && down && !ctxAgrees && (Q[0].i >= lastCtx.i) && cz.hi < last) res.ctxZoneDeferred = true;
      if (cz && lastCtx && down && ctxAgrees && (Q[0].i >= lastCtx.i || F.ctxF) && cz.hi < last) {
        // Ein Teilziel jenseits des 1W-Endziels entfällt (ab 1.45)
        nearZone = F.ctxF || !B.zone || B.zone.lo < cz.lo * 0.97 ? null : B.zone;
        const tgt = (cz.lo + cz.hi) / 2, P2 = F.ctxF ? [B.path[0]] : B.path.filter(q => q.p > cz.hi);
        const lastPt = P2[P2.length - 1] || B.path[0];
        const legs = Math.max(1, P2.length - 1), dt = legs > 0 && P2.length > 1 ? (P2[P2.length - 1].t - P2[0].t) / legs : 20 * tfSec;
        const tEnd = lastPt.t + Math.max(dt * 2, 20 * tfSec);
        const endLab = x.run;
        B.path = P2.concat([{ t: tEnd, p: tgt, label: endLab }]);
        const ext = Math.abs(lastPt.p - tgt) * 0.8;
        B.reversal = { a: { t: tEnd, p: tgt }, b: { t: tEnd + Math.max(dt, 10 * tfSec), p: tgt + ext } };
        B.zone = { lo: cz.lo, hi: cz.hi, w: cz.w, levels: cz.levels.map(l => ({ p: l.p, label: '1W ' + l.label })) };
        res.ctxZoneUsed = true;
        // Alternative „Gegenbewegung zuerst“ bzw. „ohne größere Gegenbewegung“ beschreibt dieselbe laufende Welle wie der
        // Primärpfad und endet deshalb ebenfalls in der 1W-Zielzone (ab 1.49; vorher endete sie am Teilziel des Zeitrahmens).
        if (B.alt && (B.alt.kind === 'bounce' || B.alt.kind === 'direct') && B.alt.path.length >= 2) {
          const AP = B.alt.path.filter(q => q.p > cz.hi), la = AP[AP.length - 1];
          if (la && AP.length >= 2) {
            const da = (la.t - AP[0].t) / (AP.length - 1);
            B.alt.path = AP.concat([{ t: la.t + Math.max(da * 2, 20 * tfSec), p: tgt, label: '' }]);
          }
        }
      }
      // Ausgedehnte Welle 3 (ab 1.57): Pfad wie bei der manuellen Zählung – Teilwelle (5) beendet die laufende Welle 3 der groben
      // Struktur, danach Welle 4 (Gegenbewegung) und Welle 5 bis ins Ziel der groben Struktur (bzw. die 1W-Zielzone).
      // Ziel von Teilwelle 5 bei ausgedehnter Welle 3: Konfluenz aus (5) = 1 / 1,618 × (1) ab (4) und (iii) = 1,618 / 2,618 × (i)
      // ab (ii) – nur Marken jenseits des Kurses und vor dem Endziel (sonst bliebe kein Platz für Welle 4 und 5).
      if (par && Q.length >= 5 && !B.complete) {
        try {
          const dd = down ? -1 : 1, Pp = par.pts.map(q => q.p), P = Q.map(q => q.p), log = Math.max(...Pp, last) / Math.min(...Pp, last) > 2;
          // Projektion um das r-Fache der Bezugswelle a→b ab from: linear, bei großer Spanne oder wenn abwärts mehr als die Hälfte des
          // Ausgangskurses abginge logarithmisch (ab 1.62, wie in waves3.js). Vorher konnten Pfadpunkte negativ werden, z. B. Kurs 133:
          // Pfad 165,9 → 1,92 → 47,7 → −131,7.
          const proj = (from, a, b, r) => { const lin = from + r * (b - a); return a > 0 && b > 0 && (log || (dd < 0 && lin <= from * 0.5)) ? from * Math.pow(b / a, r) : lin; };
          const w3 = Math.abs(P[3] - P[2]);
          const endZ = res.ctxZoneUsed && B.zone ? B.zone : null, fin = endZ ? (endZ.lo + endZ.hi) / 2 : null;
          const cand = [];
          const add = (p, label, w) => { if (p > 0 && isFinite(p) && dd * (p - last) > 0 && (!endZ || (down ? p > endZ.hi * 1.03 : p < endZ.lo * 0.97))) cand.push({ p, label, w }); };
          [[1, 1.2], [1.618, 0.8], [0.618, 0.6]].forEach(([r, w]) => add(proj(P[4], P[0], P[1], r), wl(5) + ' = ' + fx(r * 100, 1) + '% ' + wl(1), w));
          [[1.618, 1], [2, 0.7], [2.618, 1]].forEach(([r, w]) => add(proj(Pp[2], Pp[0], Pp[1], r), W.lab(par.g, 'imp', 3) + ' = ' + fx(r * 100, 1) + '% ' + W.lab(par.g, 'imp', 1), w));
          add(proj(P[4], P[2], P[3], 0.618), wl(5) + ' = ' + fx(61.8, 1) + '% ' + wl(3), 0.8);
          const z5 = cand.length ? W.confluence(cand, W.zoneTol(atr, last), last) : null;
          if (z5) {
            const p5 = (z5.lo + z5.hi) / 2, wiii = Math.abs(p5 - Pp[2]);
            // Welle (iv): flacher Rücklauf von 23,6 % der Welle (iii) (wie in der manuellen Zählung), nie in den Bereich von (i)
            let p4 = p5 - dd * 0.236 * wiii;
            if (down ? p4 >= Pp[1] : p4 <= Pp[1]) p4 = p5 - dd * 0.5 * Math.abs(Pp[1] - p5);
            const p5f = fin !== null ? fin : proj(p4, Pp[0], Pp[1], 1);
            const barsOf = (a, b) => Math.max(3, Math.abs(b.i - a.i));
            const t0 = Math.max(Q[Q.length - 1].t, bars[n - 1].t);
            // Dauer: (5) etwa wie (1), (iv) etwa halb so lang wie (ii), (v) etwa halb so lang wie (i) (Schätzung, nur für den Pfad)
            const bLeg = Math.max(3, Math.round(barsOf(Q[0], Q[1]) * 0.8));
            const t5 = t0 + bLeg * tfSec, t4 = t5 + Math.max(4, Math.round(barsOf(par.pts[1], par.pts[2]) * 0.5)) * tfSec, tv = t4 + Math.max(6, Math.round(barsOf(par.pts[0], par.pts[1]) * 0.4)) * tfSec;
            const st = B.path[0];
            // Beschriftung wie bei der manuellen Zählung: am Ende von (iii) beide Grade „(5) (iii)“, am Ende „(v) [v]“ – jeweils in der
            // Farbe des Grades (gelb = Teilwelle, blau = grobe Welle, 1W in Gold), damit die Prognose sichtbar an die gezählten Wellen anschließt
            const L5 = wl(5), L3 = W.lab(par.g, 'imp', 3), L4 = W.lab(par.g, 'imp', 4), L5p = W.lab(par.g, 'imp', 5);
            B.path = [st,
              { t: t5, p: p5, label: L5 + ' ' + L3, parts: [{ t: L5, g: F.g }, { t: L3, g: par.g }] },
              { t: t4, p: p4, label: L4, parts: [{ t: L4, g: par.g }] },
              { t: tv, p: p5f, label: endZ && x ? L5p + ' ' + x.run : L5p, parts: endZ && x ? [{ t: L5p, g: par.g }, { t: x.run, g: 'ctx' }] : [{ t: L5p, g: par.g }] }];
            const ext = Math.abs(p4 - p5f) * 1.6;
            B.reversal = { a: { t: tv, p: p5f }, b: { t: tv + Math.max(10, bLeg) * tfSec, p: down ? p5f + ext : Math.max(p5f - ext, p4 * 0.5) } };
            nearZone = { lo: z5.lo, hi: z5.hi, w: z5.w, levels: z5.levels };
            if (!endZ) B.zone = z5;
            // Box: Rücklaufzone von Teilwelle (4) = 23,6 / 38,2 / 50 % von (3)
            const fl = v => fx(v, pd(v));
            const rz = [0.236, 0.382, 0.5].map(r => ({ r, p: P[3] - dd * r * w3 }));
            B.boxes = [{ t0: Q[3].t, t1: bars[n - 1].t + 30 * tfSec, kind: 'retr', levels: rz.map(z => ({ p: z.p, label: fx(z.r * 100, 1) + '% (' + fl(z.p) + ')' })) }];
            // Alternative: (4) läuft noch – Gegenbewegung bis 38,2–50 % von (3), danach (5)
            const reached4 = down ? P[4] >= rz[2].p : P[4] <= rz[2].p;
            if (!reached4 && B.alt) {
              const mid = (rz[1].p + rz[2].p) / 2;
              let lo = Infinity, li = n - 1;
              for (let i = Q[4].i + 1; i < n; i++) { const v = down ? bars[i].l : -bars[i].h; if (v < lo) { lo = v; li = i; } }
              const ls = { t: bars[li].t, p: down ? bars[li].l : bars[li].h, label: '' };
              B.alt = Object.assign({}, B.alt, { kind: 'bounce', dir: -dd, title: (EN ? 'Alternative: wave ' : 'Alternative: Welle ') + wl(4) + (EN ? ' not yet complete – counter-move up to 38.2–50 % of ' : ' noch nicht abgeschlossen – Gegenbewegung bis 38,2–50 % von ') + wl(3),
                short: (EN ? 'Counter-move first' : 'Gegenbewegung zuerst'), zone: { lo: Math.min(rz[1].p, rz[2].p), hi: Math.max(rz[1].p, rz[2].p) }, reached: false, moving: false, rev: B.alt.rev || null,
                limits: [{ p: Q[1].p, text: (EN ? 'Count invalid – wave ' : 'Zählung ungültig – Welle ') + wl(4) + (EN ? ' must not reach the range of wave ' : ' darf nicht in den Bereich von Welle ') + wl(1) + (EN ? '' : ' laufen') }],
                path: [ls, { t: bars[n - 1].t + bLeg * tfSec * 0.6, p: mid, label: (EN ? 'Alternative ' : 'Alternative ') + wl(4), parts: [{ t: EN ? 'Alternative' : 'Alternative', g: null }, { t: wl(4), g: F.g }] }, { t: t5 + bLeg * tfSec * 0.6, p: p5, label: '' }, { t: tv, p: p5f, label: '' }], boxes: [], labeled: true });
            }
            B.retr = []; adv = null;
            B.state = (EN ? 'Wave ' : 'Welle ') + W.lab(par.g, 'imp', 3) + (EN ? ' running (extended), inside it wave ' : ' läuft (ausgedehnt), darin Welle ') + wl(4) + (EN ? ' complete, wave ' : ' abgeschlossen, Welle ') + wl(5) + (EN ? ' running' : ' läuft');
            B.next = wl(5) + ' = ' + (EN ? 'end of ' : 'Ende von ') + W.lab(par.g, 'imp', 3) + (EN ? ', then ' : ', danach ') + W.lab(par.g, 'imp', 4) + (EN ? ' and ' : ' und ') + W.lab(par.g, 'imp', 5);
            res.extW3 = { g: par.g, zone5: z5, p4, p5: p5f };
            B.degPath = true;
          }
        } catch (e) { if (root.console && root.TRADSEE_DEBUG) root.console.error(e); }
      }
      // Pfad-Beschriftungen ohne eigene Gradangabe: Grad der Fokus-Struktur (Farbe im Chart wie die gezählten Wellen)
      B.path = B.path.map(q => q.label && q.g === undefined && !q.parts && !/^\[/.test(q.label) ? Object.assign({}, q, { g: F.g }) : q);
      const sc = { kind: kind === 'imp' ? 'imp' : 'abc', dir: down ? -1 : 1, n: B.cw, score: F.sc, deg: F.g, path: B.path, zone: B.zone, boxes: B.boxes,
        invalid: B.invalid, title: B.title, state: B.state, next: B.next, reversal: B.reversal, down, degPath: !!B.degPath };
      res.primary = sc; res.alt = B.alt;
      // Alternative Zählung: zweitbeste regelgerechte Lesart derselben laufenden Struktur (gleicher Start, andere Art oder andere
      // Wendepunkte), z. B. A-B-C statt 1-2-3. Ging vorher mit der verschachtelten Zählung verloren (Karte blieb leer).
      res.altCount = null;
      try {
        if (!F.ctxF) {
          const dd = down ? -1 : 1, key = r => r.kind + ':' + r.pts.map(p => p.i).join(',');
          const own = F.kind + ':' + F.pts.map(p => p.i).join(',');
          const cands = E.searchAll(F.pts[0], null, ANY, dd, F.g, true);
          const ownSc = (cands.find(r => key(r) === own) || { sc: F.sc }).sc;
          const a2 = cands.find(r => key(r) !== own && r.pts.length >= 3 && (r.kind !== F.kind || r.pts.length !== F.pts.length) && r.sc >= 0.35 && r.sc >= ownSc * 0.6);
          if (a2) {
            const lk = labKind(a2.kind), al = i => W.lab(F.g, lk, i), nk = a2.pts.length - 1;
            const nm = a2.kind === 'imp' ? (down ? (EN ? 'Downward' : 'Abwärts') : (EN ? 'Upward' : 'Aufwärts')) + (EN ? ' impulse ' : 'impuls ') + al(1) + '–' + al(5)
              : a2.kind === 'diag' ? (down ? (EN ? 'Downward' : 'Abwärts') : (EN ? 'Upward' : 'Aufwärts')) + (EN ? ' diagonal ' : 'diagonale ') + al(1) + '–' + al(5)
              : a2.kind === 'wxy' ? (EN ? 'Correction ' : 'Korrektur ') + al(1) + '-' + al(2) + '-' + al(3) + (EN ? ' (double zigzag) ' : ' (Doppelzickzack) ') + (down ? (EN ? 'downward' : 'abwärts') : (EN ? 'upward' : 'aufwärts'))
              : a2.kind === 'tri' ? (EN ? 'Triangle ' : 'Dreieck ') + al(1) + '-' + al(5)
              : (EN ? 'Correction ' : 'Korrektur ') + al(1) + '-' + al(2) + '-' + al(3) + ' ' + (down ? (EN ? 'downward' : 'abwärts') : (EN ? 'upward' : 'aufwärts'));
            res.altCount = { title: nm + (EN ? ', degree ' : ', Grad ') + res.degNames[F.g] + ', ' + nk + (EN ? ' wave' : ' Welle') + (nk === 1 ? '' : (EN ? 's' : 'n')) + (EN ? ' counted (' : ' gezählt (') + a2.pts.slice(1).map((p, i) => al(i + 1) + ' ' + fx(p.p, pd(last))).join(' · ') + ')',
              score: Math.min(1, a2.sc), deg: F.g, kind: a2.kind, pts: a2.pts.map(p => ({ t: p.t, p: p.p })) };
          }
        }
      } catch (e) { if (root.console && root.TRADSEE_DEBUG) root.console.error(e); res.altCount = null; }
      res.levels = (res.levels || []).filter(l => l.kind !== 'inv');
      if (sc.invalid) res.levels.push({ p: sc.invalid.p, kind: 'inv' });
      const structName = kind === 'wxy' ? 'W-X-Y' : (kind === 'abc' && Q.length === 2) ? 'erste Welle' : null;
      res.best = {
        kind: kind === 'imp' ? 'impulse' : 'abc', struct: structName, diag: F.kind === 'diag' || (!!F.ctxF && x.kind === 'diag'), dir: down ? -1 : 1, trendDir: realEnd, n: B.cw, score: F.sc,
        state: B.state, next: B.next,
        pts: Q.map((q, i) => ({ t: q.t, p: q.p, type: q.type, label: i ? wl(i) + ((i === Q.length - 1 && prov) ? '?' : '') : '0', tentative: i === Q.length - 1 && prov })),
        targets: B.zone ? B.zone.levels.map(z => ({ p: z.p, label: z.label })) : [], invalid: B.invalid
      };
      // Übergeordnete Einordnung der Fokus-Struktur als Text
      const path = [];
      if (top.ctx) path.push('1W ' + x.run + (EN ? ' running' : ' läuft'));
      // Ab 1.62: Eine fertige gröbere Struktur (5 bzw. 3 Wellen) hat keine „nächste“ Welle. Vorher wurde deren Label Nr. 6 bzw. 4
      // gesucht – das ergab einen Fehler, und die ganze verschachtelte Zählung fiel still auf den Hauptgrad zurück (z. B. BTC, ETH 1T).
      for (const r of runs) if (r !== F && r.g > F.g && r.pts.length >= 2) {
        const lk = labKind(r.kind), nr = r.pts.length, full = fullOf(r.kind);
        path.push((nr <= full ? W.lab(r.g, lk, nr) + (EN ? ' running' : ' läuft') : W.lab(r.g, lk, 1) + '–' + W.lab(r.g, lk, full) + (EN ? ' complete' : ' abgeschlossen')) + (EN ? ' (degree ' : ' (Grad ') + res.degNames[r.g] + ')');
      }

      if (down) {
        let lowAfter = Infinity, lowI = -1;
        for (let i = (par ? par.pts[0].i : Q[0].i) + 1; i < n; i++) if (bars[i].l < lowAfter) { lowAfter = bars[i].l; lowI = i; }
        res.down = {
          deg: F.g, kind, title: B.title, state: B.state, next: B.next, score: F.sc,
          top: par ? { t: par.pts[0].t, p: par.pts[0].p } : { t: Q[0].t, p: Q[0].p }, low: { i: lowI, p: lowAfter }, dropPct: (last - (par ? par.pts[0].p : Q[0].p)) / (par ? par.pts[0].p : Q[0].p) * 100, adv: adv ? { t: adv.t, p: adv.p } : null,
          retr: B.retr.map(z => ({ r: z.r, p: z.p, label: z.label, log: !!z.log })), ratios: B.ratios,
          points: Q.map((q, i) => ({ t: q.t, p: q.p, type: q.type, label: i ? wl(i) : (EN ? 'High' : 'Hoch') })), alt: res.altCount, endDir: B.endDir, complete: B.complete, logR: !!B.logR
        };
      } else res.down = null;

      const txt = [];
      txt.push((EN ? 'Count (degree ' : 'Zählung (Grad ') + res.degNames[F.g] + '): ' + B.title + '. ' + B.state + '.');
      if (path.length) txt.push((EN ? 'Context: ' : 'Einordnung: ') + path.join(' · ') + '.');
      txt.push((EN ? 'All wave degrees are counted nested within each other: each wave consists of the sub-waves of the next finer degree (impulse waves of 5, corrective waves of 3).' : 'Alle Wellengrade sind ineinander verschachtelt gezählt: jede Welle besteht aus den Teilwellen des nächstfeineren Grades (Impulswellen aus 5, Korrekturwellen aus 3).'));
      if (B.ratios.length) txt.push((EN ? 'Proportions: ' : 'Proportionen: ') + B.ratios.join('; ') + '.');
      if (res.altCount) txt.push((EN ? 'Alternative count (fit ' : 'Alternative Zählung (Passung ') + Math.round(res.altCount.score * 100) + ' %): ' + res.altCount.title + '.');
      if (nearZone) txt.push((EN ? 'Next partial target (focus structure, degree ' : 'Nächstes Teilziel (Fokus-Struktur, Grad ') + res.degNames[F.g] + '): ' + W.zoneText(nearZone, f) + '.');
      if (B.zone) txt.push((res.ctxZoneUsed ? (EN ? 'Target zone of the higher-degree wave ' : 'Zielzone der übergeordneten Welle ') + x.run + ': ' : realEnd < 0 ? (EN ? 'Expected target zone downward: ' : 'Erwartete Zielzone abwärts: ') : (EN ? 'Expected target zone upward: ' : 'Erwartete Zielzone aufwärts: ')) + W.zoneText(B.zone, f) + '.');
      if (res.ctxZoneDeferred) txt.push((EN ? 'The target of the higher-degree wave ' : 'Das Ziel der übergeordneten Welle ') + x.run + ' (' + W.zoneText(cz, f) + (EN ? ') applies only after the current counter-move has completed.' : ') gilt erst nach Abschluss der laufenden Gegenbewegung.'));
      if (adv && B.retr.length) txt.push((EN ? 'Retracement of the previous move ' : 'Rücklauf der vorherigen Bewegung ') + f(adv.p) + ' → ' + f(Q[0].p) + (B.retr[0].log ? (EN ? ' (logarithmic)' : ' (logarithmisch)') : '') + ': ' + B.retr.map(z => fx(z.r * 100, 1) + ' % = ' + f(z.p)).join(' · ') + '.');
      if (res.channel && res.channel.status !== 'intakt') txt.push((EN ? 'The most recently traded channel was broken ' : 'Der zuletzt gehandelte Kanal wurde ') + (res.channel.status === 'bearish' ? (EN ? 'to the downside' : 'nach unten') : (EN ? 'to the upside' : 'nach oben')) + (EN ? '.' : ' aufgelöst.'));
      if (B.invalid) txt.push((EN ? 'Count invalid ' : 'Zählung ungültig ') + (B.invalid.p > last ? (EN ? 'above ' : 'über ') : (EN ? 'below ' : 'unter ')) + f(B.invalid.p) + ' (' + B.invalid.text + ').');
      txt.push(B.alt.title + (B.alt.zone && B.alt.kind !== 'direct' ? ' (' + f(B.alt.zone.lo) + ' – ' + f(B.alt.zone.hi) + ')' : '') + (B.alt.reached ? (EN ? ' – already reached' : ' – bereits erreicht') : '') + '.');
      if (W.altNotes) W.altNotes(B.alt, f).forEach(t => txt.push(t));
      res.text = txt;
      const notes = [];
      if (top.ctx) top.sub.forEach(nd => { if (nd && nd.mismatch) notes.push((EN ? 'Wave ' : 'Welle ') + nd.mismatch.wave + (EN ? ' consists on this timeframe of ' : ' besteht auf diesem Zeitrahmen aus ') + nd.mismatch.got + (EN ? ' instead of ' : ' statt ') + nd.mismatch.want + (EN ? ' sub-waves – against the rules for its role in the 1W count' : ' Teilwellen – für ihre Rolle in der 1W-Zählung regelwidrig')); });
      notes.forEach(t => txt.push((EN ? 'Note: ' : 'Hinweis: ') + t + '.'));
      res.structNotes = notes;
      if (ctxConflict) txt.push((EN ? 'Note: The higher-degree 1W count cannot be subdivided into valid sub-waves on this timeframe; its labels are therefore not placed over this timeframe\'s own count in the chart.' : 'Hinweis: Die übergeordnete 1W-Zählung lässt sich auf diesem Zeitrahmen nicht regelgerecht in Teilwellen zerlegen; ihre Labels werden deshalb im Chartbereich nicht über die eigene Zählung gelegt.'));
      res.ctxMap = ctxMap ? ctxMap.filter(Boolean) : null;
      res.ctxTop = !!top.ctx; res.ctxHide = ctxConflict;
      res.ratiosLog = !!B.logR; res.ratios = B.ratios;
      res.harmonized = true;
    } catch (e) { if (root.console && root.TRADSEE_DEBUG) root.console.error(e); if (!res.harmonized) onlyMain(res); }
    return res;
  }

  W.harmonize = harmonize;
  W._h5 = { make, evaluate, evalDiag, mapPoint, mirror, upText };
})(typeof window !== 'undefined' ? window : globalThis);
