"""Guarded Cloudflare Pages release from verified main. No member data or secrets in logs."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

REPO = "bsatroop120/troop120-toolbox"
SITE = "basecamp-76q.pages.dev"
CUSTOM_SITE = "troop120b.org"
RELEASE_PLACEHOLDER = '<meta name="basecamp-release" content="development">'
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
            os.environ.get("GITHUB_EVENT_NAME") in ("push", "workflow_dispatch"),
            "Only trusted main releases are allowed.")
    head = git("rev-parse", "HEAD")
    require(head == os.environ.get("GITHUB_SHA") == api("git/ref/heads/main")["object"]["sha"],
            "Main changed or checkout is stale; no release authorized.")
    return head


def proof():
    require(os.environ.get("GITHUB_REPOSITORY") == REPO and
            os.environ.get("GITHUB_EVENT_NAME") == "pull_request", "Only PR checks may create proof.")
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    pr = event["pull_request"]
    event_base = pr["base"]["sha"]
    commit, base, head = git("rev-list", "--parents", "-n", "1", "HEAD").split()
    current_base = git("rev-parse", "refs/remotes/origin/main")
    ancestor = subprocess.run(["git", "merge-base", "--is-ancestor", event_base, current_base], check=False).returncode == 0
    require(commit == os.environ["GITHUB_SHA"] and base == current_base and ancestor and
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


def select_merged_pr(prs, head):
    candidates = [p for p in prs if p.get("merged_at") and
                  p.get("merge_commit_sha") == head and p.get("base", {}).get("ref") == "main" and
                  p["base"].get("repo", {}).get("full_name") == REPO and
                  p.get("head", {}).get("repo", {}).get("full_name") == REPO]
    require(len(candidates) == 1 and sha(candidates[0]["head"]["sha"]),
            "Current main must be the unique merge of a reviewed repository PR.")
    return candidates[0]


def select_release_run(runs, pr_head):
    matches = [r for r in runs if r.get("head_sha") == pr_head and
               r.get("event") == "pull_request" and
               r.get("path") == ".github/workflows/release-readiness.yml"]
    require(matches, "No exact Release Readiness run for the merged PR.")
    latest = max(matches, key=lambda r: (r.get("created_at", ""), r["id"]))
    validate_run(latest, latest["id"])
    return latest["id"]


def discover_run(head):
    pr = select_merged_pr(api(f"commits/{head}/pulls?per_page=100"), head)
    result = api("actions/workflows/release-readiness.yml/runs?event=pull_request&head_sha=" +
                 pr["head"]["sha"] + "&per_page=100")
    require(result["total_count"] <= len(result["workflow_runs"]), "Incomplete PR run inventory.")
    return str(select_release_run(result["workflow_runs"], pr["head"]["sha"]))


def verify():
    head = current()
    raw = os.environ.get("RELEASE_RUN_ID", "") if os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch" else ""
    if not raw:
        raw = discover_run(head)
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


def function_plan(paths):
    sys.path.insert(0, str(ROOT / "supabase" / "ci"))
    from host_cors_release import release_plan
    return release_plan(paths)


def dependency_plan(paths):
    calendar, host = function_plan(paths)
    return bool(calendar or host or any(p.startswith("supabase/migrations/") or
               p in ("supabase/ci/forward.py", "supabase/ci/forward-manifest.json",
                     "supabase/ci/host_cors_release.py",
                     ".github/workflows/supabase-migrations.yml")
               for p in paths))

def dependencies():
    head = current()
    paths = git("diff", "--name-only", "HEAD^1", "HEAD").splitlines()
    if not dependency_plan(paths):
        print("PASS: no database or function deployment changes in the merged PR.")
        return
    calendar, host = function_plan(paths)
    # Wait for the exact merged commit, not a previously successful release.
    deadline = time.monotonic() + 1200
    while time.monotonic() < deadline:
        result = api("actions/workflows/supabase-migrations.yml/runs?event=push&head_sha=" +
                     head + "&per_page=100")
        runs = [r for r in result["workflow_runs"] if r.get("head_sha") == head and r.get("event") == "push"]
        if runs:
            run = max(runs, key=lambda r: (r.get("created_at", ""), r["id"]))
            if run.get("status") == "completed":
                require(run.get("conclusion") == "success", "Supabase deployment workflow did not succeed.")
                jobs = api(f"actions/runs/{run['id']}/attempts/{run['run_attempt']}/jobs?per_page=100")
                require(jobs["total_count"] <= len(jobs["jobs"]), "Incomplete Supabase job inventory.")
                migration_jobs = [j for j in jobs["jobs"] if j.get("name") == "migrations"]
                require(len(migration_jobs) == 1 and migration_jobs[0].get("conclusion") == "success",
                        "Supabase migration job did not succeed.")
                for job_name, needed, step_names in (
                    ("google-calendar", calendar, {"Deploy calendar refresh functions after verified migrations",
                     "Confirm deployed calendar functions reject anonymous requests",
                     "Confirm calendar host origins and existing JWT modes"}),
                    ("host-origin-functions", host, {"Verify exact tested PR release",
                     "Deploy and verify reviewed host functions"}),
                ):
                    if not needed:
                        continue
                    function_jobs = [j for j in jobs["jobs"] if j.get("name") == job_name]
                    require(len(function_jobs) == 1 and function_jobs[0].get("conclusion") == "success",
                            "Supabase function deployment job did not succeed: " + job_name)
                    completed = {s["name"] for s in function_jobs[0].get("steps", []) if s.get("conclusion") == "success"}
                    require(step_names <= completed, "Required hosted function checks did not succeed: " + job_name)
                print("PASS: matching Supabase deployment workflow verified.")
                return
        time.sleep(15)
    raise RuntimeError("Matching Supabase deployment workflow did not complete; no Cloudflare upload.")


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
    result = cf_get("basecamp")
    if result is None:
        result = cf_get("basecamp-76q")
    require(result is not None, "Unable to identify the exact existing BASE C.A.M.P. Pages project.")
    name = validate_project(result)
    if write_output:
        with open(os.environ["GITHUB_OUTPUT"], "a") as out:
            out.write("name=" + name + "\n")
        print("PASS: Pages project identified; automatic branch builds disabled.")
    return result


def live_deployment_matches(project_data, head):
    deployment = project_data.get("canonical_deployment") or {}
    trigger = deployment.get("deployment_trigger") or {}
    metadata = trigger.get("metadata") or {}
    stage = deployment.get("latest_stage") or {}
    return (deployment.get("environment") == "production" and
            stage.get("status") == "success" and stage.get("name") == "deploy" and
            not deployment.get("is_skipped") and
            metadata.get("branch") == "main" and metadata.get("commit_hash") == head and
            metadata.get("commit_dirty") is not True)


def render_release_index(source, manifest_root, head):
    """Deterministic, reviewed transformation: only release ID and local JS/CSS URLs."""
    require(sha(head) and source.count(RELEASE_PLACEHOLDER) == 1,
            "Release index must have exactly one reviewed placeholder.")
    html = source.replace(RELEASE_PLACEHOLDER, '<meta name="basecamp-release" content="' + head + '">')
    pattern = re.compile(r'(<(?:script|link)\b[^>]*?\b(?:src|href)=")(\./[^"?#]+\.(?:js|css))([^"]*)(")', re.I)
    def fingerprint(match):
        prefix, relative, suffix, quote = match.groups()
        path = (manifest_root / relative[2:]).resolve()
        require(path.is_relative_to(manifest_root.resolve()) and path.is_file() and
                "#" not in suffix and (not suffix or suffix.startswith("?")) and "asset=" not in suffix,
                "Invalid linked application asset.")
        digest = hashlib.sha256(path.read_bytes()).hexdigest()[:24]
        return prefix + relative + suffix + ("&amp;" if suffix else "?") + "asset=" + digest + quote
    return pattern.sub(fingerprint, html)


def build_staged_release(source_dir, output_dir, head):
    require(sha(head) and not output_dir.exists() and not (source_dir / "release-info.json").exists(),
            "Release staging directory must be new and marker generated, not checked in.")
    html = render_release_index((source_dir / "index.html").read_text(encoding="utf-8"), source_dir, head)
    shutil.copytree(source_dir, output_dir)
    (output_dir / "index.html").write_text(html, encoding="utf-8", newline="\n")
    (output_dir / "release-info.json").write_text(json.dumps({"release": head}, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")


def staged_dir():
    return Path(os.environ["RUNNER_TEMP"]) / "basecamp-verified-docs"


def stage():
    head = current()
    build_staged_release(ROOT / "docs", staged_dir(), head)
    print("PASS: staged verified docs with content fingerprints and release marker.")


def cache_revalidates(value, marker=False):
    directives = [v.strip().lower() for v in (value or "").split(",")]
    if marker:
        return "no-store" in directives
    return ("no-cache" in directives or "no-store" in directives or
            ("max-age=0" in directives and "must-revalidate" in directives))


def public_asset_bytes(remote, head, host=SITE, canonical=False, require_cache=False):
    # Cloudflare Pages documents that its non-disableable Browser Integrity
    # Check rejects the default Python-urllib user agent. Identify our release
    # checker honestly; never impersonate a browser or weaken security rules.
    label = remote or "index.html"
    require(host in (SITE, CUSTOM_SITE), "Unapproved verification host.")
    suffix = "" if canonical else "?release=" + head
    request = Request(f"https://{host}/{remote}{suffix}",
                      headers={"Cache-Control": "no-cache", "Accept-Encoding": "identity",
                               "User-Agent": "Basecamp-Release-Verification/1.0"})
    try:
        with urlopen(request, timeout=20) as response:
            final = urlsplit(response.geturl())
            require(final.scheme == "https" and final.netloc == host and response.status == 200,
                    "Public asset " + label + " did not return HTTP 200 on the approved host.")
            if require_cache:
                require(cache_revalidates(response.headers.get("Cache-Control"), remote == "release-info.json"),
                        "Public cache policy does not require fresh release data on " + host + ": " + label)
            return response.read()
    except HTTPError as exc:
        code = exc.code
        exc.close()
        raise RuntimeError(f"Public asset {label} returned HTTP {code}.") from None
    except (URLError, OSError, TimeoutError):
        raise RuntimeError(f"Public asset {label} could not be reached.") from None


def strip_cloudflare_analytics(received):
    # The custom domain's Cloudflare Web Analytics adds one standalone script.
    # Do not accept arbitrary HTML rewriting: only this exact provider tag shape
    # may be ignored, and the complete remainder must still hash identically.
    pattern = (
        rb'(?m)^<script type="module" '
        rb'src="https://static\.cloudflareinsights\.com/beacon\.min\.js/[a-zA-Z0-9]+" '
        rb'integrity="sha512-[A-Za-z0-9+/]+={0,2}" '
        rb'data-cf-beacon=\'\{"version":"[0-9.]+","token":"[0-9a-f]{32}",'
        rb'"r":1,"spa":2\}\' crossorigin="anonymous"></script>\r?\n'
    )
    matches = list(re.finditer(pattern, received))
    if len(matches) != 1:
        return received
    match = matches[0]
    return received[:match.start()] + received[match.end():]


def verify_asset(remote, local, head, asset_root=None, **request_options):
    expected = hashlib.sha256(((asset_root or ROOT / "docs") / local).read_bytes()).digest()
    for attempt in range(6):
        try:
            received = public_asset_bytes(remote, head, **request_options)
            if (request_options.get("host") == CUSTOM_SITE and remote == "" and
                    local == "index.html" and hashlib.sha256(received).digest() != expected):
                received = strip_cloudflare_analytics(received)
            require(hashlib.sha256(received).digest() == expected,
                    "Public static asset differs from the uploaded release: " + local)
            print("PASS: public asset bytes match: " + local, flush=True)
            return
        except RuntimeError as exc:
            if attempt == 5:
                raise
            print(str(exc) + " Retrying bounded live verification.", flush=True)
            time.sleep(5)


def live():
    head = os.environ["GITHUB_SHA"]
    for _ in range(12):
        if live_deployment_matches(project(False), head):
            break
        time.sleep(5)
    else:
        raise RuntimeError("Cloudflare did not confirm the requested production commit.")
    print("PASS: canonical Cloudflare production deployment matches main.", flush=True)
    bundle = staged_dir()
    require(bundle.is_dir(), "Verified release staging directory missing.")
    for host in (SITE, CUSTOM_SITE):
        for remote, local in (("", "index.html"), ("release-info.json", "release-info.json"), ("release-update-v1.js", "release-update-v1.js")):
            verify_asset(remote, local, head, bundle, host=host, canonical=True, require_cache=True)
    for remote, local in (("app-email-auth-v196.js", "app-email-auth-v196.js"),
                          ("basecamp-sw-v1.js", "basecamp-sw-v1.js"),
                          ("basecamp-preview.webmanifest", "basecamp-preview.webmanifest"),
                          ("posts-chats-v10.js", "posts-chats-v10.js"),
                          ("mobile-communications-v4.css", "mobile-communications-v4.css"),
                          ("host-mobile-qr-v1.js", "host-mobile-qr-v1.js"),
                          ("basecamp-mobile-qr-cloudflare-v1.svg", "basecamp-mobile-qr-cloudflare-v1.svg"),
                          ("basecamp-mobile-qr-domain-v1.svg", "basecamp-mobile-qr-domain-v1.svg")):
        verify_asset(remote, local, head, bundle)
    print("PASS: Cloudflare production commit, canonical hosts, cache policy and public static asset bytes match (allowing only the custom-domain analytics tag).")


if __name__ == "__main__":
    modes = {"proof": proof, "verify": verify, "database": database, "project": project, "current": current, "stage": stage, "live": live, "dependencies": dependencies}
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
