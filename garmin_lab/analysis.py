"""Explicit, conservative features. No inferred thresholds, fitness scores or ML."""
import numpy as np
import pandas as pd
from .config import TIMEZONE

NUMERIC = {
    'hr': ('heart_rate',), 'speed': ('enhanced_speed','speed'),
    'altitude': ('enhanced_altitude','altitude'), 'distance': ('distance',),
    'lat': ('position_lat',), 'lon': ('position_long',), 'power': ('power',),
    'cadence': ('cadence',), 'fractional_cadence': ('fractional_cadence',),
    'vertical_oscillation': ('vertical_oscillation',), 'stance_time': ('stance_time',),
    'step_length': ('step_length',), 'respiration': ('enhanced_respiration_rate','respiration_rate')}


def active_integral(times, events, start, end):
    """Integral of timer-active time at arbitrary timestamps; exact pause overlap."""
    changes = []
    for e in events:
        if e.get('event') == 'timer' and e.get('event_type') in ('start','stop','stop_all','stop_disable','stop_disable_all'):
            changes.append((pd.Timestamp(e['timestamp']).timestamp(), e['event_type']=='start'))
    changes.sort(key=lambda x: x[0])
    intervals = []
    active = not changes or changes[0][1] is False
    last = start
    for t, state in changes:
        t = max(start, min(end, t))
        if active and t > last:
            intervals.append((last,t))
        active, last = state, t
    if active and end > last:
        intervals.append((last,end))
    out = np.zeros(len(times))
    for lo, hi in intervals:
        out += np.clip(times-lo, 0, hi-lo)
    return out, bool(changes)


def normalize(activity, records):
    raw = pd.DataFrame(records)
    raw['timestamp'] = pd.to_datetime(raw['timestamp'], utc=True, errors='coerce')
    duplicates = int(raw['timestamp'].duplicated().sum())
    raw = raw.dropna(subset=['timestamp']).sort_values('timestamp', kind='stable').drop_duplicates('timestamp', keep='first')
    d = pd.DataFrame({'timestamp': raw['timestamp']}).reset_index(drop=True)
    for name, candidates in NUMERIC.items():
        values = pd.Series(np.nan, index=raw.index)
        for candidate in candidates:
            if candidate in raw:
                values = values.fillna(pd.to_numeric(raw[candidate], errors='coerce'))
        d[name] = values.to_numpy(dtype=float)
    d = d.replace([np.inf,-np.inf], np.nan)
    d.loc[~d.hr.between(30,240), 'hr'] = np.nan
    ceiling = 40 if activity['sport']=='cycling' else 12
    d.loc[~d.speed.between(0,ceiling), 'speed'] = np.nan
    d['lat'] *= 180 / 2**31
    d['lon'] *= 180 / 2**31
    d.loc[~d.lat.between(-90,90), 'lat'] = np.nan
    d.loc[~d.lon.between(-180,180), 'lon'] = np.nan
    start = pd.Timestamp(activity['start']).timestamp()
    end = pd.Timestamp(activity['session']['analysis_end_time']).timestamp()
    secs = d.timestamp.dt.as_unit('ns').astype('int64').to_numpy()/1e9
    next_secs = np.minimum(np.r_[secs[1:],end], end)
    dt = next_secs-secs
    before, has_events = active_integral(secs,activity['events'],start,end)
    after, _ = active_integral(next_secs,activity['events'],start,end)
    # Gaps >10 s are unknown, never forward-filled or credited as training.
    d['weight_s'] = np.where((dt>0)&(dt<=10), np.maximum(after-before,0),0)
    d['elapsed_s'] = secs-start
    d['active_s'] = before
    d['pace'] = (1000/60/d.speed).where(d.speed>=1)
    d['cadence_spm'] = 2*(d.cadence+d.fractional_cadence.fillna(0)) if activity['sport']=='running' else np.nan
    d.attrs.update(duplicate_timestamps=duplicates, large_gaps=int((dt>10).sum()), timer_events=has_events, elapsed_duration=end-start)
    return d


def weighted(values, weights):
    mask = values.notna() & weights.gt(0)
    return float(np.average(values[mask], weights=weights[mask])) if mask.any() else np.nan


def minute_blocks(d):
    rows = []
    for index,g in d.groupby((d.elapsed_s//60).astype(int)):
        good = g.hr.notna() & g.speed.notna() & g.weight_s.gt(0)
        w = g.loc[good,'weight_s']; v = g.loc[good,'speed']; h=g.loc[good,'hr']
        coverage = w.sum()
        avg = weighted(v,w)
        sd = np.sqrt(weighted((v-avg)**2,w)) if coverage else np.nan
        heights = g.dropna(subset=['altitude','distance'])
        grade = np.nan
        if len(heights)>1:
            dist = heights.distance.iloc[-1]-heights.distance.iloc[0]
            if dist>=30:
                grade = (heights.altitude.iloc[-1]-heights.altitude.iloc[0])/dist
        hr = weighted(h,w)
        rows.append(dict(minute=index, elapsed_min=index+.5, coverage_s=coverage, speed=avg,
                         hr=hr, speed_cv=sd/avg if avg>0 else np.nan, grade=grade,
                         efficiency=avg*60/hr if hr>0 else np.nan))
    b = pd.DataFrame(rows)
    if b.empty:
        return b
    b['pace'] = (1000/60/b.speed).where(b.speed>0)
    b['eligible'] = ((b.minute>=10) & (b.minute < int(d.attrs['elapsed_duration']/60-2))
                     & (b.coverage_s>=45) & b.speed.between(2,6)
                     & b.speed_cv.le(.10) & b.grade.abs().le(.02))
    return b


def summarize(activity, d):
    s = activity['session']
    timer = float(s.get('total_timer_time',0) or 0)
    elapsed = float(s.get('total_elapsed_time',0) or 0)
    measured = d.weight_s.sum()
    hr_s = d.loc[d.hr.notna(),'weight_s'].sum()
    distance = s.get('total_distance',np.nan)
    row = dict(id=activity['id'], start=pd.Timestamp(activity['start']), sport=activity['sport'],
               sub_sport=activity['sub_sport'], duration_min=timer/60, elapsed_min=elapsed/60,
               pause_min=max(elapsed-timer,0)/60, distance_km=distance/1000,
               ascent_m=s.get('total_ascent',np.nan), hr_mean=weighted(d.hr,d.weight_s),
               hr_max=d.loc[d.weight_s.gt(0),'hr'].max(), garmin_hr_mean=s.get('avg_heart_rate',np.nan),
               hr_coverage=hr_s/timer if timer else np.nan,
               sample_coverage=measured/timer if timer else np.nan,
               gps_coverage=d.loc[d.lat.notna() & d.lon.notna(),'weight_s'].sum()/timer if timer else np.nan,
               record_count=len(d), duplicate_timestamps=d.attrs['duplicate_timestamps'],
               gaps_over_10s=d.attrs['large_gaps'], timer_events=d.attrs['timer_events'],
               speed_kmh=distance/timer*3.6 if timer else np.nan,
               pace_min_km=timer/60/(distance/1000) if distance>0 and timer else np.nan,
               hf_exposure=(d.hr*d.weight_s/6000).sum(min_count=1),
               garmin_aerobic_te=s.get('total_training_effect',np.nan),
               garmin_anaerobic_te=s.get('total_anaerobic_training_effect',np.nan),
               power_mean=weighted(d.power,d.weight_s), cadence_spm=weighted(d.cadence_spm,d.weight_s),
               efficiency=np.nan, eligible_minutes=0, drift_pct=np.nan,
               drift_reason='Nur für ausreichend gleichmäßige Läufe vorgesehen.')
    # Fixed absolute bpm bins: no unmeasured physiological zones.
    for label,lo,hi in [('under100',30,100),('100_119',100,120),('120_139',120,140),('140_159',140,160),('160plus',160,241)]:
        row['hr_min_'+label]=d.loc[d.hr.ge(lo)&d.hr.lt(hi),'weight_s'].sum()/60
    row['hr_missing_min']=max(timer-hr_s,0)/60
    blocks = minute_blocks(d) if activity['sport']=='running' else pd.DataFrame()
    if not blocks.empty:
        valid=blocks[blocks.eligible]
        row['eligible_minutes']=len(valid)
        row['efficiency']=float(valid.efficiency.median()) if len(valid)>=10 else np.nan
        span = max(0,int(d.attrs['elapsed_duration']/60-2)-10)
        reason='Mindestens 20 Minuten, 80 % Abdeckung oder höchstens eine ausgeschlossene Minute in Folge nicht erfüllt.'
        if len(valid)>=20 and span>0 and len(valid)/span>=.8 and valid.minute.diff().dropna().max()<=2:
            mid=(10+int(d.attrs['elapsed_duration']/60-2))/2
            a,b=valid[valid.elapsed_min<mid],valid[valid.elapsed_min>=mid]
            if len(a)>=8 and len(b)>=8 and abs(b.speed.mean()/a.speed.mean()-1)<=.05:
                ef1=a.speed.mean()*60/a.hr.mean(); ef2=b.speed.mean()*60/b.hr.mean()
                row['drift_pct']=100*(1-ef2/ef1)
                reason='Berechnet: flache, gleichmäßige Minuten; ähnliche Geschwindigkeit beider Hälften.'
            else:
                reason='Geschwindigkeit der Hälften unterscheidet sich >5 % oder zu wenige Minuten je Hälfte.'
        row['drift_reason']=reason
    return row,blocks


def analyze(activities, records):
    rows=[]; series={}; blocks={}
    for a in activities:
        d=normalize(a,records[a['id']])
        row,b=summarize(a,d)
        rows.append(row); series[a['id']]=d; blocks[a['id']]=b
    features=pd.DataFrame(rows)
    if not features.empty:
        features['local_start']=features.start.dt.tz_convert(TIMEZONE)
        features['date']=features.local_start.dt.date
    return features,series,blocks


def daily_load(features):
    """Missing calendar days are zero *recorded* activity, never inferred rest days."""
    if features.empty:
        return pd.DataFrame()
    x=features.copy()
    x['day']=pd.to_datetime(x.date)
    d=x.groupby('day').agg(duration_min=('duration_min','sum'),hf_exposure=('hf_exposure','sum'), activities=('id','size'))
    d=d.reindex(pd.date_range(d.index.min(),d.index.max(),freq='D'),fill_value=0)
    d.index.name='day'
    d['minutes_7d']=d.duration_min.rolling(7,min_periods=7).sum()
    d['minutes_28d']=d.duration_min.rolling(28,min_periods=28).sum()
    return d.reset_index()
