/* Chartsee – Neuigkeiten je Version (ab 1.43).
   Wird nach einem Update beim ersten Öffnen der App als Fenster gezeigt (app.js, showNews).
   PFLEGE: Bei jeder neuen Version oben einen Eintrag ergänzen – gleiche Nummer wie APP_VERSION (app.js) und versionName
   (app/build.gradle.kts). Typen: 'neu' (neue Funktion), 'fix' (Fehler behoben), 'info' (Änderung/Verbesserung).
   Jeder Punkt: [Typ, deutscher Text, englischer Text] (ab 1.54 zweisprachig; fehlt der englische, erscheint der deutsche).
   Texte für Nutzer formulieren (keine Dateinamen, keine Code-Begriffe). */
(function (root) {
  'use strict';
  root.ChartseeChangelog = [
    {
      v: '1.60', date: '16.12.2026', items: [
        ['neu', 'Märkte: Neben Binance-Spot enthält die Suche jetzt die Märkte von Binance Futures, Bybit, MEXC, Gate, KuCoin, Bitget, HTX, Kraken, Bitvavo, OKX, Coinbase und Crypto.com – z. B. Kaspa (KAS), das es bei Binance-Spot nicht gibt. Jede Zeile nennt die Börse, gleiche Paare mehrerer Börsen stehen untereinander.',
          'Markets: besides Binance spot, the search now contains the markets of Binance Futures, Bybit, MEXC, Gate, KuCoin, Bitget, HTX, Kraken, Bitvavo, OKX, Coinbase and Crypto.com – e.g. Kaspa (KAS), which is not on Binance spot. Each row names the exchange; the same pair on several exchanges is listed one below the other.'],
        ['neu', 'Märkte: zusätzlicher Filter nach Börse (Alle Börsen, Binance oder eine einzelne Börse) und Gegenwährung USD. Die Wahl bleibt gespeichert.',
          'Markets: additional filter by exchange (all exchanges, Binance or a single exchange) and quote currency USD. The choice is remembered.'],
        ['info', 'Kopfzeile und Kursdetails zeigen unter dem Markt die Börse, von der die Kurse stammen. Märkte anderer Börsen lassen sich wie gewohnt in die Watchlist legen.',
          'Header and price details show the exchange the prices come from below the market. Markets of other exchanges can be added to the watchlist as usual.'],
        ['info', 'Bei den weiteren Börsen wird der Live-Kurs alle 5 Sekunden abgefragt. HTX und Kraken liefern nur ihre jüngsten Kerzen (HTX bis 2000, Kraken 720), ältere lassen sich dort nicht nachladen. Bei Kraken bezieht sich die Tagesänderung auf 0 Uhr UTC.',
          'On the other exchanges the live price is refreshed every 5 seconds. HTX and Kraken only provide their most recent candles (HTX up to 2000, Kraken 720); older ones cannot be loaded there. On Kraken the daily change refers to 00:00 UTC.']
      ]
    },
    {
      v: '1.59', date: '10.12.2026', items: [
        ['neu', 'Elliott: Welle (iv) kann jetzt als erweiterte Korrektur (W)-(X)-(Y) gezählt werden, deren (X) über das Ende von (iii) hinausläuft. Ist der Anstieg zu (X) kein gültiger Fünfwellen-Impuls, wird diese Lesart zur Primärzählung mit Zielzone für Welle (v); die bisherige Zählung bleibt als Alternative.',
          'Elliott: wave (iv) can now be counted as an expanded correction (W)-(X)-(Y) whose (X) exceeds the end of (iii). If the rise into (X) is not a valid five-wave impulse, this reading becomes the primary count with a target zone for wave (v); the previous count remains as the alternative.']
      ]
    },
    {
      v: '1.58', date: '10.12.2026', items: [
        ['neu', 'Märkte: Sortierung nach Umsatz, „% ▲ Gewinner“ oder „% ▼ Verlierer“ über alle Binance-Märkte. Bei %-Sortierung zählen auch die Watchlist-Märkte mit, jede Zeile zeigt ihren Rang. Märkte ohne Umsatz stehen am Ende. Die Wahl bleibt gespeichert.',
          'Markets: sort by volume, "% ▲ Gainers" or "% ▼ Losers" across all Binance markets. When sorting by %, watchlist markets are included and each row shows its rank. Markets without volume are listed last. The choice is remembered.'],
        ['neu', 'Märkte: Filter nach Gegenwährung (Alle, USDT, USDC, FDUSD, EUR, BTC, ETH, BNB, TRY) für Liste, Suche und Rangliste.',
          'Markets: filter by quote currency (All, USDT, USDC, FDUSD, EUR, BTC, ETH, BNB, TRY) for list, search and ranking.'],
        ['neu', 'Kopfzeile: Antippen der Kursänderung öffnet ein Auswahlmenü: „24h“ oder „Heute“ (Änderung seit 0 Uhr Ortszeit). Das Menü zeigt beide Werte, die gewählte Basis steht im Kopf und bleibt gespeichert. Die Kopfzeile bleibt dabei so hoch wie bisher.',
          'Header: tapping the price change opens a menu: "24h" or "Today" (change since 00:00 local time). The menu shows both values; the selected basis is shown in the header and remembered. The header keeps its previous height.'],
        ['neu', 'Kursdetails: über „Kursdetails …“ im selben Menü eine Übersicht mit Kurs um 0 Uhr, Tageshoch/-tief und -spanne sowie Kurs vor 24 h, 24h-Hoch/-Tief und 24h-Umsatz.',
          'Price details: via "Price details …" in the same menu, an overview with price at 00:00, high/low and range of the day, plus price 24h ago, 24h high/low and 24h volume.']
      ]
    },
    {
      v: '1.57', date: '24.11.2026', items: [
        ['info', 'Elliott: Die Zählung vergleicht jetzt alle Lesarten der laufenden Welle über alle Wellengrade, wie bei einer manuellen Auswertung. Eine laufende, ausgedehnte Welle 3 wird erkannt: Statt „Welle (i) fertig“ zeigt die App z. B. (i), (ii) und darin (1), (2), (3), (4) der laufenden Welle (iii).',
          'Elliott: the count now compares all readings of the current wave across all wave degrees, as in a manual analysis. A running, extended wave 3 is recognised: instead of "wave (i) complete" the app shows e.g. (i), (ii) and inside them (1), (2), (3), (4) of the running wave (iii).'],
        ['neu', 'Elliott: Bei ausgedehnter Welle 3 führt der Pfad über das Ende von Teilwelle (5) = Ende von (iii), dann Welle (iv) und (v) bis in die übergeordnete Zielzone. Dazu die Rücklaufzone 23,6 / 38,2 / 50 % für Welle (4).',
          'Elliott: with an extended wave 3, the path runs via the end of sub-wave (5) = end of (iii), then waves (iv) and (v) into the higher-degree target zone. Plus the 23.6 / 38.2 / 50 % retracement zone for wave (4).'],
        ['info', 'Elliott: Die Prognose setzt die gezählten Wellen farblich fort: durchgezogen in der Farbe des jeweiligen Wellengrades (z. B. gelb (5), danach blau (iv) und (v)), mit Pfeil am Ende. Die Alternative bleibt gestrichelt und ist beschriftet. Am Ende einer Welle mehrerer Grade stehen beide Labels, z. B. „(5) (iii)“ oder „(v) [v]“.',
          'Elliott: the forecast continues the counted waves in colour: solid in the colour of each wave degree (e.g. yellow (5), then blue (iv) and (v)), with an arrow at the end. The alternative stays dashed and is labelled. Where a wave of several degrees ends, both labels are shown, e.g. "(5) (iii)" or "(v) [v]".'],
        ['info', 'Elliott: Volumen fließt in die Zählung ein: Liegt das Volumenhoch im letzten Schwung einer angeblich fertigen Welle 3, ist dieser Schwung eher die Teilwelle 3 – die Welle läuft dann noch. Eine Lesart, die die laufende Welle weit vor dem 1W-Ziel für fertig erklärt, wird abgewertet.',
          'Elliott: volume is now part of the count: if the volume peak lies in the last swing of a supposedly completed wave 3, that swing is more likely sub-wave 3 – the wave is then still running. A reading that declares the current wave complete far before the 1W target is downgraded.'],
        ['fix', 'Elliott: In Aufwärtszählungen stand im Alternativ-Text teils ein falscher Kurs (z. B. „Welle (ii) bereits bei 518,36 abgeschlossen“ bei einem Kurs um 70).',
          'Elliott: in upward counts the alternative text sometimes showed a wrong price (e.g. "wave (ii) already complete at 518.36" with a price around 70).']
      ]
    },
    {
      v: '1.56', date: '20.11.2026', items: [
        ['fix', 'Elliott: Bereits gezählte Wellen verschwinden nicht mehr, nur weil eine neue Kerze dazukommt. Die Empfindlichkeit je Wellengrad wird je Markt und Zeitrahmen gemerkt und nur bei einer deutlichen Änderung neu eingestellt. Vorher konnte z. B. bei SOL 1T die Unterteilung (i)/(ii) des Rückgangs nach einigen Tagen wegfallen und der ganze Rückgang stand wieder als (i) da.',
          'Elliott: waves that were already counted no longer disappear just because a new candle is added. The sensitivity per wave degree is remembered per market and timeframe and only readjusted after a clear change. Previously, e.g. on SOL 1D, the subdivision (i)/(ii) of a decline could vanish after a few days and the whole decline was shown as (i) again.'],
        ['info', 'Elliott: Die Analyse nutzt jetzt bis zu 3000 Kerzen statt 1000. Ältere Kerzen werden nach dem Öffnen im Hintergrund nachgeladen; die Zählung wird danach einmal aktualisiert.',
          'Elliott: the analysis now uses up to 3000 candles instead of 1000. Older candles are loaded in the background after opening; the count is then updated once.']
      ]
    },
    {
      v: '1.55', date: '19.11.2026', items: [
        ['fix', 'Elliott: Nach einer abgeschlossenen Struktur zeigte die Gegenbewegung weiter die Zielzone 38,2–61,8 % und einen Pfeil vom alten Wellenende aus, auch wenn der Kurs diese Zone längst hinter sich gelassen hatte (z. B. XRP 1W: Ziel 1,46–2,30 bei Kurs 0,98). Jetzt läuft der Pfad über das bisherige Extrem und den aktuellen Kurs, Ziel ist die nächste Fibonacci-Marke dahinter (78,6 / 88,6 / 100 %), und der Stand nennt den bisherigen Rücklauf.',
          'Elliott: after a completed structure, the counter-move still showed the 38.2–61.8% target zone and an arrow from the old wave end, even when the price had long left that zone behind (e.g. XRP 1W: target 1.46–2.30 at a price of 0.98). Now the path runs through the extreme so far and the current price, the target is the next Fibonacci level beyond it (78.6 / 88.6 / 100%), and the status states the retracement so far.'],
        ['fix', 'Elliott: Die Alternative „Bewegung setzt sich fort“ beginnt in diesem Fall am aktuellen Kurs statt am alten Wellenende.',
          'Elliott: in this case the alternative "move continues" starts at the current price instead of the old wave end.'],
        ['fix', 'Übergeordnete 1W-Zählung: Ein Wendepunkt der letzten zwei Wochen gilt nicht mehr als abgeschlossenes Wellenende. Vorher wurde z. B. ein Tief von letzter Woche nach kleiner Erholung schon als Ende von Welle [iv] gezählt.',
          'Higher-degree 1W count: a pivot from the last two weeks no longer counts as a completed wave end. Previously, e.g., last week\'s low was already counted as the end of wave [iv] after a small recovery.'],
        ['info', 'KI-Prompt: Ist die Liste der Wellen je Grad gekürzt, steht dort jetzt „…“ mit der Zahl der ausgelassenen Punkte.',
          'AI prompt: if the list of waves per degree is shortened, it now shows "…" with the number of omitted points.']
      ]
    },
    {
      v: '1.54', date: '15.11.2026', items: [
        ['neu', 'Sprache wählbar: Deutsch oder Englisch. Die Auswahl steht oben im Neuigkeiten-Fenster und unter Info. Die ganze App wechselt die Sprache – Menüs, Hinweise, Elliott- und Musteranalyse, Beschriftungen im Chart, Neuigkeiten und der KI-Prompt. Beim ersten Start gilt die Sprache des Geräts.',
          'Language selection: German or English. The choice is at the top of the What\'s new window and under Info. The whole app switches language – menus, notes, Elliott and pattern analysis, labels in the chart, what\'s new and the AI prompt. On first launch the device language is used.'],
        ['info', 'In Englisch werden Zahlen mit Dezimalpunkt und Datumsangaben im englischen Format angezeigt.',
          'In English, numbers are shown with a decimal point and dates in English format.']
      ]
    },
    {
      v: '1.53', date: '14.11.2026', items: [
        ['info', 'Impressum: Link zur WhatsApp Chartsee Community ergänzt. Er lässt sich antippen.',
          'Legal notice: link to the WhatsApp Chartsee Community added. It can be tapped.']
      ]
    },
    {
      v: '1.52', date: '14.11.2026', items: [
        ['info', 'Kursalarme entfernt: Die Glocke oben rechts, das Fenster „Kursalarme“, die Alarmlinien im Chart und die Hintergrundprüfung mit der Android-Meldung „Kursalarm aktiv“ gibt es nicht mehr. Die App fragt keine Benachrichtigungs-Erlaubnis mehr ab und läuft nicht mehr im Hintergrund.',
          'Price alerts removed: the bell at the top right, the "Price alerts" window, the alert lines in the chart and the background check with the Android notification "Price alert active" no longer exist. The app no longer asks for notification permission and no longer runs in the background.'],
        ['fix', 'Heikin Ashi: Das Fenster zum Kursschild zeigte als Kurs und Eröffnung die geglätteten Heikin-Ashi-Werte statt der echten Kurse.',
          'Heikin Ashi: the price tag window showed the smoothed Heikin Ashi values instead of the real prices as price and open.']
      ]
    },
    {
      v: '1.50', date: '14.11.2026', items: [
        ['neu', 'Gleitende Durchschnitte: Bis zu 10 Linien gleichzeitig, jede frei wählbar als SMA, EMA, WMA (gewichtet) oder HMA (Hull). Unter „Indikatoren“ mit „+ Durchschnitt hinzufügen“ anlegen, über das Zahnrad einstellen oder entfernen. Bisherige Einstellungen für SMA, EMA und Bollinger bleiben erhalten.',
          'Moving averages: up to 10 lines at once, each freely selectable as SMA, EMA, WMA (weighted) or HMA (Hull). Add them under "Indicators" with "+ Add moving average", adjust or remove them via the gear. Previous settings for SMA, EMA and Bollinger are kept.'],
        ['neu', 'Indikatoren einstellbar: Periode jetzt von 2 bis 1000 (vorher bis 200). Kursquelle wählbar (Schluss, Eröffnung, Hoch, Tief, HL2, HLC3, OHLC4) für Durchschnitte, Bollinger-Bänder, RSI und MACD. Farbe für Durchschnitte, Bollinger-Bänder, VWAP, RSI und ATR; Linienstärke für Durchschnitte und VWAP.',
          'Adjustable indicators: period now from 2 to 1000 (previously up to 200). Selectable price source (close, open, high, low, HL2, HLC3, OHLC4) for moving averages, Bollinger Bands, RSI and MACD. Color for moving averages, Bollinger Bands, VWAP, RSI and ATR; line width for moving averages and VWAP.'],
        ['neu', 'MACD: Schnell, Langsam und Signal sind einstellbar (vorher fest 12 / 26 / 9). Bollinger-Bänder: Faktor σ einstellbar von 0,1 bis 10 (vorher fest 2).',
          'MACD: fast, slow and signal are adjustable (previously fixed at 12 / 26 / 9). Bollinger Bands: factor σ adjustable from 0.1 to 10 (previously fixed at 2).'],
        ['neu', 'Neue Indikatoren: VWAP (Neustart automatisch, täglich, wöchentlich, monatlich oder jährlich), Ichimoku (Tenkan, Kijun, Wolke, Chikou), Stochastik und ATR, die letzten beiden in eigenen Fenstern. Die Fenster unter dem Chart sind jetzt beschriftet.',
          'New indicators: VWAP (reset automatic, daily, weekly, monthly or yearly), Ichimoku (Tenkan, Kijun, cloud, Chikou), Stochastic and ATR, the last two in separate panes. The panes below the chart are now labeled.'],
        ['neu', 'Logarithmische Preisskala: Schalter unter „Chart-Typ“. Gleiche Abstände auf der Skala bedeuten dann gleiche prozentuale Änderung. Zeichnungen, Elliott-Wellen und Chartmuster werden passend dargestellt.',
          'Logarithmic price scale: switch under "Chart type". Equal distances on the scale then mean equal percentage change. Drawings, Elliott Waves and chart patterns are displayed accordingly.'],
        ['neu', 'Kursalarme: Glocke oben rechts. Marke eingeben oder per Prozent-Knopf vom aktuellen Kurs ableiten. Beim Erreichen der Marke kommen Ton, Vibration und ein Fenster. Aktive Alarme des angezeigten Marktes erscheinen als orange gepunktete Linie mit Preisschild. Alarme werden nur geprüft, solange die App geöffnet ist.',
          'Price alerts: bell at the top right. Enter a level or derive it from the current price with the percent button. When the level is reached, a sound, vibration and a window appear. Active alerts of the displayed market appear as an orange dotted line with a price tag. Alerts are only checked while the app is open.'],
        ['neu', 'Ausweich-Datenquelle: Ist Binance nicht erreichbar, lädt die App die Kerzen von Bybit oder OKX und aktualisiert den Kurs alle 5 Sekunden. Ein Hinweis im Chart nennt die Quelle; Antippen versucht es wieder mit Binance. Watchlist, Marktsuche und 24h-Änderung gibt es weiterhin nur mit Binance.',
          'Fallback data source: if Binance is not reachable, the app loads the candles from Bybit or OKX and updates the price every 5 seconds. A note in the chart names the source; tapping it tries Binance again. Watchlist, market search and 24h change are still only available with Binance.'],
        ['info', 'Automatische Preisskala: Linien im Kursfenster (Durchschnitte, VWAP, Ichimoku) zählen jetzt mit, damit sie nicht außerhalb des Bildes liegen. Abschaltbar unter „Indikatoren“ ganz unten.',
          'Automatic price scale: lines in the price pane (moving averages, VWAP, Ichimoku) now count too, so that they do not lie outside the view. Can be turned off at the very bottom of "Indicators".']
      ]
    },
    {
      v: '1.49', date: '10.11.2026', items: [
        ['neu', 'Elliott: Weitere Alternative „Trendwende“. Ist ein Rückgang schon als vollständige Struktur lesbar (dritte Welle mindestens 0,95 × die erste, oder Welle 5 unter dem Ende von Welle 3), zeigt die App zusätzlich einen gepunkteten Pfad mit Bestätigungsmarke „Wende ab …“. Vorher gab es in dieser Lage nur „Gegenbewegung, danach wieder abwärts“.',
          'Elliott: further alternative "Trend reversal". If a decline can already be read as a complete structure (third wave at least 0.95 × the first, or wave 5 below the end of wave 3), the app additionally shows a dotted path with the confirmation level "Reversal above …". Previously there was only "counter-move, then down again" in this situation.'],
        ['neu', 'Elliott: Die Karte „Alternative“ nennt jetzt die Marken, ab denen die Alternative entfällt oder ihre Zone als erreicht gilt, und weist darauf hin, wenn die Zone mit jedem neuen Tief bzw. Hoch mitwandert.',
          'Elliott: the "Alternative" card now names the levels from which the alternative becomes void or its zone counts as reached, and points out when the zone moves along with every new low or high.'],
        ['fix', 'Elliott: Der gestrichelte Alternativpfad endet jetzt wie der Primärpfad in der Zielzone der Wochenzählung. Vorher endete er am Teilziel des Zeitrahmens.',
          'Elliott: the dashed alternative path now ends in the target zone of the weekly count, like the primary path. Previously it ended at the partial target of the timeframe.'],
        ['neu', 'Elliott: Zeitprüfung für A-B-C. Dauert Welle B weniger als ein Viertel so lange wie Welle A, wird die Lesart A-B-C abgewertet; ein Impuls kann dann Vorrang bekommen. Die Dauer steht bei den Proportionen.',
          'Elliott: time check for A-B-C. If wave B lasts less than a quarter as long as wave A, the A-B-C reading is downgraded; an impulse can then take precedence. The duration is listed with the proportions.'],
        ['fix', 'Elliott: Für Welle B einer Korrektur gilt überall dieselbe Regel (ideal 50 bis 79 % von A). Vorher bewertete die Abwärtstrend-Analyse B anders als die verschachtelte Zählung; die Regeltexte sind angeglichen.',
          'Elliott: the same rule now applies everywhere to wave B of a correction (ideally 50 to 79 % of A). Previously the downtrend analysis scored B differently from the nested count; the rule texts have been aligned.'],
        ['info', 'Elliott: Die Regel-Passung nennt jetzt Grad und Zeitrahmen, auf die sie sich bezieht. Die Wochenzählung hat ihre eigene Passung.',
          'Elliott: the rule fit now names the degree and timeframe it refers to. The weekly count has its own fit.'],
        ['info', 'Elliott: Rücklaufmarken sind als „logarithmisch“ gekennzeichnet, wenn sie prozentual gerechnet sind (ab einer Verdopplung). Die Erklärung nennt zum Vergleich die lineare 61,8-%-Marke.',
          'Elliott: retracement levels are marked as "logarithmic" when they are calculated as percentages (from a doubling). The explanation names the linear 61.8 % level for comparison.']
      ]
    },
    {
      v: '1.48', date: '07.11.2026', items: [
        ['neu', 'Beschriftung „1W-Grenze“ im Chart antippen: Ein Infofenster erklärt, was die gepunktete Grenzlinie der Wochenzählung bedeutet, aus welcher Elliott-Regel sie stammt und was passiert, wenn der Kurs sie überschreitet.',
          'Tap the "1W limit" label in the chart: an info window explains what the dotted limit line of the weekly count means, which Elliott rule it comes from and what happens if the price crosses it.']
      ]
    },
    {
      v: '1.47', date: '07.11.2026', items: [
        ['fix', 'Elliott: Korrekturen werden nach Typ geprüft (Zickzack, Flat, Expanded Flat, Running Flat). Bei einem Zickzack darf Welle B den Start von Welle A nicht mehr überschreiten; bei einem Flat muss B mindestens 90 % von A korrigieren.',
          'Elliott: corrections are checked by type (zigzag, flat, expanded flat, running flat). In a zigzag, wave B may no longer exceed the start of wave A; in a flat, B must retrace at least 90 % of A.'],
        ['fix', 'Elliott: Expanded Flats mit Welle B bei 123,6 bis 138,2 % von A (auch bis 161,8 %) werden nicht mehr verworfen. Vorher endete die Prüfung bei 130 %.',
          'Elliott: expanded flats with wave B at 123.6 to 138.2 % of A (also up to 161.8 %) are no longer discarded. Previously the check ended at 130 %.'],
        ['fix', 'Elliott: Ein Running Flat (B über dem Start von A, C endet vor dem Ende von A) wird erkannt; reguläre und expandierte Flats verlangen, dass C über das Ende von A hinausläuft.',
          'Elliott: a running flat (B beyond the start of A, C ends before the end of A) is detected; regular and expanded flats require C to run beyond the end of A.'],
        ['neu', 'Elliott: Diagonalen (kontrahierend oder expandierend) werden auf allen Zeitrahmen erkannt. Bei ihnen darf Welle 4 in den Bereich von Welle 1 laufen. Die Ungültigkeitsmarke liegt dann am Start von Welle 3.',
          'Elliott: diagonals (contracting or expanding) are detected on all timeframes. In them, wave 4 may run into the range of wave 1. The invalidation level then lies at the start of wave 3.']
      ]
    },
    {
      v: '1.46', date: '06.11.2026', items: [
        ['neu', 'Preisschilder an der Skala antippen: Ein Tipp auf ein farbiges Schild rechts öffnet ein Infofenster, das erklärt, woher der Preis stammt – Ungültigkeitsmarke der Elliott-Zählung (mit Regel und Wendepunkt), Schlüsselmarke (mit den früheren Hochs bzw. Tiefs, aus denen sie gebildet ist), Ziel der Wochenzählung (mit allen Fibonacci-Marken der Zielzone) oder eigene Linie.',
          'Tap price tags on the scale: tapping a colored tag on the right opens an info window that explains where the price comes from – invalidation level of the Elliott count (with rule and pivot), key level (with the earlier highs or lows it is formed from), target of the weekly count (with all Fibonacci levels of the target zone) or a custom line.'],
        ['info', 'Ziehen auf der Skala zoomt weiterhin; als Antippen gilt nur ein Tipp ohne deutliche Bewegung.',
          'Dragging on the scale still zooms; only a tap without noticeable movement counts as tapping.']
      ]
    },
    {
      v: '1.45', date: '06.11.2026', items: [
        ['fix', 'Elliott: Das projizierte Ende einer laufenden Gegenbewegung (z. B. Welle (ii)) lag teils unter dem Hoch, das sie schon erreicht hatte. Es liegt jetzt immer jenseits des bisherigen Extrems; der Pfad folgt dem tatsächlichen Verlauf.',
          'Elliott: the projected end of a running counter-move (e.g. wave (ii)) sometimes lay below the high it had already reached. It now always lies beyond the previous extreme; the path follows the actual price action.'],
        ['fix', 'Elliott: Das Ziel der folgenden Welle (z. B. (iii)) wird vom korrigierten Ende der Gegenbewegung aus berechnet. Vorher stammte es aus einem überholten Wendepunkt und lag zu tief.',
          'Elliott: the target of the following wave (e.g. (iii)) is calculated from the corrected end of the counter-move. Previously it came from an outdated pivot and was too low.'],
        ['fix', 'Elliott: Der Wendepfeil nach dem Ziel von Welle 3 zeigt Welle 4 (38,2 % von Welle 3) und bleibt außerhalb des Bereichs von Welle 1. Vorher reichte er regelwidrig bis in Welle 1.',
          'Elliott: the reversal arrow after the target of wave 3 shows wave 4 (38.2 % of wave 3) and stays outside the range of wave 1. Previously it reached into wave 1, against the rules.'],
        ['fix', 'Elliott: Ein Teilziel kann nicht mehr jenseits des Ziels der übergeordneten Wochenzählung liegen. Solche Marken entfallen; das Ziel ist dann die 1W-Zielzone, mit Hinweis im Text.',
          'Elliott: a partial target can no longer lie beyond the target of the higher-degree weekly count. Such levels are dropped; the target is then the 1W target zone, with a note in the text.'],
        ['fix', 'Elliott: Ziele einer laufenden Welle liegen immer jenseits des Extrems, das sie schon erreicht hat.',
          'Elliott: targets of a running wave always lie beyond the extreme it has already reached.'],
        ['fix', 'Elliott: Eine laufende Welle 2, die schon mehr als 95 % zurückgelaufen ist, wird nicht mehr als gültig gezählt (ab 88,6 % abgewertet).',
          'Elliott: a running wave 2 that has already retraced more than 95 % is no longer counted as valid (downgraded from 88.6 %).'],
        ['neu', 'Elliott: Neue Alternative, wenn die Gegenbewegung ihre übliche Zone überschritten hat: „Welle (ii) bereits abgeschlossen, Welle (iii) läuft“ mit eigener Zielzone.',
          'Elliott: new alternative when the counter-move has exceeded its usual zone: "wave (ii) already complete, wave (iii) running" with its own target zone.'],
        ['info', 'Die Kursänderung oben ist als „24h“ gekennzeichnet (die Kerzen-Legende zeigt die Änderung zum Vortag). Die Zeitachse zeigt das Jahr als „Okt \'26“. Der KI-Export nennt die Schlüsselmarken und die neuen Regeln.',
          'The price change at the top is marked as "24h" (the candle legend shows the change from the previous day). The time axis shows the year as "Oct \'26". The AI export names the key levels and the new rules.']
      ]
    },
    {
      v: '1.44', date: '06.11.2026', items: [
        ['neu', 'Kursschild antippen: Ein Tipp auf das farbige Preisschild rechts an der Skala öffnet ein Infofenster. Es erklärt den letzten Kurs, den rückwärts laufenden Countdown bis zum Schließen der Kerze und die Farbe des Schilds und zeigt Eröffnung, Beginn, Schlusszeit und Restzeit der laufenden Kerze live an.',
          'Tap the price tag: tapping the colored price tag on the right of the scale opens an info window. It explains the last price, the countdown until the candle closes and the color of the tag, and shows the open, start, closing time and remaining time of the current candle live.']
      ]
    },
    {
      v: '1.43', date: '05.11.2026', items: [
        ['neu', 'Neuigkeiten-Fenster: Nach jedem Update erscheint beim ersten Öffnen eine Übersicht, was neu ist und was behoben wurde. Jederzeit wieder aufrufbar über Info → „Neuigkeiten“.',
          'What\'s new window: after every update, an overview of what is new and what has been fixed appears on first opening. It can be opened again at any time via Info → "What\'s new".']
      ]
    },
    {
      v: '1.42', date: '05.11.2026', items: [
        ['fix', 'Elliott 1W: Abwärts- und Aufwärtszählung standen gleichzeitig im Chart, beide mit einem Ziel für Welle [v] – eines unten, eines oben. Jetzt zeigt der Chart nur noch eine Wochenzählung.',
          'Elliott 1W: the downward and upward counts were in the chart at the same time, both with a target for wave [v] – one below, one above. Now the chart shows only one weekly count.'],
        ['info', 'Gezeigt wird die Abwärtszählung, wenn die Wellen des Zeitrahmens ihre Teilwellen sind oder ihr Ziel das Ziel des Primärszenarios ist; sonst die Zählung mit der höheren Passung.',
          'The downward count is shown if the waves of the timeframe are its sub-waves or its target is the target of the primary scenario; otherwise the count with the higher fit.'],
        ['info', 'Die andere Zählung steht weiter im Elliott-Fenster, gekennzeichnet als „Gegenszenario, im Chart ausgeblendet“. Text- und KI-Export nennen, welche Zählung gezeigt wird und warum.',
          'The other count is still listed in the Elliott window, marked as "counter-scenario, hidden in the chart". The text and AI export name which count is shown and why.']
      ]
    },
    {
      v: '1.41', date: '05.11.2026', items: [
        ['fix', 'Die Beschriftungen der Rücklaufmarken 78,6 / 61,8 / 50 % lagen bei dicht beieinander liegenden Kursen übereinander. Sie stehen jetzt untereinander und sind lesbar.',
          'The labels of the retracement levels 78.6 / 61.8 / 50 % overlapped when prices were close together. They are now stacked and readable.'],
        ['fix', 'Wellenmarken (z. B. [v]) verdecken die Texte der Zielzone nicht mehr.',
          'Wave labels (e.g. [v]) no longer cover the texts of the target zone.'],
        ['fix', 'Der Zieltext der 1W-Zählung wurde am rechten Rand abgeschnitten.',
          'The target text of the 1W count was cut off at the right edge.'],
        ['fix', 'Die Preisachse zeigte „-0“ bzw. negative Kurse.',
          'The price axis showed "-0" or negative prices.']
      ]
    },
    {
      v: '1.40', date: '05.11.2026', items: [
        ['neu', 'Marktsuche: alle handelbaren Binance-Spot-Märkte statt einer festen Auswahl, sortiert nach Treffer und 24h-Umsatz.',
          'Market search: all tradable Binance spot markets instead of a fixed selection, sorted by match and 24h volume.'],
        ['info', 'Preise und 24h-Änderung in der Marktliste laufen live mit, solange die Liste offen ist.',
          'Prices and 24h change in the market list update live while the list is open.']
      ]
    },
    {
      v: '1.39', items: [
        ['fix', 'Elliott 1W: Ein einzelner extremer Crash-Docht (z. B. 10.10.2025) verhinderte die Zählung ab dem Allzeithoch. Solche Dochte zählen nicht mehr als Wendepunkt.',
          'Elliott 1W: a single extreme crash wick (e.g. 10 Oct 2025) prevented the count from the all-time high. Such wicks no longer count as pivots.']
      ]
    },
    {
      v: '1.38', items: [
        ['neu', 'Knopf „Text“: freier Text im Chart und Beschriftung von Linien, Zonen und Fibonacci.',
          '"Text" button: free text in the chart and labels for lines, zones and Fibonacci.']
      ]
    },
    {
      v: '1.37', items: [
        ['neu', 'Daten sichern und laden (Info-Knopf): Favoriten, Zeichnungen und Einstellungen als Datei sichern, wiederherstellen oder automatisch sichern.',
          'Back up and load data (Info button): save favorites, drawings and settings to a file, restore them or back them up automatically.']
      ]
    }
  ];
})(window);
