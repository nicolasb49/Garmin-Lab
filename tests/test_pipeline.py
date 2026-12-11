from datetime import datetime, timedelta, timezone
from pathlib import Path
import hashlib
import json
import shutil

import numpy as np
import pandas as pd
import pytest
from garmin_lab.ingest import update, read_store, parse_fit, connect
from garmin_lab.analysis import normalize, summarize, daily_load
from garmin_lab.config import data_dir


def fixture_activity(minutes=40):
    start=datetime(2026,1,1,tzinfo=timezone.utc)
    a=dict(id='test',start=start.isoformat(),sport='running',sub_sport='generic',events=[],
           session=dict(analysis_end_time=(start+timedelta(minutes=minutes)).isoformat(),total_timer_time=minutes*60,
                        total_elapsed_time=minutes*60,total_distance=minutes*180))
    records=[dict(timestamp=(start+timedelta(seconds=i)).isoformat(),heart_rate=150,
                  enhanced_speed=3., enhanced_altitude=100.,distance=i*3.) for i in range(minutes*60)]
    return a,records


def test_time_weighting_and_pause():
    a,_=fixture_activity(1)
    start=pd.Timestamp(a['start'])
    a['session'].update(total_timer_time=45)
    a['events']=[dict(event='timer',event_type=t,timestamp=(start+pd.Timedelta(seconds=s)).isoformat())
                 for s,t in [(0,'start'),(5,'stop_all'),(20,'start'),(60,'stop_all')]]
    records=[dict(timestamp=(start+pd.Timedelta(seconds=t)).isoformat(),heart_rate=h)
             for t,h in [(0,100),(10,200),(20,150),(25,100),(25,200),(50,120),(59,120)]]
    d=normalize(a,records)
    assert d.attrs['duplicate_timestamps']==1
    assert d.attrs['large_gaps']==1
    assert d.weight_s.sum()==20 # 5+5+9+1, pause and 25s gap excluded
    row,_=summarize(a,d)
    assert row['hr_mean']==pytest.approx((500+750+1080+120)/20)
    assert row['hr_coverage']==pytest.approx(20/45)


def test_efficiency_and_drift():
    a,r=fixture_activity()
    d=normalize(a,r)
    row,blocks=summarize(a,d)
    assert row['efficiency']==pytest.approx(1.2)
    assert row['drift_pct']==pytest.approx(0)
    assert blocks.eligible.sum()>=20
    for rr in r[24*60:]: rr['heart_rate']=165
    row,_=summarize(a,normalize(a,r))
    assert row['drift_pct']==pytest.approx(100*(1-150/165),abs=.1)


def test_missing_height_excludes_efficiency_and_zero_hr_not_imputed():
    a,r=fixture_activity()
    for rr in r:
        rr.pop('enhanced_altitude');rr['heart_rate']=0
    row,_=summarize(a,normalize(a,r))
    assert np.isnan(row['efficiency'])
    assert np.isnan(row['hr_mean'])
    assert np.isnan(row['hf_exposure'])
    assert row['hr_coverage']==0


def test_calendar_windows():
    f=pd.DataFrame({'id':['a','b'],'date':[pd.Timestamp('2026-01-01').date(),pd.Timestamp('2026-01-08').date()],
                    'duration_min':[60.,30.],'hf_exposure':[60.,30.]})
    daily=daily_load(f)
    assert len(daily)==8
    assert daily.minutes_7d.iloc[-1]==30
    assert daily.minutes_7d.iloc[:6].isna().all()
    assert daily.minutes_28d.isna().all()


@pytest.fixture
def real_fit():
    files=sorted(data_dir().glob('*.fit'))
    if not files: pytest.skip('Keine privaten FIT-Dateien vorhanden')
    return files[0]


def test_real_ingest_idempotency_duplicate_corruption_and_raw_integrity(tmp_path, real_fit):
    raw=tmp_path/'raw';raw.mkdir();db=tmp_path/'db.sqlite'
    p=raw/'first.fit';shutil.copyfile(real_fit,p)
    before=hashlib.sha256(p.read_bytes()).hexdigest()
    first=update(raw,db)
    assert first['new_activities']==1 and first['errors']==0
    assert update(raw,db)['unchanged']==1
    shutil.copyfile(p,raw/'renamed.FIT')
    assert update(raw,db)['duplicates']==1
    (raw/'broken.fit').write_bytes(b'broken')
    assert update(raw,db)['errors']==1
    a,records,files=read_store(db)
    assert len(a)==1 and len(files)==2
    assert len(records[a[0]['id']])>100
    assert hashlib.sha256(p.read_bytes()).hexdigest()==before
    assert update(raw,db)['errors']==0
    assert update(raw,db,retry_errors=True)['errors']==1


def test_semantic_duplicate_preserves_first(tmp_path,monkeypatch):
    a,records=fixture_activity()
    a.update(session_index=0,laps=[],records=records)
    raw=tmp_path/'raw';raw.mkdir()
    (raw/'a.fit').write_bytes(b'first export')
    (raw/'b.fit').write_bytes(b'different export same session')
    monkeypatch.setattr('garmin_lab.ingest.parse_fit',lambda path:([a],{}))
    result=update(raw,tmp_path/'db.sqlite')
    assert result['new_activities']==1
    assert result['conflicts']==1
    activities,_,files=read_store(tmp_path/'db.sqlite')
    assert len(activities)==1
    assert sum(f['status']=='conflict' for f in files)==1


def test_actual_exports_session_boundaries(real_fit):
    parsed,audit=parse_fit(real_fit)
    a=parsed[0]
    d=normalize(a,a['records'])
    assert d.weight_s.sum()>a['session']['total_timer_time']*.95
    assert audit['messages']['record']>100
