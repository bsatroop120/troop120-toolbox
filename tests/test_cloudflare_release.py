import importlib.util
from pathlib import Path
import copy
import unittest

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

if __name__ == "__main__":
    unittest.main()
