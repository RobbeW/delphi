import csv
import io
from pathlib import Path
import tempfile
import unittest
import zipfile
from eval_grading.app import core, exams
from eval_grading.app.evaluator import run
from eval_grading.app.exams import kerstexamen_j3_2026 as K

CONTENT=Path(__file__).resolve().parents[2]/K.EXAM['content_root']
EXAM=K.EXAM


def exercise(slug): return next(e for e in EXAM['exercises'] if e['id']==slug)


class KerstexamenProposals(unittest.TestCase):
    def proposal(self,slug,code,status='wrong'):
        e=exercise(slug); tests,_=core.tests_for(CONTENT,e['folder'])
        return core.proposal(code,status,e,tests,True,K.enrich)

    def test_rubric_totals_26(self):
        self.assertEqual(sum(sum(e['maxima']) for e in EXAM['exercises']),26)
        self.assertEqual([sum(e['maxima']) for e in EXAM['exercises']],[4,4,4,4,5,5])
        self.assertEqual(exams.levels(2,'programmeerconcepten'),[0,1,2]); self.assertEqual(exams.levels(1,'functioneel'),[0,1])

    def test_reference_solutions_get_full_marks(self):
        for e in EXAM['exercises']:
            with self.subTest(exercise=e['id']):
                code=(CONTENT/e['folder']/'solution'/'solution.nl.py').read_text()
                diag,criteria,_=self.proposal(e['id'],code,'correct')
                self.assertEqual([c['points'] for c in criteria.values()],e['maxima'])
                self.assertEqual(diag['math_probes']['passed'],diag['math_probes']['tested'])

    def test_input_alone_earns_nothing(self):
        for code in ['aantal = input("Aantal? ")\n','aantal = int(input("Aantal? "))\n']:
            _,criteria,_=self.proposal('kratten-water',code)
            self.assertEqual(criteria['leesbaarheid']['points'],0)
            self.assertEqual(criteria['programmeerconcepten']['points'],0)

    def test_ticket_number_must_stay_text(self):
        code='b=input()\nlijn=input()\nrit=int(input())\nprint("De bus naar",b,"heeft lijn",lijn+".")\nprint("De ticketcode is:",lijn+str(rit))\n'
        _,criteria,_=self.proposal('busnummers',code)
        self.assertEqual(criteria['programmeerconcepten']['points'],.5)
        self.assertLess(criteria['wiskundeconcepten']['points'],1)

    def test_lucky_condition_is_flagged(self):
        code='getal=int(input())\nif getal % 9:\n    print(getal,"is niet deelbaar door 9.")\nelse:\n    print(getal,"is deelbaar door 9.")\n'
        _,criteria,feedback=self.proposal('deelbaar-eenvoudig',code,'correct')
        self.assertEqual(criteria['programmeerconcepten']['points'],.5)
        self.assertIn('vergelijking',feedback['improve'])

    def test_partly_correct_math_gets_half(self):
        code='import math\nzijde=float(input())\nopp=zijde**2\nstraal=opp/2/math.pi\nprint("De oppervlakte van zowel de cirkel als die van het vierkant zijn",round(opp,2),"cm².")\nprint("De straal van de cirkel is",round(straal,1),"cm.")\n'
        _,criteria,feedback=self.proposal('creatieve-leerlingen',code)
        self.assertEqual(criteria['wiskundeconcepten']['points'],.5)
        self.assertIn('Bij invoer 6.2',feedback['improve'])

    def test_conditional_else_caps_but_stays_open(self):
        code='aantal=int(input())\nif aantal >= 7:\n    print(1)\nelse aantal >= 2:\n    print(2)\n'
        diag,criteria,_=self.proposal('xxxxxl-bonus',code,'compilation error')
        self.assertEqual(diag['programming_cap'],1)
        self.assertIsNone(criteria['programmeerconcepten']['points'])
        self.assertEqual(criteria['functioneel']['points'],0)


class KerstexamenIntake(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(); root=Path(self.tmp.name); self.ws=root/'private'; self.archive=root/'export.zip'; self.score=root/'scores.csv'
        self.account={'id':'1','username':'synthetic','last_name':'Leerling','first_name':'Test','full_name':'Test Leerling','email':'test@example.test','labels':'3nw1','Total Score':'','Total Max':'26.0'}
        for e in EXAM['exercises']:
            self.account[e['export_name']+' Score']=''; self.account[e['export_name']+' Max']=str(float(sum(e['maxima'])))
        common={k:self.account[k] for k in ('username','last_name','first_name','full_name','email','labels')}
        self.records=[dict(common,filename='Test Leerling/kratten.py',id='1',status='correct',score='',max_score='',submission_id='10',name_nl='Kratten water',exercise_id='5',created_at='2026-12-01')]
        self.teacher=dict(self.records[0],filename='Leerkracht/kratten.py',id='99',username='docent',first_name='Doc',last_name='Ent',full_name='Doc Ent',email='docent@example.test',labels='',submission_id='11')
        self.code=(CONTENT/exercise('kratten-water')['folder']/'solution'/'solution.nl.py').read_text()
    def tearDown(self): self.tmp.cleanup()
    def write(self,records):
        def table(rows):
            f=io.StringIO(newline=''); w=csv.DictWriter(f,fieldnames=list(rows[0])); w.writeheader(); w.writerows(rows); return f.getvalue().encode()
        self.score.write_bytes(table([self.account]))
        with zipfile.ZipFile(self.archive,'w') as z:
            z.writestr('info.csv',table(records))
            for r in records: z.writestr(r['filename'],self.code)
    def intake(self): return core.intake(self.archive,self.score,self.ws,CONTENT,False,EXAM['id'])

    def test_status_comes_from_manifest_and_teacher_run_is_ignored(self):
        self.write(self.records+[self.teacher]); state=self.intake()
        self.assertEqual(state['intake']['excluded_submissions'],1); self.assertEqual(state['binding']['exam'],EXAM['id'])
        student=state['students'][0]; self.assertEqual(core.totals(student)['maximum'],26)
        first=student['exercises'][0]; self.assertEqual(first['source']['status'],'correct'); self.assertEqual(first['criteria']['functioneel']['points'],1)
        self.assertEqual(student['exercises'][1]['source']['status'],'unstarted')
        self.assertEqual(core.load(self.ws)['students'][0]['id'],student['id'])

    def test_rubric_maximum_must_match_scoresheet(self):
        self.account['Kratten water Max']='5.0'; self.write(self.records)
        with self.assertRaises(ValueError): self.intake()

    def test_unknown_labelled_account_is_rejected(self):
        self.teacher['labels']='3nw1'; self.write(self.records+[self.teacher])
        with self.assertRaises(ValueError): self.intake()

    def test_levels_follow_rubric_on_save(self):
        self.write(self.records); state=self.intake(); student=state['students'][0]; es=student['exercises']
        es[4]['criteria']['programmeerconcepten']['points']=1.5
        with self.assertRaises(ValueError): core.save_review(self.ws,student['id'],0,'Docent',es)
        es[4]['criteria']['programmeerconcepten']['points']=1
        self.assertEqual(core.save_review(self.ws,student['id'],0,'Docent',es)['revision'],1)


class InterpreterMath(unittest.TestCase):
    def test_math_and_membership(self):
        self.assertEqual(run('import math\nprint(round(math.sqrt(16/math.pi),1), math.floor(7/2))')['output'],'2.3 3\n')
        self.assertEqual(run('from math import sqrt, pi\nprint(round(sqrt(pi),2))')['output'],'1.77\n')
        self.assertEqual(run('code=input()\nprint(code in ["a","b"], code not in "xyz")','a')['output'],'True True\n')
        self.assertEqual(run('print(y)')['state'],'error')
        for code in ['print(math.sqrt(4))','import math\nx=math','print([1]*10**9)','import math\nprint(math.e)']:
            self.assertEqual(run(code)['state'],'unsupported',code)

if __name__=='__main__': unittest.main()
