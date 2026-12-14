"""Trusted-main read-only verification of manually provisioned private document storage."""
import hashlib
import json
import os
import re
from migrations import ROOT, connection, query

BUCKET = "basecamp-resource-files"
MAX_BYTES = 5000000
MIMES = sorted([
    "application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "image/jpeg", "image/png", "text/plain",
])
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

def assert_bucket(row):
    require(isinstance(row, dict) and row.get("id") == BUCKET and
            row.get("name") == BUCKET and row.get("public") is False and
            row.get("file_size_limit") == MAX_BYTES and
            isinstance(row.get("allowed_mime_types"), list) and
            all(isinstance(mime, str) for mime in row["allowed_mime_types"]) and
            sorted(row["allowed_mime_types"]) == MIMES,
            "Document bucket missing or differs from the reviewed private configuration; correct it in the dashboard.")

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
    require(query("""select coalesce((select relrowsecurity from pg_class
                  where oid=to_regclass('public.toolbox_resource_files')),false);""", env) == "t",
            "Document metadata RLS is unavailable.")
    return env

def verify_document_storage():
    require(os.environ.get("GITHUB_REPOSITORY") == "bsatroop120/troop120-toolbox" and
            os.environ.get("GITHUB_REF") == "refs/heads/main",
            "Only trusted main may verify production document storage.")
    env = verify_database()
    # Read only the known bucket's metadata. The existing connection sets
    # default_transaction_read_only=on; no Storage API key is retrieved and
    # no Storage table or object is created, updated, or deleted here.
    raw = query("""select coalesce((select json_build_object(
                   'id',id,'name',name,'public',public,
                   'file_size_limit',file_size_limit,
                   'allowed_mime_types',allowed_mime_types)::text
                   from storage.buckets where id='basecamp-resource-files'),'null');""", env)
    try:
        bucket = json.loads(raw)
    except (ValueError, TypeError):
        raise RuntimeError("Document bucket metadata is invalid.") from None
    assert_bucket(bucket)
    print("PASS: registered migration, restrictive Storage RLS and existing private document bucket verified (read-only).", flush=True)
