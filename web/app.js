(() => {
  "use strict";

  const PAGE_SIZE = 30;
  const SAVED_STORAGE_KEY = "ats_showcase_saved_urls_v1";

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
    syncPill: document.getElementById("sync-pill"),
    syncText: document.getElementById("sync-text"),
    repoLink: document.getElementById("repo-link"),
    kpiIndexed: document.getElementById("kpi-indexed"),
    kpiIndexedMeta: document.getElementById("kpi-indexed-meta"),
    kpiCompanies: document.getElementById("kpi-companies"),
    kpiCompaniesMeta: document.getElementById("kpi-companies-meta"),
    kpiFiltered: document.getElementById("kpi-filtered"),
    kpiFilteredMeta: document.getElementById("kpi-filtered-meta"),
    kpiMatched: document.getElementById("kpi-matched"),
    kpiMatchedMeta: document.getElementById("kpi-matched-meta"),
    tabJobsCount: document.getElementById("tab-jobs-count"),
    searchInput: document.getElementById("search-input"),
    platformSelect: document.getElementById("platform-select"),
    sortSelect: document.getElementById("sort-select"),
    scopePills: document.getElementById("scope-pills"),
    rankPills: document.getElementById("rank-pills"),
    resultsSummary: document.getElementById("results-summary"),
    resetFiltersBtn: document.getElementById("reset-filters-btn"),
    jobsGrid: document.getElementById("jobs-grid"),
    emptyState: document.getElementById("empty-state"),
    emptyResetBtn: document.getElementById("empty-reset-btn"),
    loadMoreWrap: document.getElementById("load-more-wrap"),
    loadMoreBtn: document.getElementById("load-more-btn"),
    funnelChart: document.getElementById("funnel-chart"),
    atsChart: document.getElementById("ats-chart"),
    footerDateRange: document.getElementById("footer-date-range"),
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

  function fmtCompact(n) {
    const val = Number(n || 0);
    if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
    if (val >= 1_000) return `${(val / 1_000).toFixed(1)}K`;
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

  function fmtRelativeTime(iso) {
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

  function loadSavedUrls() {
    try {
      const raw = localStorage.getItem(SAVED_STORAGE_KEY);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) state.savedUrls = new Set(arr);
      }
    } catch (_) {}
  }

  function persistSavedUrls() {
    try {
      localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify([...state.savedUrls]));
    } catch (_) {}
  }

  function starSvg(filled) {
    return filled
      ? `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" stroke="currentColor" stroke-width="1.6"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`
      : `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;
  }

  function renderStats(stats) {
    const t = stats.totals || {};
    const pub = stats.published || {};

    els.kpiIndexed.textContent = fmtInt(t.jobs_indexed);
    els.kpiIndexedMeta.textContent = `${fmtCompact(t.ai_evaluated_jobs)} LLM-evaluated · SQLite WAL`;

    els.kpiCompanies.textContent = fmtInt(t.companies_tracked);
    els.kpiCompaniesMeta.textContent = `${fmtInt(t.ats_platforms)} ATS platforms directly scraped`;

    els.kpiFiltered.textContent = `${Number(t.zero_token_pct || 0).toFixed(1)}%`;
    els.kpiFilteredMeta.textContent = `${fmtCompact(t.zero_token_filtered)} filtered with 0 AI tokens`;

    els.kpiMatched.textContent = fmtInt(t.ai_matched_jobs);
    els.kpiMatchedMeta.textContent = `${fmtInt(pub.active || t.active_jobs)} active · ${fmtInt(pub.total)} published`;

    els.tabJobsCount.textContent = fmtInt(pub.total || state.jobs.length);

    if (stats.generated_at) {
      els.syncText.textContent = `Synced ${fmtRelativeTime(stats.generated_at)}`;
      els.syncPill.title = `Last published from local pipeline: ${new Date(stats.generated_at).toLocaleString()}`;
    }

    if (stats.repo_url) {
      els.repoLink.href = safeUrl(stats.repo_url);
    }

    if (stats.date_range && stats.date_range.earliest && stats.date_range.latest) {
      const start = new Date(stats.date_range.earliest).toLocaleDateString(undefined, { month: "short", year: "numeric" });
      const end = new Date(stats.date_range.latest).toLocaleDateString(undefined, { month: "short", year: "numeric" });
      els.footerDateRange.textContent = `Dataset window: ${start} – ${end}`;
    }

    renderAnalytics(stats);
  }

  function renderAnalytics(stats) {
    const f = stats.funnel || {};
    const total = Math.max(f.scraped || 1, 1);

    const funnelItems = [
      { label: "Total Jobs Scraped & Indexed", count: f.scraped || 0, cls: "" },
      { label: "0-Token Filter: Senior / Lead / Staff", count: f.senior_filtered || 0, cls: "bar-fill-peri" },
      { label: "0-Token Filter: Non-Tech Positions", count: f.non_tech_filtered || 0, cls: "bar-fill-peri" },
      { label: "0-Token Filter: Stale / Expired (>24h)", count: f.expired_pruned || 0, cls: "bar-fill-peri" },
      { label: "0-Token Filter: Ineligible Regions", count: f.geo_filtered || 0, cls: "bar-fill-peri" },
      { label: "0-Token Deep JD Guard (>= 1 yr exp)", count: f.deep_jd_filtered || 0, cls: "bar-fill-peri" },
      { label: "Evaluated by Multi-Key LLM", count: f.ai_evaluated || 0, cls: "" },
      {
        label: "Final AI Matches (HIGH / MEDIUM)",
        count: (f.high_matches || 0) + (f.medium_matches || 0) + (f.low_matches || 0),
        cls: "",
      },
    ];

    els.funnelChart.innerHTML = funnelItems
      .map((item) => {
        const pct = (item.count / total) * 100;
        const barW = Math.max(pct, item.count > 0 ? 1.5 : 0);
        return `
          <div class="bar-row">
            <div class="bar-row-head">
              <span class="bar-label">${esc(item.label)}</span>
              <span class="bar-value">${fmtInt(item.count)} (${pct.toFixed(pct < 1 ? 2 : 1)}%)</span>
            </div>
            <div class="bar-track">
              <div class="bar-fill ${item.cls}" style="width:${Math.min(barW, 100)}%"></div>
            </div>
          </div>
        `;
      })
      .join("");

    const platforms = (stats.platforms || []).slice(0, 12);
    const maxCompanies = Math.max(...platforms.map((p) => p.companies), 1);

    els.atsChart.innerHTML = platforms
      .map((p) => {
        const pct = (p.companies / maxCompanies) * 100;
        const jobsSuffix = p.jobs > 0 ? ` · ${fmtCompact(p.jobs)} jobs` : "";
        return `
          <div class="bar-row">
            <div class="bar-row-head">
              <span class="bar-label">${esc(titleCase(p.platform))}</span>
              <span class="bar-value">${fmtInt(p.companies)} boards${jobsSuffix}</span>
            </div>
            <div class="bar-track">
              <div class="bar-fill" style="width:${Math.max(pct, 2)}%"></div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function populatePlatformFilter(jobs) {
    const counts = new Map();
    for (const j of jobs) {
      const p = (j.ats_platform || "direct").toLowerCase();
      counts.set(p, (counts.get(p) || 0) + 1);
    }
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    els.platformSelect.innerHTML =
      `<option value="ALL">All ATS Platforms (${jobs.length})</option>` +
      sorted
        .map(([plat, cnt]) => `<option value="${esc(plat)}">${esc(titleCase(plat))} (${cnt})</option>`)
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

      if (tokens.length > 0) {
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

  function rankBadgeClass(rank) {
    if (rank === "HIGH") return "badge-high";
    if (rank === "MEDIUM") return "badge-medium";
    if (rank === "LOW") return "badge-low";
    return "badge-unknown";
  }

  function bucketBadge(job) {
    if (job.bucket === "fresh") return `<span class="badge badge-fresh">Fresh</span>`;
    if (job.bucket === "tracked") return `<span class="badge badge-tracked">${esc(job.status)}</span>`;
    return `<span class="badge badge-archived">Archived Match</span>`;
  }

  function renderJobs() {
    const total = state.filtered.length;
    const isFiltered =
      state.query.trim() !== "" ||
      state.scope !== "ALL" ||
      state.rank !== "ALL" ||
      state.platform !== "ALL";

    els.resetFiltersBtn.classList.toggle("hidden", !isFiltered);
    els.resultsSummary.textContent = `Showing ${Math.min(state.visibleCount, total)} of ${fmtInt(total)} matching jobs (${fmtInt(state.jobs.length)} published)`;

    if (total === 0) {
      els.jobsGrid.innerHTML = "";
      els.emptyState.classList.remove("hidden");
      els.loadMoreWrap.classList.add("hidden");
      return;
    }

    els.emptyState.classList.add("hidden");
    const slice = state.filtered.slice(0, state.visibleCount);

    els.jobsGrid.innerHTML = slice
      .map((job, idx) => {
        const saved = state.savedUrls.has(job.url);
        const skills = (job.skills_required || []).slice(0, 5);
        const extra = Math.max((job.skills_required || []).length - skills.length, 0);
        const reason = (job.reason || "").replace(/^\[AI Verified\]\s*/i, "");

        return `
          <article class="job-card">
            <div class="job-card-top">
              <div class="badge-row">
                <span class="badge ${rankBadgeClass(job.rank)}">${esc(job.rank)}</span>
                ${bucketBadge(job)}
                <span class="badge badge-ats">${esc(titleCase(job.ats_platform))}</span>
              </div>
              <span class="job-date" title="${esc(job.added_at || "")}">${esc(fmtRelativeTime(job.added_at))}</span>
            </div>

            <h3 class="job-title" data-action="inspect" data-idx="${idx}">${esc(job.title)}</h3>

            <div class="job-meta">
              <span class="job-company">${esc(job.company)}</span>
              ${job.location ? `<span>· ${esc(job.location)}</span>` : ""}
              ${job.job_type ? `<span>· ${esc(job.job_type)}</span>` : ""}
              ${job.experience_required ? `<span>· ${esc(job.experience_required)}</span>` : ""}
            </div>

            ${reason ? `<p class="job-reason"><span class="job-reason-text">${esc(reason)}</span></p>` : ""}

            ${
              skills.length
                ? `<div class="skills-row">
                    ${skills.map((s) => `<span class="skill-chip">${esc(s)}</span>`).join("")}
                    ${extra > 0 ? `<span class="skill-chip">+${extra} more</span>` : ""}
                   </div>`
                : ""
            }

            <div class="job-card-footer">
              <div class="job-card-footer-left">
                <button class="btn btn-subtle" type="button" data-action="inspect" data-idx="${idx}">Inspect JD</button>
                <button class="btn btn-icon-sq ${saved ? "is-saved" : ""}" type="button" data-action="save" data-idx="${idx}" title="${saved ? "Remove bookmark" : "Bookmark role"}" aria-label="Save job">
                  ${starSvg(saved)}
                </button>
              </div>
              <a class="btn btn-navy" href="${safeUrl(job.url)}" target="_blank" rel="noopener noreferrer">
                Apply ↗
              </a>
            </div>
          </article>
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
    persistSavedUrls();
    renderJobs();
    if (state.activeModalJob && state.activeModalJob.url === url) {
      els.modalSaveBtn.textContent = state.savedUrls.has(url) ? "Saved" : "Save";
    }
  }

  function renderModalContent() {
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
      parts.push(`<div class="modal-section"><h4>AI Match Reasoning</h4><div class="ai-callout">${esc(job.reason)}</div></div>`);
    }
    if (job.about_job) {
      parts.push(`<div class="modal-section"><h4>About the Role</h4><p>${esc(job.about_job)}</p></div>`);
    }
    if (job.skills_required && job.skills_required.length) {
      parts.push(`<div class="modal-section"><h4>Required Skills</h4><div class="skills-row">${job.skills_required.map((s) => `<span class="skill-chip">${esc(s)}</span>`).join("")}</div></div>`);
    }
    if (job.skills_preferred && job.skills_preferred.length) {
      parts.push(`<div class="modal-section"><h4>Preferred Skills</h4><div class="skills-row">${job.skills_preferred.map((s) => `<span class="skill-chip">${esc(s)}</span>`).join("")}</div></div>`);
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
      parts.push(`<div class="modal-section"><p style="color:#6c7591;">Structured JD details are pending extraction. Click "Open ATS Posting" to view the live career page.</p></div>`);
    }

    els.modalBody.innerHTML = parts.join("");
  }

  function openModal(job) {
    state.activeModalJob = job;
    state.showRawJson = false;
    els.modalBadges.innerHTML = `
      <span class="badge">${esc(job.rank)}</span>
      <span class="badge">${esc(job.status)}</span>
      <span class="badge">${esc(titleCase(job.ats_platform))}</span>
    `;
    els.modalTitle.textContent = job.title;
    els.modalCompany.textContent = `${job.company}${job.added_at ? ` · Indexed ${fmtRelativeTime(job.added_at)}` : ""}`;
    els.modalApplyLink.href = safeUrl(job.url);
    els.modalSaveBtn.textContent = state.savedUrls.has(job.url) ? "Saved" : "Save";
    renderModalContent();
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
    els.platformSelect.value = "ALL";
    els.scopePills.querySelectorAll(".pill").forEach((p) => p.classList.toggle("active", p.dataset.scope === "ALL"));
    els.rankPills.querySelectorAll(".pill").forEach((p) => p.classList.toggle("active", p.dataset.rank === "ALL"));
    applyFilters();
  }

  function bindEvents() {
    document.querySelectorAll(".view-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        const target = tab.dataset.view;
        document.querySelectorAll(".view-tab").forEach((t) => {
          const active = t.dataset.view === target;
          t.classList.toggle("active", active);
          t.setAttribute("aria-selected", String(active));
        });
        document.querySelectorAll(".view-panel").forEach((panel) => {
          panel.classList.toggle("active", panel.id === `view-${target}`);
        });
      });
    });

    let searchTimer = null;
    els.searchInput.addEventListener("input", (e) => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.query = e.target.value;
        applyFilters();
      }, 130);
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
      const btn = e.target.closest(".pill");
      if (!btn) return;
      state.scope = btn.dataset.scope;
      els.scopePills.querySelectorAll(".pill").forEach((p) => p.classList.toggle("active", p === btn));
      applyFilters();
    });

    els.rankPills.addEventListener("click", (e) => {
      const btn = e.target.closest(".pill");
      if (!btn) return;
      state.rank = btn.dataset.rank;
      els.rankPills.querySelectorAll(".pill").forEach((p) => p.classList.toggle("active", p === btn));
      applyFilters();
    });

    els.resetFiltersBtn.addEventListener("click", resetFilters);
    els.emptyResetBtn.addEventListener("click", resetFilters);

    els.loadMoreBtn.addEventListener("click", () => {
      state.visibleCount += PAGE_SIZE;
      renderJobs();
    });

    els.jobsGrid.addEventListener("click", (e) => {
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
      renderModalContent();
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
    loadSavedUrls();
    bindEvents();

    try {
      const ver = window.__SNAPSHOT_VER__ ? `?v=${encodeURIComponent(window.__SNAPSHOT_VER__)}` : `?v=${Date.now()}`;
      const [statsRes, jobsRes] = await Promise.all([
        fetch(`./data/stats.json${ver}`, { cache: "no-store" }),
        fetch(`./data/jobs.json${ver}`, { cache: "no-store" }),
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
      els.syncText.textContent = "Snapshot missing";
      els.resultsSummary.textContent = err.message;
      els.jobsGrid.innerHTML = `<div class="card empty-state" style="grid-column:1/-1;"><h3>Snapshot unavailable</h3><p>${esc(err.message)}</p></div>`;
    }
  }

  init();
})();
