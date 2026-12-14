/* Toronto Weekend — MapLibre GL (OpenFreeMap Positron) + Static SVG Fallback, 3-Column Broadsheet & 3-Layer Filtering */
(function () {
  "use strict";

  const DATA_URL = "data/weekend.json";
  const MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/positron";

  // Downtown Toronto bounding box (Bloor south to Lake Ontario, Bathurst east to Don River)
  const MAP_BOUNDS = {
    minLat: 43.6315,
    maxLat: 43.6715,
    minLng: -79.4165,
    maxLng: -79.3495,
  };

  const state = {
    edition: null,
    selectedId: null,
    mapMode: "maplibre", // "maplibre" | "static"
    map: null,
    mapBounds: null,
    mapPopup: null,
    mapFeatures: new Map(), // id -> { marker, markerEl, baseLngLat, bounds, item }
    routesGeoJson: null,
    mapLoaded: false,
    mapErrorCount: 0,
    staticFeatures: new Map(), // id -> { pinGroup, lines, casings, baseWidth, item }
    staticTooltipEl: null,
    tileFallbackTimer: null,
  };

  function toLngLat(pair) {
    return [pair[1], pair[0]];
  }

  function supportsWebGL() {
    try {
      const canvas = document.createElement("canvas");
      return Boolean(
        window.WebGLRenderingContext &&
          (canvas.getContext("webgl2") || canvas.getContext("webgl") || canvas.getContext("experimental-webgl"))
      );
    } catch (_) {
      return false;
    }
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function svgEl(tag, attrs = {}) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, String(v)));
    return node;
  }

  function formatUpdatedStamp(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    try {
      const formatted = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Toronto",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(d);
      return `Updated ${formatted} ET`;
    } catch (_) {
      return `Updated ${iso.slice(0, 16).replace("T", " ")} ET`;
    }
  }

  function nowClockET() {
    try {
      return (
        new Intl.DateTimeFormat("en-US", {
          timeZone: "America/Toronto",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).format(new Date()) + " ET"
      );
    } catch (_) {
      return new Date().toTimeString().slice(0, 5);
    }
  }

  function safeUrl(raw) {
    if (!raw) return null;
    try {
      const u = new URL(raw, window.location.href);
      if (u.protocol === "https:" || u.protocol === "http:") return u.href;
    } catch (_) {
      return null;
    }
    return null;
  }

  function escapeHtml(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderVerdict(edition) {
    const dateEl = document.getElementById("edition-date");
    const verdictBand = document.getElementById("verdict-block");
    const headlineEl = document.getElementById("verdict-headline");
    const highlightEl = document.getElementById("verdict-highlight");

    dateEl.textContent = edition.dateLabel || edition.shortDateLabel || "This Weekend";

    const verdict = edition.verdict || {};
    verdictBand.classList.remove("tone-alert", "tone-caution", "tone-calm");
    verdictBand.classList.add(`tone-${verdict.tone || "calm"}`);
    headlineEl.textContent = verdict.headline || "Toronto Weekend Brief";

    highlightEl.textContent = "";
    const rawHighlight = String(verdict.highlight || "").trim();
    if (rawHighlight) {
      const match = /^(?:Top impact:|最要紧：)\s*(.+)$/i.exec(rawHighlight);
      if (match) {
        highlightEl.appendChild(el("span", "highlight-kicker", "TOP IMPACT"));
        highlightEl.appendChild(document.createTextNode(match[1]));
      } else {
        highlightEl.textContent = rawHighlight;
      }
    }

    const counts = verdict.counts || {};
    document.getElementById("count-events").textContent = String(counts.events ?? edition.events.length);
    document.getElementById("count-impacts").textContent = String(counts.impacts ?? edition.impacts.length);
    document.getElementById("count-deals").textContent = String(counts.deals ?? edition.deals.length);

    document.getElementById("updated-stamp").textContent = formatUpdatedStamp(edition.updatedAt);
  }

  function buildImpactKicker(item) {
    if (item.category === "ttc") {
      return {
        label: item.isEarlyClosure ? "TTC EARLY CLOSURE" : "TTC DIVERSION",
        cls: "is-ttc",
      };
    }
    if (String(item.severity || "").toLowerCase() === "major") {
      return { label: "MAJOR CLOSURE", cls: "is-major" };
    }
    return { label: "LANE CLOSURE", cls: "is-moderate" };
  }

  function makeCrosshairSvg() {
    const svg = svgEl("svg", {
      viewBox: "0 0 16 16",
      width: 12,
      height: 12,
      fill: "none",
      stroke: "currentColor",
      "stroke-width": 1.6,
      "stroke-linecap": "round",
      "aria-hidden": "true",
    });
    svg.appendChild(svgEl("circle", { cx: 8, cy: 8, r: 4.5 }));
    svg.appendChild(svgEl("line", { x1: 8, y1: 1.5, x2: 8, y2: 4 }));
    svg.appendChild(svgEl("line", { x1: 8, y1: 12, x2: 8, y2: 14.5 }));
    svg.appendChild(svgEl("line", { x1: 1.5, y1: 8, x2: 4, y2: 8 }));
    svg.appendChild(svgEl("line", { x1: 12, y1: 8, x2: 14.5, y2: 8 }));
    return svg;
  }

  function buildListRow(item, kind) {
    const li = el("li", `list-row ${kind === "deal" ? "is-deal" : ""}`.trim());
    li.dataset.itemId = item.id;
    li.id = `row-${item.id}`;

    // Col 1: Map pin index OR bold amber deal callout
    const colIndex = el("div", "row-col-index");
    if (kind === "deal") {
      colIndex.appendChild(el("span", "deal-offer-callout", item.offerTag || "WEEKEND DEAL"));
    } else if (item.mapNumber !== null && item.mapNumber !== undefined) {
      colIndex.appendChild(
        el("span", `row-badge ${kind === "event" ? "is-event" : "is-impact"}`, String(item.mapNumber))
      );
    } else {
      colIndex.appendChild(el("span", "row-badge is-unmapped", "—"));
    }
    li.appendChild(colIndex);

    // Col 2: Typographic kicker + serif title + concise summary
    const colMain = el("div", "row-col-main");
    const titleLine = el("div", "row-title-line");

    if (kind === "impact") {
      const k = buildImpactKicker(item);
      titleLine.appendChild(el("span", `row-kicker ${k.cls}`, k.label));
    } else if (kind === "event") {
      titleLine.appendChild(el("span", "row-kicker is-event", String(item.day || "WEEKEND").toUpperCase()));
    }

    titleLine.appendChild(el("h3", "row-title", item.title));
    colMain.appendChild(titleLine);

    if (item.summary) {
      colMain.appendChild(el("p", "row-summary", item.summary));
    }
    li.appendChild(colMain);

    // Col 3: Structured telemetry (time, location, source link, map locate button)
    const colTelemetry = el("div", "row-col-telemetry");
    const timeText = [kind === "deal" ? item.day : "", item.time].filter(Boolean).join(" · ");
    if (timeText) {
      colTelemetry.appendChild(el("div", "telemetry-time", timeText));
    }
    if (item.locationName) {
      colTelemetry.appendChild(el("div", "telemetry-location", item.locationName));
    }

    const linkHref = safeUrl(item.sourceUrl);
    const hasLocate = kind !== "deal" && item.mapNumber !== null && item.mapNumber !== undefined;
    if (linkHref || item.sourceName || hasLocate) {
      const actions = el("div", "telemetry-actions");
      if (linkHref) {
        const a = el("a", "source-link", item.sourceName || "Official source");
        a.href = linkHref;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        actions.appendChild(a);
      } else if (item.sourceName) {
        actions.appendChild(el("span", "source-name", item.sourceName));
      }

      if (hasLocate) {
        const btn = el("button", "locate-btn");
        btn.type = "button";
        btn.appendChild(makeCrosshairSvg());
        btn.appendChild(document.createTextNode("Locate"));
        btn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          selectItem(item.id, "list");
        });
        actions.appendChild(btn);
      }
      colTelemetry.appendChild(actions);
    }

    li.appendChild(colTelemetry);
    return li;
  }

  function renderLists(edition) {
    const impactsList = document.getElementById("impacts-list");
    const eventsList = document.getElementById("events-list");
    const dealsList = document.getElementById("deals-list");

    impactsList.textContent = "";
    if (edition.impacts.length === 0) {
      impactsList.appendChild(
        el(
          "li",
          "empty-row",
          "No temporary Downtown road closures or short-term TTC diversions or early closures reported this weekend."
        )
      );
    } else {
      edition.impacts.forEach((item) => impactsList.appendChild(buildListRow(item, "impact")));
    }

    eventsList.textContent = "";
    if (edition.events.length === 0) {
      eventsList.appendChild(
        el("li", "empty-row", "No major citywide events requiring road closures or crowd control reported this weekend.")
      );
    } else {
      edition.events.forEach((item) => eventsList.appendChild(buildListRow(item, "event")));
    }

    dealsList.textContent = "";
    if (edition.deals.length === 0) {
      dealsList.appendChild(
        el("li", "empty-row", "No verified Downtown weekend deals or store promotions found for this weekend.")
      );
    } else {
      edition.deals.forEach((item) => dealsList.appendChild(buildListRow(item, "deal")));
    }
  }

  function getLineColorAndStyle(item) {
    if (item.category === "ttc") {
      const isMajor = String(item.severity || "").toLowerCase() === "major";
      return {
        color: isMajor ? "#C23526" : "#B6680E",
        weight: isMajor ? 5 : 4,
        dashArray: "8, 6",
        opacity: 0.94,
      };
    }
    const isMajor = String(item.severity || "").toLowerCase() === "major";
    return {
      color: isMajor ? "#C23526" : "#D97719",
      weight: isMajor ? 5 : 4,
      dashArray: null,
      opacity: 0.95,
    };
  }

  function collectMappableItems(edition) {
    const list = [];
    edition.impacts.forEach((item) => {
      if (item.mapNumber !== null && item.resolvedPin) list.push({ item, kind: "impact" });
    });
    edition.events.forEach((item) => {
      if (item.mapNumber !== null && item.resolvedPin) list.push({ item, kind: "event" });
    });
    return list;
  }

  function updateRowHighlight(selectedId) {
    document.querySelectorAll(".list-row.is-active").forEach((node) => node.classList.remove("is-active"));
    if (!selectedId) return null;
    const row = document.getElementById(`row-${selectedId}`);
    if (row) row.classList.add("is-active");
    return row;
  }

  function selectItem(id, source) {
    state.selectedId = id;
    const row = updateRowHighlight(id);

    if (source === "map" && row) {
      row.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    if (state.mapMode === "maplibre" && state.map) {
      if (state.routesGeoJson && state.map.getSource("impact-routes")) {
        state.routesGeoJson.features.forEach((f) => {
          f.properties.active = f.properties.itemId === id;
        });
        state.map.getSource("impact-routes").setData(state.routesGeoJson);
      }

      let activeEntry = null;
      state.mapFeatures.forEach((entry, entryId) => {
        const active = entryId === id;
        const badgeEl = entry.markerEl.querySelector(".map-pin-badge");
        if (badgeEl) badgeEl.classList.toggle("is-active", active);
        entry.markerEl.style.zIndex = active ? "900" : "";
        if (active) activeEntry = entry;
      });

      if (activeEntry) {
        if (state.mapPopup) {
          const popupHtml =
            `<div class="map-popup-title">${activeEntry.item.mapNumber}. ${escapeHtml(activeEntry.item.title)}</div>` +
            `<div class="map-popup-meta">${escapeHtml(activeEntry.item.locationName || "")}</div>`;
          state.mapPopup
            .setLngLat(activeEntry.marker.getLngLat())
            .setHTML(popupHtml)
            .addTo(state.map);
        }
        if (source === "list") {
          const mapEl = document.getElementById("map-section");
          const rect = mapEl.getBoundingClientRect();
          if (rect.top < 0 || rect.bottom > window.innerHeight) {
            mapEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
          }
          if (activeEntry.bounds && !activeEntry.bounds.isEmpty()) {
            state.map.fitBounds(activeEntry.bounds, { padding: 72, maxZoom: 16, duration: 450 });
          } else {
            state.map.easeTo({ center: activeEntry.baseLngLat, zoom: 15, duration: 450 });
          }
        }
      }
    } else if (state.mapMode === "static") {
      state.staticFeatures.forEach((entry, entryId) => {
        const active = entryId === id;
        entry.pinGroup.classList.toggle("is-active", active);
        entry.casings.forEach((poly) => {
          poly.setAttribute("stroke-width", String(active ? entry.baseWidth + 7 : entry.baseWidth + 4));
        });
        entry.lines.forEach((poly) => {
          poly.setAttribute("stroke-width", String(active ? entry.baseWidth + 3 : entry.baseWidth));
          poly.setAttribute("stroke-opacity", active ? "1" : "0.92");
        });
        if (active && state.staticTooltipEl) {
          state.staticTooltipEl.hidden = false;
          state.staticTooltipEl.textContent = `${entry.item.mapNumber}. ${entry.item.title} · ${entry.item.locationName || ""}`;
          if (source === "list") {
            document.getElementById("map-section").scrollIntoView({ behavior: "smooth", block: "nearest" });
          }
        }
      });
    }
  }

  function resetMapView() {
    state.selectedId = null;
    updateRowHighlight(null);
    if (state.mapMode === "maplibre" && state.map) {
      if (state.mapPopup) state.mapPopup.remove();
      if (state.routesGeoJson && state.map.getSource("impact-routes")) {
        state.routesGeoJson.features.forEach((f) => {
          f.properties.active = false;
        });
        state.map.getSource("impact-routes").setData(state.routesGeoJson);
      }
      state.mapFeatures.forEach((entry) => {
        const badgeEl = entry.markerEl.querySelector(".map-pin-badge");
        if (badgeEl) badgeEl.classList.remove("is-active");
        entry.markerEl.style.zIndex = "";
      });
      if (state.mapBounds && !state.mapBounds.isEmpty()) {
        state.map.fitBounds(state.mapBounds, { padding: 48, maxZoom: 15, duration: 350 });
      }
    } else if (state.mapMode === "static") {
      state.staticFeatures.forEach((entry) => {
        entry.pinGroup.classList.remove("is-active");
        entry.casings.forEach((poly) => poly.setAttribute("stroke-width", String(entry.baseWidth + 4)));
        entry.lines.forEach((poly) => poly.setAttribute("stroke-width", String(entry.baseWidth)));
      });
      if (state.staticTooltipEl) state.staticTooltipEl.hidden = true;
    }
  }

  function projectToSvg(lat, lng, width, height) {
    const x = ((lng - MAP_BOUNDS.minLng) / (MAP_BOUNDS.maxLng - MAP_BOUNDS.minLng)) * width;
    const y = ((MAP_BOUNDS.maxLat - lat) / (MAP_BOUNDS.maxLat - MAP_BOUNDS.minLat)) * height;
    return [Number(x.toFixed(1)), Number(y.toFixed(1))];
  }

  function clearTileFallbackTimer() {
    if (state.tileFallbackTimer) {
      clearTimeout(state.tileFallbackTimer);
      state.tileFallbackTimer = null;
    }
  }

  function declutterPointList(entries, minDistPx = 34) {
    const clusters = [];
    const visited = new Set();
    entries.forEach((seed) => {
      if (visited.has(seed.id)) return;
      const cluster = [seed];
      visited.add(seed.id);
      let changed = true;
      while (changed) {
        changed = false;
        entries.forEach((cand) => {
          if (visited.has(cand.id)) return;
          const close = cluster.some((m) => Math.hypot(cand.x - m.x, cand.y - m.y) < minDistPx);
          if (close) {
            cluster.push(cand);
            visited.add(cand.id);
            changed = true;
          }
        });
      }
      clusters.push(cluster);
    });

    const out = new Map();
    clusters.forEach((cluster) => {
      if (cluster.length === 1) {
        out.set(cluster[0].id, [cluster[0].x, cluster[0].y]);
        return;
      }
      const cx = cluster.reduce((s, p) => s + p.x, 0) / cluster.length;
      const cy = cluster.reduce((s, p) => s + p.y, 0) / cluster.length;
      const r =
        cluster.length === 2
          ? minDistPx * 0.58
          : minDistPx / (2 * Math.sin(Math.PI / cluster.length));
      cluster.forEach((p, idx) => {
        const angle = (2 * Math.PI * idx) / cluster.length - Math.PI / 2;
        out.set(p.id, [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r]);
      });
    });
    return out;
  }

  function renderStaticDowntownMap(edition, reasonText) {
    clearTileFallbackTimer();
    const container = document.getElementById("downtown-map");
    if (state.mapPopup) {
      state.mapPopup.remove();
      state.mapPopup = null;
    }
    if (state.map) {
      state.map.remove();
      state.map = null;
    }
    state.mapFeatures.clear();
    state.routesGeoJson = null;
    state.mapLoaded = false;
    state.staticFeatures.clear();
    state.mapMode = "static";
    container.textContent = "";

    const modeNote = document.getElementById("map-mode-note");
    modeNote.hidden = false;
    modeNote.textContent = reasonText || "Static Downtown map";

    const W = 1160;
    const H = 440;
    const wrap = el("div", "static-map-wrap");
    const svg = svgEl("svg", {
      viewBox: `0 0 ${W} ${H}`,
      preserveAspectRatio: "xMidYMid slice",
      class: "static-map-svg",
      role: "img",
      "aria-label": "Static Downtown Toronto map",
    });

    svg.appendChild(svgEl("rect", { x: 0, y: 0, width: W, height: H, fill: "#E8EEE6" }));

    const shorePts = [
      [43.6378, -79.4165],
      [43.6365, -79.4010],
      [43.6372, -79.3890],
      [43.6392, -79.3760],
      [43.6424, -79.3600],
      [43.6458, -79.3495],
    ]
      .map(([la, ln]) => projectToSvg(la, ln, W, H).join(","))
      .join(" ");
    svg.appendChild(svgEl("polygon", { points: `0,${H} ${shorePts} ${W},${H}`, fill: "#D3E2EB" }));

    const islandPts = [
      [43.6315, -79.3940],
      [43.6334, -79.3860],
      [43.6338, -79.3710],
      [43.6315, -79.3650],
    ]
      .map(([la, ln]) => projectToSvg(la, ln, W, H).join(","))
      .join(" ");
    svg.appendChild(svgEl("polygon", { points: islandPts, fill: "#DFEAE0", opacity: 0.78 }));

    const donPts = [
      [43.6715, -79.3578],
      [43.6610, -79.3562],
      [43.6530, -79.3526],
      [43.6455, -79.3518],
    ]
      .map(([la, ln]) => projectToSvg(la, ln, W, H).join(","))
      .join(" ");
    svg.appendChild(
      svgEl("polyline", {
        points: donPts,
        fill: "none",
        stroke: "#C3D8E4",
        "stroke-width": 10,
        "stroke-linecap": "round",
      })
    );

    const arterials = [
      { name: "Bloor St", pts: [[43.6656, -79.4165], [43.6712, -79.3630]], major: true, labelAt: [43.6669, -79.406] },
      { name: "Harbord / Wellesley", pts: [[43.6606, -79.4165], [43.6664, -79.3620]], major: false },
      { name: "College / Carlton", pts: [[43.6558, -79.4165], [43.6620, -79.3610]], major: true, labelAt: [43.6584, -79.397] },
      { name: "Dundas St", pts: [[43.6512, -79.4165], [43.6574, -79.3590]], major: false, labelAt: [43.6539, -79.392] },
      { name: "Queen St", pts: [[43.6466, -79.4165], [43.6536, -79.3565]], major: true, labelAt: [43.6498, -79.392] },
      { name: "King St", pts: [[43.6438, -79.4165], [43.6518, -79.3545]], major: false, labelAt: [43.6468, -79.390] },
      { name: "Front St", pts: [[43.6414, -79.4080], [43.6528, -79.3530]], major: true, labelAt: [43.6472, -79.373] },
      { name: "Gardiner / Lake Shore", pts: [[43.6376, -79.4165], [43.6415, -79.3830], [43.6458, -79.3530]], major: true, labelAt: [43.6396, -79.391] },
      { name: "Bathurst St", pts: [[43.6715, -79.4128], [43.6368, -79.4004]], major: false, labelAt: [43.6625, -79.410] },
      { name: "Spadina Ave", pts: [[43.6715, -79.4054], [43.6380, -79.3928]], major: true, labelAt: [43.6558, -79.399] },
      { name: "University Ave", pts: [[43.6676, -79.3912], [43.6442, -79.3840]], major: false, labelAt: [43.6576, -79.387] },
      { name: "Bay St", pts: [[43.6715, -79.3894], [43.6406, -79.3775]], major: false },
      { name: "Yonge St", pts: [[43.6715, -79.3869], [43.6422, -79.3746]], major: true, labelAt: [43.6590, -79.381] },
      { name: "Jarvis St", pts: [[43.6715, -79.3778], [43.6448, -79.3688]], major: false },
      { name: "Parliament St", pts: [[43.6715, -79.3692], [43.6490, -79.3622]], major: false, labelAt: [43.6615, -79.365] },
      { name: "Cherry St", pts: [[43.6560, -79.3585], [43.6435, -79.3538]], major: false, labelAt: [43.6495, -79.355] },
    ];

    arterials.forEach((road) => {
      const ptsAttr = road.pts.map(([la, ln]) => projectToSvg(la, ln, W, H).join(",")).join(" ");
      svg.appendChild(
        svgEl("polyline", {
          points: ptsAttr,
          fill: "none",
          stroke: road.major ? "#CBD6C9" : "#D9E2D7",
          "stroke-width": road.major ? 2.6 : 1.4,
        })
      );
      if (road.labelAt) {
        const [lx, ly] = projectToSvg(road.labelAt[0], road.labelAt[1], W, H);
        const label = svgEl("text", {
          x: lx + 4,
          y: ly - 4,
          fill: "#6F7F77",
          "font-family": "JetBrains Mono, monospace",
          "font-size": 10,
        });
        label.textContent = road.name;
        svg.appendChild(label);
      }
    });

    const hoods = [
      ["CHINATOWN", 43.6535, -79.3975],
      ["QUEEN WEST", 43.6485, -79.4060],
      ["FINANCIAL DISTRICT", 43.6486, -79.3815],
      ["DISTILLERY", 43.6502, -79.3595],
      ["HARBOURFRONT", 43.6384, -79.3855],
    ];
    hoods.forEach(([name, la, ln]) => {
      const [hx, hy] = projectToSvg(la, ln, W, H);
      const t = svgEl("text", {
        x: hx,
        y: hy,
        "text-anchor": "middle",
        fill: "#90A097",
        "font-family": "JetBrains Mono, monospace",
        "font-size": 9,
        "letter-spacing": "0.14em",
      });
      t.textContent = name;
      svg.appendChild(t);
    });

    const [ux, uy] = projectToSvg(43.6452, -79.3806, W, H);
    svg.appendChild(
      svgEl("rect", {
        x: ux - 18,
        y: uy - 7,
        width: 36,
        height: 14,
        rx: 2,
        fill: "#D2DDD0",
        stroke: "#98A999",
        "stroke-width": 1,
      })
    );
    const uTxt = svgEl("text", {
      x: ux,
      y: uy + 3,
      "text-anchor": "middle",
      fill: "#415049",
      "font-family": "JetBrains Mono, monospace",
      "font-size": 8.5,
      "font-weight": 700,
    });
    uTxt.textContent = "UNION";
    svg.appendChild(uTxt);

    const casingLayer = svgEl("g");
    const lineLayer = svgEl("g");
    const pinLayer = svgEl("g");
    svg.appendChild(casingLayer);
    svg.appendChild(lineLayer);
    svg.appendChild(pinLayer);

    const mappable = collectMappableItems(edition);
    const svgRawPins = mappable.map(({ item }) => {
      const [x, y] = projectToSvg(item.resolvedPin[0], item.resolvedPin[1], W, H);
      return { id: item.id, x, y };
    });
    const declutteredSvgPins = declutterPointList(svgRawPins, 32);

    mappable.forEach(({ item, kind }) => {
      const style = kind === "impact" ? getLineColorAndStyle(item) : null;
      const casings = [];
      const lines = [];

      if (kind === "impact" && item.mapGeometry && Array.isArray(item.mapGeometry.segments)) {
        item.mapGeometry.segments.forEach((seg) => {
          const ptsAttr = seg.map(([la, ln]) => projectToSvg(la, ln, W, H).join(",")).join(" ");
          const casing = svgEl("polyline", {
            points: ptsAttr,
            fill: "none",
            stroke: "#FFFFFF",
            "stroke-width": style.weight + 4,
            "stroke-opacity": 0.8,
            "stroke-linecap": "round",
            "stroke-linejoin": "round",
          });
          casingLayer.appendChild(casing);
          casings.push(casing);

          const polyAttrs = {
            points: ptsAttr,
            fill: "none",
            stroke: style.color,
            "stroke-width": style.weight,
            "stroke-opacity": style.opacity,
            "stroke-linecap": "round",
            "stroke-linejoin": "round",
          };
          if (style.dashArray) polyAttrs["stroke-dasharray"] = style.dashArray;
          const poly = svgEl("polyline", polyAttrs);
          poly.style.cursor = "pointer";
          poly.addEventListener("click", () => selectItem(item.id, "map"));
          lineLayer.appendChild(poly);
          lines.push(poly);
        });
      }

      const [px, py] = declutteredSvgPins.get(item.id) || projectToSvg(item.resolvedPin[0], item.resolvedPin[1], W, H);
      const pinColor = kind === "event" ? "#1A6DA8" : "#16201B";
      const g = svgEl("g", {
        class: "static-pin-group",
        tabindex: "0",
        role: "button",
        "aria-label": `${item.mapNumber}. ${item.title}`,
      });
      g.appendChild(
        svgEl("circle", {
          cx: px,
          cy: py,
          r: 17,
          fill: kind === "event" ? "rgba(26, 109, 168, 0.25)" : "rgba(22, 32, 27, 0.22)",
          class: "static-pin-halo",
        })
      );
      g.appendChild(
        svgEl("circle", {
          cx: px,
          cy: py,
          r: 12,
          fill: pinColor,
          stroke: "#FFFFFF",
          "stroke-width": 2.2,
        })
      );
      const numText = svgEl("text", {
        x: px,
        y: py + 3.8,
        "text-anchor": "middle",
        fill: "#FFFFFF",
        "font-family": "JetBrains Mono, monospace",
        "font-size": 10.5,
        "font-weight": 700,
      });
      numText.textContent = String(item.mapNumber);
      g.appendChild(numText);

      g.addEventListener("click", () => selectItem(item.id, "map"));
      g.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          selectItem(item.id, "map");
        }
      });

      pinLayer.appendChild(g);
      state.staticFeatures.set(item.id, {
        pinGroup: g,
        casings,
        lines,
        baseWidth: style ? style.weight : 4,
        item,
      });
    });

    const tooltip = el("div", "static-map-tooltip");
    tooltip.hidden = true;
    state.staticTooltipEl = tooltip;

    wrap.appendChild(svg);
    wrap.appendChild(tooltip);
    container.appendChild(wrap);
  }

  function declutterMapMarkers(map) {
    if (!map || state.mapMode !== "maplibre") return;
    const rawPts = [];
    state.mapFeatures.forEach((entry, id) => {
      const pt = map.project(entry.baseLngLat);
      rawPts.push({ id, x: pt.x, y: pt.y });
    });
    const adjusted = declutterPointList(rawPts, 34);
    state.mapFeatures.forEach((entry, id) => {
      const pos = adjusted.get(id);
      if (pos) {
        entry.marker.setLngLat(map.unproject(pos));
      }
    });
    if (state.selectedId && state.mapPopup && state.mapPopup.isOpen()) {
      const selectedEntry = state.mapFeatures.get(state.selectedId);
      if (selectedEntry) {
        state.mapPopup.setLngLat(selectedEntry.marker.getLngLat());
      }
    }
  }

  function renderMap(edition) {
    clearTileFallbackTimer();
    const params = new URLSearchParams(window.location.search);
    const forceStatic = params.get("staticMap") === "1";

    if (forceStatic || window.__maplibreCssFailed || window.__maplibreJsFailed || typeof maplibregl === "undefined") {
      renderStaticDowntownMap(edition, forceStatic ? "Static Downtown map" : "Map script unavailable · static Downtown map");
      return;
    }

    if (!supportsWebGL()) {
      renderStaticDowntownMap(edition, "WebGL unavailable · static Downtown map");
      return;
    }

    const container = document.getElementById("downtown-map");
    if (state.mapPopup) {
      state.mapPopup.remove();
      state.mapPopup = null;
    }
    if (state.map) {
      state.map.remove();
      state.map = null;
    }
    state.mapFeatures.clear();
    state.routesGeoJson = null;
    state.staticFeatures.clear();
    state.mapLoaded = false;
    state.mapErrorCount = 0;
    state.mapMode = "maplibre";
    container.textContent = "";

    const modeNote = document.getElementById("map-mode-note");
    modeNote.hidden = true;
    modeNote.textContent = "";

    let map;
    try {
      map = new maplibregl.Map({
        container,
        style: MAP_STYLE_URL,
        center: [-79.3832, 43.651],
        zoom: 13,
        scrollZoom: false,
        dragRotate: false,
        pitchWithRotate: false,
        attributionControl: true,
      });
    } catch (_) {
      renderStaticDowntownMap(edition, "WebGL initialization failed · static Downtown map");
      return;
    }

    state.map = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-left");

    state.tileFallbackTimer = setTimeout(() => {
      if (state.mapMode === "maplibre" && !state.mapLoaded) {
        renderStaticDowntownMap(edition, "Map style timeout · static Downtown map");
      }
    }, 6000);

    map.on("error", (ev) => {
      if (state.mapMode !== "maplibre") return;
      const msg = String(ev && ev.error && ev.error.message ? ev.error.message : "");
      if (!state.mapLoaded) {
        state.mapErrorCount += 1;
        if (state.mapErrorCount >= 3 || /webgl|style/i.test(msg)) {
          renderStaticDowntownMap(edition, "Vector tiles unavailable · static Downtown map");
        }
      }
    });

    map.on("load", () => {
      if (state.map !== map || state.mapMode !== "maplibre") return;
      clearTileFallbackTimer();
      state.mapLoaded = true;

      const bounds = new maplibregl.LngLatBounds();
      const mappable = collectMappableItems(edition);
      const routeFeatures = [];
      const itemFeatureBounds = new Map();

      mappable.forEach(({ item, kind }) => {
        let featureBounds = null;
        if (kind === "impact" && item.mapGeometry && Array.isArray(item.mapGeometry.segments)) {
          const baseStyle = getLineColorAndStyle(item);
          item.mapGeometry.segments.forEach((seg) => {
            const coords = seg.map((pt) => toLngLat(pt));
            routeFeatures.push({
              type: "Feature",
              properties: {
                itemId: item.id,
                color: baseStyle.color,
                width: baseStyle.weight,
                isDashed: item.category === "ttc",
                active: false,
              },
              geometry: {
                type: "LineString",
                coordinates: coords,
              },
            });
            coords.forEach((ll) => {
              bounds.extend(ll);
              if (!featureBounds) featureBounds = new maplibregl.LngLatBounds(ll, ll);
              else featureBounds.extend(ll);
            });
          });
        }
        itemFeatureBounds.set(item.id, featureBounds);
      });

      state.routesGeoJson = {
        type: "FeatureCollection",
        features: routeFeatures,
      };

      map.addSource("impact-routes", {
        type: "geojson",
        data: state.routesGeoJson,
      });

      const sortKeyExpr = ["case", ["boolean", ["get", "active"], false], 10, 1];

      map.addLayer({
        id: "impact-routes-casing",
        type: "line",
        source: "impact-routes",
        layout: {
          "line-cap": "round",
          "line-join": "round",
          "line-sort-key": sortKeyExpr,
        },
        paint: {
          "line-color": "#FFFFFF",
          "line-width": ["+", ["get", "width"], ["case", ["boolean", ["get", "active"], false], 7, 4]],
          "line-opacity": ["case", ["boolean", ["get", "active"], false], 0.94, 0.82],
        },
      });

      map.addLayer({
        id: "impact-routes-solid",
        type: "line",
        source: "impact-routes",
        filter: ["==", ["get", "isDashed"], false],
        layout: {
          "line-cap": "round",
          "line-join": "round",
          "line-sort-key": sortKeyExpr,
        },
        paint: {
          "line-color": ["get", "color"],
          "line-width": ["+", ["get", "width"], ["case", ["boolean", ["get", "active"], false], 3, 0]],
          "line-opacity": ["case", ["boolean", ["get", "active"], false], 1, 0.95],
        },
      });

      map.addLayer({
        id: "impact-routes-dashed",
        type: "line",
        source: "impact-routes",
        filter: ["==", ["get", "isDashed"], true],
        layout: {
          "line-cap": "butt",
          "line-join": "round",
          "line-sort-key": sortKeyExpr,
        },
        paint: {
          "line-color": ["get", "color"],
          "line-width": ["+", ["get", "width"], ["case", ["boolean", ["get", "active"], false], 3, 0]],
          "line-opacity": ["case", ["boolean", ["get", "active"], false], 1, 0.94],
          "line-dasharray": [2.2, 1.5],
        },
      });

      ["impact-routes-solid", "impact-routes-dashed"].forEach((layerId) => {
        map.on("click", layerId, (ev) => {
          const feat = ev.features && ev.features[0];
          if (feat && feat.properties && feat.properties.itemId) {
            selectItem(feat.properties.itemId, "map");
          }
        });
        map.on("mouseenter", layerId, () => {
          map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", layerId, () => {
          map.getCanvas().style.cursor = "";
        });
      });

      state.mapPopup = new maplibregl.Popup({
        closeButton: false,
        closeOnClick: false,
        offset: 18,
        maxWidth: "280px",
      });

      mappable.forEach(({ item, kind }) => {
        const baseLngLat = toLngLat(item.resolvedPin);
        bounds.extend(baseLngLat);

        const markerEl = el("button", "map-pin-icon");
        markerEl.type = "button";
        markerEl.setAttribute("aria-label", `${item.mapNumber}. ${item.title}`);
        markerEl.appendChild(
          el("span", `map-pin-badge ${kind === "event" ? "is-event" : "is-impact"}`, String(item.mapNumber))
        );
        markerEl.addEventListener("click", (ev) => {
          ev.stopPropagation();
          selectItem(item.id, "map");
        });

        const marker = new maplibregl.Marker({ element: markerEl, anchor: "center" })
          .setLngLat(baseLngLat)
          .addTo(map);

        state.mapFeatures.set(item.id, {
          marker,
          markerEl,
          baseLngLat,
          bounds: itemFeatureBounds.get(item.id) || null,
          item,
        });
      });

      if (!bounds.isEmpty()) {
        state.mapBounds = bounds;
        map.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 0 });
      } else {
        const defaultBounds = new maplibregl.LngLatBounds([-79.406, 43.638], [-79.358, 43.666]);
        state.mapBounds = defaultBounds;
        map.fitBounds(defaultBounds, { padding: 48, duration: 0 });
      }

      declutterMapMarkers(map);
      map.on("zoomend", () => declutterMapMarkers(map));
    });
  }

  async function loadWeekend({ isManualRefresh = false } = {}) {
    const btn = document.getElementById("refresh-btn");
    const btnLabel = btn.querySelector(".refresh-btn-label");
    const status = document.getElementById("refresh-status");

    if (isManualRefresh) {
      btn.disabled = true;
      btn.classList.add("is-loading");
      if (btnLabel) btnLabel.textContent = "Refreshing…";
      status.textContent = "";
    }

    try {
      if (isManualRefresh && state.edition && state.edition.refreshWebhookUrl) {
        await fetch(state.edition.refreshWebhookUrl, { method: "POST" }).catch(() => {});
      }

      const res = await fetch(`${DATA_URL}?v=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const raw = await res.json();

      const prepared = window.WeekendFilters.filterAndPrepareEdition(raw);
      state.edition = prepared;
      state.selectedId = null;

      renderVerdict(prepared);
      renderLists(prepared);
      renderMap(prepared);

      if (isManualRefresh) {
        status.textContent = `Updated · ${nowClockET()}`;
      }
    } catch (err) {
      if (state.edition && isManualRefresh) {
        status.textContent = `Refresh failed (${err.message})`;
      } else {
        document.getElementById("verdict-headline").textContent = "Unable to load weekend brief";
        document.getElementById("verdict-highlight").textContent = `Failed to load data (${err.message}). Click Refresh to try again.`;
        if (isManualRefresh) status.textContent = "Refresh failed";
      }
    } finally {
      if (isManualRefresh) {
        btn.disabled = false;
        btn.classList.remove("is-loading");
        if (btnLabel) btnLabel.textContent = "Refresh";
      }
    }
  }

  function init() {
    document.getElementById("refresh-btn").addEventListener("click", () => {
      loadWeekend({ isManualRefresh: true });
    });
    document.getElementById("map-reset-btn").addEventListener("click", resetMapView);
    loadWeekend({ isManualRefresh: false });
  }

  init();
})();