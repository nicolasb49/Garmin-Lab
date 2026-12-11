"""Read-only FIT ingestion. SQLite transactions are the source of derived truth."""
from collections import Counter, defaultdict
from datetime import datetime, timezone, timedelta
from pathlib import Path
import hashlib
import json
import sqlite3
import warnings

import fitdecode

SCHEMA_VERSION = "1"
PARSER_VERSION = "1"


def dumps(value):
    return json.dumps(value, default=lambda x: x.isoformat() if isinstance(x, datetime) else str(x), ensure_ascii=False, allow_nan=False)


def connect(path):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(path, timeout=60)
    con.execute("PRAGMA foreign_keys=ON")
    con.execute("PRAGMA journal_mode=WAL")
    con.executescript('''
    CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS files(
        sha256 TEXT PRIMARY KEY, first_path TEXT, status TEXT, detail TEXT,
        imported_at TEXT, parser_version TEXT, audit TEXT);
    CREATE TABLE IF NOT EXISTS paths(path TEXT PRIMARY KEY, sha256 TEXT, size INTEGER, mtime_ns INTEGER);
    CREATE TABLE IF NOT EXISTS activities(
        id TEXT PRIMARY KEY, source_sha TEXT REFERENCES files(sha256), session_index INTEGER,
        start TEXT, sport TEXT, sub_sport TEXT, session TEXT, events TEXT, laps TEXT);
    CREATE TABLE IF NOT EXISTS records(
        activity_id TEXT REFERENCES activities(id), seq INTEGER, payload TEXT,
        PRIMARY KEY(activity_id, seq));
    ''')
    old = con.execute("SELECT value FROM meta WHERE key='schema_version'").fetchone()
    if old and old[0] != SCHEMA_VERSION:
        con.close()
        raise RuntimeError("Datenbankschema inkompatibel. README: Neuaufbau aus Rohdaten.")
    con.execute("INSERT OR IGNORE INTO meta VALUES ('schema_version',?)", (SCHEMA_VERSION,))
    con.commit()
    return con


def parse_fit(path):
    sessions, records, events, laps = [], [], [], []
    counts = Counter()
    fields = defaultdict(lambda: defaultdict(lambda: {"present": 0, "units": None}))
    with warnings.catch_warnings(record=True) as caught:
        with fitdecode.FitReader(path, check_crc=fitdecode.CrcCheck.RAISE,
                                 error_handling=fitdecode.ErrorHandling.RAISE) as fit:
            for frame in fit:
                if not isinstance(frame, fitdecode.FitDataMessage):
                    continue
                counts[frame.name] += 1
                row = {}
                for f in frame.fields:
                    item = fields[frame.name][f.name]
                    item["present"] += int(f.value is not None)
                    item["units"] = f.units
                    if f.value is not None:
                        row[f.name] = f.value
                target = {"session": sessions, "record": records, "event": events, "lap": laps}.get(frame.name)
                if target is not None:
                    target.append(row)
    if not sessions:
        raise ValueError("Keine session-Nachricht: keine importierbare Aktivität.")
    if not records:
        raise ValueError("Keine record-Messreihen vorhanden.")
    parsed = []
    for i, s in enumerate(sessions):
        start = s.get("start_time")
        duration = s.get("total_elapsed_time")
        end = start + timedelta(seconds=float(duration)) if isinstance(start, datetime) and duration else None
        if not isinstance(start, datetime) or not isinstance(end, datetime) or end <= start:
            raise ValueError("Ungültige Session-Zeitgrenzen.")
        sport = "strength" if s.get("sub_sport") == "strength_training" else str(s.get("sport", "unknown"))
        sub = str(s.get("sub_sport", "generic"))
        # Natural identity catches re-exports with different binary contents. Conflicts are visible.
        identity = hashlib.sha256(f"{start.isoformat()}|{sport}|{sub}".encode()).hexdigest()[:24]
        next_start = min((x['start_time'] for x in sessions if x.get('start_time', start) > start), default=None)
        rr = [r for r in records if isinstance(r.get("timestamp"), datetime)
              and start <= r['timestamp'] <= end and (next_start is None or r['timestamp'] < next_start)]
        if not rr:
            raise ValueError(f"Session {i} enthält keine zuordenbaren Zeitstempel.")
        ee = [e for e in events if isinstance(e.get('timestamp'), datetime) and start <= e['timestamp'] <= end]
        ll = [l for l in laps if isinstance(l.get('start_time'), datetime) and start <= l['start_time'] < end]
        s["analysis_end_time"] = end.isoformat()
        parsed.append(dict(id=identity, start=start.isoformat(), sport=sport, sub_sport=sub,
                           session=s, records=rr, events=ee, laps=ll, session_index=i))
    return parsed, {"messages": counts, "fields": fields, "warnings": [str(x.message) for x in caught]}


def update(raw_dir, db_path, retry_errors=False):
    raw_dir = Path(raw_dir).resolve()
    if not raw_dir.is_dir():
        raise FileNotFoundError(f"Eingangsordner fehlt: {raw_dir}")
    result = Counter(new_files=0, new_activities=0, unchanged=0, duplicates=0, errors=0, conflicts=0)
    con = connect(db_path)
    try:
        if retry_errors:
            with con:
                con.execute("DELETE FROM files WHERE status='error'")
        for path in sorted(p for p in raw_dir.rglob('*') if p.is_file() and p.suffix.lower() == '.fit'):
            # Hash every file: renamed/copy files and changed contents are detected reliably.
            stat = path.stat()
            sha = hashlib.sha256(path.read_bytes()).hexdigest()
            with con:
                prior_path = con.execute('SELECT sha256 FROM paths WHERE path=?', (str(path),)).fetchone()
                known = con.execute('SELECT status FROM files WHERE sha256=?', (sha,)).fetchone()
                con.execute('INSERT OR REPLACE INTO paths VALUES (?,?,?,?)', (str(path), sha, stat.st_size, stat.st_mtime_ns))
                if known:
                    result['unchanged' if prior_path and prior_path[0] == sha else 'duplicates'] += 1
                    continue
                now = datetime.now(timezone.utc).isoformat()
                try:
                    parsed, audit = parse_fit(path)
                    # Ensure the parsed bytes still correspond to the hash (manual copy in progress).
                    if hashlib.sha256(path.read_bytes()).hexdigest() != sha:
                        raise ValueError("Datei wurde während des Imports geändert. Nach Kopierende erneut aktualisieren.")
                except Exception as exc:
                    con.execute('INSERT INTO files VALUES (?,?,?,?,?,?,?)',
                                (sha, str(path), 'error', f'{type(exc).__name__}: {exc}', now, PARSER_VERSION, '{}'))
                    result['errors'] += 1
                    continue
                con.execute('INSERT INTO files VALUES (?,?,?,?,?,?,?)', (sha, str(path), 'ok', '', now, PARSER_VERSION, dumps(audit)))
                duplicates = []
                for a in parsed:
                    existing = con.execute('SELECT source_sha FROM activities WHERE id=?', (a['id'],)).fetchone()
                    if existing:
                        duplicates.append(a['id'])
                        result['conflicts'] += 1
                        continue
                    con.execute('INSERT INTO activities VALUES (?,?,?,?,?,?,?,?,?)',
                                (a['id'], sha, a['session_index'], a['start'], a['sport'], a['sub_sport'],
                                 dumps(a['session']), dumps(a['events']), dumps(a['laps'])))
                    con.executemany('INSERT INTO records VALUES (?,?,?)',
                                    ((a['id'], j, dumps(r)) for j, r in enumerate(a['records'])))
                    result['new_activities'] += 1
                if duplicates:
                    con.execute('UPDATE files SET status=?,detail=? WHERE sha256=?',
                                ('conflict', 'Gleicher Start/Sport/Subsport: bestehende Session behalten: ' + ', '.join(duplicates), sha))
                result['new_files'] += 1
        with con:
            con.execute("INSERT OR REPLACE INTO meta VALUES ('last_update',?)", (datetime.now(timezone.utc).isoformat(),))
    finally:
        con.close()
    return dict(result)


def read_store(db_path):
    con = connect(db_path)
    try:
        acts = []
        for row in con.execute('SELECT id,source_sha,start,sport,sub_sport,session,events,laps FROM activities ORDER BY start'):
            aid, sha, start, sport, sub, session, events, laps = row
            acts.append(dict(id=aid, source_sha=sha, start=start, sport=sport, sub_sport=sub,
                             session=json.loads(session), events=json.loads(events), laps=json.loads(laps)))
        records = defaultdict(list)
        for aid, payload in con.execute('SELECT activity_id,payload FROM records ORDER BY activity_id,seq'):
            records[aid].append(json.loads(payload))
        files = [dict(zip(['sha256','path','status','detail','imported_at','audit'], r))
                 for r in con.execute('SELECT sha256,first_path,status,detail,imported_at,audit FROM files')]
        return acts, records, files
    finally:
        con.close()
