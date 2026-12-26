import json
import os
import sqlite3
import tempfile
import unittest

from src.core.db import init_db
from src.core.publish_web import (
    _inject_cache_busting,
    derive_github_pages_url,
    export_site_data,
    publish_to_gh_pages,
)


class TestPublishWeb(unittest.TestCase):
    def test_derive_github_pages_url(self):
        pages, repo = derive_github_pages_url("https://github.com/SawanTeja/web-scraper-job-search.git")
        self.assertEqual(pages, "https://sawanteja.github.io/web-scraper-job-search/")
        self.assertEqual(repo, "https://github.com/SawanTeja/web-scraper-job-search")

        pages_ssh, repo_ssh = derive_github_pages_url("git@github.com:Alice/my-repo.git")
        self.assertEqual(pages_ssh, "https://alice.github.io/my-repo/")
        self.assertEqual(repo_ssh, "https://github.com/Alice/my-repo")

        pages_root, _ = derive_github_pages_url("https://github.com/Alice/alice.github.io.git")
        self.assertEqual(pages_root, "https://alice.github.io/")

        self.assertEqual(derive_github_pages_url("https://example.com/foo/bar"), (None, None))

    def _create_sample_db(self, db_path):
        conn = sqlite3.connect(db_path)
        init_db(conn)
        conn.executemany(
            """
            INSERT INTO jobs (url, title, status, rank, reason, added_at, details, company, ats_platform)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    "https://boards.greenhouse.io/acme/jobs/1",
                    "Acme - Software Intern",
                    "New",
                    "HIGH",
                    "[AI Verified] Strong fit for CS intern.",
                    "2026-12-05T10:00:00+00:00",
                    json.dumps({
                        "job_name": "Software Engineering Intern",
                        "company": "Acme Corp",
                        "location": "Bengaluru, India",
                        "skills_required": ["Python", "React", "SQL"],
                        "responsibilities": ["Build backend APIs"],
                    }),
                    "Acme Corp",
                    "greenhouse",
                ),
                (
                    "https://jobs.ashbyhq.com/beta/2",
                    "Beta - Backend Engineer",
                    "Applied",
                    "MEDIUM",
                    "[AI Verified] Good early-career role.",
                    "2026-12-06T10:00:00+00:00",
                    "{broken json",
                    "Beta Inc",
                    "ashby",
                ),
                (
                    "https://acme.wd1.myworkdayjobs.com/jobs/3",
                    "Archived High Match",
                    "NA",
                    "HIGH",
                    "[AI Verified] Great past match.",
                    "2026-11-20T10:00:00+00:00",
                    json.dumps({"job_name": "Systems Intern", "skills_required": "C++, Linux"}),
                    "WorkdayCo",
                    "workday",
                ),
                (
                    "https://jobs.lever.co/old/4",
                    "Senior Staff Manager",
                    "NA",
                    "IGNORE",
                    "[Deterministic] Senior/Lead level detected in title: 'Senior'",
                    "2026-11-10T10:00:00+00:00",
                    None,
                    "OldCo",
                    "lever",
                ),
            ],
        )
        conn.execute(
            """
            INSERT INTO companies (name, ats_platform, identifier, career_url, last_scraped_at, job_count, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            ("Acme Corp", "greenhouse", "acme", "https://boards.greenhouse.io/acme", "2026-12-06T00:00:00+00:00", 12, "2026-11-01T00:00:00+00:00"),
        )
        conn.commit()
        conn.close()

    def test_export_and_dry_run_publish(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = os.path.join(tmpdir, "test.sqlite")
            web_dir = os.path.join(tmpdir, "web")
            os.makedirs(web_dir)
            for fname in ("index.html", "styles.css", "app.js"):
                with open(os.path.join(web_dir, fname), "w", encoding="utf-8") as f:
                    f.write("/* stub */")

            self._create_sample_db(db_path)

            res = publish_to_gh_pages(
                web_dir=web_dir,
                db_path=db_path,
                include_archived_matches=True,
                dry_run=True,
                verbose=False,
            )

            self.assertFalse(res["pushed"])
            self.assertEqual(res["published_jobs"], 3)
            self.assertEqual(res["active_jobs"], 2)
            self.assertEqual(res["total_indexed"], 4)
            self.assertEqual(res["companies_tracked"], 1)

            with open(res["jobs_path"], encoding="utf-8") as f:
                jobs = json.load(f)
            # Active HIGH first, then active MEDIUM, then archived HIGH
            self.assertEqual([j["url"] for j in jobs], [
                "https://boards.greenhouse.io/acme/jobs/1",
                "https://jobs.ashbyhq.com/beta/2",
                "https://acme.wd1.myworkdayjobs.com/jobs/3",
            ])
            self.assertEqual(jobs[0]["bucket"], "fresh")
            self.assertEqual(jobs[1]["bucket"], "tracked")
            self.assertEqual(jobs[2]["bucket"], "archived")
            self.assertEqual(jobs[2]["skills_required"], ["C++", "Linux"])

            with open(res["stats_path"], encoding="utf-8") as f:
                stats = json.load(f)
            self.assertEqual(stats["funnel"]["senior_filtered"], 1)
            self.assertEqual(stats["funnel"]["ai_evaluated"], 3)
            self.assertEqual(stats["platforms"][0]["platform"], "greenhouse")
            self.assertGreaterEqual(len(stats["timeline"]), 1)
            self.assertGreaterEqual(len(stats["top_matched_platforms"]), 1)
            self.assertEqual(stats["llm_savings"]["total_filtered"], 1)
            self.assertGreater(stats["llm_savings"]["total_tokens_saved"], 0)
            self.assertGreater(stats["llm_savings"]["cost_saved_primary_usd"], 0)

            # Active-only mode excludes archived matches
            active_res = export_site_data(
                output_dir=web_dir,
                db_path=db_path,
                include_archived_matches=False,
            )
            self.assertEqual(active_res["published_jobs"], 2)

    def test_inject_cache_busting(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            html_path = os.path.join(tmpdir, "index.html")
            with open(html_path, "w", encoding="utf-8") as f:
                f.write(
                    '<link rel="stylesheet" href="./styles.css" />\n'
                    '  <script src="./app.js" defer></script>\n'
                )
            _inject_cache_busting(html_path, "css123", "js456", "data789")
            with open(html_path, encoding="utf-8") as f:
                out = f.read()
            self.assertIn('href="./styles.css?v=css123"', out)
            self.assertIn('src="./app.js?v=js456"', out)
            self.assertIn('window.__SNAPSHOT_VER__ = "data789";', out)


if __name__ == "__main__":
    unittest.main()
