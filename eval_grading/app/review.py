"""Private, revision-bound Co-Director review rounds for prepared exams."""

from bisect import bisect_right
from collections import Counter, defaultdict
from fractions import Fraction
import fcntl
import json
import math
from pathlib import Path
import re
import secrets
from statistics import mean, pstdev
import tempfile

from . import core, exams, panel


STAGES = ('director', 'below-pass', 'blind', 'stratified')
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
    return len({tuple(n[key] for key in panel.GRADED) for n in note['graders'].values()}) == 1


def panel_counts(notes):
    totals = Counter(n['exercise_id'] for n in notes)
    agreed = Counter(n['exercise_id'] for n in notes if unanimous(n))
    return {eid: {'submissions': total, 'unanimous': agreed[eid], 'disputed': total - agreed[eid]}
            for eid, total in totals.items()}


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
           sample_size=None, exercises=(), per_exercise=6):
    workspace = Path(workspace)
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


def _write_round(out, state, exam, chosen, sample, seed, summary, details):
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
        core.atomic(prepared / 'teacher' / 'plan.json', {**summary, **details, 'seed': seed,
                    'state_sha256': core.digest(core.encoded(state)), 'packets': packets, 'cases_by_key': crosswalk})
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
