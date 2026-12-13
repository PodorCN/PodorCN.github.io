# toronto-weekend/ — Weekly Update Runbook

This directory powers `/toronto-weekend/` and `/toronto-weekend/widget.html` — an **English-only** weekend briefing for Toronto. Read this file together with `toronto-weekend/DATA_COLLECTION.md` and `toronto-weekend/data-collection/weekend.template.json` before running any update.

## Cadence & Language

- **Schedule**: Refresh weekly every **Friday at 16:00 (4:00 PM) `America/Toronto`**, covering the upcoming **Saturday and Sunday**.
- **Language**: All generated copy (`dateLabel`, `shortDateLabel`, `verdict`, `title`, `day`, `time`, `locationName`, `summary`, `offerTag`, `sourceName`) MUST be **clean, idiomatic English**. Zero Chinese text may appear in the rendered edition.

## Strict Content & Filtering Rules

Every weekend edition answers three questions using primary sources verified for the exact Saturday and Sunday dates:

### 1. Major Events (`category: "event"`, Citywide)
- **Scope**: Citywide — parades, marathons/races, large street/civic/holiday festivals, and major arena or stadium events (Rogers Centre, Scotiabank Arena, BMO Field, Budweiser Stage) causing road closures, crowd control, or major attendance.
- **Exclude**: Small community events, ordinary sports games, and minor concerts without road closures or crowd-control impacts.
- **Required fields**: Concise English `title`, `day` (`Sat & Sun` | `Sat Only` | `Sun Only`), `time`, exact venue name & street address in `locationName`, 1–2 sentence `summary`, `sourceName`, `sourceUrl`, and `mapGeometry`:
  - Point marker: `{"type": "point", "pin": [lat, lng]}`
  - If coordinates cannot be resolved with certainty, set `"mapGeometry": null` — never guess coordinates.

### 2. Travel Impacts (`category: "road_closure"` or `"ttc"`, Downtown & Temporary ONLY)
- **Geographic boundary (Downtown only)**: Strictly **Bloor St south to Lake Ontario, Bathurst St east to the Don River** (including Union Station). Exclude everything outside this box.
  - Long corridors (Gardiner Expressway, DVP, Lake Shore Blvd) qualify **only** when a Downtown segment is affected and a Downtown cross street is explicitly named.
- **Allowed categories**: Strictly `"road_closure"` and `"ttc"`.
- **Zero GO Transit / GO train**: Strictly **exclude** any GO Transit, GO train, GO bus, GO station, or GO rail items.
- **Temporary changes only (Zero long-term construction)**: Strictly **exclude**:
  - Date spans longer than 7 days (e.g., `Nov 22 – Dec 19`).
  - Spans across 2+ calendar months or stating an end year (`until 2027`, `through 2027`).
  - Long-term wording (`long-term`, `several weeks`, `several months`, `ongoing construction`, `for months`, `for years`, `indefinitely`).
  - Total duration > 1 week (`two weeks`, `10 days`, `14 days`) even if reopened each morning.
  - **All Ontario Line closures** (e.g., Queen St closed between Bay St and Victoria St).
  - *Exception*: Weekend-only temporary closures or weekend subway/streetcar adjustments are kept even if tied to a larger project.
- **Required mapping & schema fields**:
  - `severity`: `"major"` or `"moderate"`
  - `subType`: `"road_full"` | `"road_lane"` | `"ttc_subway"` | `"ttc_diversion"` | `"ttc_early_closure"`
  - `startPoint` and `endPoint` (explicit cross streets or TTC stations), plus `dateRangeStart` and `dateRangeEnd` (`YYYY-MM-DD`)
  - Set `"isEarlyClosure": true` on TTC early closures (`weekend_store.py` enforces sorting them last)
  - `mapGeometry`: `{"type": "polyline", "segments": [[[lat, lng], ...]], "pin": [lat, lng]}` for line closures/diversions (TTC subway closures must trace intermediate stations; ramp/point closures may omit `segments` and use `"type": "point"`)

### 3. Downtown Deals (`category: "deal"`)
- **Verification required**: Verify directly on official merchant websites, brand Canada promo pages, or CF Toronto Eaton Centre Offers & Events pages that the offer is active **this Saturday and/or Sunday** at **Downtown Toronto stores**.
- **Required fields**: Short uppercase `offerTag` (e.g., `BUY 2 GET 4`, `55% OFF`, `BOGO`, `FREE TOTE`), `title`, `day`, `time`, Downtown store `locationName`, concise `summary` with valid dates & exclusions, official `sourceName`, and verified `sourceUrl`.
- Never invent offers or cite unverified social media rumors. If no verified Downtown weekend deals exist, omit deal items cleanly (`deals` will save as `[]`).

## Save, Test & Publish Procedure

1. Sync `main` cleanly:
   ```bash
   git checkout main && git pull --rebase origin main
   ```
2. Determine upcoming Saturday (`YYYY-MM-DD`) and Sunday in `America/Toronto`, research primary sources (City of Toronto road restrictions/events, TTC Service Advisories, official festival/venue calendars, CF Toronto Eaton Centre / brand official deal pages), and write the English JSON payload following `toronto-weekend/data-collection/weekend.template.json` to `/tmp/toronto-weekend-edition.json`.
   - Do **not** edit `toronto-weekend/data/weekend.json` directly.
3. Persist through the 3-layer filter & validation pipeline:
   ```bash
   python3 toronto-weekend/scripts/weekend_store.py save --input /tmp/toronto-weekend-edition.json
   ```
   Check the JSON report printed to stdout:
   - Confirm `counts` matches expectations (`events`, `impacts`, `deals`).
   - Review `excluded` — ensure no legitimate weekend item was mistakenly dropped by a regex.
   - Fix any items flagged in `warnings` (outside-Downtown pins or missing `startPoint`/`endPoint`) and re-run `save` if needed.
4. Run both test suites (both must pass):
   ```bash
   python3 -m unittest discover -s toronto-weekend/scripts -p "test_*.py" -v
   node toronto-weekend/scripts/test_filters_parity.cjs
   ```
5. Clean temporary files and commit/push only the data outputs:
   ```bash
   rm -f /tmp/toronto-weekend-edition.json
   rm -rf toronto-weekend/scripts/__pycache__
   git status -s
   git add toronto-weekend/data/weekend.json toronto-weekend/data/editions/
   git commit -m "toronto-weekend: update edition for YYYY-MM-DD"
   git push origin main
   ```

## What NOT to Do

- Do **not** recreate or edit `toronto-weekend/data/events.md` or `events.template.md`.
- Do **not** run weather-only refreshes — `/toronto-weekend/` has no weather module.
- Do **not** hand-edit `toronto-weekend/data/weekend.json`; always go through `weekend_store.py save`.
- Do **not** write Chinese copy in the output edition JSON.
- Do **not** include GO Transit items, Ontario Line closures, or long-term construction (>7 days / multi-month / year-end / two weeks / 10 days).
- Do **not** fabricate Downtown deals or guess `mapGeometry` coordinates when location cannot be verified.
- Do **not** leave `/tmp/` JSON files inside the repo or commit `__pycache__/`.
