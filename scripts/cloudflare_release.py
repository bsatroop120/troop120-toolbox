"""Guarded, initially manual Cloudflare Pages release. No member data or secrets in logs."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen

REPO = "bsatroop120/troop120-toolbox"
SITE = "basecamp-76q.pages.dev"
OLD = "https://bsatroop120.github.io/troop120-toolbox/"
ROOT = Path(__file__).resolve().parents[1]


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def git(*args):
    return subprocess.check_output(["git", "-C", str(ROOT), *args], text=True).strip()


def gh(*args):
    p = subprocess.run(["gh", *args], cwd=ROOT, capture_output=True, text=True, timeout=90)
    require(p.returncode == 0, "GitHub read or artifact retrieval failed; no release authorized.")
    return p.stdout


def api(path):
    return json.loads(gh("api", "--method", "GET", "repos/" + REPO + "/" + path))


def sha(value):
    return isinstance(value, str) and re.fullmatch(r"[0-9a-f]{40}", value) is not None


def current():
    require(os.environ.get("GITHUB_REPOSITORY") == REPO and
            os.environ.get("GITHUB_REF") == "refs/heads/main" and
            os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch",
            "Only trusted manual main releases are allowed.")
    head = git("rev-parse", "HEAD")
    require(head == os.environ.get("GITHUB_SHA") == api("git/ref/heads/main")["object"]["sha"],
            "Main changed or checkout is stale; no release authorized.")
    return head


def proof():
    require(os.environ.get("GITHUB_REPOSITORY") == REPO and
            os.environ.get("GITHUB_EVENT_NAME") == "pull_request", "Only PR checks may create proof.")
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    pr = event["pull_request"]
    commit, base, head = git("rev-list", "--parents", "-n", "1", "HEAD").split()
    require(commit == os.environ["GITHUB_SHA"] and base == pr["base"]["sha"] and
            head == pr["head"]["sha"] and pr["base"]["ref"] == "main" and
            pr["base"]["repo"]["full_name"] == pr["head"]["repo"]["full_name"] == REPO,
            "Release proof must identify the exact tested same-repository main PR merge.")
    data = dict(repository=REPO, run_id=int(os.environ["GITHUB_RUN_ID"]),
                attempt=int(os.environ["GITHUB_RUN_ATTEMPT"]), pr=pr["number"],
                tested_sha=commit, tree=git("rev-parse", "HEAD^{tree}"), base=base, head=head)
    (Path(os.environ["RUNNER_TEMP"]) / "basecamp-release-proof.json").write_text(json.dumps(data))


def validate_run(run, run_id):
    require(run.get("id") == run_id and run.get("event") == "pull_request" and
            run.get("path") == ".github/workflows/release-readiness.yml" and
            run.get("status") == "completed" and run.get("conclusion") == "success" and
            run.get("repository", {}).get("full_name") == REPO and
            run.get("head_repository", {}).get("full_name") == REPO and
            type(run.get("run_attempt")) is int and run["run_attempt"] > 0,
            "A successful same-repository Release Readiness PR run is required.")


def validate_proof(data, run, pr, head, parent, tree):
    require(data.get("repository") == REPO and data.get("run_id") == run["id"] and
            data.get("attempt") == run["run_attempt"] and type(data.get("pr")) is int and
            data["pr"] > 0 and all(sha(data.get(k)) for k in ("tested_sha", "tree", "base", "head")),
            "Release proof is invalid or from a different run attempt.")
    require(pr.get("number") == data["pr"] and pr.get("merged") is True and
            pr.get("merge_commit_sha") == head and pr.get("base", {}).get("ref") == "main" and
            pr["base"]["repo"]["full_name"] == pr["head"]["repo"]["full_name"] == REPO and
            pr["head"]["sha"] == data["head"] and run["head_sha"] in (data["head"], data["tested_sha"]) and
            data["base"] == parent and data["tree"] == tree,
            "Current main is not the exact reviewed and tested PR tree; no release authorized.")


def verify():
    head = current()
    raw = os.environ.get("RELEASE_RUN_ID", "")
    require(re.fullmatch(r"[1-9][0-9]{0,19}", raw) is not None, "Enter the successful PR run ID.")
    run = api("actions/runs/" + raw)
    validate_run(run, int(raw))
    attempt = run["run_attempt"]
    jobs = api(f"actions/runs/{raw}/attempts/{attempt}/jobs?per_page=100")
    require(jobs["total_count"] <= len(jobs["jobs"]), "Incomplete release job inventory.")
    gate = [j for j in jobs["jobs"] if j["name"] == "CI / Release Readiness"]
    require(len(gate) == 1 and gate[0]["status"] == "completed" and gate[0]["conclusion"] == "success",
            "The mandatory release gate did not succeed.")
    with tempfile.TemporaryDirectory(prefix="basecamp-proof-") as tmp:
        gh("run", "download", raw, "--repo", REPO, "--name",
           f"basecamp-release-proof-{attempt}", "--dir", tmp)
        file = Path(tmp) / "basecamp-release-proof.json"
        require(file.is_file() and file.stat().st_size < 4096, "Missing or invalid release proof.")
        data = json.loads(file.read_text())
    require(type(data.get("pr")) is int and data["pr"] > 0, "Invalid PR number.")
    pr = api(f"pulls/{data['pr']}")
    validate_proof(data, run, pr, head, git("rev-parse", "HEAD^1"), git("rev-parse", "HEAD^{tree}"))
    print("PASS: exact current main tree matches the successful reviewed PR release.")


def validate_ledger(local, legacy, registered, remote):
    versions = [r["version"] for r in registered]
    require(versions == sorted(set(versions)) and set(versions) == local - legacy,
            "Forward migration manifest is incomplete or inconsistent.")
    require(remote == set(versions), "Hosted forward migration ledger differs from reviewed main.")


def database():
    require(os.environ.get("SUPABASE_MIGRATIONS_PAUSED") != "true", "Database migration lane is paused.")
    sys.path.insert(0, str(ROOT / "supabase" / "ci"))
    from migrations import connection, local_versions
    from forward import FORWARD, history, blob_hash
    from resource_pages_gate import main as resource_gate
    local, legacy = local_versions()
    rows = json.loads(FORWARD.read_text())
    _, env = connection()
    validate_ledger(local, legacy, rows, history(env))
    for row in rows:
        p = ROOT / row["path"]
        require(p.parent == ROOT / "supabase" / "migrations" and
                p.name.startswith(row["version"] + "_") and blob_hash(p) == row["git_blob"],
                "A reviewed forward migration differs from its manifest.")
    resource_gate()
    print("PASS: all reviewed forward versions recorded and existing resource gate passed.")


def cf_get(path):
    account = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "")
    token = os.environ.get("CLOUDFLARE_API_TOKEN", "")
    require(re.fullmatch(r"[a-f0-9]{32}", account) is not None and token,
            "Missing Cloudflare deployment credentials.")
    url = "https://api.cloudflare.com/client/v4/accounts/" + account + "/pages/projects/" + path
    try:
        with urlopen(Request(url, headers={"Authorization": "Bearer " + token}), timeout=20) as response:
            body = json.load(response)
    except HTTPError as exc:
        if exc.code == 404:
            return None
        raise RuntimeError("Cloudflare project read failed (HTTP " + str(exc.code) + ").") from None
    require(body.get("success") is True, "Cloudflare project read was rejected.")
    return body["result"]


def validate_project(project):
    require(project.get("subdomain") == SITE and project.get("name") in ("basecamp", "basecamp-76q") and
            project.get("production_branch") == "main", "Unexpected Pages project or production branch.")
    source = project.get("source") or {}
    config = source.get("config") or {}
    require(source.get("type") == "github" and config.get("owner") == "bsatroop120" and
            config.get("repo_name") == "troop120-toolbox", "Unexpected Pages source repository.")
    require(config.get("production_deployments_enabled") is False and
            config.get("preview_deployment_setting") == "none",
            "Automatic production and preview builds must both be disabled.")
    return project["name"]


def project(write_output=True):
    matches = []
    for name in ("basecamp", "basecamp-76q"):
        result = cf_get(name)
        if result and result.get("subdomain") == SITE:
            matches.append(result)
    # Some accounts may resolve both names to the same project.
    unique = {p["id"]: p for p in matches}
    require(len(unique) == 1, "Unable to identify the exact existing BASE C.A.M.P. Pages project.")
    result = next(iter(unique.values()))
    name = validate_project(result)
    if write_output:
        with open(os.environ["GITHUB_OUTPUT"], "a") as out:
            out.write("name=" + name + "\n")
        print("PASS: Pages project identified; automatic branch builds disabled.")
    return result


def live():
    head = os.environ["GITHUB_SHA"]
    for _ in range(12):
        deployment = project(False).get("canonical_deployment") or {}
        if (deployment.get("environment") == "production" and
                deployment.get("latest_stage", {}).get("status") == "success" and
                deployment.get("deployment_trigger", {}).get("metadata", {}).get("commit_hash") == head):
            break
        time.sleep(5)
    else:
        raise RuntimeError("Cloudflare did not confirm the requested production commit.")
    for remote, local in (("", "index.html"), ("app-email-auth-v196.js", "app-email-auth-v196.js")):
        request = Request(f"https://{SITE}/{remote}?release={head}", headers={"Cache-Control": "no-cache"})
        with urlopen(request, timeout=20) as response:
            received = response.read()
        require(hashlib.sha256(received).digest() ==
                hashlib.sha256((ROOT / "docs" / local).read_bytes()).digest(),
                "Public static asset does not match the uploaded release.")
    print("PASS: Cloudflare production commit and public static asset bytes match.")


if __name__ == "__main__":
    modes = {"proof": proof, "verify": verify, "database": database, "project": project, "current": current, "live": live}
    try:
        require(len(sys.argv) == 2 and sys.argv[1] in modes, "Unknown release step.")
        modes[sys.argv[1]]()
    except RuntimeError as exc:
        print("ERROR: " + str(exc), file=sys.stderr)
        sys.exit(1)
    except Exception:
        # API, Git, network and database exceptions may include sensitive metadata.
        print("ERROR: Release verification could not complete; no success asserted.", file=sys.stderr)
        sys.exit(1)
