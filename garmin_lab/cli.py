import argparse
import json
from .config import DB,REPORTS,data_dir
from .ingest import update
from .report import export_reports


def main():
    p=argparse.ArgumentParser(description='Garmin Lab – neue FIT-Dateien importieren und Auswertungen aktualisieren')
    p.add_argument('command',choices=['update','report'])
    p.add_argument('--data',default=str(data_dir()),help='FIT-Eingangsordner (rekursiv)')
    p.add_argument('--db',default=str(DB),help='SQLite-Ausgabedatei')
    p.add_argument('--reports',default=str(REPORTS),help='Berichtsordner')
    p.add_argument('--retry-errors',action='store_true',help='Fehlgeschlagene Dateien erneut versuchen')
    args=p.parse_args()
    result={}
    if args.command=='update':
        result=update(args.data,args.db,retry_errors=args.retry_errors)
        print(json.dumps(result,indent=2,ensure_ascii=False))
    features=export_reports(args.db,args.reports)
    print(f'{len(features)} Aktivitäten; Berichte: {args.reports}')
    if result.get('errors'):
        raise SystemExit(1)


if __name__=='__main__':
    main()
