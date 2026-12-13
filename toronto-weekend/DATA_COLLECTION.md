# 多伦多周末活动（duo-lun-duo-zhou-mo-huo-dong）数据收集与刷新指南

本指南对应每周五 `16:00 (America/Toronto)` 定时任务 `toronto-weekend-refresh` 与手动刷新的研究、筛选、核实与保存规范。

## 1. 定位与刷新目标

每周生成当周 **周六 + 周日** 两天的结构化简报，并通过 `scripts/weekend_store.py save` 写入 `data/weekend.json` 与 `data/editions/<YYYY-MM-DD>.json`。

回答三个问题：
1. 本周末多伦多有什么大活动？（全市范围）
2. Downtown 出行会不会受影响？（只看 Downtown、只看临时的）
3. Downtown 有什么周末有效的打折促销？

## 2. 内容口径（必须严格执行）

### 2.1 大活动（`category: "event"`，全市范围）
- 游行、马拉松/长跑、街头节庆、大型露天活动、城市官方活动（如灯光节、Nuit Blanche 类）、大型场馆活动（Rogers Centre、Scotiabank Arena、BMO Field、Budweiser Stage 等）。
- **只收规模大的**：会造成周边封路或人流管制，或预计人流数十万级别的活动。普通小型社区活动、普通比赛日、无封路的小型演出不收。
- **字段要求**：写清名称、周六还是周日（`day`）、具体时间（`time`）、精确场馆名与地址（`locationName`），并给出 `mapGeometry.pin`（若无法解析坐标，`mapGeometry` 置 `null`，只进列表不上图、不猜坐标）。

### 2.2 出行影响（`category: "road_closure"` | `"ttc"`，只看 Downtown、只看临时的）
- **地理范围（Downtown）**：仅限 **Bloor 以南至湖边、Don River 至 Bathurst**（含 Union Station）。范围外的一律不收。Gardiner / DVP / Lake Shore 等长距离道路，仅在涉及 Downtown 路段且条目点名 Downtown 横街时才纳入。
- **类别限制**：仅收 `road_closure`（封路）与 `ttc`（TTC 停运/改道/提前收车）。
- **GO Transit / GO train 零收录**：类别为 GO 或文本含 `GO Transit` / `GO train` 字样的条目一律排除。
- **只收临时的（长期施工/工程一律不收）**：
  - 日期区间超过一周（如 `11月22日–12月19日`、`Nov 22 – Dec 19`）；
  - 跨两个月以上，或写明「至某年」（如封闭至 `2027` 年）；
  - 带「长期 / 数周 / 数月 / 数年」等措辞；
  - 总时长超过一周的表述：「约两周」「两周」「14天」「十天」「two weeks」「10 days」等（按总时长算，哪怕每晚关闭、每早重开也算长期）；
  - **Ontario Line / 安大略线** 工程造成的封闭一律算长期（如 Queen St 在 Bay–Victoria 之间施工全封闭，明确排除）。
  - 仅属本周末的临时停运/封闭，哪怕背后是大型工程，也保留。
- **地图坐标要求**：必须写清路段两端 `startPoint` / `endPoint`（起止路口/站点），`mapGeometry` 提供 `segments`（折线坐标点集）和 `pin`（路段中点；匝道类点状影响只填 `pin` 不填 `segments`）。TTC 地铁停运需包含起止站及中间各站坐标形成整段区间线；公交/电车改道需画改道路段。
- **排序**：按严重程度（`major` 优先 `moderate`）排序；**TTC 提前收车（`isEarlyClosure: true`）永远排在出行影响最后一位**。

### 2.3 Downtown 优惠（`category: "deal"`）
- 收集 Downtown 门店（如 CF Toronto Eaton Centre、Queen West、Financial District、Distillery District 等）在 **本周六、周日** 有效的打折促销：买一送一、折扣、免费赠品等。
- **必须打开商家或商场官方页面核实** 有效日、适用门店及主要限制条款，不凭传闻或未经核实的二手帖收录。
- 若本周末未核实到有效优惠，保持 `deals: []` 空数组，前端自动显示空状态说明，绝不编造。

## 3. 一手来源优先级

1. **封路**：City of Toronto 官方道路封闭/活动公告、Metrolinx（仅限非 GO 线路的 Downtown 道路通知）、416 Traffic / 本地可靠媒体核对后的市府通告。
2. **TTC**：TTC 官方 Service Advisories / News（`ttc.ca`）。
3. **大活动**：City of Toronto、活动官网、大型场馆官网日程。
4. **优惠**：品牌加拿大官网优惠页、CF Toronto Eaton Centre 官方 Offers / Events 页面。

## 4. 保存与三层过滤校验

研究完成后，按 [`data-collection/weekend.template.json`](data-collection/weekend.template.json) 格式组装 JSON，通过 `saveWeekend` 命令写入（保存时自动再执行 GO 过滤、长期过滤、排序与 Downtown 边界检查）：

```bash
python3 toronto-weekend/scripts/weekend_store.py save --input /path/to/edition.json
```

运行单元测试与前后端过滤一致性测试：

```bash
python3 -m unittest discover -s toronto-weekend/scripts -p "test_*.py" -v
node toronto-weekend/scripts/test_filters_parity.cjs
```