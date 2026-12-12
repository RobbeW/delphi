# Optional teacher modules

The installer can add optional modules to a project. Each module is a folder under `.harness/modules/` with a `README.md` (what it is and when to use it) and a `SKILL.md` (the step-by-step playbook the Director follows). Claude Code also receives a thin skill in `.claude/skills/<module>/SKILL.md` that points to the same playbook; Codex finds it through the `AGENTS.md` index.

| Module | Folder | Use it for |
| --- | --- | --- |
| Grading and feedback pipeline | `grading-feedback/` | Building a local-first grading and feedback workflow: privacy audit, local scoring, a teacher-reviewed sample of 25% of the class, and a pseudonymized feedback exchange. |
| Bordboek | `bordboek/` | Building a digital-schoolboard book (`teacher.html`) from a teacher's own syllabus: page viewer, ink per class, explicit saving and backups. |

Only installed modules are present. To add a module later, rerun the installer and tick it; installed modules are kept on every reinstall. To remove one, run the installer from the terminal with `--remove-module <module>` (for example `python install.py <project> --remove-module bordboek`): unchanged module files move to `.harness/backups/`, and files you changed stay where they are. Deleting the folders by hand makes the installation check fail and the next reinstall restores them.

Do not edit files inside `.harness/modules/`. Copy what you want to adapt into the project's own code and change the copy; the installer verifies the module files and will not overwrite changes.

Module playbooks never override `AGENTS.md`, `.harness/DIRECTOR.md`, the guardrails or the user's current instructions. They add domain rules for one kind of work.
