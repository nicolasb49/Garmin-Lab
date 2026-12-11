from pathlib import Path
import json
import os
import tempfile
import pandas as pd
from .ingest import read_store
from .analysis import analyze
from .config import SPORTS


def atomic_text(path, text):
    path=Path(path)
    path.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.NamedTemporaryFile(mode='w',dir=path.parent,delete=False,encoding='utf-8') as f:
        f.write(text); temp=f.name
    os.replace(temp,path)


def export_reports(db_path, output):
    output=Path(output)
    activities,records,files=read_store(db_path)
    features,series,blocks=analyze(activities,records)
    atomic_text(output/'activities.csv',features.to_csv(index=False))
    audits=[]
    for f in files:
        audit=json.loads(f['audit'])
        for message,fields in audit.get('fields',{}).items():
            for name,item in fields.items():
                audits.append(dict(file=Path(f['path']).name,message=message,field=name,
                                   non_null=item['present'],messages=audit['messages'][message],unit=item['units']))
    atomic_text(output/'field_inventory.csv',pd.DataFrame(audits).to_csv(index=False))
    atomic_text(output/'import_status.json',json.dumps([{k:v for k,v in f.items() if k!='audit'} for f in files],indent=2,ensure_ascii=False))
    if features.empty:
        atomic_text(output/'findings.md','# Datenbefund\n\nNoch keine gültigen Aktivitäten. Importprotokoll prüfen.\n')
        return features
    count=features.groupby('sport').size()
    lines=['# Datenbefund – automatisch aktualisiert','',
           f"{len(features)} Aktivitäten vom {features.date.min():%d.%m.%Y} bis {features.date.max():%d.%m.%Y}; "
           f"{int(features.record_count.sum()):,} eindeutige Messzeitpunkte.", '',
           f"Erfasste Timerzeit: **{features.duration_min.sum()/60:.1f} Stunden**. "
           'Fehlende Kalendertage bedeuten keine exportierte Aktivität, nicht nachgewiesene Erholung.', '',
           '| Sport | Einheiten | Stunden | km |', '|---|---:|---:|---:|']
    for sport,n in count.items():
        g=features[features.sport==sport]
        lines.append(f'| {SPORTS.get(sport,sport)} | {n} | {g.duration_min.sum()/60:.2f} | {g.distance_km.sum():.2f} |')
    runs=features[features.sport=='running']
    lines+=['','## Messbarkeit und Grenzen','',
            f'- {int(features.hr_coverage.ge(.95).sum())}/{len(features)} Aktivitäten haben mindestens 95 % zeitgewichtete HF-Abdeckung.',
            f'- {int(features.gps_coverage.lt(.05).sum())} Aktivitäten haben weniger als 5 % GPS-Abdeckung.',
            f'- {int(runs.efficiency.notna().sum())}/{len(runs)} Läufe erfüllen die Mindestzahl von zehn flachen, gleichmäßigen Minuten für den Effizienzvergleich.',
            f'- Für {int(runs.drift_pct.notna().sum())} Läufe lässt sich die konservativ gefilterte Entkopplung berechnen.',
            '- m/Herzschlag ist ein deskriptiver Geschwindigkeits/HF-Quotient, keine Messung von VO₂max oder aerober Schwelle.',
            '- Die HF-Exposition ist ein transparenter Umfangs-/Pulsindikator und unterschätzt insbesondere muskuläre Belastung. Keine TSS-/TRIMP-Schätzung ohne passende Eingangsdaten.',
            '- Geräteeinstellungen, unbekannte FIT-Felder und HRV während des Sports werden nicht als Leistungs-/Erholungsdiagnostik interpretiert.',
            '- Keine Prognosemodelle oder Signifikanztests auf korrelierten Sekundenmesswerten. Die unabhängige Vergleichseinheit ist die Aktivität.', '', '## Vergleichbare Laufabschnitte','',
            '| Datum | km | HF gesamt | geeignete Minuten | m/Herzschlag | Entkopplung % |', '|---|---:|---:|---:|---:|---:|']
    for _,r in runs.iterrows():
        fmt=lambda v: '—' if pd.isna(v) else f'{v:.2f}'
        lines.append(f'| {r.date} | {r.distance_km:.2f} | {r.hr_mean:.0f} | {r.eligible_minutes} | {fmt(r.efficiency)} | {fmt(r.drift_pct)} |')
    lines+=['', 'Werte sind nicht um Wetter, Wind, Untergrund, Ermüdung oder Sensorfehler bereinigt. '
            'Auch gefilterte Trends belegen daher keine kausale Fitnessänderung. Details: docs/METHODS.md.', '']
    atomic_text(output/'findings.md','\n'.join(lines))
    return features
