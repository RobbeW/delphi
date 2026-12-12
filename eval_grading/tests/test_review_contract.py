import copy
import json
from pathlib import Path
import tempfile
import unittest

from eval_grading.app import agreement, core, gates, panel, review, reports
from eval_grading.tests import test_panel

LEVELS = {'leesbaarheid': [0, .5, 1], 'programmeerconcepten': [0, 1, 2], 'wiskundeconcepten': [0, .5, 1]}


def note(laag, midden, hoog, director):
    def row(points):
        return None if points is None else dict(zip(panel.GRADED, points))
    return {'levels': LEVELS, 'graders': {'laag': row(laag), 'midden': row(midden), 'hoog': row(hoog)}, 'final': dict(zip(panel.GRADED, director))}


class Classifier(unittest.TestCase):
    def test_classes(self):
        same = (.5, 1, .5)
        self.assertEqual(agreement.classify(note(same, same, same, same)), 'unanimous')
        # spread of one level on one criterion, Director inside the range
        self.assertEqual(agreement.classify(note(same, same, (1, 1, .5), (1, 1, .5))), 'disputed')
        self.assertEqual(agreement.classify(note(same, same, (1, 1, .5), same)), 'disputed')
        # spread of two levels
        self.assertEqual(agreement.classify(note((.5, 0, .5), same, (.5, 2, .5), same)), 'major')
        self.assertEqual(agreement.classify(note((0, 1, .5), same, (1, 1, .5), same)), 'major')
        # Director outside the graders' range, also when the graders agree
        self.assertEqual(agreement.classify(note(same, same, same, (1, 1, .5))), 'major')
        self.assertEqual(agreement.classify(note(same, same, (1, 1, .5), (0, 1, .5))), 'major')
        # a missing grader counts as major
        self.assertEqual(agreement.classify(note(same, None, same, same)), 'major')
        missing = note(same, same, same, same); del missing['graders']['hoog']
        self.assertEqual(agreement.classify(missing), 'major')

    def test_counts_keep_old_keys_and_add_major(self):
        same = (.5, 1, .5)
        notes = [dict(note(same, same, same, same), exercise_id='a'), dict(note(same, same, (1, 1, .5), same), exercise_id='a'),
                 dict(note((.5, 0, .5), same, (.5, 2, .5), same), exercise_id='a')]
        self.assertEqual(review.panel_counts(notes), {'a': {'submissions': 3, 'unanimous': 1, 'disputed': 2, 'major': 1}})


def student(points, pending=False):
    criteria = {'k': {'max': 10, 'points': points, 'rationale': 'x' * 12, 'checked': True}}
    if pending:
        criteria['p'] = {'max': 1, 'points': None, 'rationale': 'x' * 12, 'checked': False}
    return {'id': 's', 'exercises': [{'id': 'e', 'criteria': criteria}]}


class AtRisk(unittest.TestCase):
    EXAM = {'exercises': [{'maxima': [10, 10]}], 'pass_mark': 10, 'review_margin': 1}

    def test_boundaries(self):
        for earned, expected in ((4, True), (9, True), (10, True), (11, True), (11.5, False), (20, False)):
            self.assertIs(gates.at_risk(student(earned), self.EXAM), expected, earned)
        self.assertFalse(gates.at_risk(student(0, pending=True), self.EXAM))

    def test_defaults_are_half_the_maximum_and_one(self):
        exam = {'exercises': [{'maxima': [10, 10]}]}
        self.assertEqual((gates.pass_mark(exam), gates.review_margin(exam)), (10, 1))
        self.assertTrue(gates.at_risk(student(11), exam)); self.assertFalse(gates.at_risk(student(12), exam))

    def test_round2_reasons_without_workspace_files(self):
        full = dict(student(1), exercises=[{'id': 'e', 'source': {'state': 'submitted'}, 'criteria': student(1)['exercises'][0]['criteria']}])
        self.assertEqual(len(gates.round2_reasons('/nowhere', full, self.EXAM)), 1)
        self.assertEqual(len(gates.round2_blockers('/nowhere', full, self.EXAM)), 1)
        safe = dict(full, exercises=[dict(full['exercises'][0], criteria=student(20)['exercises'][0]['criteria'])])
        self.assertEqual((gates.round2_reasons('/nowhere', safe, self.EXAM), gates.round2_blockers('/nowhere', safe, self.EXAM)), ([], []))


class PanelContract(unittest.TestCase):
    def setUp(self):
        self.fx = test_panel.PanelPipeline(); self.fx.setUp(); self.addCleanup(self.fx.tearDown)
        self.ws, self.out = self.fx.ws, self.fx.out
        self.k1 = self.fx.packet('kratten-water')['submissions'][0]['key']
        self.k2 = self.fx.packet('deelbaar-uitdagend')['submissions'][0]['key']

    def good(self):
        return {'kratten-water': [self.fx.verdict(self.k1)], 'deelbaar-uitdagend': [self.fx.verdict(self.k2, (.5, 1, 1))]}

    def teacher_complete(self, approve=False):
        s = core.load(self.ws)['students'][0]; es = copy.deepcopy(s['exercises'])
        for e in es:
            for c in e['criteria'].values():
                if c['points'] is None: c['points'] = 0
                c['checked'] = True
        return core.save_review(self.ws, s['id'], s['revision'], 'Docent', es, attested=approve, approve=approve)

    # C1
    def test_apply_is_bound_to_packets_keymap_and_revisions(self):
        self.fx.write_round(self.good())
        self.assertEqual(panel.apply(self.ws)['problems'], [])
        packet = self.out / 'packets' / 'kratten-water.json'; original = packet.read_bytes()
        packet.write_bytes(original + b' ')
        for write in (False, True):
            result = panel.apply(self.ws, write=write)
            self.assertTrue(any('Pakket gewijzigd' in p for p in result['problems'])); self.assertFalse(result['written'])
        packet.write_bytes(original)
        keymap = self.out / 'keymap.json'; saved = keymap.read_bytes()
        data = json.loads(saved); data['abcdef'] = 'x:y'; core.atomic(keymap, data)
        self.assertTrue(any('Sleutelkaart' in p for p in panel.apply(self.ws)['problems']))
        keymap.write_bytes(saved)
        self.assertEqual(panel.apply(self.ws)['problems'], [])
        self.teacher_complete()
        result = panel.apply(self.ws, write=True, force=True)
        self.assertTrue(any('Revisie' in p for p in result['problems'])); self.assertFalse(result['written'])
        (self.out / 'case.json').unlink()
        self.assertTrue(any('exportrecord' in p.lower() for p in panel.apply(self.ws)['problems']))

    def test_audits_accumulate_and_record_replies(self):
        rows = self.good()
        for rows_ in rows.values():
            for r in rows_: r.update(model='sonnet', effort='low')
        self.fx.write_round(rows)
        first = panel.apply(self.ws, write=True)
        audits = sorted((self.out / 'audit').glob('*.json')); self.assertEqual(len(audits), 1)
        before = audits[0].read_bytes(); audit = json.loads(before)
        self.assertEqual(audit['digest'], first['audit']); self.assertEqual(audit['case_id'], json.loads((self.out / 'case.json').read_text())['case_id'])
        self.assertEqual(audit['meta']['laag']['kratten-water'], {'model': 'sonnet', 'effort': 'low'})
        self.assertIn('final/kratten-water.json', audit['files']); self.assertEqual(len(audit['graders']), 3)
        panel.export(self.ws)
        other = self.good(); other['kratten-water'][0]['feedback']['strength'] = 'Je invoer en uitvoer kloppen goed.'
        self.fx.write_round(other)
        second = panel.apply(self.ws, write=True)
        self.assertNotEqual(first['audit'], second['audit'])
        self.assertEqual(len(list((self.out / 'audit').glob('*.json'))), 2)
        self.assertEqual(audits[0].read_bytes(), before)
        self.assertEqual(json.loads((self.out / 'latest.json').read_text())['digest'], second['audit'])

    # C3
    def test_dissent_note_is_required_for_disputed_and_major(self):
        final = self.good()
        self.fx.write_round(final)
        for level, points in (('laag', (.5, 1, 1)), ('hoog', (1, 1, 1))):                 # laag disagrees on leesbaarheid
            path = self.out / 'grades' / level / 'kratten-water.json'
            path.write_text(json.dumps([self.fx.verdict(self.k1, points)]))
        problems = panel.apply(self.ws)['problems']
        self.assertTrue(any('director_note' in p for p in problems))
        final['kratten-water'][0]['director_note'] = 'te kort'
        self.fx.write_round(final)
        for level, points in (('laag', (.5, 1, 1)), ('hoog', (1, 1, 1))):
            (self.out / 'grades' / level / 'kratten-water.json').write_text(json.dumps([self.fx.verdict(self.k1, points)]))
        self.assertTrue(any('director_note' in p for p in panel.apply(self.ws)['problems']))
        final['kratten-water'][0]['director_note'] = 'De code rechtvaardigt het volle punt voor leesbaarheid.'
        self.fx.write_round(final)
        for level, points in (('laag', (.5, 1, 1)), ('hoog', (1, 1, 1))):
            (self.out / 'grades' / level / 'kratten-water.json').write_text(json.dumps([self.fx.verdict(self.k1, points)]))
        self.assertEqual(panel.apply(self.ws)['problems'], [])
        notes = panel.audit(self.ws); counts = review.panel_counts(notes)
        self.assertEqual(counts['kratten-water'], {'submissions': 1, 'unanimous': 0, 'disputed': 1, 'major': 0})
        self.assertEqual(counts['deelbaar-uitdagend']['major'], 0)

    # C4
    def test_gate_blocks_at_risk_without_panel_verdict_and_allows_with_it(self):
        exam = core.exam_of(core.load(self.ws))
        s = core.load(self.ws)['students'][0]; es = copy.deepcopy(s['exercises'])
        for e in es:
            for c in e['criteria'].values(): c.update(points=0, checked=True, rationale='Nagezien aan de hand van de bron.')
        self.assertTrue(gates.at_risk(dict(s, exercises=es), exam))
        with self.assertRaisesRegex(ValueError, 'geblokkeerd'):
            core.save_review(self.ws, s['id'], s['revision'], 'Docent', es, True, True)
        self.assertEqual(core.load(self.ws)['students'][0]['revision'], 0)
        self.fx.write_round(self.good())
        self.assertTrue(panel.apply(self.ws, write=True)['written'])
        s = core.load(self.ws)['students'][0]
        with self.assertRaisesRegex(ValueError, 'Ronde 2'):                                # C5: a due round 2 also blocks
            core.save_review(self.ws, s['id'], s['revision'], 'Docent', es, True, True)
        review.waive(self.ws, s['id'], 'Docent', 'De leerkracht stelt ronde 2 vrij')
        approved = core.save_review(self.ws, s['id'], s['revision'], 'Docent', es, True, True)
        self.assertTrue(core.is_approved(approved))

    # C8
    def test_approve_unreviewed(self):
        sid = core.load(self.ws)['students'][0]['id']
        with self.assertRaisesRegex(ValueError, 'Risicoleerling|open punten'):          # no verdict yet, or points pending
            review.approve_unreviewed(self.ws, [sid], 'Docent', 'De leerkracht wil de controle overslaan')
        self.fx.write_round(self.good()); panel.apply(self.ws, write=True)
        self.teacher_complete()
        with self.assertRaisesRegex(ValueError, 'reden'):
            review.approve_unreviewed(self.ws, None, 'Docent', 'kort')
        (self.out / 'latest.json').rename(self.out / 'latest.off')                       # gate open again
        with self.assertRaisesRegex(ValueError, 'Risicoleerling'):
            review.approve_unreviewed(self.ws, None, 'Docent', 'De leerkracht wil de controle overslaan')
        (self.out / 'latest.off').rename(self.out / 'latest.json')
        with self.assertRaisesRegex(ValueError, 'Ronde 2'):                               # round 2 is due and not waived
            review.approve_unreviewed(self.ws, None, 'Docent', 'De leerkracht wil de controle overslaan')
        review.waive(self.ws, sid, 'Docent', 'De leerkracht stelt ronde 2 vrij')
        result = review.approve_unreviewed(self.ws, None, 'Docent', 'De leerkracht wil de controle overslaan')
        self.assertEqual(result['approved'], [sid])
        s = core.load(self.ws)['students'][0]
        self.assertTrue(core.is_approved(s)); self.assertFalse(s['attested'])
        entry = s['history'][-1]
        self.assertEqual((entry['human_review'], entry['actor'], entry['reason']), ('waived', 'Docent', 'De leerkracht wil de controle overslaan'))
        self.assertEqual(core.waiver_of(s), entry)
        self.assertEqual(review.approve_unreviewed(self.ws, None, 'Docent', 'De leerkracht wil de controle overslaan')['already_approved'], [sid])
        import io
        from pypdf import PdfReader
        pdf = reports.render(self.ws, sid, final=True)
        text = ''.join(page.extract_text() for page in PdfReader(io.BytesIO(pdf)).pages)
        self.assertNotIn('menselijke controle', text)                                     # students never see the waiver
        self.assertIn('overgeslagen (Docent)', reports.teacher_csv(self.ws).decode('utf-8-sig'))  # the teacher does
        self.teacher_complete()                                                           # any later save invalidates the waiver
        self.assertFalse(core.is_approved(core.load(self.ws)['students'][0]))

    def test_approve_unreviewed_refuses_short_rationale_and_pending(self):
        self.fx.write_round(self.good()); panel.apply(self.ws, write=True)
        s = core.load(self.ws)['students'][0]; es = copy.deepcopy(s['exercises'])
        for e in es:
            for c in e['criteria'].values():
                c['points'] = 0 if c['points'] is None else c['points']
        es[0]['criteria']['leesbaarheid']['rationale'] = 'kort'
        core.save_review(self.ws, s['id'], s['revision'], 'Docent', es)
        with self.assertRaisesRegex(ValueError, 'motivatie'):
            review.approve_unreviewed(self.ws, None, 'Docent', 'De leerkracht wil de controle overslaan')
        s = core.load(self.ws)['students'][0]; es = copy.deepcopy(s['exercises'])
        es[0]['criteria']['leesbaarheid'].update(points=None, rationale='Nog te beoordelen door de leerkracht.')
        core.save_review(self.ws, s['id'], s['revision'], 'Docent', es)
        with self.assertRaisesRegex(ValueError, 'open punten'):
            review.approve_unreviewed(self.ws, None, 'Docent', 'De leerkracht wil de controle overslaan')
        self.assertFalse(core.is_approved(core.load(self.ws)['students'][0]))


if __name__ == '__main__':
    unittest.main()


class ScrubberIdentifiers(unittest.TestCase):
    """A learner called Max must not turn max() into [naam] in the code the graders read."""

    def test_names_only_as_written_in_code(self):
        import re as _re
        from eval_grading.app import panel as _panel
        names = {'Max', 'Peeters'}
        alternation = '|'.join(_re.escape(t) for t in sorted(names, key=lambda s: (-len(s), s)))
        body = r'(?<!\w)(?:' + alternation + r')(?!\w)'
        loose, strict = _re.compile(body, _re.IGNORECASE), _re.compile(body)
        code = '# door max peeters\nmax = max(3, 4)\nprint(f"Max zegt {max}")\nprint("""max""")\n'
        out, last, parts = [], 0, []
        for m in _panel.LITERAL.finditer(code):
            parts.append(strict.sub('[naam]', code[last:m.start()])); parts.append(_panel._literal(m, loose, strict)[0]); last = m.end()
        parts.append(strict.sub('[naam]', code[last:]))
        cleaned = ''.join(parts)
        self.assertIn('max = max(3, 4)', cleaned)
        self.assertIn('{max}', cleaned)
        self.assertIn('# door [naam] [naam]', cleaned)
        self.assertIn('f"[naam] zegt {max}"', cleaned)
        self.assertIn('"""[naam]"""', cleaned)
