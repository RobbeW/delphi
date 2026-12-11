# Effectief leren programmeren - dashboard voor leraren

Een offline dashboard dat uit de inzendingen van programmeeroefeningen afleidt hoe leerlingen oefenen in de aanloop naar een toets: gespreid of op het laatste moment, in korte oefenmomenten of urenlang blokken, hoeveel ze oplosten en hoelang ze ongeveer oefenden.

De map `dashboard/` hoort bij het Delphi-project (`delphi/dashboard`). Er worden geen bestanden buiten deze map gewijzigd.

## Doel

Een leraar laadt twee bestanden en krijgt per klas en per leerling feedback op vijf signalen.

**Invoer**

1. **ZIP-export** van de inzendingen (`info.csv` + codebestanden). Verplicht.
2. **Smartschool Planner-export** (`.xlsx`). Daaruit komen de lesmomenten per klas, de toetsdatums en de vrije dagen.
3. **Controletabel**: één scherm waarin de leraar de klassen en toetsen nakijkt, per toets de **aankondigingsdatum** invult (die staat niet in de Planner), zo nodig een toets toevoegt of verwijdert en een leerling uitsluit.

Klassen ontstaan vanzelf uit de exportlabels die op een klascode lijken (beginnen met een cijfer, bijvoorbeeld `3NW2`). De Planner wordt meteen toegepast: lesmomenten, toetsen en vrije dagen. Wie de Planner vóór de ZIP neerzet, ziet hem toegepast zodra de ZIP er is. De lesmomenten gelden elke week; vrije dagen en toetsen zijn alleen bekend binnen de periode van de Planner-export. Start toont die periode en waarschuwt als de export van de inzendingen langer loopt.

Er is verder niets in te stellen. De drempels hieronder liggen vast in de code.

**Schermen**

| Scherm | Inhoud |
|---|---|
| Start | ZIP en Planner neerzetten, controletabel |
| Klas | Kies een toets. Eén rij per leerling, de vijf signalen als kolommen, met een aandachtspunt waar een drempel wordt overschreden. **Klas-PDF afdrukken** bundelt de leerlingkaarten |
| Leerling | De vijf signalen (oefentijd in twee kaarten: in en buiten de les), een oefenkalender met aankondiging en toets (per dag de inzendingen en de opgeloste oefeningen, ook herhaalde; bovenaan het totaal), maximaal twee feedbackzinnen. Afdrukbaar op één A4 |

## Begrippen

- **Periode**: van de aankondigingsdatum (inclusief) tot en met de dag vóór de toets. Zonder aankondigingsdatum: de 21 dagen vóór de toets. Zonder toets: de laatste 28 dagen in de gegevens.
- **Inzending**: één rij in `info.csv` met een `submission_id`, `status` en `created_at`. Rijen zonder een van die drie tellen niet mee.
- **Tijdens de les / buiten de les**: een inzending valt tijdens de les als haar tijdstip binnen een lesmoment van de klas ligt (Planner, na aftrek van vrije dagen). Anders valt ze buiten de les. Bestaat er voor die klas geen rooster, dan meldt de controletabel dat en telt alles als buiten de les.
- **Oefendag**: een datum met minstens één inzending.
- **Oefenmoment (sessie)**: opeenvolgende inzendingen van één leerling op dezelfde dag, zonder pauze langer dan 30 minuten. Het duurt van 5 minuten vóór de eerste tot de laatste inzending. Een kortere pauze zonder inzending is niet zichtbaar.
- **Opgelost**: een oefening met minstens één inzending met status `correct`. Wie dezelfde oefening meermaals correct indient, telt één keer.

## De vijf signalen

Alle signalen gaan over de gekozen periode. Waar "buiten de les" staat, telt alleen wat de leerling buiten de geplande lessen deed: dat zegt het meest over het eigen oefengedrag.

| # | Signaal | Wat het toont | Aandachtspunt als |
|---|---|---|---|
| 1 | **Spreiding** | Oefendagen buiten de les, aantal weken met zo'n dag, langste tussenpoos in dagen | minder dan 3 oefendagen buiten de les in een periode van minstens 7 dagen, of ≥ 60 % van alle inzendingen op één dag (minstens 5 inzendingen) |
| 2 | **Sessieduur** | Langste eigen oefenmoment, en hoeveel eigen oefenmomenten langer duurden dan 50 minuten. Advies aan leerlingen: 25 tot 50 minuten aan één stuk; langer is blokken. Eigen = meer tijd buiten dan tijdens de les; alleen de tijd buiten de les telt | minstens één oefenmoment buiten de les langer dan 50 minuten |
| 3 | **Opgelost** | Opgeloste oefeningen, per dag geteld zoals op de oefenkalender (opnieuw opgelost op een andere dag telt opnieuw). Daaronder: nieuwe oefeningen (voor het eerst opgelost in de periode), en hoeveel oefeningen de leerling herhaalde: in de periode op minstens 2 verschillende dagen ingediend, of al vóór de periode opgelost en in de periode opnieuw ingediend | geen enkele oefening herhaald bij minstens 5 nieuwe oefeningen |
| 4 | **Oefentijd** | Geschatte oefentijd in minuten, apart getoond voor **in de les** en **buiten de les** (met het totaal eronder) | geen drempel: alleen ter informatie |
| 5 | **Aanloop** | Oefendagen buiten de les tussen aankondiging en toets, en het aandeel inzendingen in de laatste 2 dagen vóór de toets | ≥ 50 % van de inzendingen in de laatste 2 dagen (minstens 5 inzendingen) |

**Oefentijd berekenen.** Per sessie: tijd tussen de eerste en de laatste inzending, plus 5 minuten voor het werk vóór de eerste inzending. Een sessie met één inzending telt dus 5 minuten. Valt een sessie deels in een les, dan wordt de tijd naar rato verdeeld over tijdens en buiten de les. Onder het getal staat altijd: *De oefentijd is een schatting op basis van inzendtijden. Lezen, nadenken en oefenen zonder in te dienen zijn niet zichtbaar.*

## Feedback

Per leerling verschijnen maximaal twee zinnen, één per signaal met een aandachtspunt, in de volgorde Aanloop, Sessieduur, Spreiding, Opgelost. Zonder aandachtspunt verschijnt één bevestigende zin. Elke zin noemt het getal waarop hij steunt. Een leerling zonder inzendingen in de periode krijgt geen aandachtspunten en geen feedback; het klasoverzicht toont "Geen inzendingen".

| Signaal | Zin |
|---|---|
| Aanloop | Het grootste deel van je oefenwerk viel in de laatste twee dagen voor de toets. Plan de volgende keer al oefenmomenten in de eerste week na de aankondiging. |
| Spreiding | Je oefende buiten de les op weinig verschillende dagen. Korte oefenmomenten op meer dagen helpen je om de leerstof te onthouden. |
| Sessieduur | Je oefende soms langer dan 50 minuten aan één stuk. Werk liever in oefenmomenten van 25 tot 50 minuten, met een pauze ertussen. |
| Opgelost | Je loste oefeningen op, maar kwam er niet op terug. Probeer een opgeloste oefening een paar dagen later opnieuw zonder je oplossing te bekijken. |
| Geen aandachtspunt | Je oefende gespreid over meerdere dagen, in oefenmomenten van hoogstens 50 minuten. Ga zo door. |

## Wat het dashboard niet doet

- Geen punten, rangschikkingen of voorspellingen van toetsresultaten.
- Geen uitvoering of beoordeling van de code van leerlingen.
- Geen server, accounts of netwerkverkeer.

## Gebruik

1. Open `dashboard/index.html` rechtstreeks in een browser. Dat werkt zonder internet (`file://`).
2. Zet de ZIP-export en de Planner-export neer op het startscherm, of begin met de bestanden in `dashboard/demo/`.
3. Kijk de controletabel na en vul de aankondigingsdatums in.
4. Kies op **Klas** de klas en de toets of recente periode. Klik op **Klas-PDF afdrukken** en kies **Opslaan als PDF** in het afdrukvenster. De bundel bevat één A4 per leerling die meetelt, ook als die in de gekozen periode niets indiende.
5. Voor een afzonderlijke kaart open je een leerling en klik je op **Afdrukken**. Op papier toont de oefenkalender bij lange periodes de laatste acht weken. De signalen en feedback gaan over de hele gekozen periode.

`index.html` is een gegenereerd bestand. Het bouwen gebeurt met het commando hieronder.

## Privacy

- Bestanden worden lokaal in de browser verwerkt. Er wordt niets verstuurd: de pagina bevat geen netwerkaanroepen, externe scripts, lettertypes of afbeeldingen.
- Leerlinggegevens blijven in het geheugen van het tabblad en verdwijnen wanneer je het sluit.
- Alleen klassen, lesmomenten, vrije dagen en toetsen (met aankondigingsdatums) kunnen in de browser bewaard worden, en alleen als je dat aanvinkt. Ze bevatten geen leerlinggegevens. Uitgesloten leerlingen worden nooit bewaard.
- Een afgedrukte kaart bevat alleen de gegevens van die leerling. Een klas-PDF bevat de kaarten van de hele geselecteerde klas. Bewaar en verdeel ze volgens het schoolbeleid.
- Echte exports horen niet in de repository: `.gitignore` sluit `*.zip` en `*.xlsx` uit, behalve de demobestanden.

## Bouwen en testen

Vanaf de projectroot:

```sh
node dashboard/build.mjs --check      # bouwt dashboard/index.html en controleert op verboden patronen
node --test dashboard/tests/*.test.js # unit- en acceptatietests
```

Het bouwscript voegt `src/styles.css`, `src/css/*.css` en de JavaScript-modules samen tot één bestand. De modules worden in een vaste volgorde ingelezen (zie `build.mjs`).

## Demo

`dashboard/demo/` bevat een geanonimiseerde, synthetische ZIP-export en Planner-export. Namen, e-mailadressen en codes zijn verzonnen. Gebruik die om de werking te verkennen, niet om echte leerlingen te beoordelen.

## Bestanden in `src/`

| Bestand | Inhoud |
|---|---|
| `util.js` | Tijdzone (Europe/Brussels), opmaak in het Nederlands, veilige DOM-hulp |
| `motion.js` | Merkteken (oefenkalender), intro, import-overlay, schuivende navigatie en het onthullen van een scherm. Bij "beweging verminderen" dezelfde timing, alleen fades |
| `csv.js`, `zip.js`, `xlsx.js` | Lezen van CSV, ZIP en Excel, met limieten tegen zip-bommen en padtraversie |
| `importer.js` | `info.csv` naar inzendingen, leerlingen en klaskoppeling |
| `calendar.js` | Lesmomenten, vrije dagen, toetsperiode, vaste parameters (`PARAMS`) |
| `planner.js` | Lesmomenten, toetsen en vrije dagen uit de Smartschool Planner-export |
| `analytics.js` | De vijf signalen per leerling en de drempels (`THRESHOLDS`) |
| `feedback.js` | De feedbackzinnen |
| `ui-common.js`, `ui-start.js`, `ui-class.js`, `ui-student.js` | De drie schermen |
| `app.js` | Toestand, navigatie, import en opslag |
| `styles.css`, `css/views.css` | Stijl, inclusief de printstijl van de leerlingkaart |
