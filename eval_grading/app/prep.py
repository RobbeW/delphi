"""Koppeling van de examenvoorbereiding (klas-PDF's uit het oefendashboard) aan leerlingen, en de pagina's voor de gecombineerde PDF.

Alles in <werkmap>/prep is privé: index.json en koppeling.md bevatten namen uit de echte bestanden.
"""
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import re
import tempfile
import unicodedata

from . import core

# Safari print of the practice dashboard on A4 (595.28 x 841.89 pt), measured on the real files:
# header baseline at y=826 pt, footer baseline at y=13 pt, all content baselines between y=90 and y=790 pt.
# The strips below cover the header and the footer with a margin and stay far from the content.
HEADER_STRIP_PT = 30   # whitened from the top: y 811.89 .. 841.89 (header at 826)
FOOTER_STRIP_PT = 28   # whitened from the bottom: y 0 .. 28 (footer at 13)
RASTER_SCALE = 1.5     # pypdfium2 render scale (108 dpi); sharp on screen and paper, ~40% smaller than 2
JPEG_QUALITY = 80      # pages are stored as DCT (JPEG) streams, not raw RGB

COMBINED = 'feedback-en-voorbereiding.pdf'
NO_INDEX_NOTICE = ('Er is geen voorbereidingsindex voor deze werkmap (prep-index niet uitgevoerd): '
                   'de gecombineerde PDF bevat alleen de feedbackkaart en het puntenoverzicht.')
START = re.compile(r'^Klas\s+(\S+)\s*·')
FILENAME = re.compile(r'^Feedback - (.+?) - (.+)\.pdf$', re.I)


def folder(workspace): return Path(workspace) / 'prep'
def index_path(workspace): return folder(workspace) / 'index.json'
def overrides_path(workspace): return folder(workspace) / 'overrides.json'
def has_index(workspace): return index_path(workspace).exists()


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for block in iter(lambda: f.read(1 << 20), b''):
            h.update(block)
    return h.hexdigest()


def normalise(text):
    """Accent-free, casefolded token multiset: 'Voornaam Achternaam' equals 'Achternaam, Voornaam'."""
    text = unicodedata.normalize('NFKD', text)
    text = ''.join(c for c in text if not unicodedata.combining(c)).casefold()
    return tuple(sorted(re.sub(r'[^0-9a-z]+', ' ', text).split()))


def _lines(page):
    return [l.strip() for l in (page.extract_text() or '').splitlines() if l.strip()]


def split_file(path):
    """Return (page count, ranges). A range is one student card: first/last page (1-based), name and class from the card start."""
    from pypdf import PdfReader
    pages = PdfReader(str(path)).pages
    ranges = []
    for number, page in enumerate(pages, 1):
        lines = _lines(page)
        start = START.match(lines[3]) if len(lines) >= 4 else None
        if start:
            ranges.append({'first': number, 'last': number, 'name': lines[2], 'class': start.group(1)})
        elif ranges:
            ranges[-1]['last'] = number          # continuation page: belongs to the previous student
        else:
            ranges.append({'first': number, 'last': number, 'name': None, 'class': None})
    return len(pages), ranges


def _read_overrides(workspace):
    path = overrides_path(workspace)
    if not path.exists():
        return []
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
    except ValueError as exc:
        raise ValueError('prep/overrides.json is geen geldige JSON: ' + str(exc)) from None
    if isinstance(data, dict):
        data = data.get('overrides', [])
    if not isinstance(data, list) or not all(isinstance(x, dict) for x in data):
        raise ValueError('prep/overrides.json moet een lijst met regels bevatten.')
    return data


def _write_text(path, text):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix='.prep-')
    try:
        with os.fdopen(fd, 'wb') as f:
            f.write(text.encode('utf-8')); f.flush(); os.fsync(f.fileno())
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp): os.unlink(tmp)


def index(workspace, prep_dir):
    """Build and write prep/index.json and prep/koppeling.md; return the index."""
    workspace = Path(workspace); prep_dir = Path(prep_dir)
    if not prep_dir.is_dir():
        raise ValueError('Voorbereidingsmap niet gevonden: ' + str(prep_dir))
    files = sorted(p for p in prep_dir.glob('Feedback - *.pdf') if FILENAME.match(p.name))
    if not files:
        raise ValueError('Geen bestanden "Feedback - <KLAS> - <TOETS>.pdf" in ' + str(prep_dir))
    with open(workspace / '.lock', 'a+b') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX); state = core.load(workspace)
    students = {s['id']: s for s in state['students']}
    overrides = _read_overrides(workspace)

    file_info = {}; ranges = []
    for path in files:
        count, found = split_file(path)
        file_info[path.name] = {'name': path.name, 'sha256': sha256_file(path), 'pages': count}
        file_class = FILENAME.match(path.name).group(1)
        for r in found:
            r.update(file=path.name, file_class=file_class)
            r['problem'] = None
            if r['name'] is None: r['problem'] = 'pagina zonder kaartkop aan het begin van het bestand'
            elif r['class'].casefold() != file_class.casefold(): r['problem'] = f'klas in bestandsnaam ({file_class}) verschilt van klas op de pagina ({r["class"]})'
            ranges.append(r)

    matched = {}; none = {}; unmatched = []; ambiguous = []
    taken = set(); done_students = set()
    by_first = {(r['file'], r['first']): r for r in ranges}
    for o in overrides:
        sid = o.get('student_id')
        if sid not in students:
            raise ValueError('Override verwijst naar een onbekende leerling: ' + str(sid))
        if sid in done_students:
            raise ValueError('Meer dan één override voor leerling ' + str(sid))
        done_students.add(sid)
        if o.get('none'):
            if not str(o.get('reason', '')).strip(): raise ValueError('Een "none"-override heeft een reden nodig (leerling ' + sid + ').')
            none[sid] = str(o['reason'])
        else:
            r = by_first.get((o.get('file'), o.get('first_page')))
            if r is None: raise ValueError(f'Override verwijst naar een onbekende pagina: {o.get("file")} p. {o.get("first_page")}')
            if (r['file'], r['first']) in taken: raise ValueError(f'Pagina {r["file"]} p. {r["first"]} is meer dan één keer toegewezen.')
            taken.add((r['file'], r['first']))
            matched[sid] = {'file': r['file'], 'pages': [r['first'], r['last']], 'source': 'override'}

    candidates = {}
    for r in ranges:
        if (r['file'], r['first']) in taken: continue
        if r['problem']:
            unmatched.append(r); continue
        key = (r['class'].casefold(), normalise(r['name']))
        hits = [sid for sid, s in students.items() if sid not in done_students and (s['class_name'].casefold(), normalise(s['name'])) == key]
        if not hits: unmatched.append(r); r['problem'] = 'geen leerling met deze naam in deze klas'
        else: candidates.setdefault(tuple(hits), []).append(r)
    claims = {}
    for hits, rs in candidates.items():
        for sid in hits: claims.setdefault(sid, []).extend(rs)
    for hits, rs in candidates.items():
        if len(hits) == 1 and len(claims[hits[0]]) == 1:
            r = rs[0]; matched[hits[0]] = {'file': r['file'], 'pages': [r['first'], r['last']], 'source': 'auto'}
        else:
            for r in rs: r['problem'] = 'meerdere leerlingen of meerdere pagina-reeksen voor dezelfde naam'; r['candidates'] = list(hits); ambiguous.append(r)
    without = sorted(sid for sid in students if sid not in matched and sid not in none)

    def brief(r, name=True):
        d = {'file': r['file'], 'pages': [r['first'], r['last']], 'class': r['class'] or r['file_class'], 'reason': r['problem']}
        if name: d['name'] = r['name']
        if r.get('candidates'): d['candidates'] = r['candidates']
        return d
    result = {'prep_dir': str(prep_dir.resolve()), 'files': file_info, 'students': matched, 'none': none,
              'unmatched': [brief(r) for r in unmatched], 'ambiguous': [brief(r) for r in ambiguous], 'without_prep': without}
    core.atomic(index_path(workspace), result)
    _write_text(folder(workspace) / 'koppeling.md', _report(result, students))
    return result


def _report(result, students):
    def who(sid): s = students.get(sid); return (s['name'] + ' (' + s['class_name'] + ', ' + sid[:8] + ')') if s else sid
    lines = ['# Koppeling examenvoorbereiding (privé, niet delen)', '',
             f'Map: {result["prep_dir"]}', '',
             f'- Gekoppeld: {len(result["students"])}', f'- Niet gekoppelde reeksen: {len(result["unmatched"])}',
             f'- Dubbelzinnige reeksen: {len(result["ambiguous"])}', f'- Leerlingen zonder voorbereiding: {len(result["without_prep"])}',
             f'- Leerlingen met "none"-override: {len(result["none"])}', '']
    for title, items in (('Niet gekoppelde reeksen', result['unmatched']), ('Dubbelzinnige reeksen', result['ambiguous'])):
        lines += ['## ' + title, '']
        if not items: lines += ['Geen.', '']
        for r in items:
            line = f'- {r["file"]}, pagina {r["pages"][0]}' + (f'-{r["pages"][1]}' if r['pages'][1] != r['pages'][0] else '') + f', klas {r["class"]}, naam op de pagina: {r["name"]} ({r["reason"]})'
            if r.get('candidates'): line += '; kandidaten: ' + ', '.join(who(c) for c in r['candidates'])
            lines.append(line)
        if items: lines.append('')
    lines += ['## Leerlingen zonder voorbereiding', '']
    lines += [f'- {who(sid)}' for sid in result['without_prep']] or ['Geen.']
    lines += ['', '## Leerlingen met "none"-override', '']
    lines += [f'- {who(sid)}: {reason}' for sid, reason in result['none'].items()] or ['Geen.']
    lines += ['', '## Oplossen', '',
              'Maak `prep/overrides.json` met regels `{"file": "...", "first_page": 3, "student_id": "..."}` (pagina koppelen) of',
              '`{"student_id": "...", "none": true, "reason": "..."}` (bewust zonder voorbereiding) en voer `prep-index` opnieuw uit.', '']
    return '\n'.join(lines)


def load_index(workspace):
    return json.loads(index_path(workspace).read_text(encoding='utf-8'))


def status(workspace):
    if not has_index(workspace):
        return {'index': False, 'notice': NO_INDEX_NOTICE}
    i = load_index(workspace); changed = []
    for name, f in i['files'].items():
        p = Path(i['prep_dir']) / name
        if not p.exists() or sha256_file(p) != f['sha256']: changed.append(name)
    return {'index': True, 'matched': len(i['students']), 'unmatched': len(i['unmatched']), 'ambiguous': len(i['ambiguous']),
            'without_prep': len(i['without_prep']), 'none': len(i['none']), 'changed_files': changed, 'report': str(folder(workspace) / 'koppeling.md')}


def resolve(workspace, student):
    """What the combined PDF of this student uses: None (no index), {'none': True, 'reason'} or {'file','sha256','pages','path'}.

    Raises ValueError (Dutch) when the student has no prep and no 'none' override, or when the source file changed.
    """
    if not has_index(workspace):
        return None
    i = load_index(workspace); sid = student['id']
    if sid in i['none']:
        return {'none': True, 'reason': i['none'][sid]}
    entry = i['students'].get(sid)
    if not entry:
        raise ValueError(f'Voor {student["name"]} ({student["class_name"]}) is geen voorbereiding gekoppeld en er is geen "none"-override. '
                         'Los dit op via prep/koppeling.md en prep/overrides.json en voer prep-index opnieuw uit.')
    path = Path(i['prep_dir']) / entry['file']
    if not path.exists() or sha256_file(path) != i['files'][entry['file']]['sha256']:
        raise ValueError(f'Het voorbereidingsbestand "{entry["file"]}" is gewijzigd of ontbreekt sinds prep-index. Voer prep-index opnieuw uit.')
    return {'file': entry['file'], 'sha256': i['files'][entry['file']]['sha256'], 'pages': entry['pages'], 'path': path}


def blank_strips(image, scale=RASTER_SCALE):
    from PIL import ImageDraw
    draw = ImageDraw.Draw(image); w, h = image.size
    draw.rectangle([0, 0, w, round(HEADER_STRIP_PT * scale) - 1], fill='white')
    draw.rectangle([0, h - round(FOOTER_STRIP_PT * scale), w, h], fill='white')
    return image


def raster_pdf(path, first, last):
    """Rasterise pages first..last (1-based) with header and footer whitened; returns PDF bytes without any text layer.

    Every page is embedded as a JPEG (JPEG_QUALITY, optimised), which keeps a class page far below raw RGB size."""
    import pypdfium2 as pdfium
    from reportlab.lib.utils import ImageReader
    from reportlab.pdfgen import canvas
    out = io.BytesIO(); doc = pdfium.PdfDocument(str(path)); c = None
    try:
        for n in range(first - 1, last):
            page = doc[n]; w, h = page.get_size()
            image = blank_strips(page.render(scale=RASTER_SCALE).to_pil().convert('RGB'))
            jpeg = io.BytesIO(); image.save(jpeg, 'JPEG', quality=JPEG_QUALITY, optimize=True); jpeg.seek(0)
            if c is None: c = canvas.Canvas(out, pagesize=(w, h))
            c.setPageSize((w, h)); c.drawImage(ImageReader(jpeg), 0, 0, w, h); c.showPage()
        c.save()
    finally:
        doc.close()
    return out.getvalue()


def combine(parts, title='Feedback en voorbereiding'):
    """parts: [(bookmark title, pdf bytes)] -> one PDF with a bookmark at the first page of every part."""
    from pypdf import PdfReader, PdfWriter
    writer = PdfWriter(); page = 0
    for name, data in parts:
        reader = PdfReader(io.BytesIO(data))
        for p in reader.pages: writer.add_page(p)
        writer.add_outline_item(name, page); page += len(reader.pages)
    writer.add_metadata({'/Title': title, '/Author': 'Python in de Klas'})
    out = io.BytesIO(); writer.write(out)
    return out.getvalue()
