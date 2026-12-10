# Download-Seite (chartsee.netlify.app)

`index.html` ist die Download-Seite von https://chartsee.netlify.app, übernommen von der live geschalteten Version (1.58).

Auf Netlify laufen zusätzlich:
- `/download` → Weiterleitung auf `/chartsee-1.58.apk` (mit Download-Zähler)
- `/api/stats` → liefert die Download-Zahl als JSON (`{"count": …}`)

Diese Netlify-Funktionen sind hier nicht enthalten. Bei einer neuen Version Versionsnummer, Größe, Dateiname und SHA-256 in `index.html` anpassen.
