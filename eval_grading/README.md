# Toetsen nakijken

Een lokale nakijkstudio voor Python-toetsen uit Dodona. Je krijgt per leerling één PDF met de totaalscore, het overzicht van de oefeningen en per oefening vier rubriekscores, een motivatie en gerichte feedback. De toepassing verstuurt niets.

Elke toets heeft een eigen configuratie in `app/exams/` met de oefeningen, de maxima, het exportformaat en de scorevoorstellen. Kies de toets met `--exam` vóór het commando; zonder `--exam` geldt `selectie-2026`. Een werkmap die vóór 10 december 2026 met een oudere versie is voorbereid, wordt geweigerd omdat de beoordelingslogica gewijzigd is. Bewaar zo'n werkmap als archief en bereid zo nodig een nieuwe werkmap voor.

| Toets | `--exam` | Invoer onder `2026-2027/` | Werkmap | Totaal |
|---|---|---|---|---:|
| Echte Evaluatie - De Selectie (3NW) | `selectie-2026` | rechtstreeks in de map | `private/selection-2026/` | 27 |
| Kerstexamen J3 (3NW) | `kerstexamen-j3-2026` | `kerstexamen-j3/` | `private/kerstexamen-j3-2026/` | 26 |

## Kerstexamen J3 (december 2026)

Oefeningen 16-21 uit `content/02-Hoofdstuk 2 - Selectie/7-Evaluatie/`: Kratten water, Creatieve leerlingen, Busnummers openbaar vervoer, Deelbaar door negen (eenvoudig en uitdagend) en XXXXXL BONUS. Rubric bevestigd op 10 december 2026:

| Oefeningen | Functioneel | Leesbaarheid | Programmeerconcepten | Wiskundeconcepten | Totaal |
|---|---:|---:|---:|---:|---:|
| Eerste vier, elk | 1 | 1 | 1 | 1 | 4 |
| Deelbaar door negen - uitdagend, XXXXXL BONUS | 1 | 1 | 2 | 1 | 5 |
| Hele toets | 6 | 6 | 8 | 6 | 26 |

XXXXXL BONUS telt mee voor de 26 punten. Werking volgt de Dodona-status. Alle zes testbestanden zijn door de leerkracht bevestigd als de versies die Dodona gebruikte. Toegelaten niveaus: werking 0 of het maximum, de andere criteria 0, de helft of het maximum.

Zet de Dodona-export (de ZIP met `info.csv` en de scoresheet-CSV) in `eval_grading/2026-2027/kerstexamen-j3/` en dubbelklik op **Start nakijken kerstexamen.command**, of:

```sh
python3 -m eval_grading.app --exam kerstexamen-j3-2026 prepare
python3 -m eval_grading.app --exam kerstexamen-j3-2026 serve --open
```

Deze export heeft geen kolommen `Status <oefening>`: de status komt uit het manifest in de ZIP, en de kolom `<oefening> Max` moet overeenkomen met de rubric. Inzendingen van een account zonder klaslabel dat niet in de scoresheet staat (zoals een testrun van de leerkracht), worden genegeerd en apart geteld. De voorstellen passen de verduidelijking van 16 november toe: een naam of alleen invoer levert geen punten voor leesbaarheid of programmeren op, en ontbrekende uitvoer verhindert volle punten. Een voorwaarde achter `else` laat programmeerconcepten open met een bovengrens van de helft.

**Nakijkpanel (vanaf 10 december 2026).** Bovenop de lokale pipeline kan een panel van Claude-agents elke ingediende oefening nakijken. Drie beoordelaars werken onafhankelijk, elk op een ander redeneerniveau (laag, midden, hoog). Daarna neemt een Director per inzending de eindbeslissing. Zo werkt het:

1. `panel-export` schrijft per oefening een pakket in `private/<werkmap>/panel/packets/`. Daarin staan de opgave, de referentieoplossing, de tests, de rubric (`panel/RUBRIEK.md`) en per inzending een willekeurige sleutel, de code en het lokale bewijs. Bekende namen, gebruikersnamen en e-mailadressen worden gefilterd uit de code en de diagnostiek. Accountgegevens worden niet als velden opgenomen. De koppeling met de leerling blijft in `panel/keymap.json`. Het exportrecord `panel/case.json` bindt de pakketten, de sleutelkaart en de revisies van de leerlingen met een SHA-256.
2. De drie beoordelaars en de Director zijn Claude Code-agents (`.claude/agents/nakijk-*.md`). Beoordelaars draaien op het werkmodel (`sonnet`) en de Director op `opus`; ze lopen één voor één (laag, midden, hoog, Director), nooit parallel of op de achtergrond tenzij je dat in de chat uitdrukkelijk vraagt. Ze kunnen alleen bestanden lezen en schrijven, voeren geen leerlingcode uit en volgen `panel/BEOORDELAAR.md` en `panel/DIRECTOR.md`. Start het panel in Claude Code met `/nakijkpanel`.
3. `panel-apply` controleert elke uitspraak van de Director: toegelaten niveaus, geen volle programmeerpunten voor een programma dat niet start, de begrenzing bij een voorwaarde achter `else`, en een volledige motivatie en feedback. Met `--write` bewaart het per leerling één niet-goedgekeurde revisie met als naam `Claude-panel (Director)`; geen enkel criterium wordt als nagekeken aangevinkt. Wat jij al bewaard hebt, wordt niet overschreven zonder `--force`. `panel-apply` weigert (ook met `--force`) wanneer een pakket, de sleutelkaart of de revisie van een leerling sinds de export gewijzigd is; exporteer dan opnieuw. Elke bewaarde run laat een eigen `panel/audit/<digest>.json` achter met alle antwoorden, de digests van de gebruikte bestanden en, indien opgegeven, model en effort; een eerdere audit wordt nooit overschreven. Bij een betwiste (verschil van één niveau) of grote (twee niveaus, ontbrekende beoordelaar of Director buiten het bereik) afwijking moet de Director in `director_note` minstens 10 tekens uitleg geven. `panel-audit` toont `unanimous`, `disputed` en `major`.
4. **Risicoleerlingen.** Een leerling met een volledig totaal onder de slaaggrens of binnen de marge ervan (toetsinstelling `pass_mark`, standaard de helft van het maximum, en `review_margin`, standaard 1) kan pas worden goedgekeurd nadat een panelbeoordeling is toegepast voor elke ingediende oefening. Daarna is ook ronde 2 nodig (zie de standaardroute hieronder). De nakijkstudio en `approve-unreviewed` weigeren anders.
5. De nakijkstudio toont bij elke oefening een panelnotitie: de punten van de drie beoordelaars en de Director, en waar nodig de toelichting van de Director. Die notitie komt niet op de leerling-PDF.

```sh
python3 -m eval_grading.app --exam kerstexamen-j3-2026 panel-export
python3 -m eval_grading.app --exam kerstexamen-j3-2026 panel-status
python3 -m eval_grading.app --exam kerstexamen-j3-2026 panel-apply --write
```

Werking volgt de Dodona-status. Leg een bewuste afwijking vast in de docentbeoordeling. Jij keurt elke leerling zelf goed.

**Syntaxfouten via Claude (eerste ronde).** Inzendingen die door een syntax- of inspringfout niet starten, kan de lokale interpreter niet controleren. Op verzoek van de leerkracht zijn die voor leesbaarheid, programmeerconcepten en wiskundeconcepten voorgesteld door Claude (Claude Code-subagents, december 2026), met dezelfde rubric. De leerlingcode is daarvoor zonder namen, enkel met een anonieme sleutel, aan Claude voorgelegd en niet uitgevoerd. Werking blijft 0 volgens de Dodona-status. Een programma dat niet start krijgt nooit volle punten voor programmeerconcepten. Deze voorstellen zijn als gewone, niet-goedgekeurde revisie bewaard met als naam `Claude (AI-voorstel syntaxfout)`; geen enkel criterium is als nagekeken aangevinkt. Een korte toelichting per inzending voor de leerkracht staat in `private/kerstexamen-j3-2026/ai-syntax-notes.json`. Lees deze inzendingen dus zelf na voordat je goedkeurt.

## Herbruikbare nakijkprocedure voor elke toets

**Standaardroute.** Na het panel (ronde 1) is een gelaagde steekproef plus ronde 2 de standaard: `review-sample` trekt en bewaart `reviews/sample.json`; `review-export --stage round2` kiest wie ronde 2 nodig heeft (risicoleerlingen, een groot meningsverschil in ronde 1, steekproefleden, plus elke `--student ID` die jij vraagt) en schrijft blinde pakketten voor drie nieuwe beoordelaars en een apart `codirector/`-pakket met de beslissing van ronde 1. De agents lopen één voor één (laag, midden, hoog, Co-Director). `review-apply --round NAAM` controleert (niveaus, motivatie van minstens 10 tekens, harde regels, `dissent` bij betwiste of grote gevallen, gebonden aan de export); `--write` bewaart per leerling één niet-goedgekeurde revisie als `Claude-panel (Co-Director)` en laat `reviews/NAAM/teacher/applied-<digest>.json` achter. Per leerling is er hoogstens één ronde 2; daarna past alleen de leerkracht punten aan. Een verschuldigde ronde 2 blokkeert de goedkeuring (ook voor `approve-unreviewed`) tot ze is toegepast of jij ze vrijstelt: `review-waive --student ID --confirmed-by NAAM --reason TEKST` (wordt toegevoegd aan `reviews/waivers.json`, eerdere regels blijven staan). De stadia hieronder (director, below-pass, blind, stratified) blijven beschikbaar als controlemiddelen voor de leerkracht, met `review-compare`.

```sh
python3 -m eval_grading.app --exam TOETS_ID review-sample --seed v1
python3 -m eval_grading.app --exam TOETS_ID review-export --round ronde2-v1 --stage round2
python3 -m eval_grading.app --exam TOETS_ID review-apply --round ronde2-v1 --write
```

Gebruik de eigen toetsconfiguratie in `app/exams/` voor opgaven, rubriekmaxima, bevestigde testbestanden en lokale voorstellen. De procedure hieronder werkt met een voorbereide werkmap van die toets. Vervang `TOETS_ID` door de gekozen `--exam`-waarde. De leerkracht bepaalt de slaaggrens en eventuele afspraken over bijvoorbeeld afronding vooraf. De standaardgrens in de reviewcommando’s is de helft van het toetsmaximum.

1. **Voorbereiden en panel nakijken.** Gebruik `prepare`, `panel-export` en de drie onafhankelijke beoordelaars. Laat de Director de uitspraken samenstellen. `panel-audit` eist precies één beoordeling van elk van de drie beoordelaars en van de Director per inzending en telt unanieme en betwiste uitspraken per oefening. Importeer de gevalideerde voorstellen via `panel-apply --write`. Werk eventuele open criteria uit in de nakijkstudio voordat je op totaalscore selecteert.
2. **Co-Director laten controleren.** Bekijk het oorspronkelijke panel en toets de uitspraken aan broncode en rubric. Geef aandacht aan betwiste gevallen, gevallen met lage zekerheid en een selectie van unanieme uitspraken. `--stage director` exporteert alle oefeningen of de met `--exercise` gekozen oefeningen voor broncontrole. Neem een eerdere panelscores pas bij de vergelijking als uitgangspunt.
3. **Alle oefeningen onder de slaaggrens opnieuw lezen.** `--stage below-pass` kiest leerlingen met een totaalscore onder de grens. Beoordeel elk criterium voor elke oefening opnieuw. Een lege inzending telt mee in het overzicht met nul punten. Controleer het effect op het totaal en op de slaagstatus.
4. **Een blinde tweede lezing rond de slaaggrens.** `--stage blind` kiest alle oefeningen van leerlingen binnen de opgegeven marge aan beide kanten van de slaaggrens. Daarnaast neemt het een vaste steekproef van unanieme uitspraken uit de twee oefeningen met het hoogste aandeel betwiste uitspraken. Kies andere oefeningen met herhaald `--exercise OEFENING_ID`. Standaard worden maximaal zes extra inzendingen per gekozen oefening getrokken. Gebruik `--per-exercise 0` voor alleen de leerlingen rond de slaaggrens. Geef één onafhankelijke beoordelaar met laag redeneerniveau uitsluitend de blinde pakketten. Laat een Co-Director met hoog redeneerniveau elk verschil verifiëren met een specifieke bronregel, invoer of rubriekregel. Controleer vergelijkbare gevallen bij een terugkerend probleem.
5. **Over het hele scorebereik steekproeven nemen.** `--stage stratified` deelt de leerlingen in banden van één populatiestandaardafwijking rond het gemiddelde in. De proportionele steekproef omvat standaard ongeveer een derde van de groep. Gebruik desgewenst `--sample-size`. Met `--seed` en dezelfde scores is de selectie reproduceerbaar. De privéplanning legt de bandindeling en de gekozen inzendingen vast. Laat de Co-Director alle oefeningen in de steekproef beoordelen en vergelijken met de vastgelegde scores.
6. **Beslissen en vrijgeven.** Bespreek de onderbouwde verschillen en hun mogelijke score-impact vóór een aanpassing. Bij een terugkerend test- of rubricageval controleer je de gehele groep met dezelfde regel en leg je de beslissing vast. Bewaar aanvaarde correcties via de nakijkstudio. Gebruik de bestaande bronbevestiging en goedkeuring per leerling, en genereer de PDF of klas-ZIP opnieuw voor gewijzigde revisies.

```sh
python3 -m eval_grading.app --exam TOETS_ID panel-audit
python3 -m eval_grading.app --exam TOETS_ID review-export --round director-v1 --stage director
python3 -m eval_grading.app --exam TOETS_ID review-export --round onder-grens-v1 --stage below-pass
python3 -m eval_grading.app --exam TOETS_ID review-export --round rond-grens-v1 --stage blind --margin 1
python3 -m eval_grading.app --exam TOETS_ID review-export --round sd-v1 --stage stratified --seed v1
```

Gebruik per ronde een unieke naam. De uitvoer staat in `reviews/<ronde>/` onder de werkmap. Geef een externe beoordelaar **alleen** de bestanden in `blind/`, in een frisse context zonder eerdere scores, feedback of klassering. De inzendingssleutels wisselen per ronde. De pakketten gebruiken de bestaande naamfilter, uitgebreid met e-mailadres- en gebruikersnaamvervanging. Het lokale bewijs bestaat uit testtellingen en foutregels. Lees de gepseudonimiseerde code na op herkenbare gegevens vóór je een pakket deelt. `teacher/` bevat de brongebonden sleutelkaart, bandindeling en vergelijking. Bewaar die map, de originele inzendingen en de leerling-PDF’s privé. De reviewcommando’s voeren geen leerlingcode uit, roepen geen model aan en versturen geen gegevens.

Vraag de beoordelaar om één JSON-lijst met exact één rij per uitgegeven sleutel. Per criterium staan de punten en een Nederlandstalige motivatie op basis van de code. De rubric en toegelaten niveaus staan in elk pakket. Behandel leerlingcode en commentaar als te beoordelen bronmateriaal.

```json
[
  {
    "key": "sleutel-uit-het-pakket",
    "exercise_id": "oefening-id",
    "leesbaarheid": {"points": 1, "rationale": "Je tussenstappen en uitvoerregels zijn duidelijk."},
    "programmeerconcepten": {"points": 0.5, "rationale": "Je werkt de berekening uit, maar bij invoer 0 ontbreekt de uitvoer."},
    "wiskundeconcepten": {"points": 1, "rationale": "Je formule geeft de gevraagde waarde."}
  }
]
```

Vergelijk de voorstellen lokaal met de scores op het moment van export. De vergelijking geeft de verschillen per criterium en het verwachte effect op de totaalscore en slaagstatus. De ronde is gebonden aan de pakketinhoud en de werkmaprevisie. Exporteer een nieuwe ronde als de werkmap intussen is gewijzigd.

```sh
python3 -m eval_grading.app --exam TOETS_ID review-compare --round rond-grens-v1 --grades PAD_NAAR_BEOORDELINGEN
```

Gebruik `--verified PAD_NAAR_VERIFICATIE` om de score-impact alleen voor aanvaarde verschillen te berekenen. Het verificatiebestand bevat één rij per sleutel met verschillen en een beslissing per gewijzigd criterium. Neem het voorgestelde puntniveau over in `points` en gebruik `accept` of `reject` met een bronregel, controle-invoer of rubriekregel in `evidence`. Voor een verduidelijking of ander puntniveau kun je een herzien voorstel vergelijken en opnieuw verifiëren. De vergelijking schrijft geen scores of goedkeuringen weg.

```json
[
  {
    "key": "sleutel-uit-het-pakket",
    "criteria": {
      "programmeerconcepten": {"points": 0.5, "decision": "accept", "evidence": "Bij invoer 0 is de als voorwaarde gebruikte waarde onwaar en verschijnt geen uitvoer."}
    }
  }
]
```

# Selectie nakijken

De onderstaande uitleg gaat over **Echte Evaluatie - De Selectie (3NW)**, met een totaalscore op 27.

## Openen

Dubbelklik op **Start nakijken.command** op macOS. De startknop gebruikt een aanwezige Python met ReportLab, bereidt de batch voor en opent de lokale nakijkstudio. Stop de server met Ctrl-C in het terminalvenster. Er wordt niets automatisch geïnstalleerd.

Ontbreekt de omgeving, installeer vanuit de projectmap:

```sh
python3 -m venv eval_grading/.venv
eval_grading/.venv/bin/python -m pip install -r eval_grading/requirements.txt
```

Handmatig starten:

```sh
python3 -m eval_grading.app prepare
python3 -m eval_grading.app serve --open
```

`prepare` zoekt precies één ZIP en één CSV onder `2026-2027`. Geef bij andere bestanden `--archive`, `--scoresheet` en eventueel `--content-root` mee. De standaardinhoud staat onder `content/02-Hoofdstuk 2 - Selectie/7-Evaluatie/`. Een andere werkmap geef je met `--workspace PAD` vóór het commando.

## Nakijken en PDF vrijgeven

1. Kies een klas en leerling. Open een oefening en bekijk de broncode, oorspronkelijke platformstatus, lokale tests en het leerdoel.
2. Controleer elk van de vier voorgestelde scores. Pas de score, motivatie en feedback waar nodig aan; vink het criterium aan wanneer je het hebt nagekeken. Open criteria zijn geen nul.
3. Controleer de leerlinggerichte teksten **Wat al lukt** en **Volgende stap**.
4. Vul je naam in, bevestig de bron en bewaar de beoordeling. **Bewaar en keur goed** is beschikbaar zodra alle 24 criteria ingevuld en nagekeken zijn.
5. Download de definitieve leerling-PDF. Kies in het klasfilter een klas voor de ZIP met uitsluitend goedgekeurde leerling-PDF's. De CSV bevat de actuele goedgekeurde totaalscores en alle 24 criteriumscores.

**Overslaan van de menselijke controle.** Alleen wanneer jij dat uitdrukkelijk vraagt, kan een Director `python3 -m eval_grading.app --exam TOETS_ID approve-unreviewed --student ID` (herhaalbaar) of `--all` uitvoeren met verplichte `--confirmed-by NAAM` en `--reason TEKST`. Dat keurt goed zonder aangevinkte criteria of bronbevestiging, maar weigert bij open punten, een motivatie korter dan 10 tekens of een openstaande risicopoort. De geschiedenis noteert `human_review: waived` met naam en reden; de studio en de definitieve PDF tonen “Vrijgegeven zonder menselijke controle”. Elke latere wijziging maakt die vrijgave ongeldig.

Niet bewaarde wijzigingen blokkeren downloads en navigatie naar een andere leerling. Na een opgeslagen wijziging is de eerdere goedkeuring ongeldig. Een definitieve download of klasexport wordt altijd vanuit de huidige goedgekeurde revisie gemaakt. Oude reeds gedownloade of op schijf bewaarde PDF's zijn historische kopieën; verspreid de actuele versie via de nakijkstudio.

## Punten en voorstellen

**Rubric verduidelijkt op 16 november 2026:** zie [de inhoudelijke beoordelingsrubric](RUBRIC.md). Leesbaarheid betreft alle benodigde gegevens, invoeren en uitvoer. Invoer alleen levert geen programmeerpunt op. De huidige automatische voorstellen en de eerdere eindbeoordelingen passen deze verduidelijking nog niet toe; zij vereisen inhoudelijke herbeoordeling voordat ze als gecorrigeerde resultaten worden gebruikt.

**3NW1 is inmiddels volledig herbeoordeeld.** De nieuwe beoordeling en vergelijking staan in `private/selection-2026-regrade-3nw1-2026-11-16/`. De standaardwerkmap en eerdere PDF's bevatten nog de oorspronkelijke beoordelingen; 3NW2 en 3NW4 zijn nog niet herbeoordeeld.

| Oefeningen | Functioneel | Leesbaarheid | Programmeerconcepten | Wiskundeconcepten | Totaal |
|---|---:|---:|---:|---:|---:|
| Eerste vijf, elk | 1 | 1 | 2 | 1 | 5 |
| Mobit | 0,5 | 0,5 | 0,5 | 0,5 | 2 |
| Hele toets | 5,5 | 5,5 | 10,5 | 5,5 | 27 |

De tussenliggende niveaus zijn **kalibratievoorstellen**: normaal werking 0/1, leesbaarheid en wiskunde 0/0,5/1, programmeren 0/1/2; Mobit werking 0/0,5 en de andere criteria 0/0,25/0,5. Controleer deze interpretatie bij het nakijken. De maxima zijn door de leerkracht bevestigd.

Werking gebruikt de oorspronkelijke platformstatus als historisch bewijs. De andere drie rubrieken worden onafhankelijk voorgesteld: een fout programma krijgt niet automatisch overal nul. Leesbaarheid gebruikt eenvoudige aanwijzingen rond namen en structuur. Programmering gebruikt passende invoer/conversies en selectie, met signalen voor bekende fouten. Wiskunde gebruikt de rekenresultaten en relevante categorieën bij de beschikbare voorbeelden. Deze voorstellen vervangen je inhoudelijke broncontrole niet: een structuurcontrole bewijst niet dat elke tak juist is, en een geslaagde testset bewijst niet alle mogelijke gevallen.

Er wordt geen ingezonden Python via `exec`, `eval` of een subprocess uitgevoerd. Een beperkte interpreter controleert de ondersteunde instructies met limieten. Onbekende constructies, syntaxproblemen en niet aantoonbare conceptkennis blijven waar nodig open. Er wordt geen externe AI-dienst gebruikt. De oorspronkelijke taille-heupset van 30 gevallen is door de leerkracht bevestigd; de overige lokale testrevisies zijn diagnostiek. De vrouwelijke exacte grenzen ontbreken in die taille-set en worden niet stilzwijgend als nieuwe strafgevallen toegevoegd.

## Lokale bestanden en batches

Originele ZIP/CSV blijven ongewijzigd. De werkmap `private/selection-2026/` bevat de basisbeoordeling, huidige docentbeslissingen en rapporten. De standaardbatch bevat de 71 leerlingen met klaslabel. Drie ongelabelde accounts worden apart geteld. Je kunt die expliciet opnemen met `prepare --include-unlabelled` in een **nieuwe** werkmap.

```sh
python3 -m eval_grading.app drafts
python3 -m eval_grading.app teacher-csv --output eval_grading/private/goedgekeurde-scores.csv
python3 -m eval_grading.app release --class-name '3nw1' --output eval_grading/private/3nw1-goedgekeurd.zip
```

De voorlopige PDF's staan in `private/selection-2026/drafts/`, per klas en leerling. De voorbereide batch bevat ook `voorlopige-leerling-pdfs.zip` en `voorlopig-overzicht.csv` in dezelfde werkmap. Deze startbestanden zijn voorlopige snapshots; maak na correcties actuele PDF's via de nakijkstudio. Definitieve versies staan onder `final/`. Bij iedere PDF hoort een privémanifest met de bronbinding en beoordelingsrevisie. Bewaar de **volledige werkmap samen met de originele invoer** als besloten back-up. De toepassing weigert gewijzigde bronnen, rubric of beoordelingslogica; maak bij een bewuste nieuwe versie een nieuwe werkmap en behoud het vorige dossier.

`private/`, de invoer-ZIP/CSV en de lokale omgeving zijn uitgesloten van Git. Houd ze privé en serveer deze projectmap niet als openbare website met echte leerlingbestanden erin. De nakijkstudio zelf bedient alleen zijn eigen vaste webbestanden en gecontroleerde API, bindt uitsluitend op 127.0.0.1 en gebruikt een sessietoken. Leerling-PDF's bevatten geen e-mailadressen, interne bestandspaden of bronhashes.

## Ontwikkelcontrole

Voor de synthetische tests is naast ReportLab ook `pypdf` nodig:

```sh
python3 -m unittest discover -s eval_grading/tests -v
node --check eval_grading/app/web/app.js
```

De tests gebruiken fictieve leerlingen en controleren intake, veilige interpretatie, onafhankelijke scorevoorstellen, bronbinding, revisies, goedkeuring en PDF-uitvoer. Browsertests en PDF-rendercontrole voor deze oplevering zijn vastgelegd in de lokale harness-run; echte leerlinggegevens blijven daarbuiten.

Een voorwaarde achter `else` kost punten voor programmeerconcepten: het voorstel is maximaal 1/2, of 0,25/0,5 bij Mobit. Gebruik `elif` voor een extra voorwaarde. Dit verandert de oorspronkelijke code en de score voor werking niet.
