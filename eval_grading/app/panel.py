"""Grading panel: anonymous packets for three Claude graders and a Director, and safe import of the verdicts.

Flow (all files live in the private workspace, under panel/):
  1. export  - the local pipeline (interpreter, tests, proposals) has already run during `prepare`.
               This writes one packet per exercise with anonymous keys and name-scrubbed code.
  2. graders - three Claude Code agents (low, medium, high effort) write grades/<level>/<exercise>.json.
  3. director- one Claude Code agent reads the packet and the three grades and writes final/<exercise>.json.
  4. apply   - validates the Director's verdicts against the rubric and stores them as an unapproved
               revision; nothing is marked as checked. Panel notes are kept for the review studio.
               The export is bound by panel/case.json (SHA-256 over packets, key map and student revisions);
               apply refuses when any of those changed. Every written run keeps panel/audit/<digest>.json.

No student code is executed by the LLM agents, and no names, e-mail addresses or account ids leave the workspace.
"""
import copy
import json
import os
import re
import secrets
import tempfile
from pathlib import Path

from . import agreement, core, exams

LEVELS = ('laag', 'midden', 'hoog')
GRADED = ('leesbaarheid', 'programmeerconcepten', 'wiskundeconcepten')
ACTOR = 'Claude-panel (Director)'
REASON = 'Panelvoorstel: drie beoordelaars en een Director; nog na te kijken door de leerkracht'
PARTICLES = {'van', 'de', 'der', 'den', 'ten', 'ter', 'te', 'le', 'la', 'du', 'da', 'di', 'vanden', 'vander', 'von', 'el', 'al', 'het'}
RUBRIC = Path(__file__).parents[1] / 'panel' / 'RUBRIEK.md'
EMAIL = re.compile(r'[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}')


def atomic_text(path, text):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix='.panel-')
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        f.write(text)
    os.replace(tmp, path)


def folder(workspace):
    return Path(workspace) / 'panel'


def name_tokens(state):
    tokens = set()
    for s in state['students']:
        for part in re.split(r'[\s\-]+', s['name']):
            if len(part) >= 3 and part.lower() not in PARTICLES:
                tokens.add(part)
    return tokens


def submission_scrubber(state):
    """Filter known names and usernames, and email addresses, from learner text."""
    names = name_tokens(state)
    roster = core.rows(Path(state['binding']['scoresheet_path']).read_bytes())
    for row in roster:
        username = (row.get('username') or '').strip()
        if username and not username.isdecimal():
            names.add(username)
    alternation = '|'.join(re.escape(token) for token in sorted(names, key=lambda s: (-len(s), s)))
    body = r'(?<!\w)(?:' + alternation + r')(?!\w)'
    # Comments and string literals: any capitalisation. Code: only as written, so `max(` or `mark = 3`
    # stay readable for the graders when a learner is called Max or Mark.
    loose = re.compile(body, re.IGNORECASE) if names else None
    strict = re.compile(body) if names else None

    def scrub(code, source=True):
        """source=False: plain text such as program output, filtered in any capitalisation."""
        code = EMAIL.sub('[email]', code)
        if not names:
            return code, 0
        if not source:
            return loose.subn('[naam]', code)
        out, hits, last = [], 0, 0
        for m in LITERAL.finditer(code):
            part, n = strict.subn('[naam]', code[last:m.start()])
            lit, k = _literal(m, loose, strict)
            out += [part, lit]; hits += n + k; last = m.end()
        part, n = strict.subn('[naam]', code[last:])
        out.append(part)
        return ''.join(out), hits + n

    return scrub


# Python comments and string literals, with an optional prefix such as f, r, b or rb.
LITERAL = re.compile(r'#[^\n]*|(?P<prefix>\b[rRbBuUfF]{1,2})?(?P<q>\'\'\'|"""|\'|")(?P<body>(?:\\.|(?!(?P=q)).)*?)(?P=q)', re.S)


def _literal(m, loose, strict):
    """Scrub one comment or string; the {...} fields of an f-string are code."""
    text = m.group()
    if 'f' not in (m.group('prefix') or '').lower():
        return loose.subn('[naam]', text)
    parts, hits = [], 0
    for i, piece in enumerate(re.split(r'(\{[^{}]*\})', text)):
        piece, n = (strict if i % 2 else loose).subn('[naam]', piece)
        parts.append(piece); hits += n
    return ''.join(parts), hits


def scrub_evidence(value, scrub):
    if isinstance(value, dict):
        return {key: scrub_evidence(item, scrub) for key, item in value.items()}
    if isinstance(value, list):
        return [scrub_evidence(item, scrub) for item in value]
    return scrub(value, source=False)[0] if isinstance(value, str) else value


def _keymap(path):
    return json.loads(path.read_text()) if path.exists() else {}


def export(workspace, content_root=None):
    workspace = Path(workspace)
    state = core.load(workspace)
    exam = core.exam_of(state)
    baseline = json.loads((workspace / 'baseline.json').read_text())
    root = Path(content_root or state['binding']['content_root'])
    out = folder(workspace)
    (out / 'packets').mkdir(parents=True, exist_ok=True, mode=0o700)
    keymap_path = out / 'keymap.json'
    keymap = _keymap(keymap_path)                      # key -> "student_id:exercise_id"
    reverse = {v: k for k, v in keymap.items()}
    scrub = submission_scrubber(state)
    rubric = RUBRIC.read_text(encoding='utf-8')
    summary = {'packets': 0, 'submissions': 0, 'names_scrubbed': 0}
    for spec in exam['exercises']:
        tests, _ = core.tests_for(root, spec['folder'])
        submissions = []
        for student in baseline['students']:
            e = next(x for x in student['exercises'] if x['id'] == spec['id'])
            if e['source']['state'] != 'submitted':
                continue                                   # not started: 0 by rule, nothing to grade
            ref = student['id'] + ':' + spec['id']
            key = reverse.get(ref)
            if key is None:
                key = secrets.token_hex(5)
                while key in keymap: key = secrets.token_hex(5)
                keymap[key] = ref; reverse[ref] = key
            code, n = scrub(e['source']['code'])
            summary['names_scrubbed'] += n
            d = e['diagnostics']
            probes = d.get('math_probes') or {}
            submissions.append({
                'key': key,
                'dodona_status': e['source']['status'],
                'program_starts': d.get('syntax_error_line') is None,
                'syntax_error_line': d.get('syntax_error_line'),
                'conditional_else_lines': d.get('conditional_else_lines', []),
                'code': code,
                'local_pipeline': scrub_evidence({
                    'proposal': {k: {'points': c['points'], 'rationale': c['rationale']} for k, c in e['criteria'].items()},
                    'tests': d.get('local_tests'),
                    'math_probes': {k: probes.get(k) for k in ('tested', 'passed', 'partial', 'unsupported', 'first_failure')} if probes else None,
                    'structure': d.get('structural_review'),
                }, scrub),
            })
        target = out / 'packets' / (spec['id'] + '.json')
        if not submissions:                                # nothing submitted for this exercise: no packet, no agents
            target.unlink(missing_ok=True); continue
        packet = {'exam': exam['id'], 'exercise_id': spec['id'], 'title': spec['title'],
                  'maxima': dict(zip(exam['dimensions'], spec['maxima'])),
                  'levels': {k: exams.levels(m, k) for k, m in zip(exam['dimensions'], spec['maxima'])},
                  'description_md': (root / spec['folder'] / 'description' / 'description.nl.md').read_text(encoding='utf-8'),
                  'reference_solution': (root / spec['folder'] / 'solution' / 'solution.nl.py').read_text(encoding='utf-8'),
                  'public_tests': [{'stdin': i, 'stdout': o} for i, o in tests],
                  'rubric_md': rubric, 'submissions': submissions}
        atomic_text(target, json.dumps(packet, ensure_ascii=False, indent=1))
        summary['packets'] += 1; summary['submissions'] += len(submissions)
    core.atomic(keymap_path, keymap)
    summary['case_id'] = write_case(workspace, state)['case_id']
    return summary


def case_inputs(workspace, state):
    """Canonical input of one panel case: packet digests, key map digest and the revisions of the students in it."""
    out = folder(workspace)
    keymap = _keymap(out / 'keymap.json')
    students = {ref.partition(':')[0] for ref in keymap.values()}
    return {'exam': core.exam_of(state)['id'],
            'packets': {p.stem: core.digest(p.read_bytes()) for p in sorted((out / 'packets').glob('*.json'))},
            'keymap_sha256': core.digest(core.encoded(keymap)),
            'revisions': {s['id']: s['revision'] for s in state['students'] if s['id'] in students}}


def write_case(workspace, state):
    inputs = case_inputs(workspace, state)
    case = {'case_id': core.digest(core.encoded(inputs)), **inputs}
    core.atomic(folder(workspace) / 'case.json', case)
    return case


def check_case(workspace, state):
    """Problems when packets, key map or student revisions differ from the export (contract C1)."""
    path = folder(workspace) / 'case.json'
    if not path.is_file():
        return ['Geen exportrecord (panel/case.json): voer panel-export opnieuw uit']
    try:
        case = json.loads(path.read_text(encoding='utf-8'))
        recorded = {k: case[k] for k in ('exam', 'packets', 'keymap_sha256', 'revisions')}
    except (ValueError, KeyError, TypeError):
        return ['Exportrecord onleesbaar: voer panel-export opnieuw uit']
    if case.get('case_id') != core.digest(core.encoded(recorded)):
        return ['Exportrecord is gewijzigd: voer panel-export opnieuw uit']
    now = case_inputs(workspace, state)
    problems = []
    changed = sorted(e for e in recorded['packets'].keys() | now['packets'].keys() if recorded['packets'].get(e) != now['packets'].get(e))
    if changed:
        problems.append('Pakket gewijzigd sinds de export: ' + ', '.join(changed))
    if recorded['keymap_sha256'] != now['keymap_sha256']:
        problems.append('Sleutelkaart gewijzigd sinds de export')
    moved = sorted(k for k in recorded['revisions'].keys() | now['revisions'].keys() if recorded['revisions'].get(k) != now['revisions'].get(k))
    if moved:
        problems.append(f'Revisie van {len(moved)} leerling(en) gewijzigd sinds de export; exporteer opnieuw')
    if recorded['exam'] != now['exam']:
        problems.append('Andere toets dan bij de export')
    return problems


def status(workspace):
    out = folder(workspace)
    packets = sorted(p.stem for p in (out / 'packets').glob('*.json'))
    row = lambda kind: {p: (out / kind / (p + '.json')).exists() for p in packets}
    return {'packets': packets, **{'grades-' + l: row('grades/' + l) for l in LEVELS}, 'final': row('final')}


def load_keyed_rows(path):
    data = json.loads(path.read_text(encoding='utf-8'))
    if not isinstance(data, list):
        raise ValueError(f'{path.name}: verwacht een JSON-lijst')
    records = {}
    for row in data:
        if not isinstance(row, dict) or not isinstance(row.get('key'), str) or not row['key']:
            raise ValueError(f'{path.name}: ongeldige inzendingssleutel')
        if row['key'] in records:
            raise ValueError(f'{path.name}: dubbele inzendingssleutel')
        records[row['key']] = row
    return records


def audit(workspace):
    """Require exact coverage before using panel agreement as review evidence."""
    out = folder(workspace)
    state = core.load(workspace)
    exam = core.exam_of(state)
    maxima = {e['id']: dict(zip(exam['dimensions'], e['maxima'])) for e in exam['exercises']}
    keymap = _keymap(out / 'keymap.json')
    expected = {(s['id'], e['id']) for s in state['students'] for e in s['exercises']
                if e['source']['state'] == 'submitted'}
    seen = set()
    for path in sorted((out / 'packets').glob('*.json')):
        packet = json.loads(path.read_text(encoding='utf-8'))
        eid = path.stem
        if eid not in maxima or packet.get('exam') != exam['id'] or packet.get('exercise_id') != eid:
            raise ValueError(f'{eid}: pakket hoort bij een andere toets of oefening')
        keys = [s['key'] for s in packet['submissions']]
        if len(keys) != len(set(keys)) or not keys:
            raise ValueError(f'{eid}: leeg pakket of dubbele inzendingssleutel')
        for key in keys:
            sid, _, exercise_id = keymap.get(key, '').partition(':')
            pair = (sid, exercise_id)
            if exercise_id != eid or pair not in expected or pair in seen:
                raise ValueError(f'{eid}: pakket en privé-sleutelkaart komen niet overeen')
            seen.add(pair)
        for book in (*(out / 'grades' / level / path.name for level in LEVELS), out / 'final' / path.name):
            if not book.is_file():
                raise ValueError(f'{eid}: beoordeling ontbreekt in {book.parent.name}')
            rows = load_keyed_rows(book)
            if rows.keys() != set(keys):
                raise ValueError(f'{eid}: onvolledige of extra inzendingen in {book.parent.name}')
            for row in rows.values():
                for criterion in GRADED:
                    grade = row.get(criterion)
                    points = grade.get('points') if isinstance(grade, dict) else None
                    if type(points) not in (int, float) or points not in exams.levels(maxima[eid][criterion], criterion):
                        raise ValueError(f'{eid}: ongeldig puntniveau in {book.parent.name} voor {criterion}')
    if seen != expected:
        raise ValueError(f'Panelpakketten ontbreken voor {len(expected - seen)} inzending(en)')
    _, notes, problems = validate(workspace)
    if problems:
        raise ValueError('Paneluitspraak ongeldig: ' + '; '.join(problems[:5]))
    return notes


def validate(workspace):
    """Check every Director verdict against its packet and the rubric. Returns (verdicts, notes, problems)."""
    out = folder(workspace)
    state = core.load(workspace)
    exam = core.exam_of(state)
    keymap = _keymap(out / 'keymap.json')
    students = {s['id']: s for s in state['students']}
    verdicts, notes, problems = [], [], []
    for packet_path in sorted((out / 'packets').glob('*.json')):
        packet = json.loads(packet_path.read_text(encoding='utf-8'))
        eid = packet['exercise_id']
        final_path = out / 'final' / (eid + '.json')
        if not final_path.exists():
            problems.append(f'{eid}: geen Director-uitspraak'); continue
        final = load_keyed_rows(final_path)
        grades = {l: load_keyed_rows(out / 'grades' / l / (eid + '.json')) if (out / 'grades' / l / (eid + '.json')).exists() else {} for l in LEVELS}
        for sub in packet['submissions']:
            key = sub['key']; v = final.get(key)
            if v is None: problems.append(f'{eid} {key}: ontbreekt bij de Director'); continue
            sid, _ = keymap[key].split(':')
            exercise = next(x for x in students[sid]['exercises'] if x['id'] == eid)
            for k in GRADED:
                c = exercise['criteria'][k]
                try: points, rationale = v[k]['points'], v[k]['rationale'].strip()
                except (KeyError, TypeError, AttributeError): problems.append(f'{eid} {key} {k}: onvolledig'); continue
                if points not in exams.levels(c['max'], k): problems.append(f'{eid} {key} {k}: niveau {points} niet toegelaten (max {c["max"]:g})')
                if k == 'programmeerconcepten' and points == c['max'] and not sub['program_starts']: problems.append(f'{eid} {key}: volle programmeerpunten voor een programma dat niet start')
                if k == 'programmeerconcepten' and sub['conditional_else_lines'] and points is not None and points > c['max'] / 2: problems.append(f'{eid} {key}: voorwaarde achter else, programmeren boven de helft')
                if len(rationale) < 10: problems.append(f'{eid} {key} {k}: motivatie te kort')
            fb = v.get('feedback') or {}
            if any(len(str(fb.get(x, '')).strip()) < 10 for x in ('strength', 'improve')): problems.append(f'{eid} {key}: feedback te kort')
            for who, row in (('Director', v), *((l, grades[l][key]) for l in LEVELS if key in grades[l])):
                if any(x in row and not (isinstance(row[x], str) and row[x].strip()) for x in ('model', 'effort')):
                    problems.append(f'{eid} {key}: model of effort van {who} moet tekst zijn')
            verdicts.append((sid, eid, v))
            note = {'student_id': sid, 'exercise_id': eid, 'director_note': str(v.get('director_note', '')).strip(),
                    'levels': {k: exams.levels(exercise['criteria'][k]['max'], k) for k in GRADED},
                    'graders': {l: ({k: grades[l][key][k]['points'] for k in GRADED} if key in grades[l] and all(isinstance(grades[l][key].get(k), dict) and 'points' in grades[l][key][k] for k in GRADED) else None) for l in LEVELS},
                    'final': {k: v[k]['points'] for k in GRADED if isinstance(v.get(k), dict) and 'points' in v[k]}}
            note['class'] = agreement.classify(note)
            if note['class'] != 'unanimous' and len(note['director_note']) < agreement.MIN_NOTE:
                problems.append(f"{eid} {key}: {note['class']} geval: de Director moet in director_note minstens {agreement.MIN_NOTE} tekens uitleggen waarom het afgewezen advies minder overtuigt")
            notes.append(note)
    return verdicts, notes, problems


def reply_files(workspace):
    """Digests and rows of every grader and Director file of the current packets."""
    out = folder(workspace)
    files, graders, director, meta = {}, {l: {} for l in LEVELS}, {}, {}
    for packet in sorted((out / 'packets').glob('*.json')):
        eid = packet.stem
        for who, path in (*((l, out / 'grades' / l / packet.name) for l in LEVELS), ('director', out / 'final' / packet.name)):
            rows = json.loads(path.read_text(encoding='utf-8'))
            files[path.relative_to(out).as_posix()] = core.digest(path.read_bytes())
            (director if who == 'director' else graders[who])[eid] = rows
            found = {x: next((r[x] for r in rows if isinstance(r.get(x), str)), None) for x in ('model', 'effort')}
            if any(found.values()):
                meta.setdefault(who, {})[eid] = {k: v for k, v in found.items() if v}
    return files, graders, director, meta


def write_audit(workspace, case, verdicts, keymap, replies, classes=None):
    """Keep this run next to the earlier ones; an existing audit is never overwritten."""
    out = folder(workspace)
    files, graders, director, meta = replies
    classes = classes or {}
    digest = core.digest(core.encoded({'case_id': case['case_id'], 'graders': graders, 'director': director}))
    target = out / 'audit' / (digest + '.json')
    if not target.exists():
        core.atomic(target, {'format': 'delphi-panel-audit-v1', 'digest': digest, 'case_id': case['case_id'], 'exam': case['exam'],
                             'files': files, 'meta': meta, 'graders': graders, 'director': director,
                             'verdicts': [{'student_id': sid, 'exercise_id': eid,
                                           'key': next((k for k, ref in keymap.items() if ref == sid + ':' + eid), None),
                                           **({'class': classes[sid, eid]} if (sid, eid) in classes else {})}
                                          for sid, eid, _ in verdicts]})
    core.atomic(out / 'latest.json', {'digest': digest, 'case_id': case['case_id']})
    return digest


def apply(workspace, write=False, force=False):
    workspace = Path(workspace)
    verdicts, notes, problems = validate(workspace)
    state = core.load(workspace)
    problems = check_case(workspace, state) + problems
    by_student = {}
    for sid, eid, v in verdicts: by_student.setdefault(sid, []).append((eid, v))
    teacher_touched = sorted(s['name'] for s in state['students'] if s['id'] in by_student
                             and any(not h['actor'].startswith('Claude') for h in s['history']))
    if teacher_touched and not force:
        problems.append('Door de leerkracht bewaard, niet overschreven (gebruik --force om toch te schrijven): ' + ', '.join(teacher_touched))
    result = {'verdicts': len(verdicts), 'students': len(by_student), 'problems': problems, 'written': False}
    if problems or not write:
        return result
    case = json.loads((folder(workspace) / 'case.json').read_text(encoding='utf-8'))
    replies = reply_files(workspace)            # read before any revision changes, so the audit holds what was validated
    for sid, items in by_student.items():
        student = next(s for s in core.load(workspace)['students'] if s['id'] == sid)
        exercises = copy.deepcopy(student['exercises'])
        for eid, v in items:
            e = next(x for x in exercises if x['id'] == eid)
            for k in GRADED:
                e['criteria'][k].update(points=v[k]['points'], rationale=v[k]['rationale'].strip(), checked=False)
            e['feedback'] = {'strength': v['feedback']['strength'].strip(), 'improve': v['feedback']['improve'].strip()}
        core.save_review(workspace, sid, student['revision'], ACTOR, exercises, attested=False, approve=False, reason=REASON)
    panel_notes = {}
    for n in notes:
        panel_notes.setdefault(n['student_id'], {})[n['exercise_id']] = {k: n[k] for k in ('director_note', 'graders', 'final', 'class')}
    classes = {(n['student_id'], n['exercise_id']): n['class'] for n in notes}
    result['audit'] = write_audit(workspace, case, verdicts, _keymap(folder(workspace) / 'keymap.json'), replies, classes)
    core.atomic(folder(workspace) / 'notes.json', panel_notes)
    result['written'] = True
    return result


def notes_for(workspace):
    path = folder(workspace) / 'notes.json'
    return json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}
