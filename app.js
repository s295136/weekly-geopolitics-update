(function () {
  "use strict";

  const DATA = window.GEOPOLITICS_DATA;
  const GEO = window.WORLD_GEO;

  if (!DATA || !GEO) {
    console.error("Missing GEOPOLITICS_DATA or WORLD_GEO bundle.");
    return;
  }

  // Natural Earth I projection — exact match to data/world-geo.js
  function neProject(lonDeg, latDeg, width = 1200, height = 620) {
    const lam = (lonDeg * Math.PI) / 180;
    const phi = (latDeg * Math.PI) / 180;
    const phi2 = phi * phi;
    const phi4 = phi2 * phi2;
    const l =
      0.8707 -
      0.131979 * phi2 -
      0.013791 * phi4 +
      0.003971 * (phi4 * phi4 * phi2) -
      0.001529 * (phi4 * phi4 * phi4);
    const d =
      phi *
      (1.007226 +
        0.015085 * phi2 -
        0.044475 * phi4 +
        0.028874 * (phi4 * phi2) -
        0.005916 * (phi4 * phi4));
    const maxX = Math.PI * 0.8707;
    const maxY = 1.42239;
    const scale = Math.min((width - 40) / (2 * maxX), (height - 30) / (2 * maxY));
    const cx = width / 2;
    const cy = height / 2 + 18;
    return [+(cx + lam * l * scale).toFixed(1), +(cy - d * scale).toFixed(1)];
  }

  // Lookup maps
  const regionMap = Object.fromEntries(DATA.regions.map((r) => [r.id, r]));
  const commandMap = Object.fromEntries(DATA.combatantCommands.map((c) => [c.id, c]));
  const hotspotMap = Object.fromEntries(DATA.hotspots.map((h) => [h.id, h]));
  const baseMap = Object.fromEntries(DATA.overseasBases.map((b) => [b.id, b]));

  const RISK_META = {
    critical: { label: "極高風險", color: "#ef4444", badgeClass: "badge-critical" },
    high: { label: "高度警戒", color: "#f97316", badgeClass: "badge-high" },
    elevated: { label: "中度警戒", color: "#eab308", badgeClass: "badge-elevated" },
    watch: { label: "觀察名單", color: "#38bdf8", badgeClass: "badge-direct" }
  };

  const TREND_META = {
    escalating: { label: "▲ 升溫中", badgeClass: "badge-trend-escalating" },
    stable: { label: "● 持續高壓", badgeClass: "badge-trend-stable" },
    "de-escalating": { label: "▼ 趨緩", badgeClass: "badge-trend-de-escalating" }
  };

  const POSTURE_META = {
    direct: { label: "美軍直接部署", badgeClass: "badge-direct" },
    hybrid: { label: "混合（軍援＋協防）", badgeClass: "badge-hybrid" },
    indirect: { label: "間接制衡（無駐軍）", badgeClass: "badge-indirect" }
  };

  // App state
  const state = {
    activeView: "overview",
    mapFilter: "all", // 'all' | regionId | commandId
    showHotspots: true,
    showBases: true,
    changedOnly: false,
    selectedWeekId: DATA.weeklyReports[0].weekId,
    zoom: 1,
    panX: 0,
    panY: 0,
    isDragging: false,
    dragStartX: 0,
    dragStartY: 0,
    dragPanStartX: 0,
    dragPanStartY: 0
  };

  function esc(str) {
    if (str == null) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function svgEl(tag, attrs = {}) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, v);
    }
    return el;
  }

  // Initialize Header & Meta
  function initHeader() {
    document.getElementById("site-title").textContent = DATA.meta.title;
    document.getElementById("site-subtitle").textContent = DATA.meta.subtitle;
    document.getElementById("meta-week").textContent = DATA.meta.currentWeek;
    document.getElementById("meta-updated").textContent = DATA.meta.lastUpdated;
    document.getElementById("meta-schedule").textContent = DATA.meta.updateSchedule;
    document.getElementById("executive-summary").textContent = DATA.meta.executiveSummary;
    document.getElementById("footer-meta").textContent =
      `WEEK ${DATA.meta.currentWeek} · UPDATED ${DATA.meta.lastUpdated} · SOURCE: data/geopolitics.json`;
  }

  // Navigation Tabs
  function switchView(viewId) {
    state.activeView = viewId;
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewId);
    });
    document.querySelectorAll(".view-section").forEach((sec) => {
      sec.classList.toggle("active", sec.id === `view-${viewId}`);
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function initNav() {
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });
    document.getElementById("btn-go-weekly").addEventListener("click", () => switchView("weekly"));
  }

  // KPI Strip
  function renderKPIs() {
    const criticalCount = DATA.hotspots.filter((h) => h.riskLevel === "critical").length;
    const highCount = DATA.hotspots.filter((h) => h.riskLevel === "high").length;
    const escalatingCount = DATA.hotspots.filter((h) => h.trend === "escalating").length;
    const directCount = DATA.hotspots.filter((h) => h.usPosture === "direct").length;
    const indirectCount = DATA.hotspots.filter((h) => h.usPosture === "indirect").length;
    const latestReport = DATA.weeklyReports[0];

    const kpis = [
      {
        label: "全球監控地緣熱點",
        value: DATA.hotspots.length,
        accent: "kpi-accent-critical",
        sub: `極高風險 ${criticalCount} · 高度警戒 ${highCount}`
      },
      {
        label: "本週升溫熱點 / 異動",
        value: escalatingCount,
        accent: "kpi-accent-amber",
        sub: `${latestReport.weekId} 記錄 ${latestReport.changes.length} 項關鍵變化`
      },
      {
        label: "美軍直接部署 vs. 間接制衡",
        value: `${directCount} / ${indirectCount}`,
        accent: "kpi-accent-cyan",
        sub: "另 1 區採混合軍援＋周邊艦隊協防"
      },
      {
        label: "美軍作戰司令部與海外基地",
        value: `${DATA.combatantCommands.length} / ${DATA.overseasBases.length}`,
        accent: "kpi-accent-green",
        sub: "六大地理司令部 · 18 座核心戰略基地"
      }
    ];

    document.getElementById("kpi-grid").innerHTML = kpis
      .map(
        (k) => `
      <div class="kpi-card">
        <div class="kpi-label">${esc(k.label)}</div>
        <div class="kpi-value-row">
          <div class="kpi-value mono ${k.accent}">${esc(k.value)}</div>
        </div>
        <div class="kpi-sub">${esc(k.sub)}</div>
      </div>`
      )
      .join("");
  }

  // Map Filter Bar
  function renderMapFilterBar() {
    const bar = document.getElementById("map-filter-bar");
    const pills = [
      { id: "all", label: "全球總覽" },
      ...DATA.regions.map((r) => ({ id: r.id, label: r.name })),
      ...DATA.combatantCommands.map((c) => ({ id: c.id, label: c.id }))
    ];
    bar.innerHTML = pills
      .map(
        (p) =>
          `<button class="filter-pill ${state.mapFilter === p.id ? "active" : ""}" data-map-filter="${esc(p.id)}">${esc(p.label)}</button>`
      )
      .join("");

    bar.querySelectorAll(".filter-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.mapFilter = btn.dataset.mapFilter;
        bar.querySelectorAll(".filter-pill").forEach((b) => b.classList.toggle("active", b === btn));
        updateMapMarkersVisibility();
      });
    });
  }

  // Interactive SVG World Map
  function initWorldMap() {
    const viewport = document.getElementById("map-viewport");
    viewport.innerHTML = "";

    // 1. Ocean outline
    viewport.appendChild(svgEl("path", { d: GEO.outline, class: "globe-ocean" }));

    // 2. Graticules
    const gratGroup = svgEl("g", { id: "layer-graticules" });
    GEO.graticules.forEach((g) => {
      gratGroup.appendChild(svgEl("path", { d: g.d, class: "graticule" }));
    });
    viewport.appendChild(gratGroup);

    // 3. Countries
    const countryGroup = svgEl("g", { id: "layer-countries" });
    GEO.countries.forEach((c) => {
      const path = svgEl("path", { d: c.d, class: "country-shape" });
      const title = svgEl("title");
      title.textContent = c.name;
      path.appendChild(title);
      countryGroup.appendChild(path);
    });
    viewport.appendChild(countryGroup);

    // 4. Overseas Bases Layer
    const basesGroup = svgEl("g", { id: "svg-layer-bases" });
    DATA.overseasBases.forEach((b) => {
      const [x, y] = neProject(b.coordinates[0], b.coordinates[1]);
      const g = svgEl("g", {
        class: "base-marker",
        "data-id": b.id,
        "data-region": b.regionId,
        "data-command": b.commandId,
        transform: `translate(${x}, ${y})`
      });
      const diamond = svgEl("rect", {
        x: -4,
        y: -4,
        width: 8,
        height: 8,
        transform: "rotate(45)",
        class: "base-diamond",
        filter: "url(#glowCyan)"
      });
      g.appendChild(diamond);

      g.addEventListener("mouseenter", (e) => showMapTooltip(e, "base", b));
      g.addEventListener("mousemove", moveMapTooltip);
      g.addEventListener("mouseleave", hideMapTooltip);
      g.addEventListener("click", (e) => {
        e.stopPropagation();
        openBaseDrawer(b.id);
      });

      basesGroup.appendChild(g);
    });
    viewport.appendChild(basesGroup);

    // 5. Hotspots Layer
    const hotspotsGroup = svgEl("g", { id: "svg-layer-hotspots" });
    const currentWeek = DATA.meta.currentWeek;

    DATA.hotspots.forEach((h) => {
      const [x, y] = neProject(h.coordinates[0], h.coordinates[1]);
      const rm = RISK_META[h.riskLevel] || RISK_META.elevated;
      const isUpdated = h.lastChangedWeek === currentWeek;
      const radius = h.riskLevel === "critical" ? 7.5 : h.riskLevel === "high" ? 6 : 5;

      const g = svgEl("g", {
        class: "hotspot-marker",
        "data-id": h.id,
        "data-region": h.regionId,
        "data-command": h.commandId,
        "data-changed": isUpdated ? "true" : "false",
        transform: `translate(${x}, ${y})`
      });

      // Radar pulse for critical or updated hotspots
      if (h.riskLevel === "critical" || isUpdated) {
        g.appendChild(
          svgEl("circle", {
            r: radius,
            class: "hotspot-pulse",
            stroke: isUpdated && h.riskLevel !== "critical" ? "#facc15" : rm.color
          })
        );
      }

      // Dashed yellow ring if changed in current week
      if (isUpdated) {
        g.appendChild(
          svgEl("circle", {
            r: radius + 4.2,
            class: "hotspot-changed-ring"
          })
        );
      }

      // Main marker circle
      g.appendChild(
        svgEl("circle", {
          r: radius,
          fill: rm.color,
          stroke: "#080c14",
          "stroke-width": 1.6,
          filter: h.riskLevel === "critical" ? "url(#glowRed)" : ""
        })
      );

      // Crisp non-overlapping short callout labels for key flashpoints
      const LABEL_CONFIG = {
        "taiwan-strait": { text: "台海／第一島鏈", dx: 12, dy: 4, anchor: "start" },
        "persian-gulf-hormuz": { text: "荷姆茲海峽", dx: 12, dy: 3, anchor: "start" },
        "israel-palestine-lebanon": { text: "以巴／黎巴嫩", dx: -12, dy: 3, anchor: "end" },
        "red-sea-bab-el-mandeb": { text: "紅海／曼德", dx: 12, dy: -2, anchor: "start" },
        "horn-of-africa": { text: "非洲之角", dx: -12, dy: 12, anchor: "end" },
        "eastern-europe-black-sea": { text: "俄烏／黑海", dx: 12, dy: 3, anchor: "start" },
        "baltic-suwalki-gap": { text: "蘇瓦烏基走廊", dx: -12, dy: -4, anchor: "end" },
        "arctic-greenland": { text: "格陵蘭／北極", dx: 12, dy: 3, anchor: "start" }
      };
      if (LABEL_CONFIG[h.id]) {
        const cfg = LABEL_CONFIG[h.id];
        const label = svgEl("text", {
          x: cfg.dx,
          y: cfg.dy,
          "text-anchor": cfg.anchor,
          class: "marker-label"
        });
        label.textContent = cfg.text;
        g.appendChild(label);
      }

      g.addEventListener("mouseenter", (e) => showMapTooltip(e, "hotspot", h));
      g.addEventListener("mousemove", moveMapTooltip);
      g.addEventListener("mouseleave", hideMapTooltip);
      g.addEventListener("click", (e) => {
        e.stopPropagation();
        openHotspotDrawer(h.id);
      });

      hotspotsGroup.appendChild(g);
    });
    viewport.appendChild(hotspotsGroup);

    setupMapInteractions();
    updateMapTransform();
    updateMapMarkersVisibility();
  }

  function matchesMapFilter(regionId, commandId) {
    if (state.mapFilter === "all") return true;
    return regionId === state.mapFilter || commandId === state.mapFilter;
  }

  function updateMapMarkersVisibility() {
    const hotspotsLayer = document.getElementById("svg-layer-hotspots");
    const basesLayer = document.getElementById("svg-layer-bases");

    hotspotsLayer.style.display = state.showHotspots ? "" : "none";
    basesLayer.style.display = state.showBases ? "" : "none";

    let visibleHotspots = 0;
    hotspotsLayer.querySelectorAll(".hotspot-marker").forEach((el) => {
      const matchFilter = matchesMapFilter(el.dataset.region, el.dataset.command);
      const matchChanged = !state.changedOnly || el.dataset.changed === "true";
      const visible = matchFilter && matchChanged;
      el.classList.toggle("dimmed", !visible);
      el.style.pointerEvents = visible ? "" : "none";
      if (visible && state.showHotspots) visibleHotspots++;
    });

    let visibleBases = 0;
    basesLayer.querySelectorAll(".base-marker").forEach((el) => {
      const matchFilter = matchesMapFilter(el.dataset.region, el.dataset.command);
      const visible = matchFilter && !state.changedOnly;
      el.classList.toggle("dimmed", !visible);
      el.style.pointerEvents = visible ? "" : "none";
      if (visible && state.showBases) visibleBases++;
    });

    document.getElementById("map-zoom-indicator").textContent =
      `${state.zoom.toFixed(1)}x · 顯示 ${visibleHotspots} 熱點 / ${visibleBases} 基地`;
  }

  function updateMapTransform() {
    const viewport = document.getElementById("map-viewport");
    const cx = 600;
    const cy = 310;
    // Transform centered around middle + pan
    const tx = cx - cx * state.zoom + state.panX;
    const ty = cy - cy * state.zoom + state.panY;
    viewport.setAttribute("transform", `translate(${tx.toFixed(1)}, ${ty.toFixed(1)}) scale(${state.zoom.toFixed(3)})`);
    updateMapMarkersVisibility();
  }

  function focusOnCoords(lon, lat, targetZoom = 2.2) {
    const [px, py] = neProject(lon, lat);
    state.zoom = targetZoom;
    state.panX = (600 - px) * targetZoom;
    state.panY = (310 - py) * targetZoom;
    clampPan();
    updateMapTransform();
  }

  function clampPan() {
    const maxPanX = 560 * state.zoom;
    const maxPanY = 300 * state.zoom;
    state.panX = Math.max(-maxPanX, Math.min(maxPanX, state.panX));
    state.panY = Math.max(-maxPanY, Math.min(maxPanY, state.panY));
  }

  function setupMapInteractions() {
    const stage = document.getElementById("map-stage");

    // Layer toggles
    const cbHotspots = document.getElementById("layer-hotspots");
    const cbBases = document.getElementById("layer-bases");
    const cbChanged = document.getElementById("layer-changed-only");

    cbHotspots.addEventListener("change", () => {
      state.showHotspots = cbHotspots.checked;
      document.getElementById("toggle-hotspots-label").classList.toggle("active", state.showHotspots);
      updateMapMarkersVisibility();
    });

    cbBases.addEventListener("change", () => {
      state.showBases = cbBases.checked;
      document.getElementById("toggle-bases-label").classList.toggle("active", state.showBases);
      updateMapMarkersVisibility();
    });

    cbChanged.addEventListener("change", () => {
      state.changedOnly = cbChanged.checked;
      document.getElementById("toggle-changed-label").classList.toggle("active", state.changedOnly);
      updateMapMarkersVisibility();
    });

    // Zoom buttons
    document.getElementById("btn-zoom-in").addEventListener("click", () => {
      state.zoom = Math.min(4.0, +(state.zoom * 1.35).toFixed(2));
      clampPan();
      updateMapTransform();
    });

    document.getElementById("btn-zoom-out").addEventListener("click", () => {
      state.zoom = Math.max(1.0, +(state.zoom / 1.35).toFixed(2));
      if (state.zoom <= 1.02) {
        state.zoom = 1;
        state.panX = 0;
        state.panY = 0;
      } else {
        clampPan();
      }
      updateMapTransform();
    });

    document.getElementById("btn-zoom-reset").addEventListener("click", () => {
      state.zoom = 1;
      state.panX = 0;
      state.panY = 0;
      updateMapTransform();
    });

    // Mouse wheel zoom
    stage.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.15 : 0.87;
        state.zoom = Math.max(1.0, Math.min(4.0, +(state.zoom * factor).toFixed(3)));
        if (state.zoom <= 1.02) {
          state.zoom = 1;
          state.panX = 0;
          state.panY = 0;
        } else {
          clampPan();
        }
        updateMapTransform();
      },
      { passive: false }
    );

    // Drag to pan
    stage.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      state.isDragging = true;
      state.dragStartX = e.clientX;
      state.dragStartY = e.clientY;
      state.dragPanStartX = state.panX;
      state.dragPanStartY = state.panY;
    });

    window.addEventListener("mousemove", (e) => {
      if (!state.isDragging) return;
      const rect = stage.getBoundingClientRect();
      const scaleRatio = 1200 / rect.width;
      state.panX = state.dragPanStartX + (e.clientX - state.dragStartX) * scaleRatio;
      state.panY = state.dragPanStartY + (e.clientY - state.dragStartY) * scaleRatio;
      clampPan();
      updateMapTransform();
    });

    window.addEventListener("mouseup", () => {
      state.isDragging = false;
    });
  }

  // Map Tooltip
  function showMapTooltip(e, type, item) {
    const tip = document.getElementById("map-tooltip");
    if (type === "hotspot") {
      const rm = RISK_META[item.riskLevel];
      const tm = TREND_META[item.trend];
      const pm = POSTURE_META[item.usPosture];
      tip.innerHTML = `
        <div class="tooltip-title">${esc(item.name)}</div>
        <div class="tooltip-meta">
          <span class="badge ${rm.badgeClass}">${rm.label} ${item.riskScore}</span>
          <span class="badge ${tm.badgeClass}">${tm.label}</span>
          <span class="badge ${pm.badgeClass}">${pm.label}</span>
        </div>
        <div class="tooltip-desc">${esc(item.latestStatus)}</div>
      `;
    } else {
      tip.innerHTML = `
        <div class="tooltip-title">◆ ${esc(item.name)}</div>
        <div class="tooltip-meta">
          <span class="badge badge-direct">${esc(item.commandId)}</span>
          <span class="badge badge-indirect">${esc(item.tier)}</span>
        </div>
        <div class="tooltip-desc"><strong>${esc(item.country)}</strong> · ${esc(item.role)}</div>
      `;
    }
    tip.classList.remove("hidden");
    moveMapTooltip(e);
  }

  function moveMapTooltip(e) {
    const stage = document.getElementById("map-stage");
    const tip = document.getElementById("map-tooltip");
    const rect = stage.getBoundingClientRect();
    let x = e.clientX - rect.left + 14;
    let y = e.clientY - rect.top + 14;
    if (x + 285 > rect.width) x = Math.max(8, e.clientX - rect.left - 294);
    if (y + 150 > rect.height) y = Math.max(8, e.clientY - rect.top - 140);
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  }

  function hideMapTooltip() {
    document.getElementById("map-tooltip").classList.add("hidden");
  }

  // Overview Sidebar: Latest Weekly Shifts
  function renderOverviewShifts() {
    const latest = DATA.weeklyReports[0];
    document.getElementById("sidebar-week-range").textContent = `${latest.weekId} · ${latest.dateRange}`;
    const list = document.getElementById("overview-shifts-list");
    list.innerHTML = latest.changes
      .map((ch) => {
        const hs = hotspotMap[ch.hotspotId];
        const deltaBadge =
          ch.delta === "escalating"
            ? '<span class="badge badge-trend-escalating">▲ 升溫</span>'
            : '<span class="badge badge-trend-stable">● 持續警戒</span>';
        return `
        <article class="shift-item" data-hotspot-id="${esc(ch.hotspotId)}">
          <div class="shift-top">
            <span class="badge badge-cat">${esc(ch.category)}</span>
            ${deltaBadge}
          </div>
          <h3 class="shift-title">${esc(ch.title)}</h3>
          <p class="shift-desc">${esc(ch.details)}</p>
          ${hs ? `<div style="margin-top:8px;font-size:11.5px;color:#38bdf8;" class="mono">⌖ ${esc(hs.name)} (${esc(ch.commandId)})</div>` : ""}
        </article>`;
      })
      .join("");

    list.querySelectorAll(".shift-item").forEach((el) => {
      el.addEventListener("click", () => {
        const hid = el.dataset.hotspotId;
        const hs = hotspotMap[hid];
        if (hs) {
          focusOnCoords(hs.coordinates[0], hs.coordinates[1], 2.2);
          openHotspotDrawer(hid);
        }
      });
    });
  }

  // 4 Geopolitical Classifications Strip
  function renderClassifications() {
    const grid = document.getElementById("classifications-grid");
    grid.innerHTML = DATA.classifications
      .map(
        (c) => `
      <div class="class-card">
        <div class="class-en mono">${esc(c.englishTitle)}</div>
        <h3>${esc(c.title)}</h3>
        <p class="class-driver">${esc(c.coreDriver)}</p>
        <div class="class-chips">
          ${c.hotspotIds
            .map((hid) => {
              const hs = hotspotMap[hid];
              if (!hs) return "";
              return `<button class="mini-chip" data-hotspot-id="${esc(hid)}">${esc(hs.name.split("（")[0])}</button>`;
            })
            .join("")}
        </div>
      </div>`
      )
      .join("");

    grid.querySelectorAll(".mini-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        const hs = hotspotMap[btn.dataset.hotspotId];
        if (hs) {
          focusOnCoords(hs.coordinates[0], hs.coordinates[1], 2.1);
          openHotspotDrawer(hs.id);
        }
      });
    });
  }

  // VIEW 2: 19 Hotspots Matrix
  function initHotspotsView() {
    const regionSel = document.getElementById("filter-region");
    DATA.regions.forEach((r) => {
      const opt = document.createElement("option");
      opt.value = r.id;
      opt.textContent = r.name;
      regionSel.appendChild(opt);
    });

    const inputs = ["hotspot-search", "filter-region", "filter-risk", "filter-posture"];
    inputs.forEach((id) => {
      document.getElementById(id).addEventListener("input", renderHotspotsGrid);
      document.getElementById(id).addEventListener("change", renderHotspotsGrid);
    });

    document.getElementById("btn-reset-hotspot-filters").addEventListener("click", () => {
      document.getElementById("hotspot-search").value = "";
      document.getElementById("filter-region").value = "all";
      document.getElementById("filter-risk").value = "all";
      document.getElementById("filter-posture").value = "all";
      renderHotspotsGrid();
    });

    renderHotspotsGrid();
  }

  function renderHotspotsGrid() {
    const q = document.getElementById("hotspot-search").value.trim().toLowerCase();
    const region = document.getElementById("filter-region").value;
    const risk = document.getElementById("filter-risk").value;
    const posture = document.getElementById("filter-posture").value;

    const filtered = DATA.hotspots
      .filter((h) => {
        if (region !== "all" && h.regionId !== region) return false;
        if (risk !== "all" && h.riskLevel !== risk) return false;
        if (posture !== "all" && h.usPosture !== posture) return false;
        if (q) {
          const hay = [
            h.name,
            h.englishName,
            h.summary,
            h.latestStatus,
            h.usDeployment || "",
            h.indirectStrategy || "",
            h.commandId,
            ...(h.keyActors || []),
            ...(h.tags || [])
          ]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.riskScore - a.riskScore);

    document.getElementById("hotspot-count-label").textContent =
      `顯示 ${filtered.length} / ${DATA.hotspots.length} 個熱點（依風險指數排序）`;

    const grid = document.getElementById("hotspot-cards-grid");
    if (!filtered.length) {
      grid.innerHTML = `<div class="panel" style="grid-column:1/-1;padding:32px;text-align:center;color:var(--text-muted);">找不到符合條件的地緣熱點，請調整篩選條件。</div>`;
      return;
    }

    grid.innerHTML = filtered
      .map((h) => {
        const rm = RISK_META[h.riskLevel];
        const tm = TREND_META[h.trend];
        const pm = POSTURE_META[h.usPosture];
        const reg = regionMap[h.regionId];
        const updatedNow = h.lastChangedWeek === DATA.meta.currentWeek;

        return `
        <article class="hotspot-card" data-hotspot-id="${esc(h.id)}">
          <div class="hotspot-card-top">
            <div>
              <h3 class="hotspot-card-title">${esc(h.name)}</h3>
              <div class="hotspot-card-en mono">${esc(h.englishName)}</div>
            </div>
            <div class="risk-score-box">
              <div class="risk-score-num mono" style="color:${rm.color}">${h.riskScore}</div>
              <div class="risk-score-lbl mono">RISK</div>
            </div>
          </div>

          <div class="card-badges">
            <span class="badge ${rm.badgeClass}">${rm.label}</span>
            <span class="badge ${tm.badgeClass}">${tm.label}</span>
            <span class="badge ${pm.badgeClass}">${pm.label}</span>
            ${updatedNow ? `<span class="badge" style="background:rgba(250,204,21,0.16);color:#facc15;border:1px solid rgba(250,204,21,0.35);">★ 本週異動</span>` : ""}
          </div>

          <p class="card-summary">${esc(h.summary)}</p>

          <div class="card-latest ${updatedNow ? "updated-this-week" : ""}">
            <strong>最新態勢：</strong>${esc(h.latestStatus)}
          </div>

          <div class="card-footer">
            <span>${esc(reg ? reg.name : h.regionId)} · <span class="mono">${esc(h.commandId)}</span></span>
            <span style="color:var(--accent-cyan);font-weight:600;">詳情 →</span>
          </div>
        </article>`;
      })
      .join("");

    grid.querySelectorAll(".hotspot-card").forEach((card) => {
      card.addEventListener("click", () => openHotspotDrawer(card.dataset.hotspotId));
    });
  }

  // VIEW 3: 6 Combatant Commands
  function renderCommandsView() {
    const grid = document.getElementById("commands-grid");
    grid.innerHTML = DATA.combatantCommands
      .map((c) => {
        const basesInCmd = DATA.overseasBases.filter((b) => b.commandId === c.id);
        return `
        <article class="command-card" style="border-top-color:${c.color}">
          <div class="command-head">
            <h3>${esc(c.name)}</h3>
            <span class="command-code mono" style="color:${c.color}">${esc(c.id)}</span>
          </div>
          <div class="command-kv"><strong>總部位置：</strong>${esc(c.hq)}</div>
          <div class="command-kv"><strong>管轄責任區 (AOR)：</strong>${esc(c.aor)}</div>
          <div class="command-kv"><strong>核心戰略任務：</strong>${esc(c.mission)}</div>
          <div class="command-kv"><strong>主力軍種編制：</strong>${esc(c.mainForces)}</div>
          <div class="command-kv">
            <strong>涵蓋熱點（${c.coveredHotspots.length}）：</strong>
            <div class="command-hotspots">
              ${c.coveredHotspots
                .map((hid) => {
                  const hs = hotspotMap[hid];
                  return hs
                    ? `<button class="mini-chip" data-hotspot-id="${esc(hid)}">${esc(hs.name.split("（")[0])}</button>`
                    : "";
                })
                .join("")}
            </div>
          </div>
          <div class="command-kv" style="margin-top:4px;font-size:12px;color:var(--text-muted);">
            轄下收錄主要海外基地：<strong style="color:var(--text-primary);">${basesInCmd.length} 座</strong>
          </div>
        </article>`;
      })
      .join("");

    grid.querySelectorAll(".mini-chip").forEach((btn) => {
      btn.addEventListener("click", () => openHotspotDrawer(btn.dataset.hotspotId));
    });

    document.getElementById("command-logic-grid").innerHTML = DATA.commandLogic
      .map(
        (l) => `
      <div class="logic-card">
        <h3>${esc(l.title)}</h3>
        <p>${esc(l.content)}</p>
      </div>`
      )
      .join("");
  }

  // VIEW 4: 18 Overseas Bases
  function initBasesView() {
    const cmdSel = document.getElementById("filter-base-command");
    DATA.combatantCommands.forEach((c) => {
      const opt = document.createElement("option");
      opt.value = c.id;
      opt.textContent = `${c.name} (${c.id})`;
      cmdSel.appendChild(opt);
    });

    ["base-search", "filter-base-command", "filter-base-tier"].forEach((id) => {
      document.getElementById(id).addEventListener("input", renderBasesTable);
      document.getElementById(id).addEventListener("change", renderBasesTable);
    });

    renderBasesTable();
  }

  function renderBasesTable() {
    const q = document.getElementById("base-search").value.trim().toLowerCase();
    const cmd = document.getElementById("filter-base-command").value;
    const tier = document.getElementById("filter-base-tier").value;

    const filtered = DATA.overseasBases.filter((b) => {
      if (cmd !== "all" && b.commandId !== cmd) return false;
      if (tier !== "all" && b.tier !== tier) return false;
      if (q) {
        const hay = [b.name, b.englishName, b.country, b.branch, b.role, b.details, b.recentActivity, b.commandId]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const tbody = document.getElementById("bases-table-body");
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--text-muted);">找不到符合條件的海外基地。</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered
      .map((b) => {
        const tierClass =
          b.tier === "永久性大型基地" ? "badge-direct" : b.tier === "前沿作戰基地" ? "badge-high" : "badge-indirect";
        return `
        <tr data-base-id="${esc(b.id)}">
          <td class="base-name-cell">
            <strong>${esc(b.name)}</strong>
            <span class="mono">${esc(b.englishName)}</span>
          </td>
          <td>${esc(b.country)}</td>
          <td>
            <div class="mono" style="color:var(--accent-cyan);font-size:12px;">${esc(b.commandId)}</div>
            <div style="font-size:12px;color:var(--text-secondary);">${esc(b.branch)}</div>
          </td>
          <td><span class="badge ${tierClass}">${esc(b.tier)}</span></td>
          <td>${esc(b.role)}</td>
          <td style="color:var(--text-secondary);font-size:12.5px;">${esc(b.recentActivity)}</td>
        </tr>`;
      })
      .join("");

    tbody.querySelectorAll("tr[data-base-id]").forEach((tr) => {
      tr.addEventListener("click", () => openBaseDrawer(tr.dataset.baseId));
    });
  }

  // VIEW 5: Weekly Archive & Indirect Strategies
  function initWeeklyView() {
    const sel = document.getElementById("weekly-archive-select");
    sel.innerHTML = DATA.weeklyReports
      .map((r) => `<option value="${esc(r.weekId)}">${esc(r.weekId)} (${esc(r.dateRange)})</option>`)
      .join("");
    sel.addEventListener("change", () => {
      state.selectedWeekId = sel.value;
      renderWeeklyReport();
    });

    renderWeeklyReport();

    document.getElementById("indirect-strategies-list").innerHTML = DATA.indirectStrategies
      .map(
        (s) => `
      <div class="strategy-item">
        <div class="strategy-head">
          <span class="strategy-num mono">${esc(s.number)}</span>
          <h3>${esc(s.title)}</h3>
        </div>
        <div class="strategy-sub">${esc(s.subtitle)}</div>
        <p class="strategy-purpose">${esc(s.purpose)}</p>
        <div style="font-size:11.5px;color:var(--text-muted);margin-bottom:6px;">
          適用熱點：${esc(s.applicableRegions.join("、"))}
        </div>
        <div class="strategy-tools">
          ${s.tools.map((t) => `<span class="tool-tag">${esc(t)}</span>`).join("")}
        </div>
      </div>`
      )
      .join("");
  }

  function renderWeeklyReport() {
    const report = DATA.weeklyReports.find((r) => r.weekId === state.selectedWeekId) || DATA.weeklyReports[0];
    const container = document.getElementById("weekly-report-container");

    container.innerHTML = `
      <div class="report-header">
        <div class="report-meta-row">
          <span class="badge badge-direct mono">${esc(report.weekId)}</span>
          <span class="mono" style="font-size:12px;color:var(--text-muted);">${esc(report.dateRange)}</span>
          <span class="mono" style="font-size:12px;color:var(--text-muted);">發布：${esc(report.publishedAt)}</span>
        </div>
        <h3 class="report-headline">${esc(report.headline)}</h3>
        <p class="report-summary">${esc(report.summary)}</p>
      </div>
      <div class="timeline-feed">
        ${report.changes
          .map((ch) => {
            const hs = hotspotMap[ch.hotspotId];
            return `
            <article class="timeline-card ${ch.impact === "high" ? "impact-high" : ""}">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  <span class="badge badge-cat">${esc(ch.category)}</span>
                  <span class="badge badge-indirect mono">${esc(ch.commandId)}</span>
                  ${ch.impact === "high" ? '<span class="badge badge-critical">高戰略衝擊</span>' : '<span class="badge badge-high">中度衝擊</span>'}
                </div>
                ${hs ? `<button class="text-btn btn-locate-hotspot" data-hotspot-id="${esc(hs.id)}">⌖ 在地圖檢視 ${esc(hs.name.split("（")[0])}</button>` : ""}
              </div>
              <h4>${esc(ch.title)}</h4>
              <p>${esc(ch.details)}</p>
              <div class="implication-box">
                <strong>戰略解讀：</strong>${esc(ch.implication)}
              </div>
            </article>`;
          })
          .join("")}
      </div>
    `;

    container.querySelectorAll(".btn-locate-hotspot").forEach((btn) => {
      btn.addEventListener("click", () => {
        const hs = hotspotMap[btn.dataset.hotspotId];
        if (hs) {
          switchView("overview");
          setTimeout(() => {
            focusOnCoords(hs.coordinates[0], hs.coordinates[1], 2.3);
            openHotspotDrawer(hs.id);
          }, 120);
        }
      });
    });
  }

  // Slide-Over Dossier Drawer
  function openHotspotDrawer(hotspotId) {
    const h = hotspotMap[hotspotId];
    if (!h) return;

    const rm = RISK_META[h.riskLevel];
    const tm = TREND_META[h.trend];
    const pm = POSTURE_META[h.usPosture];
    const reg = regionMap[h.regionId];
    const cmd = commandMap[h.commandId];
    const relatedBases = DATA.overseasBases.filter((b) => b.commandId === h.commandId);
    const relatedChanges = [];
    DATA.weeklyReports.forEach((r) => {
      r.changes.forEach((ch) => {
        if (ch.hotspotId === h.id) relatedChanges.push({ weekId: r.weekId, ...ch });
      });
    });

    document.getElementById("drawer-kicker").textContent =
      `HOTSPOT DOSSIER · ${reg ? reg.name : h.regionId} · ${h.commandId}`;
    document.getElementById("drawer-title").textContent = h.name;
    document.getElementById("drawer-subtitle").textContent =
      `${h.englishName} · 座標 ${h.coordinates[1].toFixed(1)}°N, ${h.coordinates[0].toFixed(1)}°E`;

    const updatedNow = h.lastChangedWeek === DATA.meta.currentWeek;

    document.getElementById("drawer-body").innerHTML = `
      <div class="card-badges">
        <span class="badge ${rm.badgeClass}">${rm.label} (${h.riskScore}/100)</span>
        <span class="badge ${tm.badgeClass}">${tm.label}</span>
        <span class="badge ${pm.badgeClass}">${esc(h.usPostureLabel)}</span>
      </div>

      <div class="drawer-section">
        <h3>綜合風險評級</h3>
        <div style="display:flex;justify-content:space-between;align-items:baseline;">
          <span style="font-size:13px;color:var(--text-secondary);">衝突與地緣外溢強度指數</span>
          <span class="mono" style="font-size:20px;font-weight:700;color:${rm.color};">${h.riskScore} / 100</span>
        </div>
        <div class="score-bar-track">
          <div class="score-bar-fill" style="width:${h.riskScore}%;background:${rm.color};"></div>
        </div>
      </div>

      <div class="drawer-section ${updatedNow ? "highlight-week" : ""}">
        <h3>${updatedNow ? `★ 最新每週態勢 (${DATA.meta.currentWeek})` : "最新局勢摘要"}</h3>
        <p>${esc(h.latestStatus)}</p>
      </div>

      <div class="drawer-section">
        <h3>地緣戰略背景與核心驅動</h3>
        <p style="margin-bottom:8px;">${esc(h.summary)}</p>
        <p><strong>核心驅動：</strong>${esc(h.coreDrivers)}</p>
        <div class="class-chips" style="margin-top:10px;">
          ${(h.keyActors || []).map((a) => `<span class="tool-tag">${esc(a)}</span>`).join("")}
        </div>
      </div>

      <div class="drawer-section">
        <h3>美軍直接部署兵力（${cmd ? esc(cmd.name) : esc(h.commandId)}）</h3>
        <p>${h.usDeployment ? esc(h.usDeployment) : "美國未在此區域常駐大規模地面作戰部隊，改採離岸與間接制衡策略。"}</p>
      </div>

      <div class="drawer-section">
        <h3>美國間接制衡與盟邦戰略</h3>
        <p>${esc(h.indirectStrategy)}</p>
      </div>

      ${
        relatedChanges.length
          ? `<div class="drawer-section">
              <h3>歷史每週異動紀錄（${relatedChanges.length}）</h3>
              ${relatedChanges
                .map(
                  (c) => `
                <div style="padding:8px 0;border-bottom:1px solid rgba(148,163,184,0.12);">
                  <div class="mono" style="font-size:11px;color:#facc15;">${esc(c.weekId)} · ${esc(c.category)}</div>
                  <div style="font-weight:600;color:var(--text-primary);margin:2px 0 4px;">${esc(c.title)}</div>
                  <p style="font-size:12.5px;">${esc(c.details)}</p>
                </div>`
                )
                .join("")}
            </div>`
          : ""
      }

      <div class="drawer-section">
        <h3>同戰區美軍關鍵基地（${esc(h.commandId)}）</h3>
        <div class="class-chips">
          ${relatedBases
            .map((b) => `<button class="mini-chip drawer-base-link" data-base-id="${esc(b.id)}">◆ ${esc(b.name)}</button>`)
            .join("")}
        </div>
      </div>
    `;

    document.querySelectorAll(".drawer-base-link").forEach((btn) => {
      btn.addEventListener("click", () => openBaseDrawer(btn.dataset.baseId));
    });

    showDrawer();
  }

  function openBaseDrawer(baseId) {
    const b = baseMap[baseId];
    if (!b) return;
    const cmd = commandMap[b.commandId];

    document.getElementById("drawer-kicker").textContent = `U.S. OVERSEAS BASE · ${b.commandId} · ${b.tier}`;
    document.getElementById("drawer-title").textContent = b.name;
    document.getElementById("drawer-subtitle").textContent =
      `${b.englishName} · ${b.country} · ${b.coordinates[1].toFixed(2)}°N, ${b.coordinates[0].toFixed(2)}°E`;

    document.getElementById("drawer-body").innerHTML = `
      <div class="card-badges">
        <span class="badge badge-direct">${esc(b.commandId)}</span>
        <span class="badge badge-indirect">${esc(b.branch)}</span>
        <span class="badge badge-high">${esc(b.tier)}</span>
      </div>

      <div class="drawer-section">
        <h3>核心戰略定位</h3>
        <p><strong>${esc(b.role)}</strong></p>
        <p style="margin-top:8px;">${esc(b.details)}</p>
      </div>

      <div class="drawer-section highlight-week">
        <h3>最新部署與活動動態</h3>
        <p>${esc(b.recentActivity)}</p>
      </div>

      ${
        cmd
          ? `<div class="drawer-section">
              <h3>隸屬作戰司令部：${esc(cmd.name)} (${esc(cmd.id)})</h3>
              <p style="margin-bottom:6px;"><strong>總部：</strong>${esc(cmd.hq)}</p>
              <p>${esc(cmd.mission)}</p>
            </div>`
          : ""
      }
    `;

    showDrawer();
  }

  function showDrawer() {
    document.getElementById("drawer-backdrop").classList.remove("hidden");
    document.getElementById("detail-drawer").classList.remove("hidden");
  }

  function closeDrawer() {
    document.getElementById("drawer-backdrop").classList.add("hidden");
    document.getElementById("detail-drawer").classList.add("hidden");
  }

  function initDrawer() {
    document.getElementById("btn-close-drawer").addEventListener("click", closeDrawer);
    document.getElementById("drawer-backdrop").addEventListener("click", closeDrawer);
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeDrawer();
    });
  }

  // Bootstrap
  initHeader();
  initNav();
  renderKPIs();
  renderMapFilterBar();
  initWorldMap();
  renderOverviewShifts();
  renderClassifications();
  initHotspotsView();
  renderCommandsView();
  initBasesView();
  initWeeklyView();
  initDrawer();
})();
