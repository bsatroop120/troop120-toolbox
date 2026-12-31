import importlib.util
from pathlib import Path
import unittest

spec=importlib.util.spec_from_file_location("host_cors_release",Path(__file__).resolve().parents[1]/"supabase"/"ci"/"host_cors_release.py")
hr=importlib.util.module_from_spec(spec)
spec.loader.exec_module(hr)

class HostReleaseTests(unittest.TestCase):
    def test_shared_change_requires_all_preexisting_functions(self):
        self.assertEqual(hr.release_plan([hr.SHARED]),(sorted(hr.CALENDAR),sorted(hr.HOST)))
        self.assertEqual(hr.release_plan([hr.SHARED.replace(".ts","_test.ts")]),([],[]))
        self.assertEqual(hr.release_plan(["supabase/functions/album-preview/index.ts"]),([],["album-preview"]))
        self.assertEqual(hr.release_plan(["supabase/functions/google-calendar-refresh/index.ts"]),(["google-calendar-refresh"],[]))
        for path in ["supabase/functions/basecamp-backups/index.ts","supabase/functions/troop-calendar-refresh/index.ts","supabase/functions/_shared/unreviewed.ts"]:
            with self.subTest(path=path),self.assertRaises(RuntimeError):
                hr.release_plan([path])
    def test_document_source_function_has_an_explicit_release_lane(self):
        self.assertEqual(hr.release_plan(["supabase/functions/resource-document-sources/index.ts"]), ([], ["resource-document-sources"]))
        self.assertEqual(hr.release_plan([hr.DOCUMENT_STORAGE_RELEASE]), ([], ["resource-document-sources"]))
        self.assertEqual(hr.release_plan(["tests/test_document_storage_release.py"]), ([], []))
        self.assertEqual(hr.release_plan([hr.DOCUMENT_STORAGE_RELEASE, "supabase/functions/album-preview/index.ts"]),
                         ([], ["album-preview", "resource-document-sources"]))
        self.assertIs(hr.MODES["resource-document-sources"], False)
    def test_document_export_dependency_release(self):
        self.assertEqual(hr.release_plan([hr.DOCUMENT_EXPORT_SHARED]), ([], ["meeting-plans", "plc-agendas"]))
        for dependency in sorted(hr.DOCUMENT_EXPORT_IMPORTS):
            with self.subTest(dependency=dependency):
                self.assertEqual(hr.release_plan([dependency]), ([], ["meeting-plans", "plc-agendas", "resource-document-sources"]))
        with self.assertRaises(RuntimeError):
            hr.release_plan([hr.DOCUMENT_EXPORT_SHARED, "supabase/functions/_shared/unreviewed.ts"])
    def test_gateway_modes_fail_closed(self):
        rows={n:dict(status="ACTIVE",verify_jwt=v,version=1) for n,v in hr.MODES.items()}
        hr.validate_modes(rows,hr.MODES)
        for name in hr.MODES:
            with self.subTest(name=name),self.assertRaises(RuntimeError):
                hr.validate_modes(dict(rows,**{name:dict(rows[name],verify_jwt=not hr.MODES[name])}),[name])
        with self.assertRaises(RuntimeError):
            hr.validate_modes({},hr.MODES)
    def test_preflight_requires_exact_origin_and_preserved_headers(self):
        headers={"Access-Control-Allow-Origin":hr.ORIGINS[0],"Vary":"Accept-Encoding, Origin","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":", ".join(sorted(hr.HEADERS))}
        self.assertTrue(hr.preflight_ok(204,headers,hr.ORIGINS[0]))
        self.assertFalse(hr.preflight_ok(204,headers,hr.ORIGINS[1]))
        self.assertFalse(hr.preflight_ok(204,headers,hr.UNAPPROVED))
        self.assertFalse(hr.preflight_ok(403,headers,hr.ORIGINS[0]))
        self.assertFalse(hr.preflight_ok(204,dict(headers,Vary="Accept-Encoding"),hr.ORIGINS[0]))
        self.assertFalse(hr.preflight_ok(204,dict(headers,**{"Access-Control-Allow-Origin":"*"}),hr.ORIGINS[0]))
        del headers["Access-Control-Allow-Origin"]
        self.assertTrue(hr.preflight_ok(204,headers,hr.UNAPPROVED))
        self.assertFalse(hr.preflight_ok(204,headers,hr.ORIGINS[0]))

if __name__=="__main__":
    unittest.main()
