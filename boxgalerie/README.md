# BoxGalerie

Eigenständige Android-App (ab Android 10), unabhängig von Chartsee: Bilder und Videos auf dem Speicher (NAS) der
FRITZ!Box ansehen, hochladen und verwalten, nur im Heimnetz.

Der AVM-Mediaserver (DLNA) kann nur lesen. Die App greift deshalb per SMB 2/3 auf denselben Speicher zu; was dort
liegt, zeigt der Mediaserver danach auch Fernseher & Co. an.

## Einrichten

1. http://fritz.box → Heimnetz → USB / Speicher: „Speicher (NAS) aktiv“ und „Zugriff über ein Netzlaufwerk (SMB) aktiv“.
2. System → FRITZ!Box-Benutzer: Recht „Zugang zu NAS-Inhalten“ mit Lesen und Schreiben.
3. In der App Benutzer und Kennwort eintragen. FRITZ!OS 7.20 oder neuer ist nötig.

## Bauen und testen

```
./gradlew testDebugUnitTest assembleRelease
```

Die APK liegt danach in `app/build/outputs/apk/release/` und ist mit dem Debug-Schlüssel des Rechners signiert.
Ein Update lässt sich nur über eine mit demselben Schlüssel signierte Version installieren, sonst vorher deinstallieren.

Die SMB-Tests laufen nur mit einem Server auf 127.0.0.1:445 und `SMB_TEST=benutzer:kennwort:freigabe`.
