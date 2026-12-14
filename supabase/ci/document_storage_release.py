"""Trusted-main private bucket provisioning. Never print credentials or file data."""
import hashlib
import json
import os
import re
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, HTTPRedirectHandler, build_opener

from migrations import ROOT, PROJECT_REF, connection, query

BUCKET = "basecamp-resource-files"
MAX_BYTES = 5000000
MIMES = sorted([
    "application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "image/jpeg", "image/png", "text/plain",
])
MANAGEMENT = "https://api.supabase.com/v1/projects/" + PROJECT_REF
STORAGE = "https://" + PROJECT_REF + ".supabase.co/storage/v1"
REQUIRED_POLICIES = {
    "storage.buckets.resource_files_bucket_insert_guard",
    "storage.buckets.resource_files_bucket_update_guard",
    "storage.buckets.resource_files_bucket_delete_guard",
    "storage.objects.resource_files_storage_read_guard",
    "storage.objects.resource_files_storage_insert_guard",
    "storage.objects.resource_files_storage_no_update",
    "storage.objects.resource_files_storage_delete_guard",
}

def require(ok, message):
    if not ok:
        raise RuntimeError(message)

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def request_json(url, headers, method="GET", body=None):
    data = None if body is None else json.dumps(body).encode()
    req = Request(url, headers={**headers, "Content-Type": "application/json",
                                "User-Agent": "Basecamp-Document-Release/1.0"},
                  method=method, data=data)
    try:
        with build_opener(NoRedirect()).open(req, timeout=25) as response:
            raw = response.read(1000001)
            require(len(raw) <= 1000000, "Unexpected provisioning response size.")
            return response.status, json.loads(raw) if raw else None
    except HTTPError as exc:
        # Do not print HTTP response bodies, URLs containing secrets, or keys.
        with exc:
            return exc.code, None
    except (URLError, OSError, ValueError, TimeoutError):
        raise RuntimeError("Storage provisioning request failed.") from None

def assert_bucket(row):
    require(isinstance(row, dict) and row.get("id") == BUCKET and
            row.get("name") == BUCKET and row.get("public") is False and
            row.get("file_size_limit") == MAX_BYTES and
            isinstance(row.get("allowed_mime_types"), list) and
            all(isinstance(mime, str) for mime in row["allowed_mime_types"]) and
            sorted(row["allowed_mime_types"]) == MIMES,
            "Existing document bucket has different privacy or file limits; no update attempted.")

def verify_database():
    manifest = json.loads((ROOT / "supabase/ci/forward-manifest.json").read_text())
    matches = [row for row in manifest if row["path"].endswith("_resource_document_sources.sql")]
    require(len(matches) == 1, "Reviewed document-source migration is not registered.")
    row = matches[0]
    require(re.fullmatch(r"\d{14}", row["version"]) is not None, "Invalid migration version.")
    path = ROOT / row["path"]
    data = path.read_bytes()
    require(path.parent == ROOT / "supabase/migrations" and
            hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest() == row["git_blob"],
            "Document-source migration differs from the reviewed manifest.")
    _, env = connection()
    require(query("select exists(select 1 from supabase_migrations.schema_migrations where version='" +
                  row["version"] + "');", env) == "t", "Document-source migration is not recorded.")
    require(query("""select count(*)=2 and bool_and(c.relrowsecurity)
                  from pg_class c join pg_namespace n on n.oid=c.relnamespace
                  where n.nspname='storage' and c.relname in ('buckets','objects');""", env) == "t",
            "Storage RLS is unavailable.")
    policy_rows = query("""select n.nspname||'.'||c.relname||'.'||p.polname
        from pg_policy p join pg_class c on c.oid=p.polrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='storage' and c.relname in ('buckets','objects')
          and p.polname like 'resource_files_%' and not p.polpermissive
          and p.polroles @> array[(select oid from pg_roles where rolname='authenticated'),
                                  (select oid from pg_roles where rolname='anon')];""", env)
    require(set(policy_rows.splitlines()) == REQUIRED_POLICIES,
            "Document Storage restrictive policy verification failed.")

def provision_document_storage():
    require(os.environ.get("GITHUB_REPOSITORY") == "bsatroop120/troop120-toolbox" and
            os.environ.get("GITHUB_REF") == "refs/heads/main",
            "Only trusted main may provision production document storage.")
    verify_database()
    token = os.environ.get("SUPABASE_ACCESS_TOKEN", "")
    require(bool(token), "Existing Supabase deployment token required.")
    management = {"Authorization": "Bearer " + token}
    # Read key metadata first, then reveal only the existing service_role key.
    # Keep the key in this process; never store it, print it, or pass it to a shell.
    status, keys = request_json(MANAGEMENT + "/api-keys", management)
    require(status == 200 and isinstance(keys, list), "Deployment token cannot read project key metadata.")
    matches = [key for key in keys if isinstance(key, dict) and key.get("name") == "service_role"
               and key.get("type") == "legacy" and isinstance(key.get("id"), str)]
    require(len(matches) == 1, "Existing legacy service_role key is unavailable; do not rotate keys.")
    key_id = quote(matches[0]["id"], safe="")
    status, row = request_json(MANAGEMENT + "/api-keys/" + key_id + "?reveal=true", management)
    require(status == 200 and isinstance(row, dict) and row.get("name") == "service_role",
            "Deployment token requires read access to existing API key secrets.")
    key = row.get("api_key")
    require(isinstance(key, str) and key.startswith("eyJ") and key.count(".") == 2,
            "Existing service role key cannot be used for Storage provisioning.")
    headers = {"apikey": key, "Authorization": "Bearer " + key}
    # Listing first avoids interpreting an authorization error as a missing bucket.
    status, buckets = request_json(STORAGE + "/bucket", headers)
    require(status == 200 and isinstance(buckets, list), "Unable to list private Storage buckets.")
    found = [b for b in buckets if isinstance(b, dict) and b.get("id") == BUCKET]
    require(len(found) <= 1, "Unexpected duplicate document buckets.")
    if not found:
        status, _ = request_json(STORAGE + "/bucket", headers, "POST", {
            "id": BUCKET, "name": BUCKET, "public": False,
            "file_size_limit": MAX_BYTES, "allowed_mime_types": MIMES,
        })
        require(200 <= status < 300, "Private document bucket creation failed; check Storage before retrying.")
    status, bucket = request_json(STORAGE + "/bucket/" + BUCKET, headers)
    require(status == 200, "Unable to verify document Storage configuration.")
    assert_bucket(bucket)
    print("PASS: registered migration, restrictive Storage RLS and private document bucket verified.", flush=True)
