"""Trusted-main release lane for already deployed Basecamp Edge Functions.

Preserve existing JWT modes and authorization. Never print access tokens,
live function source, response bodies or personal data.
"""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[2]
PROJECT = "vionsmadqxigjmygqtoe"
REPO = "bsatroop120/troop120-toolbox"
CALENDAR = {"google-calendar-refresh": False, "scoutbook-calendar-refresh": False,
            "supplemental-calendar-refresh": False}
HOST = {"album-preview": True, "band-events-refresh": True, "bylaws-refresh": True,
        "electronic-policy-refresh": False,
        "meeting-plans": False, "eagle-resources-refresh": False,
        "parent-handbook-refresh": False, "plc-agendas": False,
        "resource-document-sources": False}
MODES = {**CALENDAR, **HOST}
RETIRED = {"packing-lists-refresh"}
SHARED = "supabase/functions/_shared/basecamp_cors.ts"
DOCUMENT_EXPORT_SHARED = "supabase/functions/_shared/document_export.ts"
DOCUMENT_EXPORT_CONSUMERS = {"meeting-plans", "plc-agendas"}
DOCUMENT_EXPORT_IMPORTS = {
    "supabase/functions/resource-document-sources/drive.ts",
    "supabase/functions/resource-document-sources/credentials.ts",
}
DOCUMENT_STORAGE_RELEASE = "supabase/ci/document_storage_release.py"
ORIGINS = ("https://bsatroop120.github.io", "https://basecamp-76q.pages.dev",
           "https://troop120b.org")
UNAPPROVED = "https://troop120b.org.invalid"
HEADERS = {"authorization", "x-client-info", "apikey", "content-type"}


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def release_plan(paths):
    dirs = {p.split("/")[2] for p in paths if p.startswith("supabase/functions/") and len(p.split("/")) > 2}
    unknown = dirs - set(MODES) - RETIRED - {"_shared"}
    require(not unknown, "Unsupported function change requires a reviewed deployment lane.")
    shared = [p for p in paths if p.startswith("supabase/functions/_shared/")]
    require(all(p in (SHARED, SHARED.replace(".ts", "_test.ts"), DOCUMENT_EXPORT_SHARED) for p in shared),
            "Unknown shared function dependency.")
    if SHARED in shared:
        dirs.update(MODES)
    # Both archive functions bundle the shared export helper and its explicit
    # imports from resource-document-sources. Redeploy those consumers when
    # their imported modules change, while preserving the unknown-file gate.
    if DOCUMENT_EXPORT_SHARED in shared or DOCUMENT_EXPORT_IMPORTS.intersection(paths):
        dirs.update(DOCUMENT_EXPORT_CONSUMERS)
    # A change to the document storage release gate must deploy the reviewed
    # function even when its source is unchanged (including release recovery).
    if DOCUMENT_STORAGE_RELEASE in paths:
        dirs.add("resource-document-sources")
    return sorted(dirs & set(CALENDAR)), sorted(dirs & (set(HOST) | RETIRED))


def trusted_main():
    require(os.environ.get("GITHUB_REPOSITORY") == REPO and os.environ.get("GITHUB_REF") == "refs/heads/main",
            "Only trusted main may deploy these functions.")


def plan():
    trusted_main()
    before = os.environ.get("BEFORE", "")
    head = os.environ.get("GITHUB_SHA", "")
    require(re.fullmatch(r"[0-9a-f]{40}", before) and re.fullmatch(r"[0-9a-f]{40}", head),
            "Missing exact before/after commits.")
    paths = subprocess.check_output(["git", "diff", "--name-only", before, head], cwd=ROOT, text=True).splitlines()
    _, names = release_plan(paths)
    with open(os.environ["GITHUB_OUTPUT"], "a") as out:
        out.write("deploy=" + str(bool(names)).lower() + "\n")
        out.write("names=" + ",".join(names) + "\n")
    print("Reviewed non-calendar function targets: " + (", ".join(names) or "none"), flush=True)


def read_functions():
    token = os.environ.get("SUPABASE_ACCESS_TOKEN", "")
    require(token, "Existing Supabase deployment token required.")
    req = Request(f"https://api.supabase.com/v1/projects/{PROJECT}/functions",
                  headers={"Authorization": "Bearer " + token, "User-Agent": "Basecamp-Function-Release/1.0"})
    try:
        with urlopen(req, timeout=20) as response:
            rows = json.load(response)
    except (HTTPError, URLError, OSError, TimeoutError):
        raise RuntimeError("Supabase function metadata could not be read.") from None
    require(isinstance(rows, list), "Unexpected function metadata format.")
    result = {row["slug"]: row for row in rows}
    return result


def validate_modes(rows, names):
    for name in names:
        row = rows.get(name, {})
        require(name in MODES and row.get("status") == "ACTIVE" and
                row.get("verify_jwt") is MODES[name] and type(row.get("version")) is int,
                "Function missing, inactive or JWT mode differs: " + name)


def request_result(name, origin, method):
    require(name in MODES, "Unexpected function name.")
    headers = {"Origin": origin, "User-Agent": "Basecamp-Function-Release/1.0"}
    data = None
    if method == "OPTIONS":
        headers["Access-Control-Request-Method"] = "POST"
        headers["Access-Control-Request-Headers"] = ", ".join(sorted(HEADERS))
    else:
        headers["Content-Type"] = "application/json"
        data = b"{}"
    req = Request(f"https://{PROJECT}.supabase.co/functions/v1/{name}",
                  data=data, method=method, headers=headers)
    try:
        with urlopen(req, timeout=15) as response:
            return response.status, response.headers
    except HTTPError as exc:
        with exc:
            return exc.code, exc.headers
    except (URLError, OSError, TimeoutError):
        return 0, {}


def preflight_ok(status, headers, origin):
    actual = headers.get("Access-Control-Allow-Origin")
    vary = {v.strip().lower() for v in (headers.get("Vary") or "").split(",")}
    methods = {v.strip().upper() for v in (headers.get("Access-Control-Allow-Methods") or "").split(",")}
    allowed = {v.strip().lower() for v in (headers.get("Access-Control-Allow-Headers") or "").split(",")}
    return (status in (200, 204) and actual == (origin if origin in ORIGINS else None) and
            "origin" in vary and "POST" in methods and HEADERS <= allowed)


def smoke(name):
    for attempt in range(5):
        passed = True
        for origin in (*ORIGINS, UNAPPROVED):
            status, headers = request_result(name, origin, "OPTIONS")
            if not preflight_ok(status, headers, origin):
                passed = False
                break
        if passed:
            for origin in ORIGINS:
                status, headers = request_result(name, origin, "POST")
                # JWT-required gateway may reject before the handler supplies CORS headers.
                if status != 401 or (not MODES[name] and headers.get("Access-Control-Allow-Origin") != origin):
                    passed = False
                    break
        if passed:
            print("PASS: approved origin preflights, unapproved origin denied, anonymous POST rejected: " + name, flush=True)
            return
        if attempt < 4:
            time.sleep(5)
    raise RuntimeError("Hosted CORS/anonymous access check failed: " + name + ". Stop before further release.")


def deploy():
    trusted_main()
    names = os.environ.get("HOST_FUNCTIONS", "").split(",")
    require(bool(names) and set(names) <= (set(HOST) | RETIRED) and len(names) == len(set(names)),
            "Invalid reviewed deployment targets.")
    before = read_functions()
    for name in sorted(set(names) & RETIRED):
        require(not (ROOT / "supabase/functions" / name).exists(), "Retired function source still exists.")
        if name in before:
            token = os.environ["SUPABASE_ACCESS_TOKEN"]
            req = Request(f"https://api.supabase.com/v1/projects/{PROJECT}/functions/{name}", method="DELETE", headers={"Authorization": "Bearer " + token})
            with urlopen(req, timeout=30) as response:
                require(response.status in (200, 204), "Function retirement failed.")
        require(name not in read_functions(), "Retired function remains deployed.")
        print("PASS: retired function absent: " + name, flush=True)
    names = [name for name in names if name not in RETIRED]
    # Only the reviewed document source function may be provisioned initially.
    # All existing targets still require an exact active gateway configuration.
    validate_modes(before, [name for name in names if name in before or name != "resource-document-sources"])
    if "resource-document-sources" in names:
        from document_storage_release import verify_document_storage
        verify_document_storage()
    for name in names:
        # These names and flags are fixed by the reviewed release inventory.
        args = ["supabase", "functions", "deploy", name, "--remote="+PROJECT, "--use-api", "--yes"]
        if not HOST[name]:
            args.append("--no-verify-jwt")
        result = subprocess.run(args, cwd=ROOT, capture_output=True, timeout=180, check=False)
        require(result.returncode == 0, "Function CLI deployment failed: " + name)
        for attempt in range(6):
            after = read_functions()
            validate_modes(after, [name])
            if after[name]["version"] > before.get(name, {}).get("version", 0):
                break
            if attempt < 5:
                time.sleep(3)
        else:
            raise RuntimeError("Function version did not advance: " + name)
        smoke(name)
    print("PASS: reviewed non-calendar function versions and gateway JWT modes verified.", flush=True)


def verify_calendar():
    trusted_main()
    validate_modes(read_functions(), CALENDAR)
    for name in CALENDAR:
        smoke(name)


if __name__ == "__main__":
    commands = {"plan": plan, "deploy": deploy, "verify-calendar": verify_calendar}
    try:
        require(len(sys.argv) == 2 and sys.argv[1] in commands, "Unknown host function release step.")
        commands[sys.argv[1]]()
    except RuntimeError as exc:
        print("ERROR: " + str(exc), file=sys.stderr)
        sys.exit(1)
    except Exception:
        print("ERROR: Host function release could not complete; no success asserted.", file=sys.stderr)
        sys.exit(1)
