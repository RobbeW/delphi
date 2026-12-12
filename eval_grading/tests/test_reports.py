import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch
from eval_grading.app import core, exams, reports

SECRET = 'GEHEIME_TOELICHTING_NIET_VOOR_LEERLINGEN'
CODE = 'x = int(input())\nif x > 3:\n    print("groot genoeg")\n'


def crit(points, maximum):
    return {'max': maximum, 'points': points, 'rationale': SECRET + ' bij dit criterium.', 'checked': True}


def exercise(index, title, points, state='submitted', code=CODE, strength=None, improve=None):
    keys = ('functioneel', 'leesbaarheid', 'programmeerconcepten', 'wiskundeconcepten')
    maxima = (1, 1, 2, 1)
    return {'id': 'ex' + str(index), 'title': title, 'source': {'state': state, 'code': code if state == 'submitted' else ''},
            'criteria': {k: crit(p, m) for k, m, p in zip(keys, maxima, points)},
            'feedback': {'strength': strength or 'Sterk punt van ' + title + '.', 'improve': improve or 'Verbeter ' + title + '.'}}


def student(approved=False, waived=False, exercises=None):
    exs = exercises or [
        exercise(0, 'Alfa', (1, 1, 2, 1)),                                   # full marks
        exercise(1, 'Beta', (1, 1, 1, .5)),                                  # loss 1.5
        exercise(2, 'Gamma', (0, 0, 0, 0), state='not_submitted'),           # loss 5
        exercise(3, 'Delta', (1, 1, 1, 1)),                                  # loss 1
        exercise(4, 'Epsilon', (1, 0, 2, 1)),                                # loss 1
    ]
    s = {'id': 'abcdef123456', 'name': 'Voorbeeld Leerling', 'class_name': '3NW', 'revision': 1, 'approved_revision': None, 'attested': False, 'history': [], 'exercises': exs}
    if approved:
        s.update(approved_revision=1, attested=True, history=[{'revision': 1, 'actor': 'Docent', 'reason': 'Nagekeken', 'approved': True}])
    if waived:
        s.update(approved_revision=1, attested=False, history=[{'revision': 1, 'actor': 'Docent X', 'reason': 'Overslaan', 'approved': True, 'human_review': 'waived'}])
    return s


def pdf_text(data):
    from pypdf import PdfReader
    return [page.extract_text() for page in PdfReader(io.BytesIO(data) if isinstance(data, bytes) else data).pages]


def build(s, final=False, exam=None):
    d = tempfile.mkdtemp()
    made = reports.build_reports(s, d, final, 'Kerstexamen', exam)
    return {k: pdf_text(Path(v)) for k, v in made.items()}, made


class ReportsTest(unittest.TestCase):
    def test_three_files_draft_and_final(self):
        texts, made = build(student())
        self.assertEqual(sorted(p.name for p in made.values()), sorted(reports.FILES.values()))
        for pages in texts.values():
            for page in pages: self.assertIn('Voorlopige beoordeling', page)
        texts, made = build(student(approved=True), final=True)
        self.assertEqual(len(made), 3)
        for pages in texts.values():
            for page in pages:
                self.assertNotIn('Voorlopige beoordeling', page); self.assertIn('AI in de Klas', page); self.assertIn('Python in de Klas', page)

    def test_final_refused_when_not_approved(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(ValueError): reports.build_reports(student(), d, True)
            self.assertEqual(list(Path(d).iterdir()), [])

    def test_feedbackkaart_content_and_privacy(self):
        texts, _ = build(student(waived=True), final=True)
        card = '\n'.join(texts['feedbackkaart'])
        self.assertIn('Dit gaat al goed', card); self.assertIn('Sterk punt van Alfa.', card); self.assertIn('Oefening Alfa', card)
        self.assertIn('Dit zijn jouw werkpunten', card)
        self.assertIn('Je verloor punten bij programmeerconcepten (1 / 2) en wiskundeconcepten (0,5 / 1).', card)
        self.assertIn('Probeer dit: Verbeter Beta.', card); self.assertIn('Je punten per vraag', card); self.assertIn('Waar verloor je punten?', card)
        self.assertIn('Totaal', card); self.assertIn('puntenverlies', card)
        for pages in texts.values():
            joined = '\n'.join(pages)
            self.assertNotIn(SECRET, joined); self.assertNotIn('Vrijgegeven zonder menselijke controle', joined); self.assertNotIn('Docent X', joined)

    def test_work_points_at_most_three_ordered_by_loss(self):
        rows, strength, points = reports._derive(student(), None)
        self.assertEqual([p['title'] for p in points], ['Gamma', 'Beta', 'Delta'])        # loss 5, 1.5, 1 (tie with Epsilon: exercise order)
        self.assertEqual([p['context'] for p in points], ['Oefening 3', 'Oefening 2', 'Oefening 4'])
        self.assertEqual(strength['title'], 'Alfa')

    def test_strength_ignores_unsubmitted_and_zero(self):
        s = student(exercises=[exercise(0, 'Nul', (0, 0, 0, 0)), exercise(1, 'Leeg', (0, 0, 0, 0), state='not_submitted')])
        self.assertIsNone(reports._derive(s, None)[1])
        s = student(exercises=[exercise(0, 'A', (1, 1, 1, 1)), exercise(1, 'B', (1, 1, 1, 1))])
        self.assertEqual(reports._derive(s, None)[1]['title'], 'A')

    def test_practice_only_from_exam_spec(self):
        exam = {'exercises': [{'id': 'ex1', 'practice': {'label': 'Oefening 12 op de site'}}]}
        self.assertIn('Oefen verder: Oefening 12 op de site', '\n'.join(build(student(), exam=exam)[0]['feedbackkaart']))
        self.assertNotIn('Oefen verder', '\n'.join(build(student())[0]['feedbackkaart']))

    def test_full_marks_message_and_no_second_page(self):
        card = build(student(exercises=[exercise(0, 'A', (1, 1, 2, 1)), exercise(1, 'B', (1, 1, 2, 1))]))[0]['feedbackkaart']
        self.assertEqual(len(card), 1); self.assertIn('Je behaalde alle punten.', card[0]); self.assertNotIn('Je punten per vraag', card[0])

    def test_pending_range_and_message(self):
        texts = build(student(exercises=[exercise(0, 'A', (1, None, 2, 1))]))[0]
        card = '\n'.join(texts['feedbackkaart'])
        self.assertIn('1 punten nog na te kijken', card); self.assertIn('Nog na te kijken', card); self.assertIn('Er zijn nog geen werkpunten toegevoegd.', card)
        self.assertIn('4–5 / 5', card); self.assertIn('Nog na te kijken: 1 punten.', '\n'.join(texts['code']))

    def test_puntenoverzicht_lists_every_criterion(self):
        text = '\n'.join(build(student())[0]['puntenoverzicht'])
        self.assertIn('Puntenoverzicht', text); self.assertIn('Toets: Kerstexamen', text); self.assertIn('Bevestigd puntenverlies', text)
        self.assertEqual(text.count('Programmeerconcepten'), 5 + 1)              # every exercise plus the summary
        for title in ('Alfa', 'Beta', 'Gamma', 'Delta', 'Epsilon'): self.assertIn(title, text)

    def test_code_pdf_has_code_badges_and_legend(self):
        text = '\n'.join(build(student())[0]['code'])
        self.assertIn('print("groot genoeg")', text); self.assertIn('Geen inzending', text); self.assertIn('Feedback bij je toets', text)
        self.assertIn('1. Gamma', text); self.assertIn('Probeer dit: Verbeter Gamma.', text); self.assertNotIn(SECRET, text)

    def test_long_code_wraps_and_paginates(self):
        code = '\n'.join('    waarde_%d = "' % i + 'é' * 150 + '"' for i in range(200))
        pages = build(student(exercises=[exercise(0, 'Lang', (0, 0, 0, 0), code=code)]))[0]['code']
        self.assertIn('waarde_199', '\n'.join(pages)); self.assertGreater(len(pages), 2)

    def test_teacher_csv_marks_human_review(self):
        for s, expected in ((student(approved=True), 'nagekeken'), (student(waived=True), 'overgeslagen (Docent X)')):
            with patch.object(reports.core, 'load', return_value={'students': [s]}):
                rows = reports.teacher_csv('/tmp').decode('utf-8-sig').splitlines()
            self.assertIn('Menselijke controle', rows[0]); self.assertIn(expected, rows[1])

    def test_exports_exclude_unapproved(self):
        with patch.object(reports.core, 'load', return_value={'students': [student()]}):
            self.assertNotIn(b'Voorbeeld', reports.teacher_csv('/tmp'))


class WorkspaceTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(); self.ws = Path(self.dir.name)
        self.s = student(approved=True)
        patcher = patch.object(core, 'load', return_value={'students': [self.s], 'binding': {'exam': exams.DEFAULT}}); patcher.start()
        self.addCleanup(patcher.stop); self.addCleanup(self.dir.cleanup)

    def test_class_zip_has_one_combined_pdf_per_student_and_manifest_files(self):
        names = zipfile.ZipFile(io.BytesIO(reports.class_zip(self.ws, '3NW'))).namelist()
        self.assertEqual([n.split('/')[1] for n in names], [reports.COMBINED])
        manifest = json.loads(next((self.ws / 'final').rglob('manifest.json')).read_text())
        self.assertEqual(sorted(manifest['files']), sorted(reports.FILES.values())); self.assertEqual(manifest['layout'], reports.LAYOUT)
        self.assertEqual(manifest['files']['feedbackkaart.pdf'], core.digest(next((self.ws / 'final').rglob('feedbackkaart.pdf')).read_bytes()))

    def test_drafts_write_three_files_and_combined(self):
        self.assertEqual(reports.drafts(self.ws), 1)
        self.assertEqual(sorted(p.name for p in next((self.ws / 'drafts').glob('*/*')).glob('*.pdf')), sorted([*reports.FILES.values(), reports.COMBINED]))

    def test_render_file_selector_and_final_zip(self):
        for key in reports.FILES: self.assertTrue(reports.render(self.ws, self.s['id'], True, key).startswith(b'%PDF'))
        with self.assertRaises(ValueError): reports.render(self.ws, self.s['id'], True, 'feedback')
        z = zipfile.ZipFile(io.BytesIO(reports.final_zip(self.ws, self.s['id'])))
        self.assertEqual(sorted(z.namelist()), sorted(reports.FILES.values()))
        self.s['approved_revision'] = None
        with self.assertRaises(ValueError): reports.final_zip(self.ws, self.s['id'])


if __name__ == '__main__': unittest.main()
