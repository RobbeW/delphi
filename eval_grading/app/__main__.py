import argparse
from pathlib import Path
import webbrowser
import json
from . import core, reports, exams, panel

ROOT=Path(__file__).resolve().parents[2]; YEAR=ROOT/'eval_grading'/'2026-2027'; PRIVATE=ROOT/'eval_grading'/'private'
def discover(exam,pattern):
    """Find exactly one input file in this exam's folder under 2026-2027, ignoring other exams' folders."""
    base=YEAR/exam['inputs_dir']; others={e.EXAM['inputs_dir'] for e in exams.MODULES.values()}-{exam['inputs_dir'],''}
    files=[f for f in base.rglob(pattern) if not set(f.relative_to(YEAR).parts)&others]
    if len(files)!=1: raise ValueError('Verwacht precies één '+pattern+' in '+str(base))
    return files[0]
def main():
    parser=argparse.ArgumentParser(description='Lokale beoordeling van een toets')
    parser.add_argument('--exam',default=exams.DEFAULT,choices=sorted(exams.MODULES),help='welke toets (standaard: '+exams.DEFAULT+')')
    parser.add_argument('--workspace',type=Path,help='werkmap; standaard eval_grading/private/<toets>')
    sub=parser.add_subparsers(dest='command',required=True)
    prep=sub.add_parser('prepare'); prep.add_argument('--archive',type=Path); prep.add_argument('--scoresheet',type=Path); prep.add_argument('--content-root',type=Path); prep.add_argument('--include-unlabelled',action='store_true')
    serve=sub.add_parser('serve'); serve.add_argument('--port',type=int,default=0); serve.add_argument('--open',action='store_true')
    sub.add_parser('drafts'); release=sub.add_parser('release'); release.add_argument('--class-name',required=True); release.add_argument('--output',type=Path,required=True)
    csv=sub.add_parser('teacher-csv'); csv.add_argument('--output',type=Path,required=True)
    sub.add_parser('panel-export',help='anonieme pakketten voor de drie beoordelaars en de Director')
    sub.add_parser('panel-status',help='welke pakketten, beoordelingen en uitspraken er zijn')
    pa=sub.add_parser('panel-apply',help='Director-uitspraken controleren en (met --write) bewaren'); pa.add_argument('--write',action='store_true'); pa.add_argument('--force',action='store_true')
    a=parser.parse_args(); exam=exams.spec(a.exam); workspace=a.workspace or PRIVATE/exam['workspace']
    if a.command=='prepare':
        state=core.intake(a.archive or discover(exam,'*.zip'),a.scoresheet or discover(exam,'*.csv'),workspace,a.content_root or ROOT/exam['content_root'],a.include_unlabelled,a.exam); print('Voorbereid:',state['intake'])
    elif a.command=='panel-export': print('Panel:',panel.export(workspace),'→',panel.folder(workspace))
    elif a.command=='panel-status': print(json.dumps(panel.status(workspace),indent=1,ensure_ascii=False))
    elif a.command=='panel-apply':
        result=panel.apply(workspace,a.write,a.force)
        for problem in result['problems']: print('PROBLEEM:',problem)
        print(f"{result['verdicts']} uitspraken voor {result['students']} leerlingen; "+('bewaard als niet-goedgekeurde revisie.' if result['written'] else 'niets bewaard.' if result['problems'] else 'geldig; voeg --write toe om te bewaren.'))
        if result['problems']: raise SystemExit(1)
    elif a.command=='drafts': print('Voorlopige rapporten:',reports.drafts(workspace))
    elif a.command=='serve':
        from .server import make_server
        core.load(workspace); server=make_server(workspace,a.port); url=f'http://127.0.0.1:{server.server_port}/'; print(url,flush=True)
        if a.open: webbrowser.open(url)
        try: server.serve_forever()
        except KeyboardInterrupt: pass
        finally: server.server_close()
    else:
        data=reports.class_zip(workspace,a.class_name) if a.command=='release' else reports.teacher_csv(workspace)
        a.output.parent.mkdir(parents=True,exist_ok=True); a.output.write_bytes(data); print('Geschreven:',a.output)
if __name__=='__main__': main()
