#!/usr/bin/env python3
"""
Collect RFD hot deals into daily-scoop/data/rfd-deals.json.

This script is meant to be run by a cron job. It only uses the Python standard
library, so no pip install is required.

It will:
  1. Request RedFlagDeals Hot Deals via the `/api/topics` JSON API with the approved category filter.
  2. Skip sponsored/sticky banners and YMMV-labelled offers.
  3. Apply filters:
     - exclude title keywords: home depot, tv/television/oled, ymmv, beer
     - exclude dealer keyword: beer
     - exclude movies (bluray/dvd/4K UHD releases) — games are kept
     - exclude K-Cup / Keurig coffee pods
     - exclude deals that name a non-Ontario address
     - gift card / giftcard => heat +50
  4. Sort by heat, keep top 12, write daily-scoop/data/rfd-deals.json.
"""

import gzip
import json
import os
import re
import sys
import urllib.parse
import urllib.request

# Approved RFD categories only (11 categories).
ALLOWED_CATEGORY_IDS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 53]
API_URL = "https://forums.redflagdeals.com/api/topics"
API_PAGES = 3
API_PER_PAGE = 40
MAX_AGE_DAYS = 7

EXCLUDED_TITLE_PATTERNS = [
    re.compile(r"home\s+depot", re.I),
    re.compile(r"\b(?:tv|televisions?|oled)\b", re.I),
    re.compile(r"\bymmv\b", re.I),
    re.compile(r"\bbeer\b", re.I),
    # Movies: physical media, movie/film box sets, 4K UHD disc releases.
    # Deliberately does NOT match games (Steam / Nintendo / console titles stay).
    re.compile(r"\bblu[\s-]?ray\b", re.I),
    re.compile(r"\bdvd\b", re.I),
    re.compile(r"\b(?:movie|film)\s+collection\b", re.I),
    re.compile(r"\b(?:criterion|arrow video|shout factory)\b", re.I),
    re.compile(r"\b4k\s+uhd\b(?=[^|]{0,40}?\b(?:movie|film|collection|disc|blu|dvd)\b)", re.I),
    re.compile(r"\b(?:movie|film)\b[^|]{0,30}?\b4k\s+uhd\b", re.I),
    # K-Cup / Keurig coffee pods.
    re.compile(r"\bk[\s-]?cups?\b", re.I),
    re.compile(r"\bkeurig\b", re.I),
    re.compile(r"\bcoffee\s+pods?\b", re.I),
]
EXCLUDED_DEALER_PATTERNS = [
    re.compile(r"\bbeer\b", re.I),
]

# RFD prefixes a location as "[City, ON]" / "[Winnipeg, MB]". Ontario (ON) is kept;
# every other two-letter province/state code is a non-Ontario address.
_LOCATION_TAG_RE = re.compile(r"\[\s*([^\[\]]{2,40}?)\s*\]")
_PROVINCE_CODE_RE = re.compile(r"^[A-Z]{2}$")
_ONTARIO_CODE = "ON"


def is_excluded(title, dealer):
    title = title or ""
    dealer = dealer or ""
    return any(p.search(title) for p in EXCLUDED_TITLE_PATTERNS) or any(
        p.search(dealer) for p in EXCLUDED_DEALER_PATTERNS
    )


def is_non_ontario(title):
    """True when the title names a location outside Ontario.

    RFD tags a local deal with a leading "[City, ON]" prefix. A two-letter code
    that is not ON is a hard signal the deal is addressed to another province or
    state. Titles with no location tag (national online-only deals) are kept.
    """
    for raw in _LOCATION_TAG_RE.findall(title or ""):
        parts = [p.strip() for p in raw.split(",")]
        if not parts:
            continue
        code = parts[-1].upper()
        if _PROVINCE_CODE_RE.match(code) and code != _ONTARIO_CODE:
            return True
    return False



def clean_title(value):
    s = re.sub(r"[|]+", " - ", value or "")
    s = re.sub(r"\s+", " ", s).strip(" -")
    return s


def extract_discount(title):
    patterns = [
        re.compile(r"(?:save\s+)?\d{1,3}\s*%\s*(?:off|sitewide)?", re.I),
        re.compile(r"\b(bogo(?:\s+for\s+\$\d+(?:\.\d+)?)?|free)\b", re.I),
        re.compile(r"\$\s?\d+(?:[.,]\d+)?(?:\s*(?:off|was\.?|was\s*\$?\s?\d+(?:[.,]\d+)?))?", re.I),
        re.compile(r"\d+\s*(?:scene\s*points|miles|points|air\s*miles)", re.I),
    ]
    for pattern in patterns:
        m = pattern.search(title)
        if m:
            return m.group(0).strip()
    return ""


def normalize_deal(title, dealer):
    raw = clean_title(title)
    brand = (dealer or "").strip()
    discount = extract_discount(raw)

    item = raw
    if discount:
        item = item.replace(discount, " ", 1)

    if brand:
        if item.lower().startswith(brand.lower()):
            item = item[len(brand):]
        item = re.sub(
            r"\s*[:|\-\u2013\u2014]+\s*" + re.escape(brand) + r"\b",
            "",
            item,
            flags=re.I,
        )

    # Turn parenthetical notes into plain text and clean separators.
    item = re.sub(r"\s*\(([^)]*)\)", r" \1", item)
    item = re.sub(r"^\s*[,;:]+", "", item)
    item = re.sub(r"\s+-\s+", " - ", item)
    item = re.sub(r"\s*[\u2013\u2014|]\s*", " - ", item)
    item = re.sub(r"\s*:\s*", " - ", item)
    item = re.sub(r"\s+", " ", item).strip(" -")
    return brand, discount, item


def fetch_json(url):
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                      "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept": "application/json",
        "Accept-Encoding": "gzip",
    }
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = resp.read()
        if resp.headers.get("Content-Encoding") == "gzip":
            data = gzip.decompress(data)
        return json.loads(data.decode("utf-8", "replace"))


def fetch_cards():
    """Fetch recent Hot Deals cards from RFD's JSON topics API."""
    from datetime import datetime, timedelta, timezone

    cutoff = datetime.now(timezone.utc) - timedelta(days=MAX_AGE_DAYS)
    seen = set()
    recent_cards = []
    active_cards = []
    cats = ",".join(str(i) for i in ALLOWED_CATEGORY_IDS)

    for page in range(1, API_PAGES + 1):
        query = urllib.parse.urlencode({
            "forum_id": "9",
            "per_page": str(API_PER_PAGE),
            "c": cats,
            "st": str(MAX_AGE_DAYS),
            "page": str(page),
        })
        url = f"{API_URL}?{query}"
        if page == 1:
            print(f"Fetching {url} (pages 1-{API_PAGES})")
        payload = fetch_json(url)
        topics = payload.get("topics") or []
        if not topics:
            break
        for t in topics:
            tid = t.get("topic_id")
            if tid in seen:
                continue
            seen.add(tid)
            # type == 1 are sponsored/sticky banners; keep organic user deals only.
            if t.get("type", 0) != 0:
                continue
            offer = t.get("offer") or {}
            if str(offer.get("label") or "").strip().lower() == "ymmv":
                continue
            title = (t.get("title") or "").strip()
            web_path = (t.get("web_path") or "").strip()
            if not title or not web_path:
                continue
            post_time = (t.get("post_time") or "").strip()
            card = {
                "href": web_path,
                "title": title,
                "dealer": (offer.get("dealer_name") or "").strip(),
                "date": post_time,
                "votes": int(t.get("score") or 0),
                "posts": int(t.get("total_replies") or 0),
            }
            active_cards.append(card)
            try:
                if datetime.fromisoformat(post_time) >= cutoff:
                    recent_cards.append(card)
            except Exception:
                pass

    return recent_cards if len(recent_cards) >= 12 else active_cards


def main():
    repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out_path = os.path.join(repo_root, "daily-scoop", "data", "rfd-deals.json")

    cards = fetch_cards()

    deals = []
    for card in cards:
        title = card.get("title", "")
        dealer = card.get("dealer", "")
        if is_excluded(title, dealer):
            continue
        if is_non_ontario(title):
            continue

        gift_card = bool(re.search(r"gift\s*card", title, re.I))
        votes = int(card.get("votes") or 0)
        posts = int(card.get("posts") or 0)
        heat = votes + (50 if gift_card else 0)
        if heat <= 0:
            continue

        href = urllib.parse.urljoin("https://forums.redflagdeals.com", card.get("href", ""))
        brand, discount, item = normalize_deal(title, dealer)
        deals.append({
            "title": title,
            "href": href,
            "dealer": dealer,
            "brand": brand,
            "discount": discount,
            "item": item,
            "date": card.get("date", ""),
            "votes": votes,
            "posts": posts,
            "giftCard": gift_card,
            "heat": heat,
        })

    from datetime import datetime

    def sort_key(deal):
        try:
            ts = datetime.fromisoformat(deal["date"]).timestamp()
        except Exception:
            ts = 0
        return (-deal["heat"], -ts)

    deals.sort(key=sort_key)
    deals = deals[:12]

    if not deals:
        raise RuntimeError("No qualifying RFD deals found; refusing to overwrite with empty list")

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as fh:
        json.dump(deals, fh, ensure_ascii=False, indent=2)
        fh.write("\n")

    print(f"Wrote {len(deals)} deals to {out_path}")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"Error: {exc}", file=sys.stderr)
        sys.exit(1)