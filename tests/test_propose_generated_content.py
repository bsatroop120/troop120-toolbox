"""Offline tests using fictional files and a disposable local Git repository."""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import Mock

from scripts import propose_generated_content as gen


class GeneratedPRTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.git = gen.Git(self.root)
        self.git.git("init", "-q")
        self.git.git("config", "user.name", "Fixture")
        self.git.git("config", "user.email", "fixture@example.invalid")
        for name in [*gen.OUTPUTS["covers"], *gen.OUTPUTS["catalog"], "README.md"]:
            p = self.root / name
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text("fictional original\n")
        self.git.git("add", ".")
        self.git.git("commit", "-qm", "Fictional baseline")
        self.git.git("remote", "add", "origin", gen.ORIGIN + ".git")
        self.sha = self.git.git("rev-parse", "HEAD").strip()
        self.env = {"GITHUB_REPOSITORY": gen.REPO, "GITHUB_REF": "refs/heads/main",
                    "GITHUB_EVENT_NAME": "push", "GITHUB_SHA": self.sha,
                    "GITHUB_RUN_ID": "123", "GITHUB_RUN_ATTEMPT": "1",
                    "GH_TOKEN": "fixture-not-a-real-token"}

    def test_scheduled_source_monitor_only(self):
        env=dict(self.env,GITHUB_EVENT_NAME="schedule")
        self.assertEqual(gen.context(env,"catalog-source")[0],self.sha)
        with self.assertRaises(RuntimeError): gen.context(env,"catalog")

    def test_unchanged_is_noop(self):
        self.assertEqual(self.git.stage("covers"), set())

    def test_only_expected_files_staged(self):
        path = gen.OUTPUTS["covers"][0]
        (self.root / path).write_text("fictional changed cover\n")
        (self.root / "untracked.txt").write_text("not part of generated output")
        self.assertEqual(self.git.stage("covers"), {path})
        self.assertEqual(self.git.diff("--cached"), {path})

    def test_unrelated_tracked_change_blocks(self):
        (self.root / "README.md").write_text("unexpected change")
        with self.assertRaises(RuntimeError):
            self.git.stage("covers")

    def test_other_generator_output_blocks(self):
        (self.root / gen.OUTPUTS["catalog"][0]).write_text("unexpected change")
        with self.assertRaises(RuntimeError):
            self.git.stage("covers")

    def test_deletion_blocks(self):
        (self.root / gen.OUTPUTS["covers"][0]).unlink()
        with self.assertRaises(RuntimeError):
            self.git.stage("covers")

    def test_symlink_blocks(self):
        p = self.root / gen.OUTPUTS["covers"][0]
        p.unlink()
        p.symlink_to(self.root / "README.md")
        with self.assertRaises(RuntimeError):
            self.git.stage("covers")

    def test_untrusted_contexts_block(self):
        for field, value in [("GITHUB_REF", "refs/heads/feature"),
                             ("GITHUB_EVENT_NAME", "pull_request"),
                             ("GITHUB_REPOSITORY", "example/other"),
                             ("GITHUB_RUN_ID", "../main"),
                             ("GITHUB_SHA", "main")]:
            with self.subTest(field=field), self.assertRaises(RuntimeError):
                gen.context({**self.env, field: value})

    def mock_publish(self, *, latest=None, pr_error=False):
        git = Mock()
        git.stage.return_value = {gen.OUTPUTS["catalog"][0]}
        def run(*args):
            if args[:2] == ("gh", "api"):
                return (latest or self.sha) + "\n"
            if args[:3] == ("gh", "pr", "create"):
                if pr_error:
                    raise subprocess.CalledProcessError(1, args)
                return "https://github.com/example/fixture/pull/1\n"
            raise AssertionError(args)
        def git_cmd(*args):
            if args == ("rev-parse", "HEAD"):
                return self.sha
            if args[:2] == ("remote", "get-url"):
                return gen.ORIGIN + ".git"
            return ""
        git.run.side_effect = run
        git.git.side_effect = git_cmd
        git.diff.return_value = {gen.OUTPUTS["catalog"][0]}
        return git

    def test_generated_branch_and_reviewed_pr_only(self):
        git = self.mock_publish()
        gen.propose(git, "catalog", self.env)
        pushes = [call.args for call in git.git.call_args_list if "push" in call.args]
        self.assertEqual(len(pushes), 1)
        self.assertEqual(pushes[0][-2:], ("origin", "HEAD:refs/heads/generated/catalog-123-1"))
        self.assertNotIn("--force", pushes[0])
        pr_calls = [call.args for call in git.run.call_args_list if call.args[:3] == ("gh", "pr", "create")]
        self.assertEqual(len(pr_calls), 1)
        self.assertIn("--base", pr_calls[0])
        self.assertEqual(pr_calls[0][pr_calls[0].index("--base") + 1], "main")
        self.assertFalse(any("merge" in call.args for call in git.run.call_args_list))

    def test_main_moved_blocks_push(self):
        git = self.mock_publish(latest="f" * 40)
        with self.assertRaises(RuntimeError):
            gen.propose(git, "catalog", self.env)
        self.assertFalse(any("push" in call.args for call in git.git.call_args_list))

    def test_pr_creation_denied_leaves_branch_not_main(self):
        git = self.mock_publish(pr_error=True)
        with self.assertRaises(RuntimeError):
            gen.propose(git, "catalog", self.env)
        pushes = [call.args for call in git.git.call_args_list if "push" in call.args]
        self.assertEqual(len(pushes), 1)
        self.assertTrue(pushes[0][-1].startswith("HEAD:refs/heads/generated/"))

    def test_no_changes_no_publish(self):
        git = self.mock_publish()
        git.stage.return_value = set()
        self.assertIsNone(gen.propose(git, "catalog", self.env))
        self.assertFalse(any("push" in call.args for call in git.git.call_args_list))
        git.run.assert_not_called()


if __name__ == "__main__":
    unittest.main()
