# Your project harness / Je projectharness

The full harness lives in **`.harness/`** plus **`.codex/`** (Codex) and/or **`.claude/`** (Claude Code), depending on the provider(s) you chose. These folders start with a dot and can be hidden in Finder or File Explorer. On Mac, press **Cmd+Shift+.** to show them; on Windows, enable **Hidden items** in File Explorer. This guide is visible so you can always find the installed files.

## Installed files

```text
HARNESS_START_HERE.md              This guide
AGENTS.md                         Project entry point (existing instructions preserved)
brand_motion.md                   Brand and motion baseline
.harness/
  DIRECTOR.md                     Director operating contract
  PROJECT.md                      Project facts and agreed model choices
  models.json                     Chosen providers, Director and worker models (source of truth)
  model-catalog.json              Selectable models per provider
  DIRECTOR_PLAN.md                 Setup and active task plan
  MEMORY.md                       Durable project lessons
  payload-manifest.json           Complete shipped file inventory and hashes
  install-state.json              Installation record (created by the GUI installer)
  policies/                       Workflow, context, improvement, safety and brand
  scripts/verify_installation.py   Check that the complete harness is present
  scripts/context.py              Verified lossless Headroom helper
  scripts/git_privacy.py          Check Git exclusions
  scripts/configure_models.py     Show or change the model choice
  templates/TASK.md               Bounded task/delegation template
  integrations/                   Headroom setup and optional MCP example
  assets/                         Brand CSS and favicon (source in brand_motion.md)
  modules/                        Optional teacher modules (README lists them)
    grading-feedback/             (when chosen) Local-first grading and feedback pipeline
    bordboek/                     (when chosen) Digital-schoolboard book from your syllabus
.codex/                            (when Codex is chosen)
  config.toml                     Local instructions and one-worker limit
  agents/                         Explorer, builder and reviewer roles
.claude/                           (when Claude Code is chosen)
  settings.local.json             Local model/effort and one-worker limit
  agents/                         Explorer, builder and reviewer roles
  skills/                         Thin skills for the chosen teacher modules
CLAUDE.md                          Director entry for Claude Code (CLAUDE.local.md if the project already has its own CLAUDE.md)
.gitignore                        Merged local-harness exclusions
```

If enabled and downloaded successfully, Headroom is installed in `.harness/venv/`. The installer reports its status separately.

## Verify and start

From the project folder, run with Python 3.11+:

```text
python3 .harness/scripts/verify_installation.py
python3 .harness/scripts/git_privacy.py
```

On Windows you can use `py -3` instead of `python3`. Verification lists all expected files, including hidden folders, and reports missing or changed runtime files. Re-running the updated installer restores missing shipped files and updates recognized unchanged harness files. Customized project files are protected.

Open a **fresh chat in this project** and paste the prompt shown after installation. Providers and models are chosen in the installer or, if you decide later, in the first chat; defaults come from `.harness/model-catalog.json`. Existing project model preferences are preserved. Use one worker at a time; workers do not delegate. Ask for a fallback if a configured model is unavailable.

**Models.** The choice is recorded in `.harness/models.json`. Show or change it from the project folder:

```text
python3 .harness/scripts/configure_models.py --show
python3 .harness/scripts/configure_models.py --set --director claude=claude-opus-5-5:high --worker claude=claude-sonnet-5-5:low
python3 .harness/scripts/configure_models.py --set --director codex=gpt-6.2-sol:high --worker codex=gpt-6.1-terra:low
```

Without `--providers`, the assistants already set up stay as they are; `--providers` changes which ones are enabled. A changed choice applies only in a **new chat session**; a running session cannot switch its own model. Repository files do not switch an active model.

**Teacher modules.** Tick *Grading and feedback pipeline* or *Bordboek* in the installer (or pass `--module grading-feedback` / `--module bordboek` to `install.py <project>`). Each module adds a playbook in `.harness/modules/<module>/`; ask the Director for the work and it follows that playbook. The grading module keeps student data on your computer and has you review 25% of the class yourself. Rerun the installer to add a module later; installed modules are kept. To remove one, use `--remove-module <module>`; do not delete module folders by hand. Copy module files into your own code before adapting them.

Harness files stay local through `.gitignore`. Keep production assets copied into normal application asset paths when needed.

## Nederlands

**Modules voor leerkrachten.** Vink in de installer *Nakijk- en feedbackpijplijn* of *Bordboek* aan (of geef `--module grading-feedback` / `--module bordboek` mee aan `install.py <project>`). Elke module voegt een draaiboek toe in `.harness/modules/<module>/`; vraag de Director om het werk; die volgt dat draaiboek. De nakijkmodule houdt leerlinggegevens op je computer en laat je zelf 25% van de klas nakijken. Voer de installer opnieuw uit om later een module toe te voegen; geïnstalleerde modules blijven behouden. Een module verwijder je met `--remove-module <module>`; verwijder modulemappen niet met de hand. Kopieer modulebestanden naar je eigen code voordat je ze aanpast.

De volledige harness staat in **`.harness/`** plus **`.codex/`** (Codex) en/of **`.claude/`** (Claude Code), afhankelijk van de gekozen provider(s). Die mappen kunnen verborgen zijn. Toon verborgen bestanden in Finder met **Cmd+Shift+.**, of schakel **Verborgen items** in bij Verkenner op Windows. Daarnaast hoort `CLAUDE.md` bij Claude Code (`CLAUDE.local.md` als het project al een eigen CLAUDE.md heeft).

Voer de twee controleopdrachten hierboven uit vanuit je projectmap. Gebruik op Windows eventueel `py -3` in plaats van `python3`. Ontbreken er bestanden, voer dan de bijgewerkte installer opnieuw uit. Bestaande, aangepaste projectbestanden blijven beschermd.

Open daarna een **nieuwe chat in dit project** en plak de prompt uit de installer. Providers en modellen kies je in de installer of, als je later wilt beslissen, in de eerste chat; de standaardkeuzes komen uit `.harness/model-catalog.json`. Bestaande modelvoorkeuren blijven behouden. Gebruik hoogstens één worker tegelijk; workers delegeren niet. Vraag om een alternatief als een ingesteld model niet beschikbaar is.

**Modellen.** De keuze staat in `.harness/models.json`. Bekijk of wijzig haar vanuit de projectmap met de `configure_models.py`-opdrachten hierboven (`--show`, `--set`). Zonder `--providers` blijven de ingestelde assistenten ongewijzigd; met `--providers` wijzig je welke actief zijn. Een gewijzigde keuze geldt pas in een **nieuwe chatsessie**; een lopende sessie kan haar eigen model niet wisselen. Bestanden wijzigen het actieve model niet.
