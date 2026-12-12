"""Private, revision-bound learner PDFs and teacher exports."""
import csv
import fcntl
import io
import os
from pathlib import Path
import re
import tempfile
import unicodedata
import zipfile
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.graphics.shapes import Circle, Drawing, String
from reportlab.lib.pagesizes import A4
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak
import reportlab
from . import core, prep

LAYOUT='exam-feedback-v8'
FILES={'feedbackkaart':'feedbackkaart.pdf','puntenoverzicht':'puntenoverzicht.pdf','code':'code-met-feedback.pdf'}
COMBINED=prep.COMBINED
NAMES={**FILES,'combined':COMBINED}  # every selectable file; 'combined' is the one PDF students receive
LABELS={'functioneel':'Functioneel','leesbaarheid':'Leesbaarheid','programmeerconcepten':'Programmeerconcepten','wiskundeconcepten':'Wiskundeconcepten'}
FONT=Path(reportlab.__file__).parent/'fonts'
ROOT=Path(__file__).resolve().parents[2]
pdfmetrics.registerFont(TTFont('Vera',str(FONT/'Vera.ttf')))
pdfmetrics.registerFont(TTFont('VeraBold',str(FONT/'VeraBd.ttf')))
pdfmetrics.registerFontFamily('Vera',normal='Vera',bold='VeraBold',italic='Vera',boldItalic='VeraBold')
PURPLE=colors.HexColor('#5200FF'); INK=colors.HexColor('#160033'); PALE=colors.HexColor('#F0EBFF'); PANEL=colors.HexColor('#F5F1FF'); MUTED=colors.HexColor('#625B70'); RULE=colors.HexColor('#E2DDEA')
CODE_WRAP=86  # Courier 9 pt: 0.6 em per character in about 166 mm

def _styles():
    styles=getSampleStyleSheet()
    for style in styles.byName.values(): style.fontName='Vera'
    def add(name,parent,**kw): styles.add(ParagraphStyle(name=name,parent=styles[parent],**kw))
    add('BrandTitle','Title',fontName='VeraBold',textColor=INK,fontSize=19,leading=23,spaceAfter=12,alignment=0)
    add('BrandHeading','Heading2',fontName='VeraBold',textColor=PURPLE,spaceBefore=12,spaceAfter=6)
    add('BrandBody','BodyText',textColor=INK,fontSize=10,leading=14,spaceAfter=6,splitLongWords=True)
    add('BrandSmall','BodyText',textColor=INK,fontSize=8,leading=11,splitLongWords=True)
    add('CardTitle','BrandTitle',fontSize=24,leading=28,textColor=PURPLE,spaceAfter=10)
    add('CardScore','CardTitle',fontSize=22,leading=28,spaceAfter=0)
    add('CardHeading','BrandHeading',textColor=INK)
    add('CardPanelText','BrandBody',spaceAfter=0)
    add('CardPractice','BrandSmall',textColor=PURPLE)
    add('CardMuted','BrandSmall',textColor=MUTED)
    add('CardTableBody','BrandSmall',fontSize=8.5,leading=10.5)
    add('CardTableHead','CardTableBody',fontName='VeraBold',textColor=PURPLE)
    return styles

def fmt(value): return f'{value:g}'.replace('.',',')
def _p(text,style): return Paragraph(escape(str(text)).replace('\n','<br/>'),style)
def _range(earned,pending,maximum): return fmt(earned)+(('–'+fmt(earned+pending)) if pending else '')+' / '+fmt(maximum)

def _table(rows,widths):
    t=Table(rows,colWidths=widths,repeatRows=1,hAlign='LEFT')
    t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),PALE),('VALIGN',(0,0),(-1,-1),'TOP'),('LINEBELOW',(0,0),(-1,-1),.3,RULE),
                           ('LEFTPADDING',(0,0),(-1,-1),5),('RIGHTPADDING',(0,0),(-1,-1),5),('TOPPADDING',(0,0),(-1,-1),5),('BOTTOMPADDING',(0,0),(-1,-1),5)]))
    return t

def _card_table(values,widths,styles,total_row=False):
    rows=[[_p(cell,styles['CardTableHead'] if i==0 or (total_row and i==len(values)-1) else styles['CardTableBody']) for cell in row] for i,row in enumerate(values)]
    t=_table(rows,widths)
    if total_row: t.setStyle(TableStyle([('BACKGROUND',(0,-1),(-1,-1),PANEL)]))
    return t

def _panel(rows,widths,commands=()):
    return Table(rows,colWidths=widths,cornerRadii=[11]*4,splitByRow=0,hAlign='LEFT',
                 style=TableStyle([('BACKGROUND',(0,0),(-1,-1),PANEL),('VALIGN',(0,0),(-1,-1),'MIDDLE'),('LEFTPADDING',(0,0),(-1,-1),12),('RIGHTPADDING',(0,0),(-1,-1),12),
                                   ('TOPPADDING',(0,0),(-1,-1),7),('BOTTOMPADDING',(0,0),(-1,-1),7),*commands]))

def _badge(number):
    badge=Drawing(22,22)
    badge.add(Circle(11,11,10,strokeColor=None,fillColor=PURPLE))
    badge.add(String(11,8,str(number),fontName='VeraBold',fontSize=9,fillColor=colors.white,textAnchor='middle'))
    return badge

def _header(canvas,doc,final,label):
    margin=15*mm
    canvas.setFillColor(PURPLE); canvas.rect(0,A4[1]-4.5*mm,A4[0],4.5*mm,fill=1,stroke=0)
    icon=ROOT/'favicon.png'
    if icon.exists(): canvas.drawImage(str(icon),margin,A4[1]-28*mm,12*mm,12*mm,mask='auto')
    canvas.setFont('VeraBold',10); canvas.setFillColor(INK); canvas.drawString(margin+16*mm,A4[1]-21*mm,'Python in de Klas')
    canvas.setFont('Vera',8); canvas.setFillColor(MUTED); canvas.drawString(margin+16*mm,A4[1]-26.5*mm,label)
    if not final:
        canvas.setFont('VeraBold',9); canvas.setFillColor(PURPLE); canvas.drawRightString(A4[0]-margin,A4[1]-21*mm,'Voorlopige beoordeling')
    canvas.setStrokeColor(RULE); canvas.line(margin,15*mm,A4[0]-margin,15*mm)
    canvas.setFont('Vera',7); canvas.setFillColor(MUTED)
    canvas.drawString(margin,10.5*mm,'© 2026 Robbe Wulgaert · AI in de Klas · robbewulgaert.be')
    canvas.drawRightString(A4[0]-margin,10.5*mm,str(doc.page))

def _document(path,story,title,final,label):
    margin=15*mm
    doc=SimpleDocTemplate(str(path),pagesize=A4,leftMargin=margin,rightMargin=margin,topMargin=34*mm,bottomMargin=19*mm,title=title,author='Python in de Klas')
    def decorate(canvas,doc): _header(canvas,doc,final,label)
    doc.build(story,onFirstPage=decorate,onLaterPages=decorate)

def _practice(exam,exercise_id):
    spec=next((e for e in (exam or {}).get('exercises',[]) if e.get('id')==exercise_id),{})
    entry=spec.get('practice')
    return entry.get('label') if isinstance(entry,dict) else entry if isinstance(entry,str) and entry else None

def _sums(criteria):
    earned=sum(c['points'] for c in criteria if c['points'] is not None)
    pending=sum(c['max'] for c in criteria if c['points'] is None)
    maximum=sum(c['max'] for c in criteria)
    return earned,pending,maximum

def _derive(student,exam):
    """Strength and work points follow deterministically from the reviewed scores; no new data is stored."""
    rows=[]
    for index,e in enumerate(student['exercises']):
        earned,pending,maximum=_sums(list(e['criteria'].values()))
        rows.append({'index':index,'exercise':e,'earned':earned,'pending':pending,'maximum':maximum,'loss':maximum-earned-pending})
    strength=None
    submitted=[r for r in rows if (r['exercise'].get('source') or {}).get('state')=='submitted' and r['maximum']>0]
    if submitted:
        best=max(submitted,key=lambda r:(r['earned']/r['maximum'],-r['index']))
        text=(best['exercise'].get('feedback') or {}).get('strength')
        if best['earned']>0 and text: strength={'title':best['exercise']['title'],'text':text}
    points=[]
    for r in sorted((r for r in rows if r['loss']>0),key=lambda r:(-r['loss'],r['index']))[:3]:
        e=r['exercise']
        lost=[LABELS[k].lower()+' ('+fmt(c['points'])+' / '+fmt(c['max'])+')' for k,c in e['criteria'].items() if c['points'] is not None and c['points']<c['max']]
        listing=lost[0] if len(lost)==1 else ', '.join(lost[:-1])+' en '+lost[-1]
        points.append({'title':e['title'],'context':'Oefening '+str(r['index']+1),'index':r['index'],'observation':'Je verloor punten bij '+listing+'.',
                       'correction':(e.get('feedback') or {}).get('improve',''),'practice':_practice(exam,e['id'])})
    return rows,strength,points

def _criteria(student):
    """Score per criterion over all exercises: the 'Je score per criterium' row of the card."""
    result=[]
    for key,label in LABELS.items():
        earned,pending,maximum=_sums([e['criteria'][key] for e in student['exercises'] if key in e['criteria']])
        result.append({'key':key,'label':label,'earned':earned,'pending':pending,'max':maximum,'range':_range(earned,pending,maximum)})
    return result

def _summary(student,width,style):
    items=_criteria(student)
    return _table([[_p(c['label'],style) for c in items],[_p(c['range'],style) for c in items]],[width/len(LABELS)]*len(LABELS))

def _totals(student):
    t=core.totals(student); t['loss']=t['maximum']-t['earned']-t['pending']; t['result']=_range(t['earned'],t['pending'],t['maximum']); return t

def card_content(student,exam):
    """Everything the learner feedback card shows, as plain data (the PDF and the offline page both render this).

    Holds no rationale, code, id or history; only what feedbackkaart.pdf prints.
    """
    rows,strength,points=_derive(student,exam); t=_totals(student); loss,pending=t['loss'],t['pending']
    exercises=[];deductions=[];unresolved=[]
    for r in rows:
        e=r['exercise']
        exercises.append({'index':r['index'],'title':e['title'],'earned':r['earned'],'pending':r['pending'],'max':r['maximum'],'loss':r['loss'],
                          'range':_range(r['earned'],r['pending'],r['maximum']),'lossText':fmt(r['loss']),'pendingText':fmt(r['pending'])})
        for k,c in e['criteria'].items():
            if c['points'] is not None and c['points']<c['max']: deductions.append({'label':e['title']+' · '+LABELS[k],'range':_range(c['points'],0,c['max']),'loss':'-'+fmt(c['max']-c['points'])})
        open_=[LABELS[k] for k,c in e['criteria'].items() if c['points'] is None]
        if open_: unresolved.append({'title':e['title'],'open':', '.join(open_),'pending':fmt(r['pending'])})
    equation=fmt(t['maximum'])+' - '+fmt(loss)+' puntenverlies = '+fmt(t['maximum']-loss)
    equation+=(' maximaal. Met '+fmt(pending)+' punten nog open is je voorlopige score '+t['result']+'.') if pending else ' / '+fmt(t['maximum'])+'.'
    return {'result':t['result'],'earned':t['earned'],'pending':pending,'maximum':t['maximum'],'loss':loss,
            'note':fmt(pending)+' punten nog na te kijken' if pending else '',
            'criteria':_criteria(student),'strength':strength,'points':points,
            'noPoints':'' if points else 'Er zijn nog geen werkpunten toegevoegd.' if loss or pending else 'Je behaalde alle punten.',
            'exercises':exercises,'deductions':deductions,'unresolved':unresolved,'equation':equation,'detail':bool(loss or pending)}

def _feedback_card(path,student,final,title,label,exam):
    styles=_styles(); body=styles['BrandBody']; heading=styles['CardHeading']; ctitle=styles['CardTitle']; panel_text=styles['CardPanelText']
    c=card_content(student,exam); strength,points=c['strength'],c['points']; loss,pending=c['loss'],c['pending']
    cap=pdfmetrics.getFont(heading.fontName).face.capHeight*heading.fontSize/1000
    identity=_p(student['name']+' · '+student['class_name'],styles['CardMuted']); width=175*mm
    note=c['note']
    story=[_p('Feedback op je toets',ctitle),identity,Spacer(1,8),_panel([[_p(c['result'],styles['CardScore']),_p(note,panel_text)]],[width*.54,width*.46]),Spacer(1,3),
           _p('Je score per criterium',heading),_summary(student,width,styles['CardTableBody'])]
    if strength: story.extend([_p('Dit gaat al goed',heading),_p(strength['text'],body),_p('Oefening '+strength['title'],styles['CardMuted'])])
    story.append(_p('Dit zijn jouw werkpunten',heading))
    if not points: story.append(_p(c['noPoints'],body))
    for number,item in enumerate(points,1):
        exercise=_p(item['context'],styles['CardMuted'])
        content=[_p(item['observation'],panel_text),_p('Probeer dit: '+item['correction'],styles['CardPractice'])]
        if item['practice']: content.append(_p('Oefen verder: '+item['practice'],styles['CardPractice']))
        badge=_badge(number); center=heading.fontSize-cap/2
        grid=[[badge,[_p(item['title'],heading),exercise]]]+[[c,''] for c in content]
        spans=[('SPAN',(0,i),(1,i)) for i in range(1,len(grid))]
        panel=_panel(grid,[32,width-32],spans+[('TOPPADDING',(0,0),(-1,-1),4),('BOTTOMPADDING',(0,0),(-1,-1),4),('VALIGN',(0,0),(-1,0),'TOP'),
            ('TOPPADDING',(0,0),(0,0),8+center-badge.height/2),('TOPPADDING',(1,0),(1,0),8),('BOTTOMPADDING',(0,-1),(-1,-1),8),('RIGHTPADDING',(0,0),(0,0),0),('LEFTPADDING',(1,0),(1,0),3)])
        if panel.wrap(width,0)[1]>A4[1]-53*mm-12: story.extend([_p(str(number)+'. '+item['title'],heading),exercise,*content])
        else: story.append(panel)
        story.append(Spacer(1,11))
    if loss or pending:
        story.extend([_p('Verderop zie je je punten per oefening.',styles['CardMuted']),PageBreak(),_p('Je punten per vraag',ctitle),identity,Spacer(1,15)])
        summary=[['Oefening','Behaald / max.','Verlies','Nog open']]+[[x['title'],x['range'],x['lossText'],x['pendingText']] for x in c['exercises']]+[['Totaal',c['result'],fmt(loss),fmt(pending)]]
        deductions=[['Onderdeel','Behaald / maximum','Verlies']]+[[x['label'],x['range'],x['loss']] for x in c['deductions']]
        unresolved=[['Oefening','Nog na te kijken','Punten open']]+[[x['title'],x['open'],x['pending']] for x in c['unresolved']]
        story.append(_card_table(summary,[82*mm,39*mm,26*mm,28*mm],styles,total_row=True))
        if loss: story.extend([_p('Waar verloor je punten?',heading),_p('Bekijk deze onderdelen en probeer de oefeningen opnieuw.',body),_card_table(deductions,[104*mm,46*mm,25*mm],styles)])
        if pending: story.extend([_p('Nog na te kijken',heading),_p('Deze punten tellen voorlopig mee in de bovengrens van je score.',body),_card_table(unresolved,[65*mm,81*mm,29*mm],styles)])
        story.extend([Spacer(1,14),_p(c['equation'],styles['BrandHeading'])])
    _document(path,story,'Feedback op je toets',final,label)

def _overview(path,student,final,title,label):
    s=_styles(); body,small=s['BrandBody'],s['BrandSmall']; t=_totals(student)
    story=[_p('Puntenoverzicht',s['BrandTitle']),_p(student['name']+' · '+student['class_name'],body),_p('Toets: '+title,small),_p('Totaal: '+t['result'],s['BrandHeading']),
           _p('Bevestigd puntenverlies: '+fmt(t['loss'])+' · Nog open: '+fmt(t['pending'])+' punten',body),_p('Je score per criterium',s['BrandHeading']),_summary(student,180*mm,small)]
    for index,e in enumerate(student['exercises'],1):
        earned,pending,maximum=_sums(list(e['criteria'].values()))
        story.append(_p(str(index)+'. '+e['title']+' · '+_range(earned,pending,maximum),s['BrandHeading']))
        rows=[[_p(x,small) for x in ('Criterium','Behaald / max.','Verlies','Open')]]
        for k,c in e['criteria'].items():
            v,m=c['points'],c['max']
            rows.append([_p(x,small) for x in (LABELS[k],(fmt(v) if v is not None else '–')+' / '+fmt(m),fmt(m-v) if v is not None else '–',fmt(m) if v is None else '–')])
        story.append(_table(rows,[76*mm,40*mm,32*mm,32*mm]))
    _document(path,story,'Puntenoverzicht',final,label)

def _code_rows(code):
    rows=[]
    for number,line in enumerate(code.replace('\r\n','\n').replace('\r','\n').rstrip('\n').split('\n'),1):
        text=line.expandtabs(4).encode('cp1252','replace').decode('cp1252').rstrip()
        parts=[text[i:i+CODE_WRAP] for i in range(0,len(text),CODE_WRAP)] or ['']
        rows.extend([str(number) if i==0 else '',part] for i,part in enumerate(parts))
    return rows

def _code_pdf(path,student,final,title,label,exam):
    s=_styles(); body=s['BrandBody']; heading=s['BrandHeading']; muted=s['CardMuted']; t=_totals(student)
    rows,_,points=_derive(student,exam); width=180*mm
    story=[_p('Code met feedback',s['BrandTitle']),_p(student['name']+' · '+student['class_name'],body)]
    for r in rows:
        e=r['exercise']; badges=[n for n,item in enumerate(points,1) if item['index']==r['index']]
        head=Table([[_p(str(r['index']+1)+'. '+e['title']+' · '+_range(r['earned'],r['pending'],r['maximum']),heading),*[_badge(n) for n in badges]]],
                   colWidths=[width-26*len(badges)]+[26]*len(badges),hAlign='LEFT')
        head.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'MIDDLE'),('LEFTPADDING',(0,0),(-1,-1),0),('RIGHTPADDING',(0,0),(-1,-1),2),('TOPPADDING',(0,0),(-1,-1),0),('BOTTOMPADDING',(0,0),(-1,-1),0)]))
        head.keepWithNext=True; story.append(head)
        source=e.get('source') or {}
        if source.get('state')=='submitted' and source.get('code','').strip():
            block=Table(_code_rows(source['code']),colWidths=[11*mm,width-11*mm],hAlign='LEFT')
            block.setStyle(TableStyle([('FONT',(0,0),(-1,-1),'Courier',9,11.5),('TEXTCOLOR',(0,0),(0,-1),MUTED),('TEXTCOLOR',(1,0),(1,-1),INK),('ALIGN',(0,0),(0,-1),'RIGHT'),
                ('BACKGROUND',(0,0),(-1,-1),PANEL),('VALIGN',(0,0),(-1,-1),'TOP'),('TOPPADDING',(0,0),(-1,-1),0),('BOTTOMPADDING',(0,0),(-1,-1),0),('LEFTPADDING',(0,0),(-1,-1),4),('RIGHTPADDING',(0,0),(0,-1),6),('RIGHTPADDING',(1,0),(1,-1),4),
                ('TOPPADDING',(0,0),(-1,0),5),('BOTTOMPADDING',(0,-1),(-1,-1),5)]))
            story.append(block)
        else: story.append(_p('Geen inzending' if source.get('state')!='submitted' else 'Lege inzending',body))
        story.append(Spacer(1,6))
    story.extend([PageBreak(),_p('Feedback bij je toets',s['BrandTitle']),_p(student['name']+' · '+student['class_name'],body),_p('Totaal: '+t['result'],heading)])
    for n,item in enumerate(points,1):
        story.extend([_p(str(n)+'. '+item['title'],heading),_p(item['observation'],body),_p('Probeer dit: '+item['correction'],body)])
        if item['practice']: story.append(_p('Oefen verder: '+item['practice'],body))
    if not points: story.append(_p('Er zijn nog geen werkpunten toegevoegd.' if t['loss'] or t['pending'] else 'Je behaalde alle punten.',body))
    if t['pending']: story.append(_p('Nog na te kijken: '+fmt(t['pending'])+' punten.',body))
    _document(path,story,'Code met feedback',final,label)

def build_reports(student,folder,final=False,title='De Selectie',exam=None):
    """Write the three learner PDFs into folder; return {name: path}."""
    if final and not core.is_approved(student): raise ValueError('Deze revisie is niet goedgekeurd')
    folder=Path(folder); folder.mkdir(parents=True,exist_ok=True,mode=0o700); label=title.upper()
    builders={'feedbackkaart':lambda p:_feedback_card(p,student,final,title,label,exam),'puntenoverzicht':lambda p:_overview(p,student,final,title,label),'code':lambda p:_code_pdf(p,student,final,title,label,exam)}
    made={}; temps=[]
    try:
        for key,build in builders.items():
            fd,tmp=tempfile.mkstemp(dir=folder,prefix='.report-',suffix='.pdf'); os.close(fd); temps.append((tmp,folder/FILES[key])); build(tmp)
        for tmp,dest in temps: os.replace(tmp,dest)
        made={key:folder/FILES[key] for key in FILES}
    finally:
        for tmp,_ in temps:
            if os.path.exists(tmp): os.unlink(tmp)
    return made

def slug(text):
    text=unicodedata.normalize('NFKD',text).encode('ascii','ignore').decode()
    return re.sub('[^a-zA-Z0-9_-]+','-',text).strip('-')[:80] or 'leerling'

def _folder(workspace,student,final):
    return workspace/('final' if final else 'drafts')/slug(student['class_name'])/(slug(student['name'])+'-'+student['id'][:8])

def _page_count(data):
    from pypdf import PdfReader
    return len(PdfReader(io.BytesIO(data)).pages)

def _combined(workspace,student,final,data):
    """feedbackkaart + puntenoverzicht + prep pages (when an index exists); returns (bytes, manifest entry)."""
    try: info=prep.resolve(workspace,student)
    except ValueError as exc:
        if final: raise
        info={'error':str(exc)}                      # a preview never fails on missing prep
    parts=[('Feedback op je toets',data['feedbackkaart']),('Puntenoverzicht',data['puntenoverzicht'])]; used=None
    if info and info.get('file'):
        parts.append(('Examenvoorbereiding',prep.raster_pdf(info['path'],*info['pages']))); used={'file':info['file'],'sha256':info['sha256'],'pages':info['pages']}
    elif info and info.get('none'): used={'none':True,'reason':info['reason']}
    elif info: used={'missing':info['error']}
    return prep.combine(parts,'Feedback en voorbereiding'),used

def _render_locked(workspace,state,student,final):
    """Render the PDFs, the combined PDF and the manifest; return {file key: bytes}."""
    if final and not core.is_approved(student):raise ValueError('Deze revisie is niet goedgekeurd')
    exam=core.exam_of(state); folder=_folder(workspace,student,final)
    if final: prep.resolve(workspace,student)  # refuse before anything is written
    made=build_reports(student,folder,final,exam['title'],exam)
    data={key:path.read_bytes() for key,path in made.items()}
    combined,used=_combined(workspace,student,final,data); data['combined']=combined
    fd,tmp=tempfile.mkstemp(dir=folder,prefix='.report-',suffix='.pdf')
    with os.fdopen(fd,'wb') as f: f.write(combined)
    os.replace(tmp,folder/COMBINED)
    core.atomic(folder/'manifest.json',{'student_id':student['id'],'revision':student['revision'],'final':final,'layout':LAYOUT,'binding':state['binding'],
                                        'files':{FILES[key]:core.digest(data[key]) for key in FILES},
                                        'combined':{'file':COMBINED,'sha256':core.digest(combined),'pages':_page_count(combined),'prep':used}})
    return data

def render(workspace,student_id,final=False,file='feedbackkaart'):
    if file not in NAMES:raise ValueError('Onbekend bestand')
    workspace=Path(workspace)
    with open(workspace/'.lock','a+b') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX);state=core.load(workspace)
        student=next((s for s in state['students'] if s['id']==student_id),None)
        if not student:raise ValueError('Onbekende leerling')
        return _render_locked(workspace,state,student,final)[file]

def combined(workspace,student_id,final=True):
    """The single PDF a student receives: feedbackkaart, puntenoverzicht and the prep pages."""
    return render(workspace,student_id,final,'combined')

def combined_pdf(workspace,state,student,final):
    """The combined PDF of one student exactly as release stores it (same bytes as final/ or drafts/ and the manifest).

    final=True refuses (ValueError, Dutch) when the revision is not approved or the prep link is missing or changed."""
    workspace=Path(workspace)
    with open(workspace/'.lock','a+b') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        return _render_locked(workspace,state,student,final)['combined']

def final_zip(workspace,student_id):
    """The three final PDFs of one approved student."""
    workspace=Path(workspace);out=io.BytesIO()
    with open(workspace/'.lock','a+b') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX);state=core.load(workspace)
        student=next((s for s in state['students'] if s['id']==student_id),None)
        if not student:raise ValueError('Onbekende leerling')
        data=_render_locked(workspace,state,student,True)
    with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:
        for key,name in FILES.items():z.writestr(name,data[key])
    return out.getvalue()

def drafts(workspace):
    workspace=Path(workspace)
    with open(workspace/'.lock','a+b') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX);state=core.load(workspace)
        for s in state['students']:_render_locked(workspace,state,s,False)
        return len(state['students'])

def safe_csv(value):return "'"+value if value.lstrip().startswith(('=','+','-','@','\t','\r')) else value

def teacher_csv(workspace):
    state=core.load(workspace);out=io.StringIO(newline='');writer=csv.writer(out)
    exercises=[e for e in core.exam_of(state)['exercises']] if 'binding' in state else []
    headers=['Naam','Klas','Score','Maximum','Revisie','Menselijke controle']+[e['title']+' - '+LABELS[k] for e in exercises for k in LABELS]
    writer.writerow(headers)
    for s in state['students']:
        if core.is_approved(s):
            t=core.totals(s);waiver=core.waiver_of(s)
            control='overgeslagen ('+str(waiver.get('actor',''))+')' if waiver else 'nagekeken'
            writer.writerow([safe_csv(s['name']),safe_csv(s['class_name']),t['earned'],t['maximum'],s['revision'],safe_csv(control)]+[e['criteria'][k]['points'] for e in s['exercises'] for k in LABELS])
    return out.getvalue().encode('utf-8-sig')

def class_zip(workspace,class_name):
    workspace=Path(workspace);out=io.BytesIO()
    with open(workspace/'.lock','a+b') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX);state=core.load(workspace)
        chosen=[s for s in state['students'] if s['class_name']==class_name and core.is_approved(s)]
        if not chosen:raise ValueError('Er zijn nog geen goedgekeurde beoordelingen voor deze klas.')
        problems=[]
        for s in chosen:
            try: prep.resolve(workspace,s)
            except ValueError as exc: problems.append(str(exc))
        if problems:raise ValueError('Vrijgave geweigerd: '+' | '.join(problems))
        with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:
            for s in chosen:
                data=_render_locked(workspace,state,s,True)
                z.writestr(slug(s['name'])+'-'+s['id'][:8]+'/'+COMBINED,data['combined'])
    return out.getvalue()
