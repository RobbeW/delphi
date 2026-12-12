"""Approval gates (review contract, rule C4). Pure helpers: no import of core, so core can call them."""
import json
from pathlib import Path

from . import agreement, exams

DEFAULT_MARGIN = 1


def _totals(student):
    criteria = [c for e in student['exercises'] for c in e['criteria'].values()]
    return (sum(c['points'] for c in criteria if c['points'] is not None),
            sum(c['max'] for c in criteria if c['points'] is None))


def pass_mark(exam):
    maximum = sum(sum(e['maxima']) for e in exam['exercises'])
    return exam.get('pass_mark', maximum / 2)


def review_margin(exam):
    return exam.get('review_margin', DEFAULT_MARGIN)


def at_risk(student, exam):
    """Complete total that is below the pass mark or within the margin of it."""
    earned, pending = _totals(student)
    if pending:
        return False
    mark = pass_mark(exam)
    return earned < mark or abs(earned - mark) <= review_margin(exam)


def latest_audit(workspace):
    pointer = Path(workspace) / 'panel' / 'latest.json'
    if not pointer.is_file():
        return None
    try:
        digest = json.loads(pointer.read_text(encoding='utf-8'))['digest']
        return json.loads((Path(workspace) / 'panel' / 'audit' / (digest + '.json')).read_text(encoding='utf-8'))
    except (OSError, ValueError, KeyError, TypeError):
        return None


def round1_blockers(workspace, student, exam):
    if not at_risk(student, exam):
        return []
    audit = latest_audit(workspace)
    covered = {v['exercise_id'] for v in (audit or {}).get('verdicts', []) if v.get('student_id') == student['id']}
    missing = [e['id'] for e in student['exercises'] if e['source']['state'] == 'submitted' and e['id'] not in covered]
    if not missing:
        return []
    return ['Risicoleerling (totaal onder of vlak bij de slaaggrens): eerst een toegepaste panelbeoordeling nodig voor '
            + ', '.join(missing)]


GRADED = ('leesbaarheid', 'programmeerconcepten', 'wiskundeconcepten')


def _json(path):
    try:
        return json.loads(Path(path).read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None


def sample_chosen(workspace):
    """Student ids drawn in the persisted stratified sample (reviews/sample.json), contract C6."""
    data = _json(Path(workspace) / 'reviews' / 'sample.json')
    return set(data.get('chosen') or []) if isinstance(data, dict) else set()


def applied_round2(workspace):
    """{student_id: set of exercise ids} covered by applied round-2 files (append-only, contract C7)."""
    covered = {}
    for path in sorted((Path(workspace) / 'reviews').glob('*/teacher/applied-*.json')):
        record = _json(path)
        if not isinstance(record, dict) or record.get('kind') != 'round2' or not isinstance(record.get('students'), dict):
            continue
        for sid, info in record['students'].items():
            covered.setdefault(sid, set()).update((info or {}).get('exercises') or [])
    return covered


def waivers(workspace):
    data = _json(Path(workspace) / 'reviews' / 'waivers.json')
    return [w for w in data if isinstance(w, dict)] if isinstance(data, list) else []


def is_waived(workspace, student_id):
    return any(w.get('student_id') == student_id for w in waivers(workspace))


def audit_note(audit, verdict, student, exercise):
    """The agreement note of one round-1 case, recomputed from the audit rows (older audits have no stored class)."""
    eid, key = verdict.get('exercise_id'), verdict.get('key')
    by_key = lambda rows: {r.get('key'): r for r in rows or [] if isinstance(r, dict)}
    final = by_key((audit.get('director') or {}).get(eid)).get(key)
    if final is None:
        return None
    pick = lambda row: ({k: row[k]['points'] for k in GRADED} if isinstance(row, dict) and all(
        isinstance(row.get(k), dict) and 'points' in row[k] for k in GRADED) else None)
    return {'levels': {k: exams.levels(exercise['criteria'][k]['max'], k) for k in GRADED},
            'graders': {l: pick(by_key(((audit.get('graders') or {}).get(l) or {}).get(eid)).get(key)) for l in agreement.GRADERS},
            'final': {k: final[k]['points'] for k in GRADED if isinstance(final.get(k), dict) and 'points' in final[k]}}


def major_cases(workspace, student):
    """Exercise ids of this student that the latest panel audit classifies as major (contract C3)."""
    audit = latest_audit(workspace)
    found = []
    for verdict in (audit or {}).get('verdicts', []):
        if verdict.get('student_id') != student['id']:
            continue
        cls = verdict.get('class')
        if cls is None:
            exercise = next((e for e in student['exercises'] if e['id'] == verdict.get('exercise_id')), None)
            try:
                note = audit_note(audit, verdict, student, exercise) if exercise else None
                cls = agreement.classify(note) if note else None
            except (KeyError, TypeError, ValueError):
                cls = None
        if cls == 'major':
            found.append(verdict['exercise_id'])
    return found


def round2_reasons(workspace, student, exam):
    """Dutch reasons why round 2 is due for this student (contract C5); the teacher's request is --student at export."""
    reasons = []
    if at_risk(student, exam):
        reasons.append('risicoleerling (totaal onder of vlak bij de slaaggrens)')
    major = major_cases(workspace, student)
    if major:
        reasons.append('ronde 1 had een groot meningsverschil bij ' + ', '.join(major))
    if student['id'] in sample_chosen(workspace):
        reasons.append('getrokken in de gelaagde steekproef')
    return reasons


def round2_blockers(workspace, student, exam):
    """A due round 2 blocks approval until it is applied for all submitted exercises or the teacher waives it."""
    reasons = round2_reasons(workspace, student, exam)
    if not reasons or is_waived(workspace, student['id']):
        return []
    submitted = {e['id'] for e in student['exercises'] if e['source']['state'] == 'submitted'}
    if submitted <= applied_round2(workspace).get(student['id'], set()):
        return []
    return ['Ronde 2 (blinde herlezing en Co-Director) nodig: ' + '; '.join(reasons)
            + '. Pas die toe (review-apply) of laat de leerkracht vrijstellen (review-waive)']


def approval_blockers(workspace, student, exam=None):
    """Dutch reasons why this student may not be approved yet; an empty list means no gate is open."""
    if exam is None:
        state = json.loads((Path(workspace) / 'state.json').read_text(encoding='utf-8'))
        exam = exams.spec(state.get('binding', {}).get('exam', exams.DEFAULT))
    return round1_blockers(workspace, student, exam) + round2_blockers(workspace, student, exam)
