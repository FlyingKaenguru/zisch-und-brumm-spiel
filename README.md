# Zisch & Brumm

Eisenbahnspiel fuer kleine Kinder, laeuft im Browser.

(c) 2026 Sarah Mai. Alle Rechte vorbehalten.
Fremdkomponenten: three.js (LIZENZ-three.txt), Schrift Fredoka (LIZENZ-fredoka.txt), Zuggeraeusche (LIZENZ-geraeusche.txt).

Offline: `sw.js` speichert das Spiel auf dem Geraet und holt neue Staende von selbst, ohne Versionsnummer.
Neue Dateien, die das Spiel ohne Netz braucht, in `sw.js` unter `FILES` eintragen.

## Tests

Einmalig `npm install` und `npx playwright install chromium`, danach `npm test`.
Die Tests laufen auch bei jedem Push ueber GitHub Actions. Das Spiel selbst braucht weder npm noch einen Build.
