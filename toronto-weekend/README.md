# 多伦多周末活动（Toronto Weekend）

> Slug: `duo-lun-duo-zhou-mo-huo-dong` · 每周五 `16:00 (America/Toronto)` 自动刷新「本周六 + 周日」版本

回答三个核心问题：
1. 本周末多伦多有什么大活动？（全市范围）
2. Downtown 出行会不会受影响？（仅限 Downtown、仅限临时变动、不含 GO Transit 与长期工程）
3. Downtown 有什么周末有效的打折促销？（一手页面核实）

## 页面结构与文件说明

- [`index.html`](index.html) / [`styles.css`](styles.css) / [`script.js`](script.js) — 柔和灰绿底、Noto Serif SC 标题、等宽数字、扁平分隔线行列表、Leaflet + 静态 Downtown SVG 双模地图与双向定位。
- [`widget.html`](widget.html) — 大尺寸主屏幕小组件预览（含 1 条 Downtown 优惠；超长标题不截断、放不下直接略过）。
- [`filters.js`](filters.js) — 前端与 Node 共用的过滤/排序/同场馆图钉错开逻辑，与后端 Python 规则一致。
- [`scripts/weekend_store.py`](scripts/weekend_store.py) — 实现 `saveWeekend` 与 `getWeekend` 存储与校验，在保存与读取阶段强制过滤 GO Transit 与长期施工。
- [`data/weekend.json`](data/weekend.json) — 最新一期周末数据；[`data/editions/`](data/editions/) 存历期归档。
- [`DATA_COLLECTION.md`](DATA_COLLECTION.md) — 每周刷新简报收集与核实规范。

## 常用命令

```bash
# 1. 保存新一期研究数据（自动执行 GO 过滤 + 长期施工过滤 + 排序）
python3 toronto-weekend/scripts/weekend_store.py save --input /path/to/edition.json

# 2. 读取最新一期（读取时再次执行 GO 与长期过滤）
python3 toronto-weekend/scripts/weekend_store.py get

# 3. 运行过滤与一致性测试
python3 -m unittest discover -s toronto-weekend/scripts -p "test_*.py" -v
node toronto-weekend/scripts/test_filters_parity.cjs

# 4. 本地静态预览
python3 -m http.server 8000
# 访问 /toronto-weekend/（可附加 ?staticMap=1 测试静态 Downtown 地图）和 /toronto-weekend/widget.html
```