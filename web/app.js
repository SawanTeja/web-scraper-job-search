(() => {
  "use strict";

  const PAGE_SIZE = 30;
  const SAVED_STORAGE_KEY = "ats_showcase_saved_urls_v1";
  const THEME_STORAGE_KEY = "ats_showcase_theme_v1";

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
    themeToggle: document.getElementById("theme-toggle"),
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

  function escapeHtml(str) {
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
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.href;
      }
    } catch (_) {
      // ignore invalid URL
    }
    return "#";
  }

  function fmtRelativeTime(iso) {
    if (!iso) return "Unknown date";
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    const diffMs = Date.now() - dt.getTime();
    const mins = Math.floor(diffMs / 60000);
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
        if (Array.isArray(arr)) {
          state.savedUrls = new Set(arr);
        }
      }
    } catch (_) {
      // ignore localStorage failures
    }
  }

  function persistSavedUrls() {
    try {
      localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify([...state.savedUrls]));
    } catch (_) {
      // ignore localStorage failures
    }
  }

  function initTheme() {
    let theme = "dark";
    try {
      const stored = localStorage.getItem(THEME_STORAGE_KEY);
      if (stored === "light" || stored === "dark") theme = stored;
    } catch (_) {}
    applyTheme(theme);
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    els.themeToggle.textContent = theme === "dark" ? "☀️" : "🌙";
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch (_) {}
  }

  function toggleSave(url) {
    if (state.savedUrls.has(url)) {
      state.savedUrls.delete(url);
    } else {
      state.savedUrls.add(url);
    }
    persistSavedUrls();
    renderJobs();
    if (state.activeModalJob && state.activeModalJob.url === url) {
      updateModalSaveButton(url);
    }
  }

  function renderStats(stats) {
    const t = stats.totals || {};
    const pub = stats.published || {};

    els.kpiIndexed.textContent = fmtInt(t.jobs_indexed);
    els.kpiIndexedMeta.textContent = `${fmtCompact(t.ai_evaluated_jobs)} LLM-evaluated · SQLite WAL`;

    els.kpiCompanies.textContent = fmtInt(t.companies_tracked);
    els.kpiCompaniesMeta.textContent = `${fmtInt(t.ats_platforms)} ATS platforms directly scraped`;

    els.kpiFiltered.textContent = `${Number(t.zero_token_pct || 0).toFixed(1)}%`;
    els.kpiFilteredMeta.textContent = `${fmtCompact(t.zero_token_filtered)} jobs filtered with 0 AI tokens`;

    els.kpiMatched.textContent = fmtInt(t.ai_matched_jobs);
    els.kpiMatchedMeta.textContent = `${fmtInt(pub.active || t.active_jobs)} active · ${fmtInt(pub.total)} published here`;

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
      { label: "0-Token Filter: Senior / Lead / Staff Roles", count: f.senior_filtered || 0, cls: "bar-fill-muted" },
      { label: "0-Token Filter: Non-Tech Positions", count: f.non_tech_filtered || 0, cls: "bar-fill-muted" },
      { label: "0-Token Filter: Stale / Expired (>24h)", count: f.expired_pruned || 0, cls: "bar-fill-muted" },
      { label: "0-Token Filter: Ineligible Regions (US/CA/UK/FR)", count: f.geo_filtered || 0, cls: "bar-fill-muted" },
      { label: "0-Token Deep JD Guard (Experience >= 1 yr)", count: f.deep_jd_filtered || 0, cls: "bar-fill-warning" },
      { label: "Evaluated by Multi-Key LLM (Groq / Gemini)", count: f.ai_evaluated || 0, cls: "" },
      {
        label: "Final AI High / Medium Matches",
        count: (f.high_matches || 0) + (f.medium_matches || 0) + (f.low_matches || 0),
        cls: "bar-fill-success",
      },
    ];

    els.funnelChart.innerHTML = funnelItems
      .map((item) => {
        const pct = (item.count / total) * 100;
        const barWidth = Math.max(pct, item.count > 0 ? 1.5 : 0);
        return `
          <div class="bar-row">
            <div class="bar-row-head">
              <span class="bar-label">${escapeHtml(item.label)}</span>
              <span class="bar-value">${fmtInt(item.count)} (${pct.toFixed(pct < 1 ? 2 : 1)}%)</span>
            </div>
            <div class="bar-track">
              <div class="bar-fill ${item.cls}" style="width: ${Math.min(barWidth, 100)}%"></div>
            </div>
          </div>
        `;
      })
      .join("");

    const platforms = (stats.platforms || []).slice(0, 15);
    const maxCompanies = Math.max(...platforms.map((p) => p.companies), 1);

    els.atsChart.innerHTML = platforms
      .map((p) => {
        const pct = (p.companies / maxCompanies) * 100;
        const jobsSuffix = p.jobs > 0 ? ` · ${fmtCompact(p.jobs)} jobs` : "";
        return `
          <div class="bar-row">
            <div class="bar-row-head">
              <span class="bar-label">${escapeHtml(p.platform)}</span>
              <span class="bar-value">${fmtInt(p.companies)} boards${jobsSuffix}</span>
            </div>
            <div class="bar-track">
              <div class="bar-fill" style="width: ${Math.max(pct, 2)}%"></div>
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
        .map(([plat, cnt]) => `<option value="${escapeHtml(plat)}">${escapeHtml(plat)} (${cnt})</option>`)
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
        const haystack = job._searchBlob;
        for (const tok of tokens) {
          if (!haystack.includes(tok)) return false;
        }
      }
      return true;
    });

    const rankWeight = { HIGH: 1, MEDIUM: 2, LOW: 3, UNKNOWN: 4, ERROR: 5, IGNORE: 6 };
    if (state.sort === "newest") {
      filtered.sort((a, b) => (b.added_at || "").localeCompare(a.added_at || ""));
    } else if (state.sort === "company") {
      filtered.sort((a, b) => (a.company || "").localeCompare(b.company || ""));
    } else {
      filtered.sort((a, b) => {
        if (a.is_active !== b.is_active) return a.is_active ? -1 : 1;
        const rw = (rankWeight[a.rank] || 9) - (rankWeight[b.rank] || 9);
        if (rw !== 0) return rw;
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
    if (job.bucket === "tracked") return `<span class="badge badge-tracked">${escapeHtml(job.status)}</span>`;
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
        const isSaved = state.savedUrls.has(job.url);
        const skills = (job.skills_required || []).slice(0, 5);
        const extraSkills = Math.max((job.skills_required || []).length - skills.length, 0);
        const reasonClean = (job.reason || "").replace(/^\[AI Verified\]\s*/i, "");

        return `
          <article class="job-card" data-idx="${idx}">
            <div class="job-card-top">
              <div class="badge-row">
                <span class="badge ${rankBadgeClass(job.rank)}">${escapeHtml(job.rank)}</span>
                ${bucketBadge(job)}
                <span class="badge badge-ats">${escapeHtml(job.ats_platform || "direct")}</span>
              </div>
              <span class="job-date" title="${escapeHtml(job.added_at || "")}">${escapeHtml(fmtRelativeTime(job.added_at))}</span>
            </div>

            <h3 class="job-title" data-action="inspect" data-idx="${idx}">${escapeHtml(job.title)}</h3>

            <div class="job-meta">
              <span class="job-company">${escapeHtml(job.company)}</span>
              ${job.location ? `<span>📍 ${escapeHtml(job.location)}</span>` : ""}
              ${job.job_type ? `<span>⏱ ${escapeHtml(job.job_type)}</span>` : ""}
              ${job.experience_required ? `<span>🎯 ${escapeHtml(job.experience_required)}</span>` : ""}
            </div>

            ${
              reasonClean
                ? `<p class="job-reason">${escapeHtml(reasonClean)}</p>`
                : ""
            }

            ${
              skills.length > 0
                ? `<div class="skills-row">
                    ${skills.map((s) => `<span class="skill-chip">${escapeHtml(s)}</span>`).join("")}
                    ${extraSkills > 0 ? `<span class="skill-chip">+${extraSkills} more</span>` : ""}
                   </div>`
                : ""
            }

            <div class="job-card-footer">
              <div class="job-card-footer-left">
                <button class="btn btn-secondary btn-sm" type="button" data-action="inspect" data-idx="${idx}">
                  Inspect JD
                </button>
                <button class="btn btn-ghost btn-sm ${isSaved ? "btn-saved" : ""}" type="button" data-action="save" data-idx="${idx}">
                  ${isSaved ? "★ Saved" : "☆ Save"}
                </button>
              </div>
              <a class="btn btn-primary btn-sm" href="${safeUrl(job.url)}" target="_blank" rel="noopener noreferrer">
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

  function updateModalSaveButton(url) {
    const saved = state.savedUrls.has(url);
    els.modalSaveBtn.textContent = saved ? "★ Saved" : "☆ Save";
    els.modalSaveBtn.classList.toggle("btn-saved", saved);
  }

  function renderModalContent() {
    const job = state.activeModalJob;
    if (!job) return;

    els.modalJsonToggle.textContent = state.showRawJson ? "📄 Back to Formatted View" : "{ } View Extracted JSON";

    if (state.showRawJson) {
      const publicCopy = { ...job };
      delete publicCopy._searchBlob;
      els.modalBody.innerHTML = `<pre class="json-pre">${escapeHtml(JSON.stringify(publicCopy, null, 2))}</pre>`;
      return;
    }

    const parts = [];

    const kvs = [
      ["Location", job.location || "Not specified"],
      ["Job Type", job.job_type || "Not specified"],
      ["Experience", job.experience_required || "Early career / Not specified"],
      ["ATS Platform", job.ats_platform || "direct"],
    ];
    if (job.salary) kvs.push(["Compensation", job.salary]);

    parts.push(`
      <div class="meta-kv-grid">
        ${kvs.map(([k, v]) => `<div class="meta-kv"><span>${escapeHtml(k)}</span><strong>${escapeHtml(v)}</strong></div>`).join("")}
      </div>
    `);

    if (job.reason) {
      parts.push(`
        <div class="detail-section">
          <h4>AI Match Evaluation</h4>
          <p class="job-reason" style="-webkit-line-clamp: unset; overflow: visible;">${escapeHtml(job.reason)}</p>
        </div>
      `);
    }

    if (job.about_job) {
      parts.push(`
        <div class="detail-section">
          <h4>About the Role</h4>
          <p>${escapeHtml(job.about_job)}</p>
        </div>
      `);
    }

    if (job.skills_required && job.skills_required.length) {
      parts.push(`
        <div class="detail-section">
          <h4>Required Skills</h4>
          <div class="skills-row">${job.skills_required.map((s) => `<span class="skill-chip">${escapeHtml(s)}</span>`).join("")}</div>
        </div>
      `);
    }

    if (job.skills_preferred && job.skills_preferred.length) {
      parts.push(`
        <div class="detail-section">
          <h4>Preferred Skills</h4>
          <div class="skills-row">${job.skills_preferred.map((s) => `<span class="skill-chip">${escapeHtml(s)}</span>`).join("")}</div>
        </div>
      `);
    }

    if (job.responsibilities && job.responsibilities.length) {
      parts.push(`
        <div class="detail-section">
          <h4>Key Responsibilities</h4>
          <ul>${job.responsibilities.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}</ul>
        </div>
      `);
    }

    if (job.requirements && job.requirements.length) {
      parts.push(`
        <div class="detail-section">
          <h4>Requirements</h4>
          <ul>${job.requirements.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}</ul>
        </div>
      `);
    }

    if (job.nice_to_have && job.nice_to_have.length) {
      parts.push(`
        <div class="detail-section">
          <h4>Nice to Have</h4>
          <ul>${job.nice_to_have.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}</ul>
        </div>
      `);
    }

    if (parts.length <= 1) {
      parts.push(`
        <div class="detail-section">
          <p style="color: var(--text-muted);">Structured JD details have not been extracted yet for this posting. Click "Open ATS Posting" to view the live career page.</p>
        </div>
      `);
    }

    els.modalBody.innerHTML = parts.join("");
  }

  function openModal(job) {
    state.activeModalJob = job;
    state.showRawJson = false;
    els.modalBadges.innerHTML = `
      <span class="badge ${rankBadgeClass(job.rank)}">${escapeHtml(job.rank)}</span>
      ${bucketBadge(job)}
      <span class="badge badge-ats">${escapeHtml(job.ats_platform || "direct")}</span>
    `;
    els.modalTitle.textContent = job.title;
    els.modalCompany.textContent = `${job.company}${job.added_at ? ` · Indexed ${fmtRelativeTime(job.added_at)}` : ""}`;
    els.modalApplyLink.href = safeUrl(job.url);
    updateModalSaveButton(job.url);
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
    els.themeToggle.addEventListener("click", () => {
      const current = document.documentElement.getAttribute("data-theme") || "dark";
      applyTheme(current === "dark" ? "light" : "dark");
    });

    document.querySelectorAll(".view-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        const target = tab.dataset.view;
        document.querySelectorAll(".view-tab").forEach((t) => {
          const isActive = t.dataset.view === target;
          t.classList.toggle("active", isActive);
          t.setAttribute("aria-selected", String(isActive));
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
      }, 140);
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
      if (target.dataset.action === "inspect") {
        openModal(job);
      } else if (target.dataset.action === "save") {
        toggleSave(job.url);
      }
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
    initTheme();
    loadSavedUrls();
    bindEvents();

    try {
      const [statsRes, jobsRes] = await Promise.all([
        fetch("./data/stats.json", { cache: "no-cache" }),
        fetch("./data/jobs.json", { cache: "no-cache" }),
      ]);

      if (!statsRes.ok || !jobsRes.ok) {
        throw new Error("Run `python main.py --export-web` or `--publish` to generate data snapshots.");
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
      els.resultsSummary.textContent = "Could not load exported JSON snapshots.";
      els.jobsGrid.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <div class="empty-icon">📦</div>
          <h3>No exported data found yet</h3>
          <p>${escapeHtml(err.message)}</p>
        </div>
      `;
    }
  }

  init();
})();
