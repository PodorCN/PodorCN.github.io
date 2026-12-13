#!/usr/bin/env python3
"""Unit tests for weekend_store.py GO Transit, long-term filtering, sorting, and storage."""

import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import weekend_store as ws


def make_item(**overrides):
    base = {
        "id": "item-1",
        "category": "road_closure",
        "severity": "moderate",
        "title": "Front St E 临时封路",
        "day": "周六、周日",
        "time": "周六 12:00–22:00",
        "locationName": "Front St E（Cherry St 至 Trinity St）",
        "startPoint": "Cherry St",
        "endPoint": "Trinity St",
        "summary": "配合活动临时封路。",
        "sourceName": "City of Toronto",
        "sourceUrl": "https://www.toronto.ca/",
    }
    base.update(overrides)
    return base


class WeekendStoreFilterTests(unittest.TestCase):
    def test_go_transit_excluded_by_category_and_text(self):
        self.assertTrue(ws.is_go_transit_item(make_item(category="go")))
        self.assertTrue(ws.is_go_transit_item(make_item(category="go_transit")))
        self.assertTrue(ws.is_go_transit_item(make_item(category="ttc", title="GO Transit Lakeshore East 班次调整")))
        self.assertTrue(ws.is_go_transit_item(make_item(category="ttc", summary="Weekend GO train diversion at Union")))
        self.assertTrue(ws.is_go_transit_item(make_item(category="ttc", summary="GO 火车周末停运")))

    def test_non_go_words_not_false_positive(self):
        self.assertFalse(ws.is_go_transit_item(make_item(title="Toronto Downtown 封路", summary="Going southbound near AGO")))
        self.assertFalse(ws.is_go_transit_item(make_item(category="event", title="AGO 特展", summary="Logo display")))

    def test_long_term_date_ranges_excluded(self):
        self.assertTrue(ws.is_long_term_item(make_item(time="11月22日–12月19日")))
        self.assertTrue(ws.is_long_term_item(make_item(time="Nov 22 – Dec 19")))
        self.assertTrue(ws.is_long_term_item(make_item(dateRangeStart="2026-11-22", dateRangeEnd="2026-12-19")))
        self.assertTrue(ws.is_long_term_item(make_item(summary="预计施工至 2027 年")))
        self.assertTrue(ws.is_long_term_item(make_item(summary="Road closed through 2027")))
        self.assertTrue(ws.is_long_term_item(make_item(summary="Until Dec 2027")))

    def test_long_term_phrasing_and_total_duration_excluded(self):
        self.assertTrue(ws.is_long_term_item(make_item(summary="长期施工占道")))
        self.assertTrue(ws.is_long_term_item(make_item(summary="连续数周施工")))
        self.assertTrue(ws.is_long_term_item(make_item(summary="持续数月维护")))
        self.assertTrue(ws.is_long_term_item(make_item(summary="每晚 23:00–05:00 关闭，持续约两周")))
        self.assertTrue(ws.is_long_term_item(make_item(summary="施工持续两周")))
        self.assertTrue(ws.is_long_term_item(make_item(summary="维护期 14天，每早重开")))
        self.assertTrue(ws.is_long_term_item(make_item(summary="封闭十天")))
        self.assertTrue(ws.is_long_term_item(make_item(summary="Nightly closure for two weeks")))
        self.assertTrue(ws.is_long_term_item(make_item(summary="Work lasts 10 days")))

    def test_ontario_line_excluded(self):
        self.assertTrue(
            ws.is_long_term_item(
                make_item(
                    title="Queen St 全封闭",
                    locationName="Queen St（Bay St 至 Victoria St）",
                    summary="因 Ontario Line 施工全封闭",
                )
            )
        )
        self.assertTrue(ws.is_long_term_item(make_item(summary="受安大略线地铁站施工影响")))

    def test_short_weekend_impacts_kept(self):
        self.assertFalse(ws.is_long_term_item(make_item(time="12月12日–12月13日", dateRangeStart="2026-12-12", dateRangeEnd="2026-12-13")))
        self.assertFalse(ws.is_long_term_item(make_item(category="ttc", time="12月13日–12月15日 每晚 23:00–04:00", dateRangeStart="2026-12-13", dateRangeEnd="2026-12-15")))
        self.assertFalse(ws.is_long_term_item(make_item(time="Dec 13–14, 24 hours", dateRangeStart="2026-12-13", dateRangeEnd="2026-12-14")))

    def test_events_and_deals_not_filtered_by_long_term(self):
        ev = make_item(
            category="event",
            title="The Distillery Winter Village",
            summary="运行 11月12日–1月3日，持续数周的大型圣诞集市。",
        )
        deal = make_item(
            category="deal",
            title="假日促销",
            summary="优惠期 11月20日–12月24日，连续数周有效。",
        )
        self.assertFalse(ws.is_long_term_item(ev))
        self.assertFalse(ws.is_long_term_item(deal))

    def test_ttc_early_closure_sorted_last(self):
        early = make_item(
            id="ttc-early",
            category="ttc",
            severity="major",
            title="Line 1 提前收车",
            summary="周日 23:00 提前关闭",
            isEarlyClosure=True,
        )
        mod_road = make_item(id="road-mod", category="road_closure", severity="moderate", title="Yonge St 占道")
        maj_road = make_item(id="road-maj", category="road_closure", severity="major", title="Front St 封闭")
        mod_ttc = make_item(id="ttc-mod", category="ttc", severity="moderate", title="510 街车改道")
        sorted_list = ws.sort_impacts([early, mod_road, mod_ttc, maj_road])
        self.assertEqual([x["id"] for x in sorted_list], ["road-maj", "road-mod", "ttc-mod", "ttc-early"])

    def test_save_and_get_enforce_filtering(self):
        payload = {
            "weekendStart": "2026-12-12",
            "weekendEnd": "2026-12-13",
            "dateLabel": "2026年12月12日（周六）— 12月13日（周日）",
            "shortDateLabel": "12月12日 周六 – 12月13日 周日",
            "items": [
                make_item(id="good-road", severity="major"),
                make_item(id="bad-go", category="go", title="GO Transit Lakeshore West"),
                make_item(id="bad-ontario", title="Queen St 封闭", summary="Ontario Line 施工"),
                make_item(id="bad-2w", summary="每晚关闭，持续约两周"),
                make_item(id="ttc-early", category="ttc", severity="moderate", title="Line 1 提前收车"),
                make_item(id="good-ev", category="event", title="Cavalcade of Lights", summary="11月28日–1月7日亮灯"),
                make_item(id="good-deal", category="deal", title="Bath & Body Works 买 2 送 4"),
            ],
        }
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            latest = tmp_path / "weekend.json"
            ed_dir = tmp_path / "editions"
            report = ws.save_weekend(payload, latest_path=latest, editions_dir=ed_dir)
            self.assertEqual(report["counts"], {"events": 1, "impacts": 2, "deals": 1})
            self.assertEqual({x["id"] for x in report["excluded"]}, {"bad-go", "bad-ontario", "bad-2w"})

            # Simulate sneaking a leaked GO item & long-term item directly into JSON, then verify getWeekend strips them
            leaked = json.loads(latest.read_text(encoding="utf-8"))
            leaked["impacts"].append(make_item(id="leaked-go", category="ttc", summary="GO train affected"))
            leaked["impacts"].append(make_item(id="leaked-lt", summary="11月22日–12月19日施工"))
            latest.write_text(json.dumps(leaked, ensure_ascii=False), encoding="utf-8")

            loaded = ws.get_weekend(latest_path=latest)
            self.assertEqual([x["id"] for x in loaded["impacts"]], ["good-road", "ttc-early"])


if __name__ == "__main__":
    unittest.main()
