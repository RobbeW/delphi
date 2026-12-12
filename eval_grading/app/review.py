"""Private, revision-bound Co-Director review rounds for prepared exams."""

from bisect import bisect_right
from collections import Counter, defaultdict
import copy
from fractions import Fraction
import fcntl
import json
import math
from pathlib import Path
import re
import secrets
from statistics import mean, pstdev
import tempfile

from . import core, exams, gates, panel
from .agreement import classify, MIN_NOTE, GRADERS


STAGES = ('director', 'below-pass', 'blind', 'stratified', 'round2')
ACTOR2 = 'Claude-panel (Co-Director)'
REASON2 = 'Ronde 2: drie nieuwe beoordelaars en een Co-Director; nog na te kijken door de leerkracht'
CUTS = (-2, -1, 0, 1, 2)
BANDS = ('onder -2 SD', '-2 tot -1 SD', '-1 SD tot gemiddelde',
         'gemiddelde tot +1 SD', '+1 tot +2 SD', 'vanaf +2 SD')


def round_folder(workspace, round_id):
    if not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}', round_id):
        raise ValueError('Gebruik een korte rondenaam met letters, cijfers, - of _.')
    out = Path(workspace) / 'reviews' / round_id
    if out.parent.is_symlink() or out.is_symlink() or (out / 'teacher').is_symlink():
        raise ValueError('Bewaar de ronde rechtstreeks in de private werkmap.')
    return out


def ranked(values, seed):
    return sorted(values, key=lambda value: core.digest(core.encoded([seed, value])))


def score_bands(totals, sample_size, seed):
    """Use population SD and proportional largest-remainder allocation."""
    average = mean(totals.values())
    sd = pstdev(totals.values())
    membership = {sid: bisect_right(CUTS, (score - average) / sd if sd else 0)
                  for sid, score in totals.items()}
    population = Counter(membership.values())
    quotas = [Fraction(sample_size * population[i], len(totals)) for i in range(len(BANDS))]
    seats = [int(quota) for quota in quotas]
    order = sorted(range(len(BANDS)), key=lambda i: (-(quotas[i] - seats[i]), -population[i], i))
    for i in order[:sample_size - sum(seats)]:
        seats[i] += 1
    # Give a small populated band a place when the size allows full band coverage.
    if sample_size >= len(population):
        for i in sorted(population):
            if not seats[i]:
                donor = max((j for j in population if seats[j] > 1), key=lambda j: (seats[j] - quotas[j], seats[j], -j))
                seats[donor] -= 1
                seats[i] += 1
    chosen = set()
    for i, count in enumerate(seats):
        chosen.update(ranked([sid for sid, band in membership.items() if band == i], seed)[:count])
    return chosen, {'mean': average, 'population_sd': sd, 'membership': membership,
                    'bands': [{'label': label, 'population': population[i], 'sample': seats[i]}
                              for i, label in enumerate(BANDS)]}


def unanimous(note):
    return classify(note) == 'unanimous'


def panel_counts(notes):
    """Per exercise: unanimous, disputed (disputed + major) and major, by level distance (contract C3)."""
    totals = Counter(n['exercise_id'] for n in notes)
    classes = defaultdict(Counter)
    for n in notes:
        classes[n['exercise_id']][classify(n)] += 1
    return {eid: {'submissions': total, 'unanimous': classes[eid]['unanimous'],
                  'disputed': classes[eid]['disputed'] + classes[eid]['major'], 'major': classes[eid]['major']}
            for eid, total in totals.items()}


def approve_unreviewed(workspace, student_ids, confirmed_by, reason):
    """Opt-in skip of the human check (contract C8). The gates and the completeness checks stay in force."""
    workspace = Path(workspace)
    if not isinstance(confirmed_by, str) or len(confirmed_by.strip()) < 2 or not isinstance(reason, str) or len(reason.strip()) < 10:
        raise ValueError('Geef een naam (--confirmed-by) en een reden van minstens 10 tekens (--reason).')
    state = core.load(workspace)
    exam = core.exam_of(state)
    wanted = None if student_ids is None else set(student_ids)
    known = {s['id'] for s in state['students']}
    if wanted is not None and wanted - known:
        raise ValueError('Onbekende leerling-ID.')
    todo, skipped, refusals = [], [], []
    for s in state['students']:
        if wanted is not None and s['id'] not in wanted:
            continue
        if core.is_approved(s):
            skipped.append(s['id']); continue
        why = []
        if core.totals(s)['pending']:
            why.append('open punten')
        if any(c['points'] is not None and len(c['rationale'].strip()) < 10 for e in s['exercises'] for c in e['criteria'].values()):
            why.append('motivatie korter dan 10 tekens')
        why += gates.approval_blockers(workspace, s, exam)
        if why:
            refusals.append(f"{s['id']}: " + '; '.join(why))
        todo.append(s)
    if refusals:
        raise ValueError('Niets goedgekeurd. ' + ' | '.join(refusals))
    for s in todo:
        core.save_review(workspace, s['id'], s['revision'], confirmed_by.strip(), copy.deepcopy(s['exercises']),
                         attested=False, approve=True, reason=reason.strip(), waived=True)
    return {'approved': [s['id'] for s in todo], 'already_approved': skipped}


def blind_sample(notes, students, exam, exercises, excluded, per_exercise, seed):
    picks = set()
    for eid in exercises:
        spec = exams.exercise(exam, eid)
        maximum = dict(zip(exam['dimensions'], spec['maxima']))
        groups = defaultdict(list)
        for n in notes:
            sid = n['student_id']
            if n['exercise_id'] != eid or sid in excluded or not unanimous(n):
                continue
            votes = next(iter(n['graders'].values()))
            full = all(votes[key] == maximum[key] for key in panel.GRADED)
            groups[(students[sid]['class_name'], full)].append(sid)
        # Alternate available class and rubric-level groups, without replacement.
        ranked_groups = [ranked(groups[group], (seed, eid)) for group in sorted(groups)]
        interleaved = [sid for depth in range(max(map(len, ranked_groups), default=0))
                       for group in ranked_groups for sid in group[depth:depth + 1]]
        picks.update((sid, eid) for sid in interleaved[:per_exercise])
    return picks


def export(workspace, round_id, stage, *, pass_mark=None, margin=1, seed='v1',
           sample_size=None, exercises=(), per_exercise=6, students=()):
    workspace = Path(workspace)
    requested = list(students)
    out = round_folder(workspace, round_id)
    with (workspace / '.lock').open('a+b') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if out.exists():
            raise ValueError('Deze ronde bestaat al. Gebruik een nieuwe naam om het beoordelingsmoment vast te leggen.')
        state = core.load(workspace)
        exam = core.exam_of(state)
        students = {s['id']: s for s in state['students']}
        totals = {sid: core.totals(s) for sid, s in students.items()}
        maximum = sum(sum(e['maxima']) for e in exam['exercises'])
        pass_mark = maximum / 2 if pass_mark is None else pass_mark
        exercise_ids = [e['id'] for e in exam['exercises']]
        if stage not in STAGES or not students or not 0 <= pass_mark <= maximum:
            raise ValueError('Ongeldige ronde, lege groep of ongeldige slaaggrens.')
        if not math.isfinite(margin) or margin < 0 or per_exercise < 0 or set(exercises) - set(exercise_ids):
            raise ValueError('Ongeldige marge, oefening of steekproefgrootte.')
        if stage != 'director' and any(t['pending'] for t in totals.values()):
            raise ValueError('Vul de open scores in voordat je leerlingen op totaalscore selecteert.')
        if stage == 'round2':
            return _export_round2(workspace, out, state, exam, students_by_id=students, extra=requested,
                                  seed=seed, pass_mark=pass_mark, margin=margin)
        sample = set()
        details = {}
        if stage == 'director':
            notes = panel.audit(workspace)
            details['panel'] = panel_counts(notes)
            ids = set(students)
        elif stage == 'below-pass':
            ids = {sid for sid, t in totals.items() if t['earned'] < pass_mark}
        elif stage == 'blind':
            ids = {sid for sid, t in totals.items() if abs(t['earned'] - pass_mark) <= margin}
            if per_exercise:
                notes = panel.audit(workspace)
                by_exercise = panel_counts(notes)
                focus = dict.fromkeys(exercises) if exercises else sorted(by_exercise, key=lambda eid: (
                    -Fraction(by_exercise[eid]['disputed'], by_exercise[eid]['submissions']), eid))[:2]
                sample = blind_sample(notes, students, exam, focus, ids, per_exercise, seed)
        else:
            size = max(1, round(len(students) / 3)) if sample_size is None else sample_size
            if not 1 <= size <= len(students):
                raise ValueError('Kies een steekproefgrootte tussen 1 en het aantal leerlingen.')
            ids, details = score_bands({sid: t['earned'] for sid, t in totals.items()}, size, seed)
        selected_exercises = exercises if stage == 'director' and exercises else exercise_ids
        chosen = {(sid, eid) for sid in ids for eid in selected_exercises} | sample
        if not chosen:
            raise ValueError('Deze selectie bevat geen oefeningen.')
        summary = {'stage': stage, 'students': len({sid for sid, _ in chosen}), 'cases': len(chosen),
                   'cohort_students': len(ids), 'sampled_cases': len(sample), 'pass_mark': pass_mark}
        _write_round(out, state, exam, chosen, sample, seed, summary, details)
    return summary


def _write_round(out, state, exam, chosen, sample, seed, summary, details, round1=None, workspace=None):
    root = Path(state['binding']['content_root'])
    scrub = panel.submission_scrubber(state)
    lookup = {(s['id'], e['id']): e for s in state['students'] for e in s['exercises']}
    by_exercise = defaultdict(list)
    crosswalk = {}
    for sid, eid in sorted(chosen):
        exercise = lookup[sid, eid]
        key = secrets.token_hex(12)
        while key in crosswalk:
            key = secrets.token_hex(12)
        crosswalk[key] = {'student_id': sid, 'exercise_id': eid, 'sampled': (sid, eid) in sample}
        diagnostics = exercise['diagnostics']
        local = diagnostics['local_tests']
        by_exercise[eid].append({'key': key, 'submitted': exercise['source']['state'] == 'submitted',
                                 'code': scrub(exercise['source']['code'])[0],
                                 'syntax_error_line': diagnostics['syntax_error_line'],
                                 'conditional_else_lines': diagnostics.get('conditional_else_lines', []),
                                 'test_counts': {k: local[k] for k in ('total', 'passed', 'failed', 'unresolved')}})
    rubric = panel.RUBRIC.read_text(encoding='utf-8')
    out.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with tempfile.TemporaryDirectory(prefix='.review-', dir=out.parent) as temp:
        prepared = Path(temp) / 'round'
        packets = {}
        for eid, submissions in by_exercise.items():
            spec = exams.exercise(exam, eid)
            directory = root / spec['folder']
            tests, _ = core.tests_for(root, spec['folder'])
            packet = {'exercise_id': eid, 'title': spec['title'], 'rubric_md': rubric,
                      'description_md': (directory / 'description/description.nl.md').read_text(encoding='utf-8'),
                      'reference_solution': (directory / 'solution/solution.nl.py').read_text(encoding='utf-8'),
                      'public_tests': [{'stdin': i, 'stdout': o} for i, o in tests],
                      'levels': {k: exams.levels(m, k) for k, m in zip(exam['dimensions'], spec['maxima']) if k in panel.GRADED},
                      'submissions': sorted(submissions, key=lambda row: row['key'])}
            filename = eid + '.json'
            core.atomic(prepared / 'blind' / filename, packet)
            packets[filename] = core.digest((prepared / 'blind' / filename).read_bytes())
        plan = {**summary, **details, 'seed': seed, 'state_sha256': core.digest(core.encoded(state)),
                'packets': packets, 'cases_by_key': crosswalk}
        if round1 is not None:
            plan.pop('state_sha256')
            for filename in packets:
                packet = json.loads((prepared / 'blind' / filename).read_text(encoding='utf-8'))
                packet['submissions'] = [{**sub, 'round1': round1.get((crosswalk[sub['key']]['student_id'], packet['exercise_id']))}
                                         for sub in packet['submissions']]
                packet['round1_note'] = 'round1 is de beslissing van de Director in ronde 1; bepaal zelf per criterium wat klopt.'
                core.atomic(prepared / 'codirector' / filename, packet)
            plan['codirector_packets'] = {f: core.digest((prepared / 'codirector' / f).read_bytes()) for f in packets}
            inputs = round2_inputs(prepared, state, exam, crosswalk, workspace)
            plan['case_id'] = core.digest(core.encoded(inputs))
            core.atomic(prepared / 'teacher' / 'case.json', {'case_id': plan['case_id'], **inputs})
        core.atomic(prepared / 'teacher' / 'plan.json', plan)
        prepared.rename(out)


def proposed_scores(grades, plan, students):
    keys = plan['cases_by_key']
    if grades.keys() != keys.keys():
        raise ValueError('Het resultaat moet precies één beoordeling per uitgegeven sleutel bevatten.')
    changes = []
    for key, link in keys.items():
        sid, eid = link['student_id'], link['exercise_id']
        exercise = next(e for e in students[sid]['exercises'] if e['id'] == eid)
        row = grades[key]
        if row.get('exercise_id', eid) != eid or 'functioneel' in row:
            raise ValueError(f'{key}: verkeerde oefening of voorstel voor werking')
        for criterion in panel.GRADED:
            grade = row.get(criterion)
            if not isinstance(grade, dict):
                raise ValueError(f'{key}: voorstel ontbreekt voor {criterion}')
            points, rationale = grade.get('points'), grade.get('rationale')
            current = exercise['criteria'][criterion]
            maximum = current['max']
            diagnostic = exercise['diagnostics']
            if type(points) not in (int, float) or points not in exams.levels(maximum, criterion):
                raise ValueError(f'{key}: ongeldig puntniveau voor {criterion}')
            if not isinstance(rationale, str) or not 10 <= len(rationale.strip()) <= 10000:
                raise ValueError(f'{key}: ongeldige motivatie voor {criterion}')
            if exercise['source']['state'] != 'submitted' and points != 0:
                raise ValueError(f'{key}: geen punten zonder inzending')
            if criterion == 'programmeerconcepten' and maximum > 0 and points == maximum and (
                    diagnostic.get('syntax_error_line') is not None or exercise['source']['status'] == 'compilation error'):
                raise ValueError(f'{key}: volle programmeerpunten voor een programma dat niet start')
            if criterion == 'programmeerconcepten' and diagnostic.get('conditional_else_lines') and points > maximum / 2:
                raise ValueError(f'{key}: voorwaarde achter else, programmeren boven de helft')
            if current['points'] != points:
                changes.append({'key': key, 'student_id': sid, 'exercise_id': eid, 'criterion': criterion,
                                'before': current['points'], 'proposed': points, 'maximum': maximum,
                                'rationale': rationale.strip()})
    return changes


def attach_verification(path, changes):
    proposed = {(c['key'], c['criterion']): c['proposed'] for c in changes}
    decisions = {}
    for key, row in panel.load_keyed_rows(path).items():
        criteria = row.get('criteria')
        if not isinstance(criteria, dict) or not criteria:
            raise ValueError(f'{key}: verificatie mist een criterium')
        for criterion, result in criteria.items():
            if not isinstance(result, dict) or result.get('decision') not in ('accept', 'reject'):
                raise ValueError(f'{key}: kies accept of reject voor {criterion}')
            points = result.get('points')
            if type(points) not in (int, float) or points != proposed.get((key, criterion)):
                raise ValueError(f'{key}: geverifieerd puntniveau wijkt af van het voorstel voor {criterion}')
            reason = result.get('evidence')
            if not isinstance(reason, str) or not 10 <= len(reason.strip()) <= 10000:
                raise ValueError(f'{key}: geef bewijs voor de beslissing over {criterion}')
            decisions[key, criterion] = {'decision': result['decision'], 'evidence': reason.strip()}
    if decisions.keys() != proposed.keys():
        raise ValueError('Verifieer elk voorgesteld verschil precies één keer.')
    for change in changes:
        change['verification'] = decisions[change['key'], change['criterion']]


def total_impact(students, changes, pass_mark):
    by_student = defaultdict(list)
    for change in changes:
        by_student[change['student_id']].append(change)
    impact = []
    for sid, differences in by_student.items():
        student = students[sid]
        current = core.totals(student)
        earned, pending = current['earned'], current['pending']
        for change in differences:
            before = change['before']
            earned += change['proposed'] - (0 if before is None else before)
            if before is None:
                pending -= change['maximum']
        passes_before = current['earned'] >= pass_mark if not current['pending'] else None
        passes_after = earned >= pass_mark if not pending else None
        impact.append({'student_id': sid, 'name': student['name'], 'class_name': student['class_name'],
                       'before': current['earned'] if not current['pending'] else None,
                       'projected': earned if not pending else None,
                       'passes_before': passes_before, 'passes_after': passes_after})
    return sorted(impact, key=lambda row: (row['class_name'], row['name'].casefold()))


def compare(workspace, round_id, grades_path, verified_path=None):
    workspace = Path(workspace)
    out = round_folder(workspace, round_id)
    with (workspace / '.lock').open('a+b') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        state = core.load(workspace)
        plan = json.loads((out / 'teacher' / 'plan.json').read_text(encoding='utf-8'))
        if plan['state_sha256'] != core.digest(core.encoded(state)):
            raise ValueError('De scores of revisies zijn intussen gewijzigd. Exporteer een nieuwe ronde.')
        for filename, digest in plan['packets'].items():
            packet = out / 'blind' / filename
            if not packet.is_file() or core.digest(packet.read_bytes()) != digest:
                raise ValueError('Een pakket ontbreekt of is gewijzigd. Exporteer een nieuwe ronde.')
        students = {s['id']: s for s in state['students']}
        changes = proposed_scores(panel.load_keyed_rows(Path(grades_path)), plan, students)
        included = changes
        if verified_path is not None:
            attach_verification(Path(verified_path), changes)
            included = [c for c in changes if c['verification']['decision'] == 'accept']
        impact = total_impact(students, included, plan['pass_mark'])
        pass_changes = sum(row['passes_before'] is not None and row['passes_after'] is not None
                           and row['passes_before'] != row['passes_after'] for row in impact)
        summary = {'cases': plan['cases'], 'proposed_changes': len(changes),
                   'verified': verified_path is not None, 'included_changes': len(included),
                   'students_with_changes': len(impact), 'pass_changes': pass_changes}
        core.atomic(out / 'teacher' / 'comparison.json', {**summary, 'pass_mark': plan['pass_mark'],
                    'state_sha256': plan['state_sha256'], 'changes': changes, 'impact': impact})
    return summary


# ---- Round 2 (contract C5-C7): blind reread by three new graders plus a Co-Director ----

def default_sample_size(n):
    return max(1, round(n / 3))


def sample_path(workspace):
    return Path(workspace) / 'reviews' / 'sample.json'


def sample(workspace, seed='v1', sample_size=None, replace=False, reason=None):
    """Persist the stratified sample (contract C6). An existing sample is never redrawn silently."""
    workspace = Path(workspace)
    path = sample_path(workspace)
    with (workspace / '.lock').open('a+b') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        state = core.load(workspace)
        students = {s['id']: s for s in state['students']}
        if not students:
            raise ValueError('Lege groep.')
        totals = {sid: core.totals(s) for sid, s in students.items()}
        if any(t['pending'] for t in totals.values()):
            raise ValueError('Vul de open scores in voordat je een steekproef trekt.')
        size = default_sample_size(len(students)) if sample_size is None else sample_size
        if type(size) is not int or not 1 <= size <= len(students):
            raise ValueError('Kies een steekproefgrootte tussen 1 en het aantal leerlingen.')
        if path.exists():
            if not replace:
                raise ValueError('Er is al een steekproef (reviews/sample.json). Gebruik --replace met --reason om bewust opnieuw te trekken.')
            if not isinstance(reason, str) or len(reason.strip()) < MIN_NOTE:
                raise ValueError(f'Geef met --reason minstens {MIN_NOTE} tekens uitleg om de steekproef te vervangen.')
            old = path.read_bytes()
            archive = path.with_name('sample-' + core.digest(old) + '.json')
            if not archive.exists():
                archive.write_bytes(old)
        elif replace:
            raise ValueError('Er is nog geen steekproef om te vervangen.')
        chosen, details = score_bands({sid: t['earned'] for sid, t in totals.items()}, size, seed)
        record = {'format': 'delphi-sample-v1', 'seed': seed, 'sample_size': size, 'mean': details['mean'],
                  'population_sd': details['population_sd'], 'bands': details['bands'],
                  'membership': details['membership'], 'chosen': sorted(chosen),
                  'revisions': {sid: s['revision'] for sid, s in students.items()}}
        if replace:
            record['replaced'] = {'sha256': core.digest(old), 'reason': reason.strip()}
        core.atomic(path, record)
    return {'sample_size': size, 'chosen': len(chosen), 'bands': details['bands'], 'path': str(path)}


def waive(workspace, student_id, confirmed_by, reason):
    """Teacher waiver of a due round 2; appended to reviews/waivers.json, earlier entries stay untouched."""
    workspace = Path(workspace)
    if not isinstance(confirmed_by, str) or len(confirmed_by.strip()) < 2 or not isinstance(reason, str) or len(reason.strip()) < MIN_NOTE:
        raise ValueError(f'Geef een naam (--confirmed-by) en een reden van minstens {MIN_NOTE} tekens (--reason).')
    with (workspace / '.lock').open('a+b') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        state = core.load(workspace)
        student = next((s for s in state['students'] if s['id'] == student_id), None)
        if student is None:
            raise ValueError('Onbekende leerling-ID.')
        path = workspace / 'reviews' / 'waivers.json'
        entries = gates.waivers(workspace)
        entries.append({'student_id': student_id, 'confirmed_by': confirmed_by.strip(), 'reason': reason.strip(),
                        'reasons': gates.round2_reasons(workspace, student, core.exam_of(state)),
                        'revision': student['revision']})
        core.atomic(path, entries)
    return entries[-1]


def round1_verdicts(workspace):
    """{(student_id, exercise_id): the round-1 Director decision} from the latest panel audit."""
    audit = gates.latest_audit(workspace) or {}
    found = {}
    for verdict in audit.get('verdicts', []):
        rows = {r.get('key'): r for r in (audit.get('director') or {}).get(verdict.get('exercise_id'), []) if isinstance(r, dict)}
        row = rows.get(verdict.get('key'))
        if row:
            found[verdict['student_id'], verdict['exercise_id']] = {
                'criteria': {k: {'points': row[k].get('points'), 'rationale': row[k].get('rationale')}
                             for k in panel.GRADED if isinstance(row.get(k), dict)},
                'director_note': str(row.get('director_note', '')).strip()}
    return found


def round2_inputs(folder, state, exam, cases_by_key, workspace):
    """Canonical input of one round-2 case: packet digests, key map, revisions of the students in it, sample."""
    folder = Path(folder)
    digests = lambda kind: {p.name: core.digest(p.read_bytes()) for p in sorted((folder / kind).glob('*.json'))}
    sids = {link['student_id'] for link in cases_by_key.values()}
    sample = sample_path(workspace)
    return {'exam': exam['id'], 'packets': digests('blind'), 'codirector_packets': digests('codirector'),
            'keymap_sha256': core.digest(core.encoded(cases_by_key)),
            'revisions': {s['id']: s['revision'] for s in state['students'] if s['id'] in sids},
            'sample_sha256': core.digest(sample.read_bytes()) if sample.is_file() else None,
            'pass_mark': gates.pass_mark(exam), 'margin': gates.review_margin(exam)}


def _export_round2(workspace, out, state, exam, students_by_id, extra, seed, pass_mark, margin):
    unknown = sorted(set(extra) - set(students_by_id))
    if unknown:
        raise ValueError('Onbekende leerling-ID: ' + ', '.join(unknown))
    applied = gates.applied_round2(workspace)
    again = sorted(set(extra) & set(applied))
    if again:
        raise ValueError('Ronde 2 is al toegepast voor: ' + ', '.join(again) + '. Na ronde 2 past alleen de leerkracht punten aan.')
    due = {sid for sid, s in students_by_id.items() if sid not in applied and not gates.is_waived(workspace, sid)
           and gates.round2_reasons(workspace, s, exam)}
    selected = sorted(due | set(extra))
    if not selected:
        raise ValueError('Geen leerlingen voor ronde 2 (geen risicoleerling, groot meningsverschil, steekproeflid of --student).')
    blocked = {sid: gates.round1_blockers(workspace, students_by_id[sid], exam) for sid in selected}
    blocked = {sid: why for sid, why in blocked.items() if why}
    if blocked:
        raise ValueError('Ronde 1 is nog niet afgerond voor ' + ', '.join(sorted(blocked)) + ': ' + ' | '.join(
            w for why in blocked.values() for w in why))
    chosen = {(sid, e['id']) for sid in selected for e in students_by_id[sid]['exercises']
              if e['source']['state'] == 'submitted'}
    if not chosen:
        raise ValueError('Deze selectie bevat geen ingediende oefeningen.')
    summary = {'stage': 'round2', 'students': len(selected), 'cases': len(chosen), 'cohort_students': len(due),
               'sampled_cases': 0, 'pass_mark': gates.pass_mark(exam)}
    details = {'reasons': {sid: gates.round2_reasons(workspace, students_by_id[sid], exam) for sid in selected},
               'teacher_requested': sorted(set(extra))}
    _write_round(out, state, exam, chosen, set(), seed, summary, details,
                 round1=round1_verdicts(workspace), workspace=workspace)
    return summary


def check_round2_case(workspace, out, state, exam, plan):
    """Problems when packets, key map, sample or student revisions differ from the export (contract C1)."""
    try:
        recorded = json.loads((out / 'teacher' / 'case.json').read_text(encoding='utf-8'))
        inputs = {k: recorded[k] for k in ('exam', 'packets', 'codirector_packets', 'keymap_sha256', 'revisions',
                                           'sample_sha256', 'pass_mark', 'margin')}
    except (OSError, ValueError, KeyError, TypeError):
        return ['Geen of onleesbaar exportrecord (teacher/case.json): exporteer ronde 2 opnieuw']
    if recorded.get('case_id') != core.digest(core.encoded(inputs)) or plan.get('case_id') != recorded.get('case_id'):
        return ['Exportrecord is gewijzigd: exporteer ronde 2 opnieuw']
    now = round2_inputs(out, state, exam, plan['cases_by_key'], workspace)
    names = {'packets': 'Pakket (blind)', 'codirector_packets': 'Pakket (Co-Director)'}
    problems = []
    for kind in ('packets', 'codirector_packets'):
        changed = sorted(f for f in inputs[kind].keys() | now[kind].keys() if inputs[kind].get(f) != now[kind].get(f))
        if changed:
            problems.append(f'{names[kind]} gewijzigd sinds de export: ' + ', '.join(changed))
    if inputs['keymap_sha256'] != now['keymap_sha256']:
        problems.append('Sleutelkaart gewijzigd sinds de export')
    moved = sorted(k for k in inputs['revisions'].keys() | now['revisions'].keys() if inputs['revisions'].get(k) != now['revisions'].get(k))
    if moved:
        problems.append(f'Revisie van {len(moved)} leerling(en) gewijzigd sinds de export; exporteer opnieuw')
    if inputs['sample_sha256'] != now['sample_sha256']:
        problems.append('Steekproef gewijzigd sinds de export')
    if (inputs['exam'], inputs['pass_mark'], inputs['margin']) != (now['exam'], now['pass_mark'], now['margin']):
        problems.append('Andere toets of slaaggrens dan bij de export')
    return problems


def _row_problems(label, key, row, exercise, hard):
    problems = []
    for criterion in panel.GRADED:
        grade, current = row.get(criterion), exercise['criteria'][criterion]
        points = grade.get('points') if isinstance(grade, dict) else None
        rationale = grade.get('rationale') if isinstance(grade, dict) else None
        if type(points) not in (int, float) or points not in exams.levels(current['max'], criterion):
            problems.append(f'{label} {key} {criterion}: ongeldig puntniveau'); continue
        if not isinstance(rationale, str) or not MIN_NOTE <= len(rationale.strip()) <= 10000:
            problems.append(f'{label} {key} {criterion}: motivatie te kort of te lang')
        if hard and criterion == 'programmeerconcepten':
            if points == current['max'] and exercise['diagnostics'].get('syntax_error_line') is not None:
                problems.append(f'{label} {key}: volle programmeerpunten voor een programma dat niet start')
            if exercise['diagnostics'].get('conditional_else_lines') and points > current['max'] / 2:
                problems.append(f'{label} {key}: voorwaarde achter else, programmeren boven de helft')
    if any(x in row and not (isinstance(row[x], str) and row[x].strip()) for x in ('model', 'effort')):
        problems.append(f'{label} {key}: model of effort moet tekst zijn')
    return problems


def apply_round2(workspace, round_id, write=False, force=False):
    """Validate the three new graders and the Co-Director of an exported round 2; with write, store an unapproved revision."""
    workspace = Path(workspace)
    out = round_folder(workspace, round_id)
    plan_path = out / 'teacher' / 'plan.json'
    if not plan_path.is_file():
        raise ValueError('Ronde niet gevonden.')
    plan = json.loads(plan_path.read_text(encoding='utf-8'))
    if plan.get('stage') != 'round2':
        raise ValueError('Dit is geen ronde 2 (gebruik review-export --stage round2).')
    state = core.load(workspace)
    exam = core.exam_of(state)
    students = {s['id']: s for s in state['students']}
    keys = plan['cases_by_key']
    result = {'cases': len(keys), 'students': len({l['student_id'] for l in keys.values()}), 'problems': [], 'written': False}
    problems = result['problems']
    problems += check_round2_case(workspace, out, state, exam, plan)
    done = sorted(sid for sid in {l['student_id'] for l in keys.values()} if sid in gates.applied_round2(workspace))
    if done:
        problems.append('Ronde 2 is al toegepast voor ' + ', '.join(done) + ' (hoogstens één ronde 2 per leerling)')
    files = {**{level: out / 'grades' / (level + '.json') for level in GRADERS}, 'codirector': out / 'codirector.json'}
    rows = {}
    for who, path in files.items():
        try:
            rows[who] = panel.load_keyed_rows(path)
        except (OSError, ValueError) as exc:
            problems.append(f'{who}: {exc}'); continue
        if rows[who].keys() != keys.keys():
            problems.append(f'{who}: precies één beoordeling per uitgegeven sleutel vereist')
    if problems or len(rows) != len(files) or any(rows[w].keys() != keys.keys() for w in rows):
        return result
    for key, link in sorted(keys.items()):
        exercise = next(e for e in students[link['student_id']]['exercises'] if e['id'] == link['exercise_id'])
        before = len(problems)
        for who in files:
            problems += _row_problems(who, key, rows[who][key], exercise, who == 'codirector')
        row = rows['codirector'][key]
        feedback = row.get('feedback') or {}
        if any(len(str(feedback.get(x, '')).strip()) < MIN_NOTE for x in ('strength', 'improve')):
            problems.append(f'codirector {key}: feedback te kort')
        if len(problems) > before:
            continue
        note = {'levels': {k: exams.levels(exercise['criteria'][k]['max'], k) for k in panel.GRADED},
                'graders': {l: {k: rows[l][key][k]['points'] for k in panel.GRADED} for l in GRADERS},
                'final': {k: row[k]['points'] for k in panel.GRADED}}
        kind = classify(note)
        if kind != 'unanimous' and len(str(row.get('dissent', '')).strip()) < MIN_NOTE:
            problems.append(f'codirector {key}: {kind} geval: de Co-Director moet in dissent minstens {MIN_NOTE} tekens '
                            'uitleggen waarom het afgewezen advies minder overtuigt')
    by_student = defaultdict(list)
    for key, link in sorted(keys.items()):
        by_student[link['student_id']].append((link['exercise_id'], rows['codirector'][key]))
    touched = sorted(students[sid]['name'] for sid in by_student
                     if any(not h['actor'].startswith('Claude') for h in students[sid]['history']))
    if touched and not force:
        problems.append('Door de leerkracht bewaard, niet overschreven (gebruik --force om toch te schrijven): ' + ', '.join(touched))
    if problems or not write:
        return result
    digest = core.digest(core.encoded({'case_id': plan['case_id'], 'graders': {l: rows[l] for l in GRADERS},
                                       'codirector': rows['codirector']}))
    target = out / 'teacher' / f'applied-{digest}.json'
    if target.exists():
        raise ValueError('Dit resultaat is al toegepast.')
    written = {}
    for sid, items in by_student.items():
        student = next(s for s in core.load(workspace)['students'] if s['id'] == sid)
        exercises = copy.deepcopy(student['exercises'])
        for eid, row in items:
            e = next(x for x in exercises if x['id'] == eid)
            for k in panel.GRADED:
                e['criteria'][k].update(points=row[k]['points'], rationale=row[k]['rationale'].strip(), checked=False)
            e['feedback'] = {'strength': row['feedback']['strength'].strip(), 'improve': row['feedback']['improve'].strip()}
        saved = core.save_review(workspace, sid, student['revision'], ACTOR2, exercises, attested=False, approve=False, reason=REASON2)
        written[sid] = {'exercises': sorted(eid for eid, _ in items), 'revision_before': student['revision'],
                        'revision_after': saved['revision']}
    core.atomic(target, {'format': 'delphi-round2-applied-v1', 'kind': 'round2', 'digest': digest, 'round': round_id,
                         'case_id': plan['case_id'], 'actor': ACTOR2, 'students': written,
                         'cases_by_key': keys, 'graders': {l: rows[l] for l in GRADERS}, 'codirector': rows['codirector']})
    result.update(written=True, digest=digest, students=len(written))
    return result
