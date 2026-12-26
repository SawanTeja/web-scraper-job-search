(() => {
  "use strict";

  const PAGE_SIZE = 25;
  const SAVED_STORAGE_KEY = "ats_showcase_saved_urls_v1";

  const PALETTE = [
    "#2c3459",
    "#47538a",
    "#7381c4",
    "#9ca7de",
    "#c2caf0",
    "#dce1f8",
    "#6370ab",
  ];

  const state = {
    stats: null,
    jobs: [],
    filtered: [],
    visibleCount: PAGE_SIZE,
    query: "",
    scope: "ALL",
    rank: "ALL",
    platform: "ALL",
    sort: "best",
    savedUrls: new Set(),
    activeModalJob: null,
    showRawJson: false,
  };

  const els = {
    kpiIndexed: document.getElementById("kpi-indexed"),
    kpiCompanies: document.getElementById("kpi-companies"),
    kpiReviewed: document.getElementById("kpi-reviewed"),
    kpiMatches: document.getElementById("kpi-matches"),
    syncPeriod: document.getElementById("sync-period"),
    syncStamp: document.getElementById("sync-stamp"),
    repoLink: document.getElementById("repo-link"),
    allocationDonut: document.getElementById("allocation-donut"),
    atsBarsChart: document.getElementById("ats-bars-chart"),
    funnelBarsChart: document.getElementById("funnel-bars-chart"),
    volumeLegend: document.getElementById("volume-legend"),
    volumeDonut: document.getElementById("volume-donut"),
    pillZeroToken: document.getElementById("pill-zero-token"),
    pillLlmPct: document.getElementById("pill-llm-pct"),
    pillFresh: document.getElementById("pill-fresh"),
    pillTracked: document.getElementById("pill-tracked"),
    pillPlatforms: document.getElementById("pill-platforms"),
    publishedBarsChart: document.getElementById("published-bars-chart"),
    timelineSplineChart: document.getElementById("timeline-spline-chart"),
    highestYieldList: document.getElementById("highest-yield-list"),
    archToggleBtn: document.getElementById("arch-toggle-btn"),
    archDrawer: document.getElementById("arch-drawer"),
    searchInput: document.getElementById("search-input"),
    rankSelect: document.getElementById("rank-select"),
    platformSelect: document.getElementById("platform-select"),
    sortSelect: document.getElementById("sort-select"),
    scopePills: document.getElementById("scope-pills"),
    resultsSummary: document.getElementById("results-summary"),
    resetFiltersBtn: document.getElementById("reset-filters-btn"),
    jobsList: document.getElementById("jobs-list"),
    emptyState: document.getElementById("empty-state"),
    emptyResetBtn: document.getElementById("empty-reset-btn"),
    loadMoreWrap: document.getElementById("load-more-wrap"),
    loadMoreBtn: document.getElementById("load-more-btn"),
    footerDateRange: document.getElementById("footer-date-range"),
    tooltip: document.getElementById("chart-tooltip"),
    modal: document.getElementById("job-modal"),
    modalBadges: document.getElementById("modal-badges"),
    modalTitle: document.getElementById("modal-title"),
    modalCompany: document.getElementById("modal-company"),
    modalBody: document.getElementById("modal-body"),
    modalClose: document.getElementById("modal-close"),
    modalJsonToggle: document.getElementById("modal-json-toggle"),
    modalSaveBtn: document.getElementById("modal-save-btn"),
    modalApplyLink: document.getElementById("modal-apply-link"),
  };

  function fmtInt(n) {
    return Number(n || 0).toLocaleString();
  }

  function fmtShort(n) {
    const val = Number(n || 0);
    if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
    if (val >= 1_000) return `${(val / 1_000).toFixed(val >= 10_000 ? 0 : 1)}k`;
    return String(val);
  }

  function titleCase(str) {
    const s = String(str || "");
    const map = {
      bamboohr: "BambooHR",
      smartrecruiters: "SmartRecruiters",
      paylocity: "Paylocity",
      jazzhr: "JazzHR",
      adp: "ADP",
      greenhouse: "Greenhouse",
      workday: "Workday",
      personio: "Personio",
      breezy: "Breezy",
      teamtailor: "Teamtailor",
      ashby: "Ashby",
      recruitee: "Recruitee",
      rippling: "Rippling",
      jobvite: "Jobvite",
      lever: "Lever",
      oraclecloud: "Oracle",
      workable: "Workable",
      keka: "Keka",
      icims: "iCIMS",
    };
    return map[s.toLowerCase()] || (s ? s[0].toUpperCase() + s.slice(1) : "Direct");
  }

  function shortLabel(str, maxLen = 8) {
    const t = titleCase(str);
    return t.length > maxLen ? `${t.slice(0, maxLen - 1)}.` : t;
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeUrl(url) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed.href;
    } catch (_) {}
    return "#";
  }

  function fmtDateShort(iso) {
    if (!iso) return "—";
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso.slice(0, 10);
    return dt.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }

  function fmtRelative(iso) {
    if (!iso) return "Unknown";
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    const mins = Math.floor((Date.now() - dt.getTime()) / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days < 30) return `${days}d ago`;
    return dt.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  }

  function loadSaved() {
    try {
      const raw = localStorage.getItem(SAVED_STORAGE_KEY);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) state.savedUrls = new Set(arr);
      }
    } catch (_) {}
  }

  function saveSaved() {
    try {
      localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify([...state.savedUrls]));
    } catch (_) {}
  }

  function bindTooltips(container) {
    container.querySelectorAll("[data-tip]").forEach((el) => {
      el.addEventListener("mouseenter", (e) => {
        els.tooltip.textContent = el.getAttribute("data-tip");
        els.tooltip.classList.remove("hidden");
        moveTooltip(e);
      });
      el.addEventListener("mousemove", moveTooltip);
      el.addEventListener("mouseleave", () => {
        els.tooltip.classList.add("hidden");
      });
    });
  }

  function moveTooltip(e) {
    const pad = 12;
    const rect = els.tooltip.getBoundingClientRect();
    let x = e.clientX + pad;
    let y = e.clientY - rect.height - 10;
    if (x + rect.width > window.innerWidth - 10) x = e.clientX - rect.width - pad;
    if (y < 10) y = e.clientY + pad;
    els.tooltip.style.left = `${x}px`;
    els.tooltip.style.top = `${y}px`;
  }

  /* ======================================================
     SVG CHART BUILDERS (ZERO EXTERNAL CHART LIBRARIES)
     ====================================================== */
  function polarToCartesian(cx, cy, r, angleDeg) {
    const rad = ((angleDeg - 90) * Math.PI) / 180;
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
  }

  function donutArcPath(cx, cy, rOuter, rInner, startAngle, endAngle) {
    const span = Math.max(endAngle - startAngle, 0.2);
    const largeArc = span > 180 ? 1 : 0;
    const p1 = polarToCartesian(cx, cy, rOuter, startAngle);
    const p2 = polarToCartesian(cx, cy, rOuter, startAngle + span);
    const p3 = polarToCartesian(cx, cy, rInner, startAngle + span);
    const p4 = polarToCartesian(cx, cy, rInner, startAngle);
    return [
      `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
      `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
      `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
      `A ${rInner} ${rInner} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
      "Z",
    ].join(" ");
  }

  // Top-right overlapping donut with callout labels
  function renderAllocationDonut(stats) {
    const f = stats.funnel || {};
    const total = Math.max(f.scraped || 1, 1);
    const senior = f.senior_filtered || 0;
    const nonTech = f.non_tech_filtered || 0;
    const expired = f.expired_pruned || 0;
    const rest = Math.max(total - senior - nonTech - expired, 0);

    const slices = [
      { label: "Senior", value: senior, color: "#323b66" },
      { label: "Non-Tech", value: nonTech, color: "#7b88cc" },
      { label: "Expired", value: expired, color: "#b6bff0" },
      { label: "Geo & AI", value: rest, color: "#dfe4fa" },
    ].filter((s) => s.value > 0);

    const cx = 160;
    const cy = 84;
    const rOut = 62;
    const rIn = 35;

    let angle = 0;
    const paths = [];
    const callouts = [];

    slices.forEach((s, idx) => {
      const pct = (s.value / total) * 100;
      const sweep = (s.value / total) * 359.6;
      const mid = angle + sweep / 2;
      const d = donutArcPath(cx, cy, rOut, rIn, angle, angle + sweep);
      paths.push(
        `<path d="${d}" fill="${s.color}" class="chart-hover-target" data-tip="${esc(s.label)}: ${fmtInt(s.value)} (${pct.toFixed(1)}%)"></path>`
      );

      // Clean callout placement on left/right
      const pEdge = polarToCartesian(cx, cy, rOut + 2, mid);
      const isRight = Math.sin((mid * Math.PI) / 180) >= 0;
      const boxW = 68;
      const boxH = 30;
      const boxX = isRight ? 242 : 10;
      const ySlotsRight = [18, 108];
      const ySlotsLeft = [110, 20];
      const boxY = isRight
        ? ySlotsRight[idx % ySlotsRight.length]
        : ySlotsLeft[idx % ySlotsLeft.length];
      const anchorX = isRight ? boxX : boxX + boxW;
      const anchorY = boxY + boxH / 2;

      callouts.push(`
        <line x1="${pEdge.x.toFixed(1)}" y1="${pEdge.y.toFixed(1)}" x2="${anchorX}" y2="${anchorY}" stroke="#b8c0dc" stroke-width="1"></line>
        <rect x="${boxX}" y="${boxY}" width="${boxW}" height="${boxH}" rx="4" fill="#ffffff" stroke="#d5dbed" stroke-width="1"></rect>
        <text x="${boxX + boxW / 2}" y="${boxY + 12.5}" text-anchor="middle" font-size="8.8" font-weight="600" fill="#2b3358">${esc(s.label)}</text>
        <text x="${boxX + boxW / 2}" y="${boxY + 23.5}" text-anchor="middle" font-size="8.5" font-weight="700" fill="#5d6aa4">${pct.toFixed(0)}%</text>
      `);

      angle += sweep;
    });

    els.allocationDonut.innerHTML = `
      <svg viewBox="0 0 320 164" role="img" aria-label="Filter allocation donut">
        ${paths.join("")}
        ${callouts.join("")}
      </svg>
    `;
    bindTooltips(els.allocationDonut);
  }

  // Row 2 Col 1: Vertical column chart (Top ATS Boards)
  function renderAtsBars(stats) {
    const plats = (stats.platforms || []).slice(0, 6);
    if (!plats.length) return;

    const maxVal = Math.max(...plats.map((p) => p.companies), 1);
    const niceMax = Math.ceil(maxVal / 5000) * 5000 || maxVal;
    const W = 280;
    const H = 190;
    const padL = 38;
    const padR = 10;
    const padT = 10;
    const padB = 34;
    const chartW = W - padL - padR;
    const chartH = H - padT - padB;

    const gridLines = [];
    for (let i = 0; i <= 5; i++) {
      const val = (niceMax / 5) * i;
      const y = padT + chartH - (chartH * i) / 5;
      gridLines.push(`
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#e6eaf4" stroke-width="1"></line>
        <text x="${padL - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="8.5" fill="#7c85a2">${fmtShort(Math.round(val))}</text>
      `);
    }

    const slot = chartW / plats.length;
    const barW = Math.min(18, slot * 0.45);
    const bars = plats.map((p, idx) => {
      const h = Math.max((p.companies / niceMax) * chartH, 3);
      const x = padL + idx * slot + (slot - barW) / 2;
      const y = padT + chartH - h;
      const lbl = shortLabel(p.platform, 7);
      return `
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="#343e6b" class="chart-hover-target" data-tip="${esc(titleCase(p.platform))}: ${fmtInt(p.companies)} boards (${fmtInt(p.jobs)} jobs)"></rect>
        <text x="${(x + barW / 2).toFixed(1)}" y="${H - 14}" text-anchor="middle" font-size="8" font-weight="500" fill="#5e6785">${esc(lbl)}</text>
      `;
    });

    els.atsBarsChart.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="ATS platforms column chart">
        ${gridLines.join("")}
        ${bars.join("")}
      </svg>
    `;
    bindTooltips(els.atsBarsChart);
  }

  // Row 2 Col 2: Signature Navy Horizontal Paired Bar Card (Pipeline Funnel)
  function renderFunnelNavyBars(stats) {
    const f = stats.funnel || {};
    const total = Math.max(f.scraped || 1, 1);

    const rows = [
      { label: "LLM Eval", val: f.ai_evaluated || 0 },
      { label: "Deep JD", val: f.deep_jd_filtered || 0 },
      { label: "Geo", val: f.geo_filtered || 0 },
      { label: "Expired", val: f.expired_pruned || 0 },
      { label: "Non-Tech", val: f.non_tech_filtered || 0 },
      { label: "Senior", val: f.senior_filtered || 0 },
    ];

    const maxVal = Math.max(...rows.map((r) => r.val), 1);
    const niceMax = Math.ceil(maxVal / 200000) * 200000 || maxVal;
    const W = 320;
    const H = 192;
    const padL = 62;
    const padR = 14;
    const padT = 8;
    const padB = 26;
    const chartW = W - padL - padR;
    const chartH = H - padT - padB;

    const vLines = [];
    for (let i = 0; i <= 4; i++) {
      const val = (niceMax / 4) * i;
      const x = padL + (chartW * i) / 4;
      vLines.push(`
        <line x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${padT + chartH}" stroke="rgba(255,255,255,0.14)" stroke-width="1"></line>
        <text x="${x.toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="8.2" fill="rgba(220,226,248,0.75)">${fmtShort(Math.round(val))}</text>
      `);
    }

    const rowH = chartH / rows.length;
    const bars = rows.map((r, idx) => {
      const yBase = padT + idx * rowH + rowH * 0.22;
      const wPrimary = Math.max((r.val / niceMax) * chartW, 4);
      const pct = (r.val / total) * 100;
      const wSecondary = Math.max((pct / 100) * chartW, 3);
      return `
        <text x="${padL - 8}" y="${(yBase + 10).toFixed(1)}" text-anchor="end" font-size="8.5" font-weight="500" fill="rgba(240,244,255,0.92)">${esc(r.label)}</text>
        <rect x="${padL}" y="${yBase.toFixed(1)}" width="${wPrimary.toFixed(1)}" height="7.5" rx="2" fill="#ffffff" class="chart-hover-target" data-tip="${esc(r.label)}: ${fmtInt(r.val)} roles (${pct.toFixed(2)}% of total)"></rect>
        <rect x="${padL}" y="${(yBase + 9).toFixed(1)}" width="${wSecondary.toFixed(1)}" height="6" rx="2" fill="#9ca7e3" class="chart-hover-target" data-tip="${esc(r.label)} share of 2M+ scraped: ${pct.toFixed(2)}%"></rect>
      `;
    });

    els.funnelBarsChart.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Pipeline filter funnel bars">
        ${vLines.join("")}
        ${bars.join("")}
      </svg>
    `;
    bindTooltips(els.funnelBarsChart);
  }

  // Row 2 Col 3: ATS Job Volume Donut + Left Legend
  function renderVolumeDonut(stats) {
    const plats = [...(stats.platforms || [])].sort((a, b) => (b.jobs || 0) - (a.jobs || 0));
    const top = plats.slice(0, 6);
    const otherJobs = plats.slice(6).reduce((acc, p) => acc + (p.jobs || 0), 0);
    const slices = top.map((p, i) => ({
      label: titleCase(p.platform),
      value: p.jobs || p.companies || 0,
      color: PALETTE[i % PALETTE.length],
    }));
    if (otherJobs > 0) {
      slices.push({ label: "Other", value: otherJobs, color: "#dce1f7" });
    }

    const total = Math.max(slices.reduce((a, s) => a + s.value, 0), 1);

    els.volumeLegend.innerHTML = slices
      .map(
        (s) => `
        <li>
          <span class="legend-box" style="background:${s.color}"></span>
          <span>${esc(s.label)}</span>
          <span class="legend-val">${fmtShort(s.value)}</span>
        </li>
      `
      )
      .join("");

    const cx = 82;
    const cy = 82;
    const rOut = 68;
    const rIn = 40;
    let angle = 0;
    const arcs = slices
      .filter((s) => s.value > 0)
      .map((s) => {
        const sweep = (s.value / total) * 359.6;
        const pct = (s.value / total) * 100;
        const d = donutArcPath(cx, cy, rOut, rIn, angle, angle + sweep);
        angle += sweep;
        return `<path d="${d}" fill="${s.color}" class="chart-hover-target" data-tip="${esc(s.label)}: ${fmtInt(s.value)} jobs (${pct.toFixed(1)}%)"></path>`;
      });

    els.volumeDonut.innerHTML = `
      <svg viewBox="0 0 164 164" role="img" aria-label="Job volume by ATS donut">
        ${arcs.join("")}
      </svg>
    `;
    bindTooltips(els.volumeDonut);
  }

  // Row 3 Col 1: Published Mix Grouped Bar Chart
  function renderPublishedBars(stats) {
    const pub = stats.published || {};
    const groups = [
      { label: "Total", a: pub.total || 0, b: pub.high || 0, tipA: "Published", tipB: "High Rank" },
      { label: "Active", a: pub.active || 0, b: pub.tracked || 0, tipA: "Active", tipB: "Tracked" },
      { label: "Fresh", a: pub.fresh || 0, b: pub.medium || 0, tipA: "Fresh", tipB: "Medium" },
    ];

    const maxVal = Math.max(...groups.flatMap((g) => [g.a, g.b]), 10);
    const step = maxVal <= 40 ? 10 : maxVal <= 200 ? 50 : maxVal <= 1200 ? 300 : Math.ceil(maxVal / 4 / 100) * 100;
    const niceMax = step * 4;
    const W = 230;
    const H = 175;
    const padL = 34;
    const padR = 10;
    const padT = 10;
    const padB = 30;
    const chartW = W - padL - padR;
    const chartH = H - padT - padB;

    const grids = [];
    for (let i = 0; i <= 4; i++) {
      const val = (niceMax / 4) * i;
      const y = padT + chartH - (chartH * i) / 4;
      grids.push(`
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#e6eaf4" stroke-width="1"></line>
        <text x="${padL - 5}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="8.2" fill="#7c85a2">${fmtShort(Math.round(val))}</text>
      `);
    }

    const slot = chartW / groups.length;
    const bw = 13;
    const bars = groups.map((g, idx) => {
      const cx = padL + idx * slot + slot / 2;
      const ha = Math.max((g.a / niceMax) * chartH, 3);
      const hb = Math.max((g.b / niceMax) * chartH, 3);
      return `
        <rect x="${(cx - bw - 2).toFixed(1)}" y="${(padT + chartH - ha).toFixed(1)}" width="${bw}" height="${ha.toFixed(1)}" rx="2.5" fill="#b4bee9" class="chart-hover-target" data-tip="${esc(g.tipA)}: ${fmtInt(g.a)}"></rect>
        <rect x="${(cx + 2).toFixed(1)}" y="${(padT + chartH - hb).toFixed(1)}" width="${bw}" height="${hb.toFixed(1)}" rx="2.5" fill="#343e6b" class="chart-hover-target" data-tip="${esc(g.tipB)}: ${fmtInt(g.b)}"></rect>
        <text x="${cx.toFixed(1)}" y="${H - 10}" text-anchor="middle" font-size="8.2" font-weight="500" fill="#5e6785">${esc(g.label)}</text>
      `;
    });

    els.publishedBarsChart.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Published roles breakdown chart">
        ${grids.join("")}
        ${bars.join("")}
      </svg>
    `;
    bindTooltips(els.publishedBarsChart);
  }

  // Smooth Catmull-Rom to Cubic Bezier SVG path clamped within [minY, maxY]
  function smoothPath(points, minY, maxY) {
    if (points.length === 0) return "";
    if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
    const clamp = (v) => Math.max(minY, Math.min(maxY, v));
    let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[Math.max(i - 1, 0)];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = points[Math.min(i + 2, points.length - 1)];
      const cp1x = p1.x + (p2.x - p0.x) / 6;
      const cp1y = clamp(p1.y + (p2.y - p0.y) / 6);
      const cp2x = p2.x - (p3.x - p1.x) / 6;
      const cp2y = clamp(p2.y - (p3.y - p1.y) / 6);
      d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    return d;
  }

  function niceCeiling(val, intervals = 4) {
    if (val <= 0) return intervals;
    const rawStep = val / intervals;
    const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
    const norm = rawStep / mag;
    const niceNorm = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
    return niceNorm * mag * intervals;
  }

  // Row 3 Col 2: Wide Dual Smooth Spline Chart (Daily Scraped vs AI Matched)
  function renderTimelineSpline(stats) {
    const raw = stats.timeline || [];
    if (!raw.length) {
      els.timelineSplineChart.innerHTML = `<p style="color:#7c85a2;font-size:0.82rem;">No timeline records yet.</p>`;
      return;
    }

    // Condense to <= 12 evenly sampled buckets if there are many days so spline looks crisp
    let pointsData = raw;
    if (raw.length > 14) {
      const bucketSize = Math.ceil(raw.length / 12);
      pointsData = [];
      for (let i = 0; i < raw.length; i += bucketSize) {
        const chunk = raw.slice(i, i + bucketSize);
        pointsData.push({
          date: chunk[0].date,
          endDate: chunk[chunk.length - 1].date,
          scraped: chunk.reduce((s, x) => s + x.scraped, 0),
          matched: chunk.reduce((s, x) => s + x.matched, 0),
        });
      }
    }

    const W = 620;
    const H = 178;
    const padL = 44;
    const padR = 34;
    const padT = 14;
    const padB = 30;
    const chartW = W - padL - padR;
    const chartH = H - padT - padB;
    const baselineY = padT + chartH;

    const maxScraped = niceCeiling(Math.max(...pointsData.map((d) => d.scraped), 1), 4);
    const maxMatched = niceCeiling(Math.max(...pointsData.map((d) => d.matched), 1), 4);

    const grids = [];
    for (let i = 0; i <= 4; i++) {
      const valLeft = (maxScraped / 4) * i;
      const valRight = (maxMatched / 4) * i;
      const y = baselineY - (chartH * i) / 4;
      grids.push(`
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#e6eaf4" stroke-width="1"></line>
        <text x="${padL - 8}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="8.6" fill="#7c85a2">${fmtShort(Math.round(valLeft))}</text>
        <text x="${W - padR + 7}" y="${(y + 3).toFixed(1)}" text-anchor="start" font-size="8.4" fill="#8d99cc">${fmtShort(Math.round(valRight))}</text>
      `);
    }

    const stepX = pointsData.length > 1 ? chartW / (pointsData.length - 1) : 0;
    const scrapedPts = pointsData.map((d, idx) => ({
      x: padL + idx * stepX,
      y: baselineY - (d.scraped / maxScraped) * chartH,
    }));
    const matchedPts = pointsData.map((d, idx) => ({
      x: padL + idx * stepX,
      y: baselineY - (d.matched / maxMatched) * chartH,
    }));

    const scrapedLine = smoothPath(scrapedPts, padT, baselineY);
    const matchedLine = smoothPath(matchedPts, padT, baselineY);

    // Subtle soft area fill under primary curve
    const areaPath = `${scrapedLine} L ${scrapedPts[scrapedPts.length - 1].x.toFixed(1)} ${baselineY.toFixed(1)} L ${scrapedPts[0].x.toFixed(1)} ${baselineY.toFixed(1)} Z`;

    const xLabels = pointsData.map((d, idx) => {
      const x = padL + idx * stepX;
      const showLabel = pointsData.length <= 8 || idx % 2 === 0 || idx === pointsData.length - 1;
      const lbl = fmtDateShort(d.date);
      const tipRange = d.endDate && d.endDate !== d.date ? `${fmtDateShort(d.date)}–${fmtDateShort(d.endDate)}` : lbl;
      return `
        ${showLabel ? `<text x="${x.toFixed(1)}" y="${H - 9}" text-anchor="middle" font-size="8.6" fill="#6d7694">${esc(lbl)}</text>` : ""}
        <circle cx="${scrapedPts[idx].x.toFixed(1)}" cy="${scrapedPts[idx].y.toFixed(1)}" r="4" fill="#2c3459" stroke="#ffffff" stroke-width="1.5" class="chart-hover-target" data-tip="${esc(tipRange)} · Scraped: ${fmtInt(d.scraped)} | AI Matched: ${fmtInt(d.matched)}"></circle>
        <circle cx="${matchedPts[idx].x.toFixed(1)}" cy="${matchedPts[idx].y.toFixed(1)}" r="3.4" fill="#8794d4" stroke="#ffffff" stroke-width="1.2" class="chart-hover-target" data-tip="${esc(tipRange)} · AI Matched: ${fmtInt(d.matched)} | Scraped: ${fmtInt(d.scraped)}"></circle>
      `;
    });

    els.timelineSplineChart.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Ingestion timeline spline chart">
        <defs>
          <linearGradient id="splineAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#3f4a7a" stop-opacity="0.14"></stop>
            <stop offset="100%" stop-color="#3f4a7a" stop-opacity="0.01"></stop>
          </linearGradient>
        </defs>
        ${grids.join("")}
        <path d="${areaPath}" fill="url(#splineAreaGrad)"></path>
        <path d="${matchedLine}" fill="none" stroke="#9ea9e0" stroke-width="2" stroke-linecap="round"></path>
        <path d="${scrapedLine}" fill="none" stroke="#2c3459" stroke-width="2.2" stroke-linecap="round"></path>
        ${xLabels.join("")}
      </svg>
    `;
    bindTooltips(els.timelineSplineChart);
  }

  function renderStats(stats) {
    const t = stats.totals || {};
    const pub = stats.published || {};

    els.kpiIndexed.textContent = fmtInt(t.jobs_indexed);
    els.kpiCompanies.textContent = fmtInt(t.companies_tracked);
    els.kpiReviewed.textContent = fmtInt(t.ai_evaluated_jobs);
    els.kpiMatches.textContent = fmtInt(t.ai_matched_jobs);

    if (stats.generated_at) {
      const dt = new Date(stats.generated_at);
      els.syncPeriod.textContent = Number.isNaN(dt.getTime())
        ? "Live"
        : dt.toLocaleDateString(undefined, { month: "short", year: "numeric" });
      els.syncStamp.textContent = `Synced ${fmtRelative(stats.generated_at)}`;
      els.syncStamp.title = `Published from local SQLite: ${dt.toLocaleString()}`;
    }

    if (stats.repo_url) {
      els.repoLink.href = safeUrl(stats.repo_url);
    }

    const zeroPct = Number(t.zero_token_pct || 0);
    const llmPct = t.jobs_indexed ? ((t.ai_evaluated_jobs || 0) / t.jobs_indexed) * 100 : 0;

    els.pillZeroToken.textContent = `${zeroPct.toFixed(1)}%`;
    els.pillLlmPct.textContent = `${llmPct.toFixed(2)}%`;
    els.pillFresh.textContent = fmtInt(pub.fresh);
    els.pillTracked.textContent = fmtInt(pub.tracked);
    els.pillPlatforms.textContent = fmtInt(t.ats_platforms);

    const topMatched = (stats.top_matched_platforms || []).slice(0, 4);
    els.highestYieldList.innerHTML = topMatched
      .map(
        (m) => `
        <div class="metric-pill-row">
          <span>${esc(titleCase(m.platform))}</span>
          <span class="val-pill">${fmtInt(m.matches)}</span>
        </div>
      `
      )
      .join("");

    if (stats.date_range && stats.date_range.earliest && stats.date_range.latest) {
      els.footerDateRange.textContent = `Dataset window: ${fmtDateShort(stats.date_range.earliest)} – ${fmtDateShort(stats.date_range.latest)}`;
    }

    renderAllocationDonut(stats);
    renderAtsBars(stats);
    renderFunnelNavyBars(stats);
    renderVolumeDonut(stats);
    renderPublishedBars(stats);
    renderTimelineSpline(stats);
  }

  /* ======================================================
     CURATED JOBS EXPLORER
     ====================================================== */
  function populatePlatformFilter(jobs) {
    const counts = new Map();
    for (const j of jobs) {
      const p = (j.ats_platform || "direct").toLowerCase();
      counts.set(p, (counts.get(p) || 0) + 1);
    }
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    els.platformSelect.innerHTML =
      `<option value="ALL">All ATS (${jobs.length})</option>` +
      sorted
        .map(([p, c]) => `<option value="${esc(p)}">${esc(titleCase(p))} (${c})</option>`)
        .join("");
  }

  function applyFilters() {
    const q = state.query.trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];

    const filtered = state.jobs.filter((job) => {
      if (state.scope === "active" && !job.is_active) return false;
      if (state.scope === "fresh" && job.bucket !== "fresh") return false;
      if (state.scope === "tracked" && job.bucket !== "tracked") return false;
      if (state.scope === "archived" && job.bucket !== "archived") return false;
      if (state.scope === "saved" && !state.savedUrls.has(job.url)) return false;

      if (state.rank !== "ALL" && job.rank !== state.rank) return false;
      if (state.platform !== "ALL" && (job.ats_platform || "direct") !== state.platform) return false;

      if (tokens.length) {
        for (const tok of tokens) {
          if (!job._searchBlob.includes(tok)) return false;
        }
      }
      return true;
    });

    const rw = { HIGH: 1, MEDIUM: 2, LOW: 3, UNKNOWN: 4, ERROR: 5, IGNORE: 6 };
    if (state.sort === "newest") {
      filtered.sort((a, b) => (b.added_at || "").localeCompare(a.added_at || ""));
    } else if (state.sort === "company") {
      filtered.sort((a, b) => (a.company || "").localeCompare(b.company || ""));
    } else {
      filtered.sort((a, b) => {
        if (a.is_active !== b.is_active) return a.is_active ? -1 : 1;
        const d = (rw[a.rank] || 9) - (rw[b.rank] || 9);
        if (d !== 0) return d;
        return (b.added_at || "").localeCompare(a.added_at || "");
      });
    }

    state.filtered = filtered;
    state.visibleCount = PAGE_SIZE;
    renderJobs();
  }

  function rankClass(rank) {
    if (rank === "HIGH") return "rank-high";
    if (rank === "MEDIUM") return "rank-medium";
    return "rank-unknown";
  }

  function statusLabel(job) {
    if (job.bucket === "fresh") return `<span class="status-mini is-fresh">Fresh</span>`;
    if (job.bucket === "tracked") return `<span class="status-mini">${esc(job.status)}</span>`;
    return `<span class="status-mini">Archived</span>`;
  }

  function starSvg(filled) {
    return filled
      ? `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" stroke="currentColor" stroke-width="1.6"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`
      : `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;
  }

  function renderJobs() {
    const total = state.filtered.length;
    const isFiltered =
      state.query.trim() !== "" ||
      state.scope !== "ALL" ||
      state.rank !== "ALL" ||
      state.platform !== "ALL";

    els.resetFiltersBtn.classList.toggle("hidden", !isFiltered);
    els.resultsSummary.textContent = `Showing ${Math.min(state.visibleCount, total)} of ${fmtInt(total)} matching roles (${fmtInt(state.jobs.length)} published)`;

    if (total === 0) {
      els.jobsList.innerHTML = "";
      els.emptyState.classList.remove("hidden");
      els.loadMoreWrap.classList.add("hidden");
      return;
    }

    els.emptyState.classList.add("hidden");
    const slice = state.filtered.slice(0, state.visibleCount);

    els.jobsList.innerHTML = slice
      .map((job, idx) => {
        const saved = state.savedUrls.has(job.url);
        const skills = (job.skills_required || []).slice(0, 4);
        const reason = (job.reason || "").replace(/^\[AI Verified\]\s*/i, "");

        return `
          <div class="job-row">
            <div class="rank-cell">
              <span class="rank-pill ${rankClass(job.rank)}">${esc(job.rank)}</span>
              ${statusLabel(job)}
            </div>

            <div class="role-cell">
              <h3 class="role-title" data-action="inspect" data-idx="${idx}">${esc(job.title)}</h3>
              <div class="role-sub">
                <span class="role-company">${esc(job.company)}</span>
                ${job.location ? `<span>· ${esc(job.location)}</span>` : ""}
                ${job.job_type ? `<span>· ${esc(job.job_type)}</span>` : ""}
              </div>
              ${reason ? `<p class="role-reason">${esc(reason)}</p>` : ""}
              ${
                skills.length
                  ? `<div class="role-skills">${skills.map((s) => `<span class="skill-tag">${esc(s)}</span>`).join("")}</div>`
                  : ""
              }
            </div>

            <div class="platform-cell">
              <span class="ats-tag">${esc(titleCase(job.ats_platform))}</span>
            </div>

            <div class="date-cell" title="${esc(job.added_at || "")}">${esc(fmtDateShort(job.added_at))}</div>

            <div class="actions-cell">
              <button class="btn btn-subtle" type="button" data-action="inspect" data-idx="${idx}">Inspect</button>
              <button class="btn btn-icon-sq ${saved ? "is-saved" : ""}" type="button" data-action="save" data-idx="${idx}" title="${saved ? "Remove bookmark" : "Bookmark role"}" aria-label="Save job">
                ${starSvg(saved)}
              </button>
              <a class="btn btn-navy" href="${safeUrl(job.url)}" target="_blank" rel="noopener noreferrer">Apply ↗</a>
            </div>
          </div>
        `;
      })
      .join("");

    const remaining = total - slice.length;
    if (remaining > 0) {
      els.loadMoreBtn.textContent = `Load More (${fmtInt(remaining)} remaining)`;
      els.loadMoreWrap.classList.remove("hidden");
    } else {
      els.loadMoreWrap.classList.add("hidden");
    }
  }

  function toggleSave(url) {
    if (state.savedUrls.has(url)) state.savedUrls.delete(url);
    else state.savedUrls.add(url);
    saveSaved();
    renderJobs();
    if (state.activeModalJob && state.activeModalJob.url === url) {
      els.modalSaveBtn.textContent = state.savedUrls.has(url) ? "Saved" : "Save";
    }
  }

  function renderModalBody() {
    const job = state.activeModalJob;
    if (!job) return;

    els.modalJsonToggle.textContent = state.showRawJson ? "Formatted View" : "View Extracted JSON";

    if (state.showRawJson) {
      const clean = { ...job };
      delete clean._searchBlob;
      els.modalBody.innerHTML = `<pre class="json-box">${esc(JSON.stringify(clean, null, 2))}</pre>`;
      return;
    }

    const parts = [];
    const kvs = [
      ["Location", job.location || "Not specified"],
      ["Job Type", job.job_type || "Not specified"],
      ["Experience", job.experience_required || "Early career / Not specified"],
      ["ATS Source", titleCase(job.ats_platform)],
    ];
    if (job.salary) kvs.push(["Compensation", job.salary]);

    parts.push(`
      <div class="kv-grid">
        ${kvs.map(([k, v]) => `<div class="kv-tile"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join("")}
      </div>
    `);

    if (job.reason) {
      parts.push(`
        <div class="modal-section">
          <h4>AI Match Reasoning</h4>
          <div class="ai-callout">${esc(job.reason)}</div>
        </div>
      `);
    }

    if (job.about_job) {
      parts.push(`<div class="modal-section"><h4>About the Role</h4><p>${esc(job.about_job)}</p></div>`);
    }

    if (job.skills_required && job.skills_required.length) {
      parts.push(`
        <div class="modal-section">
          <h4>Required Skills</h4>
          <div class="role-skills">${job.skills_required.map((s) => `<span class="skill-tag">${esc(s)}</span>`).join("")}</div>
        </div>
      `);
    }

    if (job.skills_preferred && job.skills_preferred.length) {
      parts.push(`
        <div class="modal-section">
          <h4>Preferred Skills</h4>
          <div class="role-skills">${job.skills_preferred.map((s) => `<span class="skill-tag">${esc(s)}</span>`).join("")}</div>
        </div>
      `);
    }

    if (job.responsibilities && job.responsibilities.length) {
      parts.push(`<div class="modal-section"><h4>Responsibilities</h4><ul>${job.responsibilities.map((r) => `<li>${esc(r)}</li>`).join("")}</ul></div>`);
    }

    if (job.requirements && job.requirements.length) {
      parts.push(`<div class="modal-section"><h4>Requirements</h4><ul>${job.requirements.map((r) => `<li>${esc(r)}</li>`).join("")}</ul></div>`);
    }

    if (job.nice_to_have && job.nice_to_have.length) {
      parts.push(`<div class="modal-section"><h4>Nice to Have</h4><ul>${job.nice_to_have.map((r) => `<li>${esc(r)}</li>`).join("")}</ul></div>`);
    }

    if (parts.length <= 1) {
      parts.push(`<div class="modal-section"><p style="color:#6c7591;">Structured JD details are pending extraction. Use "Open ATS Posting" to view the live career page.</p></div>`);
    }

    els.modalBody.innerHTML = parts.join("");
  }

  function openModal(job) {
    state.activeModalJob = job;
    state.showRawJson = false;
    els.modalBadges.innerHTML = `
      <span class="rank-pill">${esc(job.rank)}</span>
      <span class="rank-pill">${esc(job.status)}</span>
      <span class="rank-pill">${esc(titleCase(job.ats_platform))}</span>
    `;
    els.modalTitle.textContent = job.title;
    els.modalCompany.textContent = `${job.company}${job.added_at ? ` · Indexed ${fmtRelative(job.added_at)}` : ""}`;
    els.modalApplyLink.href = safeUrl(job.url);
    els.modalSaveBtn.textContent = state.savedUrls.has(job.url) ? "Saved" : "Save";
    renderModalBody();
    els.modal.classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }

  function closeModal() {
    els.modal.classList.add("hidden");
    document.body.style.overflow = "";
    state.activeModalJob = null;
  }

  function resetFilters() {
    state.query = "";
    state.scope = "ALL";
    state.rank = "ALL";
    state.platform = "ALL";
    els.searchInput.value = "";
    els.rankSelect.value = "ALL";
    els.platformSelect.value = "ALL";
    els.scopePills.querySelectorAll(".scope-pill").forEach((b) => b.classList.toggle("active", b.dataset.scope === "ALL"));
    applyFilters();
  }

  function bindEvents() {
    els.archToggleBtn.addEventListener("click", () => {
      const hidden = els.archDrawer.classList.toggle("hidden");
      els.archToggleBtn.textContent = hidden ? "Architecture Notes" : "Hide Architecture";
    });

    let timer = null;
    els.searchInput.addEventListener("input", (e) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        state.query = e.target.value;
        applyFilters();
      }, 130);
    });

    els.rankSelect.addEventListener("change", (e) => {
      state.rank = e.target.value;
      applyFilters();
    });

    els.platformSelect.addEventListener("change", (e) => {
      state.platform = e.target.value;
      applyFilters();
    });

    els.sortSelect.addEventListener("change", (e) => {
      state.sort = e.target.value;
      applyFilters();
    });

    els.scopePills.addEventListener("click", (e) => {
      const btn = e.target.closest(".scope-pill");
      if (!btn) return;
      state.scope = btn.dataset.scope;
      els.scopePills.querySelectorAll(".scope-pill").forEach((b) => b.classList.toggle("active", b === btn));
      applyFilters();
    });

    els.resetFiltersBtn.addEventListener("click", resetFilters);
    els.emptyResetBtn.addEventListener("click", resetFilters);

    els.loadMoreBtn.addEventListener("click", () => {
      state.visibleCount += PAGE_SIZE;
      renderJobs();
    });

    els.jobsList.addEventListener("click", (e) => {
      const target = e.target.closest("[data-action]");
      if (!target) return;
      const idx = Number(target.dataset.idx);
      const job = state.filtered[idx];
      if (!job) return;
      if (target.dataset.action === "inspect") openModal(job);
      else if (target.dataset.action === "save") toggleSave(job.url);
    });

    els.modalClose.addEventListener("click", closeModal);
    els.modal.addEventListener("click", (e) => {
      if (e.target === els.modal) closeModal();
    });
    els.modalJsonToggle.addEventListener("click", () => {
      state.showRawJson = !state.showRawJson;
      renderModalBody();
    });
    els.modalSaveBtn.addEventListener("click", () => {
      if (state.activeModalJob) toggleSave(state.activeModalJob.url);
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !els.modal.classList.contains("hidden")) {
        closeModal();
      } else if (e.key === "/" && document.activeElement !== els.searchInput && els.modal.classList.contains("hidden")) {
        e.preventDefault();
        els.searchInput.focus();
      }
    });
  }

  async function init() {
    loadSaved();
    bindEvents();

    try {
      const [statsRes, jobsRes] = await Promise.all([
        fetch("./data/stats.json", { cache: "no-cache" }),
        fetch("./data/jobs.json", { cache: "no-cache" }),
      ]);
      if (!statsRes.ok || !jobsRes.ok) {
        throw new Error("Run `python3 main.py --export-web` or `--publish` first.");
      }
      const [stats, jobs] = await Promise.all([statsRes.json(), jobsRes.json()]);
      state.stats = stats;
      state.jobs = (Array.isArray(jobs) ? jobs : []).map((j) => ({
        ...j,
        _searchBlob: [
          j.title,
          j.raw_title,
          j.company,
          j.location,
          j.ats_platform,
          j.reason,
          j.about_job,
          ...(j.skills_required || []),
          ...(j.skills_preferred || []),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase(),
      }));

      renderStats(stats);
      populatePlatformFilter(state.jobs);
      applyFilters();
    } catch (err) {
      els.resultsSummary.textContent = err.message;
      els.jobsList.innerHTML = `<div class="empty-state"><h3>Snapshot unavailable</h3><p>${esc(err.message)}</p></div>`;
    }
  }

  init();
})();
