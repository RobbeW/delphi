# Oefenpatronen programmeren: lokaal leerlingendashboard

Een offline dashboard voor docenten die programmeeroefeningen opvolgen. Het leest de ZIP-export uit de leeromgeving en toont per klas en per leerling de spreiding van inzendingen, de context (binnen of buiten geplande lessen) en de aanloop naar een evaluatie. Het toont geen rangschikkingen, geen punten en geen gemeten studieduur.

De map `dashboard/` hoort bij het Delphi-project (`delphi/dashboard`). Er worden geen bestanden buiten deze map gewijzigd.

## Gebruik

1. Open `dashboard/index.html` rechtstreeks in een browser. Dat werkt zonder internet (`file://`).
2. Importeer de ZIP-export op het tabblad **Importeren**, of begin met de demo-ZIP in `dashboard/demo/`.
3. Stel klassen, lesmomenten en evaluaties in via **Instellingen**.

`index.html` is een gegenereerd bestand. Het bouwen gebeurt met het commando hieronder.

## Privacy

- Bestanden worden lokaal in de browser verwerkt. Er wordt niets verstuurd: de pagina bevat geen netwerkaanroepen, externe scripts, lettertypes of afbeeldingen.
- Leerlinggegevens blijven in het geheugen van het tabblad en verdwijnen wanneer je het sluit. Via **Leerlinggegevens wissen** kun je ze eerder verwijderen.
- Instellingen (klassen, rooster, afwijkingen, evaluaties, voorkeuren) bevatten geen leerlingdata. Ze worden alleen bewaard als je dat expliciet aanzet.
- Een leerlingkaart (PDF of afdrukbare HTML) bevat alleen de gegevens van de gekozen leerling.
- PDF's zijn persoonsgegevens. Bewaar en verdeel ze volgens het schoolbeleid.

## Bouwen en testen

Vanaf de projectroot:

```sh
node dashboard/build.mjs --check      # bouwt dashboard/index.html en controleert op verboden patronen
node --test dashboard/tests/*.test.js # unit- en acceptatietests
```

Het bouwscript voegt `src/styles.css`, `src/css/*.css` en de JavaScript-modules samen tot één bestand. De modules worden in een vaste volgorde ingelezen (zie `build.mjs`).

## Demo-ZIP

`dashboard/demo/` bevat een geanonimiseerde, synthetische ZIP-export. Namen, e-mailadressen en codes zijn verzonnen. Gebruik die om de werking te verkennen, niet om echte leerlingen te beoordelen.

## Bestanden in `src/`

- `index.template.html`: de pagina-skelet waarin CSS en JavaScript worden ingevoegd.
- `styles.css`, `css/*.css`: stijl, per view een eigen bestand.
- `util.js`: tijdzone (Europe/Brussels), opmaak in het Nederlands, veilige DOM-hulpfuncties.
- `csv.js`, `zip.js`: lezen van CSV en ZIP, met limieten tegen zip-bommen en padtraversie.
- `importer.js`: omzetting van `info.csv` naar inzendingen, placeholders en validatie.
- `calendar.js`: rooster, afwijkingen, evaluatievensters en intervalverdeling.
- `analytics.js`, `feedback.js`: berekeningen per leerling en klas, en formatieve feedback.
- `pdf.js`, `report.js`: leerlingkaart als één A4-pagina.
- `charts.js`: SVG-grafieken.
- `ui-import.js`, `ui-settings.js`, `ui-analysis.js`, `ui-report.js`, `ui-method.js`: de weergaven.
- `app.js`: navigatie, toestand en gedeelde instellingen.

## Werkverdeling

`tasks.yaml` beschrijft de taken per module. `CONTRACTS.md` beschrijft de interfaces tussen de modules. De bron van de functionele eisen is `student_coding_progress_dashboard_v4.yaml`.
