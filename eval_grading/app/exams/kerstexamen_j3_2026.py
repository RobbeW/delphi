"""Kerstexamen J3 (3NW), december 2026: oefeningen 16-21 uit De Selectie.

Rubric (bevestigd door de leerkracht, 10 december 2026):
- oefeningen 1-4: 1 punt per categorie (4 punten);
- oefeningen 5-6: 2 punten programmeerconcepten, 1 punt voor de andere drie (5 punten);
- totaal 26, XXXXXL BONUS telt mee.
Functioneel volgt de Dodona-status. Alle publieke tests zijn door de leerkracht bevestigd.

The proposals follow the clarified rubric of 16 November 2026: names or input alone
never earn readability or programming points, and missing output prevents full marks.
No learner Python is executed; the bounded interpreter in evaluator.py is used.
"""
import ast
import math
import re
from pathlib import Path
from ..evaluator import run, parse_source
from ..proposals import conditional_else

EXTRA_SOURCES = (Path(__file__).parents[1] / 'proposals.py',)
VERSION = 'kerstexamen-j3-proposals-v1'
NUMBER = re.compile(r'(?<![\w.])[-+]?(?:\d+\.\d+|\d+)(?![\w.])')
FOUR = [1, 1, 1, 1]
FIVE = [1, 1, 2, 1]
INVALID = ['ongeldig', 'niet geldig', 'fout', 'te groot', 'te klein', 'moet groter', 'moet kleiner', 'tussen 1 en']

EXAM = {
    'id': 'kerstexamen-j3-2026',
    'title': 'Kerstexamen',
    'export': 'dodona-score',
    'inputs_dir': 'kerstexamen-j3',
    'workspace': 'kerstexamen-j3-2026',
    'content_root': 'content/02-Hoofdstuk 2 - Selectie/7-Evaluatie',
    'dimensions': ['functioneel', 'leesbaarheid', 'programmeerconcepten', 'wiskundeconcepten'],
    'confirmed_tests': ['kratten-water', 'creatieve-leerlingen', 'busnummers', 'deelbaar-eenvoudig', 'deelbaar-uitdagend', 'xxxxxl-bonus'],
    'proposal_version': VERSION,
    'exercises': [
        {'id': 'kratten-water', 'title': 'Kratten water', 'export_name': 'Kratten water', 'folder': '16 Kratten Water', 'maxima': FOUR,
         'options': {'inputs': 1, 'numeric': 1, 'selection': False, 'math': 'numbers', 'label_numbers': [12, 6, 4]}},
        {'id': 'creatieve-leerlingen', 'title': 'Creatieve leerlingen', 'export_name': 'Creatieve leerlingen', 'folder': '17 Creatieve Leerlingen', 'maxima': FOUR,
         'options': {'inputs': 1, 'numeric': 1, 'selection': False, 'math': 'numbers'}},
        {'id': 'busnummers', 'title': 'Busnummers openbaar vervoer', 'export_name': 'Busnummers openbaar veroer', 'folder': '18 Busnummers Openbaar Vervoer', 'maxima': FOUR,
         'options': {'inputs': 3, 'numeric': 0, 'selection': False, 'math': 'contains', 'pattern': r'ticketcode is:\s*(\S+)'}},
        {'id': 'deelbaar-eenvoudig', 'title': 'Deelbaar door negen - eenvoudig', 'export_name': 'Deelbaar door negen - eenvoudig', 'folder': '19 Deelbaar Door Negen - Eenvoudig', 'maxima': FOUR,
         'options': {'inputs': 1, 'numeric': 1, 'selection': True, 'math': 'category', 'categories': {'niet deelbaar': ['niet deelbaar'], 'deelbaar': ['deelbaar']},
                     'short_names': ['H', 'T', 'E', 'h', 't', 'e']}},
        {'id': 'deelbaar-uitdagend', 'title': 'Deelbaar door negen - uitdagend', 'export_name': 'Deelbaar door negen - uitdagend', 'folder': '20 Deelbaar Door Negen Uitdagend', 'maxima': FIVE,
         'options': {'inputs': 1, 'numeric': 1, 'selection': True, 'math': 'numbers', 'label_numbers': [9],
                     'categories': {'ongeldig': INVALID, 'niet deelbaar': ['niet deelbaar'], 'deelbaar': ['deelbaar']}, 'message_categories': ['ongeldig'],
                     'short_names': ['H', 'T', 'E', 'h', 't', 'e']}},
        {'id': 'xxxxxl-bonus', 'title': 'XXXXXL BONUS', 'export_name': 'XXXXXL BONUS', 'folder': '21 XXXXXL BONUS', 'maxima': FIVE,
         'options': {'inputs': 2, 'numeric': 1, 'selection': True, 'math': 'numbers'}},
    ],
}
CASTS = ('int', 'float')
SHORT = {'a', 'b', 'c', 'n', 'x', 'y', 'z', 'm', 'p', 'r', 'g'}


def _numbers(text):
    return [float(m.group()) for m in NUMBER.finditer(text)]


def _category(text, categories):
    text = ' '.join(text.lower().split())
    for label, words in categories.items():
        if any(w in text for w in words):
            return label
    return None


def _is_call(node, names):
    return isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in names


def _lines(text):
    return [line for line in text.splitlines() if line.strip()]


def _shown(text, limit=160):
    text = ' / '.join(line.strip() for line in text.strip().splitlines()) or '(geen uitvoer)'
    return text if len(text) <= limit else text[:limit - 1] + '…'


def structure(tree, options):
    """Structural facts about inputs, processing, selection and output."""
    nodes = list(ast.walk(tree))
    inputs = [n for n in nodes if _is_call(n, ('input',))]
    raw_names = {t.id for n in nodes if isinstance(n, ast.Assign) and _is_call(n.value, ('input',))
                 for t in n.targets if isinstance(t, ast.Name)}
    casts = [n for n in nodes if _is_call(n, CASTS) and n.args]
    converted = sum(1 for n in casts if _is_call(n.args[0], ('input',)))
    converted += len({n.args[0].id for n in casts if isinstance(n.args[0], ast.Name) and n.args[0].id in raw_names})
    input_ok = len(inputs) == options['inputs'] and converted == options['numeric']
    calculations = [n for n in nodes if isinstance(n, ast.BinOp)]
    joined = [n for n in nodes if isinstance(n, ast.JoinedStr) and sum(isinstance(v, ast.FormattedValue) for v in n.values) >= 2]
    math_calls = [n for n in nodes if isinstance(n, ast.Call) and (_is_call(n, ('round', 'sqrt', 'floor', 'ceil', 'abs'))
                                                                    or isinstance(n.func, ast.Attribute))]
    processing = bool(calculations or joined or math_calls)
    prints = [n for n in nodes if _is_call(n, ('print',))]
    selections = [n for n in nodes if isinstance(n, ast.If)]
    comparisons = [n for n in nodes if isinstance(n, ast.Compare)]
    bare = [n for n in selections if not any(isinstance(x, (ast.Compare, ast.BoolOp, ast.UnaryOp)) for x in ast.walk(n.test))]
    truthy_or = [n for n in nodes if isinstance(n, ast.BoolOp) and isinstance(n.op, ast.Or)
                 and any(isinstance(x, ast.Constant) and bool(x.value) for x in n.values)]
    selection_ok = bool(selections and comparisons) and not (bare or truthy_or)
    names = {n.id for n in nodes if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store)}
    obscure = sorted(n for n in names if len(n) == 1 and n not in SHORT | set(options.get('short_names', ())))
    return {'inputs': len(inputs), 'converted': converted, 'input_ok': input_ok, 'processing': processing,
            'prints': len(prints), 'selections': len(selections), 'selection_ok': selection_ok,
            'bare_conditions': sorted({n.lineno for n in bare}), 'truthy_or': sorted({n.lineno for n in truthy_or}),
            'obscure_names': obscure}


def probe(code, tests, options):
    """Run the public tests in the bounded interpreter and judge the mathematical content."""
    categories = options.get('categories', {})
    labels = set(options.get('label_numbers', ()))
    tested = passed = unknown = errors = complete = runnable = partial = 0
    first_failure = None
    examples = []
    for stdin, expected in tests:
        result = run(code, stdin)
        if result['state'] == 'unsupported':
            unknown += 1
            continue
        tested += 1
        output = result.get('output', '')
        ok = result['state'] == 'ok'
        errors += result['state'] == 'error'
        if ok:
            runnable += 1
            complete += len(_lines(output)) >= len(_lines(expected))
        expected_category = _category(expected, categories) if categories else None
        actual_category = _category(output, categories) if categories else None
        if expected_category and expected_category in options.get('message_categories', ()):
            good = ok and actual_category == expected_category
        elif options['math'] == 'category':
            good = ok and actual_category == expected_category
        elif options['math'] == 'contains':
            wanted = re.search(options['pattern'], expected)
            good = ok and bool(wanted) and wanted.group(1) in output.split()
        else:
            want = _numbers(expected)
            got = _numbers(output)
            calculated = [v for event in result.get('prints', []) for arg in event['arguments'] if arg['calculated']
                          for v in _numbers(str(arg['value']))]
            close = lambda x, y: math.isclose(x, y, rel_tol=1e-8, abs_tol=.0051)
            # Fixed numbers in labels and echoed inputs need no calculation; every other number must be computed.
            given = labels | set(_numbers(stdin))
            good = (ok and len(want) == len(got) > 0 and all(close(x, y) for x, y in zip(want, got))
                    and all(x in given or any(close(x, y) for y in calculated) for x in want)
                    and (not expected_category or actual_category == expected_category))
            # A correctly computed, non-trivial intermediate or final result shows part of the mathematics.
            partial += ok and not good and any(x not in given and x != 0 and any(close(x, y) for y in calculated) for x in want)
        passed += good
        if not good and first_failure is None:
            first_failure = {'input': stdin, 'expected': expected.strip(), 'actual': output.strip(), 'state': result['state']}
        if len(examples) < 5:
            examples.append({'input': stdin, 'expected': expected.strip(), 'actual': output.strip(),
                             'state': result['state'], 'mathematical_probe_passed': good})
    return {'tested': tested, 'passed': passed, 'partial': partial, 'unsupported': unknown, 'errors': errors,
            'runnable': runnable, 'complete_output': complete, 'examples': examples, 'first_failure': first_failure,
            'method': 'rekenresultaten en relevante categorie in de bestaande testgevallen; exacte uitvoertekst hoort bij werking'}


def failure_text(failure):
    given = ' / '.join(failure['input'].strip().splitlines()) or '(geen invoer)'
    if failure['state'] == 'error':
        return f'Bij invoer {given} stopt je programma met een foutmelding.'
    return f'Bij invoer {given} verwacht de opgave: {_shown(failure["expected"])} Jouw programma gaf: {_shown(failure["actual"])}'


def enrich(code, exercise, tests, criteria, feedback):
    """Fill provisional leesbaarheid, programmeerconcepten and wiskundeconcepten. Teacher review stays required."""
    maxima, options = exercise['maxima'], exercise['options']
    L, P, M = maxima[1], maxima[2], maxima[3]

    def mark(key, points, reason):
        criteria[key].update(points=points, rationale=reason)

    if not code.strip():
        for key in ('leesbaarheid', 'programmeerconcepten', 'wiskundeconcepten'):
            mark(key, 0, 'Er is geen programma ingediend voor deze oefening.')
        feedback.update(strength='Er is geen ingediende oplossing beschikbaar.', improve='Werk deze oefening uit en dien je programma in.')
        return {'proposal_version': VERSION, 'review_required': True}

    try:
        tree = parse_source(code)
    except SyntaxError as exc:
        else_lines, _ = conditional_else(code)
        line = exc.lineno
        mark('leesbaarheid', None, 'Je programma start niet door een fout in de schrijfwijze. Je leerkracht beoordeelt de leesbaarheid aan de hand van je code.')
        if else_lines:
            mark('programmeerconcepten', None, 'Achter else komt geen voorwaarde. Gebruik elif voor een extra voorwaarde. '
                 f'Daardoor zijn hier hoogstens {P / 2:g} van de {P:g} punten mogelijk.')
        else:
            mark('programmeerconcepten', None, f'Je programma start niet door een fout rond regel {line}. Je leerkracht beoordeelt welke concepten correct zijn toegepast.')
        mark('wiskundeconcepten', None, 'Je leerkracht beoordeelt de berekeningen aan de hand van je code.')
        feedback.update(strength='Je hebt een aanzet ingediend.',
                        improve='Achter else komt geen voorwaarde. Gebruik elif voor een extra voorwaarde.' if else_lines
                        else f'Controleer de schrijfwijze en inspringing rond regel {line}.')
        return {'proposal_version': VERSION, 'review_required': True, 'conditional_else': bool(else_lines),
                'conditional_else_lines': else_lines, 'programming_cap': P / 2 if else_lines else None,
                'pending_reason': 'Syntaxfout: lees de code en beoordeel de zichtbare kennis.'}

    if not tree.body:
        for key in ('leesbaarheid', 'programmeerconcepten', 'wiskundeconcepten'):
            mark(key, 0, 'Je code bevat alleen opmerkingen of lege regels.')
        feedback.update(strength='Er staan nog geen uitvoerbare instructies in je inzending.',
                        improve='Zet je aanpak om in invoer, berekeningen en uitvoer.')
        return {'proposal_version': VERSION, 'review_required': True, 'pending_reason': 'Controleer of de opmerkingen denkwerk bevatten.'}

    facts = structure(tree, options)
    probes = probe(code, tests, options)
    worked = facts['processing'] and facts['prints'] > 0
    verifiable = probes['tested'] > 0
    output_complete = probes['runnable'] > 0 and probes['complete_output'] == probes['runnable'] and probes['runnable'] == probes['tested']
    style = []
    if facts['obscure_names']:
        style.append('Kies duidelijkere namen dan ' + ', '.join(facts['obscure_names'][:5]) + '.')

    # Leesbaarheid: the whole data flow and all output, not a single good name.
    if not worked:
        mark('leesbaarheid', 0, 'Er is nog onvoldoende uitwerking om de leesbaarheid aan te tonen: '
             + ('er is geen uitvoer.' if not facts['prints'] else 'de gegevens worden nog niet verwerkt.'))
    elif not verifiable:
        mark('leesbaarheid', None, 'De uitvoer kon niet automatisch gecontroleerd worden. Je leerkracht beoordeelt de leesbaarheid aan de hand van je code.')
    elif output_complete and not style:
        mark('leesbaarheid', L, 'Je invoer, verwerking en uitvoer zijn volledig uitgewerkt en goed te volgen.')
    else:
        reasons = style + ([] if output_complete else ['Niet alle gevraagde uitvoer verschijnt in elk geval.'])
        mark('leesbaarheid', L / 2, 'Een groot deel is duidelijk uitgewerkt. ' + ' '.join(reasons))

    # Programmeerconcepten: inputs with the right datatype, processing, selection and output together.
    problems = []
    if facts['truthy_or']:
        problems.append('Na or moet opnieuw een volledige voorwaarde staan (regel ' + ', '.join(map(str, facts['truthy_or'][:3])) + ').')
    if facts['bare_conditions']:
        problems.append('Gebruik een vergelijking als voorwaarde, bijvoorbeeld getal % 9 == 0 (regel ' + ', '.join(map(str, facts['bare_conditions'][:3])) + ').')
    if not facts['input_ok']:
        problems.append('Controleer het aantal invoeren en welke invoer een getal moet worden en welke tekst blijft.')
    if options['selection'] and not facts['selection_ok'] and not (facts['truthy_or'] or facts['bare_conditions']):
        problems.append('Werk de keuzes uit met volledige voorwaarden.' if facts['selections'] else 'Gebruik een keuze (if/elif/else) om de juiste uitvoer te bepalen.')
    if probes['tested'] and probes['errors'] == probes['tested']:
        problems.append('Je programma stopt bij elke testinvoer met een foutmelding.')
    if not worked:
        mark('programmeerconcepten', 0, 'Alleen een begin is zichtbaar: ' + ('er is nog geen uitvoer.' if facts['processing'] else 'de gegevens worden nog niet verwerkt.'))
    elif not verifiable and not problems:
        mark('programmeerconcepten', None, 'Je programma gebruikt instructies die niet automatisch gecontroleerd konden worden. Je leerkracht beoordeelt dit aan de hand van je code.')
    elif not problems:
        mark('programmeerconcepten', P, 'Je combineert invoer met een passend datatype, verwerking' + (', keuzes' if options['selection'] else '') + ' en uitvoer correct.')
    else:
        mark('programmeerconcepten', P / 2, 'Een deel van de concepten is correct toegepast. ' + ' '.join(problems[:2]))

    # Wiskundeconcepten: results and categories in the confirmed test cases.
    if probes['unsupported'] or not probes['tested'] or (probes['errors'] == probes['tested'] and not probes['passed']):
        mark('wiskundeconcepten', None, 'Je leerkracht beoordeelt de berekeningen aan de hand van je code.')
    else:
        fraction = 1 if probes['passed'] == probes['tested'] else .5 if probes['passed'] or probes['partial'] else 0
        mark('wiskundeconcepten', M * fraction, {1: 'Je berekeningen en voorwaarden kloppen in alle testgevallen.',
                                                 .5: 'Een deel van je berekeningen of voorwaarden klopt.' if probes['passed']
                                                 else 'Een deel van je berekeningen klopt, maar niet alle gevraagde resultaten.',
                                                 0: 'Je berekeningen of voorwaarden kloppen nog niet.'}[fraction])

    if criteria['functioneel']['points'] == maxima[0]:
        strength = 'Je programma geeft voor alle testgevallen de juiste uitvoer.'
    elif probes['tested'] and probes['passed'] == probes['tested'] and not probes['unsupported']:
        strength = 'Je berekeningen kloppen.'
    elif facts['input_ok'] and worked:
        strength = 'Je leest de gegevens in met een passend datatype en verwerkt ze.'
    elif facts['input_ok']:
        strength = 'Je leest de gevraagde gegevens in met een passend datatype.'
    else:
        strength = 'Je hebt een eerste versie van je oplossing ingediend.'
    improve = problems[:1]
    if probes['first_failure']:
        improve.append(failure_text(probes['first_failure']))
    if not improve and style:
        improve.append(style[0])
    if not improve and criteria['functioneel']['points'] == 0:
        improve.append('Vergelijk je uitvoer letterlijk met de voorbeelden in de opgave.')
    feedback.update(strength=strength, improve=' '.join(improve[:2]) or 'Je oplossing is correct. Test je code ook met andere invoer.')
    return {'proposal_version': VERSION, 'review_required': True, 'structural_review': facts,
            'math_probes': {k: probes[k] for k in ('tested', 'passed', 'partial', 'unsupported', 'method', 'examples', 'first_failure')}}
