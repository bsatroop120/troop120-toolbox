"""Offline fixture tests for the cache deletion boundary."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import cache_maintenance as cm

NOW = datetime(2026, 12, 13, 5, 0, tzinfo=timezone.utc)
OLD = (NOW - timedelta(days=3)).isoformat()
NEW = (NOW - timedelta(hours=1)).isoformat()


def cache(cache_id, ref, created=OLD, accessed=OLD, size=1024):
    return {"id": cache_id, "ref": ref, "created_at": created,
            "last_accessed_at": accessed, "size_in_bytes": size}


def pr(number, state="closed", merged=True, merged_at=OLD, repo=cm.REPO):
    return {"number": number, "state": state, "merged": merged,
            "merged_at": merged_at, "base": {"repo": {"full_name": repo}}}


class FakeAPI:
    def __init__(self, caches, prs, absent=()):
        self.caches = caches
        self.prs = prs
        self.lookups = []
        self.deletes = []
        self.absent = set(absent)

    def list_caches(self):
        return self.caches

    def get_pr(self, number):
        self.lookups.append(number)
        result = self.prs.get(number)
        if isinstance(result, Exception):
            raise result
        return result

    def delete_cache(self, cache_id):
        self.deletes.append(cache_id)
        return cache_id not in self.absent


class PolicyTests(unittest.TestCase):
    def test_only_old_confirmed_merged_pr_refs_deleted(self):
        api = FakeAPI([
            cache(1, "refs/heads/main"),
            cache(2, "refs/heads/feature"),
            cache(3, "refs/tags/release"),
            cache(4, "refs/pull/10/head"),
            cache(5, "refs/pull/10/merge/other"),
            cache(6, "refs/pull/11/merge"),
            cache(7, "refs/pull/12/merge"),
            cache(8, "refs/pull/13/merge"),
            cache(9, "refs/pull/14/merge"),
            cache(10, "refs/pull/10/merge"),
            cache(11, "refs/pull/10/merge", size=2048),
            cache(12, "refs/pull/10/merge", created=NEW),
            cache(13, "refs/pull/10/merge", accessed=NEW),
            cache(14, "refs/pull/15/merge"),
            cache(15, "refs/pull/16/merge"),
            cache(16, "refs/pull/10/merge", accessed=None),
        ], {
            10: pr(10),
            11: pr(11, state="open", merged=False, merged_at=None),
            12: pr(12, merged=False, merged_at=None),
            13: pr(13, merged_at=NEW),
            14: None,
            15: pr(15, repo="example/other"),
            16: pr(999),
        })
        result = cm.maintain(api, apply=True, now=NOW)
        self.assertEqual(api.deletes, [10, 11])
        self.assertEqual(api.lookups.count(10), 1)
        self.assertEqual(result["deleted"], 2)
        self.assertEqual(result["bytes"], 3072)

    def test_dry_run_is_read_only(self):
        api = FakeAPI([cache(1, "refs/pull/10/merge")], {10: pr(10)})
        result = cm.maintain(api, now=NOW)
        self.assertEqual(result["eligible"], 1)
        self.assertEqual(result["deleted"], 0)
        self.assertEqual(api.deletes, [])

    def test_unknown_pr_status_fails_before_deletion(self):
        api = FakeAPI([
            cache(1, "refs/pull/10/merge"),
            cache(2, "refs/pull/11/merge"),
        ], {10: pr(10), 11: RuntimeError("API forbidden")})
        with self.assertRaises(RuntimeError):
            cm.maintain(api, apply=True, now=NOW)
        self.assertEqual(api.deletes, [])

    def test_duplicate_ids_fail_before_deletion(self):
        api = FakeAPI([cache(1, "refs/pull/10/merge"), cache(1, "refs/heads/main")],
                      {10: pr(10)})
        with self.assertRaises(RuntimeError):
            cm.maintain(api, apply=True, now=NOW)
        self.assertEqual(api.deletes, [])

    def test_ambiguous_merge_date_preserved(self):
        api = FakeAPI([cache(1, "refs/pull/10/merge")],
                      {10: pr(10, merged_at="unknown")})
        self.assertEqual(cm.maintain(api, apply=True, now=NOW)["eligible"], 0)
        self.assertEqual(api.deletes, [])

    def test_already_missing_cache_not_counted(self):
        api = FakeAPI([cache(1, "refs/pull/10/merge")], {10: pr(10)}, absent=[1])
        self.assertEqual(cm.maintain(api, apply=True, now=NOW)["deleted"], 0)

    def test_deletion_cap(self):
        api = FakeAPI([cache(i, "refs/pull/10/merge") for i in range(1, 4)],
                      {10: pr(10)})
        with patch.object(cm, "MAX_DELETE", 2):
            result = cm.maintain(api, apply=True, now=NOW)
        self.assertEqual(result["eligible"], 3)
        self.assertEqual(api.deletes, [1, 2])

    def test_paginated_listing_collects_all_ids_before_deleting(self):
        api = cm.GitHubAPI("fictional-token")
        pages = [
            {"actions_caches": [cache(1, "refs/pull/10/merge"), cache(2, "refs/heads/main")]},
            {"actions_caches": [cache(3, "refs/pull/12/merge")]},
        ]
        with patch.object(cm, "PAGE_SIZE", 2), patch.object(api, "request", side_effect=pages) as req:
            rows = api.list_caches()
        self.assertEqual([row["id"] for row in rows], [1, 2, 3])
        self.assertEqual(req.call_count, 2)
        self.assertIn("page=2", req.call_args_list[1].args[0])

    def test_paginated_duplicate_rejected(self):
        api = cm.GitHubAPI("fictional-token")
        page = {"actions_caches": [cache(1, "refs/pull/10/merge")]}
        with patch.object(cm, "PAGE_SIZE", 1), patch.object(api, "request", side_effect=[page, page]):
            with self.assertRaises(RuntimeError):
                api.list_caches()

    def test_pr_environment_cannot_apply(self):
        with patch.dict(cm.os.environ, {
            "GITHUB_REPOSITORY": cm.REPO,
            "GITHUB_REF": "refs/pull/10/merge",
            "GITHUB_EVENT_NAME": "pull_request",
            "GH_TOKEN": "fictional-token",
        }, clear=True), patch.object(sys, "argv", ["cache_maintenance.py", "--apply"]), patch.object(cm, "GitHubAPI") as constructor:
            with self.assertRaises(SystemExit):
                cm.main()
        constructor.assert_not_called()

    def test_manual_run_on_non_main_cannot_apply(self):
        with patch.dict(cm.os.environ, {
            "GITHUB_REPOSITORY": cm.REPO,
            "GITHUB_REF": "refs/heads/feature",
            "GITHUB_EVENT_NAME": "workflow_dispatch",
            "GH_TOKEN": "fictional-token",
        }, clear=True), patch.object(sys, "argv", ["cache_maintenance.py", "--apply"]), patch.object(cm, "GitHubAPI") as constructor:
            with self.assertRaises(SystemExit):
                cm.main()
        constructor.assert_not_called()

    def test_other_repository_cannot_apply(self):
        with patch.dict(cm.os.environ, {
            "GITHUB_REPOSITORY": "example/other",
            "GITHUB_REF": "refs/heads/main",
            "GITHUB_EVENT_NAME": "schedule",
            "GH_TOKEN": "fictional-token",
        }, clear=True), patch.object(sys, "argv", ["cache_maintenance.py", "--apply"]), patch.object(cm, "GitHubAPI") as constructor:
            with self.assertRaises(SystemExit):
                cm.main()
        constructor.assert_not_called()

    def test_trusted_manual_defaults_to_preview(self):
        with patch.dict(cm.os.environ, {
            "GITHUB_REPOSITORY": cm.REPO,
            "GITHUB_REF": "refs/heads/main",
            "GITHUB_EVENT_NAME": "workflow_dispatch",
            "GH_TOKEN": "fictional-token",
        }, clear=True), patch.object(sys, "argv", ["cache_maintenance.py"]), patch.object(cm, "GitHubAPI") as constructor, patch.object(cm, "maintain") as maintain:
            cm.main()
        constructor.assert_called_once_with("fictional-token")
        maintain.assert_called_once_with(constructor.return_value, apply=False)

    def test_main_push_can_preview_but_cannot_apply(self):
        with patch.dict(cm.os.environ, {
            "GITHUB_REPOSITORY": cm.REPO,
            "GITHUB_REF": "refs/heads/main",
            "GITHUB_EVENT_NAME": "push",
            "GH_TOKEN": "fictional-token",
        }, clear=True), patch.object(cm, "GitHubAPI") as constructor, patch.object(cm, "maintain") as maintain:
            with patch.object(sys, "argv", ["cache_maintenance.py"]):
                cm.main()
            constructor.assert_called_once_with("fictional-token")
            maintain.assert_called_once_with(constructor.return_value, apply=False)
            constructor.reset_mock()
            maintain.reset_mock()
            with patch.object(sys, "argv", ["cache_maintenance.py", "--apply"]):
                with self.assertRaises(SystemExit):
                    cm.main()
            constructor.assert_not_called()
            maintain.assert_not_called()


if __name__ == "__main__":
    unittest.main()
