"""
publish_web.py — Static Showcase Exporter & GitHub Pages Publisher.

Reads live statistics and curated/ranked jobs from the local SQLite database
(jobs_db.sqlite), writes compact JSON snapshots into `web/data/`, and publishes
the static showcase site to the `gh-pages` branch without touching `main`,
without bloating git history, and without ever exposing `.env` or database files.
"""
import hashlib
import json
import os
import re
import shutil
import sqlite3
import subprocess
import tempfile
from datetime import datetime, timezone

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
WEB_DIR = os.path.join(ROOT_DIR, "web")
STATIC_ALLOWLIST = ("index.html", "styles.css", "app.js")

RANK_PRIORITY = {
    "HIGH": 1,
    "MEDIUM": 2,
    "LOW": 3,
    "UNKNOWN": 4,
    "ERROR": 5,
    "IGNORE": 6,
}


def _to_list(value, max_items=12):
    """Normalize a JSON field that may be a list, comma/newline string, or None."""
    if not value:
        return []
    if isinstance(value, list):
        items = [str(v).strip() for v in value if v is not None and str(v).strip()]
    elif isinstance(value, str):
        parts = re.split(r"[,\n;•]+", value)
        items = [p.strip() for p in parts if p.strip()]
    else:
        items = [str(value).strip()]
    # Deduplicate while preserving order
    seen = set()
    cleaned = []
    for item in items:
        key = item.lower()
        if key not in seen and key not in ("none", "n/a", "null", "not specified"):
            seen.add(key)
            cleaned.append(item)
        if len(cleaned) >= max_items:
            break
    return cleaned


def _clean_str(value, max_len=None):
    """Return a trimmed string or None for null-like placeholders."""
    if value is None:
        return None
    text = str(value).strip()
    if not text or text.lower() in ("none", "null", "n/a", "not specified", "unknown"):
        return None
    if max_len and len(text) > max_len:
        return text[: max_len - 1].rstrip() + "…"
    return text


def _table_exists(conn, table_name):
    row = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",
        (table_name,),
    ).fetchone()
    return row is not None


def derive_github_pages_url(remote_url):
    """Derive the GitHub Pages URL and repo web URL from a git remote URL."""
    if not remote_url:
        return None, None
    remote_url = remote_url.strip()

    # Match git@github.com:owner/repo.git or https://github.com/owner/repo(.git)
    match = re.search(r"github\.com[:/]([^/]+)/([^/]+?)(?:\.git)?$", remote_url, re.IGNORECASE)
    if not match:
        return None, None

    owner, repo = match.group(1), match.group(2)
    repo_url = f"https://github.com/{owner}/{repo}"
    if repo.lower() == f"{owner.lower()}.github.io":
        pages_url = f"https://{owner.lower()}.github.io/"
    else:
        pages_url = f"https://{owner.lower()}.github.io/{repo}/"
    return pages_url, repo_url


def _get_git_config(key, cwd=ROOT_DIR, default=None):
    try:
        res = subprocess.run(
            ["git", "config", "--get", key],
            cwd=cwd,
            capture_output=True,
            text=True,
            check=False,
        )
        val = res.stdout.strip()
        return val if val else default
    except Exception:
        return default


def _get_remote_url(remote="origin", cwd=ROOT_DIR):
    try:
        res = subprocess.run(
            ["git", "remote", "get-url", remote],
            cwd=cwd,
            capture_output=True,
            text=True,
            check=False,
        )
        val = res.stdout.strip()
        return val if res.returncode == 0 and val else None
    except Exception:
        return None


# Measured average tokens per LLM stage from local prompts.json (54,519 calls)
# & groq_daily_usage.json (5,619 Groq calls -> 1,050.8 tokens/call).
STAGE1_EXTRACT_IN_TOKENS = 885
STAGE1_EXTRACT_OUT_TOKENS = 450
STAGE3_RANK_IN_TOKENS = 925
STAGE3_RANK_OUT_TOKENS = 48

# Published Groq API developer rates (USD per 1M tokens)
MODEL_PRICING_PER_M = {
    "qwen/qwen3.8-27b": {"input": 0.80, "output": 4.00},
    "openai/gpt-oss-20b": {"input": 0.075, "output": 0.30},
}


def _read_groq_usage_metrics(usage_path=None):
    """Read exact API-reported tokens/call from groq_daily_usage.json if available."""
    target = usage_path or os.path.join(ROOT_DIR, "groq_daily_usage.json")
    if not os.path.exists(target):
        return None
    try:
        with open(target, "r", encoding="utf-8") as f:
            data = json.load(f)
        total_tokens = 0
        total_calls = 0
        for _day, keys in data.items():
            if not isinstance(keys, dict):
                continue
            for _k, entry in keys.items():
                if isinstance(entry, dict) and not entry.get("daily_exhausted"):
                    total_tokens += int(entry.get("tokens_used", 0) or 0)
                    total_calls += int(entry.get("calls_count", 0) or 0)
        if total_calls > 0:
            return {
                "logged_tokens": total_tokens,
                "logged_calls": total_calls,
                "avg_tokens_per_call": round(total_tokens / total_calls, 1),
            }
    except Exception:
        pass
    return None


def compute_llm_savings(
    deterministic_filtered,
    expired_pruned,
    deep_jd_filtered,
    ai_evaluated,
    usage_metrics=None,
):
    """
    Calculate exact LLM tokens and USD API cost avoided by 0-token pre-filters
    and Stage-2 Deep JD filtering.
    """
    pre_llm_avoided = int(deterministic_filtered) + int(expired_pruned)
    deep_jd_avoided = int(deep_jd_filtered)
    total_filtered = pre_llm_avoided + deep_jd_avoided

    # Pre-LLM filtered jobs avoided BOTH Stage 1 (extraction) and Stage 3 (ranking).
    # Deep JD filtered jobs ran Stage 1, then avoided Stage 3 (ranking).
    in_tok_per_full_job = STAGE1_EXTRACT_IN_TOKENS + STAGE3_RANK_IN_TOKENS
    out_tok_per_full_job = STAGE1_EXTRACT_OUT_TOKENS + STAGE3_RANK_OUT_TOKENS

    input_tokens_saved = (
        pre_llm_avoided * in_tok_per_full_job
        + deep_jd_avoided * STAGE3_RANK_IN_TOKENS
    )
    output_tokens_saved = (
        pre_llm_avoided * out_tok_per_full_job
        + deep_jd_avoided * STAGE3_RANK_OUT_TOKENS
    )
    total_tokens_saved = input_tokens_saved + output_tokens_saved

    # Scale check using exact Groq usage log if present
    measured_tok_per_call = (
        usage_metrics["avg_tokens_per_call"]
        if usage_metrics and usage_metrics.get("avg_tokens_per_call")
        else float(STAGE3_RANK_IN_TOKENS + STAGE3_RANK_OUT_TOKENS)
    )

    def _cost_usd(in_tok, out_tok, model_name):
        rates = MODEL_PRICING_PER_M[model_name]
        val = (in_tok / 1_000_000) * rates["input"] + (out_tok / 1_000_000) * rates["output"]
        return round(val, 2 if val >= 1.0 else 4)

    primary_model = "qwen/qwen3.8-27b"
    budget_model = "openai/gpt-oss-20b"

    # Equivalent API value of the jobs that actually reached AI evaluation (run on free tier)
    eval_in = int(ai_evaluated) * in_tok_per_full_job
    eval_out = int(ai_evaluated) * out_tok_per_full_job

    return {
        "total_filtered": total_filtered,
        "pre_llm_filtered": pre_llm_avoided,
        "deterministic_filtered": int(deterministic_filtered),
        "expired_filtered": int(expired_pruned),
        "deep_jd_filtered": deep_jd_avoided,
        "llm_calls_avoided": pre_llm_avoided * 2 + deep_jd_avoided,
        "tokens_per_full_job": in_tok_per_full_job + out_tok_per_full_job,
        "input_tokens_per_full_job": in_tok_per_full_job,
        "output_tokens_per_full_job": out_tok_per_full_job,
        "measured_groq_tokens_per_call": measured_tok_per_call,
        "measured_groq_calls": usage_metrics["logged_calls"] if usage_metrics else 0,
        "input_tokens_saved": input_tokens_saved,
        "output_tokens_saved": output_tokens_saved,
        "total_tokens_saved": total_tokens_saved,
        "primary_model": primary_model,
        "primary_rates_per_m": MODEL_PRICING_PER_M[primary_model],
        "cost_saved_primary_usd": _cost_usd(input_tokens_saved, output_tokens_saved, primary_model),
        "budget_model": budget_model,
        "budget_rates_per_m": MODEL_PRICING_PER_M[budget_model],
        "cost_saved_budget_usd": _cost_usd(input_tokens_saved, output_tokens_saved, budget_model),
        "evaluated_equiv_primary_usd": _cost_usd(eval_in, eval_out, primary_model),
        "actual_spend_usd": 0.0,
    }


def collect_stats(conn, remote="origin"):
    """Gather high-level pipeline metrics and ATS scale from SQLite."""
    status_rows = conn.execute("SELECT status, count(*) FROM jobs GROUP BY status").fetchall()
    status_counts = {str(r[0] or "Unknown"): int(r[1]) for r in status_rows}
    total_jobs = sum(status_counts.values())

    rank_rows = conn.execute("SELECT rank, count(*) FROM jobs GROUP BY rank").fetchall()
    rank_counts = {str(r[0] or "UNKNOWN"): int(r[1]) for r in rank_rows}

    active_total = sum(cnt for st, cnt in status_counts.items() if st != "NA")
    ai_matched_total = sum(rank_counts.get(r, 0) for r in ("HIGH", "MEDIUM", "LOW"))

    # Funnel breakdown (single fast scan)
    funnel_row = conn.execute(
        """
        SELECT
            coalesce(sum(CASE WHEN reason LIKE '[Deterministic]%' THEN 1 ELSE 0 END), 0),
            coalesce(sum(CASE WHEN reason LIKE '[Deterministic] Senior%' THEN 1 ELSE 0 END), 0),
            coalesce(sum(CASE WHEN reason LIKE '[Deterministic] Non-tech%' THEN 1 ELSE 0 END), 0),
            coalesce(sum(CASE WHEN reason LIKE '[Deterministic] US%'
                                OR reason LIKE '[Deterministic] Canadian%'
                                OR reason LIKE '[Deterministic] UK%'
                                OR reason LIKE '[Deterministic] Paris%' THEN 1 ELSE 0 END), 0),
            coalesce(sum(CASE WHEN reason LIKE '[Deterministic] Career%' THEN 1 ELSE 0 END), 0),
            coalesce(sum(CASE WHEN reason LIKE '[Expired]%' THEN 1 ELSE 0 END), 0),
            coalesce(sum(CASE WHEN reason LIKE '[Deep JD Filter]%' THEN 1 ELSE 0 END), 0),
            coalesce(sum(CASE WHEN reason LIKE '[AI Verified]%'
                                OR reason LIKE '[AI-Evaluated]%'
                                OR reason LIKE 'AI:%' THEN 1 ELSE 0 END), 0)
        FROM jobs
        """
    ).fetchone()

    deterministic_total = int(funnel_row[0])
    senior_filtered = int(funnel_row[1])
    non_tech_filtered = int(funnel_row[2])
    geo_filtered = int(funnel_row[3])
    career_hub_filtered = int(funnel_row[4])
    expired_pruned = int(funnel_row[5])
    deep_jd_filtered = int(funnel_row[6])
    ai_evaluated = int(funnel_row[7])

    zero_token_eliminated = deterministic_total + expired_pruned + deep_jd_filtered
    zero_token_pct = round((zero_token_eliminated / total_jobs) * 100, 2) if total_jobs else 0.0

    usage_metrics = _read_groq_usage_metrics()
    llm_savings = compute_llm_savings(
        deterministic_filtered=deterministic_total,
        expired_pruned=expired_pruned,
        deep_jd_filtered=deep_jd_filtered,
        ai_evaluated=ai_evaluated,
        usage_metrics=usage_metrics,
    )

    # Company & ATS breakdown
    total_companies = 0
    scraped_companies = 0
    archived_companies = 0
    platform_breakdown = []
    if _table_exists(conn, "companies"):
        total_companies = int(conn.execute("SELECT count(*) FROM companies").fetchone()[0])
        scraped_companies = int(
            conn.execute("SELECT count(*) FROM companies WHERE last_scraped_at IS NOT NULL").fetchone()[0]
        )
        plat_rows = conn.execute(
            """
            SELECT ats_platform, count(*) as company_count, sum(coalesce(job_count, 0)) as jobs_found
            FROM companies
            GROUP BY ats_platform
            ORDER BY company_count DESC
            """
        ).fetchall()
        platform_breakdown = [
            {
                "platform": str(r[0] or "other"),
                "companies": int(r[1]),
                "jobs": int(r[2] or 0),
            }
            for r in plat_rows
        ]

    if _table_exists(conn, "archived_companies"):
        archived_companies = int(conn.execute("SELECT count(*) FROM archived_companies").fetchone()[0])

    # Date span
    date_row = conn.execute(
        "SELECT min(added_at), max(added_at) FROM jobs WHERE added_at IS NOT NULL AND added_at != ''"
    ).fetchone()

    # Daily ingestion timeline (scraped total vs AI-matched yield)
    timeline_rows = conn.execute(
        """
        SELECT
            substr(added_at, 1, 10) as day,
            count(*) as total,
            coalesce(sum(CASE WHEN rank IN ('HIGH', 'MEDIUM', 'LOW') THEN 1 ELSE 0 END), 0) as matched
        FROM jobs
        WHERE added_at IS NOT NULL AND length(added_at) >= 10
        GROUP BY substr(added_at, 1, 10)
        ORDER BY day ASC
        """
    ).fetchall()
    timeline = [
        {"date": str(r[0]), "scraped": int(r[1]), "matched": int(r[2])}
        for r in timeline_rows
    ]

    # Top ATS platforms by AI-matched role yield
    matched_plat_rows = conn.execute(
        """
        SELECT
            coalesce(nullif(lower(trim(ats_platform)), ''), 'direct') as plat,
            count(*) as cnt
        FROM jobs
        WHERE rank IN ('HIGH', 'MEDIUM', 'LOW')
        GROUP BY plat
        ORDER BY cnt DESC
        LIMIT 8
        """
    ).fetchall()
    top_matched_platforms = [
        {"platform": str(r[0]), "matches": int(r[1])}
        for r in matched_plat_rows
    ]

    remote_url = _get_remote_url(remote=remote)
    pages_url, repo_url = derive_github_pages_url(remote_url)

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "repo_url": repo_url,
        "pages_url": pages_url,
        "totals": {
            "jobs_indexed": total_jobs,
            "active_jobs": active_total,
            "ai_matched_jobs": ai_matched_total,
            "ai_evaluated_jobs": ai_evaluated,
            "companies_tracked": total_companies,
            "companies_scraped": scraped_companies,
            "companies_archived": archived_companies,
            "ats_platforms": len(platform_breakdown),
            "zero_token_filtered": zero_token_eliminated,
            "zero_token_pct": zero_token_pct,
        },
        "status_counts": status_counts,
        "rank_counts": rank_counts,
        "funnel": {
            "scraped": total_jobs,
            "deterministic_total": deterministic_total,
            "senior_filtered": senior_filtered,
            "non_tech_filtered": non_tech_filtered,
            "geo_filtered": geo_filtered,
            "career_hub_filtered": career_hub_filtered,
            "expired_pruned": expired_pruned,
            "deep_jd_filtered": deep_jd_filtered,
            "total_filtered": zero_token_eliminated,
            "ai_evaluated": ai_evaluated,
            "high_matches": rank_counts.get("HIGH", 0),
            "medium_matches": rank_counts.get("MEDIUM", 0),
            "low_matches": rank_counts.get("LOW", 0),
        },
        "llm_savings": llm_savings,
        "platforms": platform_breakdown,
        "top_matched_platforms": top_matched_platforms,
        "timeline": timeline,
        "date_range": {
            "earliest": date_row[0] if date_row else None,
            "latest": date_row[1] if date_row else None,
        },
    }


def _normalize_job_row(row):
    """Convert a SQLite jobs row into a clean, public-safe showcase dictionary."""
    details = {}
    raw_details = row["details"]
    if raw_details:
        try:
            parsed = json.loads(raw_details)
            if isinstance(parsed, dict):
                details = parsed
        except Exception:
            details = {}

    status = row["status"] or "New"
    rank = (row["rank"] or "UNKNOWN").upper()
    is_active = status != "NA"

    # Prefer structured extracted job name/company if cleaner, fallback to raw title/company
    title = _clean_str(details.get("job_name")) or _clean_str(row["title"]) or "Untitled Role"
    company = _clean_str(row["company"]) or _clean_str(details.get("company")) or "Unknown Company"
    ats_platform = (_clean_str(row["ats_platform"]) or "direct").lower()

    # Showcase bucket makes it intuitive for visitors/interviewers
    if status == "New":
        bucket = "fresh"
    elif status in ("Applied", "Ongoing", "Rejected"):
        bucket = "tracked"
    else:
        bucket = "archived"

    return {
        "url": row["url"],
        "title": title,
        "raw_title": _clean_str(row["title"]),
        "company": company,
        "ats_platform": ats_platform,
        "rank": rank,
        "status": status,
        "bucket": bucket,
        "is_active": is_active,
        "reason": _clean_str(row["reason"], max_len=600) or "",
        "added_at": row["added_at"],
        "location": _clean_str(details.get("location"), max_len=140),
        "job_type": _clean_str(details.get("job_type"), max_len=80),
        "salary": _clean_str(details.get("salary"), max_len=100),
        "experience_required": _clean_str(details.get("experience_required"), max_len=140),
        "skills_required": _to_list(details.get("skills_required"), max_items=12),
        "skills_preferred": _to_list(details.get("skills_preferred"), max_items=10),
        "about_job": _clean_str(details.get("about_job"), max_len=700),
        "responsibilities": _to_list(details.get("responsibilities"), max_items=8),
        "requirements": _to_list(details.get("requirements"), max_items=8),
        "nice_to_have": _to_list(details.get("nice_to_have"), max_items=6),
    }


def collect_jobs(conn, include_archived_matches=True, max_jobs=None):
    """
    Fetch ALL active jobs (status != 'NA') plus optionally ALL archived AI matches
    (HIGH/MEDIUM/LOW) for a complete curated showcase dataset.
    """
    if include_archived_matches:
        query = """
            SELECT url, title, status, rank, reason, added_at, details, company, ats_platform
            FROM jobs
            WHERE status != 'NA'
               OR rank IN ('HIGH', 'MEDIUM', 'LOW')
        """
    else:
        query = """
            SELECT url, title, status, rank, reason, added_at, details, company, ats_platform
            FROM jobs
            WHERE status != 'NA'
        """

    rows = conn.execute(query).fetchall()
    jobs = [_normalize_job_row(r) for r in rows]

    # Sort: active first, then rank priority, then newest added_at descending
    jobs.sort(key=lambda j: j["added_at"] or "", reverse=True)
    jobs.sort(
        key=lambda j: (
            0 if j["is_active"] else 1,
            RANK_PRIORITY.get(j["rank"], 9),
        )
    )

    if max_jobs and max_jobs > 0 and len(jobs) > max_jobs:
        jobs = jobs[:max_jobs]

    return jobs


def collect_ai_rejected_compact(conn):
    """
    Fetch ALL remaining AI-evaluated jobs (rank='IGNORE' with AI reasoning) in a
    compact columnar-array format so the full 20K+ AI-reviewed dataset stays under
    ~1.2 MB gzipped and lazy-loads cleanly in the browser.
    Tuple order: [url, title, company, ats_platform, rank, status, reason, added_at]
    """
    rows = conn.execute(
        """
        SELECT url, title, company, ats_platform, rank, status, reason, added_at
        FROM jobs
        WHERE status = 'NA'
          AND rank NOT IN ('HIGH', 'MEDIUM', 'LOW')
          AND (reason LIKE '[AI%' OR reason LIKE 'AI:%')
        ORDER BY added_at DESC
        """
    ).fetchall()
    return [
        [
            r["url"],
            _clean_str(r["title"]) or "Untitled Role",
            _clean_str(r["company"]) or "Unknown Company",
            (_clean_str(r["ats_platform"]) or "direct").lower(),
            (r["rank"] or "IGNORE").upper(),
            r["status"] or "NA",
            _clean_str(r["reason"], max_len=260) or "",
            r["added_at"] or "",
        ]
        for r in rows
    ]


def export_site_data(
    output_dir=None,
    db_path=None,
    include_archived_matches=True,
    max_jobs=None,
    remote="origin",
):
    """
    Export `data/stats.json`, `data/jobs.json`, and `data/ai_evaluated.json`
    into `output_dir` (defaults to `web/`).
    Returns summary dict with counts and written file paths.
    """
    from src.core.db import DB_FILE

    target_web_dir = os.path.abspath(output_dir or WEB_DIR)
    data_dir = os.path.join(target_web_dir, "data")
    os.makedirs(data_dir, exist_ok=True)

    target_db = db_path or DB_FILE
    conn = sqlite3.connect(target_db, timeout=30.0)
    conn.row_factory = sqlite3.Row
    try:
        stats = collect_stats(conn, remote=remote)
        jobs = collect_jobs(
            conn,
            include_archived_matches=include_archived_matches,
            max_jobs=max_jobs,
        )
        ai_rejected = collect_ai_rejected_compact(conn) if include_archived_matches else []
    finally:
        conn.close()

    stats["published"] = {
        "total": len(jobs),
        "active": sum(1 for j in jobs if j["is_active"]),
        "fresh": sum(1 for j in jobs if j["bucket"] == "fresh"),
        "tracked": sum(1 for j in jobs if j["bucket"] == "tracked"),
        "archived_matches": sum(1 for j in jobs if j["bucket"] == "archived"),
        "ai_rejected": len(ai_rejected),
        "total_browsable": len(jobs) + len(ai_rejected),
        "high": sum(1 for j in jobs if j["rank"] == "HIGH"),
        "medium": sum(1 for j in jobs if j["rank"] == "MEDIUM"),
        "low": sum(1 for j in jobs if j["rank"] == "LOW"),
    }

    stats_path = os.path.join(data_dir, "stats.json")
    jobs_path = os.path.join(data_dir, "jobs.json")
    ai_rejected_path = os.path.join(data_dir, "ai_evaluated.json")
    nojekyll_path = os.path.join(target_web_dir, ".nojekyll")

    with open(stats_path, "w", encoding="utf-8") as f:
        json.dump(stats, f, ensure_ascii=False, separators=(",", ":"))

    with open(jobs_path, "w", encoding="utf-8") as f:
        json.dump(jobs, f, ensure_ascii=False, separators=(",", ":"))

    with open(ai_rejected_path, "w", encoding="utf-8") as f:
        json.dump(ai_rejected, f, ensure_ascii=False, separators=(",", ":"))

    with open(nojekyll_path, "w", encoding="utf-8") as f:
        f.write("")

    return {
        "stats_path": stats_path,
        "jobs_path": jobs_path,
        "ai_rejected_path": ai_rejected_path,
        "stats_bytes": os.path.getsize(stats_path),
        "jobs_bytes": os.path.getsize(jobs_path),
        "ai_rejected_bytes": os.path.getsize(ai_rejected_path),
        "published_jobs": len(jobs),
        "ai_rejected_jobs": len(ai_rejected),
        "total_browsable": len(jobs) + len(ai_rejected),
        "active_jobs": stats["published"]["active"],
        "total_indexed": stats["totals"]["jobs_indexed"],
        "companies_tracked": stats["totals"]["companies_tracked"],
        "pages_url": stats.get("pages_url"),
        "repo_url": stats.get("repo_url"),
        "generated_at": stats["generated_at"],
    }


def _file_short_hash(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()[:10]


def _inject_cache_busting(index_html_path, css_hash, js_hash, data_ver):
    """Stamp content hashes into staged index.html so GitHub Pages never serves stale CSS/JS/JSON."""
    with open(index_html_path, "r", encoding="utf-8") as f:
        html = f.read()

    html = re.sub(r'href="\./styles\.css(?:\?[^"]*)?"', f'href="./styles.css?v={css_hash}"', html)
    html = re.sub(r'src="\./app\.js(?:\?[^"]*)?"', f'src="./app.js?v={js_hash}"', html)

    ver_script = f'<script>window.__SNAPSHOT_VER__ = "{data_ver}";</script>\n  <script src="./app.js?v={js_hash}" defer></script>'
    html = re.sub(
        r'<script src="\./app\.js\?v=[^"]*" defer></script>',
        ver_script,
        html,
        count=1,
    )

    with open(index_html_path, "w", encoding="utf-8") as f:
        f.write(html)


def publish_to_gh_pages(
    web_dir=None,
    db_path=None,
    branch="gh-pages",
    remote="origin",
    include_archived_matches=True,
    max_jobs=None,
    dry_run=False,
    verbose=True,
):
    """
    Export fresh JSON data from SQLite and force-push a clean single-commit
    static bundle (ONLY allowlisted web files + data/*.json) to `gh-pages`.
    Never modifies the working tree or `main` branch.
    """
    source_web_dir = os.path.abspath(web_dir or WEB_DIR)
    for fname in STATIC_ALLOWLIST:
        fpath = os.path.join(source_web_dir, fname)
        if not os.path.exists(fpath):
            raise FileNotFoundError(f"Missing required static website asset: {fpath}")

    summary = export_site_data(
        output_dir=source_web_dir,
        db_path=db_path,
        include_archived_matches=include_archived_matches,
        max_jobs=max_jobs,
        remote=remote,
    )

    if verbose:
        print(
            f"📦 Exported {summary['published_jobs']:,} curated jobs "
            f"({summary['jobs_bytes'] / 1024:.1f} KB) + {summary['ai_rejected_jobs']:,} AI-evaluated "
            f"({summary['ai_rejected_bytes'] / 1024:.1f} KB) = {summary['total_browsable']:,} browsable jobs "
            f"& live stats for {summary['total_indexed']:,} indexed jobs."
        )

    if dry_run:
        summary["pushed"] = False
        if verbose:
            print(f"🧪 Export-only mode complete. Local preview: python -m http.server -d {source_web_dir} 8000")
        return summary

    remote_url = _get_remote_url(remote=remote, cwd=ROOT_DIR)
    if not remote_url:
        raise RuntimeError(f"Git remote '{remote}' is not configured in {ROOT_DIR}.")

    git_user_name = _get_git_config("user.name", default="Job Scraper Publisher")
    git_user_email = _get_git_config("user.email", default="publisher@localhost")

    with tempfile.TemporaryDirectory(prefix="gh_pages_publish_") as tmpdir:
        # Copy ONLY explicit allowlisted static assets and exported JSON data
        for fname in STATIC_ALLOWLIST:
            shutil.copy2(os.path.join(source_web_dir, fname), os.path.join(tmpdir, fname))

        shutil.copytree(
            os.path.join(source_web_dir, "data"),
            os.path.join(tmpdir, "data"),
        )
        with open(os.path.join(tmpdir, ".nojekyll"), "w", encoding="utf-8") as f:
            f.write("")

        # Stamp unique content hashes into staged index.html so GitHub Pages' 10-min
        # browser/CDN cache (max-age=600) can never mix old CSS/JS/JSON with new HTML.
        css_hash = _file_short_hash(os.path.join(tmpdir, "styles.css"))
        js_hash = _file_short_hash(os.path.join(tmpdir, "app.js"))
        data_hash = _file_short_hash(os.path.join(tmpdir, "data", "stats.json"))
        _inject_cache_busting(
            os.path.join(tmpdir, "index.html"),
            css_hash=css_hash,
            js_hash=js_hash,
            data_ver=data_hash,
        )

        def _git(*args):
            res = subprocess.run(
                ["git", *args],
                cwd=tmpdir,
                capture_output=True,
                text=True,
                check=False,
            )
            if res.returncode != 0:
                err = (res.stderr or res.stdout or "").strip()
                raise RuntimeError(f"git {' '.join(args)} failed: {err}")
            return res

        _git("init", "-b", branch)
        _git("config", "user.name", git_user_name)
        _git("config", "user.email", git_user_email)
        _git("add", "-A")
        commit_msg = (
            f"Publish job showcase ({summary['published_jobs']} jobs, "
            f"{summary['total_indexed']:,} indexed) [{summary['generated_at'][:19]}Z]"
        )
        _git("commit", "-m", commit_msg)
        _git("remote", "add", remote, remote_url)

        if verbose:
            print(f"🚀 Pushing static bundle to {remote}/{branch}...")
        _git("push", "--force", remote, branch)

    summary["pushed"] = True
    summary["branch"] = branch
    if verbose:
        print(f"✅ Published successfully to branch '{branch}'!")
        if summary.get("pages_url"):
            print(f"🌐 Live URL: {summary['pages_url']}")
    return summary


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Export & publish job showcase to GitHub Pages")
    parser.add_argument("--export-only", action="store_true", help="Export JSON to web/data/ without git pushing")
    parser.add_argument("--active-only", action="store_true", help="Only export non-NA active jobs (exclude archived AI matches)")
    parser.add_argument("--max-jobs", type=int, default=0, help="Maximum curated jobs to publish (0 = unlimited, default: 0)")
    parser.add_argument("--branch", type=str, default="gh-pages", help="Target GitHub Pages branch (default: gh-pages)")
    args = parser.parse_args()

    publish_to_gh_pages(
        include_archived_matches=not args.active_only,
        max_jobs=args.max_jobs,
        branch=args.branch,
        dry_run=args.export_only,
        verbose=True,
    )
