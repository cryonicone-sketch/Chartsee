/* Chartsee – Sprache Deutsch / Englisch (ab 1.54).
   Wird als erstes Skript geladen. Stellt global bereit:
     LANG  'de' oder 'en'          EN   true bei Englisch          LOC  Gebietsschema für Zahlen und Datum
     setLang(l)  Sprache speichern (die App lädt danach neu, siehe app.js wireLang)
   Gespeichert unter localStorage „chartsee.lang“ – bewusst ohne „tradsee.“-Präfix, damit die Sprache nicht in der
   Datensicherung landet. Ohne gespeicherte Wahl gilt die Gerätesprache (Deutsch → de, sonst en).
   Texte im Code: (EN ? 'englisch' : 'deutsch'). Feste Texte aus index.html werden hier unten übersetzt. */
(function (root) {
  'use strict';
  var KEY = 'chartsee.lang', l = null;
  try { l = root.localStorage.getItem(KEY); } catch (e) { }
  if (l !== 'de' && l !== 'en') {
    var n = String((root.navigator && (root.navigator.language || (root.navigator.languages || [])[0])) || 'de').toLowerCase();
    l = n.indexOf('de') === 0 ? 'de' : 'en';
  }
  root.LANG = l;
  root.EN = l === 'en';
  root.LOC = root.EN ? 'en-GB' : 'de-DE';
  // Android-Teil (Meldungen der Dateiauswahl) auf dieselbe Sprache setzen
  function toNative(x) { try { if (root.TradseeNative && root.TradseeNative.setLang) root.TradseeNative.setLang(x); } catch (e) { } }
  root.setLang = function (x) {
    if (x !== 'de' && x !== 'en') return;
    try { root.localStorage.setItem(KEY, x); } catch (e) { }
    toNative(x);
  };
  toNative(l);
  var doc = root.document;
  if (!doc) return;
  doc.documentElement.lang = l;
  if (!root.EN) return;

  /* Feste Texte der Oberfläche (index.html) */
  var ARIA = {
    'sym-btn': 'Choose market', 'quote': 'Price details', 'info-btn': 'Info', 'type-btn': 'Chart type', 'ind-btn': 'Indicators', 'to-now': 'Go to current price',
    'text-btn': 'Text and labels', 'ew-btn': 'Elliott Waves', 'pat-btn': 'Chart patterns', 'magnet': 'Magnet', 'trash': 'Delete'
  };
  Object.keys(ARIA).forEach(function (id) { var e = doc.getElementById(id); if (e) e.setAttribute('aria-label', ARIA[id]); });
  var TOOL = { '': ['Cursor', 'Cursor'], trend: ['Trend line', 'Trend'], hline: ['Horizontal line', 'Line'], fib: ['Fibonacci', 'Fib'], rect: ['Rectangle', 'Zone'], text: ['Text and labels', 'Text'] };
  var tools = doc.querySelectorAll('#tools .tool[data-tool]');
  for (var i = 0; i < tools.length; i++) {
    var t = TOOL[tools[i].getAttribute('data-tool')];
    if (!t) continue;
    tools[i].setAttribute('aria-label', t[0]);
    var sp = tools[i].querySelector('span'); if (sp) sp.textContent = t[1];
  }
  var LBL = { 'ew-btn': 'Waves', 'pat-btn': 'Patterns', 'magnet': 'Magnet', 'trash': 'Delete' };
  Object.keys(LBL).forEach(function (id) { var e = doc.getElementById(id), sp = e && e.querySelector('span'); if (sp) sp.textContent = LBL[id]; });
})(window);
