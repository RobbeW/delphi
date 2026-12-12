import copy
import json
from pathlib import Path
import unittest
from unittest import mock

from eval_grading.app import core, gates, panel, review
from eval_grading.tests import test_panel

VECTORS = Path(__file__).parent / 'fixtures' / 'stratified_vectors.json'


class StratifiedVectors(unittest.TestCase):
    def test_score_bands_reproduce_every_shared_vector(self):
        data = json.loads(VECTORS.read_text(encoding='utf-8'))
        self.assertEqual((list(review.CUTS), list(review.BANDS)), (data['cuts'], data['bands']))
        for case in data['cases']:
            size = case['sample_size'] if case['sample_size'] is not None else review.default_sample_size(len(case['totals']))
            self.assertEqual(size, case['effective_sample_size'], case['name'])
            chosen, details = review.score_bands(case['totals'], size, case['seed'])
            expected = case['expected']
            self.assertEqual(sorted(chosen), expected['chosen'], case['name'])
            self.assertEqual(details['membership'], expected['membership'], case['name'])
            self.assertEqual(details['bands'], expected['bands'], case['name'])
            self.assertEqual((details['mean'], details['population_sd']), (expected['mean'], expected['population_sd']), case['name'])


class Round2Base(unittest.TestCase):
    def setUp(self):
        self.fx = test_panel.PanelPipeline(); self.fx.setUp(); self.addCleanup(self.fx.tearDown)
        self.ws, self.out = self.fx.ws, self.fx.out
        self.k1 = self.fx.packet('kratten-water')['submissions'][0]['key']
        self.k2 = self.fx.packet('deelbaar-uitdagend')['submissions'][0]['key']
        self.fx.write_round({'kratten-water': [self.fx.verdict(self.k1)], 'deelbaar-uitdagend': [self.fx.verdict(self.k2, (.5, 1, 1))]})
        self.assertTrue(panel.apply(self.ws, write=True)['written'])
        self.sid = core.load(self.ws)['students'][0]['id']

    def student(self):
        return core.load(self.ws)['students'][0]

    def exam(self):
        return core.exam_of(core.load(self.ws))

    def complete(self):
        s = self.student(); es = copy.deepcopy(s['exercises'])
        for e in es:
            for c in e['criteria'].values():
                if c['points'] is None:
                    c.update(points=0, rationale='Nagezien aan de hand van de bron.')
        core.save_review(self.ws, s['id'], s['revision'], panel.ACTOR, es, reason='aanvulling')

    def plan(self, name):
        return json.loads((review.round_folder(self.ws, name) / 'teacher' / 'plan.json').read_text(encoding='utf-8'))

    def write_replies(self, name, dissent='De Co-Director weegt de broncode zwaarder dan het advies.'):
        folder = review.round_folder(self.ws, name)
        cases = self.plan(name)['cases_by_key']
        points = lambda link: (1, 1, 1) if link['exercise_id'] == 'kratten-water' else (.5, 1, 1)
        rows = [self.fx.verdict(key, points(link)) for key, link in cases.items()]
        for level in panel.LEVELS:
            core.atomic(folder / 'grades' / (level + '.json'), rows)
        core.atomic(folder / 'codirector.json', [dict(row, dissent=dissent) for row in rows])
        return folder

    def read(self, folder, *parts):
        path = Path(folder, *parts)
        return path, json.loads(path.read_text(encoding='utf-8'))


class Sample(Round2Base):
    def test_pending_totals_refuse_then_sample_is_persisted_and_not_redrawn(self):
        s = self.student(); es = copy.deepcopy(s['exercises'])
        es[0]['criteria']['leesbaarheid'].update(points=None)
        core.save_review(self.ws, s['id'], s['revision'], panel.ACTOR, es, reason='open punt')
        with self.assertRaisesRegex(ValueError, 'open scores'):
            review.sample(self.ws)
        self.assertFalse((self.ws / 'reviews' / 'sample.json').exists())
        self.complete()
        result = review.sample(self.ws, seed='v1')
        self.assertEqual(result['chosen'], 1)
        path = self.ws / 'reviews' / 'sample.json'
        record = json.loads(path.read_text(encoding='utf-8'))
        self.assertEqual((record['seed'], record['sample_size'], record['chosen']), ('v1', 1, [self.sid]))
        for key in ('mean', 'population_sd', 'bands', 'membership', 'revisions'):
            self.assertIn(key, record)
        before = path.read_bytes()
        with self.assertRaisesRegex(ValueError, 'al een steekproef'):
            review.sample(self.ws)
        with self.assertRaisesRegex(ValueError, 'reason'):
            review.sample(self.ws, replace=True)
        self.assertEqual(path.read_bytes(), before)
        review.sample(self.ws, seed='v2', replace=True, reason='De leerkracht wil een andere trekking.')
        archive = path.with_name('sample-' + core.digest(before) + '.json')
        self.assertEqual(archive.read_bytes(), before)
        self.assertEqual(json.loads(path.read_text(encoding='utf-8'))['seed'], 'v2')
        self.assertIn('replaced', json.loads(path.read_text(encoding='utf-8')))


class Due(Round2Base):
    def reasons(self):
        return gates.round2_reasons(self.ws, self.student(), self.exam())

    def test_at_risk_sampled_major_and_none(self):
        self.complete()
        with mock.patch.object(gates, 'pass_mark', return_value=0):                      # clearly passing
            self.assertFalse(gates.at_risk(self.student(), self.exam()))
            self.assertEqual(self.reasons(), [])
            self.assertEqual(gates.round2_blockers(self.ws, self.student(), self.exam()), [])
            review.sample(self.ws)
            self.assertEqual(len(self.reasons()), 1); self.assertIn('steekproef', self.reasons()[0])
            (self.ws / 'reviews' / 'sample.json').unlink()
            self.assertEqual(self.reasons(), [])
        self.assertTrue(gates.at_risk(self.student(), self.exam()))
        self.assertIn('risicoleerling', self.reasons()[0])

    def test_major_in_the_latest_audit_also_when_the_class_was_not_stored(self):
        self.complete()
        panel.export(self.ws)                                                           # new revision: bind the panel again
        final = {'kratten-water': [self.fx.verdict(self.k1)], 'deelbaar-uitdagend': [self.fx.verdict(self.k2, (.5, 1, 1))]}
        final['kratten-water'][0]['director_note'] = 'De code rechtvaardigt het volle punt voor leesbaarheid.'
        self.fx.write_round(final)
        (self.out / 'grades' / 'laag' / 'kratten-water.json').write_text(json.dumps([self.fx.verdict(self.k1, (0, 1, 1))]))
        self.assertEqual(panel.apply(self.ws)['problems'], [])
        self.assertTrue(panel.apply(self.ws, write=True)['written'])
        with mock.patch.object(gates, 'pass_mark', return_value=0):
            self.assertTrue(any('meningsverschil' in r and 'kratten-water' in r for r in self.reasons()))
            audit = gates.latest_audit(self.ws)
            self.assertEqual([v.get('class') for v in audit['verdicts'] if v['exercise_id'] == 'kratten-water'], ['major'])
            path = self.out / 'audit' / (audit['digest'] + '.json')
            for v in audit['verdicts']:
                del v['class']                                                          # an audit written before classes were stored
            core.atomic(path, audit)
            self.assertTrue(any('meningsverschil' in r for r in self.reasons()))
            self.assertEqual(gates.major_cases(self.ws, self.student()), ['kratten-water'])


class Round2Flow(Round2Base):
    def setUp(self):
        super().setUp()
        self.complete()

    def test_export_refuses_pending_totals(self):
        s = self.student(); es = copy.deepcopy(s['exercises'])
        es[0]['criteria']['leesbaarheid'].update(points=None)
        core.save_review(self.ws, s['id'], s['revision'], panel.ACTOR, es, reason='open punt')
        with self.assertRaisesRegex(ValueError, 'open scores'):
            review.export(self.ws, 'r2', 'round2')
        self.assertFalse(review.round_folder(self.ws, 'r2').exists())

    def test_packets_binding_and_unknown_student(self):
        with self.assertRaisesRegex(ValueError, 'Onbekende'):
            review.export(self.ws, 'r2', 'round2', students=['nope'])
        summary = review.export(self.ws, 'r2', 'round2')
        self.assertEqual((summary['students'], summary['cases']), (1, 2))
        folder = review.round_folder(self.ws, 'r2')
        blind = ''.join(p.read_text(encoding='utf-8') for p in (folder / 'blind').glob('*.json'))
        co = ''.join(p.read_text(encoding='utf-8') for p in (folder / 'codirector').glob('*.json'))
        for text in (blind, co):
            for secret in ('Emma', 'Peeters', self.sid, self.k1, self.k2):
                self.assertNotIn(secret, text)
        for earlier in ('Gemotiveerd aan de hand van de code.', 'round1', 'director_note'):    # no earlier scores in the blind packet
            self.assertNotIn(earlier, blind)
            self.assertIn(earlier, co)
        _, packet = self.read(folder, 'codirector', 'kratten-water.json')
        verdict = packet['submissions'][0]['round1']
        self.assertEqual(verdict['criteria']['leesbaarheid'], {'points': 1, 'rationale': 'Gemotiveerd aan de hand van de code.'})
        plan = self.plan('r2')
        self.assertEqual((plan['stage'], plan['reasons'][self.sid][0].split(' ')[0]), ('round2', 'risicoleerling'))
        case = json.loads((folder / 'teacher' / 'case.json').read_text(encoding='utf-8'))
        self.assertEqual(case['case_id'], plan['case_id'])
        self.assertEqual(case['revisions'], {self.sid: self.student()['revision']})

    def test_teacher_can_request_a_student_who_is_not_due(self):
        with mock.patch.object(gates, 'pass_mark', return_value=0):
            with self.assertRaisesRegex(ValueError, 'Geen leerlingen'):
                review.export(self.ws, 'r2', 'round2')
            self.assertEqual(review.export(self.ws, 'r2', 'round2', students=[self.sid])['students'], 1)

    def test_apply_validates_levels_rationales_and_dissent(self):
        review.export(self.ws, 'r2', 'round2')
        folder = self.write_replies('r2')
        self.assertEqual(review.apply_round2(self.ws, 'r2')['problems'], [])
        # an invalid level of a grader
        path, rows = self.read(folder, 'grades', 'midden.json')
        rows[0]['leesbaarheid']['points'] = .75
        core.atomic(path, rows)
        self.assertTrue(any('ongeldig puntniveau' in p for p in review.apply_round2(self.ws, 'r2')['problems']))
        # a short rationale of the Co-Director
        self.write_replies('r2')
        path, rows = self.read(folder, 'codirector.json')
        rows[0]['programmeerconcepten']['rationale'] = 'kort'
        core.atomic(path, rows)
        self.assertTrue(any('motivatie' in p for p in review.apply_round2(self.ws, 'r2')['problems']))
        # hard rule: full programming points for a program that does not start
        self.write_replies('r2')
        path, rows = self.read(folder, 'codirector.json')
        key = next(k for k, l in self.plan('r2')['cases_by_key'].items() if l['exercise_id'] == 'deelbaar-uitdagend')
        next(r for r in rows if r['key'] == key)['programmeerconcepten']['points'] = 2
        core.atomic(path, rows)
        self.assertTrue(any('niet start' in p for p in review.apply_round2(self.ws, 'r2')['problems']))
        # a missing key
        self.write_replies('r2')
        path, rows = self.read(folder, 'codirector.json')
        core.atomic(path, rows[:-1])
        self.assertTrue(any('precies één' in p for p in review.apply_round2(self.ws, 'r2')['problems']))
        # dissent: unanimous graders need none; a disputed or major case does
        self.write_replies('r2', dissent='')
        self.assertEqual(review.apply_round2(self.ws, 'r2')['problems'], [])
        path, rows = self.read(folder, 'grades', 'hoog.json')
        rows[0]['leesbaarheid']['points'] = 0 if rows[0]['leesbaarheid']['points'] == 1 else 1
        core.atomic(path, rows)
        self.assertTrue(any('dissent' in p for p in review.apply_round2(self.ws, 'r2')['problems']))
        self.write_replies('r2', dissent='te kort')
        path, rows = self.read(folder, 'grades', 'hoog.json')
        rows[0]['leesbaarheid']['points'] = 0
        core.atomic(path, rows)
        self.assertTrue(any('dissent' in p for p in review.apply_round2(self.ws, 'r2')['problems']))
        # the Co-Director outside the new graders' range is major as well
        self.write_replies('r2', dissent='')
        path, rows = self.read(folder, 'codirector.json')
        rows[0]['leesbaarheid']['points'] = 0.5 if rows[0]['leesbaarheid']['points'] != .5 else 0
        core.atomic(path, rows)
        self.assertTrue(any('major' in p and 'dissent' in p for p in review.apply_round2(self.ws, 'r2')['problems']))

    def test_stale_binding_is_refused(self):
        review.export(self.ws, 'r2', 'round2')
        folder = self.write_replies('r2')
        packet = folder / 'codirector' / 'kratten-water.json'
        original = packet.read_bytes()
        packet.write_bytes(original + b' ')
        for write in (False, True):
            result = review.apply_round2(self.ws, 'r2', write=write)
            self.assertTrue(any('Co-Director) gewijzigd' in p for p in result['problems'])); self.assertFalse(result['written'])
        packet.write_bytes(original)
        self.assertEqual(review.apply_round2(self.ws, 'r2')['problems'], [])
        s = self.student(); core.save_review(self.ws, s['id'], s['revision'], panel.ACTOR, s['exercises'], reason='nieuwe revisie')
        result = review.apply_round2(self.ws, 'r2', write=True)
        self.assertTrue(any('Revisie' in p for p in result['problems'])); self.assertFalse(result['written'])
        self.assertEqual(list((folder / 'teacher').glob('applied-*.json')), [])

    def test_write_creates_unapproved_codirector_revision_blockers_and_waiver(self):
        exam = self.exam()
        self.assertEqual(len(gates.round2_blockers(self.ws, self.student(), exam)), 1)
        review.export(self.ws, 'r2', 'round2')
        folder = self.write_replies('r2')
        before = self.student()
        self.assertEqual(review.apply_round2(self.ws, 'r2')['written'], False)
        self.assertEqual(self.student()['revision'], before['revision'])
        result = review.apply_round2(self.ws, 'r2', write=True)
        self.assertTrue(result['written'])
        s = self.student()
        self.assertEqual((s['revision'], s['history'][-1]['actor'], s['history'][-1]['approved']), (before['revision'] + 1, review.ACTOR2, False))
        e = next(x for x in s['exercises'] if x['id'] == 'kratten-water')
        self.assertFalse(any(c['checked'] for e in s['exercises'] for c in e['criteria'].values()))
        self.assertEqual(e['criteria']['leesbaarheid']['points'], 1)
        applied = list((folder / 'teacher').glob('applied-*.json'))
        self.assertEqual(len(applied), 1)
        record = json.loads(applied[0].read_text(encoding='utf-8'))
        self.assertEqual((record['case_id'], sorted(record['students']), sorted(record['graders'])),
                         (self.plan('r2')['case_id'], [self.sid], ['hoog', 'laag', 'midden']))
        self.assertEqual(record['students'][self.sid]['revision_after'], s['revision'])
        self.assertIn('codirector', record)
        # applied: the gate clears, a second round 2 is refused (C7), the earlier file is never rewritten
        self.assertEqual(gates.round2_blockers(self.ws, s, exam), [])
        self.assertTrue(gates.round1_blockers(self.ws, s, exam) == [])
        before_bytes = applied[0].read_bytes()
        with self.assertRaisesRegex(ValueError, 'al toegepast'):
            review.export(self.ws, 'r3', 'round2', students=[self.sid])
        self.assertTrue(any('al toegepast' in p for p in review.apply_round2(self.ws, 'r2', write=True)['problems']))
        self.assertEqual(applied[0].read_bytes(), before_bytes)

    def test_teacher_saved_work_is_not_overwritten_without_force(self):
        s = self.student(); core.save_review(self.ws, s['id'], s['revision'], 'Docent', s['exercises'])
        review.export(self.ws, 'r2', 'round2')
        self.write_replies('r2')
        result = review.apply_round2(self.ws, 'r2', write=True)
        self.assertFalse(result['written']); self.assertTrue(any('leerkracht' in p for p in result['problems']))
        self.assertTrue(review.apply_round2(self.ws, 'r2', write=True, force=True)['written'])

    def test_waiver_clears_and_is_append_only_and_unreviewed_approval_respects_the_gate(self):
        sid = self.sid
        with self.assertRaisesRegex(ValueError, 'Ronde 2'):
            review.approve_unreviewed(self.ws, [sid], 'Docent', 'De leerkracht wil de controle overslaan')
        with self.assertRaisesRegex(ValueError, 'reden'):
            review.waive(self.ws, sid, 'Docent', 'kort')
        with self.assertRaisesRegex(ValueError, 'Onbekende'):
            review.waive(self.ws, 'nope', 'Docent', 'De leerkracht stelt ronde 2 vrij')
        first = review.waive(self.ws, sid, 'Docent', 'De leerkracht stelt ronde 2 vrij')
        self.assertEqual(gates.round2_blockers(self.ws, self.student(), self.exam()), [])
        review.waive(self.ws, sid, 'Docent B', 'Tweede bevestiging van de vrijstelling')
        entries = json.loads((self.ws / 'reviews' / 'waivers.json').read_text(encoding='utf-8'))
        self.assertEqual((len(entries), entries[0]), (2, first))
        self.assertEqual(review.approve_unreviewed(self.ws, [sid], 'Docent', 'De leerkracht wil de controle overslaan')['approved'], [sid])
        with self.assertRaisesRegex(ValueError, 'Geen leerlingen'):                    # a waived student is no longer due
            review.export(self.ws, 'r2', 'round2')


if __name__ == '__main__':
    unittest.main()
