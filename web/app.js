(() => {
  "use strict";

  const PAGE_SIZE = 30;
  const SAVED_STORAGE_KEY = "ats_showcase_saved_urls_v1";

  const state = {
    stats: null,
    curatedJobs: [],
    aiRejectedJobs: [],
    aiRejectedLoaded: false,
    aiRejectedLoading: false,
    filtered: [],
    visibleCount: PAGE_SIZE,
    query: "",
    scope: "CURATED",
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
    kpiFiltered: document.getElementById("kpi-filtered"),
    kpiFilteredMeta: document.getElementById("kpi-filtered-meta"),
    kpiSaved: document.getElementById("kpi-saved"),
    kpiSavedMeta: document.getElementById("kpi-saved-meta"),
    kpiMatched: document.getElementById("kpi-matched"),
    kpiMatchedMeta: document.getElementById("kpi-matched-meta"),
    tabJobsCount: document.getElementById("tab-jobs-count"),
    pillScopeCurated: document.getElementById("pill-scope-curated"),
    pillScopeRejected: document.getElementById("pill-scope-rejected"),
    pillScopeAll: document.getElementById("pill-scope-all"),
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
    savingsFormulaNote: document.getElementById("savings-formula-note"),
    savingsGrid: document.getElementById("savings-grid"),
    funnelChart: document.getElementById("funnel-chart"),
    atsChart: document.getElementById("ats-chart"),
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
    if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(2)}B`;
    if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
    if (val >= 1_000) return `${(val / 1_000).toFixed(1)}K`;
    return String(val);
  }

  function fmtUsd(n) {
    const val = Number(n || 0);
    if (val >= 100) return `$${Math.round(val).toLocaleString()}`;
    return `$${val.toFixed(2)}`;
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

  function buildSearchBlob(j) {
    return [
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
      .toLowerCase();
  }

  function getActivePool() {
    if (state.scope === "ai_rejected") return state.aiRejectedJobs;
    if (state.scope === "ALL_AI" || state.scope === "saved") {
      return state.aiRejectedLoaded
        ? state.curatedJobs.concat(state.aiRejectedJobs)
        : state.curatedJobs;
    }
    return state.curatedJobs;
  }

  async function ensureAiRejectedLoaded() {
    if (state.aiRejectedLoaded || state.aiRejectedLoading) return;
    state.aiRejectedLoading = true;
    els.resultsSummary.textContent = "Loading all AI-evaluated jobs…";
    try {
      const ver = window.__SNAPSHOT_VER__ ? `?v=${encodeURIComponent(window.__SNAPSHOT_VER__)}` : `?v=${Date.now()}`;
      const res = await fetch(`./data/ai_evaluated.json${ver}`, { cache: "no-store" });
      if (res.ok) {
        const tuples = await res.json();
        state.aiRejectedJobs = (Array.isArray(tuples) ? tuples : []).map((row) => {
          const obj = {
            url: row[0],
            title: row[1] || "Untitled Role",
            company: row[2] || "Unknown Company",
            ats_platform: row[3] || "direct",
            rank: row[4] || "IGNORE",
            status: row[5] || "NA",
            reason: row[6] || "",
            added_at: row[7] || "",
            bucket: "ai_rejected",
            is_active: false,
            skills_required: [],
            skills_preferred: [],
          };
          obj._searchBlob = buildSearchBlob(obj);
          return obj;
        });
        state.aiRejectedLoaded = true;
        populatePlatformFilter(getActivePool());
      }
    } catch (_) {
      // ignore fetch error
    } finally {
      state.aiRejectedLoading = false;
    }
  }

  function renderStats(stats) {
    const t = stats.totals || {};
    const pub = stats.published || {};
    const sav = stats.llm_savings || {};

    els.kpiIndexed.textContent = fmtInt(t.jobs_indexed);
    els.kpiIndexedMeta.textContent = `${fmtInt(t.companies_tracked)} ATS boards · ${fmtInt(t.ats_platforms)} platforms`;

    els.kpiFiltered.textContent = fmtInt(sav.total_filtered ?? t.zero_token_filtered);
    els.kpiFilteredMeta.textContent = `${Number(t.zero_token_pct || 0).toFixed(2)}% eliminated with 0 AI tokens`;

    els.kpiSaved.textContent = fmtUsd(sav.cost_saved_primary_usd || 0);
    els.kpiSavedMeta.textContent = `${fmtCompact(sav.total_tokens_saved || 0)} tokens avoided · $0 spend`;

    els.kpiMatched.textContent = fmtInt(t.ai_matched_jobs);
    els.kpiMatchedMeta.textContent = `${fmtInt(pub.active || t.active_jobs)} active · ${fmtInt(pub.total_browsable || pub.total)} browsable`;

    els.tabJobsCount.textContent = fmtInt(pub.total_browsable || pub.total || state.curatedJobs.length);
    els.pillScopeCurated.textContent = `Curated (${fmtInt(pub.total || state.curatedJobs.length)})`;
    els.pillScopeRejected.textContent = `AI Rejected (${fmtInt(pub.ai_rejected || 0)})`;
    els.pillScopeAll.textContent = `All AI-Evaluated (${fmtInt(pub.total_browsable || pub.total || 0)})`;

    if (stats.generated_at) {
      els.syncText.textContent = `Synced ${fmtRelativeTime(stats.generated_at)}`;
      els.syncPill.title = `Last published from local pipeline: ${new Date(stats.generated_at).toLocaleString()}`;
    }

    if (stats.repo_url) {
      els.repoLink.href = safeUrl(stats.repo_url);
    }

    renderAnalytics(stats);
  }

  function renderAnalytics(stats) {
    const f = stats.funnel || {};
    const sav = stats.llm_savings || {};
    const total = Math.max(f.scraped || 1, 1);

    const pRates = sav.primary_rates_per_m || { input: 0.8, output: 4.0 };
    const bRates = sav.budget_rates_per_m || { input: 0.075, output: 0.3 };

    els.savingsFormulaNote.textContent =
      `Exact calculation from ${fmtInt(sav.total_filtered)} filtered jobs ` +
      `(${fmtInt(sav.llm_calls_avoided)} LLM calls skipped · ~${fmtInt(sav.tokens_per_full_job)} tokens/2-stage job` +
      `${sav.measured_groq_calls ? `; ${sav.measured_groq_tokens_per_call} measured tok/call across ${fmtInt(sav.measured_groq_calls)} Groq logs` : ""}).`;

    const tiles = [
      {
        label: "Total Filtered",
        value: fmtInt(sav.total_filtered || 0),
        sub: `${((Number(sav.total_filtered || 0) / total) * 100).toFixed(2)}% of ${fmtCompact(total)} indexed`,
        hi: false,
      },
      {
        label: "Tokens Avoided",
        value: fmtCompact(sav.total_tokens_saved || 0),
        sub: `${fmtCompact(sav.input_tokens_saved)} in · ${fmtCompact(sav.output_tokens_saved)} out`,
        hi: false,
      },
      {
        label: `Saved (${sav.primary_model || "qwen3.8-27b"})`,
        value: fmtUsd(sav.cost_saved_primary_usd || 0),
        sub: `$${pRates.input}/M in · $${pRates.output}/M out`,
        hi: true,
      },
      {
        label: `Saved (${sav.budget_model || "gpt-oss-20b"})`,
        value: fmtUsd(sav.cost_saved_budget_usd || 0),
        sub: `$${bRates.input}/M in · $${bRates.output}/M out`,
        hi: false,
      },
      {
        label: "Actual LLM Spend",
        value: "$0.00",
        sub: `${fmtUsd(sav.evaluated_equiv_primary_usd || 0)} eval value via free rotation`,
        hi: false,
      },
    ];

    els.savingsGrid.innerHTML = tiles
      .map(
        (tile) => `
        <div class="savings-tile ${tile.hi ? "savings-tile-highlight" : ""}">
          <span class="savings-tile-label">${esc(tile.label)}</span>
          <strong class="savings-tile-value">${esc(tile.value)}</strong>
          <span class="savings-tile-sub">${esc(tile.sub)}</span>
        </div>
      `
      )
      .join("");

    const funnelItems = [
      { label: "Total Jobs Scraped & Indexed", count: f.scraped || 0, cls: "" },
      { label: "0-Token Filter: Senior / Lead / Staff", count: f.senior_filtered || 0, cls: "bar-fill-peri" },
      { label: "0-Token Filter: Non-Tech Positions", count: f.non_tech_filtered || 0, cls: "bar-fill-peri" },
      { label: "0-Token Filter: Stale / Expired (>24h)", count: f.expired_pruned || 0, cls: "bar-fill-peri" },
      { label: "0-Token Filter: Ineligible Regions", count: f.geo_filtered || 0, cls: "bar-fill-peri" },
      { label: "0-Token Deep JD Guard (>= 1 yr exp)", count: f.deep_jd_filtered || 0, cls: "bar-fill-peri" },
      { label: "Total Eliminated Before AI Ranking", count: f.total_filtered || sav.total_filtered || 0, cls: "" },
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
    const prev = state.platform;
    const counts = new Map();
    for (const j of jobs) {
      const p = (j.ats_platform || "direct").toLowerCase();
      counts.set(p, (counts.get(p) || 0) + 1);
    }
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    els.platformSelect.innerHTML =
      `<option value="ALL">All ATS Platforms (${fmtInt(jobs.length)})</option>` +
      sorted
        .map(([plat, cnt]) => `<option value="${esc(plat)}">${esc(titleCase(plat))} (${fmtInt(cnt)})</option>`)
        .join("");
    if ([...counts.keys()].includes(prev)) {
      els.platformSelect.value = prev;
    } else {
      state.platform = "ALL";
      els.platformSelect.value = "ALL";
    }
  }

  function applyFilters() {
    const pool = getActivePool();
    const q = state.query.trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];

    const filtered = pool.filter((job) => {
      if (state.scope === "active" && !job.is_active) return false;
      if (state.scope === "fresh" && job.bucket !== "fresh") return false;
      if (state.scope === "tracked" && job.bucket !== "tracked") return false;
      if (state.scope === "ai_rejected" && job.bucket !== "ai_rejected") return false;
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
    return "badge-low";
  }

  function bucketBadge(job) {
    if (job.bucket === "fresh") return `<span class="badge badge-fresh">Fresh</span>`;
    if (job.bucket === "tracked") return `<span class="badge badge-tracked">${esc(job.status)}</span>`;
    if (job.bucket === "ai_rejected") return `<span class="badge badge-archived">AI Rejected</span>`;
    return `<span class="badge badge-archived">Archived Match</span>`;
  }

  function renderJobs() {
    const total = state.filtered.length;
    const totalBrowsable = (state.stats && state.stats.published && state.stats.published.total_browsable) || state.curatedJobs.length;
    const isFiltered =
      state.query.trim() !== "" ||
      state.scope !== "CURATED" ||
      state.rank !== "ALL" ||
      state.platform !== "ALL";

    els.resetFiltersBtn.classList.toggle("hidden", !isFiltered);
    els.resultsSummary.textContent = `Showing ${fmtInt(Math.min(state.visibleCount, total))} of ${fmtInt(total)} matching jobs (${fmtInt(totalBrowsable)} AI-evaluated & active jobs available)`;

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
      parts.push(`<div class="modal-section"><h4>AI Evaluation Reasoning</h4><div class="ai-callout">${esc(job.reason)}</div></div>`);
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
      parts.push(`<div class="modal-section"><p style="color:#6c7591;">Open the live ATS posting to view full role details.</p></div>`);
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
    state.scope = "CURATED";
    state.rank = "ALL";
    state.platform = "ALL";
    els.searchInput.value = "";
    els.scopePills.querySelectorAll(".pill").forEach((p) => p.classList.toggle("active", p.dataset.scope === "CURATED"));
    els.rankPills.querySelectorAll(".pill").forEach((p) => p.classList.toggle("active", p.dataset.rank === "ALL"));
    populatePlatformFilter(getActivePool());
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
      }, 150);
    });

    els.platformSelect.addEventListener("change", (e) => {
      state.platform = e.target.value;
      applyFilters();
    });

    els.sortSelect.addEventListener("change", (e) => {
      state.sort = e.target.value;
      applyFilters();
    });

    els.scopePills.addEventListener("click", async (e) => {
      const btn = e.target.closest(".pill");
      if (!btn) return;
      state.scope = btn.dataset.scope;
      els.scopePills.querySelectorAll(".pill").forEach((p) => p.classList.toggle("active", p === btn));
      if ((state.scope === "ai_rejected" || state.scope === "ALL_AI") && !state.aiRejectedLoaded) {
        await ensureAiRejectedLoaded();
      } else {
        populatePlatformFilter(getActivePool());
      }
      applyFilters();
    });

    els.rankPills.addEventListener("click", async (e) => {
      const btn = e.target.closest(".pill");
      if (!btn) return;
      state.rank = btn.dataset.rank;
      els.rankPills.querySelectorAll(".pill").forEach((p) => p.classList.toggle("active", p === btn));
      if (state.rank === "IGNORE" && !state.aiRejectedLoaded) {
        state.scope = "ALL_AI";
        els.scopePills.querySelectorAll(".pill").forEach((p) => p.classList.toggle("active", p.dataset.scope === "ALL_AI"));
        await ensureAiRejectedLoaded();
      }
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
      state.curatedJobs = (Array.isArray(jobs) ? jobs : []).map((j) => ({
        ...j,
        _searchBlob: buildSearchBlob(j),
      }));

      renderStats(stats);
      populatePlatformFilter(state.curatedJobs);
      applyFilters();
    } catch (err) {
      els.syncText.textContent = "Snapshot missing";
      els.resultsSummary.textContent = err.message;
      els.jobsGrid.innerHTML = `<div class="card empty-state" style="grid-column:1/-1;"><h3>Snapshot unavailable</h3><p>${esc(err.message)}</p></div>`;
    }
  }

  init();
})();
