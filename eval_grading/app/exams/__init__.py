"""Exam configurations. Each exam module defines EXAM (data) and enrich (proposals)."""
from pathlib import Path
from . import selectie_2026, kerstexamen_j3_2026

MODULES = {m.EXAM['id']: m for m in (selectie_2026, kerstexamen_j3_2026)}
DEFAULT = selectie_2026.EXAM['id']


def get(exam_id):
    if exam_id not in MODULES:
        raise ValueError('Onbekende toets: ' + str(exam_id) + '. Kies uit: ' + ', '.join(sorted(MODULES)))
    return MODULES[exam_id]


def spec(exam_id):
    return get(exam_id).EXAM


def source_files(exam_id):
    """Files whose bytes decide the proposals of this exam (part of the engine hash)."""
    module = get(exam_id)
    return [Path(__file__), Path(module.__file__)] + [Path(p) for p in getattr(module, 'EXTRA_SOURCES', ())]


def levels(maximum, criterion):
    """Allowed score levels: work is all-or-nothing, the other criteria allow a half level."""
    return [0, maximum] if criterion == 'functioneel' else [0, maximum / 2, maximum]


def exercise(exam, exercise_id):
    return next(e for e in exam['exercises'] if e['id'] == exercise_id)


def public(exam):
    """What the review studio needs to know about the exam."""
    return {'id': exam['id'], 'title': exam['title'],
            'levels': {e['id']: {k: levels(m, k) for k, m in zip(exam['dimensions'], e['maxima'])} for e in exam['exercises']}}
