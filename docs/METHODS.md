### Welche Aussagen sind möglich?

Die unabhängige Vergleichseinheit ist eine Trainingseinheit, nicht jeder Sekundenwert. Viele Messpunkte ergeben bei wenigen Tagen noch keine belastbare Langzeitstudie. Das Projekt nutzt deshalb deskriptive Statistiken und nachvollziehbare Filter, keine Fitnessprognosen oder Signifikanztests auf Sekundenmessungen.

### Import und Zeitbasis

FIT wird mit `fitdecode` und strikter CRC-/Formatprüfung gelesen. Originale werden ausschließlich gelesen. Pro Session werden Sportart, Originalfelder, Runden, Timerereignisse und Record-Felder einschließlich unbekannter Record-Felder gespeichert. Für **alle Nachrichtentypen** werden Feldhäufigkeiten und Einheiten inventarisiert. Sonstige Nachrichtennutzdaten bleiben in den Rohdateien verfügbar.

Sessionende = Startzeit + `total_elapsed_time`. In den vorliegenden Exporten ist der Session-`timestamp` gleich der Startzeit und deshalb kein geeigneter Endzeitpunkt. Bei mehreren Sessions werden Messpunkte anhand ihrer Zeitgrenzen zugeordnet; ein gemeinsamer Grenzpunkt gehört zur folgenden Session. Intern UTC, Kalendertage und Anzeige Europe/Berlin. Bei Einheiten über Mitternacht wird die gesamte Einheit dem lokalen Starttag zugerechnet.

Doppelte Record-Zeitstempel werden stabil sortiert, der erste Wert bleibt. Ein Messwert gilt bis zum nächsten Zeitpunkt, höchstens aber bei einem Abstand von **10 Sekunden**. Größere Lücken erhalten Gewicht 0. Der letzte Wert wird bis zum errechneten Sessionende gewichtet, ebenfalls höchstens 10 Sekunden. Timer-Start/-Stopp-Ereignisse begrenzen das tatsächlich aktive Teilintervall. Fehlen Timerereignisse, gilt die Session als aktiv; dieser Fallback ist in der Qualitätstabelle sichtbar. Es wird nicht über Lücken interpoliert.

### Plausibilität und Abdeckung

HF außerhalb 30–240 bpm wird ausgeschlossen. Geschwindigkeit außerhalb 0–12 m/s (Laufen/Fußball) bzw. 0–40 m/s (Radfahren) wird ausgeschlossen. Das sind technische Plausibilitätsgrenzen, keine individuellen physiologischen Grenzwerte. GPS wird von FIT-Semicircles in Grad umgerechnet. Enhanced-Felder haben Vorrang vor regulären Geschwindigkeits-/Höhenfeldern.

HF-Abdeckung = Sekunden mit plausibler HF und gültigem aktivem Zeitintervall / Garmin-Timerzeit. GPS- und Messzeitabdeckung analog. Sekundenraster und Millisekunden in der Session können minimale Werte über 100 % ergeben. Die Intervalle werden nicht künstlich auf die Sessiondauer skaliert. Größere Abweichungen müssen geprüft werden.

### Umfang und Herzfrequenz

- Trainingsdauer: `total_timer_time`, Pausen: Gesamtdauer minus Timerzeit. Sessiondistanz stammt aus Garmin und kann auch ohne GPS geschätzt sein.
- Mittlere HF: `Σ(HF × aktive Sekunden) / Σ(aktive Sekunden mit HF)`. Keine einfache Mittelung unregelmäßiger Messpunkte.
- Gesamtpace: Timerzeit / Sessiondistanz. Geschwindigkeit: Sessiondistanz / Timerzeit.
- HF-Verteilung: absolute Bänder <100, 100–119, 120–139, 140–159 und ≥160 bpm. Das sind **keine Trainingszonen**. Fehlende HF-Zeit wird separat gezeigt.
- HF-Exposition: `Σ(HF / 100 × aktive Sekunden / 60)`, Einheit 100-bpm·min. Rein deskriptiv; keine nichtlineare Intensitätsgewichtung, kein TRIMP, TSS oder Erholungsbedarf. Datenlücken führen zur Unterschätzung. Nur zusammen mit HF-Abdeckung interpretieren.
- Rollierende 7-/28-Tage-Summen: erst mit vollständig abgedecktem Kalenderfenster seit erstem Export. Fehlende Tage = null **erfasste** Minuten. Datumfilter wird erst nach Berechnung angewendet. Fehlende Exporte können alle Umfangstrends verzerren.

### Laufvergleich und aerober Effizienzindikator

Records werden in 60-Sekunden-Fenstern seit Start aggregiert, Geschwindigkeit und HF zeitgewichtet. Verwendet werden nur Minuten mit mindestens 45 s gemeinsamer Abdeckung, mittlerer Geschwindigkeit 2–6 m/s und Variationskoeffizient der Geschwindigkeit ≤10 %. Erste zehn Minuten und letzte zwei Minuten werden ausgeschlossen. Netto-Steigung aus erster/letzter Höhe und Distanz je Minute muss innerhalb ±2 % liegen; fehlt Höhe, wird die Minute ausgeschlossen. Netto-Steigung kann kurze Gegenanstiege verdecken und Höhenrauschen enthalten.

Effizienz pro Minute = `60 × Geschwindigkeit (m/s) / HF (bpm)`, also Meter pro Herzschlag. Aktivitätswert = Median der geeigneten Minuten, nur ab zehn Minuten. Dieser Quotient ist **kein direkter Nachweis aerober Fitness**, keine Laufökonomie im physiologischen Sinn und keine VO₂max-Schätzung. Höhere Intensität kann den Quotienten verändern. Pace im wählbaren Pulsband wird als `1000 / (60 × Median-Geschwindigkeit)` berechnet, mindestens fünf geeignete Minuten je Einheit. Ein breites Pulsband ist nur ein grober Intensitätsabgleich.

HF reagiert verzögert auf Tempo; die Filter reduzieren wechselhafte Abschnitte, beseitigen diese Verzögerung jedoch nicht. Wind, Temperatur, Untergrund, Strecke und Vorermüdung werden nicht kontrolliert. Kein automatisch behaupteter Fortschritt, kein p-Wert und keine aus nur wenigen Läufen trainierte Regression.

### Entkopplung

Nach denselben Filtern: mindestens 20 geeignete Minuten, mindestens 80 % des Kernabschnitts und keine Lücke von mehr als einer ausgeschlossenen Minute. Der Kernabschnitt wird nach verstrichener Zeit halbiert. Jede Hälfte benötigt mindestens acht geeignete Minuten. Die mittleren Geschwindigkeiten beider Hälften dürfen sich um höchstens 5 % unterscheiden.

Je Hälfte gilt `EF = 60 × Mittelwert der Minutengeschwindigkeit / Mittelwert der Minuten-HF`. Entkopplung = `100 × (1 − EF zweite Hälfte / EF erste Hälfte)`. Positiv bedeutet eine Abnahme des Quotienten. Kein pauschaler „gut/schlecht“-Grenzwert. Nicht berechenbare Ergebnisse bleiben leer und erhalten einen Ausschlussgrund. Die Grenzen sind transparente technische Auswahlregeln, keine klinisch validierten Schwellen.

### Sportartspezifische Grenzen

**Radfahren:** Ohne Leistungsmesser keine FTP-Schätzung, TSS, Normalized Power oder belastbarer Fitnessvergleich aus km/h/HF. Geschwindigkeit hängt stark von Gelände, Wind, Verkehr und Rad ab. Eine in Geräteeinstellungen gespeicherte FTP ist keine Messung.

**Laufen:** Garmin-Leistung wird nur als Geräte-Schätzwert dargestellt. Schrittfrequenz = 2 × (`cadence` + `fractional_cadence`); Garmin-Sessionfeld `avg_running_cadence` dient als Plausibilitätsvergleich. Bodenkontaktzeit, Schrittlänge und vertikale Bewegung sind geräteabhängig und tempoabhängig.

**Fußball:** Umfang und HF-Muster, keine verlässliche Sprint-/Positionsanalyse bei fehlendem GPS oder niedriger räumlicher Auflösung. Sessiondistanz wird als aufgezeichnete Distanz angezeigt, nicht als gesicherte GPS-Distanz.

**Kraft:** Dauer und kardiovaskuläre Reaktion, keine Übungen, Satzzahlen, Tonnage, Kraftprogression oder muskuläre Belastung aus HF. Vereinzelte FIT-`set`-Nachrichten sind kein vollständiges Kraftprotokoll.

**HRV und proprietäre Felder:** HRV während Aktivität ist keine standardisierte Ruhe-/Nachtmessung. Unbekannte Felder erhalten keine erratene Bedeutung. Garmin Training Effect wird im CSV als Herstellerwert erhalten, nicht als unabhängig validierter Effekt behandelt.

### Erweiterungen bei längerer Historie

Vergleichbare Strecken, manuelle Wetter-/Untergrund-/RPE-Notizen und verifizierte individuelle Zonen wären sinnvolle Ergänzungen. Erst bei vielen unabhängigen vergleichbaren Einheiten sollte ein einfaches erklärbares Modell mit zeitlicher Validierung gegen einen naiven Basiswert geprüft werden. Sekunden zufällig in Train/Test aufzuteilen würde Datenleckage erzeugen. Das aktuelle Projekt trainiert bewusst kein Modell und erfindet keine Leistungsschwellen.

### Technische Referenzen

- [fitdecode: Reader, CRC und Fehlerbehandlung](https://fitdecode.readthedocs.io/en/latest/reference/reader.html)
- [Streamlit: Daten-Caching](https://docs.streamlit.io/develop/api-reference/caching-and-state/st.cache_data)

Alle Filter und Formeln sind im Modul `garmin_lab/analysis.py` implementiert. Die oben beschriebenen Auswahlregeln sind projektspezifisch, keine von diesen technischen Quellen abgeleiteten sportwissenschaftlichen Standards.
