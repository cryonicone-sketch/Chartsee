# Chartsee

Unabhängige Chart-App für Android mit eigener Chart-Engine (Canvas, keine Fremdbibliotheken).
Kurse: öffentliche Binance-Daten (Krypto), ohne API-Key; Ausweichquellen Bybit und OKX.

## Funktionen

- Chart-Typen: Kerzen, Balken, Linie, Fläche, Heikin Ashi
- Zeitrahmen: 1m, 5m, 15m, 1h, 4h, 1T, 1W, Live-Kurse per WebSocket, älteres Laden beim Zurückscrollen
- Indikatoren (Knopf „Indikatoren“, Zahnrad = Einstellungen):
  - Gleitende Durchschnitte: bis zu 10 Linien, je SMA, EMA, WMA (gewichtet) oder HMA (Hull); Periode 2–1000, Kursquelle (Schluss, Eröffnung, Hoch, Tief, HL2, HLC3, OHLC4), Farbe, Linienstärke
  - Bollinger-Bänder (Periode, Faktor σ, Quelle, Farbe), VWAP (Neustart automatisch/täglich/wöchentlich/monatlich/jährlich, UTC), Ichimoku (Tenkan/Kijun/Senkou B), Volumen
  - Eigene Fenster: RSI (Periode, Quelle, Farbe), MACD (Schnell/Langsam/Signal, Quelle), Stochastik (%K, Glättung, %D), ATR (Periode, Farbe)
  - Automatische Preisskala bezieht die Linien im Kursfenster ein (abschaltbar)
- Logarithmische Preisskala (Schalter unter „Chart-Typ“)
- Ausweich-Datenquelle: Ist Binance nicht erreichbar, kommen die Kerzen von Bybit, danach OKX (Kursaktualisierung alle 5 s per Abfrage); Hinweis im Chart. Watchlist, Marktsuche und 24h-Änderung nur mit Binance
- Zeichenwerkzeuge: Trendlinie, waagerechte Linie, Fibonacci-Retracement, Zone (Rechteck), mit Magnet-Modus, Verschieben der Endpunkte und Löschen
- **Automatische Elliott-Wellen-Analyse v2** (Knopf „Wellen“): alle Zeitrahmen 1m, 5m, 15m, 1h, **4h**, 1T und 1W, jeweils mit eigenen Kursdaten
  - **Vier verschachtelte Wellengrade** mit eigenen Farben: 1-2-3 (grau), i-ii-iii (pink), (1)-(2)-(3) (gelb), (i)-(ii)-(iii) (cyan); jeder Grad einzeln ein-/ausblendbar. Die Wendepunkte der groben Grade sind Teilmenge der feinen.
  - erkennt Impulse (1-5), Korrekturen A-B-C, W-X-Y und Dreiecke; die Zählung wird auch rückwärts über die Historie fortgeführt
  - **Primärszenario** mit Wellenpfad, Pfeil zur **Fibonacci-Zielzone** (Konfluenz mehrerer Marken, z. B. 100 % / 123,6 % / 161,8 %), Wendepfeil nach Erreichen der Zone und Invalidierungsmarke
  - **Alternativszenario** (gestrichelt): Gegenbewegung bis zur Regelanlaufzone (50 / 61,8 / 78,6 % der letzten Welle) als Box
  - **Schlüsselmarken** (Pivot-Cluster) als Linien mit Preisschild an der Achse, **Kanal** der letzten Schwankungen mit Status (intakt / nach unten bzw. oben aufgelöst)
  - Karte mit Stand, Regel-Passung, Zielzone, Invalidierung, Alternative und automatisch erzeugtem Analysetext (reiner Sachstand)
  - Umschalter Beide / Primär / Alternativ; **Wellen-Empfindlichkeit** (Auto / Fein / Normal / Grob / Sehr grob / eigener Wert; 3 = Auto) skaliert alle Grade
  - **Automatische Schwellen auf allen Zeitrahmen (1m bis 1W)**: Die ATR-Schwelle jedes Wellengrads wird nicht mehr fest vorgegeben, sondern je Zeitrahmen und Kursreihe kalibriert (Ziel-Schwingungsdichte je Grad, Rauschgrenze je Zeitrahmen, Mindestabstand 1,45 zwischen den Graden, Quantisierung gegen Flackern). Typische Werte (× ATR, fein → grob): 1m 3,0 / 4,4 / 6,5 / 9,4 · 1h 2,1 / 3,4 / 4,9 / 7,3 · 1W 2,0 / 3,0 / 4,4 / 6,5. Die verwendeten Werte stehen im KI-Prompt
  - **Abwärtstrend-Analyse** (Datei `waves3.js`): Sobald nach einem Hoch ein nennenswerter Rückgang läuft (mind. 5 × ATR bzw. 4 %, und noch nicht zu mehr als 78,6 % aufgeholt), wird dieser Rückgang eigens gezählt
    - das höchste Hoch der letzten Wendepunkte gilt als Beginn; der Rückgang wird auf dem Wellengrad gezählt, auf dem eine regelgerechte Struktur vorliegt: Abwärtsimpuls 1-5, Korrektur A-B-C, W-X-Y oder erste Abwärtswelle. Die Beschriftung läuft lückenlos von der Aufwärtszählung ((i)…(v)) in den Rückgang ((a)-(b)-(c) bzw. (1)…(5)); die Rückgangs-Labels sind rot hinterlegt
    - zeigt, ob die laufende Welle noch läuft oder die Gegenbewegung schon begonnen hat; eine zu kurze Welle C (< 0,95 × A) gilt bei kleiner Gegenbewegung als noch nicht abgeschlossen
    - **Zielzone** als Konfluenz aus den Projektionen der laufenden Welle (z. B. C = 100 % / 161,8 % von A, Welle 3 bzw. 5 des Impulses) und den **Rücklaufmarken 38,2 / 50 / 61,8 / 78,6 %** der vorherigen Aufwärtsbewegung (z. B. „Korr 61,8 %“); Wendepfeil nach Erreichen der Zone
    - ist die Struktur vollständig (Welle 5 bzw. C), wird die Erholungszone (38,2 – 61,8 % des Rückgangs) als Primärszenario gezeigt, als Alternative die Fortsetzung des Rückgangs
    - Karte: Rückgang vom Hoch in %, Zählung mit Kursen, Proportionen, Rücklaufmarken, Invalidierung (über dem Hoch bzw. über Welle 1/4) und zweitbeste Zählung; der KI-Prompt enthält die gleichen Angaben
  - **KI-Prompt** („Mit KI besprechen“) enthält Zählung je Grad, Szenarien, Zielzone und Regeln
  - Elliott-Zählungen sind subjektiv und keine Prognose
- **Automatische Chartmustererkennung** (Knopf „Muster“): läuft auf **allen Zeitrahmen von 1m bis 1W** mit denselben, an die Schwankung (ATR) angepassten Regeln, mehrstufig von feinen bis groben Strukturen
  - erkennt Doppel-/Dreifach-Top und -Boden, Kopf-Schulter und inverse Kopf-Schulter, auf-/absteigende und symmetrische Dreiecke, steigende/fallende Keile, Auf-/Abwärtskanäle, Rechtecke sowie Flaggen und Wimpel
  - zeigt im Chart Wendepunkte, Nacken- bzw. Trendlinien, eingefärbte Musterfläche, Status (Entsteht / Ausgebrochen / Ziel erreicht / Gescheitert), Passung in Prozent und nach bestätigtem Ausbruch das Kursziel
  - **Alle Zeitrahmen**: eine Übersicht scannt 1m, 5m, 15m, 1h, 4h, 1T und 1W auf einmal; Antippen eines Zeitrahmens springt dorthin. Der Muster-Modus bleibt beim Wechsel des Zeitrahmens oder Marktes eingeschaltet
  - Einstellbar: Empfindlichkeit (Alle Grade / Fein / Normal / Grob), Mindest-Passung (Locker / Normal / Streng) und einzelne Mustergruppen
  - Muster antippen in der Liste: Ansicht springt dorthin, Detailkarte mit Nackenlinie, Ziel und Erklärung
  - Muster sind geometrische Vorschläge, keine Prognose; die Passung ist keine Erfolgswahrscheinlichkeit
- Watchlist mit Live-Preisen und 24h-Änderung; Suche über **alle handelbaren Binance-Spot-Märkte** (z. B. `MANA` → MANA/USDT, MANA/BTC …), eigene Symbole (z. B. `PEPEUSDT`)
- Wischen = verschieben, zwei Finger = zoomen, langes Drücken = Fadenkreuz, Doppeltippen = Ansicht zurücksetzen
- Alles (Zeichnungen, Favoriten, Einstellungen) bleibt lokal auf dem Gerät

## APK bauen

Eine fertige APK liegt nicht bei, weil dafür das Android SDK nötig ist. Drei Wege:

**A) Android Studio** (am einfachsten)
1. Android Studio installieren, diesen Ordner mit *Open* öffnen und den Gradle-Sync abwarten.
2. Menü *Build → Build Bundle(s) / APK(s) → Build APK(s)*.
3. Die Datei liegt danach unter `app/build/outputs/apk/debug/app-debug.apk`.

**B) GitHub (ohne Installation am PC)**
1. Ein (privates) Repository anlegen und den kompletten Ordnerinhalt hochladen.
2. Reiter *Actions → Chartsee APK bauen → Run workflow*.
3. Nach ein paar Minuten das Artefakt `chartsee-apk` herunterladen und entpacken.

**C) Kommandozeile** (JDK 17 und Android SDK vorhanden)
```
./gradlew assembleDebug
```

## Signierte Release-APK (optional)

Die Debug-APK ist mit dem Debug-Schlüssel des Build-Rechners signiert. Ein Update lässt sich nur über eine
installierte Version einspielen, wenn beide mit demselben Schlüssel signiert sind. Für dauerhafte Updates
einmalig einen eigenen Schlüssel anlegen und gut aufbewahren:

```
keytool -genkeypair -v -keystore chartsee.jks -alias chartsee -keyalg RSA -keysize 4096 -validity 10000
```

- **Lokal:** `CHARTSEE_KEYSTORE=/pfad/chartsee.jks CHARTSEE_KEYSTORE_PASSWORD=… CHARTSEE_KEY_ALIAS=chartsee ./gradlew assembleRelease`
  (optional `CHARTSEE_KEY_PASSWORD`, falls abweichend). Ergebnis: `app/build/outputs/apk/release/app-release.apk`
- **GitHub:** unter *Settings → Secrets and variables → Actions* `KEYSTORE_BASE64` (Ausgabe von `base64 -w0 chartsee.jks`),
  `KEYSTORE_PASSWORD`, `KEY_ALIAS` und optional `KEY_PASSWORD` anlegen. Der Workflow liefert dann zusätzlich das
  Artefakt `chartsee-apk-release`.

Wechsel von Debug- auf Release-APK: Die Debug-Version einmal deinstallieren (Zeichnungen und Einstellungen gehen dabei verloren).

## Änderungen in 1.62 (Wellen-Engine)

- `waves.js`: Regelprüfung (`evalImp`, `abcType`, `evalWxy`, `evalTri`, `evalDiag`) ab einer Spanne über 2x logarithmisch (`W.logP`), wie die Ziele. Hysterese der Schwellen zwei statt einer Rasterstufe. Überschrittene Wellenenden zählen nicht mehr (`countDegree`). Abgeschnittene Welle 5 nur, wenn sie Welle 4 zu mindestens 61,8 % zurückläuft (Plausibilitätsgrenze). ATR nur einmal je Analyse.
- `waves2.js`, `waves3.js`: Zielzone nur aus Marken, die der Kurs noch nicht erreicht hat; Ungültigkeit bei Flats am Ende von B bzw. bei 200 % von A; keine leere Zone.
- `waves4.js`: 1W-Zählungen, deren laufende [v] regelwidrig länger als [iii] ist, entfallen; aktueller Kurs fließt in die letzte Wochenkerze ein.
- `waves5.js`: oberste Struktur = beste vollständig durchgezählte Lesart aller groben Startpunkte (vorher erster passender Grad); Regeln der laufenden Wellen 2/4/5 unabhängig von der Rolle; Pfadziele nie ≤ 0; vorläufiges Wellenende „(v)?“; Absturz behoben, der die verschachtelte Zählung abschaltete.
- `waves6.js`: erweiterte Welle 4 auch abwärts; muss die normale Regelprüfung bestehen; nicht primär, solange eine 1W-Zählung führt.
- `app.js`: Wochenkerzen nach dem Wochenwechsel neu laden; Merkschlüssel der 1W-Zählung mit genauem Kurs.
- `waves.js`–`waves3.js` und `waves4.js`–`waves6.js` gehören zusammen: nicht mit Dateien aus 1.61 mischen.
- versionCode 62.

## Änderungen in 1.54

- Sprache Deutsch / Englisch: neue Datei `i18n.js` (wird als erstes Skript geladen) stellt `LANG`, `EN`, `LOC` und `setLang()` bereit.
  Gespeichert unter `localStorage` „chartsee.lang“ (nicht Teil der Datensicherung); ohne Wahl gilt die Gerätesprache.
- Alle Texte im Code als `(EN ? 'englisch' : 'deutsch')` – Oberfläche, Elliott- und Musteranalyse (`waves*.js`, `patterns.js`),
  Beschriftungen im Chart (`chart.js`), KI-Prompt. Feste Texte aus `index.html` übersetzt `i18n.js`.
  Zahlen, Datum und Monatsnamen folgen der Sprache (Englisch: Dezimalpunkt, `en-GB`).
- Auswahl oben im Neuigkeiten-Fenster und unter Info. Umschalten lädt die App neu; das offene Fenster öffnet sich danach wieder.
- `changelog.js`: Einträge jetzt `[Typ, deutsch, englisch]`, alle bisherigen Einträge übersetzt.
- Android: Meldungen der Dateiauswahl zweisprachig (`MainActivity.tx`, Bridge-Methode `setLang`).
- Impressum: E-Mail-Adresse entfernt (auch aus dem Neuigkeiten-Eintrag 1.53).
- versionCode 54.

## Änderungen in 1.53

- Impressum (`app.js`, Fenster „Über Chartsee“): Link zur WhatsApp Chartsee Community eingetragen, Platzhalter für Straße, PLZ/Ort und Land sowie der Hinweis „Angaben vor Veröffentlichung ergänzen“ entfernt. Links öffnen über `shouldOverrideUrlLoading` extern (WhatsApp/Browser).
- `style.css`: Linkfarbe im Fenster „Über Chartsee“ (`.about a`).
- versionCode 53.

## Änderungen in 1.52

- Kursalarme entfernt (eingeführt in 1.50, Hintergrundprüfung in 1.51): Glocke, Fenster „Kursalarme“, Alarmlinien im Chart (`app.js`, `chart.js`, `index.html`, `style.css`). Der Stand 1.51 mit `AlarmService`, `AlarmStore`, `BootReceiver` und den zusätzlichen Berechtigungen ist nicht Teil dieses Projekts; Manifest und `MainActivity.java` entsprechen 1.50.
- Fix `chart.js` (`lastTagInfo`): echte und angezeigte Kerze waren vertauscht; bei Heikin Ashi zeigte das Fenster zum Kursschild die geglätteten Werte.
- versionCode 52, damit sich die App über eine installierte 1.51 aktualisieren lässt.

## Änderungen in 1.49

- Neu: weitere Alternative „Trendwende“ (`waves3.js`, `build`, Feld `alt.rev`): vom bisherigen Extrem über die Bestätigungsmarke (Start der laufenden Welle) zum Ausgangspunkt der Struktur; Bedingung: drei Wellen mit dritter ≥ 0,95 × erste, oder Impuls mit Welle 5 jenseits von Welle 3. Im Chart gepunktet mit Beschriftung „Wende ab …“ (`chart.js`, `_wv`), eigene Karte und Zeile im Prompt (`app.js`).
- Neu: `alt.limits` (Marken, an denen die Alternative entfällt bzw. erreicht ist) und `alt.moving` (Zone wandert mit dem Extrem); Ausgabe über `W.altNotes` in Text, Karte und Prompt.
- Behoben: Alternativpfad (`bounce`, `direct`) wird wie der Primärpfad bis in die 1W-Zielzone verlängert (`waves5.js`).
- Neu: Zeitprüfung A-B-C (`waves.js`, `abcTime`): B kürzer als 25 % der Dauer von A wertet A-B-C linear bis × 0,7 ab (nur wenn A mindestens 4 Kerzen dauert); genutzt in `waves.js`, `waves3.js` (`readings`) und `waves5.js` (`evaluate`). Dauer steht bei den Proportionen.
- Behoben: `waves3.js` (`scoreAbc`) bewertet B mit `ABC.zzB` wie die verschachtelte Zählung (vorher 0,15 / 0,38 / 0,886 / 1); Regeltexte in Karte und Prompt angeglichen.
- Geändert: Regel-Passung mit Grad und Zeitrahmen beschriftet; Rücklaufmarken mit Kennzeichnung „logarithmisch“ (`retr[].log`), Erklärung mit Formel und linearem Vergleichswert.

## Änderungen in 1.48

- Neu: Die Beschriftung „1W-Grenze …“ (gepunktete Linie der Wochenzählung) im Chartbereich lässt sich antippen. Ein Infofenster erklärt Preis, Abstand zum Kurs, Zählung, Regel (Welle [iii] nie die kürzeste bzw. kontrahierende/expandierende Diagonale) und die Bedeutung beim Überschreiten (`chart.js`: `_capHits`, `_hitCapLabel`, Callback `onCapTap`; `app.js`: `capSheet`).

## Änderungen in 1.47
- Korrekturen nach Frost/Prechter getrennt nach Typ (`waves.js`, `abcType`, Einstellungen in `ABC`): Zickzack – B < 100 % von A (hart), B ideal 50–79 %, C ≈ 0,618 / 1 / 1,618 × A, C ohne Überschreiten von A abgewertet; Flat – B ≥ 90 % von A (hart); regulär bis 105 %, darüber Expanded Flat (B ideal 123,6–138,2 %), beide mit C jenseits von A (hart); Running Flat – B > 100 %, C endet vor A (× 0,8). `ABC.bMax` = 2,0 ist eine Plausibilitätsgrenze, keine Elliott-Regel. Vorher galt für alle Korrekturen B ≤ 130 %.
- `waves3.js` (`scoreAbc`) nutzt dieselben harten Regeln.
- Diagonalen im Kern (`waves.js`, `evalDiag`, aus `waves5.js` verschoben): Hypothese `diag` für fertige 5 Wellen (× 0,85), Labels 1–5, keine Ungültigkeitsmarke aus der Überlappungsregel; `waves2.js`/`waves3.js`/`waves5.js` behandeln `diag` als Motivwelle (5 Wellen, danach Korrektur), Ungültigkeitsmarke am Start von Welle 3.

## Änderungen in 1.44

- Neu: **Kursschild antippen** (farbiges Preisschild des letzten Kurses an der Preisskala) öffnet das Infofenster „Kursschild“: letzter Kurs, Eröffnung, Änderung seit Eröffnung, Beginn, Schlusszeit und Restzeit der laufenden Kerze (jede Sekunde aktualisiert) sowie Erklärung von Kurs, Countdown, Schlusszeiten (UTC) und Schildfarbe.
- Ziehen auf dem Schild zoomt weiterhin die Preisskala; erst ab 8 px Bewegung, darunter gilt es als Antippen.
- Code: `chart.js` (`_hitLastTag`, `lastTagInfo`, Rückruf `onLastTagTap`), `app.js` (`lastTagSheet`).

## Änderungen in 1.43

- Neu: **Neuigkeiten-Fenster** nach einem Update. Beim ersten Öffnen einer neuen Version erscheint ein Fenster mit allen Änderungen seit der zuletzt gesehenen Version (gekennzeichnet als „Neu“, „Behoben“, „Geändert“), Knopf „Verstanden“ schließt es. Danach erscheint es erst beim nächsten Update wieder.
- Erstinstallation bzw. Update von einer Version ohne diese Funktion: nur die Einträge der aktuellen Version. Höchstens 8 Versionen auf einmal.
- Jederzeit wieder aufrufbar: Info → „Neuigkeiten“ (alle Einträge).
- Inhalt: `assets/changelog.js` (Texte für Nutzer). Gesehene Version: `tradsee.news.seen` im lokalen Speicher, nicht Teil der Datensicherung (sonst erschiene das Fenster nach dem Laden einer alten Sicherung erneut).
- **Pflege bei jeder neuen Version:** in `changelog.js` oben einen Eintrag ergänzen, Nummer gleich `APP_VERSION` (app.js) und `versionName` (build.gradle.kts).
- Version 1.43 (versionCode 43)

## Änderungen in 1.42

- Behoben (Beispiel SOL/USDT 1W): Im Chart standen gleichzeitig das Abwärtsziel [v] der gelben 1W-Zählung und das Aufwärtsziel [v] der grünen 1W↑-Zählung. Beide nennen ihre laufende Welle [v], in entgegengesetzter Richtung – das widerspricht sich.
- Neu: **führende 1W-Zählung** (`r.ctxLead`, app.js). Im Chart erscheint nur eine 1W-Zählung:
  1. Abwärts, wenn die Abwärtszählung oberste Ebene der verschachtelten Zählung ist (die Wellen des Zeitrahmens sind ihre Teilwellen; auf 1W immer, wenn ihre laufende Welle unter dem letzten Hoch läuft), ihr Ziel das Primärziel ist oder nach der laufenden Gegenbewegung gilt.
  2. Sonst die Zählung mit der höheren Passung.
  Bewusst nicht nach der Richtung des Primärpfades: Der zeigt oft nur die nächste Gegenbewegung (Welle 2/4 aufwärts im Rückgang) und würde die 1W-Lesart bei jeder Erholung umschalten.
- Der Grund der Auswahl steht im Text- und KI-Export („Im Chart gezeigt: … (Grund)“).
- Labels des Zeitrahmens an 1W-Wendepunkten werden nur unterdrückt, wenn die Abwärtszählung tatsächlich gezeichnet wird (sonst fehlten sie ganz).
- Die andere Zählung (Labels, Zielzone, Grenze, Preisachsen-Marken) wird im Chart ausgeblendet; im Elliott-Fenster ist sie als „Gegenszenario, im Chart ausgeblendet“ gekennzeichnet, im Text- und KI-Export steht, welche Zählung gezeigt wird.
- Geprüft mit BTC-Wochenkerzen (Alpha Vantage): Primärpfad abwärts → nur gelbe Zählung, grünes Ziel 140.373,58–142.480,51 ausgeblendet.
- Version 1.42 (versionCode 42)

## Änderungen in 1.41

- Behoben (Beispiel BTC/USDT 1W): Die hellblauen Rücklaufmarken der Gegenbewegungs-Zone (78,6 / 61,8 / 50 %) überlagerten sich bei dicht beieinanderliegenden Kursen. Die Texte werden jetzt von oben nach unten gestapelt (mindestens 12 px Abstand) und mit halbtransparentem Hintergrund versehen.
- Behoben: Die Wellenmarke des Szenario-Pfades (z. B. [v]) lag über den Texten der Zielzone („1W Zyklus-Rücklauf 88,6 %“). Texte der Zielzone und der Rücklaufmarken werden als belegte Flächen erfasst; Pfad-Labels, Wellenlabels aller Grade und 1W-Labels weichen ihnen aus. Pfad-Labels suchen in größerem Abstand (bis 62 px) und kreuzen notfalls eher eine Linie als einen Text.
- Ziel- und Grenztexte der 1W-Zählung („1W↑: Ziel …“, „1W-Grenze …“) gelten ebenfalls als belegt; die 1W-Wellenlabels weichen ihnen aus.
- Behoben: Der Zieltext der 1W-Zählung („1W↑: Ziel [v] …“) wurde am rechten Rand von der Preisachse abgeschnitten, wenn die Zone nahe am Rand lag. Er wird jetzt nach links eingerückt und bleibt unterhalb der Oberkante sichtbar.
- Behoben: Die Preisachse zeigte „-0“ (Rundung) bzw. negative Kurse, wenn der Volumenbereich den Preisbereich nach unten erweitert. Negative Werte entfallen, -0 wird als 0 angezeigt.
- Geprüft mit BTC-Wochenkerzen aus einer zweiten Datenquelle (Alpha Vantage, 851 Wochen) im Headless-Browser, mehrere Zoomstufen, Vergleich V140/V141.
- Version 1.41 (versionCode 41)

## Änderungen in 1.40

- Marktsuche umfasst jetzt **alle handelbaren Binance-Spot-Märkte** (Status TRADING, alle Quote-Währungen: USDT, USDC, FDUSD, EUR, BTC, ETH, BNB, TRY …) statt der festen Liste mit 34 Märkten. Quelle: `/api/v3/exchangeInfo`.
- Die Marktliste wird beim Start geladen und 12 Stunden lokal zwischengespeichert (Schlüssel `chartsee.cache.markets`, nicht Teil der Datensicherung). Ohne Verbindung gilt die alte Standardauswahl.
- Trefferreihenfolge: exaktes Symbol → exakter Coin-Name → Symbol beginnt mit Eingabe → Coin beginnt mit Eingabe → enthält Eingabe; innerhalb davon nach Quote-Währung (USDT zuerst) und 24h-Umsatz. Anzeige der Trefferzahl, je 150 Zeilen mit „weitere anzeigen“.
- Ohne Suchbegriff: alle Märkte nach 24h-Umsatz sortiert.
- Preise/24h-Änderung: einmal alle Ticker per REST (alle 60 s), dazwischen live über den Binance-Stream `!miniTicker@arr`, solange das Fenster offen ist.
- Coin-/Quote-Trennung (Kopfzeile, Liste) aus den Binance-Marktdaten statt aus fester Endungsliste.
- Version 1.40 (versionCode 40)

## Änderungen in 1.39

- Behoben (Beispiel SUI 1T/1W): Die übergeordnete Zählung begann nicht am Allzeithoch 5,37, sondern am Zwischenhoch 3,0168 nach dem Crash vom 10.10.2025. Ursache: Der Crash-Docht (Binance-Wochentief ≈ 0,56) lag tiefer als das Tief 2026 (0,6343); dieselbe Wochenkerze enthielt zugleich ein Hoch von 3,7. Jede Zählung vom Hoch verletzte damit eine Regel („[iii] über das Ende von [i] hinaus“ bzw. „[ii] höchstes Hoch nach [i]“) und wurde verworfen.
- Neu: **Docht-Filter** für die Wochenzählung (`waves4.js`, `wickFilter`). Ein Docht zählt nicht als Wendepunkt, wenn er mindestens 60 % der Kerzenspanne ausmacht, (log) mindestens 4-mal so lang ist wie die mittlere Spanne der je 6 Nachbarwochen und mindestens 25 % jenseits aller Nachbarwochen liegt. Für die Zählung gilt dann der Kerzenkörper. Die letzten zwei Wochen werden nie gefiltert. Der echte Docht wird als Hinweis angezeigt (Elliott-Fenster, Text- und KI-Export).
- Ergebnis SUI (nachgerechnet mit Wochendaten, Docht 0,56 eingesetzt): Abwärtsimpuls ab 5,37 → [i] 1,7158 → [ii] 4,4444 → [iii] 0,6343 → [iv] 1,2949, [v] läuft, Ziel ≈ 0,408–0,414. Die bisherige Zählung ab dem Zwischenhoch bleibt als Alternative. Ohne Crash-Docht (Daten anderer Börsen) ist das Ergebnis identisch.
- Geprüft: Bei SUI greift der Filter ausschließlich in der Crash-Woche; bei SOL (Historie ab 2020) in keiner der großen Crash-Wochen (FTX 11/2022, 05/2021, 06/2021, 10/2025).
- Version 1.39 (versionCode 39)

## Änderungen in 1.38

- Neu: Knopf **Text** in der Werkzeugleiste (zwischen „Zone“ und „Wellen“).
- **Freier Text**: Ohne markierte Zeichnung Knopf antippen, dann Stelle im Chart antippen, Text eingeben. Mehrzeilig, 7 Farben, 3 Größen. Der Text hängt an Zeit und Kurs (wandert beim Verschieben/Zoomen mit). Markierten Text mit dem Finger verschieben (ohne Magnet), antippen öffnet die Bearbeitung; „Löschen“ oder Papierkorb entfernt ihn.
- **Beschriftung von Zeichnungen**: Trendlinie, horizontale Linie, Zone oder Fibonacci markieren – der Knopf heißt dann „Beschr.“ – und Text eingeben. Lage: Trendlinie mittig und entlang der Linie gedreht, horizontale Linie rechts über der Linie, Zone oben links innen, Fibonacci über der obersten Stufe. Die Beschriftung wandert mit, wenn die Zeichnung verschoben wird. Antippen der Beschriftung markiert die Zeichnung. Leeres Feld oder „Entfernen“ löscht nur die Beschriftung.
- Gespeichert in den Zeichnungen je Markt (Felder `label`, `lcolor`, `lsize` bzw. Typ `text` mit `text`, `color`, `size`) und damit auch in „Daten sichern und laden“ enthalten. Ältere Versionen ignorieren die Felder.
- Version 1.38 (versionCode 38)

## Änderungen in 1.37

- Neu: **Daten sichern und laden** (Info-Knopf → „Daten sichern und laden“). Sichert alles, was die App lokal hält, als JSON-Datei auf dem Gerät: Favoriten, Zeichnungen je Markt (Trendlinien, horizontale Linien, Fibonacci, Zonen), Indikatoren, Chart-Typ, Zeitrahmen, gewählter Markt und die Einstellungen der Wellen- und Musteranalyse. Elliott-Zählungen und Chartmuster werden weiterhin aus den Kursen berechnet und nicht gespeichert.
- **Sicherung speichern / laden** über die Android-Dateiauswahl (Storage Access Framework, ohne Speicher-Berechtigung), z. B. in Download oder Dokumente. Beim Laden: Inhalt der Datei und des Geräts im Vergleich, dann „Ersetzen“ (Stand der Datei) oder „Zusammenführen“ (fehlende Favoriten und Zeichnungen ergänzen, eigene Einstellungen behalten; mehrfaches Zusammenführen verdoppelt nichts). Ungültige oder fremde Dateien werden abgewiesen.
- **Automatisch sichern**: einmal eine Datei wählen; die App behält das Schreibrecht und überschreibt die Datei 3 s nach jeder Änderung bzw. beim Verlassen der App. Zeitpunkt der letzten Sicherung wird angezeigt.
- Zweck: Die interne Speicherung der WebView geht beim Deinstallieren, beim Löschen der App-Daten oder bei einer Neuinstallation mit anderer Signatur (z. B. Debug-APK von einem anderen Rechner) verloren; die Sicherungsdatei bleibt.
- `MainActivity.java`: JavaScript-Schnittstelle `TradseeNative` (saveFile, openFile, autoPick, autoWrite, autoInfo, autoOff). Dateizugriffe laufen in einem eigenen Thread; wird die App während der Dateiauswahl vom System beendet, wird keine leere Datei geschrieben.
- Version 1.37 (versionCode 37)

## Änderungen in 1.36

- Neu: Übergeordnete Aufwärtszählung (1W) als gleichwertige zweite Lesart neben der bisherigen Abwärtszählung. Vorher suchte `waves4.js` nur Abwärtsimpulse und -diagonalen; auf Wochenebene war eine bullische Lesart (z. B. SUI: Anstieg bis 1,29 = Welle 1, Rückgang = Welle 2) gar nicht möglich.
- Die Zählung ist jetzt richtungsneutral (`contextDir(bars, last, d)`): dieselben Regeln, Verhältnisse und Ziele, nur mit vertauschten Seiten. Keine Spiegelung des Kursverlaufs, damit lineare Prüfungen (Diagonale in Kurseinheiten, externe Rückläufe) und logarithmische Wellenlängen beide korrekt bleiben. Spiegeltest (Kehrwert-Kurse): Aufwärtszählung findet exakt die Wendepunkte und Verhältnisse der Abwärtszählung.
- Aufwärts zusätzlich Variante „[i] abgeschlossen, [ii] läuft“ mit Zielmarken aus den Rückläufen von [i] (38,2 / 50 / 61,8 / 78,6 % linear, 50 / 61,8 % log). Passung dort: Grundwert 0,6 × 0,6, abgewertet nach innerem Aufbau.
- Die Abwärtszählung liefert unverändert dieselben Ergebnisse und bleibt oberste Ebene der verschachtelten Zählung (`waves5.js` unverändert).
- Anzeige: Karte „Übergeordnet aufwärts (1W)“ mit Stand, Ziel, Ungültigkeit und Alternative; Text- und KI-Export ergänzt; Chart zeigt die Aufwärtszählung grün (Labels, Zielzone, Achsenmarke), die Abwärtszählung weiter gelb. Beide über den Schalter „Übergeordnet (1W)“.
- `APP_VERSION` in `app.js` war noch 1.31, jetzt mit `build.gradle.kts` synchron.
- Version 1.36 (versionCode 36)

## Änderungen in 1.35

- Behoben (Beispiel SUI 1W, Kurs 0,85): Lag für die laufende Abwärtswelle keine Fibonacci-Marke mehr unter dem Kurs, wurde die Zielzone aus Marken ÜBER dem Kurs gebildet („C 100 % = 1,42147“). Pfad (grün) und Wendepfeil (rot) zeigten dann nach oben, obwohl Welle c abwärts läuft. Jetzt zählen nur Marken jenseits des bisherigen Tiefs der laufenden Welle; gibt es keine, kommen Erweiterungsziele hinzu, sonst wird kein Ziel gezeigt (`waves3.js`, `waves2.js`).
- Behoben: Die Plausibilitätsgrenze „höchstens 85 % unter dem Start“ verwarf nach einem Rückgang von über 85 % sämtliche Ziele unter dem Kurs. Sie liegt jetzt höchstens bei 40 % des bisherigen Tiefs.
- Behoben: Wendepunkte der 1W-Zählung wurden auf das Extrem einer Nachbarwoche abgebildet (z. B. SUI-Start 3,0168); scheiterte die Zuordnung, fiel die ganze verschachtelte Zählung aus und nur der Abwärts-Baustein mit dem obigen Fehler blieb übrig. Jetzt wird zuerst innerhalb der Woche des Wendepunkts gesucht (`waves5.js`).
- Version 1.35 (versionCode 35)

## Änderungen in 1.34

Elliott-Engine überarbeitet nach einem Rückblick-Test mit echten Tageskerzen (BTC und SOL, je 300 Tage, nur mit den Daten bis zum jeweiligen Tag gerechnet).
- Behoben: Die alternative Zählung (z. B. Impuls 1-2-3 statt Korrektur A-B-C) ging seit 1.12 in der verschachtelten Gesamtzählung verloren; die Zeile in der Karte blieb leer. Sie wird jetzt aus derselben laufenden Struktur bestimmt und für Auf- und Abwärtsstrukturen in Karte, Text und KI-Prompt gezeigt (`waves5.js`, `app.js`).
- Behoben: Große Abwärtsprojektionen wurden linear gerechnet, solange sie nicht mehr als 80 % abzogen – z. B. BTC-Ziel „W3 161,8 % = 22.038“ bei Kurs 78.000. Jetzt logarithmisch, sobald mehr als die Hälfte des Ausgangskurses abgezogen würde (gleiches Beispiel: 37.758) (`waves3.js`).
- Rückläufe (Korr %, Erholung, Regelanlaufzone, Gegenbewegung) werden bei mehr als einer Verdopplung logarithmisch berechnet, wie die Kursziele. Aufwärtsstrukturen mit 2- bis 10-facher Spanne werden dazu logarithmisch gespiegelt (vorher rechneten Aufwärtsstrukturen wegen der linearen Spiegelung immer linear) (`waves2.js`, `waves3.js`, `waves5.js`).
- Proportionen werden einheitlich gemessen: linear bis zur Verdopplung, darüber logarithmisch; eine nur in Kurseinheiten gültige 1W-Diagonale auch in Kurseinheiten. Vorher stand z. B. „[iii] = 0,88 × [i]“ (linear) neben „expandierend“ ([iii] länger als [i], logarithmisch gemessen). Karte zeigt „linear“ bzw. „logarithmisch“ (`waves3.js`, `waves4.js`, `waves5.js`).
- Zielzonen schmaler: Toleranz höchstens 5 % des Kurses (vorher unbegrenzt, Median im Test 7–15 %, teils über 20 %); 1W-Zone 5 % statt 8 %. Bei Aufwärtsstrukturen bezog sich die Mindest-Toleranz versehentlich auf den gespiegelten Kurs (rund das 3-Fache) – behoben (`waves2.js`, `waves4.js`).
- Rücklauf-Bezug: Start der Bewegung auf dem nächstgröberen Grad statt des Extrems der letzten 400 Kerzen (vorher z. B. der Kurs von 2013 als Anker).
- Unrealistische Proportionen: Welle 3 über 7 × Welle 1 wird verworfen, ab 4,8 × abgewertet; Welle 5 über 4,25 × Welle 1 und länger als Welle 3 abgewertet; Zählungen, die auf der ersten Kerze der Daten beginnen, leicht abgewertet (`waves.js`).
- 1W-Ziel ersetzt das Ziel des Zeitrahmens nur noch, wenn die laufende Struktur selbst abwärts läuft; steht zuerst eine Gegenbewegung an, bleibt das eigene Ziel Primärziel, das 1W-Ziel steht als Hinweis im Text.
- Stabilität: Die App merkt sich je Markt und Zeitrahmen die zuletzt gezählte Struktur; sie bekommt bei der nächsten Analyse einen kleinen Vorrang (`app.js`, `waves.js`, `waves5.js`).
- Entfernt: ungenutzte frühere Einzelgrad-Analyse in `elliott.js` (rund 270 Zeilen); das Modul enthält nur noch ATR und Zigzag.
- Version 1.34 (versionCode 34)

## Änderungen in 1.33

- Behoben: Beschriftungen der Zielzone (z. B. „1W [v] = 123,6% [iii] (45.550,47)“) standen rechts neben der Box und wurden von der Preisachse abgeschnitten. Reicht der Platz rechts nicht, stehen sie jetzt links neben der Box; passt auch das nicht, werden sie in den sichtbaren Bereich geschoben. Sie haben einen leicht abgedunkelten Hintergrund (`chart.js`).
- Version 1.33 (versionCode 33)

## Änderungen in 1.32

- Elliott-Wellen, behoben: Auf dem Wochenchart blieb die verschachtelte Zählung leer (Karte/KI-Prompt: „Zählung je Wellengrad“ ohne Inhalt, im Chart nur [i]/[ii]). Ursachen:
  - Eine Welle ohne Zwischen-Wendepunkte (auf dem Zeitrahmen nicht weiter auflösbar) galt als Regelverstoß; dadurch scheiterte die Unterteilung der ganzen 1W-Zählung. Solche Wellen gelten jetzt als nicht auflösbar, nicht als Fehler (`waves5.js`).
  - Wellen unter 3 Kerzen und unterhalb des feinsten Grades wurden ebenfalls als Fehler gewertet – behoben.
- Unterteilung prüft jetzt auch die Teilwellen: Unter mehreren passenden Formen wird die gewählt, deren Teilwellen sich ihrerseits regelgerecht zerlegen lassen (vorher z. B. Welle C aus drei statt fünf Teilwellen akzeptiert). Ergebnisse je Abschnitt werden zwischengespeichert.
- 1W-Zählung prüft den inneren Aufbau ihrer Wellen ([i]/[iii] eines Impulses fünfteilig, [ii]/[iv] dreiteilig, Diagonale drei- oder fünfteilig). Ein eindeutig anderer Aufbau wertet ab (× 0,75), ein unklarer leicht (× 0,9); der Befund steht in Karte, Text und KI-Prompt. Beispiel BTC: [i] 126.199,63 → 57.800,19 besteht aus drei Teilwellen, deshalb ist die regelgerechte Abwärtsdiagonale [i]–[iv] mit laufender [v] jetzt Primärzählung, der Impuls-Beginn [i]–[ii] Alternative.
- Auf dem Wochenchart wird eine 1W-Welle, die sich nicht in der verlangten Struktur zählen lässt, mit ihrem tatsächlichen Aufbau gezeigt und als Hinweis benannt.
- Behoben: Das Flag „vorläufig“ eines gröberen Grades wurde in feinere Grade übernommen (z. B. das Hoch 126.199,63 als vorläufig auf allen Graden), obwohl der Wendepunkt dort längst bestätigt war (`waves.js`).
- KI-Prompt: „Zählung je Wellengrad“ enthält die 1W-Zählung als oberste Ebene, Datum je Wendepunkt und einen Hinweis, falls keine Teilwellen auflösbar sind; Proportionen tragen die Wellennamen der Zählung ([i], [ii] …); Diagonalen werden als „Diagonale“ statt „5-Wellen-Impuls“ ausgewiesen.
- Version 1.32 (versionCode 32)

## Änderungen in 1.27

- Elliott-Wellen, übergeordnete 1W-Zählung: Die angezeigte Regel-Passung konnte über 100 % steigen (z. B. 102 %), weil der Zyklushoch-Bonus (× 1,2) und die Varianten-Gewichte, die nur zur Rangfolge der Kandidaten dienen, in die Anzeige einflossen. Jetzt zeigt die Passung nur die Regel-Bewertung, abgewertet nach Zahl der fertigen Wellen wie bei den übrigen Zählungen (2 Wellen × 0,7 · 4 Wellen × 0,95). Die Rangfolge bleibt unverändert.
- Alle Passungs-Anzeigen (Wellen, Muster, KI-Prompt) sind zusätzlich auf höchstens 100 % begrenzt.
- Proportionen sind jetzt nach Messart gekennzeichnet: Karte „Proportionen“ = linear (Kurseinheiten), übergeordnete 1W-Zählung = logarithmisch. Vorher standen für dieselben Wendepunkte unkommentiert z. B. 43,3 % und 52,9 % nebeneinander. Auch der KI-Prompt nennt die Messart.
- Version 1.27 (versionCode 27)

## Änderungen in 1.26

- Elliott-Wellen: Das gestrichelte Alternativszenario endet jetzt mit einer Pfeilspitze in Richtung des letzten Abschnitts (gleiche Farbe wie die Linie).
- Version 1.26 (versionCode 26)

## Änderungen in 1.25

- ATR-Info: ausgeschriebene Bezeichnung ergänzt (Average True Range, durchschnittliche wahre Schwankungsbreite).
- Version 1.25 (versionCode 25)

## Änderungen in 1.24

- ATR-Info ergänzt: Genauigkeit der Messung, Vor- und Nachteile kurzer und langer Zeiträume, Beispiel für einen stabilen Mittelwert (Tabelle 5 / 14 / 50 Kerzen), Hinweis zur Glättung.
- Version 1.24 (versionCode 24)

## Änderungen in 1.23

- ATR-Info in einfacher Sprache umgeschrieben (Formeln entfernt, drei Rechenschritte, „Wozu in der App?“); Zeichnung vereinfacht beschriftet.
- Version 1.23 (versionCode 23)

## Änderungen in 1.22

- Info „Was ist ATR?“ im Elliott-Menü enthält jetzt eine Zeichnung: vier Kerzen mit True Range als Klammer (90 / 60 / 90 / 30), Kurslücke bei Kerze 3, ATR = 67,5 als Durchschnitt.
- Version 1.22 (versionCode 22)

## Änderungen in 1.21

- Elliott-Wellen-Menü: neuer Abschnitt **„Was ist ATR?“** mit Info-Button (Definition der Average True Range, ATR(14), Bedeutung für die Wellen-Schwelle, Rechenbeispiel).
- Version 1.21 (versionCode 21)

## Änderungen in 1.20
- Fenster (Wellen, Muster, Märkte, Indikatoren usw.) lassen sich nach unten wegziehen: am Griff oder Titel jederzeit, im Inhalt, sobald er ganz nach oben gescrollt ist. Ab etwa einem Drittel der Fensterhöhe oder mit schnellem Wisch schließt das Fenster, sonst springt es zurück. Der Hintergrund blendet beim Ziehen aus. Die Griff-Fläche ist größer (`app.js`, `style.css`).
- Die JS-Verschleierung beim APK-Bau ist ausgebaut: Der GitHub-Workflow verschleiert die JavaScript-Dateien nicht mehr, der Ordner `tools` (javascript-obfuscator) ist entfernt.

## Änderungen in 1.19
- Hellblaue Zielbereiche reichen jetzt bis zu dem Punkt, an dem der gezeichnete Szenario-Pfad (gestrichelte Alternative bzw. Primärpfad) die Zone erreicht, plus 6 Kerzen. Vorher endeten sie davor, und die Wendemarke des Pfades lag neben der Box (`chart.js`).

## Änderungen in 1.18
- Hellblaue Zielbereiche (Regelanlaufzonen) liegen nie mehr über dem Kursverlauf: Sie beginnen rechts der letzten Kerze im Zukunftsbereich und sind mindestens 30 Kerzen breit (`chart.js`).

## Änderungen in 1.17
- Behoben: Die hellblaue Box „Regelanlaufzone“ (Alternative „Gegenbewegung zuerst“) lag mitten in der laufenden Abwärtsbewegung. Ursache: War der letzte gezählte Punkt ein Hoch (z. B. (b)), wurde der Rücklauf zwischen dem aktuellen Kurs und dem vorherigen Tief (a) berechnet und die Box ab dem Hoch gezeichnet. Jetzt misst sie die laufende Welle: vom letzten gezählten Hoch bis zum tiefsten Kurs seither (50 / 61,8 / 78,6 %), und sie beginnt an diesem Tief (`waves3.js`).

## Änderungen in 1.16
- Elliott-Ansicht: Info-Knopf (i) links neben jeder Zeile der Analysekarte (Stand, Regel-Passung, Danach erwartet, Hauptgrad, Abwärtstrend, Zählung, Proportionen, Rücklauf, Übergeordnet (1W), Ziel, Grenze, Ungültigkeit, Alternativen, Zielzone, Kanal, Schlüsselmarken) sowie neben „Wellen-Empfindlichkeit“ und „Anzeige im Chart“. Antippen klappt darunter eine Erklärung auf, mit den aktuellen Werten (z. B. Rechenweg der Rücklaufmarken, Herkunft jeder Fibonacci-Marke einer Zielzone). Geöffnete Erklärungen bleiben beim Aktualisieren offen.

## Änderungen in 1.15
- Zielzonen an manuelle Analyse angenähert (Referenz: SOL 4h, Zielzone (v) 46,01–53,69):
  - 1W-Zählung prüft Diagonalen jetzt auch in Kurseinheiten (linear). SOL 295,83 → 95,26 → 253,51 → 60,13 → 124,95 ist linear eine kontrahierende Diagonale; vorher wurde sie wegen der logarithmischen Messung verworfen und eine Zählung ab dem Zwischenhoch 171,94 bzw. 253,51 gewählt.
  - Zählungen ab dem Zyklushoch (höchstes Hoch vor der Struktur) haben Vorrang.
  - Neue Zielmarken für [v]: bei Diagonalen im Verhältnis zu [iii] (kontrahierend 38,2 / 50 %), externer Rücklauf 123,6 / 161,8 % von [iv] (linear) und von dessen erster Teilwelle, Rücklauf 78,6 / 88,6 % des vorherigen Zyklus. Konfluenz-Toleranz 8 %.
  - Läuft die 1W-Welle im Chart (z. B. [v]), ist ihre Zielzone das Ziel des Primärszenarios. Die Zählung des Zeitrahmens liefert das nächste Teilziel; der Pfad führt über dieses bis in die 1W-Zone.
  - Auf dem 1W-Chart ist die 1W-Zählung immer oberste Ebene; Ungültigkeit und Alternative folgen dort ihren Regeln (Diagonalen dürfen überlappen).
- Mit nachgebauten SOL-Kursen ergibt sich die Zone für [v] je nach Kursverlauf bei 41–54, überwiegend 44–53.

## Änderungen in 1.14
- Behoben: Elliott-Wendepunkte (z. B. „(A)" und „(B)") auf ein und derselben Kerze. Bei einer langen grünen Kerze nahm der Zigzag an, das Hoch käme vor dem Tief, und setzte Hoch und Tief auf dieselbe Kerze (zeitlich falsche Reihenfolge). Jetzt gilt bei Hoch und Tief derselben Kerze: grün = Tief zuerst, rot = Hoch zuerst (`elliott.js`, `waves4.js`).
- Zusätzlich entfernt die Elliott-Engine verbleibende Paare von Wendepunkten auf derselben Kerze aus allen Wellengraden (`waves.js`), damit keine Welle ohne Dauer gezählt wird.

## Änderungen in 1.13
- 1W-Zählung, expandierende Diagonale: Ziele für [v] liegen jetzt jenseits der Grenze ([v] länger als [iii]: 100 / 123,6 / 161,8 % von [iii]). Vorher lag die Zielzone auf der falschen Seite der eigenen Grenze.
- Plausibilitätsgrenze für Projektionen: keine Ziele mehr als 85 % unter dem Ausgangshoch (1W-Zählung und Abwärtsstrukturen). Vorher z. B. 2,9–12,2 bei SOL.
- Alternativszenario: Hat die Gegenbewegung die Regelzone (50 % bzw. 23,6 %) schon erreicht, lautet die Alternative „Gegenbewegung wird größer“ (bis 78,6 % bzw. zur Ungültigkeitsmarke) statt „ohne größere Gegenbewegung“.
- Alternativzone „Gegenbewegung bis zur Regelanlaufzone“ konnte mit vertauschten Grenzen (oben < unten) ausgegeben werden – behoben.
- KI-Prompt: Regeltext aktualisiert (Diagonalen werden erkannt; Regeln für expandierende Diagonale und Plausibilitätsgrenze).
- Chart: Beschriftungen „1W-Grenze“ und „1W: Ziel“ überlappen sich nicht mehr und laufen nicht über den rechten Rand.

## Änderungen in 1.12
- **Elliott-Zählung verschachtelt statt unabhängig je Grad** (neu: `waves5.js`). Vorher zählte jeder Wellengrad für sich; dadurch trug derselbe Wendepunkt widersprüchliche Labels (z. B. „(C)" und „(v)" am selben Hoch, „(A)" am Ende einer „(iii)"), und die 1W-Labels [i]/[ii] passten nicht zu den Tageswellen. Jetzt wird von oben nach unten gezählt: Jede Welle wird nur in ihrem eigenen Abschnitt in die Teilwellen zerlegt, die die Regeln verlangen (1/3/5/C: fünf, 2/4/B/W/X/Y: drei, A: fünf oder drei), die laufende Welle bis zum aktuellen Kurs.
- **1W-Zählung als oberste Ebene**, wenn sich ihre Wellen auf dem Zeitrahmen regelgerecht unterteilen lassen; ihre Labels sitzen dann auf den Extremen des Charts. Passt sie nicht, wird sie im Chartbereich nicht über die eigene Zählung gelegt (Angaben bleiben in Karte und Text).
- **Ein Label je Wendepunkt**: Endet dort eine Welle mehrerer Grade, wird nur der gröbste eingeblendete Grad beschriftet.
- **Primärszenario aus derselben Zählung**: Ziel, Pfad, Ungültigkeit und Alternative kommen aus der gröbsten laufenden Struktur der verschachtelten Zählung (aufwärts wie abwärts mit denselben Regeln).
- W-X-Y nur noch, wenn Y das Ende von W mindestens annähernd erreicht.
- Behoben: Endlosschleife, wenn die 1W-Zählung kein Ergebnis lieferte (die App fror mit eingeschalteter Elliott-Anzeige ein).

## Änderungen in 1.08

- Zwei-Finger-Geste im Chart wirkt jetzt in beide Richtungen: horizontal wie bisher (Zoom) plus Verschieben,
  zusätzlich **vertikal verschieben und skalieren** (Fingerabstand vertikal = Preis-Zoom, Fingermitte = Verschiebung).
  Vertikal greift erst ab ca. 12 px Vertikalbewegung, damit ein rein horizontaler Pinch die Auto-Skalierung nicht aufhebt.
  Auto-Skalierung zurück: Doppeltipp auf die Preisskala.
- Version 1.08 (versionCode 9)

## Änderungen in 1.07

- Neu: **Übergeordnete Zählung (1W)** (Datei `waves4.js`). Lädt je Markt die Wochenkerzen der gesamten Historie
  (6 h zwischengespeichert) und sucht einen großen Abwärtsimpuls: [i]–[iv] abgeschlossen und [v] läuft, oder [i]–[ii]
  abgeschlossen und [iii] läuft. Prozent-Zigzag 12 / 18 / 25 %, Wellenlängen logarithmisch.
  - Regeln: [ii] nie über den Start von [i], [iii] unter das Ende von [i], [iv] nie über den Start von [iii]; überlappt [iv]
    das Ende von [i], ist nur eine Diagonale zulässig (kontrahierend: [iii] < [i] und [iv] < [ii]; expandierend umgekehrt)
  - Ziele für [v]: 61,8 / 100 / 161,8 % von [i], 61,8 % von [i]–[iii], 127,2 / 161,8 % von [iv]; ist [iii] kürzer als [i],
    gilt die Grenze „[v] kürzer als [iii]“. Für [iii]: 100 / 161,8 / 261,8 % von [i]
  - Ausgabe: Karte „Übergeordnet (1W)“ mit Wendepunkten, Proportionen, Ziel, Grenze, Invalidierung und Alternative
    (jeweils die beste Zählung der anderen Struktur); im Chart Labels [i]…[v] (gelb gerahmt), Zielzone und Grenze;
    Chip „Übergeordnet (1W)“ zum Ein-/Ausblenden; Angaben auch im Analysetext und im KI-Prompt
- Version 1.07 (versionCode 8)

## Änderungen in 1.06

- Elliott: Gradnamen passend zum Zeitrahmen (z. B. 4h: Minuette … Intermediate, 1T: Minute … Primary statt immer Minuette … Primary)
- Elliott: Zielzone sucht bei nur einer Marke mit doppelter Toleranz nach Konfluenz; bleibt es bei einer Marke, heißt sie „Zielmarke“
  statt einer Spanne „x – x“. Erste Abwärtswelle erhält Projektionen aus ihrer Unterteilung (Teilwelle c = 100 / 161,8 % von a)
- Elliott: Rücklaufmarken beziehen sich auf den Start der Aufwärtszählung (Beginn von Welle 1), falls diese erkannt ist
- Elliott: Läuft der Rückgang laut Primärszenario weiter, werden Labels anderer Grade am letzten Tief als vorläufig („?“) markiert
- Chart: Wellen-Labels überlappen nicht mehr und rutschen nicht unter die Preisachse; Schilder auf der Preisachse überdecken
  weder sich gegenseitig noch das Kursschild; Achsenzahlen unter Schildern entfallen; Datumsachse ohne Überlappung bei jedem Zoom
- Zeitrahmenleiste: weicher Rand zeigt an, dass sie scrollbar ist
- Build: Version 1.06 (versionCode 7), optional signierte Release-APK (lokal und per GitHub Actions)

## Installieren

APK aufs Handy kopieren, öffnen und das Installieren aus dieser Quelle erlauben ("Unbekannte Apps installieren").
Die Debug-APK ist mit dem Debug-Schlüssel signiert und für den privaten Gebrauch gedacht.

## Schnelltest ohne APK

Die gesamte App liegt in `app/src/main/assets/`. Im Ordner einen lokalen Server starten und im Browser öffnen
(am besten in der mobilen Ansicht der Entwicklertools):

```
cd app/src/main/assets
python3 -m http.server 8080
```

Ohne Internetverbindung zeigt Chartsee deutlich gekennzeichnete Demo-Daten.

## Andere Märkte (Aktien, Forex) ergänzen

Die Datenquelle ist das Objekt `Provider` in `app/src/main/assets/app.js` mit den Methoden `klines()`,
`tickers()` und `stream()`. Für Aktien oder Forex dort eine Quelle mit eigenem API-Key einbauen
(zum Beispiel Twelve Data oder Alpha Vantage) und die Antworten in dasselbe Format bringen:
`{ t: Sekunden, o, h, l, c, v }`.

## Hinweise

- Chartsee steht in keiner Verbindung zu TradingView; Name, Gestaltung und Code sind eigenständig.
- Keine Anlageberatung. Kurse können verzögert oder fehlerhaft sein.
- Die Chart-Logik wurde mit Testläufen geprüft. Das Android-Projekt selbst konnte in der Entwicklungsumgebung
  nicht gebaut werden (kein Android SDK, kein Zugriff auf Google/Maven). Falls der erste Build eine Fehlermeldung
  zeigt, schick sie einfach her.
