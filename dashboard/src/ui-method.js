/* Meetmethode: woordenlijst, grenzen van de gegevens, lescontext, berekeningen en bronnen (CONTRACTS.md §8). */
(function (DD) {
  'use strict';

  const GLOSSARY = [
    ['gespreid oefenen', 'Oefenen verdeeld over meerdere dagen. Het dashboard telt oefendagen, geen duur.'],
    ['actief ophalen', 'Kennis uit het geheugen halen, bv. door een oefening op te lossen. Wordt niet gemeten.'],
    ['herhalen', 'Opnieuw werken aan een eerdere oefening op een latere kalenderdag. Geen bewezen herinnering.'],
    ['oefenmoment', 'Tijdstip van een inzending. Een oefendag heeft minstens één echte inzending.'],
    ['inzending', 'Eén tijdgestempelde poging met een status: correct, fout resultaat, compilatie- of syntaxfout, uitvoeringsfout of onbekend.'],
    ['evaluatie', 'Een door de docent geplande toets, met ingevoerde datum en tijdstip.']
  ];

  const SHOW_LIMITS = [
    'Een inzendingstijdstip meet geen studieduur.',
    'Binnen een les: het tijdstip overlapt met het rooster, niet bewezen aanwezig.',
    'Buiten een les: het tijdstip valt buiten het rooster, niet bewezen aan het werk.',
    'Een herhaling is oefening op een andere dag, geen geslaagd ophalen.',
    'De geplande evaluatiedatum is niet de datum waarop de klas het hoorde.',
    'Een geschatte activiteitsspanne is geen waargenomen studieduur.',
    'Een oefening kan binnen en buiten lessen tellen; het totaal telt ze één keer.',
    'Een oefening telt voor de eerste correcte inzending, niet voor latere.',
    'Gemodelleerde tijd per context is de overlap van volledige clusters, geen hele oefendagen.',
    'Op een dag met aankondiging zonder tijdstip is de volgorde onbekend.'
  ];

  const NEVER_CLAIM = [
    'Ophalen uit het geheugen zonder hulp.',
    'Inspanning, motivatie of concentratie.',
    'Aanwezigheid of werk buiten de les op basis van het rooster.',
    'Beheersing, examenklaarheid of leerwinst op basis van aantallen.',
    'Effectieve studieduur of toetsenbordtijd.',
    'Uitstelgedrag omdat er na de aankondiging geen inzendingen waren.',
    'Dat een inzending op een lesmoment volledig in de les is gemaakt.',
    'Dat de eerste zichtbare correcte oplossing de allereerste is.',
    'Dat unieke oefeningen binnen en buiten lessen samen het totaal vormen.',
    'Dat geen inzendingen betekent dat er niet gestudeerd is.'
  ];

  const REFERENCES = [
    { name: 'Dunlosky et al. (2013), learning strategies review', url: 'https://www.psychologicalscience.org/publications/journals/pspi/learning-techniques.html', note: 'Gespreid oefenen en ophalen hebben sterk onderzoek achter zich.' },
    { name: 'Australian Education Research Organisation, spacing and retrieval practice guide', url: 'https://www.edresearch.edu.au/guides-resources/practice-guides/spacing-and-retrieval-practice-guide-full-publication', note: 'Praktische klastoepassing.' },
    { name: 'Nature Reviews Psychology (2022), spacing and retrieval', url: 'https://www.nature.com/articles/s44159-022-00089-1', note: 'Onderscheid tussen oefening plannen en ophalen uitlokken.' },
    { name: 'Session-Based Time-Window Identification in Virtual Learning Environments (2023)', url: 'https://learning-analytics.info/index.php/JLA/article/view/7911', note: 'Clustering op tijdsgaps is een drempelgevoelige heuristiek.' },
    { name: 'Assessment Analytics in Digital Assessments (2026)', url: 'https://www.mdpi.com/2673-8392/6/4/81', note: 'Responstijd uit inzendingstijdstippen vraagt voorzichtige interpretatie.' }
  ];

  function section(id, title, ...children) {
    const h = DD.util.h;
    return h('section', { class: 'card method-section', id: 'm-' + id, 'aria-labelledby': 'm-' + id + '-h' },
      h('h3', { id: 'm-' + id + '-h' }, title),
      children);
  }

  function bullets(items) {
    const h = DD.util.h;
    return h('ul', { class: 'method-list' }, items.map((t) => h('li', null, t)));
  }

  function steps(items) {
    const h = DD.util.h;
    return h('ol', { class: 'method-steps' }, items.map((t) => h('li', null, t)));
  }

  function glossary() {
    const h = DD.util.h;
    return section('glossary', 'Woordenlijst',
      h('dl', { class: 'method-glossary' }, GLOSSARY.map(([term, def]) => [
        h('dt', null, term),
        h('dd', null, def)
      ])));
  }

  function limits() {
    return section('limits', 'Grenzen van de gegevens',
      bullets(SHOW_LIMITS),
      DD.util.h('p', { class: 'muted' }, 'Elk percentage toont teller, noemer en observatievenster.'));
  }

  function context() {
    return section('context', 'Lescontext',
      bullets([
        'Binnen een les: begin inclusief, einde exclusief (09:00 valt in 09:00–10:00, 10:00 niet).',
        'Lesmomenten per klas worden samengenomen; overlap telt één keer.',
        'Vrije dag of geannuleerde les haalt het lesmoment weg; extra les voegt tijd toe. Afwijkingen gaan voor het weekrooster.',
        'Zonder rooster of klaskoppeling is de context “lescontext onbekend”.'
      ]));
  }

  function firstCorrect() {
    return section('first-correct', 'Voor het eerst correct',
      bullets([
        'Per leerling en oefening telt de eerste correcte inzending in de volledige import.',
        'Ligt die in het rapportvenster, dan telt de oefening één keer als nieuw; de context van die inzending bepaalt de groep.',
        'Latere correcte inzendingen tellen niet extra; ze wijzen hooguit op herhaling.',
        'Voorbeeld: 10 oefeningen binnen lessen, 4 buiten, 2 in beide: 10 + 4 − 2 = 12 unieke oefeningen, niet 14.',
        'Mist de export eerdere pogingen, dan staat er “in beschikbare gegevens”, niet “ooit”.'
      ]));
  }

  function activitySpan(prefs) {
    const h = DD.util.h;
    const gap = prefs.cluster_gap_minutes != null ? prefs.cluster_gap_minutes : 30;
    const allowance = prefs.pre_first_submission_allowance_minutes != null ? prefs.pre_first_submission_allowance_minutes : 5;
    const enabled = prefs.activity_span_enabled !== false;
    return section('activity-span', 'Geschatte activiteitsspanne',
      h('p', { class: 'caveat' }, enabled
        ? `Heuristiek, geen studieduur. Drempel ${gap} min, toeslag ${allowance} min per cluster (aanpasbaar in Instellingen).`
        : 'Staat uit: gemodelleerde waarden worden niet getoond.'),
      h('h4', null, 'Berekening'),
      steps([
        'Neem per leerling en Brusselse kalenderdag alle echte inzendingen, op tijd gesorteerd.',
        `Nieuw cluster als de gap met de vorige inzending groter is dan ${gap} min.`,
        'Waargenomen span = laatste − eerste inzending van het cluster (0 bij één inzending).',
        `Gemodelleerd = waargenomen + ${allowance} min toeslag, één keer per cluster.`,
        'Dagwaarde = som van de clusters; pauzes tellen niet.',
        'Het interval [eerste − toeslag, laatste] wordt gesneden met de lesmomenten; de rest is “buiten geplande lesmomenten” of “lescontext onbekend”. Overlap wordt in seconden gerekend en op het einde afgerond op minuten.'
      ]),
      h('h4', null, 'Voorbeeld'),
      h('p', null, 'Zelfde dag en klas: 09:00, 09:18, 09:42, 12:05, 12:20. Gaps 18 en 24 min vormen cluster 1; 143 min naar 12:05 start cluster 2.'),
      h('div', { class: 'table-wrap' },
        h('table', { class: 'table' },
          h('caption', { class: 'sr-only' }, 'Berekening van het voorbeeld'),
          h('thead', null, h('tr', null,
            h('th', { scope: 'col' }, 'Cluster'),
            h('th', { scope: 'col' }, 'Inzendingen'),
            h('th', { scope: 'col', class: 'num' }, 'Waargenomen'),
            h('th', { scope: 'col', class: 'num' }, '+ toeslag'),
            h('th', { scope: 'col', class: 'num' }, 'Gemodelleerd'))),
          h('tbody', null,
            h('tr', null, h('td', null, '1'), h('td', null, '09:00, 09:18, 09:42'), h('td', { class: 'num' }, '42 min'), h('td', { class: 'num' }, '5 min'), h('td', { class: 'num' }, '47 min')),
            h('tr', null, h('td', null, '2'), h('td', null, '12:05, 12:20'), h('td', { class: 'num' }, '15 min'), h('td', { class: 'num' }, '5 min'), h('td', { class: 'num' }, '20 min')),
            h('tr', null, h('th', { scope: 'row' }, 'Totaal'), h('td', null, ''), h('td', { class: 'num' }, '57 min'), h('td', { class: 'num' }, '10 min'), h('td', { class: 'num' }, '67 min'))))),
      h('p', { class: 'method-note' }, 'Uitkomst: 67 geschatte minuten, een modelwaarde.'),
      h('h4', null, 'Richtlijnen'),
      bullets([
        'Geen prestatiedoel en geen vergelijking tussen leerlingen.',
        'Geen afwezigheid afleiden uit gaten tussen clusters of vóór/na de eerste en laatste inzending.',
        'Offline oplossen en herhaald indienen zijn mogelijk; clusters met één inzending zijn zeer onzeker.',
        'Alleen ondersteunende context; geen score voor langere spannes.',
        'De docentenweergave toont ook de uitkomst bij 15, 30 en 45 min; de leerlingkaart niet.'
      ]));
  }

  function announcement() {
    return section('announcement', 'Aankondiging en evaluatie',
      bullets([
        'Aankondiging zonder tijdstip: voorlopig venster vanaf die dag, “Rapportperiode vanaf aankondigingsdatum (inclusief, tijdstip onbekend)”.',
        'Inzendingen op die dag: “Dag van aankondiging: volgorde onbekend”.',
        '“Zeker na aankondiging” start bij het exacte tijdstip, of anders de volgende lokale dag.',
        'Evaluatie zonder starttijd: de evaluatiedag telt niet mee vóór de toets; met starttijd tellen inzendingen vanaf dat tijdstip niet mee.',
        'Interne planningsdatum en aankondiging aan de klas worden apart ingevoerd.',
        'Start de export na de aankondiging, dan is de observatie links afgekapt.',
        'Inzendingen worden niet aan de toets toegeschreven, tenzij de docent oefeningen aan toetsonderwerpen koppelt.'
      ]));
  }

  function forbidden() {
    return section('forbidden', 'Verboden interpretaties',
      DD.util.h('p', { class: 'muted' }, 'Het dashboard toont nooit:'),
      bullets(NEVER_CLAIM));
  }

  function sources() {
    const h = DD.util.h;
    return section('sources', 'Bronnen',
      h('ul', { class: 'method-list sources' }, REFERENCES.map((r) => h('li', null,
        h('strong', null, r.name), h('br'),
        h('span', { class: 'muted' }, r.url), h('br'),
        r.note))));
  }

  function render(container, ctx) {
    const h = DD.util.h;
    const cfg = ctx && ctx.state ? ctx.state.config : null;
    const prefs = (cfg && cfg.preferences) || {};
    const root = h('section', { class: 'v-method', 'aria-labelledby': 'method-title' },
      h('h2', { id: 'method-title' }, 'Meetmethode'),
      glossary(),
      limits(),
      context(),
      firstCorrect(),
      activitySpan(prefs),
      announcement(),
      forbidden(),
      sources());
    container.appendChild(root);
  }

  DD.views = DD.views || {};
  DD.views.method = { label_nl: 'Meetmethode', render };
})(globalThis.DD = globalThis.DD || {});
