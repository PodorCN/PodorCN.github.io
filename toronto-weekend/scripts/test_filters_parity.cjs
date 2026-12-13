#!/usr/bin/env node
"use strict";

const assert = require("assert");
const path = require("path");
const filters = require(path.resolve(__dirname, "../filters.js"));

function makeItem(overrides = {}) {
  return Object.assign(
    {
      id: "item-1",
      category: "road_closure",
      severity: "moderate",
      title: "Front St E 临时封路",
      day: "周六、周日",
      time: "周六 12:00–22:00",
      locationName: "Front St E（Cherry St 至 Trinity St）",
      startPoint: "Cherry St",
      endPoint: "Trinity St",
      summary: "配合活动临时封路。",
      sourceName: "City of Toronto",
      sourceUrl: "https://www.toronto.ca/",
    },
    overrides
  );
}

// 1. GO Transit checks
assert.strictEqual(filters.isGoTransitItem(makeItem({ category: "go" })), true);
assert.strictEqual(filters.isGoTransitItem(makeItem({ category: "go_transit" })), true);
assert.strictEqual(
  filters.isGoTransitItem(makeItem({ category: "ttc", title: "GO Transit Lakeshore East 班次调整" })),
  true
);
assert.strictEqual(
  filters.isGoTransitItem(makeItem({ category: "ttc", summary: "GO train service adjustment" })),
  true
);
assert.strictEqual(
  filters.isGoTransitItem(makeItem({ category: "ttc", summary: "GO 火车停运" })),
  true
);
assert.strictEqual(
  filters.isGoTransitItem(makeItem({ title: "Toronto Downtown", summary: "Going south near AGO" })),
  false
);

// 2. Long-term checks
assert.strictEqual(filters.isLongTermItem(makeItem({ time: "11月22日–12月19日" })), true);
assert.strictEqual(filters.isLongTermItem(makeItem({ time: "Nov 22 – Dec 19" })), true);
assert.strictEqual(filters.isLongTermItem(makeItem({ summary: "封闭至 2027 年" })), true);
assert.strictEqual(filters.isLongTermItem(makeItem({ summary: "Closed through 2027" })), true);
assert.strictEqual(filters.isLongTermItem(makeItem({ summary: "长期占道" })), true);
assert.strictEqual(filters.isLongTermItem(makeItem({ summary: "持续数周" })), true);
assert.strictEqual(filters.isLongTermItem(makeItem({ summary: "持续数月" })), true);
assert.strictEqual(filters.isLongTermItem(makeItem({ summary: "每晚关闭，持续约两周" })), true);
assert.strictEqual(filters.isLongTermItem(makeItem({ summary: "持续两周" })), true);
assert.strictEqual(filters.isLongTermItem(makeItem({ summary: "14天施工" })), true);
assert.strictEqual(filters.isLongTermItem(makeItem({ summary: "十天维护" })), true);
assert.strictEqual(filters.isLongTermItem(makeItem({ summary: "Nightly for two weeks" })), true);
assert.strictEqual(filters.isLongTermItem(makeItem({ summary: "Work for 10 days" })), true);
assert.strictEqual(
  filters.isLongTermItem(makeItem({ summary: "Queen St 在 Bay–Victoria 之间因 Ontario Line 施工全封闭" })),
  true
);
assert.strictEqual(filters.isLongTermItem(makeItem({ summary: "安大略线施工封闭" })), true);

// 3. Valid short-term weekend impacts
assert.strictEqual(
  filters.isLongTermItem(makeItem({ time: "12月12日–12月13日", dateRangeStart: "2026-12-12", dateRangeEnd: "2026-12-13" })),
  false
);
assert.strictEqual(
  filters.isLongTermItem(makeItem({ category: "ttc", time: "12月13日–12月15日 每晚 23:00–04:00", dateRangeStart: "2026-12-13", dateRangeEnd: "2026-12-15" })),
  false
);
assert.strictEqual(
  filters.isLongTermItem(makeItem({ time: "Dec 13–14", dateRangeStart: "2026-12-13", dateRangeEnd: "2026-12-14" })),
  false
);

// 4. Events/deals exempt from long-term filter
assert.strictEqual(
  filters.isLongTermItem(makeItem({ category: "event", summary: "11月12日–1月3日举办" })),
  false
);
assert.strictEqual(
  filters.isLongTermItem(makeItem({ category: "deal", summary: "连续数周优惠" })),
  false
);

// 5. Sorting + map numbering + overlapping pin staggering + unresolved geometry
const prepared = filters.filterAndPrepareEdition({
  weekendStart: "2026-12-12",
  weekendEnd: "2026-12-13",
  impacts: [
    makeItem({
      id: "ttc-early",
      category: "ttc",
      severity: "major",
      title: "Line 1 提前收车",
      summary: "23:00 提前关闭",
      mapGeometry: { type: "point", pin: [43.645, -79.38] },
    }),
    makeItem({
      id: "road-mod",
      severity: "moderate",
      title: "Yonge St 占道",
      mapGeometry: { type: "polyline", segments: [[[43.646, -79.376], [43.644, -79.375]]], pin: [43.645, -79.376] },
    }),
    makeItem({
      id: "road-no-geo",
      severity: "moderate",
      title: "未定位封路",
      mapGeometry: null,
    }),
    makeItem({
      id: "road-maj",
      severity: "major",
      title: "Front St 封路",
      mapGeometry: { type: "polyline", segments: [[[43.652, -79.356], [43.651, -79.359]]], pin: [43.652, -79.358] },
    }),
    makeItem({ id: "go-leak", category: "ttc", summary: "GO Transit adjusted" }),
    makeItem({ id: "lt-leak", summary: "11月22日–12月19日封闭" }),
  ],
  events: [
    makeItem({
      id: "ev-1",
      category: "event",
      title: "Event A at Same Venue",
      mapGeometry: { type: "point", pin: [43.65, -79.3584] },
    }),
    makeItem({
      id: "ev-2",
      category: "event",
      title: "Event B at Same Venue",
      mapGeometry: { type: "point", pin: [43.65, -79.3584] },
    }),
    makeItem({
      id: "ev-no-geo",
      category: "event",
      title: "Event without coordinates",
      mapGeometry: null,
    }),
  ],
  deals: [makeItem({ id: "deal-1", category: "deal", title: "Buy 2 Get 4" })],
});

assert.deepStrictEqual(
  prepared.impacts.map((x) => x.id),
  ["road-maj", "road-mod", "road-no-geo", "ttc-early"]
);
assert.strictEqual(prepared.impacts[0].mapNumber, 1);
assert.strictEqual(prepared.impacts[1].mapNumber, 2);
assert.strictEqual(prepared.impacts[2].mapNumber, null);
assert.strictEqual(prepared.impacts[3].mapNumber, 3);
assert.strictEqual(prepared.events[0].mapNumber, 4);
assert.strictEqual(prepared.events[1].mapNumber, 5);
assert.strictEqual(prepared.events[2].mapNumber, null);

assert.notDeepStrictEqual(
  prepared.events[0].resolvedPin,
  prepared.events[1].resolvedPin,
  "Same-venue events must be slightly staggered so both pins are clickable"
);
assert.strictEqual(prepared.verdict.tone, "alert");
assert.strictEqual(prepared.verdict.headline, "Check Travel Impacts First");
assert.deepStrictEqual(prepared.verdict.counts, { events: 3, impacts: 4, deals: 1 });

console.log("All JS filter parity tests passed!");
