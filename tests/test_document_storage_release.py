"""Credential-free deployment guard tests; no network or hosted database."""
import json
import sys
from pathlib import Path
from unittest.mock import patch
import unittest
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "supabase/ci"))
import document_storage_release as ds


class DocumentStorageReleaseTests(unittest.TestCase):
    bucket = {"id": ds.BUCKET, "name": ds.BUCKET, "public": False,
              "file_size_limit": ds.MAX_BYTES, "allowed_mime_types": ds.MIMES}
    trusted = {"GITHUB_REPOSITORY": "bsatroop120/troop120-toolbox",
               "GITHUB_REF": "refs/heads/main"}

    def test_private_bucket_requires_exact_limits(self):
        ds.assert_bucket(self.bucket)
        ds.assert_bucket({**self.bucket, "allowed_mime_types": list(reversed(ds.MIMES))})
        for key, value in [("public", True), ("file_size_limit", ds.MAX_BYTES+1),
                           ("file_size_limit", 5242880), ("allowed_mime_types", []),
                           ("allowed_mime_types", ds.MIMES+["image/*"]),
                           ("name", "wrong"), ("id", "wrong")]:
            with self.subTest(key=key, value=value), self.assertRaises(RuntimeError):
                ds.assert_bucket({**self.bucket, key: value})
        with self.assertRaises(RuntimeError):
            ds.assert_bucket(None)

    def test_branch_cannot_verify_production(self):
        for env in ({"GITHUB_REPOSITORY": self.trusted["GITHUB_REPOSITORY"], "GITHUB_REF": "refs/heads/unreviewed"},
                    {"GITHUB_REPOSITORY": "other/repository", "GITHUB_REF": "refs/heads/main"}):
            with patch.dict(ds.os.environ, env, clear=True), patch.object(ds, "verify_database") as verify:
                with self.assertRaises(RuntimeError):
                    ds.verify_document_storage()
                verify.assert_not_called()

    def test_existing_bucket_verified_with_only_read_only_database_access(self):
        env = {"PGOPTIONS": "-c default_transaction_read_only=on"}
        with patch.dict(ds.os.environ, self.trusted, clear=True), \
                patch.object(ds, "verify_database", return_value=env) as verify, \
                patch.object(ds, "query", return_value=json.dumps(self.bucket)) as query:
            ds.verify_document_storage()
            verify.assert_called_once_with()
            query.assert_called_once()
            sql, passed_env = query.call_args.args
            self.assertTrue(sql.strip().lower().startswith("select "))
            self.assertIn("from storage.buckets where id='basecamp-resource-files'", sql)
            self.assertIs(passed_env, env)
            self.assertNotIn("SUPABASE_ACCESS_TOKEN", ds.os.environ)

    def test_missing_mismatched_or_invalid_bucket_fails_closed(self):
        for raw in ("null", "invalid-json", "[]", json.dumps({**self.bucket, "public": True}),
                    json.dumps({**self.bucket, "file_size_limit": 5242880})):
            with self.subTest(raw=raw), patch.dict(ds.os.environ, self.trusted, clear=True), \
                    patch.object(ds, "verify_database", return_value={}), patch.object(ds, "query", return_value=raw):
                with self.assertRaises(RuntimeError):
                    ds.verify_document_storage()

    def test_database_verification_failure_prevents_bucket_check(self):
        with patch.dict(ds.os.environ, self.trusted, clear=True), \
                patch.object(ds, "verify_database", side_effect=RuntimeError("Schema mismatch")), \
                patch.object(ds, "query") as query:
            with self.assertRaises(RuntimeError):
                ds.verify_document_storage()
            query.assert_not_called()


if __name__ == "__main__":
    unittest.main()
