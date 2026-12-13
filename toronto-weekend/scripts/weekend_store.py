#!/usr/bin/env python3
"""Toronto Weekend edition store, validation, and 3-layer filtering engine.

Implements the saveWeekend / getWeekend specification:
- Stores structured editions (toronto-weekend/data/weekend.json and
  toronto-weekend/data/editions/<weekendStart>.json).
- Enforces GO Transit exclusion on all items during both save and read.
- Enforces long-term construction/closure exclusion (>1 week, multi-month,
  "until <year>", "长期/数周/数月/约两周/14天/two weeks/10 days", Ontario Line)
  on travel impacts ("road_closure", "ttc") during both save and read.
- Sorts travel impacts by severity with TTC early closures always last.
"""

from __future__ import annotations

import argparse
import copy
import datetime as dt
import json
import re
import sys
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

TORONTO_TZ = ZoneInfo("America/Toronto")

SCRIPT_DIR = Path(__file__).resolve().parent
SUBPAGE_DIR = SCRIPT_DIR.parent
DATA_DIR = SUBPAGE_DIR / "data"
EDITIONS_DIR = DATA_DIR / "editions"
LATEST_DATA_PATH = DATA_DIR / "weekend.json"

IMPACT_CATEGORIES = {"road_closure", "ttc"}
ALL_CATEGORIES = {"road_closure", "ttc", "event", "deal"}

# Downtown Toronto bounding box:
# Bloor St (~43.669) south to Lake Ontario (~43.635),
# Bathurst St (~-79.411) east to Don River (~-79.352), with a tiny margin.
DOWNTOWN_BOUNDS = {
    "min_lat": 43.633,
    "max_lat": 43.673,
    "min_lng": -79.416,
    "max_lng": -79.348,
}

MONTH_MAP = {
    "jan": 1, "january": 1,
    "feb": 2, "february": 2,
    "mar": 3, "march": 3,
    "apr": 4, "april": 4,
    "may": 5,
    "jun": 6, "june": 6,
    "jul": 7, "july": 7,
    "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10,
    "nov": 11, "november": 11,
    "dec": 12, "december": 12,
}

CHINESE_NUMS = {
    "一": 1, "两": 2, "二": 2, "三": 3, "四": 4, "五": 5,
    "六": 6, "七": 7, "八": 8, "九": 9, "十": 10,
    "十一": 11, "十二": 12, "十三": 13, "十四": 14, "十五": 15,
    "十六": 16, "十七": 17, "十八": 18, "十九": 19, "二十": 20, "三十": 30,
}

ENGLISH_NUMS = {
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5,
    "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
    "eleven": 11, "twelve": 12, "thirteen": 13, "fourteen": 14, "fifteen": 15,
    "twenty": 20, "thirty": 30,
    "several": 99, "multiple": 99,
}

GO_TEXT_RE = re.compile(
    r"(?i)\bGO\s+(?:Transit|Train|Trains|Bus|Buses|Line|Lines|Station|Stations|Rail)\b"
    r"|(?<![A-Za-z])GO\s*(?:火车|列车|巴士|公交|铁路|线路|线)"
)

ONTARIO_LINE_RE = re.compile(r"(?i)ontario\s+line|安大略线")

LONG_TERM_PHRASE_RE = re.compile(
    r"(?i)(?:长期|数周|数月|数年|多年|长时间|"
    r"long[\s\-]+term|several\s+weeks|multiple\s+weeks|"
    r"several\s+months|for\s+months|for\s+years|indefinitely|ongoing\s+construction)"
)

END_YEAR_RE = re.compile(
    r"(?i)(?:(?:至|到|until|through|to|ending(?:\s+in)?)\s*"
    r"(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|"
    r"Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+)?"
    r"20\d{2}\s*(?:年(?!\s*\d{1,2}\s*月)|$|[\s，。,.;；\)）])|至明年)"
)

CHINESE_WEEKS_RE = re.compile(r"约?\s*(两|二|三|四|五|六|七|八|九|十|\d+)\s*个?(?:周(?!末|[一二三四五六日])|星期(?!天|[一二三四五六日])|礼拜(?!天|[一二三四五六日]))")
CHINESE_DAYS_RE = re.compile(
    r"(二十|三十|十[一二三四五六七八九]?|[一两二三四五六七八九]|\d+)\s*天"
)
CHINESE_MONTHS_RE = re.compile(r"(?:半|一|两|二|三|四|五|六|七|八|九|十|\d+)\s*个月")

EN_WEEKS_RE = re.compile(
    r"(?i)\b(two|three|four|five|six|seven|eight|nine|ten|several|multiple|\d+)\s+weeks?\b"
)
EN_DAYS_RE = re.compile(
    r"(?i)\b(eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty|thirty|\d+)\s+days?\b"
)
EN_MONTHS_RE = re.compile(
    r"(?i)\b(a|one|two|three|four|five|six|several|multiple|\d+)\s+months?\b"
)

CN_FULL_DATE_RANGE_RE = re.compile(
    r"(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?\s*[–—\-~至到]+\s*(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?"
)
CN_MONTH_DAY_RANGE_RE = re.compile(
    r"(\d{1,2})\s*月\s*(\d{1,2})\s*日?\s*[–—\-~至到]+\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?"
)
CN_SAME_MONTH_RANGE_RE = re.compile(
    r"(\d{1,2})\s*月\s*(\d{1,2})\s*日?\s*[–—\-~至到]+\s*(\d{1,2})\s*日"
)
EN_MONTH_DAY_RANGE_RE = re.compile(
    r"(?i)\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|"
    r"Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+"
    r"(\d{1,2})(?:,\s*(\d{4}))?\s*(?:–|—|-|to|through|until)\s*"
    r"(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|"
    r"Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+"
    r"(\d{1,2})(?:,\s*(\d{4}))?\b"
)
EN_SAME_MONTH_RANGE_RE = re.compile(
    r"(?i)\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|"
    r"Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+"
    r"(\d{1,2})\s*(?:–|—|-|to|through)\s*(\d{1,2})\b"
)
ISO_DATE_RANGE_RE = re.compile(
    r"(\d{4}-\d{2}-\d{2})\s*(?:–|—|-|~|至|到|\bto\b)\s*(\d{4}-\d{2}-\d{2})"
)

TTC_EARLY_CLOSURE_RE = re.compile(
    r"(?i)提前收车|提前关闭|提前结束运营|early\s+(?:nightly\s+)?closure|closing\s+early"
)


def _item_text(item: dict[str, Any]) -> str:
    fields = [
        item.get("title", ""),
        item.get("summary", ""),
        item.get("locationName", ""),
        item.get("time", ""),
        item.get("day", ""),
        item.get("sourceName", ""),
        item.get("subType", ""),
        item.get("startPoint", ""),
        item.get("endPoint", ""),
    ]
    return " | ".join(str(v) for v in fields if v)


def _parse_num_token(token: str) -> int:
    token = token.strip().lower()
    if token.isdigit():
        return int(token)
    if token in CHINESE_NUMS:
        return CHINESE_NUMS[token]
    if token in ENGLISH_NUMS:
        return ENGLISH_NUMS[token]
    return 0


def _span_exceeds_one_week(start: dt.date, end: dt.date) -> bool:
    if (end - start).days > 7:
        return True
    month_diff = (end.year - start.year) * 12 + (end.month - start.month)
    return month_diff >= 2


def _make_month_day_pair(
    m1: int, d1: int, m2: int, d2: int, ref_year: int, y1: int | None = None, y2: int | None = None
) -> tuple[dt.date, dt.date] | None:
    try:
        year1 = y1 if y1 else ref_year
        year2 = y2 if y2 else year1
        if y2 is None and m2 < m1:
            year2 = year1 + 1
        return dt.date(year1, m1, d1), dt.date(year2, m2, d2)
    except ValueError:
        return None


def is_go_transit_item(item: dict[str, Any]) -> bool:
    """Exclude any GO Transit / GO train item at collection, save, and display."""
    if not isinstance(item, dict):
        return True
    category = str(item.get("category", "")).strip().lower()
    sub_type = str(item.get("subType", "")).strip().lower()
    if category in {"go", "go_transit", "go_train", "go_bus"} or category.startswith("go_"):
        return True
    if sub_type in {"go", "go_transit", "go_train"} or sub_type.startswith("go_"):
        return True
    return bool(GO_TEXT_RE.search(_item_text(item)))


def is_long_term_item(item: dict[str, Any], reference_year: int = 2026) -> bool:
    """Return True if a travel impact item represents long-term construction/closure.

    Applies ONLY to travel impact categories ("road_closure", "ttc").
    """
    if not isinstance(item, dict):
        return False
    category = str(item.get("category", "")).strip().lower()
    if category not in IMPACT_CATEGORIES:
        return False

    text = _item_text(item)
    if ONTARIO_LINE_RE.search(text):
        return True
    if LONG_TERM_PHRASE_RE.search(text):
        return True
    if END_YEAR_RE.search(text):
        return True

    # Structured dateRangeStart / dateRangeEnd
    drs = item.get("dateRangeStart")
    dre = item.get("dateRangeEnd")
    if drs and dre:
        try:
            start_d = dt.date.fromisoformat(str(drs)[:10])
            end_d = dt.date.fromisoformat(str(dre)[:10])
            if _span_exceeds_one_week(start_d, end_d):
                return True
        except ValueError:
            pass

    # Explicit duration phrasing (> 1 week, even if nightly)
    for m in CHINESE_WEEKS_RE.finditer(text):
        if _parse_num_token(m.group(1)) >= 2:
            return True
    for m in CHINESE_DAYS_RE.finditer(text):
        if _parse_num_token(m.group(1)) > 7:
            return True
    if CHINESE_MONTHS_RE.search(text):
        return True

    for m in EN_WEEKS_RE.finditer(text):
        if _parse_num_token(m.group(1)) >= 2:
            return True
    for m in EN_DAYS_RE.finditer(text):
        if _parse_num_token(m.group(1)) > 7:
            return True
    if EN_MONTHS_RE.search(text):
        return True

    # Inline date ranges
    for m in ISO_DATE_RANGE_RE.finditer(text):
        try:
            s = dt.date.fromisoformat(m.group(1))
            e = dt.date.fromisoformat(m.group(2))
            if _span_exceeds_one_week(s, e):
                return True
        except ValueError:
            pass

    for m in CN_FULL_DATE_RANGE_RE.finditer(text):
        try:
            s = dt.date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
            e = dt.date(int(m.group(4)), int(m.group(5)), int(m.group(6)))
            if _span_exceeds_one_week(s, e):
                return True
        except ValueError:
            pass

    for m in CN_MONTH_DAY_RANGE_RE.finditer(text):
        pair = _make_month_day_pair(
            int(m.group(1)), int(m.group(2)), int(m.group(3)), int(m.group(4)), reference_year
        )
        if pair and _span_exceeds_one_week(*pair):
            return True

    for m in CN_SAME_MONTH_RANGE_RE.finditer(text):
        if int(m.group(3)) - int(m.group(2)) > 7:
            return True

    for m in EN_MONTH_DAY_RANGE_RE.finditer(text):
        m1_key = m.group(1).lower().rstrip(".")
        m2_key = m.group(4).lower().rstrip(".")
        m1 = MONTH_MAP.get(m1_key)
        m2 = MONTH_MAP.get(m2_key)
        if m1 and m2:
            y1 = int(m.group(3)) if m.group(3) else None
            y2 = int(m.group(6)) if m.group(6) else None
            pair = _make_month_day_pair(
                m1, int(m.group(2)), m2, int(m.group(5)), reference_year, y1, y2
            )
            if pair and _span_exceeds_one_week(*pair):
                return True

    for m in EN_SAME_MONTH_RANGE_RE.finditer(text):
        if int(m.group(3)) - int(m.group(2)) > 7:
            return True

    return False


def is_ttc_early_closure(item: dict[str, Any]) -> bool:
    """Return True when a TTC item is an early subway closure (must sort last)."""
    if str(item.get("category", "")).strip().lower() != "ttc":
        return False
    if item.get("isEarlyClosure") is True:
        return True
    if str(item.get("subType", "")).strip().lower() == "ttc_early_closure":
        return True
    return bool(TTC_EARLY_CLOSURE_RE.search(_item_text(item)))


def sort_impacts(impacts: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Sort impacts by severity descending, keeping TTC early closures always last."""
    indexed = list(enumerate(impacts))
    indexed.sort(
        key=lambda pair: (
            1 if is_ttc_early_closure(pair[1]) else 0,
            0 if str(pair[1].get("severity", "")).lower() == "major" else 1,
            0 if str(pair[1].get("category", "")).lower() == "road_closure" else 1,
            pair[0],
        )
    )
    return [pair[1] for pair in indexed]


def is_within_downtown_bounds(lat: float, lng: float) -> bool:
    return (
        DOWNTOWN_BOUNDS["min_lat"] <= lat <= DOWNTOWN_BOUNDS["max_lat"]
        and DOWNTOWN_BOUNDS["min_lng"] <= lng <= DOWNTOWN_BOUNDS["max_lng"]
    )


def _validate_map_geometry(item: dict[str, Any]) -> list[str]:
    warnings: list[str] = []
    geom = item.get("mapGeometry")
    if not geom:
        return warnings
    pin = geom.get("pin")
    if not (isinstance(pin, list) and len(pin) == 2 and all(isinstance(n, (int, float)) for n in pin)):
        raise ValueError(f"Item '{item.get('id')}' has malformed mapGeometry.pin")
    if str(item.get("category", "")).lower() in IMPACT_CATEGORIES:
        if not is_within_downtown_bounds(float(pin[0]), float(pin[1])):
            warnings.append(
                f"Impact '{item.get('id')}' pin {pin} lies outside Downtown Toronto bounds"
            )
    return warnings


def compute_verdict(
    impacts: list[dict[str, Any]],
    events: list[dict[str, Any]],
    deals: list[dict[str, Any]],
    explicit_verdict: dict[str, Any] | None = None,
) -> dict[str, Any]:
    major_impacts = [x for x in impacts if str(x.get("severity", "")).lower() == "major"]
    if major_impacts:
        top = major_impacts[0]
        tone = "alert"
        headline = "Check Travel Impacts First"
        default_highlight = f"Top impact: {top['title']} ({top['time']})"
    elif impacts:
        top = impacts[0]
        tone = "caution"
        headline = "Minor Downtown Adjustments"
        default_highlight = f"Top impact: {top['title']} ({top['time']})"
    else:
        tone = "calm"
        headline = "Clear Sailing Downtown"
        default_highlight = "No temporary Downtown road closures or short-term TTC disruptions reported."

    verdict = {
        "tone": tone,
        "headline": headline,
        "highlight": default_highlight,
        "counts": {
            "events": len(events),
            "impacts": len(impacts),
            "deals": len(deals),
        },
    }
    if isinstance(explicit_verdict, dict):
        if explicit_verdict.get("highlight"):
            verdict["highlight"] = str(explicit_verdict["highlight"]).strip()
        if explicit_verdict.get("headline"):
            verdict["headline"] = str(explicit_verdict["headline"]).strip()
        if explicit_verdict.get("tone") in {"alert", "caution", "calm"}:
            verdict["tone"] = explicit_verdict["tone"]
    return verdict


def _extract_raw_items(payload: dict[str, Any]) -> list[dict[str, Any]]:
    if isinstance(payload.get("items"), list):
        return copy.deepcopy(payload["items"])
    combined: list[dict[str, Any]] = []
    for key in ("impacts", "events", "deals"):
        bucket = payload.get(key)
        if isinstance(bucket, list):
            combined.extend(copy.deepcopy(bucket))
    return combined


def _reference_year(payload: dict[str, Any]) -> int:
    ws = str(payload.get("weekendStart", ""))
    if len(ws) >= 4 and ws[:4].isdigit():
        return int(ws[:4])
    return dt.datetime.now(TORONTO_TZ).year


def filter_and_prepare_edition(
    payload: dict[str, Any], *, strict_save: bool = False
) -> tuple[dict[str, Any], list[dict[str, str]], list[str]]:
    """Shared filter + normalizer used by both saveWeekend and getWeekend."""
    ref_year = _reference_year(payload)
    raw_items = _extract_raw_items(payload)

    excluded: list[dict[str, str]] = []
    warnings: list[str] = []
    impacts: list[dict[str, Any]] = []
    events: list[dict[str, Any]] = []
    deals: list[dict[str, Any]] = []

    for idx, item in enumerate(raw_items):
        if not isinstance(item, dict):
            continue
        item_id = str(item.get("id") or f"item-{idx + 1}")
        cat = str(item.get("category", "")).strip().lower()

        if is_go_transit_item(item):
            excluded.append({"id": item_id, "title": str(item.get("title", "")), "reason": "go_transit"})
            continue

        if cat not in ALL_CATEGORIES:
            excluded.append({"id": item_id, "title": str(item.get("title", "")), "reason": f"unknown_category:{cat}"})
            continue

        if is_long_term_item(item, reference_year=ref_year):
            excluded.append({"id": item_id, "title": str(item.get("title", "")), "reason": "long_term"})
            continue

        if strict_save:
            for req in ("title", "day", "summary", "sourceName", "sourceUrl"):
                if not str(item.get(req, "")).strip():
                    raise ValueError(f"Item '{item_id}' missing required field '{req}'")
            if cat in IMPACT_CATEGORIES:
                if not str(item.get("startPoint", "")).strip() or not str(item.get("endPoint", "")).strip():
                    warnings.append(
                        f"Impact '{item_id}' should specify both startPoint and endPoint for accurate mapping"
                    )
            warnings.extend(_validate_map_geometry(item))

        normalized = copy.deepcopy(item)
        normalized["id"] = item_id
        normalized["category"] = cat

        if cat in IMPACT_CATEGORIES:
            if is_ttc_early_closure(normalized):
                normalized["isEarlyClosure"] = True
            impacts.append(normalized)
        elif cat == "event":
            events.append(normalized)
        elif cat == "deal":
            deals.append(normalized)

    impacts = sort_impacts(impacts)

    edition = {
        "schemaVersion": 2,
        "slug": "duo-lun-duo-zhou-mo-huo-dong",
        "id": str(payload.get("id") or payload.get("weekendStart") or ""),
        "weekendStart": str(payload.get("weekendStart", "")),
        "weekendEnd": str(payload.get("weekendEnd", "")),
        "dateLabel": str(payload.get("dateLabel", "")),
        "shortDateLabel": str(payload.get("shortDateLabel", "")),
        "updatedAt": str(payload.get("updatedAt") or dt.datetime.now(TORONTO_TZ).isoformat(timespec="seconds")),
        "refreshStatus": str(payload.get("refreshStatus") or "ready"),
        "refreshSchedule": "Refreshed Fridays 4:00 PM (America/Toronto)",
        "refreshWebhookUrl": str(payload.get("refreshWebhookUrl") or ""),
        "verdict": compute_verdict(impacts, events, deals, payload.get("verdict")),
        "impacts": impacts,
        "events": events,
        "deals": deals,
    }
    return edition, excluded, warnings


def save_weekend(
    payload: dict[str, Any],
    latest_path: Path = LATEST_DATA_PATH,
    editions_dir: Path = EDITIONS_DIR,
) -> dict[str, Any]:
    """Implements saveWeekend: validate, filter GO & long-term, sort, and persist."""
    for req in ("weekendStart", "weekendEnd", "dateLabel", "shortDateLabel"):
        if not str(payload.get(req, "")).strip():
            raise ValueError(f"Edition payload missing required field '{req}'")

    edition, excluded, warnings = filter_and_prepare_edition(payload, strict_save=True)
    if not edition["id"]:
        edition["id"] = edition["weekendStart"]

    latest_path.parent.mkdir(parents=True, exist_ok=True)
    editions_dir.mkdir(parents=True, exist_ok=True)

    archive_path = editions_dir / f"{edition['weekendStart']}.json"
    serialized = json.dumps(edition, ensure_ascii=False, indent=2) + "\n"
    latest_path.write_text(serialized, encoding="utf-8")
    archive_path.write_text(serialized, encoding="utf-8")

    return {
        "saved": str(latest_path),
        "archived": str(archive_path),
        "editionId": edition["id"],
        "counts": edition["verdict"]["counts"],
        "excluded": excluded,
        "warnings": warnings,
    }


def get_weekend(latest_path: Path = LATEST_DATA_PATH) -> dict[str, Any]:
    """Implements getWeekend: load latest edition and re-apply GO & long-term filters."""
    if not latest_path.exists():
        raise FileNotFoundError(f"Weekend edition store not found at {latest_path}")
    raw = json.loads(latest_path.read_text(encoding="utf-8"))
    edition, _, _ = filter_and_prepare_edition(raw, strict_save=False)
    return edition


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Manage Toronto Weekend edition storage")
    sub = parser.add_subparsers(dest="command", required=True)

    save_p = sub.add_parser("save", help="Filter and save a weekend edition JSON payload")
    save_p.add_argument("--input", default="-", help="Path to JSON payload, or '-' for stdin")
    save_p.add_argument("--out", default=str(LATEST_DATA_PATH), help="Target latest JSON path")
    save_p.add_argument("--editions-dir", default=str(EDITIONS_DIR), help="Target archive dir")

    get_p = sub.add_parser("get", help="Load and filter latest weekend edition")
    get_p.add_argument("--path", default=str(LATEST_DATA_PATH), help="Source latest JSON path")

    args = parser.parse_args(argv)
    if args.command == "save":
        raw_text = (
            sys.stdin.read()
            if args.input == "-"
            else Path(args.input).read_text(encoding="utf-8")
        )
        payload = json.loads(raw_text)
        report = save_weekend(payload, Path(args.out), Path(args.editions_dir))
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0

    if args.command == "get":
        edition = get_weekend(Path(args.path))
        print(json.dumps(edition, ensure_ascii=False, indent=2))
        return 0

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
