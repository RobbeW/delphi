import http.client
import io
import re
import tempfile
import threading
import unittest
import zipfile
from unittest.mock import patch
from eval_grading.app import core, exams, reports, server
from eval_grading.tests.test_reports import student


class ReportServerTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(); self.addCleanup(self.dir.cleanup)
        self.s = student(approved=True)
        patcher = patch.object(core, 'load', return_value={'students': [self.s], 'binding': {'exam': exams.DEFAULT}}); patcher.start(); self.addCleanup(patcher.stop)
        self.srv = server.make_server(self.dir.name, 0); threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.addCleanup(self.srv.server_close); self.addCleanup(self.srv.shutdown)
        self.token = re.search(rb'content="([^"]+)"', self.get('/', False)[2].split(b'name="review-token"')[1]).group(1).decode()

    def get(self, path, token=True):
        c = http.client.HTTPConnection('127.0.0.1', self.srv.server_port)
        c.request('GET', path, headers={'X-Review-Token': self.token} if token else {})
        r = c.getresponse(); body = r.read(); c.close(); return r.status, r, body

    def test_file_selector(self):
        sid = self.s['id']
        for key, name in reports.FILES.items():
            status, r, body = self.get(f'/api/final?id={sid}&file={key}')
            self.assertEqual(status, 200); self.assertTrue(body.startswith(b'%PDF')); self.assertIn(name, r.getheader('Content-Disposition'))
        self.assertTrue(self.get(f'/api/draft?id={sid}')[2].startswith(b'%PDF'))
        self.assertEqual(self.get(f'/api/final?id={sid}&file=feedback')[0], 400)
        self.assertEqual(self.get(f'/api/final?id={sid}', False)[0], 403)

    def test_final_zip(self):
        sid = self.s['id']
        status, r, body = self.get(f'/api/final-zip?id={sid}')
        self.assertEqual((status, r.getheader('Content-Type')), (200, 'application/zip'))
        self.assertEqual(sorted(zipfile.ZipFile(io.BytesIO(body)).namelist()), sorted(reports.FILES.values()))
        self.assertEqual(self.get(f'/api/final-zip?id={sid}', False)[0], 403)
        self.s['approved_revision'] = None
        self.assertEqual(self.get(f'/api/final-zip?id={sid}')[0], 400)

    def test_final_combined(self):
        sid = self.s['id']
        status, r, body = self.get(f'/api/final-combined?id={sid}')
        self.assertEqual((status, r.getheader('Content-Type')), (200, 'application/pdf')); self.assertTrue(body.startswith(b'%PDF'))
        self.assertIn('feedback-en-voorbereiding.pdf', r.getheader('Content-Disposition')); self.assertEqual(r.getheader('X-Voorbereiding'), 'geen')
        self.assertEqual(self.get(f'/api/final-combined?id={sid}', False)[0], 403)
        self.assertTrue(self.get(f'/api/draft?id={sid}&file=combined')[2].startswith(b'%PDF'))
        self.s['approved_revision'] = None
        self.assertEqual(self.get(f'/api/final-combined?id={sid}')[0], 400)


if __name__ == '__main__': unittest.main()
