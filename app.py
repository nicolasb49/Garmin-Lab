"""Local dashboard. Run with: .venv/bin/streamlit run app.py"""
from pathlib import Path
import json
import numpy as np
import pandas as pd
import plotly.express as px
import plotly.graph_objects as go
from plotly.subplots import make_subplots
import streamlit as st

from garmin_lab.config import DB, REPORTS, SPORTS, COLORS, data_dir
from garmin_lab.ingest import update, read_store, connect
from garmin_lab.analysis import analyze, daily_load
from garmin_lab.report import export_reports

st.set_page_config(page_title='Garmin Lab · Training verstehen',page_icon='◉',layout='wide')
st.markdown('''<style>
.block-container {padding-top:2rem; max-width:1500px}
h1 {letter-spacing:-.045em} h2 {letter-spacing:-.025em}
[data-testid="stMetric"] {background:white; padding:18px; border:1px solid #e3e9ec; border-radius:12px}
[data-testid="stMetricLabel"] {color:#607682}
[data-testid="stMetricValue"] {font-size:1.65rem}
</style>''',unsafe_allow_html=True)


def chart(fig):
    fig.update_layout(template='plotly_white',margin=dict(l=15,r=15,t=35,b=20),
                      font=dict(family='Arial',color='#254252'),paper_bgcolor='rgba(0,0,0,0)',
                      legend_title_text='',hovermode='closest')
    st.plotly_chart(fig,width='stretch',config={'displaylogo':False})


@st.cache_data(show_spinner='Messreihen und Qualitätsfilter berechnen …')
def load(revision):
    activities,records,files=read_store(DB)
    features,series,blocks=analyze(activities,records)
    return activities,features,series,blocks,files


st.sidebar.markdown('## ◉ Garmin Lab')
st.sidebar.caption('Persönliches Trainingslabor · lokal')
if st.sidebar.button('↻ Daten aktualisieren',type='primary',width='stretch'):
    try:
        with st.spinner('FIT-Dateien prüfen und Berichte aktualisieren …'):
            result=update(data_dir(),DB)
            export_reports(DB,REPORTS)
            load.clear()
        st.sidebar.success(f"{result['new_activities']} neue Aktivitäten · {result['unchanged']} unveränderte Dateien")
        if result['errors'] or result['conflicts']:
            st.sidebar.warning('Importhinweise unter Datenqualität prüfen.')
    except Exception as exc:
        st.error(f'Aktualisierung fehlgeschlagen: {exc}')
if not DB.exists():
    st.title('Willkommen in deinem Trainingslabor')
    st.info('Lege FIT-Dateien in Data ab und klicke links auf „Daten aktualisieren“.')
    st.stop()
con=connect(DB)
revision=con.execute("SELECT value FROM meta WHERE key='last_update'").fetchone()
con.close()
activities,all_f,series,blocks,files=load(revision[0] if revision else '')
if all_f.empty:
    st.title('Noch keine importierbaren Aktivitäten')
    st.dataframe(pd.DataFrame(files)[['path','status','detail']] if files else pd.DataFrame())
    st.stop()
all_f['Sport']=all_f.sport.map(SPORTS).fillna(all_f.sport)
selected=st.sidebar.multiselect('Sportarten',all_f.Sport.unique().tolist(),default=all_f.Sport.unique().tolist())
dates=st.sidebar.date_input('Zeitraum',(all_f.date.min(),all_f.date.max()),min_value=all_f.date.min(),max_value=all_f.date.max())
if len(dates)!=2:
    st.info('Bitte Anfang und Ende des Zeitraums auswählen.'); st.stop()
f=all_f[all_f.Sport.isin(selected)&all_f.date.between(*dates)].copy()
st.sidebar.caption(f"Eingang: {data_dir().name}/\n\n{len(files)} bekannte Dateiinhalte")
st.sidebar.markdown('Neue FIT-Dateien ablegen → **Daten aktualisieren**. Bereits importierte Inhalte werden nicht erneut dekodiert.')
st.title('Training verstehen.')
st.markdown('Ausdauer, Rhythmus und Belastung – aus deinen tatsächlich gemessenen Daten.')
if f.empty:
    st.info('Für diese Auswahl sind keine Aktivitäten vorhanden.'); st.stop()
span=(all_f.date.max()-all_f.date.min()).days+1
st.caption(f"{f.date.min():%d.%m.%Y} – {f.date.max():%d.%m.%Y} · {len(f)} ausgewählte Aktivitäten · Zeitzone Europe/Berlin")
if span<56:
    st.info(f'{span} Tage Gesamthistorie: Muster sind explorativ. Langfristige Entwicklung lässt sich erst mit mehr vergleichbaren Einheiten beurteilen.')
cols=st.columns(4)
for c,label,value in zip(cols,['Aktivitäten','Erfasste Trainingszeit','Laufen / Radfahren','HF-Datenabdeckung'],
                         [str(len(f)),f'{f.duration_min.sum()/60:.1f} h',
                          f"{f.loc[f.sport.isin(['running','cycling']),'distance_km'].sum():.1f} km",
                          f'{np.average(f.hr_coverage,weights=f.duration_min)*100:.1f} %' if f.duration_min.sum() else '—']):
    c.metric(label,value)
volume,endurance,detail,quality,methods=st.tabs(['Trainingsrhythmus','Laufentwicklung','Aktivität im Detail','Datenqualität','Methodik'])

with volume:
    st.subheader('Wann und wie trainierst du?')
    daily=f.groupby(['date','Sport'],as_index=False).agg(Minuten=('duration_min','sum'))
    chart(px.bar(daily,x='date',y='Minuten',color='Sport',color_discrete_map=COLORS,labels={'date':'Datum'},barmode='stack'))
    c1,c2=st.columns([2,1])
    with c1:
        # Calculate rolling series on complete imported history BEFORE applying date filter.
        history=all_f[all_f.Sport.isin(selected)]
        rolling=daily_load(history)
        rolling=rolling[pd.to_datetime(rolling.day).dt.date.between(*dates)]
        fig=go.Figure()
        for col,label,color in [('minutes_7d','7 Tage','#168B75'),('minutes_28d','28 Tage','#386BC0')]:
            fig.add_scatter(x=rolling.day,y=rolling[col]/60,name=label,line_color=color,connectgaps=False)
        fig.update_layout(title='Rollierender Umfang',yaxis_title='Erfasste Stunden',xaxis_title='Datum')
        chart(fig)
        st.caption('Erst nach 7 bzw. 28 Tagen sichtbar. Tage ohne Export zählen als 0 erfasste Minuten; Datenlücken sind möglich.')
    with c2:
        split=f.groupby('Sport',as_index=False).duration_min.sum()
        chart(px.pie(split,values='duration_min',names='Sport',color='Sport',color_discrete_map=COLORS,hole=.65,title='Zeit je Sportart'))
    st.subheader('Herzfrequenzprofil und Exposition')
    st.caption('Absolute Pulsbereiche, keine individuellen Trainingszonen. HF-Exposition = Σ (HF / 100 × Minuten); kein validierter Belastungsscore.')
    band_cols=['hr_min_under100','hr_min_100_119','hr_min_120_139','hr_min_140_159','hr_min_160plus','hr_missing_min']
    band_names=['<100 bpm','100–119 bpm','120–139 bpm','140–159 bpm','≥160 bpm','Ohne HF-Abdeckung']
    melted=f.groupby('Sport')[band_cols].sum().rename(columns=dict(zip(band_cols,band_names))).reset_index().melt('Sport',var_name='Bereich',value_name='Minuten')
    chart(px.bar(melted,x='Sport',y='Minuten',color='Bereich',color_discrete_sequence=['#bedbd5','#80bfb2','#408d88','#406a9c','#9b6287','#d5dbe0']))
    chart(px.scatter(f,x='local_start',y='hf_exposure',color='Sport',size='duration_min',color_discrete_map=COLORS,
                     hover_data=['hr_mean','hr_coverage'],labels={'local_start':'Datum','hf_exposure':'HF-Exposition (100-bpm·min)'},title='Dauer × gemessene Herzfrequenz'))
    st.caption('Krafttraining: Herzfrequenz bildet Muskelbelastung und Trainingsvolumen nicht ab. Fußball: Durchschnittswerte verdecken kurze Spitzen.')

with endurance:
    runs=f[f.sport=='running'].copy()
    runs['training_day']=(runs.start-runs.start.min()).dt.days
    st.subheader('Gleichmäßige Laufabschnitte vergleichen')
    st.write('Verglichen werden volle Minuten nach dem Einlaufen: mindestens 45 s Messabdeckung, 2–6 m/s, geringe Temposchwankung und maximal ±2 % Netto-Steigung. Die letzten zwei Minuten bleiben außen vor.')
    if runs.empty:
        st.info('Keine Läufe in der Auswahl.')
    else:
        c1,c2=st.columns(2)
        with c1:
            chart(px.scatter(runs,x='pace_min_km',y='hr_mean',color='training_day',color_continuous_scale='Teal',size='duration_min',
                hover_data=['date','distance_km'],labels={'pace_min_km':'Pace gesamt (min/km)','hr_mean':'Zeitgewichtete HF (bpm)','training_day':'Tag seit erstem Lauf'},title='Pace und Herzfrequenz'))
        with c2:
            valid=runs.dropna(subset=['efficiency'])
            if valid.empty:
                st.info('Noch kein Lauf mit mindestens 10 geeigneten Minuten.')
            else:
                fig=px.scatter(valid,x='local_start',y='efficiency',size='eligible_minutes',hover_data=['date','distance_km'],
                    labels={'local_start':'Datum','efficiency':'Meter pro Herzschlag'},title='Effizienz geeigneter Minuten')
                fig.update_traces(marker_color='#168B75')
                chart(fig)
        st.caption('Mehr Meter pro Herzschlag kann unter vergleichbaren Bedingungen günstig sein. Das ist weder eine direkte Messung aerober Fitness noch ein um Wetter, Strecke und Ermüdung bereinigter Wert.')
        st.subheader('Pace bei ähnlicher Herzfrequenz')
        hr_range=st.slider('Vergleichsband (bpm)',80,200,(130,150),step=5)
        points=[]
        for _,r in runs.iterrows():
            b=blocks[r.id]
            if not b.empty:
                v=b[b.eligible & b.hr.between(*hr_range)]
                if len(v)>=5:
                    points.append({'Datum':r.date,'Pace (min/km)':1000/60/v.speed.median(),'Minuten':len(v),'HF (bpm)':v.hr.median()})
        if points:
            chart(px.scatter(pd.DataFrame(points),x='Datum',y='Pace (min/km)',size='Minuten',hover_data=['HF (bpm)']))
        else:
            st.info('In diesem Pulsband hat noch kein Lauf mindestens fünf geeignete Minuten.')
        st.caption('Ein Punkt pro Aktivität. Ein breites Pulsband enthält unterschiedliche Intensitäten; enger filtern, um die Vergleichbarkeit zu prüfen.')
        st.subheader('Entkopplung innerhalb eines Laufs')
        drift=runs.dropna(subset=['drift_pct'])
        if not drift.empty:
            chart(px.bar(drift,x='date',y='drift_pct',labels={'date':'Datum','drift_pct':'Effizienzabnahme (%)'}))
        st.dataframe(runs[['date','eligible_minutes','drift_pct','drift_reason']].rename(columns={'date':'Datum','eligible_minutes':'Geeignete Minuten','drift_pct':'Entkopplung %','drift_reason':'Berechnung / Ausschluss'}),hide_index=True,width='stretch')
        st.caption('Positiv = weniger Geschwindigkeit pro Herzschlag in Hälfte 2. Keine Diagnose oder automatische Schwellenbewertung.')

with detail:
    st.subheader('Eine Einheit unter der Lupe')
    labels={r.id:f'{r.local_start:%d.%m.%Y %H:%M} · {r.Sport} · {r.duration_min:.0f} min' for _,r in f.iterrows()}
    aid=st.selectbox('Aktivität',f.id.tolist(),format_func=labels.get)
    row=f.set_index('id').loc[aid]; d=series[aid].copy()
    activity=next(a for a in activities if a['id']==aid)
    cc=st.columns(4)
    for c,l,v in zip(cc,['Timerzeit','Pausenzeit','Herzfrequenz','Distanz'],[f'{row.duration_min:.1f} min',f'{row.pause_min:.1f} min',f'{row.hr_mean:.0f} bpm',f'{row.distance_km:.2f} km']): c.metric(l,v)
    st.caption('Kurven zeigen 10-s-Mediane. Zeitachse = verstrichene Zeit einschließlich Pausen; Pausen/Messlücken bleiben Unterbrechungen.')
    plot=d.set_index('timestamp')[['hr','speed','altitude','cadence_spm','power','weight_s']].resample('10s').median()
    plot.loc[plot.weight_s.fillna(0).le(0),['hr','speed','altitude','cadence_spm','power']]=np.nan
    x=(plot.index-pd.Timestamp(activity['start'])).total_seconds()/60
    fig=make_subplots(rows=2,cols=1,shared_xaxes=row.sport!='strength',vertical_spacing=.1)
    fig.add_scatter(x=x,y=plot.hr,name='HF (bpm)',line_color='#C65A59',row=1,col=1,connectgaps=False)
    if row.sport in ['running','cycling','soccer']:
        y=1000/60/plot.speed.where(plot.speed>=1) if row.sport=='running' else plot.speed*3.6
        ylabel='Pace (min/km)' if row.sport=='running' else 'Geschwindigkeit (km/h)'
        fig.add_scatter(x=x,y=y,name=ylabel,line_color='#168B75',row=2,col=1,connectgaps=False)
        if row.sport=='running': fig.update_yaxes(autorange='reversed',row=2,col=1)
    else:
        fig.add_histogram(x=d.hr, y=d.weight_s/60, histfunc='sum',name='Minuten je Pulswert',row=2,col=1)
    fig.update_layout(height=510)
    fig.update_yaxes(title_text='bpm',row=1,col=1)
    fig.update_xaxes(title_text='Verstrichene Minuten' if row.sport!='strength' else 'Pulswert (bpm)',row=2,col=1)
    chart(fig)
    if row.sport=='running':
        b=blocks[aid].copy()
        b['Abschnitt']=np.where(b.eligible,'Für Vergleich geeignet','Ausgeschlossen')
        chart(px.scatter(b,x='pace',y='hr',color='Abschnitt',hover_data=['minute','grade','speed_cv','coverage_s'],
                         color_discrete_map={'Für Vergleich geeignet':'#168B75','Ausgeschlossen':'#BCC5CB'},
                         labels={'pace':'Pace (min/km)','hr':'HF (bpm)'},title='Minutenwerte und Qualitätsauswahl'))
        dynamics=st.selectbox('Zusätzliche Laufmessreihe',['cadence_spm','stance_time','vertical_oscillation','step_length','power','respiration'],
             format_func=lambda v:{'cadence_spm':'Schrittfrequenz (Schritte/min)','stance_time':'Bodenkontaktzeit (ms)',
                                  'vertical_oscillation':'Vertikale Bewegung (mm)','step_length':'Schrittlänge (mm)',
                                  'power':'Garmin-Laufleistung (geschätzte W)','respiration':'Atemfrequenz (Atemzüge/min)'}[v])
        ds=d.set_index('timestamp')[[dynamics]].resample('30s').median().reset_index()
        chart(px.line(ds,x='timestamp',y=dynamics,labels={'timestamp':'Zeit (UTC)'}))
        st.caption('Laufleistung ist ein Geräte-Schätzwert. Schrittfrequenz = 2 × (FIT cadence + fractional_cadence).')
    if d.altitude.notna().any():
        chart(px.line(d.iloc[::10],x='elapsed_s',y='altitude',labels={'elapsed_s':'Verstrichene Sekunden','altitude':'Höhe (m)'},title='Höhenprofil'))
    if st.checkbox('Lokale GPS-Spur anzeigen (ohne Kartenserver)',value=False):
        gps=d.dropna(subset=['lat','lon']).copy()
        if gps.empty:
            st.info('Keine GPS-Positionen vorhanden. Geschwindigkeit/Distanz können trotzdem als Geräteschätzung vorliegen.')
        else:
            # Local tangent-plane rendering: no remote tiles or coordinates sent to a map provider.
            gps['Ost (km)']=(gps.lon-gps.lon.iloc[0])*111.32*np.cos(np.deg2rad(gps.lat.mean()))
            gps['Nord (km)']=(gps.lat-gps.lat.iloc[0])*111.32
            gps.loc[gps.elapsed_s.diff().gt(10),['Ost (km)','Nord (km)']]=np.nan
            fig=px.line(gps,x='Ost (km)',y='Nord (km)',title='Relative GPS-Spur ab Start')
            fig.update_yaxes(scaleanchor='x',scaleratio=1)
            chart(fig)
    with st.expander('Garmin-Runden und Sessionfelder'):
        st.dataframe(pd.DataFrame(activity['laps']),hide_index=True)
        st.json(activity['session'])
    st.download_button('Messreihe als CSV',d.to_csv(index=False),'activity_records.csv','text/csv')

with quality:
    st.subheader('Messbarkeit sichtbar machen')
    coverage=f[['local_start','Sport','hr_coverage','gps_coverage','sample_coverage']].copy()
    coverage[['hr_coverage','gps_coverage','sample_coverage']]*=100
    st.dataframe(coverage.rename(columns={'local_start':'Beginn','hr_coverage':'HF %','gps_coverage':'GPS %','sample_coverage':'Messzeit %'}),hide_index=True,width='stretch')
    st.caption('Abdeckung bezieht sich auf die Garmin-Timerzeit und Zeitintervalle bis maximal 10 s. Kleine Abweichungen um 100 % sind durch FIT-Zeitauflösung möglich.')
    st.dataframe(f[['date','Sport','record_count','gaps_over_10s','duplicate_timestamps','timer_events']],hide_index=True,width='stretch')
    st.subheader('Importprotokoll')
    status=pd.DataFrame([{k:v for k,v in item.items() if k!='audit'} for item in files])
    status['path']=status.path.map(lambda x:Path(x).name)
    st.dataframe(status[['path','status','detail','imported_at']],hide_index=True,width='stretch')
    st.caption('Unveränderte fehlerhafte Inhalte werden nicht wiederholt dekodiert. Korrigierte Dateien erhalten einen neuen Hash. Bei Konflikten bleibt die zuerst importierte Session erhalten.')
    inventory=REPORTS/'field_inventory.csv'
    if inventory.exists():
        with st.expander('Vollständiges FIT-Feldinventar'):
            inv=pd.read_csv(inventory)
            message=st.selectbox('FIT-Nachricht',sorted(inv.message.unique()),index=sorted(inv.message.unique()).index('record'))
            st.dataframe(inv[inv.message==message],hide_index=True,width='stretch')
            st.download_button('Inventar herunterladen',inventory.read_bytes(),'field_inventory.csv','text/csv')
    st.download_button('Ausgewählte Aktivitäten als CSV',f.to_csv(index=False),'activities.csv','text/csv')

with methods:
    st.subheader('Nachvollziehbar statt scheinpräzise')
    st.markdown((Path(__file__).parent/'docs'/'METHODS.md').read_text())
