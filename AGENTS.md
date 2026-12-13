# PodorCN.github.io — Agent Context

Static GitHub Pages site (`PodorCN.github.io`) built with plain HTML, CSS, vanilla JavaScript, and Python 3 standard-library data tools. There is no build step, bundler, or `pip` dependency install.

## Area Routing Table

| Directory | Purpose | Read Before Updating | Update Mechanism |
| --- | --- | --- | --- |
| `daily-scoop/` | Toronto regular gas prices & RedFlagDeals hot deals | `daily-scoop/DATA_COLLECTION.md`, `data-collection/README.md` | `python3 data-collection/collect_gas.py --fetch` & `collect_rfd.py` |
| `toronto-weekend/` | English weekly Toronto Weekend briefing (road closures, TTC, major citywide events, Downtown deals) | **`toronto-weekend/AGENTS.md`**, `toronto-weekend/DATA_COLLECTION.md` | Research primary sources -> JSON payload in `/tmp/` -> `toronto-weekend/scripts/weekend_store.py save` |
| `/` (root) | Personal homepage (`index.html`, `styles.css`, `script.js`, `assets/`) | Inspect files directly | Manual edits only |

## Breaking Changes in `toronto-weekend/`

The `/toronto-weekend/` section was rebuilt in December 2026 as an **English-only** Elevated Sage-Paper broadsheet backed by structured JSON.

- **OBSOLETE & REMOVED**: `toronto-weekend/data/events.md`, `toronto-weekend/data-collection/events.template.md`, and weather-only refreshes no longer exist.
- **Do NOT recreate `events.md`** and **do NOT run weather-only refreshes** for `toronto-weekend/`.
- Retire any legacy cron jobs, skills, or memory entries that reference `events.md`, `update activities+weather`, or `refresh weather only`.
- Always follow `toronto-weekend/AGENTS.md` for weekly `toronto-weekend/` updates.

## Git & Repository Hygiene

1. **Sync `main` first**: Run `git checkout main && git pull --rebase origin main` before collecting data or committing updates.
2. **Keep staging artifacts out of git**: Write temporary edition JSON payloads to `/tmp/` (never inside the repo), and remove `/tmp/*.json` plus any `__pycache__/` directories (for example `toronto-weekend/scripts/__pycache__`) before committing.
3. **Always run tests before committing**:
   - After `toronto-weekend/` updates:
     - `python3 -m unittest discover -s toronto-weekend/scripts -p "test_*.py" -v`
     - `node toronto-weekend/scripts/test_filters_parity.cjs`
   - After `daily-scoop/` gas changes:
     - `python3 -m unittest discover -s data-collection -p "test_*.py" -v`
4. **Commit scope**: Only stage and commit the intended data files (e.g., `toronto-weekend/data/weekend.json` and `toronto-weekend/data/editions/<YYYY-MM-DD>.json`), never unrelated edits.
