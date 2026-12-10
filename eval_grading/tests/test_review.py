import json
import unittest

from eval_grading.app import core, panel, review
from eval_grading.tests import test_panel


class ReviewRounds(unittest.TestCase):
    def setUp(self):
        fixture = test_panel.PanelPipeline()
        fixture.setUp()
        self.addCleanup(fixture.tearDown)
        self.workspace = fixture.ws
        first = fixture.packet('kratten-water')['submissions'][0]['key']
        broken = fixture.packet('deelbaar-uitdagend')['submissions'][0]['key']
        fixture.write_round({'kratten-water': [fixture.verdict(first)],
                             'deelbaar-uitdagend': [fixture.verdict(broken, (.5, 1, .5))]})
        self.assertTrue(panel.apply(self.workspace, write=True)['written'])

    def make_grades(self, folder):
        grades = []
        for path in (folder / 'blind').glob('*.json'):
            packet = json.loads(path.read_text())
            for case in packet['submissions']:
                row = {'key': case['key'], 'exercise_id': packet['exercise_id']}
                values = (1, .5, 1) if packet['exercise_id'] == 'kratten-water' else (.5, 1, .5)
                if not case['submitted']:
                    values = (0, 0, 0)
                for criterion, points in zip(panel.GRADED, values):
                    row[criterion] = {'points': points, 'rationale': 'Beoordeeld aan de hand van de broncode.'}
                grades.append(row)
        path = folder / 'teacher' / 'grades.json'
        core.atomic(path, grades)
        return path, grades

    def test_blind_packets_and_private_impact(self):
        raw = (self.workspace / 'state.json').read_bytes()
        selection = review.export(self.workspace, 'near', 'blind', pass_mark=6)
        self.assertEqual(selection['cases'], 6)
        folder = review.round_folder(self.workspace, 'near')
        plan = json.loads((folder / 'teacher' / 'plan.json').read_text())
        packet = (folder / 'blind' / 'kratten-water.json').read_text()
        old_key = next(iter(panel.load_keyed_rows(self.workspace / 'panel/final/kratten-water.json')))
        self.assertNotIn(old_key, packet)
        self.assertIn('[naam]', packet)
        for secret in ('Emma', 'Peeters', 'emma@example.test', '3nw1', 'student_id', 'source_status',
                       'local_pipeline', 'voorstel', 'dodona_status', 'state_sha256'):
            self.assertNotIn(secret, packet)
        student = core.load(self.workspace)['students'][0]
        self.assertNotIn(student['id'], packet)
        self.assertEqual(set(plan['cases_by_key']), {
            s['key'] for f in (folder / 'blind').glob('*.json') for s in json.loads(f.read_text())['submissions']
        })
        self.assertEqual((folder / 'teacher' / 'plan.json').stat().st_mode & 0o777, 0o600)
        scrub = panel.submission_scrubber(core.load(self.workspace))
        self.assertEqual(scrub('# emMA eh EmMa.PeEtErS example@example.test')[0], '# [naam] eh [naam] [email]')

        grades_path, grades = self.make_grades(folder)
        result = review.compare(self.workspace, 'near', grades_path)
        self.assertEqual((result['proposed_changes'], result['pass_changes']), (1, 1))
        key = next(x['key'] for x in grades if x['exercise_id'] == 'kratten-water')
        verified = folder / 'teacher' / 'verified.json'
        core.atomic(verified, [{'key': key, 'criteria': {'programmeerconcepten': {
            'points': .5, 'decision': 'reject', 'evidence': 'De gegevens worden correct verwerkt en afgedrukt.'}}}])
        result = review.compare(self.workspace, 'near', grades_path, verified)
        self.assertEqual((result['included_changes'], result['pass_changes']), (0, 0))
        decisions = json.loads(verified.read_text())
        decisions[0]['criteria']['programmeerconcepten']['decision'] = 'accept'
        core.atomic(verified, decisions)
        result = review.compare(self.workspace, 'near', grades_path, verified)
        self.assertEqual((result['included_changes'], result['pass_changes']), (1, 1))
        next(x for x in grades if x['key'] == key)['programmeerconcepten']['points'] = 0
        core.atomic(grades_path, grades)
        with self.assertRaisesRegex(ValueError, 'geverifieerd puntniveau wijkt af'):
            review.compare(self.workspace, 'near', grades_path, verified)
        self.assertEqual((self.workspace / 'state.json').read_bytes(), raw)

    def test_wrong_coverage_and_stale_round_are_rejected(self):
        review.export(self.workspace, 'round-a', 'below-pass')
        folder = review.round_folder(self.workspace, 'round-a')
        path, grades = self.make_grades(folder)
        core.atomic(path, grades + grades[:1])
        with self.assertRaisesRegex(ValueError, 'dubbele inzendingssleutel'):
            review.compare(self.workspace, 'round-a', path)
        core.atomic(path, grades[:-1])
        with self.assertRaisesRegex(ValueError, 'precies één beoordeling'):
            review.compare(self.workspace, 'round-a', path)
        core.atomic(path, grades)
        packet = folder / 'blind' / 'kratten-water.json'
        original = packet.read_bytes()
        packet.write_bytes(original + b' ')
        with self.assertRaisesRegex(ValueError, 'pakket ontbreekt of is gewijzigd'):
            review.compare(self.workspace, 'round-a', path)
        packet.write_bytes(original)
        student = core.load(self.workspace)['students'][0]
        core.save_review(self.workspace, student['id'], student['revision'], 'Docent', student['exercises'])
        with self.assertRaisesRegex(ValueError, 'intussen gewijzigd'):
            review.compare(self.workspace, 'round-a', path)

    def test_panel_audit_requires_three_complete_ballots(self):
        self.assertEqual(len(panel.audit(self.workspace)), 2)
        grade = self.workspace / 'panel' / 'grades' / 'laag' / 'kratten-water.json'
        grade.unlink()
        with self.assertRaisesRegex(ValueError, 'ontbreekt in laag'):
            panel.audit(self.workspace)

    def test_band_membership_and_sampling_are_reproducible(self):
        totals = {f's{i}': score for i, score in enumerate([0, 2, 4, 6, 8, 10, 11, 12, 12, 12,
                                                           14, 14, 15, 16, 16, 18, 19, 20, 23, 24])}
        chosen, details = review.score_bands(totals, 7, 'fixed')
        same, _ = review.score_bands(dict(reversed(list(totals.items()))), 7, 'fixed')
        self.assertEqual(chosen, same)
        self.assertEqual(len(chosen), 7)
        self.assertTrue(all(b['sample'] for b in details['bands'] if b['population']))
        self.assertEqual(set(details['membership']), set(totals))
        self.assertEqual(review.score_bands({'a': 12, 'b': 12}, 1, 'fixed')[1]['population_sd'], 0)

    def test_blind_can_sample_unanimous_work_outside_the_cohort(self):
        result = review.export(self.workspace, 'sample', 'blind', pass_mark=13, exercises=['kratten-water'])
        self.assertEqual((result['cohort_students'], result['sampled_cases'], result['cases']), (0, 1, 1))
        result = review.export(self.workspace, 'sd', 'stratified')
        self.assertEqual((result['students'], result['cases']), (1, 6))
