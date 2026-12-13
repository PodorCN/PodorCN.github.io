# Toronto Weekend — Data Collection & Refresh Specification

This specification governs the weekly Friday `4:00 PM (America/Toronto)` scheduled refresh (`toronto-weekend-refresh`) and manual refreshes for `/toronto-weekend/`.

## 1. Purpose & Cadence

Each week, produce an **English** Saturday + Sunday briefing and persist it via `scripts/weekend_store.py save` to `data/weekend.json` and `data/editions/<YYYY-MM-DD>.json`.

Every edition answers three questions:
1. **What major events are happening in Toronto this weekend?** (Citywide)
2. **Will travel in Downtown Toronto be affected?** (Downtown only, temporary changes only)
3. **What verified weekend deals are running in Downtown Toronto?**

## 2. Editorial & Filtering Rules

### 2.1 Major Events (`category: "event"`, Citywide)
- Parades, marathons/races, street festivals, large outdoor civic/holiday festivals, and major arena/stadium events (Rogers Centre, Scotiabank Arena, BMO Field, Budweiser Stage) that cause road closures, crowd control, or massive attendance.
- **Exclude** small community events, ordinary sports games, or minor concerts without surrounding closures.
- **Required fields**: concise English `title`, `day` (`Sat & Sun`, `Sat Only`, `Sun Only`), `time`, exact venue name & street address (`locationName`), 1–2 sentence `summary`, `sourceName`, `sourceUrl`, and `mapGeometry.pin` (if coordinates cannot be resolved cleanly, set `mapGeometry: null`—do not guess).

### 2.2 Travel Impacts (`category: "road_closure"` | `"ttc"`, Downtown & Temporary Only)
- **Geographic boundary (Downtown)**: strictly **Bloor St south to Lake Ontario, Bathurst St east to the Don River** (including Union Station). Exclude everything outside this box. For long corridors (Gardiner, DVP, Lake Shore), include only when a Downtown segment is affected and a Downtown cross street is explicitly named.
- **Allowed categories**: strictly `road_closure` and `ttc`.
- **Zero GO Transit / GO train**: any item whose category is GO or whose text mentions `GO Transit` or `GO train` is excluded across collect, save, and display layers.
- **Temporary changes only (exclude all long-term construction)**:
  - Date spans longer than 7 days (e.g., `Nov 22 – Dec 19` or `11月22日–12月19日`).
  - Spans across 2+ calendar months or states an end year (e.g., `through 2027`, `until 2027`, `封闭至 2027 年`).
  - Long-term phrasing (`long-term`, `several weeks`, `several months`, `ongoing construction`, `长期`, `数周`, `数月`).
  - Total duration > 1 week (`two weeks`, `10 days`, `14 days`, `约两周`, `两周`, `14天`, `十天`) even if reopened each morning.
  - Any **Ontario Line** (`安大略线`) closure (e.g., Queen St closed between Bay and Victoria) is strictly excluded.
  - Weekend-only temporary closures or subway/streetcar adjustments are kept even if related to a larger project.
- **Mapping precision**: specify `startPoint` and `endPoint` cross streets/stations plus `mapGeometry.segments` and midpoint `pin` (ramp/point impacts omit `segments`). TTC subway closures must trace the full segment through intermediate stations; surface diversions trace the diverted route.
- **Ordering**: sort by severity descending (`major` before `moderate`), with **TTC early closures (`isEarlyClosure: true`) always sorted last**.

### 2.3 Downtown Deals (`category: "deal"`)
- Verify promotions directly on official merchant or mall pages (e.g., CF Toronto Eaton Centre offers/events, brand Canada promos) valid on **this Saturday and/or Sunday** at Downtown locations.
- State `offerTag` (short callout such as `BUY 2 GET 4`, `55% OFF`, `FREE TOTE`), valid hours, store location, and key terms with official `sourceUrl`.
- Never fabricate deals or include unverified rumors; if no verified deals are found, save `deals: []`.

## 3. Primary Sources

1. **Road closures**: City of Toronto official notices/road restrictions, Metrolinx non-GO Downtown road notices, verified 416 Traffic / local advisories.
2. **TTC**: Official TTC Service Advisories & News (`ttc.ca`).
3. **Major events**: City of Toronto, official festival sites, major venue calendars.
4. **Deals**: Official brand Canada promo pages, CF Toronto Eaton Centre Offers & Events pages.

## 4. Save & Verify

Assemble the English JSON payload matching [`data-collection/weekend.template.json`](data-collection/weekend.template.json) and save through the 3-layer validation pipeline:

```bash
python3 toronto-weekend/scripts/weekend_store.py save --input /path/to/edition.json
```

Run both test suites before committing:

```bash
python3 -m unittest discover -s toronto-weekend/scripts -p "test_*.py" -v
node toronto-weekend/scripts/test_filters_parity.cjs
```