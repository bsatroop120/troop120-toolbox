"""Propose only allowlisted generated files in a reviewed PR. Never push main."""
import argparse
import os
from pathlib import Path
import re
import subprocess

REPO = "bsatroop120/troop120-toolbox"
ORIGIN = "https://github.com/" + REPO
OUTPUTS = {
    "covers": ("docs/album-covers-v17.js",),
    "catalog": ("docs/merit-badge-catalog-v1.json", "docs/merit-badge-history-v1.json"),
    "catalog-source": ("docs/merit-badge-source-metadata-v1.json",),
}
TITLES = {
    "covers": "Refresh public Google Photos cover catalog",
    "catalog": "Refresh pinned merit badge catalog",
    "catalog-source": "Review Scouting America merit badge changes and study drafts",
}


def context(env, kind=None):
    if (
        env.get("GITHUB_REPOSITORY") != REPO
        or env.get("GITHUB_REF") != "refs/heads/main"
        or env.get("GITHUB_EVENT_NAME") not in ({"workflow_dispatch", "schedule"} if kind == "catalog-source" else {"push", "workflow_dispatch"})
    ):
        raise RuntimeError("Generators run only from trusted main pushes or manual dispatch")
    sha = env.get("GITHUB_SHA", "")
    run = env.get("GITHUB_RUN_ID", "")
    attempt = env.get("GITHUB_RUN_ATTEMPT", "")
    if not re.fullmatch(r"[a-f0-9]{40}", sha) or not all(
        re.fullmatch(r"[1-9][0-9]*", value) for value in (run, attempt)
    ):
        raise RuntimeError("Invalid GitHub run identity")
    return sha, run, attempt


class Git:
    def __init__(self, root):
        self.root = Path(root).resolve()

    def run(self, *args):
        result = subprocess.run(args, cwd=self.root, check=True, capture_output=True)
        return result.stdout.decode("utf-8")

    def git(self, *args):
        return self.run("git", *args)

    def diff(self, *args):
        return set(filter(None, self.git("diff", "--name-only", "--no-renames", "-z", *args).split("\0")))

    def stage(self, kind):
        allowed = set(OUTPUTS[kind])
        if not self.diff("HEAD") <= allowed:
            raise RuntimeError("Unexpected tracked file change; no generated content was published")
        for name in OUTPUTS[kind]:
            path = self.root / name
            if not path.is_file() or path.is_symlink() or path.resolve() != path:
                raise RuntimeError("Missing or unsafe generated output: " + name)
            self.git("ls-files", "--error-unmatch", "--", name)
        self.git("add", "--", *OUTPUTS[kind])
        staged = self.diff("--cached")
        if not staged <= allowed:
            raise RuntimeError("Unexpected staged file")
        deleted = self.diff("--cached", "--diff-filter=D")
        if deleted:
            raise RuntimeError("Generated output deletion is forbidden")
        return staged


def propose(git, kind, env):
    sha, run, attempt = context(env, kind)
    if not env.get("GH_TOKEN"):
        raise RuntimeError("Missing built-in GitHub token")
    if git.git("rev-parse", "HEAD").strip() != sha:
        raise RuntimeError("Checkout does not match the trusted workflow commit")
    for args in [("remote", "get-url", "origin"), ("remote", "get-url", "--push", "origin")]:
        if git.git(*args).strip() not in {ORIGIN, ORIGIN + ".git"}:
            raise RuntimeError("Unexpected Git origin")
    if not git.stage(kind):
        print("No generated content changes; no branch or PR created.")
        return None
    latest = git.run("gh", "api", f"repos/{REPO}/git/ref/heads/main", "--jq", ".object.sha").strip()
    if latest != sha:
        raise RuntimeError("Main advanced during generation; rerun from current main")
    branch = f"generated/{kind}-{run}-{attempt}"
    git.git("check-ref-format", "--branch", branch)
    git.git("-c", "user.name=github-actions[bot]", "-c",
            "user.email=41898282+github-actions[bot]@users.noreply.github.com",
            "commit", "-m", TITLES[kind])
    if not git.diff(f"{sha}..HEAD") <= set(OUTPUTS[kind]):
        raise RuntimeError("Generated commit contains unexpected changes")
    # Explicit non-force refspec to a unique branch. No main push, merge or auto-merge.
    git.git("-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential",
            "push", "origin", f"HEAD:refs/heads/{branch}")
    try:
        url = git.run("gh", "pr", "create", "--repo", REPO, "--base", "main", "--head", branch,
                      "--title", TITLES[kind], "--body",
                      "Generated public content only. Review the diff and run all applicable CI. "
                      "Never merge until required tests pass.").strip()
    except subprocess.CalledProcessError:
        print(f"Generated branch {branch} was preserved. Repository settings may prevent GitHub Actions from creating a PR.")
        print(f"An administrator must open and review a PR: {ORIGIN}/compare/main...{branch}?expand=1")
        raise RuntimeError("PR creation failed; no main-branch change was made") from None
    print("Review generated content PR:", url)
    print("If GitHub requires workflow approval for a bot-created PR, an administrator must approve the test run. Do not bypass checks.")
    return url


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kind", choices=OUTPUTS)
    args = parser.parse_args()
    try:
        propose(Git(Path.cwd()), args.kind, os.environ)
    except subprocess.CalledProcessError as error:
        # Do not echo subprocess stderr or credential-bearing environment.
        raise SystemExit(f"Generated content command failed (exit {error.returncode}); no direct main push attempted") from None


if __name__ == "__main__":
    main()
