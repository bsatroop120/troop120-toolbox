"""Conservative maintenance of this repository's GitHub Actions caches.

Only merged, closed PR merge-ref caches older than a day are eligible.
No live application credentials, data or dependencies are needed.
"""
import argparse
from datetime import datetime, timedelta, timezone
import json
import os
import re
from urllib.error import HTTPError
from urllib.request import (
    HTTPRedirectHandler, Request, build_opener
)

REPO = "bsatroop120/troop120-toolbox"
ROOT = f"https://api.github.com/repos/{REPO}"
PR_REF = re.compile(r"refs/pull/([1-9][0-9]*)/merge")
GRACE = timedelta(hours=24)
PAGE_SIZE = 100
MAX_PAGES = 1000
MAX_DELETE = 500


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class GitHubAPI:
    def __init__(self, token):
        if not token:
            raise RuntimeError("Missing workflow GitHub token")
        self.token = token
        self.opener = build_opener(NoRedirect())

    def request(self, path, method="GET", missing_ok=False):
        request = Request(
            ROOT + path,
            headers={
                "Accept": "application/vnd.github+json",
                "Authorization": f"Bearer {self.token}",
                "X-GitHub-Api-Version": "2022-11-28",
                "User-Agent": "basecamp-cache-maintenance",
            },
            method=method,
        )
        try:
            with self.opener.open(request, timeout=30) as response:
                if method == "DELETE":
                    if response.status != 204:
                        raise RuntimeError("Unexpected cache deletion response")
                    return True
                return json.load(response)
        except HTTPError as error:
            if missing_ok and error.code == 404:
                return None
            # Never print response bodies or request headers.
            raise RuntimeError(
                f"GitHub API returned HTTP {error.code} for {method} {path}"
            ) from None

    def list_caches(self):
        records = []
        seen = set()
        # Snapshot all pages before deleting; deleting during pagination can skip rows.
        for page in range(1, MAX_PAGES + 1):
            data = self.request(
                f"/actions/caches?per_page={PAGE_SIZE}&page={page}"
                "&sort=created_at&direction=asc"
            )
            batch = data["actions_caches"]
            if not isinstance(batch, list) or len(batch) > PAGE_SIZE:
                raise RuntimeError("Malformed cache page")
            for row in batch:
                cache_id = row["id"]
                if type(cache_id) is not int or cache_id <= 0:
                    raise RuntimeError("Invalid cache ID")
                if cache_id in seen:
                    raise RuntimeError("Cache listing changed during pagination; retry later")
                seen.add(cache_id)
                records.append(row)
            if len(batch) < PAGE_SIZE:
                return records
        raise RuntimeError("Cache listing exceeded safety page limit")

    def get_pr(self, number):
        return self.request(f"/pulls/{number}", missing_ok=True)

    def delete_cache(self, cache_id):
        if type(cache_id) is not int or cache_id <= 0:
            raise RuntimeError("Invalid cache ID")
        return self.request(
            f"/actions/caches/{cache_id}", method="DELETE", missing_ok=True
        ) is True


def timestamp(value):
    if not isinstance(value, str):
        raise ValueError("Missing timestamp")
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        raise ValueError("Timestamp must include its timezone")
    return parsed.astimezone(timezone.utc)


def confirmed_merged(pr, number, cutoff):
    # A closed-but-unmerged PR can reopen, so retain its caches.
    if not isinstance(pr, dict):
        return False
    if (
        pr.get("number") != number
        or pr.get("state") != "closed"
        or pr.get("merged") is not True
        or pr.get("base", {}).get("repo", {}).get("full_name") != REPO
    ):
        return False
    try:
        return timestamp(pr.get("merged_at")) <= cutoff
    except (ValueError, TypeError):
        return False


def plan_cleanup(api, now):
    cutoff = now - GRACE
    candidates = []
    verified = {}
    seen = set()
    records = api.list_caches()
    for row in records:
        cache_id = row["id"]
        if type(cache_id) is not int or cache_id <= 0 or cache_id in seen:
            raise RuntimeError("Invalid or duplicate cache ID")
        seen.add(cache_id)
        ref = row.get("ref")
        if not isinstance(ref, str):
            raise RuntimeError("Missing cache ref")
        match = PR_REF.fullmatch(ref)
        if not match:
            continue  # Never delete main, branch, tag or unknown-ref caches.
        number = int(match.group(1))
        try:
            recent = (
                timestamp(row.get("created_at")) > cutoff
                or timestamp(row.get("last_accessed_at")) > cutoff
            )
        except (ValueError, TypeError):
            continue  # Ambiguous age is never eligible.
        if recent:
            continue
        size = row.get("size_in_bytes")
        if type(size) is not int or size < 0:
            raise RuntimeError("Invalid cache size")
        if number not in verified:
            verified[number] = confirmed_merged(api.get_pr(number), number, cutoff)
        if verified[number]:
            candidates.append((cache_id, number, size))
    return len(records), candidates


def maintain(api, *, apply=False, now=None):
    now = now if now is not None else datetime.now(timezone.utc)
    total, candidates = plan_cleanup(api, now)
    batch = candidates[:MAX_DELETE]
    mode = "APPLY" if apply else "DRY RUN"
    print(f"{mode}: {total} caches inspected; {len(candidates)} eligible; "
          f"{len(batch)} selected; {sum(item[2] for item in batch)} bytes")
    deleted = 0
    reclaimed = 0
    if apply:
        for cache_id, number, size in batch:
            if api.delete_cache(cache_id):
                deleted += 1
                reclaimed += size
                print(f"Removed cache ID {cache_id} for merged PR #{number}")
            else:
                print(f"Cache ID {cache_id} no longer exists")
    print(f"Deleted {deleted} caches; {reclaimed} bytes removed")
    if len(candidates) > len(batch):
        print("Remaining eligible caches will be handled in a later sweep")
    return {"inspected": total, "eligible": len(candidates),
            "selected": len(batch), "deleted": deleted, "bytes": reclaimed}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Actually delete eligible caches")
    args = parser.parse_args()
    # The workflow never uses a PR checkout or runs this command on a PR event.
    if (
        os.environ.get("GITHUB_REPOSITORY") != REPO
        or os.environ.get("GITHUB_REF") != "refs/heads/main"
        or os.environ.get("GITHUB_EVENT_NAME") not in {"push", "schedule", "workflow_dispatch"}
        or (args.apply and os.environ.get("GITHUB_EVENT_NAME") == "push")
    ):
        raise SystemExit("Cache maintenance is restricted to trusted main-branch runs")
    maintain(GitHubAPI(os.environ.get("GH_TOKEN")), apply=args.apply)


if __name__ == "__main__":
    main()
