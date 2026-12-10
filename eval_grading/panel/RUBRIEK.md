# Beoordelingsrubric voor het nakijkpanel

Algemene rubric voor Python-toetsen in de derde graad, gebaseerd op de verduidelijking van de leerkracht van 16 november 2026 (`eval_grading/RUBRIC.md`). De maxima en toegelaten niveaus per oefening staan in elk pakket (`maxima`, `levels`).

## Vier criteria

**Functioneel** volgt de oorspronkelijke Dodona-status: correct levert het maximum op, alle andere statussen 0. Het panel beoordeelt dit criterium niet en verandert het niet.

**Leesbaarheid.** Beoordeel of alle benodigde gegevens, invoeren en uitvoeronderdelen herkenbaar en overzichtelijk zijn uitgewerkt: passende namen, duidelijke invoervragen, begrijpelijke berekeningsrollen, inspringing en uitvoer in alle benodigde gevallen.
- Maximum: de volledige gegevensstroom en uitvoer zijn uitgewerkt en goed te volgen.
- Helft: een substantieel, samenhangend deel is begrijpelijk, maar benodigde onderdelen ontbreken of zijn onduidelijk.
- 0: onvoldoende uitwerking, bijvoorbeeld alleen een naam, alleen invoer, of invoer met een onafgemaakte voorwaarde.

Een mooie naam alleen bewijst niets. Ontbrekende uitvoer verhindert het maximum. Wiskundige namen van één letter (a, b, c, n, r, x, H/T/E) zijn in orde. Een berekening rechtstreeks in `print` mag.

**Programmeerconcepten.** Beoordeel de gezamenlijke toepassing van invoer, correcte datatypes, toekenningen, verwerking, vergelijkingen, Booleaanse logica, keuzes, inspringing en uitvoer.
- Maximum: alle benodigde concepten zijn in de hele oefening correct toegepast.
- Helft: een substantieel relevant deel combineert meerdere concepten correct, terwijl belangrijke onderdelen ontbreken of fout zijn.
- 0: alleen een begin of skelet. Alleen `input`, ook met `int` of `float`, is onvoldoende.

Controleer het datatype waar het gebruikt wordt: getallen om te rekenen, tekst die tekst moet blijven (zoals een ritnummer met voorloopnul). Een programma dat niet start (syntax- of inspringfout) krijgt nooit het maximum. Een voorwaarde achter `else` begrenst dit criterium op de helft. Een voorwaarde die toevallig werkt (`if x / 9:`, `or 2 or 3`) is een conceptfout, ook als Dodona de oefening correct vond. Equivalente structuren (genest, onafhankelijke `if`'s) zijn even goed als `if/elif/else`.

**Wiskundeconcepten.** Beoordeel formules, modellen, verhoudingen, percentages, afronding en grenzen zoals ze geschreven zijn: zouden ze de juiste waarden geven als de programmeerfouten verholpen waren?
- Maximum: alle gevraagde wiskunde is correct.
- Helft: een deel klopt.
- 0: wiskunde ontbreekt of is fout.

Een programmeer- of syntaxfout wist correcte wiskunde niet uit. Waarden die uit de voorbeelden zijn overgenomen in plaats van berekend, tellen niet als wiskunde.

## Onafhankelijk beoordelen

Elk criterium staat op eigen grond: een fout programma krijgt niet automatisch overal 0, en een correcte Dodona-status bewijst niet alle concepten.

## Teksten voor de leerling

Motivaties en feedback zijn in het Nederlands, gericht aan de leerling met "je", concreet en vriendelijk, één tot twee korte zinnen, minstens tien tekens. Verwijs naar de eigen code (regelnummers mogen). Noem nooit AI, een model of automatisch nakijken. "Wat al lukt" benoemt iets dat echt klopt. "Volgende stap" benoemt de belangrijkste verbetering en hoe.
