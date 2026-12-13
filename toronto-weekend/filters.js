/* Shared client-side & Node filter/sort/pin-layout module for Toronto Weekend.
 * Mirrors toronto-weekend/scripts/weekend_store.py so GO Transit and
 * long-term construction filtering apply identically across collect, save, and display.
 */
(function (root, factory) {
  const api = factory();
  root.WeekendFilters = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window, function () {
  "use strict";

  const IMPACT_CATEGORIES = new Set(["road_closure", "ttc"]);
  const ALL_CATEGORIES = new Set(["road_closure", "ttc", "event", "deal"]);

  const MONTH_MAP = {
    jan: 1, january: 1,
    feb: 2, february: 2,
    mar: 3, march: 3,
    apr: 4, april: 4,
    may: 5,
    jun: 6, june: 6,
    jul: 7, july: 7,
    aug: 8, august: 8,
    sep: 9, sept: 9, september: 9,
    oct: 10, october: 10,
    nov: 11, november: 11,
    dec: 12, december: 12,
  };

  const CHINESE_NUMS = {
    "一": 1, "两": 2, "二": 2, "三": 3, "四": 4, "五": 5,
    "六": 6, "七": 7, "八": 8, "九": 9, "十": 10,
    "十一": 11, "十二": 12, "十三": 13, "十四": 14, "十五": 15,
    "十六": 16, "十七": 17, "十八": 18, "十九": 19, "二十": 20, "三十": 30,
  };

  const ENGLISH_NUMS = {
    one: 1, two: 2, three: 3, four: 4, five: 5,
    six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
    twenty: 20, thirty: 30,
    several: 99, multiple: 99,
  };

  const GO_TEXT_RE =
    /\bGO\s+(?:Transit|Train|Trains|Bus|Buses|Line|Lines|Station|Stations|Rail)\b|(?<![A-Za-z])GO\s*(?:火车|列车|巴士|公交|铁路|线路|线)/i;

  const ONTARIO_LINE_RE = /ontario\s+line|安大略线/i;

  const LONG_TERM_PHRASE_RE =
    /(?:长期|数周|数月|数年|多年|长时间|long[\s-]+term|several\s+weeks|multiple\s+weeks|several\s+months|for\s+months|for\s+years|indefinitely|ongoing\s+construction)/i;

  const END_YEAR_RE =
    /(?:(?:至|到|until|through|to|ending(?:\s+in)?)\s*(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+)?20\d{2}\s*(?:年(?!\s*\d{1,2}\s*月)|$|[\s，。,.;；)）])|至明年)/i;

  const CHINESE_WEEKS_RE =
    /约?\s*(两|二|三|四|五|六|七|八|九|十|\d+)\s*个?(?:周(?!末|[一二三四五六日])|星期(?!天|[一二三四五六日])|礼拜(?!天|[一二三四五六日]))/g;
  const CHINESE_DAYS_RE = /(二十|三十|十[一二三四五六七八九]?|[一两二三四五六七八九]|\d+)\s*天/g;
  const CHINESE_MONTHS_RE = /(?:半|一|两|二|三|四|五|六|七|八|九|十|\d+)\s*个月/;

  const EN_WEEKS_RE = /\b(two|three|four|five|six|seven|eight|nine|ten|several|multiple|\d+)\s+weeks?\b/gi;
  const EN_DAYS_RE = /\b(eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty|thirty|\d+)\s+days?\b/gi;
  const EN_MONTHS_RE = /\b(a|one|two|three|four|five|six|several|multiple|\d+)\s+months?\b/i;

  const CN_FULL_DATE_RANGE_RE =
    /(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?\s*[–—\-~至到]+\s*(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?/g;
  const CN_MONTH_DAY_RANGE_RE =
    /(\d{1,2})\s*月\s*(\d{1,2})\s*日?\s*[–—\-~至到]+\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?/g;
  const CN_SAME_MONTH_RANGE_RE =
    /(\d{1,2})\s*月\s*(\d{1,2})\s*日?\s*[–—\-~至到]+\s*(\d{1,2})\s*日/g;
  const EN_MONTH_DAY_RANGE_RE =
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(\d{1,2})(?:,\s*(\d{4}))?\s*(?:–|—|-|to|through|until)\s*(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(\d{1,2})(?:,\s*(\d{4}))?\b/gi;
  const EN_SAME_MONTH_RANGE_RE =
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(\d{1,2})\s*(?:–|—|-|to|through)\s*(\d{1,2})\b/gi;
  const ISO_DATE_RANGE_RE =
    /(\d{4}-\d{2}-\d{2})\s*(?:–|—|-|~|至|到|\bto\b)\s*(\d{4}-\d{2}-\d{2})/gi;

  const TTC_EARLY_CLOSURE_RE =
    /提前收车|提前关闭|提前结束运营|early\s+(?:nightly\s+)?closure|closing\s+early/i;

  function itemText(item) {
    if (!item || typeof item !== "object") return "";
    return [
      item.title,
      item.summary,
      item.locationName,
      item.time,
      item.day,
      item.sourceName,
      item.subType,
      item.startPoint,
      item.endPoint,
    ]
      .filter(Boolean)
      .join(" | ");
  }

  function parseNumToken(token) {
    const clean = String(token || "").trim().toLowerCase();
    if (/^\d+$/.test(clean)) return parseInt(clean, 10);
    if (Object.prototype.hasOwnProperty.call(CHINESE_NUMS, clean)) return CHINESE_NUMS[clean];
    if (Object.prototype.hasOwnProperty.call(ENGLISH_NUMS, clean)) return ENGLISH_NUMS[clean];
    return 0;
  }

  function makeUtcDate(year, month, day) {
    const d = new Date(Date.UTC(year, month - 1, day));
    if (
      Number.isNaN(d.getTime()) ||
      d.getUTCFullYear() !== year ||
      d.getUTCMonth() !== month - 1 ||
      d.getUTCDate() !== day
    ) {
      return null;
    }
    return d;
  }

  function parseIsoDate(str) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(str || ""));
    if (!m) return null;
    return makeUtcDate(parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10));
  }

  function spanExceedsOneWeek(start, end) {
    if (!start || !end) return false;
    const diffDays = (end.getTime() - start.getTime()) / 86400000;
    if (diffDays > 7) return true;
    const monthDiff =
      (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
      (end.getUTCMonth() - start.getUTCMonth());
    return monthDiff >= 2;
  }

  function makeMonthDayPair(m1, d1, m2, d2, refYear, y1, y2) {
    const year1 = y1 || refYear;
    let year2 = y2 || year1;
    if (!y2 && m2 < m1) year2 = year1 + 1;
    const start = makeUtcDate(year1, m1, d1);
    const end = makeUtcDate(year2, m2, d2);
    if (!start || !end) return null;
    return [start, end];
  }

  function isGoTransitItem(item) {
    if (!item || typeof item !== "object") return true;
    const category = String(item.category || "").trim().toLowerCase();
    const subType = String(item.subType || "").trim().toLowerCase();
    if (
      category === "go" ||
      category === "go_transit" ||
      category === "go_train" ||
      category === "go_bus" ||
      category.startsWith("go_")
    ) {
      return true;
    }
    if (
      subType === "go" ||
      subType === "go_transit" ||
      subType === "go_train" ||
      subType.startsWith("go_")
    ) {
      return true;
    }
    return GO_TEXT_RE.test(itemText(item));
  }

  function isLongTermItem(item, referenceYear) {
    if (!item || typeof item !== "object") return false;
    const category = String(item.category || "").trim().toLowerCase();
    if (!IMPACT_CATEGORIES.has(category)) return false;

    const refYear = referenceYear || new Date().getFullYear();
    const text = itemText(item);

    if (ONTARIO_LINE_RE.test(text)) return true;
    if (LONG_TERM_PHRASE_RE.test(text)) return true;
    if (END_YEAR_RE.test(text)) return true;

    if (item.dateRangeStart && item.dateRangeEnd) {
      const s = parseIsoDate(item.dateRangeStart);
      const e = parseIsoDate(item.dateRangeEnd);
      if (spanExceedsOneWeek(s, e)) return true;
    }

    for (const m of text.matchAll(CHINESE_WEEKS_RE)) {
      if (parseNumToken(m[1]) >= 2) return true;
    }
    for (const m of text.matchAll(CHINESE_DAYS_RE)) {
      if (parseNumToken(m[1]) > 7) return true;
    }
    if (CHINESE_MONTHS_RE.test(text)) return true;

    for (const m of text.matchAll(EN_WEEKS_RE)) {
      if (parseNumToken(m[1]) >= 2) return true;
    }
    for (const m of text.matchAll(EN_DAYS_RE)) {
      if (parseNumToken(m[1]) > 7) return true;
    }
    if (EN_MONTHS_RE.test(text)) return true;

    for (const m of text.matchAll(ISO_DATE_RANGE_RE)) {
      const s = parseIsoDate(m[1]);
      const e = parseIsoDate(m[2]);
      if (spanExceedsOneWeek(s, e)) return true;
    }

    for (const m of text.matchAll(CN_FULL_DATE_RANGE_RE)) {
      const s = makeUtcDate(parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10));
      const e = makeUtcDate(parseInt(m[4], 10), parseInt(m[5], 10), parseInt(m[6], 10));
      if (spanExceedsOneWeek(s, e)) return true;
    }

    for (const m of text.matchAll(CN_MONTH_DAY_RANGE_RE)) {
      const pair = makeMonthDayPair(
        parseInt(m[1], 10),
        parseInt(m[2], 10),
        parseInt(m[3], 10),
        parseInt(m[4], 10),
        refYear
      );
      if (pair && spanExceedsOneWeek(pair[0], pair[1])) return true;
    }

    for (const m of text.matchAll(CN_SAME_MONTH_RANGE_RE)) {
      if (parseInt(m[3], 10) - parseInt(m[2], 10) > 7) return true;
    }

    for (const m of text.matchAll(EN_MONTH_DAY_RANGE_RE)) {
      const m1 = MONTH_MAP[m[1].toLowerCase().replace(/\.$/, "")];
      const m2 = MONTH_MAP[m[4].toLowerCase().replace(/\.$/, "")];
      if (m1 && m2) {
        const y1 = m[3] ? parseInt(m[3], 10) : null;
        const y2 = m[6] ? parseInt(m[6], 10) : null;
        const pair = makeMonthDayPair(m1, parseInt(m[2], 10), m2, parseInt(m[5], 10), refYear, y1, y2);
        if (pair && spanExceedsOneWeek(pair[0], pair[1])) return true;
      }
    }

    for (const m of text.matchAll(EN_SAME_MONTH_RANGE_RE)) {
      if (parseInt(m[3], 10) - parseInt(m[2], 10) > 7) return true;
    }

    return false;
  }

  function isTtcEarlyClosure(item) {
    if (!item || typeof item !== "object") return false;
    if (String(item.category || "").trim().toLowerCase() !== "ttc") return false;
    if (item.isEarlyClosure === true) return true;
    if (String(item.subType || "").trim().toLowerCase() === "ttc_early_closure") return true;
    return TTC_EARLY_CLOSURE_RE.test(itemText(item));
  }

  function sortImpacts(impacts) {
    return impacts
      .map((item, idx) => ({ item, idx }))
      .sort((a, b) => {
        const earlyA = isTtcEarlyClosure(a.item) ? 1 : 0;
        const earlyB = isTtcEarlyClosure(b.item) ? 1 : 0;
        if (earlyA !== earlyB) return earlyA - earlyB;

        const sevA = String(a.item.severity || "").toLowerCase() === "major" ? 0 : 1;
        const sevB = String(b.item.severity || "").toLowerCase() === "major" ? 0 : 1;
        if (sevA !== sevB) return sevA - sevB;

        const catA = String(a.item.category || "").toLowerCase() === "road_closure" ? 0 : 1;
        const catB = String(b.item.category || "").toLowerCase() === "road_closure" ? 0 : 1;
        if (catA !== catB) return catA - catB;

        return a.idx - b.idx;
      })
      .map((pair) => pair.item);
  }

  function hasValidPin(item) {
    const pin = item && item.mapGeometry && item.mapGeometry.pin;
    return (
      Array.isArray(pin) &&
      pin.length === 2 &&
      typeof pin[0] === "number" &&
      typeof pin[1] === "number" &&
      Number.isFinite(pin[0]) &&
      Number.isFinite(pin[1])
    );
  }

  function resolveOverlappingPins(items) {
    // Deterministic clustering + radial stagger when pins share coordinates or sit
    // within ~180m so all numbered badges stay visible and clickable at default zoom.
    const PROXIMITY_DEG = 0.0018;
    const mappable = items.filter((item) => hasValidPin(item));
    const visited = new Set();
    const groups = [];

    mappable.forEach((seed) => {
      if (visited.has(seed.id)) return;
      const cluster = [seed];
      visited.add(seed.id);
      let changed = true;
      while (changed) {
        changed = false;
        mappable.forEach((cand) => {
          if (visited.has(cand.id)) return;
          const close = cluster.some((member) => {
            const dLat = cand.mapGeometry.pin[0] - member.mapGeometry.pin[0];
            const dLng = cand.mapGeometry.pin[1] - member.mapGeometry.pin[1];
            return Math.hypot(dLat, dLng) <= PROXIMITY_DEG;
          });
          if (close) {
            cluster.push(cand);
            visited.add(cand.id);
            changed = true;
          }
        });
      }
      groups.push(cluster);
    });

    const resolved = new Map();
    groups.forEach((group) => {
      if (group.length === 1) {
        resolved.set(group[0].id, group[0].mapGeometry.pin.slice());
        return;
      }
      const centerLat = group.reduce((s, x) => s + x.mapGeometry.pin[0], 0) / group.length;
      const centerLng = group.reduce((s, x) => s + x.mapGeometry.pin[1], 0) / group.length;
      const radiusLat = group.length === 2 ? 0.0011 : 0.00135;
      const radiusLng = group.length === 2 ? 0.0015 : 0.00185;
      group.forEach((item, idx) => {
        const angle = (2 * Math.PI * idx) / group.length - Math.PI / 2;
        resolved.set(item.id, [
          Number((centerLat + Math.sin(angle) * radiusLat).toFixed(6)),
          Number((centerLng + Math.cos(angle) * radiusLng).toFixed(6)),
        ]);
      });
    });
    return resolved;
  }

  function computeVerdict(impacts, events, deals, explicitVerdict) {
    const major = impacts.filter((x) => String(x.severity || "").toLowerCase() === "major");
    let tone = "calm";
    let headline = "Clear Sailing Downtown";
    let highlight = "No temporary Downtown road closures or short-term TTC disruptions reported.";

    if (major.length > 0) {
      tone = "alert";
      headline = "Check Travel Impacts First";
      highlight = `Top impact: ${major[0].title} (${major[0].time})`;
    } else if (impacts.length > 0) {
      tone = "caution";
      headline = "Minor Downtown Adjustments";
      highlight = `Top impact: ${impacts[0].title} (${impacts[0].time})`;
    }

    if (explicitVerdict && typeof explicitVerdict === "object") {
      if (explicitVerdict.highlight) highlight = String(explicitVerdict.highlight).trim();
      if (explicitVerdict.headline) headline = String(explicitVerdict.headline).trim();
      if (["alert", "caution", "calm"].includes(explicitVerdict.tone)) {
        tone = explicitVerdict.tone;
      }
    }

    return {
      tone,
      headline,
      highlight,
      counts: {
        events: events.length,
        impacts: impacts.length,
        deals: deals.length,
      },
    };
  }

  function filterAndPrepareEdition(raw) {
    const payload = raw && typeof raw === "object" ? raw : {};
    const ws = String(payload.weekendStart || "");
    const refYear = /^\d{4}/.test(ws) ? parseInt(ws.slice(0, 4), 10) : new Date().getFullYear();

    let rawItems = [];
    if (Array.isArray(payload.items)) {
      rawItems = payload.items;
    } else {
      for (const bucket of ["impacts", "events", "deals"]) {
        if (Array.isArray(payload[bucket])) {
          rawItems = rawItems.concat(payload[bucket]);
        }
      }
    }

    const impacts = [];
    const events = [];
    const deals = [];

    rawItems.forEach((item, idx) => {
      if (!item || typeof item !== "object") return;
      const cat = String(item.category || "").trim().toLowerCase();
      if (!ALL_CATEGORIES.has(cat)) return;
      if (isGoTransitItem(item)) return;
      if (isLongTermItem(item, refYear)) return;

      const copy = Object.assign({}, item, {
        id: String(item.id || `item-${idx + 1}`),
        category: cat,
      });

      if (IMPACT_CATEGORIES.has(cat)) {
        if (isTtcEarlyClosure(copy)) copy.isEarlyClosure = true;
        impacts.push(copy);
      } else if (cat === "event") {
        events.push(copy);
      } else if (cat === "deal") {
        deals.push(copy);
      }
    });

    const sortedImpacts = sortImpacts(impacts);

    // Assign sequential map numbers (1..N for mappable impacts, continuing for mappable events)
    let mapCounter = 0;
    const mappableAll = [];
    sortedImpacts.forEach((item) => {
      if (hasValidPin(item)) {
        mapCounter += 1;
        item.mapNumber = mapCounter;
        mappableAll.push(item);
      } else {
        item.mapNumber = null;
      }
    });
    events.forEach((item) => {
      if (hasValidPin(item)) {
        mapCounter += 1;
        item.mapNumber = mapCounter;
        mappableAll.push(item);
      } else {
        item.mapNumber = null;
      }
    });

    const resolvedPins = resolveOverlappingPins(mappableAll);
    mappableAll.forEach((item) => {
      item.resolvedPin = resolvedPins.get(item.id) || item.mapGeometry.pin;
    });

    return {
      schemaVersion: payload.schemaVersion || 2,
      slug: payload.slug || "duo-lun-duo-zhou-mo-huo-dong",
      id: payload.id || payload.weekendStart || "",
      weekendStart: payload.weekendStart || "",
      weekendEnd: payload.weekendEnd || "",
      dateLabel: payload.dateLabel || "",
      shortDateLabel: payload.shortDateLabel || "",
      updatedAt: payload.updatedAt || "",
      refreshStatus: payload.refreshStatus || "ready",
      refreshSchedule: payload.refreshSchedule || "Refreshed Fridays 4:00 PM (America/Toronto)",
      refreshWebhookUrl: payload.refreshWebhookUrl || "",
      verdict: computeVerdict(sortedImpacts, events, deals, payload.verdict),
      impacts: sortedImpacts,
      events,
      deals,
    };
  }

  return {
    isGoTransitItem,
    isLongTermItem,
    isTtcEarlyClosure,
    sortImpacts,
    hasValidPin,
    resolveOverlappingPins,
    filterAndPrepareEdition,
  };
});
