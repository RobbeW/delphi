import csv
import io
import json
from pathlib import Path
import tempfile
import unittest
import zipfile
from eval_grading.app import core, panel
from eval_grading.app.exams import kerstexamen_j3_2026 as K

CONTENT=Path(__file__).resolve().parents[2]/K.EXAM['content_root']


class PanelPipeline(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(); root=Path(self.tmp.name); self.ws=root/'private'; archive=root/'export.zip'; score=root/'scores.csv'
        account={'id':'1','username':'emma.peeters','last_name':'Peeters','first_name':'Emma','full_name':'Emma Peeters','email':'emma@example.test','labels':'3nw1','Total Score':'','Total Max':'26.0'}
        for e in K.EXAM['exercises']: account[e['export_name']+' Score']=''; account[e['export_name']+' Max']=str(float(sum(e['maxima'])))
        common={k:account[k] for k in ('username','last_name','first_name','full_name','email','labels')}
        good=(CONTENT/'16 Kratten Water'/'solution'/'solution.nl.py').read_text().replace('# Vraag het aantal flessen','# Gemaakt door Emma Peeters')
        broken='getal = int(input())\nif getal > 0\n    print(getal)\n'
        records=[dict(common,filename='Emma Peeters/kratten.py',id='1',status='correct',score='',max_score='',submission_id='10',name_nl='Kratten water',exercise_id='5',created_at='2026-12-01'),
                 dict(common,filename='Emma Peeters/deelbaar.py',id='1',status='compilation error',score='',max_score='',submission_id='11',name_nl='Deelbaar door negen - uitdagend',exercise_id='6',created_at='2026-12-01')]
        def table(rows):
            f=io.StringIO(newline=''); w=csv.DictWriter(f,fieldnames=list(rows[0])); w.writeheader(); w.writerows(rows); return f.getvalue().encode()
        score.write_bytes(table([account]))
        with zipfile.ZipFile(archive,'w') as z:
            z.writestr('info.csv',table(records)); z.writestr(records[0]['filename'],good); z.writestr(records[1]['filename'],broken)
        self.state=core.intake(archive,score,self.ws,CONTENT,False,K.EXAM['id'])
        self.summary=panel.export(self.ws)
        self.out=panel.folder(self.ws)
    def tearDown(self): self.tmp.cleanup()

    def packet(self,eid): return json.loads((self.out/'packets'/(eid+'.json')).read_text())
    def verdict(self,key,points=(1,1,1)):
        return {'key':key,**{k:{'points':p,'rationale':'Gemotiveerd aan de hand van de code.'} for k,p in zip(panel.GRADED,points)},
                'feedback':{'strength':'Je invoer en uitvoer kloppen.','improve':'Controleer je voorwaarden.'},'director_note':''}
    def write_round(self,final):
        for level in panel.LEVELS:
            for eid,items in final.items():
                p=self.out/'grades'/level/(eid+'.json'); p.parent.mkdir(parents=True,exist_ok=True); p.write_text(json.dumps(items))
        for eid,items in final.items():
            p=self.out/'final'/(eid+'.json'); p.parent.mkdir(parents=True,exist_ok=True); p.write_text(json.dumps(items))

    def test_packets_are_anonymous_and_only_submitted_work(self):
        self.assertEqual(self.summary['packets'],2); self.assertEqual(self.summary['submissions'],2); self.assertEqual(self.summary['names_scrubbed'],2)
        text=''.join(p.read_text() for p in (self.out/'packets').glob('*.json'))
        for secret in ('Emma','Peeters','emma@example.test','emma.peeters',self.state['students'][0]['id']):
            self.assertNotIn(secret,text)
        self.assertIn('[naam]',text)
        self.assertFalse((self.out/'packets'/'busnummers.json').exists())
        sub=self.packet('deelbaar-uitdagend')['submissions'][0]; self.assertFalse(sub['program_starts'])
        keys=json.loads((self.out/'keymap.json').read_text()); panel.export(self.ws)
        self.assertEqual(json.loads((self.out/'keymap.json').read_text()),keys)

    def test_packets_scrub_learner_output_from_test_evidence(self):
        state = core.load(self.ws)
        exercise = state['students'][0]['exercises'][0]
        exercise['diagnostics']['math_probes']['first_failure'] = {'actual': 'eMmA.PeEtErS emma@example.test'}
        core.atomic(self.ws/'baseline.json', state)
        core.atomic(self.ws/'state.json', state)
        panel.export(self.ws)
        tests = self.packet('kratten-water')['submissions'][0]['local_pipeline']['math_probes']
        self.assertEqual(tests['first_failure']['actual'], '[naam] [email]')

    def test_apply_validates_and_stores_unapproved(self):
        k1=self.packet('kratten-water')['submissions'][0]['key']; k2=self.packet('deelbaar-uitdagend')['submissions'][0]['key']
        self.write_round({'kratten-water':[self.verdict(k1)],'deelbaar-uitdagend':[self.verdict(k2,(0.5,2,1))]})
        result=panel.apply(self.ws,write=True)
        self.assertFalse(result['written']); self.assertTrue(any('niet start' in p for p in result['problems']))
        self.write_round({'kratten-water':[self.verdict(k1)],'deelbaar-uitdagend':[self.verdict(k2,(0.5,1,1))]})
        self.assertEqual(panel.apply(self.ws)['problems'],[])
        result=panel.apply(self.ws,write=True); self.assertTrue(result['written'])
        student=core.load(self.ws)['students'][0]
        self.assertEqual(student['history'][-1]['actor'],panel.ACTOR); self.assertFalse(core.is_approved(student))
        e=next(x for x in student['exercises'] if x['id']=='deelbaar-uitdagend')
        self.assertEqual(e['criteria']['programmeerconcepten']['points'],1); self.assertFalse(e['criteria']['programmeerconcepten']['checked'])
        self.assertEqual(e['criteria']['functioneel']['points'],0)
        notes=panel.notes_for(self.ws); self.assertEqual(notes[student['id']]['kratten-water']['graders']['hoog']['leesbaarheid'],1)

    def test_teacher_work_is_not_overwritten(self):
        k1=self.packet('kratten-water')['submissions'][0]['key']; k2=self.packet('deelbaar-uitdagend')['submissions'][0]['key']
        student=self.state['students'][0]; core.save_review(self.ws,student['id'],0,'Docent',student['exercises'])
        self.write_round({'kratten-water':[self.verdict(k1)],'deelbaar-uitdagend':[self.verdict(k2,(0.5,1,1))]})
        result=panel.apply(self.ws,write=True,force=True)
        self.assertFalse(result['written']); self.assertTrue(any('Revisie' in p for p in result['problems']))   # force does not lift the export binding
        panel.export(self.ws)
        result=panel.apply(self.ws,write=True)
        self.assertFalse(result['written']); self.assertTrue(any('leerkracht' in p for p in result['problems']))
        self.assertTrue(panel.apply(self.ws,write=True,force=True)['written'])

    def test_illegal_level_and_missing_verdict(self):
        k1=self.packet('kratten-water')['submissions'][0]['key']
        self.write_round({'kratten-water':[self.verdict(k1,(0.75,1,1))]})
        problems=panel.apply(self.ws)['problems']
        self.assertTrue(any('niet toegelaten' in p for p in problems)); self.assertTrue(any('deelbaar-uitdagend' in p for p in problems))

if __name__=='__main__': unittest.main()
