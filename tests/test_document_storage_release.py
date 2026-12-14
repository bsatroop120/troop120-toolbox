"""Credential-free deployment guard tests; no network or hosted database."""
import sys
from pathlib import Path
from unittest.mock import patch
import unittest
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "supabase/ci"))
import document_storage_release as ds

class DocumentStorageReleaseTests(unittest.TestCase):
    def test_private_bucket_requires_exact_limits(self):
        bucket = {"id": ds.BUCKET, "name": ds.BUCKET, "public": False,
                  "file_size_limit": ds.MAX_BYTES, "allowed_mime_types": ds.MIMES}
        ds.assert_bucket(bucket)
        for key, value in [("public", True), ("file_size_limit", ds.MAX_BYTES+1),
                           ("allowed_mime_types", []), ("name", "wrong")]:
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                ds.assert_bucket({**bucket, key: value})

    def test_branch_cannot_provision(self):
        with patch.dict(ds.os.environ, {"GITHUB_REPOSITORY": "bsatroop120/troop120-toolbox",
                                      "GITHUB_REF": "refs/heads/unreviewed"}):
            with patch.object(ds, "verify_database") as verify:
                with self.assertRaises(RuntimeError):
                    ds.provision_document_storage()
                verify.assert_not_called()

    def test_existing_bucket_is_never_modified(self):
        bucket = {"id": ds.BUCKET, "name": ds.BUCKET, "public": False,
                  "file_size_limit": ds.MAX_BYTES, "allowed_mime_types": ds.MIMES}
        metadata = [{"id": "fixture-id", "name": "service_role", "type": "legacy"}]
        key = {"name": "service_role", "api_key": "eyJfixture.fixture.fixture"}
        for existing in (True, False):
            with self.subTest(existing=existing), patch.dict(ds.os.environ,
                  {"GITHUB_REPOSITORY": "bsatroop120/troop120-toolbox", "GITHUB_REF": "refs/heads/main",
                   "SUPABASE_ACCESS_TOKEN": "fixture-not-a-token"}), patch.object(ds, "verify_database"):
                responses = [(200, metadata), (200, key), (200, [bucket] if existing else [])]
                if not existing:
                    responses.append((200, None))
                responses.append((200, bucket))
                with patch.object(ds, "request_json", side_effect=responses) as call:
                    ds.provision_document_storage()
                    writes = [c for c in call.call_args_list if len(c.args) > 2]
                    self.assertEqual(len(writes), 0 if existing else 1)
                    if writes:
                        self.assertEqual(writes[0].args[2], "POST")
                        self.assertIs(writes[0].args[3]["public"], False)

if __name__ == "__main__":
    unittest.main()
