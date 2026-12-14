# Toronto Weekend

> Weekly English edition published every Friday at `4:00 PM (America/Toronto)` for Saturday & Sunday.

Answers three practical questions for the weekend:
1. **What major events are happening across Toronto?** (Citywide)
2. **Will Downtown travel be affected?** (Downtown-only, temporary road closures & TTC only—zero GO Transit, zero long-term construction)
3. **What verified deals are running in Downtown Toronto?** (Merchant-verified weekend promotions)

## Files & Architecture

- [`index.html`](index.html), [`styles.css`](styles.css), [`script.js`](script.js) — Elevated Sage-Paper broadsheet (`Newsreader` + `Plus Jakarta Sans` + `JetBrains Mono`), MapLibre GL + OpenFreeMap Positron vector map with static SVG fallback, pixel-space pin decluttering, and bidirectional pin/row linking.
- [`widget.html`](widget.html) — Standalone large widget preview showing top travel impacts, 1 verified Downtown deal, and major events without title truncation.
- [`filters.js`](filters.js) — Browser & Node filtering/sorting/pin-staggering module matching the Python store rules.
- [`scripts/weekend_store.py`](scripts/weekend_store.py) — Implements `saveWeekend` and `getWeekend` validation, 3-layer GO/long-term filtering, and edition archiving.
- [`data/weekend.json`](data/weekend.json) — Current active edition; [`data/editions/`](data/editions/) holds archived editions.
- [`DATA_COLLECTION.md`](DATA_COLLECTION.md) — Weekly Friday research and verification protocol.

## Common Commands

```bash
# Save a newly researched English edition (enforces GO + long-term filters & sorting)
python3 toronto-weekend/scripts/weekend_store.py save --input /path/to/edition.json

# Read sanitized current edition
python3 toronto-weekend/scripts/weekend_store.py get

# Run unit & JS parity tests
python3 -m unittest discover -s toronto-weekend/scripts -p "test_*.py" -v
node toronto-weekend/scripts/test_filters_parity.cjs

# Local preview (from repo root)
python3 -m http.server 8000
# Visit /toronto-weekend/ (append ?staticMap=1 to test static SVG fallback) or /toronto-weekend/widget.html
```