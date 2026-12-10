# Chartsee – Hinweise für Claude

Android-Krypto-Chart-App (Paket `app.tradsee`), Quellcode unter `app/`, Download-Seite unter `website/`.

## Signatur (wichtig)

- Ab **Version 1.59** wird mit dem Schlüssel signiert, der am 10.12.2026 neu erstellt wurde:
  - Zertifikat `CN=Chartsee`, Alias `chartsee`, RSA 4096, gültig bis 2054
  - Zertifikat-SHA-256: `cbd23fef0ff744dff26a90f0a2e4a25cf1dacd26dfd455248005ba21c83471cc`
- Der Keystore (`chartsee-release.jks`) und das Passwort liegen beim Inhaber und als GitHub-Secrets
  `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS` (= `chartsee`). Nie ins Repo committen.
- Der alte Schlüssel bis 1.58 (Zertifikat-SHA-256 `1a65ef64…2f7a`, in geheimen Netlify-Variablen) ist nicht mehr nutzbar.
  Nie einen weiteren neuen Schlüssel erzeugen: sonst müssen alle Nutzer erneut deinstallieren.
- Jede Release-APK vor der Veröffentlichung prüfen: `apksigner verify --print-certs` muss den SHA-256 oben zeigen.

## Neue Version veröffentlichen

1. `versionCode`/`versionName` in `app/build.gradle.kts`, `APP_VERSION` in `app/src/main/assets/app.js` und einen
   Eintrag oben in `app/src/main/assets/changelog.js` erhöhen bzw. ergänzen.
2. Nach Merge auf `main` baut der Workflow „Chartsee APK bauen“ die signierte APK (Artifact `chartsee-apk-release`).
3. GitHub-Release mit Tag `V<versionCode-Schema>` (z. B. `V159`), Datei immer als `chartsee.apk` hochladen.
   Releases legt der Inhaber an (die Claude-Sitzung darf keine Releases erstellen).

## Links

- Download-Seite: https://cryonicone-sketch.github.io/Chartsee/
- Direkter Download: https://github.com/cryonicone-sketch/Chartsee/releases/latest/download/chartsee.apk
- Alte Netlify-Seite (bis 1.58): https://chartsee.netlify.app/
