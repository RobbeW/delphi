"""Private manifest intake and revisioned teacher review."""
import ast
import csv
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import tempfile
import zipfile
from .rubric import DIMENSIONS
from .evaluator import run, parse_source
from . import exams, gates

FORMAT = 'delphi-grading-v1'
def digest(data): return hashlib.sha256(data).hexdigest()
def encoded(value): return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',',':')).encode()
def engine_hash(exam_id=exams.DEFAULT):
    files=[Path(__file__),Path(__file__).with_name('evaluator.py')]+exams.source_files(exam_id)
    return digest(encoded({str(f.relative_to(Path(__file__).parent)):digest(f.read_bytes()) for f in files}))
def rubric_hash(exam): return digest(encoded(exam))
def exam_of(state): return exams.spec(state.get('binding',{}).get('exam',exams.DEFAULT))
def atomic(path, value):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix='.grading-')
    try:
        with os.fdopen(fd,'wb') as f:
            f.write(encoded(value)); f.flush(); os.fsync(f.fileno())
        os.replace(tmp,path)
    finally:
        if os.path.exists(tmp): os.unlink(tmp)
def rows(data):
    reader=csv.DictReader(io.StringIO(data.decode('utf-8-sig'), newline=''))
    if not reader.fieldnames or len(reader.fieldnames)!=len(set(reader.fieldnames)): raise ValueError('Ongeldige CSV-kolommen')
    result=list(reader)
    if any(None in row for row in result): raise ValueError('Ongeldige CSV-rij')
    return result

def tests_for(content_root, folder):
    text=(Path(content_root)/folder/'evaluation/tests.yaml').read_text(encoding='utf-8')
    tests=[]; inp=None
    lines=iter(text.splitlines())
    for line in lines:
        m=re.match(r'^\s*-?\s*(stdin|stdout):\s*(.+)$',line)
        if not m: continue
        raw=m.group(2)
        while raw.startswith(('"',"'")) and not raw.endswith(raw[0]):
            try: raw += ' ' + next(lines).strip()
            except StopIteration: raise ValueError('Onvolledige publieke test') from None
        try: v=ast.literal_eval(raw)
        except (ValueError,SyntaxError): raise ValueError('Niet-ondersteunde publieke testnotatie')
        if not isinstance(v,str): raise ValueError('Niet-ondersteunde publieke testwaarde')
        if m.group(1)=='stdin': inp=v
        elif inp is not None: tests.append((inp,v)); inp=None
    if not tests or inp is not None: raise ValueError('Ongeldige publieke tests')
    return tests, text

def proposal(code,status,exercise,tests,confirmed,enrich):
    title,maxima=exercise['title'],exercise['maxima']
    try:
        tree=parse_source(code); nodes=list(ast.walk(tree)); syntax=None
    except SyntaxError as exc: nodes=[]; syntax=exc.lineno
    lines=lambda typ: sorted({n.lineno for n in nodes if isinstance(n,typ) and hasattr(n,'lineno')})[:12]
    checks=[]
    if nodes:
        for input_,expected in tests:
            result=run(code,input_)
            checks.append({'state':result['state'], 'passed':result.get('output')==expected if result['state']=='ok' else None})
    diagnostics={'syntax_error_line':syntax,'if_lines':lines(ast.If),'calculation_lines':lines(ast.BinOp),'assignment_lines':lines((ast.Assign,ast.AugAssign,ast.AnnAssign)), 'local_tests':{'provenance':'door de leerkracht bevestigde tests' if confirmed else 'lokale diagnostiek; bronversie niet bevestigd','total':len(tests),'passed':sum(c['passed'] is True for c in checks),'failed':sum(c['passed'] is False for c in checks),'unresolved':sum(c['passed'] is None for c in checks) if checks else len(tests)}}
    def criterion(maximum,points,rationale): return {'max':maximum,'points':points,'rationale':rationale,'checked':False}
    fp = maxima[0] if status=='correct' else 0 if status in ('wrong','runtime error','compilation error','unstarted') else None
    functional_reasons={'correct':'Je programma geeft de juiste uitvoer.',
                        'wrong':'Je programma geeft nog niet altijd de juiste uitvoer.',
                        'runtime error':'Je programma stopt met een foutmelding.',
                        'compilation error':'Je programma start niet door een fout in de schrijfwijze of inspringing.',
                        'unstarted':'Je hebt deze oefening niet ingediend.'}
    f=criterion(maxima[0],fp,functional_reasons.get(status,'De werking van je programma moet nog beoordeeld worden.'))
    l=criterion(maxima[1],None,'De namen en inspringing moeten nog worden nagekeken.')
    p=criterion(maxima[2],None,'De invoer en voorwaarden moeten nog worden nagekeken.')
    m=criterion(maxima[3],None,'De berekeningen moeten nog worden nagekeken.')
    if not code.strip():
        strength='Er is geen uitgewerkte oplossing beschikbaar om te bespreken.'
    elif syntax: strength='Je hebt een aanzet ingediend. Controleer de schrijfwijze rond regel '+str(syntax)+'.'
    else: strength='Je hebt een oplossing uitgewerkt.'
    criteria=dict(zip(DIMENSIONS,(f,l,p,m)))
    feedback={'strength':strength,'improve':'Controleer je oplossing voor '+title+'.'}
    diagnostics.update(enrich(code,exercise,tests,criteria,feedback))
    return diagnostics,criteria,feedback

def intake(archive,scoresheet,workspace,content_root,include_unlabelled=False,exam_id=exams.DEFAULT):
    workspace=Path(workspace); a=Path(archive).read_bytes(); s=Path(scoresheet).read_bytes()
    module=exams.get(exam_id); exam=module.EXAM; status_columns=exam['export']=='dodona-status'
    public={}; public_hash={}
    for e in exam['exercises']:
        public[e['id']],txt=tests_for(content_root,e['folder']); public_hash[e['id']]=digest(txt.encode())
    binding={'exam':exam_id,'archive_sha256':digest(a),'scoresheet_sha256':digest(s),'rubric_sha256':rubric_hash(exam),'engine_sha256':engine_hash(exam_id),'public_tests_sha256':public_hash,'include_unlabelled':bool(include_unlabelled),'content_root':str(Path(content_root).resolve()),'archive_path':str(Path(archive).resolve()),'scoresheet_path':str(Path(scoresheet).resolve())}
    workspace.mkdir(parents=True,exist_ok=True,mode=0o700)
    with open(workspace/'.lock','a+b') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        if (workspace/'baseline.json').exists() and not (workspace/'state.json').exists(): raise ValueError('Onvolledige bestaande beoordeling')
        if (workspace/'state.json').exists():
            state=load(workspace)
            if state['binding']!=binding: raise ValueError('Bestaande beoordeling heeft andere bronbindingen')
            return state
        roster=rows(s); roster=[r for r in roster if r.get('id','').lower() not in ('maximum','max','maxima')]
        byid={r['id']:r for r in roster}
        if len(byid)!=len(roster) or not all(byid): raise ValueError('Dubbele of ontbrekende account-ID')
        with zipfile.ZipFile(io.BytesIO(a)) as z:
            infos=z.infolist(); paths=[i.filename for i in infos]
            if len(paths)!=len({p.casefold() for p in paths}) or len(infos)>10000 or sum(i.file_size for i in infos)>100_000_000: raise ValueError('Ongeldig archief')
            for i in infos:
                p=PurePosixPath(i.filename)
                if p.is_absolute() or '..' in p.parts or '\\' in i.filename or re.match(r'^[A-Za-z]:',i.filename) or i.flag_bits&1 or ((i.external_attr>>16)&0o170000)==0o120000 or i.file_size>1_000_000: raise ValueError('Onveilig archiefpad of bestand')
            manifests=[p for p in paths if p.lower().endswith('.csv')]
            if len(manifests)!=1: raise ValueError('Eén manifest vereist')
            manifest=rows(z.read(manifests[0])); mapping={}; usedpaths=set(); submissions=set(); exids={}; excluded=[]
            titles={e.get('export_name',e['title']):e for e in exam['exercises']}
            for r in manifest:
                if not all(r.get(k) for k in ('filename','id','status','submission_id','exercise_id','created_at','name_nl')): raise ValueError('Onvolledig manifest')
                if not status_columns and r['id'] not in byid and not r.get('labels') and r['name_nl'] in titles and r['filename'] in paths and r['filename'] not in usedpaths:
                    # An account without class label that is missing from the scoresheet (for example the teacher's own test run).
                    excluded.append(r['submission_id']); usedpaths.add(r['filename']); continue
                if r['id'] not in byid or r['name_nl'] not in titles: raise ValueError('Onbekend account of oefening')
                k=(r['id'],r['name_nl']); path=r['filename']
                if k in mapping or path in usedpaths or r['submission_id'] in submissions or path not in paths or not path.endswith('.py'): raise ValueError('Dubbele of ontbrekende inzending')
                if r['exercise_id'] in exids and exids[r['exercise_id']]!=r['name_nl']: raise ValueError('Dubbele oefening-ID')
                exids[r['exercise_id']]=r['name_nl']
                account=byid[r['id']]
                if any(r.get(k)!=account.get(k) for k in ('username','first_name','last_name','email')) or (status_columns and account.get('Status '+r['name_nl'])!=r['status']): raise ValueError('Manifest en scoresheet verschillen')
                mapping[k]=r; usedpaths.add(path); submissions.add(r['submission_id'])
            if usedpaths!={p for p in paths if p.endswith('.py')}: raise ValueError('Bronnen en manifest verschillen')
            students=[]
            for account in roster:
                if not include_unlabelled and not account.get('labels'): continue
                exercises=[]
                for e in exam['exercises']:
                    slug,title,name=e['id'],e['title'],e.get('export_name',e['title'])
                    record=mapping.get((account['id'],name))
                    if status_columns:
                        status=account.get('Status '+name,'')
                        if record is None and status!='unstarted': raise ValueError('Status zonder inzending')
                        if record and status=='unstarted': raise ValueError('Inzending met status niet gestart')
                        if account.get(name) not in ('0','1') or (account[name]=='1') != (status=='correct'): raise ValueError('Ongeldige platformscore')
                    else:
                        status=record['status'] if record else 'unstarted'
                        try: platform_max=float(account[name+' Max'])
                        except (KeyError,ValueError): raise ValueError('Scoresheet mist het maximum voor '+name) from None
                        if platform_max!=sum(e['maxima']): raise ValueError('Maximum in de scoresheet verschilt van de rubric voor '+name)
                    code=z.read(record['filename']).decode('utf-8-sig') if record else ''
                    diag,criteria,feedback=proposal(code,status,e,public[slug],slug in exam['confirmed_tests'],module.enrich)
                    exercises.append({'id':slug,'title':title,'source':{'state':'submitted' if record else 'not_submitted','code':code,'sha256':digest(code.encode()),'status':status,'submission_id':record['submission_id'] if record else None},'diagnostics':diag,'criteria':criteria,'feedback':feedback})
                students.append({'id':digest((binding['archive_sha256']+':'+account['id']).encode())[:24],'name':(account.get('first_name','')+' '+account.get('last_name','')).strip(),'class_name':account.get('labels',''),'revision':0,'attested':False,'approved_revision':None,'history':[],'exercises':exercises})
        state={'format':FORMAT,'binding':binding,'students':students,'intake':{'accounts':len(roster),'unlabelled':sum(not r.get('labels') for r in roster),'included':len(students),'excluded_submissions':len(excluded)}}
        atomic(workspace/'baseline.json',state); atomic(workspace/'state.json',state)
        return state

def immutable(student):
    return [(e['id'],e['title'],e['source'],e['diagnostics'],{k:v['max'] for k,v in e['criteria'].items()}) for e in student['exercises']]
def load(workspace,verify=True):
    workspace=Path(workspace); state=json.loads((workspace/'state.json').read_text()); base=json.loads((workspace/'baseline.json').read_text())
    if verify:
        if state['format']!=FORMAT or state['binding']!=base['binding'] or len(state['students'])!=len(base['students']): raise ValueError('Bronbinding ongeldig')
        if digest(Path(state['binding']['archive_path']).read_bytes())!=state['binding']['archive_sha256'] or digest(Path(state['binding']['scoresheet_path']).read_bytes())!=state['binding']['scoresheet_sha256']: raise ValueError('Invoerbestanden gewijzigd')
        exam_id=state['binding'].get('exam',exams.DEFAULT); exam=exams.spec(exam_id)
        if state['binding']['rubric_sha256']!=rubric_hash(exam): raise ValueError('Rubric gewijzigd')
        if state['binding'].get('engine_sha256')!=engine_hash(exam_id): raise ValueError('Beoordelingslogica gewijzigd; gebruik een nieuwe werkmap en behoud het vorige dossier')
        for e in exam['exercises']:
            _,txt=tests_for(state['binding']['content_root'],e['folder'])
            if digest(txt.encode())!=state['binding']['public_tests_sha256'][e['id']]: raise ValueError('Publieke tests gewijzigd')
        for s,b in zip(state['students'],base['students']):
            if any(e['source']['sha256']!=digest(e['source']['code'].encode()) for e in b['exercises']): raise ValueError('Broncode gewijzigd')
            if any(s[k]!=b[k] for k in ('id','name','class_name')) or immutable(s)!=immutable(b): raise ValueError('Onveranderlijk bewijs gewijzigd')
    return state

def save_review(workspace,student_id,expected_revision,actor,exercises,attested=False,approve=False,reason='Nakijken',waived=False):
    workspace=Path(workspace)
    with open(workspace/'.lock','a+b') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX); state=load(workspace); dimensions=exam_of(state)['dimensions']
        student=next((s for s in state['students'] if s['id']==student_id),None)
        if student is None: raise ValueError('Onbekende leerling')
        if type(expected_revision) is not int or student['revision']!=expected_revision: raise ValueError('Verouderde revisie')
        if not isinstance(actor,str) or not actor.strip() or not isinstance(reason,str) or not reason.strip(): raise ValueError('Naam en reden vereist')
        candidate=dict(student,exercises=exercises)
        try:
            if immutable(candidate)!=immutable(student): raise ValueError('Bewijs of maxima gewijzigd')
            for e in exercises:
                if set(e)!= {'id','title','source','diagnostics','criteria','feedback'} or set(e['criteria'])!=set(dimensions) or set(e['feedback'])!={'strength','improve'}: raise ValueError('Ongeldige beoordeling')
                if any(not isinstance(v,str) or len(v)>10000 for v in e['feedback'].values()): raise ValueError('Ongeldige feedback')
                for key,c in e['criteria'].items():
                    if set(c)!={'max','points','rationale','checked'} or type(c['checked']) is not bool or not isinstance(c['rationale'],str) or len(c['rationale'])>10000: raise ValueError('Ongeldig criterium')
                    allowed=exams.levels(c['max'],key)
                    if c['points'] is not None and (type(c['points']) not in (int,float) or c['points'] not in allowed): raise ValueError('Ongeldig puntniveau')
                    if approve and ((not c['checked'] and not waived) or c['points'] is None or len(c['rationale'].strip())<10): raise ValueError('Alle criteria moeten nagekeken en gemotiveerd zijn')
            if type(attested) is not bool or type(approve) is not bool or type(waived) is not bool or waived and not approve or approve and not attested and not waived: raise ValueError('Bronbevestiging vereist')
            if approve:
                blockers=gates.approval_blockers(workspace,candidate,exam_of(state))
                if blockers: raise ValueError('Goedkeuring geblokkeerd: '+'; '.join(blockers))
        except (KeyError,TypeError,AttributeError): raise ValueError('Ongeldige beoordeling') from None
        student['exercises']=exercises; student['revision']+=1; student['attested']=attested; student['approved_revision']=student['revision'] if approve else None
        student['history'].append({'revision':student['revision'],'actor':actor,'reason':reason,'approved':approve,**({'human_review':'waived'} if waived else {})})
        atomic(workspace/'state.json',state); return student

def totals(student):
    criteria=[c for e in student['exercises'] for c in e['criteria'].values()]; earned=sum(c['points'] for c in criteria if c['points'] is not None); pending=sum(c['max'] for c in criteria if c['points'] is None); maximum=sum(c['max'] for c in criteria)
    return {'earned':earned,'pending':pending,'maximum':maximum,'range':[earned,earned+pending]}
def waiver_of(student):
    """The history entry that released the current revision without human review, if any."""
    history=student.get('history') or []; last=history[-1] if history else None
    if last and last.get('human_review')=='waived' and last.get('revision')==student['revision']==student['approved_revision']: return last
    return None
def is_approved(student):
    if student['approved_revision'] is None or student['approved_revision']!=student['revision']: return False
    criteria=[c for e in student['exercises'] for c in e['criteria'].values()]
    if not all(c['points'] is not None and len(c['rationale'].strip())>=10 for c in criteria): return False
    return bool(waiver_of(student) or (student['attested'] and all(c['checked'] for c in criteria)))
