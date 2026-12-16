import importlib.util
from pathlib import Path
import copy
import unittest
from unittest.mock import patch, MagicMock
from urllib.error import HTTPError

path = Path(__file__).resolve().parents[1] / "scripts" / "cloudflare_release.py"
spec = importlib.util.spec_from_file_location("cloudflare_release", path)
cr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cr)

class ReleaseChecks(unittest.TestCase):
    def setUp(self):
        self.repo = {"full_name": cr.REPO}
        self.run = dict(id=99, event="pull_request", path=".github/workflows/release-readiness.yml",
                        status="completed", conclusion="success", repository=self.repo,
                        head_repository=self.repo, run_attempt=2, head_sha="a"*40)
        self.pr = dict(number=10, merged=True, merge_commit_sha="d"*40,
                       base=dict(ref="main", repo=self.repo), head=dict(sha="a"*40, repo=self.repo))
        self.proof = dict(repository=cr.REPO, run_id=99, attempt=2, pr=10,
                          tested_sha="b"*40, tree="c"*40, base="e"*40, head="a"*40)
        self.project = dict(name="basecamp", subdomain=cr.SITE, production_branch="main",
                            source=dict(type="github", config=dict(owner="bsatroop120",
                                repo_name="troop120-toolbox", production_deployments_enabled=False,
                                preview_deployment_setting="none")))
    def check(self, proof=None, run=None, pr=None, head="d"*40, parent="e"*40, tree="c"*40):
        cr.validate_proof(proof or self.proof, run or self.run, pr or self.pr, head, parent, tree)
    def test_matching_release(self):
        cr.validate_run(self.run, 99)
        self.check()
    def test_failed_or_wrong_workflow(self):
        for key, value in [("conclusion","failure"), ("status","in_progress"),
                           ("event","push"), ("path","other.yml"), ("head_repository",{})]:
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                cr.validate_run(dict(self.run, **{key:value}), 99)
    def test_stale_and_different_tree(self):
        for kwargs in [dict(head="f"*40), dict(parent="f"*40), dict(tree="f"*40),
                       dict(proof=dict(self.proof, attempt=1)),
                       dict(pr=dict(self.pr, merged=False)),
                       dict(run=dict(self.run, head_sha="f"*40))]:
            with self.subTest(kwargs=kwargs), self.assertRaises(RuntimeError):
                self.check(**kwargs)
    def test_only_expected_project(self):
        self.assertEqual(cr.validate_project(self.project), "basecamp")
        for key, value in [("production_deployments_enabled", True),
                           ("preview_deployment_setting", "all"), ("owner","wrong")]:
            p = copy.deepcopy(self.project)
            p["source"]["config"][key] = value
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                cr.validate_project(p)
        with self.assertRaises(RuntimeError):
            cr.validate_project(dict(self.project, subdomain="other.pages.dev"))
    def test_ledger_must_be_complete(self):
        local, legacy, rows = {"1","2","3"}, {"1"}, [{"version":"2"},{"version":"3"}]
        cr.validate_ledger(local, legacy, rows, {"2","3"})
        for remote in [{"2"},{"2","3","4"},set()]:
            with self.subTest(remote=remote), self.assertRaises(RuntimeError):
                cr.validate_ledger(local, legacy, rows, remote)
        with self.assertRaises(RuntimeError):
            cr.validate_ledger(local, legacy, rows[:1], {"2"})

    def test_only_latest_exact_successful_run(self):
        good = dict(self.run, created_at="2026-12-13T20:00:00Z")
        self.assertEqual(cr.select_release_run([good], "a"*40), 99)
        with self.assertRaises(RuntimeError):
            cr.select_release_run([good], "f"*40)
        with self.assertRaises(RuntimeError):
            cr.select_release_run([good, dict(good, id=100, conclusion="failure")], "a"*40)
    def test_only_unique_exact_merged_pr(self):
        pr = dict(self.pr, merged_at="2026-12-13T20:00:00Z")
        self.assertEqual(cr.select_merged_pr([pr], "d"*40)["number"], 10)
        for prs, head in [([], "d"*40), ([pr, pr], "d"*40), ([pr], "f"*40)]:
            with self.subTest(prs=prs, head=head), self.assertRaises(RuntimeError):
                cr.select_merged_pr(prs, head)
    def test_release_dependencies_cannot_be_skipped(self):
        self.assertFalse(cr.dependency_plan(["docs/index.html"]))
        self.assertTrue(cr.dependency_plan(["supabase/migrations/20261213190500_example.sql"]))
        self.assertTrue(cr.dependency_plan(["supabase/functions/google-calendar-refresh/index.ts"]))
        self.assertTrue(cr.dependency_plan(["supabase/functions/album-preview/index.ts"]))
        self.assertTrue(cr.dependency_plan(["supabase/ci/document_storage_release.py"]))
        self.assertEqual(cr.function_plan(["supabase/ci/document_storage_release.py"]),
                         ([], ["resource-document-sources"]))
        self.assertTrue(cr.dependency_plan(["supabase/functions/_shared/basecamp_cors.ts"]))
        self.assertFalse(cr.dependency_plan(["supabase/functions/_shared/basecamp_cors_test.ts"]))
        for path in ("supabase/functions/basecamp-backups/index.ts", "supabase/functions/_shared/unknown.ts"):
            with self.assertRaises(RuntimeError):
                cr.dependency_plan([path])

    def test_canonical_deployment_must_match_exact_clean_production_commit(self):
        deployment = dict(environment="production", is_skipped=False,
                          latest_stage=dict(name="deploy", status="success"),
                          deployment_trigger=dict(metadata=dict(branch="main", commit_hash="d"*40, commit_dirty=False)))
        self.assertTrue(cr.live_deployment_matches({"canonical_deployment":deployment}, "d"*40))
        for bad in [None, {}, dict(deployment, environment="preview"),
                    dict(deployment, is_skipped=True),
                    dict(deployment, latest_stage=None),
                    dict(deployment, deployment_trigger=None),
                    dict(deployment, deployment_trigger={"metadata":None}),
                    dict(deployment, deployment_trigger={"metadata":{"branch":"main","commit_hash":"f"*40}})]:
            with self.subTest(bad=bad):
                self.assertFalse(cr.live_deployment_matches({"canonical_deployment":bad}, "d"*40))
    def test_public_verifier_uses_descriptive_agent_and_approved_host(self):
        response = MagicMock()
        response.__enter__.return_value = response
        response.geturl.return_value = "https://" + cr.SITE + "/?release=" + "d"*40
        response.status = 200
        response.read.return_value = b"fictional"
        with patch.object(cr, "urlopen", return_value=response) as open_url:
            self.assertEqual(cr.public_asset_bytes("", "d"*40), b"fictional")
            request = open_url.call_args.args[0]
            self.assertEqual(request.get_header("User-agent"), "Basecamp-Release-Verification/1.0")
            self.assertEqual(request.get_header("Accept-encoding"), "identity")
            response.geturl.return_value = "https://other.invalid/"
            with self.assertRaisesRegex(RuntimeError, "approved host"):
                cr.public_asset_bytes("", "d"*40)
    def test_public_http_error_is_diagnostic_not_success(self):
        with patch.object(cr, "urlopen", side_effect=HTTPError("https://"+cr.SITE,403,"Forbidden",{},None)):
            with self.assertRaisesRegex(RuntimeError,"index.html returned HTTP 403"):
                cr.public_asset_bytes("", "d"*40)
    def test_mismatched_bytes_never_pass(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root/"docs").mkdir()
            (root/"docs"/"sample.js").write_bytes(b"expected")
            with patch.object(cr,"ROOT",root), patch.object(cr,"public_asset_bytes",return_value=b"wrong"), patch.object(cr.time,"sleep"):
                with self.assertRaisesRegex(RuntimeError,"differs from the uploaded release"):
                    cr.verify_asset("sample.js","sample.js","d"*40)
            with patch.object(cr,"ROOT",root), patch.object(cr,"public_asset_bytes",return_value=b"expected"):
                cr.verify_asset("sample.js","sample.js","d"*40)

    def test_staged_release_fingerprints_exact_assets_and_preserves_source(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source = root / "docs"
            source.mkdir()
            index = cr.RELEASE_PLACEHOLDER + '\n<script src="./app.js?v=old"></script><link rel="stylesheet" href="./style.css"><script src="https://example.com/other.js"></script>'
            (source / "index.html").write_text(index, encoding="utf-8")
            (source / "app.js").write_bytes(b"old code")
            (source / "style.css").write_bytes(b"unchanged style")
            (source / "basecamp-sw-v1.js").write_bytes(b"existing worker")
            one, two = root / "one", root / "two"
            cr.build_staged_release(source, one, "a"*40)
            (source / "app.js").write_bytes(b"new code")
            cr.build_staged_release(source, two, "b"*40)
            self.assertEqual((source / "index.html").read_text(), index)
            self.assertFalse((source / "release-info.json").exists())
            self.assertEqual((one / "basecamp-sw-v1.js").read_bytes(), b"existing worker")
            first, second = [(d / "index.html").read_text() for d in (one, two)]
            self.assertIn("app.js?v=old&amp;asset=" + cr.hashlib.sha256(b"old code").hexdigest()[:24], first)
            self.assertIn("app.js?v=old&amp;asset=" + cr.hashlib.sha256(b"new code").hexdigest()[:24], second)
            unchanged = "style.css?asset=" + cr.hashlib.sha256(b"unchanged style").hexdigest()[:24]
            self.assertIn(unchanged, first)
            self.assertIn(unchanged, second)
            self.assertIn('src="https://example.com/other.js"', second)
            self.assertIn('content="' + "b"*40 + '"', second)
            self.assertEqual(cr.json.loads((two / "release-info.json").read_text()), {"release":"b"*40})
            with self.assertRaises(RuntimeError):
                cr.build_staged_release(source, two, "b"*40)
            with self.assertRaises(RuntimeError):
                cr.render_release_index(index.replace("app.js", "missing.js"), source, "a"*40)

    def test_current_reviewed_index_can_be_stamped(self):
        docs = cr.ROOT / "docs"
        index = (docs / "index.html").read_text(encoding="utf-8")
        stamped = cr.render_release_index(index, docs, "e"*40)
        self.assertIn('content="' + "e"*40 + '"', stamped)
        self.assertGreater(stamped.count("asset="), 100)
        self.assertNotIn(cr.RELEASE_PLACEHOLDER, stamped)
        self.assertIn("release-update-v1.js?asset=", stamped)

    def test_canonical_custom_host_requires_revalidation(self):
        response = MagicMock()
        response.__enter__.return_value = response
        response.geturl.return_value = "https://" + cr.CUSTOM_SITE + "/"
        response.status = 200
        response.read.return_value = b"fictional"
        response.headers = {"Cache-Control":"no-cache, max-age=0, must-revalidate"}
        with patch.object(cr, "urlopen", return_value=response) as open_url:
            self.assertEqual(cr.public_asset_bytes("", "d"*40, host=cr.CUSTOM_SITE, canonical=True, require_cache=True), b"fictional")
            self.assertEqual(open_url.call_args.args[0].full_url, "https://" + cr.CUSTOM_SITE + "/")
            response.headers = {"Cache-Control":"public, max-age=14400"}
            with self.assertRaisesRegex(RuntimeError, "cache policy"):
                cr.public_asset_bytes("", "d"*40, host=cr.CUSTOM_SITE, canonical=True, require_cache=True)
        self.assertTrue(cr.cache_revalidates("no-store", marker=True))
        self.assertFalse(cr.cache_revalidates("max-age=0, must-revalidate", marker=True))
        self.assertFalse(cr.cache_revalidates("public, max-age=14400"))

    def test_custom_shell_allows_only_cloudflare_analytics_tag(self):
        import tempfile
        marker = b'<meta name="basecamp-release" content="' + b"d"*40 + b'">\n'
        exact = marker + b'<script src="app.js?asset=approved"></script>\n</body>\n'
        beacon = (b'<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js/v123" '
                  b'integrity="sha512-abcDEF123==" data-cf-beacon=\'{"version":"2024.11.0",'
                  b'"token":"0123456789abcdef0123456789abcdef","r":1,"spa":2}\' '
                  b'crossorigin="anonymous"></script>\n')
        with tempfile.TemporaryDirectory() as tmp:
            bundle = Path(tmp)
            (bundle/"index.html").write_bytes(exact)
            with patch.object(cr,"public_asset_bytes",return_value=exact+beacon):
                cr.verify_asset("", "index.html", "d"*40, bundle, host=cr.CUSTOM_SITE)
            for payload, host in [
                (exact+beacon, cr.SITE),
                (exact+beacon+beacon, cr.CUSTOM_SITE),
                (exact+beacon.replace(b"static.cloudflareinsights.com",b"other.invalid"), cr.CUSTOM_SITE),
                (exact+beacon.replace(b'crossorigin=',b'onload="evil()" crossorigin='), cr.CUSTOM_SITE),
                (exact.replace(b"d"*40,b"e"*40)+beacon, cr.CUSTOM_SITE),
                (exact.replace(b"asset=approved",b"asset=stale")+beacon, cr.CUSTOM_SITE),
                (exact+beacon+b"<script>other()</script>", cr.CUSTOM_SITE),
            ]:
                with self.subTest(host=host, payload=payload[:100]), patch.object(cr,"public_asset_bytes",return_value=payload), patch.object(cr.time,"sleep"):
                    with self.assertRaisesRegex(RuntimeError,"differs from the uploaded release"):
                        cr.verify_asset("", "index.html", "d"*40, bundle, host=host)
            with patch.object(cr,"public_asset_bytes",return_value=exact+beacon), patch.object(cr.time,"sleep"):
                with self.assertRaisesRegex(RuntimeError,"differs from the uploaded release"):
                    cr.verify_asset("index.html", "index.html", "d"*40, bundle, host=cr.CUSTOM_SITE)

if __name__ == "__main__":
    unittest.main()
