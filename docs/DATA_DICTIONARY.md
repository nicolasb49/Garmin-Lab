# Datenmodell

## SQLite

| Tabelle | Granularität / Schlüssel | Inhalt |
|---|---|---|
| `files` | SHA-256 des vollständigen FIT-Inhalts | erster Pfad, Importzeit UTC, Parser-Version, Status (`ok`, `error`, `conflict`), Audit-JSON |
| `paths` | absoluter Dateipfad | zuletzt gesehener Hash, Größe, mtime; kein automatischer Löschabgleich |
| `activities` | Hash aus Sessionstart UTC + Sport + Subsport | Quellhash, Sessionindex, Sessionfelder, Ereignisse und Runden als JSON |
| `records` | Aktivitäts-ID + laufender Index | decodierte FIT-Record-Felder als JSON; bekannte und unbekannte Felder |
| `meta` | Schlüssel | Schemaversion, letzter abgeschlossener Importlauf |

JSON-Datetime-Werte sind ISO-8601 mit Zeitzone. FIT-Skalierung und Einheitenkonversion übernimmt `fitdecode`; GPS-Semicircles werden erst in der Analyse in Grad umgerechnet. `analysis_end_time` ist ein ausdrücklich abgeleitetes Zusatzfeld. Die übrigen Sessionfelder stammen aus FIT. Die Rohdatei ist die Quelle für eine zukünftige Neudekodierung mit erweitertem FIT-Profil.

## Zentrale Features in `activities.csv`

| Feld | Bedeutung / Einheit |
|---|---|
| `id`, `start`, `local_start`, `date` | stabile natürliche Session-ID, UTC-Start, Berliner Zeit, lokaler Starttag |
| `sport`, `sub_sport` | FIT-Sport, Krafttraining wird als `strength` normalisiert |
| `duration_min`, `elapsed_min`, `pause_min` | Timerzeit, Gesamtdauer, Differenz; Minuten |
| `distance_km`, `ascent_m` | Garmin-Sessiondistanz und Aufstieg; fehlender Aufstieg bleibt leer |
| `hr_mean`, `hr_max` | zeitgewichteter HF-Mittelwert und Maximum aktiver Messpunkte; bpm |
| `garmin_hr_mean` | unveränderter Garmin-Sessionmittelwert als Referenz |
| `hr_coverage`, `sample_coverage`, `gps_coverage` | Abdeckung als Anteil, 1 entspricht 100 % |
| `record_count`, `duplicate_timestamps` | eindeutige Zeitpunkte und verworfene Duplikate |
| `gaps_over_10s`, `timer_events` | Anzahl großer Abstände; ob Timerereignisse vorhanden waren |
| `pace_min_km`, `speed_kmh` | aus Timerzeit und Distanz; Pace nur bei Distanz >0 |
| `hf_exposure` | Σ(HF/100 × aktive Minuten), nur gemessene HF, kein validierter Trainingsscore |
| `hr_min_*`, `hr_missing_min` | absolute HF-Bänder sowie fehlende HF-Zeit; Minuten |
| `efficiency`, `eligible_minutes` | Median m/Herzschlag und Zahl geeigneter Laufminuten |
| `drift_pct`, `drift_reason` | konservative Entkopplung in Prozent bzw. Ausschlussbegründung |
| `power_mean`, `cadence_spm` | zeitgewichtete aufgezeichnete Leistung und Lauf-Schrittfrequenz; keine Radleistung im Erstbestand |
| `garmin_aerobic_te`, `garmin_anaerobic_te` | Herstellerwerte aus Session; keine eigene Modellschätzung |

`NaN`/leere CSV-Felder bedeuten **nicht vorhanden oder nicht belastbar berechenbar**, nicht null. Der Export enthält teilweise Felder, die nur für bestimmte Sportarten sinnvoll sind; Laufpace und Effizienz im Dashboard deshalb nur für Laufen verwenden.

## Feldinventar

`field_inventory.csv`: eine Zeile pro Quelldatei, FIT-Nachrichtentyp und Feld, mit Zahl der Nicht-Null-Werte, Gesamtzahl der Nachrichten dieses Typs und FIT-Einheit. `unknown_*` bleibt ausdrücklich uninterpretiert. Das Inventar ist ein Vollständigkeitsbefund, kein Beweis für Validität oder physiologische Bedeutung.
