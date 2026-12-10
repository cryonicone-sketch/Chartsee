# Download-Seite

`index.html` ist die Download-Seite von Chartsee (übernommen von chartsee.netlify.app) und wird über GitHub Pages veröffentlicht:

- Seite: https://cryonicone-sketch.github.io/Chartsee/
- Direkter Download (immer die neueste Version): https://github.com/cryonicone-sketch/Chartsee/releases/latest/download/chartsee.apk

Die Seite holt Version, Dateigröße, SHA-256 und den Download-Zähler beim Aufruf live aus den GitHub-Releases. Gezählt werden alle `.apk`-Dateien aller Releases.
Falls die GitHub-API nicht erreichbar ist, zeigt die Seite die fest eingetragenen Werte (1.58).

## Neue Version veröffentlichen

1. Auf GitHub unter **Releases → Draft a new release** ein Tag wie `v1.59` anlegen.
2. Die signierte APK unter dem Namen **`chartsee.apk`** hochladen (immer derselbe Name, damit der Download-Link gleich bleibt).
3. **Publish release** – die Seite wird automatisch neu veröffentlicht und zeigt die neue Version.
