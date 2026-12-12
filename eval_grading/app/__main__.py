import argparse
from pathlib import Path
import webbrowser
import json
from . import core, reports, exams, panel, review, prep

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
    pr=sub.add_parser('prepare'); pr.add_argument('--archive',type=Path); pr.add_argument('--scoresheet',type=Path); pr.add_argument('--content-root',type=Path); pr.add_argument('--include-unlabelled',action='store_true')
    serve=sub.add_parser('serve'); serve.add_argument('--port',type=int,default=0); serve.add_argument('--open',action='store_true')
    sub.add_parser('drafts'); release=sub.add_parser('release'); release.add_argument('--class-name',required=True); release.add_argument('--output',type=Path,required=True)
    csv=sub.add_parser('teacher-csv'); csv.add_argument('--output',type=Path,required=True)
    sub.add_parser('panel-export',help='anonieme pakketten voor de drie beoordelaars en de Director')
    sub.add_parser('panel-status',help='welke pakketten, beoordelingen en uitspraken er zijn')
    pa=sub.add_parser('panel-apply',help='Director-uitspraken controleren en (met --write) bewaren'); pa.add_argument('--write',action='store_true'); pa.add_argument('--force',action='store_true')
    sub.add_parser('panel-audit', help='controleer de dekking en tel unanieme en betwiste paneluitspraken')
    au = sub.add_parser('approve-unreviewed', help='alleen op uitdrukkelijke opdracht van de leerkracht: goedkeuren zonder menselijke controle')
    au.add_argument('--student', action='append', default=[], help='leerling-ID (herhaalbaar)')
    au.add_argument('--all', action='store_true', help='alle leerlingen')
    au.add_argument('--confirmed-by', required=True, help='naam van wie de controle overslaat')
    au.add_argument('--reason', required=True, help='reden (minstens 10 tekens)')
    rx = sub.add_parser('review-export', help='schrijf een blinde Co-Director-ronde in de private werkmap')
    rx.add_argument('--round', required=True, help='unieke rondenaam')
    rx.add_argument('--stage', required=True, choices=review.STAGES)
    rx.add_argument('--pass-mark', type=float, help='slaaggrens op de schaal van de toets, standaard de helft')
    rx.add_argument('--margin', type=float, default=1, help='marge rond de slaaggrens voor de blinde ronde')
    rx.add_argument('--seed', default='v1', help='vaste keuze voor reproduceerbare steekproeven')
    rx.add_argument('--sample-size', type=int, help='aantal leerlingen voor de SD-steekproef')
    rx.add_argument('--exercise', action='append', default=[], help='oefening-ID voor Director-controle of blinde steekproef')
    rx.add_argument('--per-exercise', type=int, default=6, help='maximum aantal extra unanieme inzendingen per oefening')
    rx.add_argument('--student', action='append', default=[], help='leerling-ID voor ronde 2 op verzoek van de leerkracht (herhaalbaar)')
    rs = sub.add_parser('review-sample', help='trek en bewaar de gelaagde steekproef (reviews/sample.json)')
    rs.add_argument('--seed', default='v1'); rs.add_argument('--sample-size', type=int)
    rs.add_argument('--replace', action='store_true', help='bewust opnieuw trekken; de oude steekproef blijft bewaard'); rs.add_argument('--reason', help='reden voor --replace')
    ra = sub.add_parser('review-apply', help='ronde 2: controleer drie beoordelaars en de Co-Director en (met --write) bewaar')
    ra.add_argument('--round', required=True); ra.add_argument('--write', action='store_true'); ra.add_argument('--force', action='store_true')
    rw = sub.add_parser('review-waive', help='alleen de leerkracht: een verschuldigde ronde 2 vrijstellen')
    rw.add_argument('--student', required=True); rw.add_argument('--confirmed-by', required=True); rw.add_argument('--reason', required=True)
    rc = sub.add_parser('review-compare', help='vergelijk voorstellen en rapporteer de score-impact')
    rc.add_argument('--round', required=True)
    rc.add_argument('--grades', required=True, type=Path, help='JSON met de onafhankelijke beoordelingen')
    rc.add_argument('--verified', type=Path, help='JSON met een beslissing en bewijs voor elk verschil')
    db = sub.add_parser('dashboard', help='offline feedbackpagina voor leerlingen (versleutelde kaarten per leerling)')
    db.add_argument('--roster', type=Path, required=True, help='klaslijst: Smartschool-profiel (.docx), een map of een CSV')
    db.add_argument('--class', dest='classes', action='append', default=[], metavar='KLAS', help='alleen deze klas (herhaalbaar)')
    db.add_argument('--title', help='titel van de pagina; standaard de titel van de toets')
    db.add_argument('--output', type=Path, help='standaard <werkmap>/reports/dashboard/feedback-dashboard.html')
    db.add_argument('--include-pending', action='store_true', help='voorlopige controleversie met ook niet-goedgekeurde beoordelingen')
    db.add_argument('--without-pdf', action='store_true', help='bouw de pagina zonder de gecombineerde PDF per leerling (kleiner bestand)')
    pi=sub.add_parser('prep-index',help='koppel de examenvoorbereiding (klas-PDF\'s "Feedback - KLAS - TOETS.pdf") aan leerlingen'); pi.add_argument('--prep',type=Path,required=True,help='map met de voorbereidings-PDF\'s')
    sub.add_parser('prep-status',help='stand van de koppeling van de examenvoorbereiding')
    a=parser.parse_args(); exam=exams.spec(a.exam); workspace=a.workspace or PRIVATE/exam['workspace']
    if a.command=='prepare':
        state=core.intake(a.archive or discover(exam,'*.zip'),a.scoresheet or discover(exam,'*.csv'),workspace,a.content_root or ROOT/exam['content_root'],a.include_unlabelled,a.exam); print('Voorbereid:',state['intake'])
    elif a.command=='panel-export': print('Panel:',panel.export(workspace),'→',panel.folder(workspace))
    elif a.command=='panel-status': print(json.dumps(panel.status(workspace),indent=1,ensure_ascii=False))
    elif a.command in ('panel-audit', 'review-export', 'review-compare', 'review-sample', 'review-apply', 'review-waive'):
        try:
            if a.command == 'panel-audit':
                result = review.panel_counts(panel.audit(workspace))
            elif a.command == 'review-export':
                result = review.export(workspace, a.round, a.stage, pass_mark=a.pass_mark, margin=a.margin,
                                       seed=a.seed, sample_size=a.sample_size, exercises=a.exercise,
                                       per_exercise=a.per_exercise, students=a.student)
                print('Blinde pakketten:', review.round_folder(workspace, a.round) / 'blind')
            elif a.command == 'review-sample':
                result = review.sample(workspace, a.seed, a.sample_size, a.replace, a.reason)
            elif a.command == 'review-waive':
                result = review.waive(workspace, a.student, a.confirmed_by, a.reason)
            elif a.command == 'review-apply':
                result = review.apply_round2(workspace, a.round, a.write, a.force)
                for problem in result['problems']: print('PROBLEEM:', problem)
                if result['problems']:
                    print(json.dumps(result, indent=1, ensure_ascii=False)); raise SystemExit(1)
            else:
                result = review.compare(workspace, a.round, a.grades, a.verified)
                print('Vergelijking voor de leerkracht:', review.round_folder(workspace, a.round) / 'teacher' / 'comparison.json')
        except (ValueError, OSError) as exc:
            parser.exit(1, f'{exc}\n')
        print(json.dumps(result, indent=1, ensure_ascii=False))
    elif a.command=='approve-unreviewed':
        if bool(a.student)==a.all: parser.exit(2,'Geef --student ID (herhaalbaar) of --all.\n')
        try: done=review.approve_unreviewed(workspace,None if a.all else a.student,a.confirmed_by,a.reason)
        except (ValueError,OSError) as exc: parser.exit(1,f'{exc}\n')
        print(f"{len(done['approved'])} leerling(en) vrijgegeven zonder menselijke controle door {a.confirmed_by}; {len(done['already_approved'])} al goedgekeurd.")
    elif a.command=='panel-apply':
        result=panel.apply(workspace,a.write,a.force)
        for problem in result['problems']: print('PROBLEEM:',problem)
        print(f"{result['verdicts']} uitspraken voor {result['students']} leerlingen; "+('bewaard als niet-goedgekeurde revisie.' if result['written'] else 'niets bewaard.' if result['problems'] else 'geldig; voeg --write toe om te bewaren.'))
        if result['problems']: raise SystemExit(1)
    elif a.command=='dashboard':
        from . import dashboard
        try: done=dashboard.build(workspace,a.roster,a.output,class_names=a.classes,title=a.title,include_pending=a.include_pending,with_pdf=not a.without_pdf)
        except (ValueError,OSError) as exc: parser.exit(1,f'{exc}\n')
        print('Pagina:',done['dashboard']); print('Koppelverslag (privé, niet delen):',done['matchReport'])
        print(f"{done['learnerCards']} feedbackkaarten ({done['provisionalCards']} voorlopig) · {done['rosterWithoutReview']} leerlingen zonder kaart · {done['unmatchedReviews']} niet gekoppelde beoordelingen · {done['conflicts']} dubbele koppelingen · {done['skipped']['nietGoedgekeurd']} niet goedgekeurd overgeslagen")
        mb=done['bytes']/1_000_000
        print(f"Paginagrootte: {mb:.1f} MB"+(f" · met {done['pdfs']} gecombineerde PDF's (voorlopige PDF's zijn gemarkeerd als voorbeeld)" if done['withPdf'] else ' · zonder PDF\'s (--without-pdf)'))
        if mb>25: print('WAARSCHUWING: de pagina is groter dan 25 MB en kan traag openen of te groot zijn voor het schoolplatform. Maak per klas een aparte pagina met --class KLAS.')
    elif a.command=='prep-index':
        try: done=prep.index(workspace,a.prep)
        except (ValueError,OSError) as exc: parser.exit(1,f'{exc}\n')
        print(f"{len(done['students'])} gekoppeld · {len(done['unmatched'])} niet gekoppelde reeksen · {len(done['ambiguous'])} dubbelzinnig · {len(done['without_prep'])} leerlingen zonder voorbereiding · {len(done['none'])} bewust zonder")
        print('Koppelverslag (privé, niet delen):',prep.folder(workspace)/'koppeling.md')
    elif a.command=='prep-status': print(json.dumps(prep.status(workspace),indent=1,ensure_ascii=False))
    elif a.command=='drafts':
        if not prep.has_index(workspace): print(prep.NO_INDEX_NOTICE)
        print('Voorlopige rapporten (drie PDF\'s en de gecombineerde PDF per leerling):',reports.drafts(workspace))
    elif a.command=='serve':
        from .server import make_server
        core.load(workspace)
        if not prep.has_index(workspace): print(prep.NO_INDEX_NOTICE)
        server=make_server(workspace,a.port); url=f'http://127.0.0.1:{server.server_port}/'; print(url,flush=True)
        if a.open: webbrowser.open(url)
        try: server.serve_forever()
        except KeyboardInterrupt: pass
        finally: server.server_close()
    else:
        if a.command=='release' and not prep.has_index(workspace): print(prep.NO_INDEX_NOTICE)
        try: data=reports.class_zip(workspace,a.class_name) if a.command=='release' else reports.teacher_csv(workspace)
        except ValueError as exc: parser.exit(1,f'{exc}\n')
        a.output.parent.mkdir(parents=True,exist_ok=True); a.output.write_bytes(data); print('Geschreven:',a.output)
if __name__=='__main__': main()
