# Garmin Lab

Ein lokales Data-Science-Projekt für persönliche Garmin-FIT-Dateien. Der Schwerpunkt liegt auf nachvollziehbaren Messreihen, Datenqualität und sportartspezifischen Vergleichen. Die Anwendung arbeitet ohne Garmin-Login und ohne Cloud-Datenbank.

## Direkt starten

Die virtuelle Python-Umgebung und der erste Import sind bereits eingerichtet:

```bash
cd /Users/nicolas/dev/garmin
./start.sh
```

Danach [Dashboard öffnen](http://127.0.0.1:8501). Beenden mit `Ctrl+C` im Terminal. Alternativ auf macOS `Start Garmin Lab.command` doppelklicken.

Der Start aktualisiert zuerst den Import und die Berichte. Bei beschädigten Einzeldateien bleiben erfolgreich importierte Aktivitäten verfügbar. Importhinweise stehen im Dashboard unter **Datenqualität**.

## Neue Aktivitäten hinzufügen

1. Weitere `.fit`-Dateien in den bestehenden Ordner `data` / `Data` kopieren. Die vorhandene Schreibweise bleibt erhalten; auf diesem Mac sind beide Pfade derselbe Ordner. Unterordner und `.FIT` werden unterstützt.
2. Im laufenden Dashboard **Daten aktualisieren** klicken oder `./update.sh` ausführen. Auch `./start.sh` aktualisiert vor dem Start.
3. Neue Aktivitäten erscheinen in allen Filtern, Kennzahlen und Berichten. Es gibt keinen Hintergrunddienst und kein zeitgesteuertes Scannen.

Rohdateien werden nie überschrieben, verschoben oder gelöscht. Jeder Aktualisierungslauf liest zur Integritäts-/Duplikatprüfung die Dateiinhalte für SHA-256, dekodiert aber nur unbekannte Inhalte. Eine gleichnamige Datei mit neuem Inhalt wird erkannt, eine umbenannte Kopie nicht doppelt gezählt.

Ein abweichender Zweitexport mit gleichem Sessionstart, Sport und Subsport erhält den Status `conflict`. Die zuerst importierte Session bleibt erhalten. Das ist absichtlich konservativ: Eine veränderte Datei überschreibt nicht stillschweigend Daten. Bei einem gewünschten Ersatz die Originalexporte außerhalb des Projekts sichern, den gewünschten Bestand im Eingangsordner bereitstellen und eine **neue** Datenbank erstellen (siehe unten). Einträge bleiben erhalten, wenn Rohdateien später aus dem Eingang entfernt werden; es gibt keinen automatischen Löschabgleich.

## Oberfläche

- **Trainingsrhythmus:** täglicher Umfang, rollierende 7-/28-Tage-Summen, Sportverteilung, zeitgewichtete HF-Bänder und HF-Exposition.
- **Laufentwicklung:** Gesamtpace/HF, Meter pro Herzschlag in flachen gleichmäßigen Minuten, Pace bei ähnlichem Puls und bedingt berechenbare Entkopplung.
- **Aktivität im Detail:** HF-/Tempoverlauf, Höhenprofil, lokale GPS-Spur ohne externen Kartenanbieter, Laufdynamik, Garmin-Runden, CSV-Download.
- **Datenqualität:** zeitgewichtete Abdeckung, Messlücken, doppelte Zeitstempel, Importstatus und vollständiges Feldinventar.
- **Methodik:** Definitionen, Ausschlussregeln und Grenzen direkt in der Anwendung.

Die aktuelle Historie umfasst nur 14 Tage. Es wird kein ML-Modell trainiert und keine langfristige Fitnessänderung behauptet. Radleistung, Kraftvolumen und individuelle Schwellen werden nicht erfunden.

## Installation auf einem neuen Rechner

Python 3.11 oder neuer (hier getestet: 3.13). Die Installation braucht Internet; Import und Dashboard danach nicht.

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-lock.txt
./start.sh
```

`requirements-lock.txt` hält die konkret getesteten Versionen fest. Alternativ für eine neue Umgebung mit kompatiblen Versionsbereichen:

```bash
.venv/bin/python -m pip install -e '.[dev]'
```

Windows: entsprechende Befehle mit `.venv\Scripts\python.exe` und `.venv\Scripts\streamlit.exe` ausführen. Die Shell-Starter sind für macOS/Linux.

## Kommandozeile

```bash
# Inkrementeller Import + alle Berichte neu berechnen
.venv/bin/python -m garmin_lab.cli update

# Nur Analysen neu berechnen, ohne FIT-Dateien neu zu dekodieren
.venv/bin/python -m garmin_lab.cli report

# Nach Parserkorrektur fehlerhafte Dateien erneut versuchen
.venv/bin/python -m garmin_lab.cli update --retry-errors

# Separater Datenbestand oder vollständiger Neuaufbau, bestehende DB bleibt erhalten
.venv/bin/python -m garmin_lab.cli update --data data --db processed/rebuilt.sqlite --reports reports/rebuilt

# Tests
.venv/bin/python -m pytest -q
```

Die Standardanwendung verwendet `processed/garmin.sqlite`. Nach Prüfung einer neu aufgebauten Datenbank den Pfad in `garmin_lab/config.py` anpassen. Nicht während eines laufenden Imports Datenbanken austauschen. Bei Schema-/Parseränderungen wird der Neuaufbau in eine neue Datei empfohlen; reine Featureänderungen benötigen nur `report` bzw. Aktualisieren.

Ein neuer Parsefehler ergibt CLI-Exitcode 1, der Rest des Imports und die Berichterstellung werden trotzdem abgeschlossen. Bereits bekannte Fehler bleiben im Protokoll und werden standardmäßig nicht erneut versucht. CRC-defekte oder unvollständige Dateien werden nicht teilweise importiert. Kopieren vollständig abschließen, dann aktualisieren.

## Projektstruktur und Datenfluss

```text
data/                         unveränderte private FIT-Rohdaten
  ↓ SHA-256, CRC, Session-/Duplikatprüfung
garmin_lab/ingest.py           inkrementeller, transaktionaler Import
processed/garmin.sqlite        Sessions, Record-Felder, Runden, Events, Importmanifest
  ↓ Zeitgewichte, Pausen, Plausibilitäts-/Vergleichsfilter
garmin_lab/analysis.py         reine, testbare Analysefunktionen
  ├─ app.py                   Streamlit + Plotly
  └─ garmin_lab/report.py      reproduzierbare Exporte
reports/activities.csv         eine Zeile pro Session, Features und Qualität
reports/field_inventory.csv    alle FIT-Nachrichtentypen/Felder, Häufigkeiten, Einheiten
reports/import_status.json     Quelle, SHA-256, Status und Fehler
reports/findings.md            automatisch erzeugter Datenbefund
reports/initial_probe.json     einmalige detaillierte Erstinventur
reports/initial_raw_sha256.json Rohdaten-Hashes vor der Implementierung
docs/METHODS.md                Formeln und fachliche Grenzen
docs/DATA_DICTIONARY.md        Tabellen und analysierte Felder
tests/                        Mathematik, Import und Dashboard
```

SQLite ist die maßgebliche abgeleitete Datenquelle. Importtransaktionen verhindern halbfertige Sessions; SHA und natürliche Session-ID verhindern Doppelzählung. Ein vollständiger Feature-/Report-Neulauf nach dem inkrementellen Import ist bei dieser Datenmenge günstig und sorgt dafür, dass auch rückwirkend ergänzte Aktivitäten sämtliche Trends aktualisieren. Es werden keine veralteten Modellergebnisse gespeichert. Streamlit lädt Analysen über einen Cache, dessen Schlüssel der letzte Aktualisierungszeitpunkt ist.

CSV und Markdown werden pro Datei atomar ersetzt. Die Berichte sind jederzeit aus SQLite neu erzeugbar; mehrere Berichtsdateien sind keine gemeinsame Transaktion. Nicht mehrere Aktualisierungen gleichzeitig starten. SQLite sperrt parallele Schreibzugriffe mit 60 s Timeout.

## Tests und Datenschutz

Die Tests prüfen zeitgewichtete HF, exakte Pausenüberlappung, Datenlücken, ungültige HF, kontrollierte Effizienz/Entkopplung, Kalenderfenster, echte FIT-Zeitgrenzen, idempotenten Import, Kopien, semantische Duplikate, beschädigte Dateien, unveränderte Rohdaten und alle Sportfilter der Oberfläche. Tests mit echten FIT-Daten werden ohne private Rohdaten übersprungen; der App-Test benötigt einen importierten Bestand.

Der Server bindet nur an `127.0.0.1`; Streamlit-Nutzungsstatistik ist deaktiviert. GPS wird optional als relative Spur ohne Kartenserver dargestellt. Daten und Berichte sind durch `.gitignore` von einer üblichen Git-Versionierung ausgeschlossen. CSVs, SQLite und FIT-Dateien enthalten trotzdem persönliche Daten und teilweise exakte Positionen – sie werden durch dieses Projekt nicht anonymisiert oder verschlüsselt.

Technische Grundlagen: [fitdecode-Dokumentation](https://fitdecode.readthedocs.io/en/latest/reference/reader.html) und [Streamlit-Caching](https://docs.streamlit.io/develop/api-reference/caching-and-state/st.cache_data). Die konkreten sportlichen Auswahlregeln sind in [Methodik](docs/METHODS.md) dokumentiert.
