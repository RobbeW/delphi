"""Offline learner feedback page. Fictive data only."""
import base64
import contextlib
import hashlib
import io
import json
import shutil
import subprocess
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from eval_grading.app import dashboard as fd, exams, prep, reports
from eval_grading.app.__main__ import main
from eval_grading.tests.test_prep import class_pdf
from eval_grading.tests.test_reports import CODE, SECRET, build as build_pdfs, exercise, student

ROSTER = ('Klas;Voornaam;Achternaam;Geboortedatum\n3NW1;Demo;Zonnebloem;03/04/2012\n3NW1;Andere;Zonnebloem;04/05/2012\n'
          '3NW1;Zonder;Beoordeling;05/06/2012\n9XX1;X;Y;01/01/2012\n')


def person(name, class_name, approved=True, uid='a', exercises=None):
    s = student(approved=approved, exercises=exercises)
    s.update(id=uid * 12, name=name, class_name=class_name)
    return s


def state_of(*students):
    return {'format': 'delphi-grading-v1', 'binding': {'exam': exams.DEFAULT}, 'students': list(students)}


def decrypt(data, first, last, birth):
    key = fd._derive(first, last, birth, base64.b64decode(data['salt']), data['iterations'])
    record = data['records'].get(base64.b64encode(hashlib.sha256(key).digest()).decode())
    if record is None:
        return None
    plain = AESGCM(key).decrypt(base64.b64decode(record['iv']), base64.b64decode(record['data']), None)
    return json.loads(plain)


def page_data(html):
    script = html.split('const offlineData = ', 1)[1]
    return json.loads(script.split(';\n', 1)[0].replace('<\\/', '</'))


class Base(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.workspace = self.root / 'werkmap'
        self.workspace.mkdir()
        self.roster = self.root / 'klaslijst.csv'
        self.roster.write_text(ROSTER, encoding='utf-8')
        self.students = [person('Demo Zonnebloem', '3NW1', True, 'a'), person('Andere Zonnebloem', '3NW1', False, 'b'),
                         person('Onbekend Kind', '3NW1', True, 'c')]
        patcher = patch.object(fd.core, 'load', side_effect=lambda ws: state_of(*self.students))
        patcher.start()
        self.addCleanup(patcher.stop)

    def build(self, **kw):
        kw.setdefault('iterations', 1000)
        kw.setdefault('with_pdf', False)   # PDF behaviour has its own tests below
        return fd.build(self.workspace, self.roster, **kw)

    def page(self, **kw):
        done = self.build(**kw)
        return done, done['dashboard'].read_text(encoding='utf-8')


def make_docx(path, blocks):
    paragraphs = ''.join(f'<w:p><w:r><w:t>{text}</w:t></w:r></w:p>' for text in blocks)
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr('word/document.xml', f'<?xml version="1.0"?><w:document><w:body>{paragraphs}</w:body></w:document>')


class RosterTests(Base):
    def roster_of(self, text, encoding='utf-8-sig'):
        path = self.root / 'lijst.csv'
        path.write_bytes(text.encode(encoding))
        return fd.load_roster(path)

    def test_csv_headers_dates_and_errors(self):
        rows = self.roster_of('Klas;Voornaam;Naam;Geboortedatum\n3NW1;Émile;De Smet;03/04/2012\n')
        self.assertEqual((rows[0]['last'], rows[0]['birth']), ('De Smet', '2012-04-03'))
        rows = self.roster_of('klas,voornaam,achternaam,geboortedatum\nSYNTH,Zoë,Test,1.2.2012\n'.replace('1.2.2012', '01.02.2012'), 'cp1252')
        self.assertEqual((rows[0]['first'], rows[0]['birth']), ('Zoë', '2012-02-01'))
        with self.assertRaisesRegex(ValueError, 'Geboortedatum'):
            self.roster_of('Klas;Voornaam;Achternaam\nA;B;C\n')
        with self.assertRaisesRegex(ValueError, 'rij 2'):
            self.roster_of('Klas;Voornaam;Achternaam;Geboortedatum\nA;B;C;31/02/2012\n')

    def test_docx_profile_and_folder_with_duplicate_export(self):
        folder = self.root / 'profielen'
        folder.mkdir()
        blocks = ['Profiel Demo Zonnebloem 3NW1', 'Persoonlijke gegevens', 'Voornaam', 'Demo', 'Naam', 'Zonnebloem', 'Geboortedatum', '03/04/2012',
                  'Profiel Andere Zonnebloem 3NW1', 'Persoonlijke gegevens', 'Voornaam', 'Andere', 'Naam', 'Zonnebloem', 'Geboortedatum', '04/05/2012']
        make_docx(folder / 'a.docx', blocks)
        make_docx(folder / 'b.docx', blocks)   # same export twice
        (folder / 'c.csv').write_text('Klas;Voornaam;Naam;Geboortedatum\n3NW2;Lou;Peeters;01/01/2012\n', encoding='utf-8')
        rows = fd.load_roster(folder)
        self.assertEqual(sorted((r['class'], r['first'], r['last'], r['birth']) for r in rows),
                         [('3NW1', 'Andere', 'Zonnebloem', '2012-05-04'), ('3NW1', 'Demo', 'Zonnebloem', '2012-04-03'),
                          ('3NW2', 'Lou', 'Peeters', '2012-01-01')])
        broken = self.root / 'kapot.docx'
        make_docx(broken, ['Persoonlijke gegevens', 'Voornaam', 'X'])
        with self.assertRaisesRegex(ValueError, 'niet bruikbaar'):
            fd.load_roster(broken)

    def test_identity_normalisation(self):
        self.assertEqual(fd.normalize_identity('  ÉMILE’s  Straße '), "emile's strasse")

    def test_matching_flags_double_attempts(self):
        roster = [{'class': '3NW1', 'first': 'Zoë', 'last': 'De Test', 'birth': '2012-01-01', 'row': 'r2'},
                  {'class': '3NW1', 'first': 'Lou', 'last': 'Peeters', 'birth': '2012-01-01', 'row': 'r3'},
                  {'class': '3NW2', 'first': 'Lou', 'last': 'Peeters', 'birth': '2012-01-02', 'row': 'r4'}]
        learners = [{'classes': ['3NW1'], 'names': ['Zoe Detest', 'Zoë De Test']},
                    {'classes': ['3NW2'], 'names': ['Peeters Lou']}, {'classes': ['3NW2'], 'names': ['Lou Peeters']},
                    {'classes': ['3NW1'], 'names': ['Onbekend Kind']}]
        pairs, unmatched, conflicts, without = fd.match_roster(learners, roster)
        self.assertEqual([e['row'] for _, e in pairs], ['r2'])
        self.assertEqual(len(unmatched), 1)
        self.assertEqual([e['row'] for _, e in conflicts], ['r4', 'r4'])
        self.assertEqual([e['row'] for e in without], ['r3', 'r4'])

    def test_duplicate_name_and_birth_date_is_refused(self):
        salt = b'0' * 16
        twice = [({'first': 'Lou', 'last': 'Test', 'birth': '2012-05-06', 'row': 'r2'}, {}),
                 ({'first': 'LOU', 'last': 'test', 'birth': '2012-05-06', 'row': 'r3'}, {})]
        with self.assertRaisesRegex(ValueError, 'delen naam en geboortedatum'):
            fd.encrypt_records(twice, salt, 1000)

    def test_round_trip_and_compound_first_name(self):
        salt = b'0' * 16
        entry = {'first': 'Anna Marie', 'last': 'Test', 'birth': '2012-05-06', 'row': 'r2'}
        data = {'salt': base64.b64encode(salt).decode(), 'iterations': 1000, 'records': fd.encrypt_records([(entry, {'ok': 1})], salt, 1000)}
        self.assertEqual(decrypt(data, 'anna  marie', 'TEST', '2012-05-06'), {'ok': 1})
        self.assertEqual(decrypt(data, 'Anna', 'Test', '2012-05-06'), {'ok': 1})
        self.assertIsNone(decrypt(data, 'Anna', 'Test', '2012-05-07'))


class BuildTests(Base):
    def test_default_is_approved_only_and_private_content(self):
        done, html = self.page()
        self.assertEqual((done['learnerCards'], done['provisionalCards'], done['unmatchedReviews'], done['rosterWithoutReview']), (1, 0, 1, 2))
        self.assertEqual(done['skipped'], {'nietGoedgekeurd': 1})
        self.assertEqual(done['dashboard'], (self.workspace / 'reports/dashboard/feedback-dashboard.html').resolve())
        for secret in ('Zonnebloem', 'Peeters', SECRET, CODE.splitlines()[1], 'groot genoeg', 'aaaaaaaaaaaa', 'rationale', 'approved_revision',
                       'Docent', '2012-04-03', str(self.workspace), 'werkmap', 'Voorbeeld', 'Waiver', 'overgeslagen'):
            self.assertNotIn(secret, html, secret)
        self.assertNotIn('__', html.replace('__proto__', ''))
        data = page_data(html)
        self.assertFalse(data['provisional'])
        self.assertEqual([c['name'] for c in data['overview']['classes']], ['3NW1'])
        self.assertEqual(data['overview']['views']['']['summary']['registered'], 3)
        record = decrypt(data, 'DEMO', 'zonnebloem', '2012-04-03')
        self.assertEqual((record['first'], record['group']), ('Demo', '3NW1'))
        self.assertFalse(record['card']['provisional'])
        self.assertIsNone(decrypt(data, 'Andere', 'Zonnebloem', '2012-05-04')['card'])   # on the roster, not approved
        self.assertIsNone(decrypt(data, 'Demo', 'Zonnebloem', '2012-04-04'))
        self.assertEqual(sorted(data['records']), sorted(set(data['records'])))
        self.assertFalse(list(done['dashboard'].parent.glob('*koppeling*')))
        report = json.loads(done['matchReport'].read_text(encoding='utf-8'))
        self.assertEqual(report['ignoredRosterClasses'], ['9XX1'])
        self.assertEqual(done['matchReport'], (self.workspace / 'reports/teacher/feedback-dashboard-koppeling.json').resolve())
        self.assertIn("default-src 'none'", html)

    def test_pending_preview_is_labelled(self):
        done, html = self.page(include_pending=True)
        data = page_data(html)
        self.assertEqual((done['learnerCards'], done['provisionalCards']), (2, 1))
        self.assertTrue(data['provisional'])
        self.assertIn('Voorlopige versie', html)
        self.assertTrue(decrypt(data, 'Andere', 'Zonnebloem', '2012-05-04')['card']['provisional'])
        self.assertFalse(decrypt(data, 'Demo', 'Zonnebloem', '2012-04-03')['card']['provisional'])

    def test_nothing_approved_is_refused_with_hint(self):
        self.students = [person('Andere Zonnebloem', '3NW1', False, 'b')]
        with self.assertRaisesRegex(ValueError, '--include-pending'):
            self.build()

    def test_class_filter(self):
        self.students.append(person('Lou Peeters', '3NW2', True, 'd'))
        with self.assertRaisesRegex(ValueError, '3NW9'):
            self.build(class_names=['3NW9'])
        done = self.build(class_names=['3nw1'])
        self.assertEqual(done['learnerCards'], 1)

    def test_card_equals_pdf_derivation(self):
        s = self.students[0]
        s['exercises'][0]['criteria']['leesbaarheid']['points'] = 0.0
        _, html = self.page()
        card = decrypt(page_data(html), 'Demo', 'Zonnebloem', '2012-04-03')['card']
        exam = exams.spec(exams.DEFAULT)
        content = reports.card_content(s, exam)
        rows, strength, points = reports._derive(s, exam)
        self.assertEqual(content['points'], points)
        self.assertEqual(content['strength'], strength)
        self.assertEqual(card['strength'], strength)
        self.assertEqual([(w['title'], w['exercise'], w['text'], w['correction'], w['practice']) for w in card['werkpunten']],
                         [(p['title'], p['context'], p['observation'], p['correction'], p['practice']) for p in points])
        self.assertEqual(card['scoreText'], content['result'])
        self.assertEqual(card['calculation'], content['equation'])
        self.assertEqual(card['losses'], content['deductions'])
        self.assertEqual([x['range'] for x in card['exercises']], [reports._range(r['earned'], r['pending'], r['maximum']) for r in rows])
        self.assertLessEqual(len(card['werkpunten']), 3)
        # the PDF prints the same strings
        texts, _ = build_pdfs(s, final=True)
        flat = ' '.join(' '.join(texts['feedbackkaart']).split())
        for text in (card['scoreText'], card['strength']['text'], card['calculation'], *[w['text'] for w in card['werkpunten']],
                     *['Probeer dit: ' + w['correction'] for w in card['werkpunten']], *[x['label'] for x in card['losses']]):
            self.assertIn(' '.join(text.split()), flat)
        self.assertEqual({x['key'] for x in card['aspects']}, set(reports.LABELS))
        self.assertNotIn(SECRET, json.dumps(card))
        self.assertNotIn('groot genoeg', json.dumps(card))

    def test_pdf_card_content_has_no_private_fields(self):
        content = reports.card_content(self.students[0], exams.spec(exams.DEFAULT))
        blob = json.dumps(content, ensure_ascii=False)
        for secret in (SECRET, 'groot genoeg', 'Docent', 'abcdef123456', 'rationale', 'Zonnebloem'):
            self.assertNotIn(secret, blob)

    def test_pending_points_are_ranges(self):
        self.students[0]['exercises'][1]['criteria']['functioneel']['points'] = None
        self.students[0]['approved_revision'] = None
        done, html = self.page(include_pending=True)
        card = decrypt(page_data(html), 'Demo', 'Zonnebloem', '2012-04-03')['card']
        self.assertTrue(card['pending'])
        self.assertIsNone(card['percent'])
        self.assertIn('–', card['scoreText'])
        self.assertTrue(card['unresolved'])

    def test_output_guard(self):
        inside = fd.REPO / 'docs' / 'feedback-dashboard.html'
        with self.assertRaisesRegex(ValueError, 'projectmap'):
            self.build(output=inside)
        self.assertFalse(inside.exists())
        with self.assertRaisesRegex(ValueError, 'projectmap'):
            fd.check_output(fd.REPO / 'eval_grading' / 'app' / 'x.html')
        self.assertEqual(fd.check_output(fd.PRIVATE / 'x' / 'p.html'), (fd.PRIVATE / 'x' / 'p.html').resolve())
        self.assertEqual(fd.check_output(self.root / 'buiten.html'), (self.root / 'buiten.html').resolve())
        # a workspace inside the repository but outside private/ is refused as well
        with self.assertRaisesRegex(ValueError, 'projectmap'):
            fd.build(fd.REPO / 'docs' / 'werkmap', self.roster, iterations=1000)

    def test_cli(self):
        out = self.root / 'uit' / 'pagina.html'
        argv = ['prog', '--workspace', str(self.workspace), 'dashboard', '--roster', str(self.roster), '--output', str(out)]
        buf = io.StringIO()
        with patch('sys.argv', argv), contextlib.redirect_stdout(buf):
            main()
        self.assertTrue(out.is_file())
        self.assertIn('1 feedbackkaarten', buf.getvalue())
        self.assertIn('pagina-koppeling.json', buf.getvalue())
        bad = argv[:-1] + [str(fd.REPO / 'docs' / 'x.html')]
        with patch('sys.argv', bad), contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as caught:
            main()
        self.assertEqual(caught.exception.code, 1)

    @unittest.skipUnless(shutil.which('node'), 'Node.js ontbreekt')
    def test_page_decrypts_with_webcrypto(self):
        _, html = self.page()
        script = html.split('<script>', 1)[1].split('const $ = ', 1)[0]
        probe = script + """
findStudent({first: " démo ", last: "ZONNEBLOEM", birth: "2012-04-03"}).then(r => console.log(JSON.stringify(
  {first: r.first, score: r.card.scoreText})));"""
        result = subprocess.run(['node', '-e', probe], capture_output=True, text=True, timeout=60)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout)['first'], 'Demo')


class PdfTests(Base):
    """The combined PDF travels inside the encrypted payload, nowhere else."""

    def setUp(self):
        super().setUp()
        self.prep_dir = self.root / 'prep-src'
        self.prep_dir.mkdir()
        class_pdf(self.prep_dir / 'Feedback - 3NW1 - EXAMEN.pdf', [('Demo Zonnebloem', '3NW1', 1), ('Andere Zonnebloem', '3NW1', 1)])

    def index(self):
        prep.index(self.workspace, self.prep_dir)

    def pdf_of(self, data, first, last, birth):
        record = decrypt(data, first, last, birth)
        key = fd._derive(first, last, birth, base64.b64decode(data['salt']), data['iterations'])
        raw = data['records'][base64.b64encode(hashlib.sha256(key).digest()).decode()]
        self.assertIs(record['pdf'], True)
        return record, AESGCM(key).decrypt(base64.b64decode(raw['pdfIv']), base64.b64decode(raw['pdfData']), None)

    def test_payload_holds_exactly_the_final_combined_pdf(self):
        self.index()
        done, html = self.page(with_pdf=True)
        record, pdf = self.pdf_of(page_data(html), 'Demo', 'Zonnebloem', '2012-04-03')
        self.assertTrue(pdf.startswith(b'%PDF'))
        self.assertFalse(record['pdfDraft'])
        manifest = json.loads(next((self.workspace / 'final').rglob('manifest.json')).read_text())
        stored = next((self.workspace / 'final').rglob(prep.COMBINED)).read_bytes()
        self.assertEqual(hashlib.sha256(pdf).hexdigest(), hashlib.sha256(stored).hexdigest())
        self.assertEqual(manifest['combined']['sha256'], hashlib.sha256(pdf).hexdigest())
        from pypdf import PdfReader
        self.assertEqual(len(PdfReader(io.BytesIO(pdf)).pages), manifest['combined']['pages'])
        self.assertEqual(manifest['combined']['prep']['file'], 'Feedback - 3NW1 - EXAMEN.pdf')
        self.assertEqual((done['withPdf'], done['pdfs']), (True, 1))
        # card content is unchanged and the roster-only learner has neither card nor PDF
        self.assertFalse(record['card']['provisional'])
        self.assertNotIn('pdf', decrypt(page_data(html), 'Andere', 'Zonnebloem', '2012-05-04'))

    def test_nothing_readable_outside_the_ciphertext(self):
        self.index()
        _, html = self.page(with_pdf=True)
        data = page_data(html)
        _, pdf = self.pdf_of(data, 'Demo', 'Zonnebloem', '2012-04-03')
        self.assertNotIn('%PDF', html)
        self.assertNotIn('JVBER', html)
        self.assertNotIn(base64.b64encode(pdf[:300]).decode()[:40], html)
        self.assertNotIn('application/pdf;base64', html)
        for record in data['records'].values():
            self.assertNotIn('JVBER', record['data'][:8])
        self.assertEqual(set(data), {'title', 'generated', 'provisional', 'overview', 'salt', 'iterations', 'records'})

    def test_without_pdf_builds_a_page_without_pdfs_even_when_prep_is_missing(self):
        self.index()
        (self.prep_dir / 'Feedback - 3NW1 - EXAMEN.pdf').write_bytes(b'veranderd')   # prep sha changed
        done, html = self.page(with_pdf=False)
        record = decrypt(page_data(html), 'Demo', 'Zonnebloem', '2012-04-03')
        self.assertNotIn('pdf', record)
        self.assertEqual((done['withPdf'], done['pdfs']), (False, 0))
        self.assertFalse((self.workspace / 'final').exists())

    def test_missing_prep_or_changed_sha_is_refused_listing_the_students(self):
        self.students.append(person('Lou Peeters', '3NW1', True, 'd'))
        self.roster.write_text(ROSTER + '3NW1;Lou;Peeters;01/01/2012\n', encoding='utf-8')
        self.index()                                                    # Lou Peeters has no prep and no override
        with self.assertRaisesRegex(ValueError, r'Vrijgave geweigerd.*Lou Peeters \(3NW1\).*geen voorbereiding gekoppeld.*--without-pdf'):
            self.build(with_pdf=True)
        self.assertFalse((self.workspace / 'reports').exists())          # nothing written
        (self.workspace / 'prep' / 'overrides.json').write_text(json.dumps([{'student_id': 'd' * 12, 'none': True, 'reason': 'Afwezig'}]))
        self.index()
        (self.prep_dir / 'Feedback - 3NW1 - EXAMEN.pdf').write_bytes(b'veranderd')
        with self.assertRaisesRegex(ValueError, r'Vrijgave geweigerd.*gewijzigd of ontbreekt'):
            self.build(with_pdf=True)

    def test_include_pending_embeds_a_draft_labelled_as_preview(self):
        self.index()
        done, html = self.page(with_pdf=True, include_pending=True)
        data = page_data(html)
        pending, pdf = self.pdf_of(data, 'Andere', 'Zonnebloem', '2012-05-04')
        approved, final_pdf = self.pdf_of(data, 'Demo', 'Zonnebloem', '2012-04-03')
        self.assertEqual((pending['pdfDraft'], approved['pdfDraft']), (True, False))
        self.assertEqual(done['pdfs'], 2)
        self.assertTrue(pdf.startswith(b'%PDF'))
        manifest = json.loads(next((self.workspace / 'drafts').rglob('manifest.json')).read_text())
        self.assertFalse(manifest['final'])
        self.assertEqual(manifest['combined']['sha256'], hashlib.sha256(pdf).hexdigest())
        from pypdf import PdfReader
        self.assertIn('Voorlopige beoordeling', ' '.join(p.extract_text() for p in PdfReader(io.BytesIO(pdf)).pages))

    def test_cli_reports_size_without_pdf_and_warns_above_25_mb(self):
        out = self.root / 'uit' / 'pagina.html'
        argv = ['prog', '--workspace', str(self.workspace), 'dashboard', '--roster', str(self.roster), '--output', str(out)]
        buf = io.StringIO()
        with patch('sys.argv', argv + ['--without-pdf']), contextlib.redirect_stdout(buf):
            main()
        self.assertIn('Paginagrootte: ', buf.getvalue())
        self.assertIn('MB', buf.getvalue())
        self.assertIn('zonder PDF', buf.getvalue())
        self.assertNotIn('WAARSCHUWING', buf.getvalue())
        real = fd.build
        def big(*a, **k):
            done = real(*a, **k)
            done['bytes'] = 26_000_000
            return done
        buf = io.StringIO()
        with patch('sys.argv', argv), patch.object(fd, 'build', side_effect=big), contextlib.redirect_stdout(buf):
            main()
        self.assertIn('Paginagrootte: 26.0 MB', buf.getvalue())
        self.assertIn('WAARSCHUWING', buf.getvalue())
        self.assertIn('--class', buf.getvalue())

    def test_template_has_the_two_buttons_and_revokes_the_blob_url(self):
        template = fd.TEMPLATE.read_text(encoding='utf-8')
        self.assertIn('"Open je feedback (PDF)"', template)
        self.assertIn('"Download PDF"', template)
        self.assertIn('"feedback-"', template)
        self.assertIn('link.download = pdfFilename(data)', template)
        self.assertIn('URL.createObjectURL', template)
        self.assertEqual(template.count('URL.revokeObjectURL'), 1)
        # revoked on close (clearLookup), on pagehide and when another learner unlocks (renderStudent)
        clear = template.split('function clearLookup() {', 1)[1].split('\n}\n', 1)[0]
        self.assertIn('revokePdf();', clear)
        self.assertIn('addEventListener("pagehide", clearLookup)', template)
        self.assertIn('function renderStudent(data) {\n  revokePdf();', template)
        self.assertIn('if (data.pdfBytes) {', template)               # hidden when the payload has no PDF
        self.assertIn('.result-actions, .pdf-note', template)    # print view unaffected
        self.assertIn('prefers-reduced-motion', template)
        self.assertIn('class="primary"', template)

    @unittest.skipUnless(shutil.which('node'), 'Node.js ontbreekt')
    def test_page_decrypts_pdf_with_webcrypto(self):
        self.index()
        _, html = self.page(with_pdf=True)
        script = html.split('<script>', 1)[1].split('const $ = ', 1)[0]
        probe = script + """
findStudent({first: " démo ", last: "ZONNEBLOEM", birth: "2012-04-03"}).then(r => console.log(JSON.stringify(
  {first: r.first, head: String.fromCharCode(...r.pdfBytes.slice(0, 5)), size: r.pdfBytes.length, draft: r.pdfDraft})));"""
        script_file = self.root / 'probe.js'                         # a file: the page is too long for argv
        script_file.write_text(probe, encoding='utf-8')
        result = subprocess.run(['node', str(script_file)], capture_output=True, text=True, timeout=120)
        self.assertEqual(result.returncode, 0, result.stderr)
        got = json.loads(result.stdout)
        self.assertEqual((got['first'], got['head'], got['draft']), ('Demo', '%PDF-', False))
        stored = next((self.workspace / 'final').rglob(prep.COMBINED)).read_bytes()
        self.assertEqual(got['size'], len(stored))


if __name__ == '__main__':
    unittest.main()
