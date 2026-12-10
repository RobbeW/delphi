"""Echte Evaluatie - De Selectie (3NW), november 2026."""
from pathlib import Path
from ..rubric import EXERCISES, DIMENSIONS, NORMAL, MOBIT, DESCRIPTORS
from .. import proposals

EXTRA_SOURCES = (Path(proposals.__file__), Path(proposals.__file__).with_name('rubric.py'))

EXAM = {
    'id': 'selectie-2026',
    'title': 'De Selectie',
    'export': 'dodona-status',
    'inputs_dir': '',
    'workspace': 'selection-2026',
    'content_root': 'content/02-Hoofdstuk 2 - Selectie/7-Evaluatie',
    'dimensions': list(DIMENSIONS),
    'confirmed_tests': ['taille-heup'],
    'proposal_version': proposals.VERSION,
    'exercises': [{'id': slug, 'title': title, 'folder': folder, 'topic': topic,
                   'maxima': list(MOBIT if slug == 'mobit' else NORMAL), 'descriptor': DESCRIPTORS[slug]}
                  for slug, title, folder, topic in EXERCISES],
}


def enrich(code, exercise, tests, criteria, feedback):
    return proposals.enrich(code, exercise['title'], exercise['maxima'], tests, criteria, feedback)
