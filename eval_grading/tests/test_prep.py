import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

from pypdf import PdfReader
from reportlab.pdfgen import canvas

from eval_grading.app import core, exams, prep, reports
from eval_grading.tests.test_reports import student

W, H = 595.28, 841.89


def card_page(c, number, total, name=None, klas='3NW', continuation=False):
    """One synthetic Safari-print page: header y=826, footer y=13, content between y=90 and y=790."""
    c.setFont('Helvetica', 9)
    c.drawString(40, 826, '12/12/2026, 10:00Oefendashboard')
    c.drawString(40, 13, f'Page {number} of {total}https://oefen.example/dashboard')
    c.setFont('Helvetica', 12)
    if not continuation:
        c.drawString(40, 780, name)
        c.drawString(40, 764, f'Klas {klas} · EXAMEN op 12 december')
    c.setFillColorRGB(0, 0, 0)
    c.rect(40, 700, 300, 12, fill=1, stroke=0)    # content near the top
    c.rect(40, 95, 300, 12, fill=1, stroke=0)     # content near the bottom
    c.showPage()


def class_pdf(path, cards, klas=None):
    """cards: list of (name, class on the page, number of pages)."""
    total = sum(n for _, _, n in cards)
    c = canvas.Canvas(str(path), pagesize=(W, H)); page = 0
    for name, k, n in cards:
        for i in range(n):
            page += 1; card_page(c, page, total, name, k, continuation=i > 0)
    c.save()


def sid(prefix): return prefix * 12


def person(prefix, name, klas='3NW'):
    s = student(approved=True); s.update(id=sid(prefix), name=name, class_name=klas); return s


STUDENTS = [person('a', 'Peeters Jan'), person('b', 'Jose Emile'), person('c', 'Dubbel Naam'), person('d', 'Lonely Student'), person('e', 'Override Target')]
CARDS = [('Jan Peeters', '3NW', 2),        # pages 1-2: swapped name, two-page card
         ('José Émile', '3nw', 1),         # page 3: accents and class case
         ('Onbekend Persoon', '3NW', 1),   # page 4: nobody
         ('Dubbel Naam', '3NW', 1),        # page 5
         ('Dubbel Naam', '3NW', 1),        # page 6: duplicate
         ('Foutje Klas', '3NX', 1)]        # page 7: page class differs from the filename


class PrepBase(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(); self.addCleanup(self.dir.cleanup)
        root = Path(self.dir.name); self.ws = root / 'ws'; self.ws.mkdir(); self.prep_dir = root / 'prep-src'; self.prep_dir.mkdir()
        self.students = [dict(s) for s in STUDENTS]
        patcher = patch.object(core, 'load', return_value={'students': self.students, 'binding': {'exam': exams.DEFAULT}}); patcher.start(); self.addCleanup(patcher.stop)
        self.file = self.prep_dir / 'Feedback - 3NW - EXAMEN.pdf'; class_pdf(self.file, CARDS)

    def overrides(self, entries):
        (self.ws / 'prep').mkdir(exist_ok=True); (self.ws / 'prep' / 'overrides.json').write_text(json.dumps(entries))


class IndexTest(PrepBase):
    def test_split_ranges_and_continuation(self):
        count, ranges = prep.split_file(self.file)
        self.assertEqual(count, 7)
        self.assertEqual([(r['first'], r['last'], r['name'], r['class']) for r in ranges],
                         [(1, 2, 'Jan Peeters', '3NW'), (3, 3, 'José Émile', '3nw'), (4, 4, 'Onbekend Persoon', '3NW'), (5, 5, 'Dubbel Naam', '3NW'), (6, 6, 'Dubbel Naam', '3NW'), (7, 7, 'Foutje Klas', '3NX')])

    def test_normalise(self):
        self.assertEqual(prep.normalise('Voornaam  Achternaam'), prep.normalise('achternaam, Voornaam'))
        self.assertEqual(prep.normalise('José Émile'), prep.normalise('Jose Emile'))
        self.assertNotEqual(prep.normalise('Jan Jan Peeters'), prep.normalise('Jan Peeters'))

    def test_matching_unmatched_ambiguous_and_report(self):
        result = prep.index(self.ws, self.prep_dir)
        self.assertEqual(result['students'], {sid('a'): {'file': self.file.name, 'pages': [1, 2], 'source': 'auto'}, sid('b'): {'file': self.file.name, 'pages': [3, 3], 'source': 'auto'}})
        self.assertEqual([r['name'] for r in result['unmatched']], ['Onbekend Persoon', 'Foutje Klas'])
        self.assertIn('verschilt', result['unmatched'][1]['reason'])
        self.assertEqual([r['pages'] for r in result['ambiguous']], [[5, 5], [6, 6]])
        self.assertEqual(result['without_prep'], sorted([sid('c'), sid('d'), sid('e')]))
        self.assertEqual(result['files'][self.file.name]['pages'], 7); self.assertEqual(len(result['files'][self.file.name]['sha256']), 64)
        self.assertEqual(json.loads((self.ws / 'prep' / 'index.json').read_text()), result)
        report = (self.ws / 'prep' / 'koppeling.md').read_text(encoding='utf-8')
        self.assertIn('Onbekend Persoon', report); self.assertIn('Lonely Student', report); self.assertIn('Dubbelzinnige', report)
        self.assertEqual(prep.status(self.ws)['matched'], 2)

    def test_overrides_page_and_none(self):
        self.overrides([{'file': self.file.name, 'first_page': 4, 'student_id': sid('e')},
                        {'student_id': sid('d'), 'none': True, 'reason': 'Afwezig bij de oefenronde'}])
        result = prep.index(self.ws, self.prep_dir)
        self.assertEqual(result['students'][sid('e')], {'file': self.file.name, 'pages': [4, 4], 'source': 'override'})
        self.assertEqual(result['none'], {sid('d'): 'Afwezig bij de oefenronde'})
        self.assertEqual([r['name'] for r in result['unmatched']], ['Foutje Klas'])
        self.assertEqual(result['without_prep'], [sid('c')])
        self.overrides([{'file': self.file.name, 'first_page': 99, 'student_id': sid('e')}])
        with self.assertRaises(ValueError): prep.index(self.ws, self.prep_dir)
        self.overrides([{'student_id': sid('d'), 'none': True}])
        with self.assertRaises(ValueError): prep.index(self.ws, self.prep_dir)

    def test_continuation_without_card_start_is_unmatched(self):
        c = canvas.Canvas(str(self.prep_dir / 'Feedback - 3NW - TOETS2.pdf'), pagesize=(W, H)); card_page(c, 1, 1, continuation=True); c.save()
        result = prep.index(self.ws, self.prep_dir)
        self.assertIn('zonder kaartkop', [r['reason'] for r in result['unmatched'] if r['file'].endswith('TOETS2.pdf')][0])

    def test_index_needs_files(self):
        with self.assertRaises(ValueError): prep.index(self.ws, self.ws)


class CombinedTest(PrepBase):
    def setUp(self):
        super().setUp()
        self.overrides([{'file': self.file.name, 'first_page': 4, 'student_id': sid('e')},
                        {'student_id': sid('d'), 'none': True, 'reason': 'Afwezig'}, {'student_id': sid('c'), 'none': True, 'reason': 'Dubbele naam'}])
        prep.index(self.ws, self.prep_dir)

    def pages(self, data): return len(PdfReader(io.BytesIO(data)).pages)

    def test_combined_page_count_bookmarks_and_manifest(self):
        data = reports.combined(self.ws, sid('a'))
        base = self.pages(reports.render(self.ws, sid('a'), True, 'feedbackkaart')) + self.pages(reports.render(self.ws, sid('a'), True, 'puntenoverzicht'))
        reader = PdfReader(io.BytesIO(data)); self.assertEqual(len(reader.pages), base + 2)
        self.assertEqual([o.title for o in reader.outline], ['Feedback op je toets', 'Puntenoverzicht', 'Examenvoorbereiding'])
        self.assertEqual(reader.get_destination_page_number(reader.outline[2]), base)
        manifest = json.loads(next((self.ws / 'final').rglob('manifest.json')).read_text())
        self.assertEqual(manifest['combined']['prep'], {'file': self.file.name, 'sha256': prep.sha256_file(self.file), 'pages': [1, 2]})
        self.assertEqual(manifest['combined']['sha256'], core.digest(next((self.ws / 'final').rglob(prep.COMBINED)).read_bytes()))

    def test_prep_pages_are_rasterised_and_strips_white(self):
        import pypdfium2 as pdfium
        data = reports.combined(self.ws, sid('b'))
        reader = PdfReader(io.BytesIO(data)); prep_page = reader.pages[-1]
        self.assertEqual(prep_page.extract_text().strip(), '')            # no hidden text layer: not even the header
        self.assertEqual(len(reader.pages) - self.pages(reports.render(self.ws, sid('b'), True, 'feedbackkaart')) - self.pages(reports.render(self.ws, sid('b'), True, 'puntenoverzicht')), 1)
        image = pdfium.PdfDocument(data)[len(reader.pages) - 1].render(scale=1).to_pil().convert('L'); w, h = image.size
        white = lambda box: image.crop(box).getextrema()[0] >= 250   # JPEG tolerance
        self.assertTrue(white((0, 0, w, 29))); self.assertTrue(white((0, h - 27, w, h)))              # header (826 pt) and footer (13 pt)
        self.assertFalse(white((40, 842 - 712 - 2, 340, 842 - 700 + 2)))                              # content near y=700 survives
        self.assertFalse(white((40, 842 - 107 - 2, 340, 842 - 95 + 2)))                               # content near y=95 survives
        self.assertFalse(white((40, 842 - 786, 200, 842 - 774)))                                      # name line at y=780 survives

    def test_none_override_has_no_prep_pages(self):
        reader = PdfReader(io.BytesIO(reports.combined(self.ws, sid('d'))))
        self.assertEqual([o.title for o in reader.outline], ['Feedback op je toets', 'Puntenoverzicht'])
        manifest = json.loads(next((self.ws / 'final').glob('*/Lonely*/manifest.json')).read_text())
        self.assertEqual(manifest['combined']['prep'], {'none': True, 'reason': 'Afwezig'})

    def test_changed_source_is_refused(self):
        class_pdf(self.file, CARDS[:3])
        with self.assertRaisesRegex(ValueError, 'prep-index'): reports.combined(self.ws, sid('a'))
        with self.assertRaisesRegex(ValueError, 'prep-index'): reports.class_zip(self.ws, '3NW')

    def test_student_without_prep_is_refused(self):
        self.students.append(person('f', 'Nieuwe Leerling'))
        with self.assertRaisesRegex(ValueError, 'Nieuwe Leerling'): reports.combined(self.ws, sid('f'))
        with self.assertRaisesRegex(ValueError, 'Nieuwe Leerling'): reports.class_zip(self.ws, '3NW')
        draft = reports.render(self.ws, sid('f'), False, 'combined')                                  # a preview still works
        self.assertEqual([o.title for o in PdfReader(io.BytesIO(draft)).outline], ['Feedback op je toets', 'Puntenoverzicht'])
        self.assertIn('Voorlopige beoordeling', PdfReader(io.BytesIO(draft)).pages[0].extract_text())
        self.assertTrue(next((self.ws / 'drafts').rglob(prep.COMBINED)).exists())

    def test_class_zip_is_one_pdf_per_student(self):
        names = zipfile.ZipFile(io.BytesIO(reports.class_zip(self.ws, '3NW'))).namelist()
        self.assertEqual(len(names), len(STUDENTS)); self.assertTrue(all(n.endswith('/' + prep.COMBINED) for n in names))
        self.assertEqual(len({n.split('/')[0] for n in names}), len(STUDENTS))
        for key in ('feedbackkaart.pdf', 'puntenoverzicht.pdf', 'code-met-feedback.pdf'):               # the teacher's individual files stay in final/
            self.assertEqual(len(list((self.ws / 'final').rglob(key))), len(STUDENTS))


class RasterJpegTest(unittest.TestCase):
    """Prep pages are stored as JPEG (DCT), far smaller than a Flate RGB rendering of the same page."""

    def page_file(self):
        from reportlab.lib import colors
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        path = Path(tmp.name) / 'klas.pdf'
        c = canvas.Canvas(str(path), pagesize=(W, H))
        c.setFont('Helvetica', 9); c.drawString(40, 826, 'kop'); c.drawString(40, 13, 'voet')
        for box, colours in (((40, 480, 515, 300), ('#160033', '#7a3dff')), ((40, 120, 515, 320), ('#f5f1ff', '#b9a6ef'))):   # dashboard hero and soft card
            c.saveState(); clip = c.beginPath(); clip.rect(*box); c.clipPath(clip, stroke=0, fill=0)
            c.linearGradient(box[0], box[1], box[0] + box[2], box[1] + box[3], [colors.HexColor(x) for x in colours], extend=False); c.restoreState()
        c.setFillColorRGB(0, 0, 0); c.rect(40, 95, 300, 12, fill=1, stroke=0)
        c.showPage(); c.save()
        return path

    def test_pages_are_dct_smaller_than_flate_and_keep_white_strips(self):
        import pypdfium2 as pdfium
        from reportlab.lib.utils import ImageReader
        path = self.page_file()
        data = prep.raster_pdf(path, 1, 1)
        self.assertIn(b'DCTDecode', data)
        doc = pdfium.PdfDocument(str(path)); self.addCleanup(doc.close)
        flate = io.BytesIO(); c = canvas.Canvas(flate, pagesize=(W, H))
        c.drawImage(ImageReader(prep.blank_strips(doc[0].render(scale=prep.RASTER_SCALE).to_pil().convert('RGB'))), 0, 0, W, H); c.showPage(); c.save()
        self.assertNotIn(b'DCTDecode', flate.getvalue())
        self.assertLess(len(data), 0.6 * len(flate.getvalue()), (len(data), len(flate.getvalue())))
        reader = PdfReader(io.BytesIO(data))
        self.assertEqual(reader.pages[0].extract_text().strip(), '')
        rendered = pdfium.PdfDocument(data); self.addCleanup(rendered.close)
        k = prep.RASTER_SCALE
        image = rendered[0].render(scale=k).to_pil().convert('L'); w, h = image.size
        px = lambda pt: round(pt * k)
        self.assertGreaterEqual(image.crop((0, 0, w, px(29.5))).getextrema()[0], 250)          # header strip
        self.assertGreaterEqual(image.crop((0, h - px(27.5), w, h)).getextrema()[0], 250)      # footer strip
        self.assertLess(image.crop((px(40), h - px(107), px(340), h - px(95))).getextrema()[0], 60)   # content stays dark
        self.assertLess(image.crop((px(50), px(100), px(500), px(380))).getextrema()[0], 120)          # hero gradient survives


class NoIndexTest(PrepBase):
    def test_without_index_only_feedback_and_overview(self):
        self.assertFalse(prep.has_index(self.ws)); self.assertIn('geen voorbereidingsindex', prep.status(self.ws)['notice'])
        data = reports.combined(self.ws, sid('a')); reader = PdfReader(io.BytesIO(data))
        base = sum(len(PdfReader(io.BytesIO(reports.render(self.ws, sid('a'), True, k))).pages) for k in ('feedbackkaart', 'puntenoverzicht'))
        self.assertEqual(len(reader.pages), base); self.assertEqual([o.title for o in reader.outline], ['Feedback op je toets', 'Puntenoverzicht'])
        self.assertIsNone(json.loads(next((self.ws / 'final').rglob('manifest.json')).read_text())['combined']['prep'])
        self.assertEqual(len(zipfile.ZipFile(io.BytesIO(reports.class_zip(self.ws, '3NW'))).namelist()), len(STUDENTS))


if __name__ == '__main__': unittest.main()
