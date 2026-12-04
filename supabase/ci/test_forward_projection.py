"""Tests for the projected deployment preflight; never connect to a database."""
import unittest
from forward import check_pending_prerequisites, advance_projected_catalog

class ProjectedPreflightTests(unittest.TestCase):
    def test_verified_prior_change_can_be_dependency(self):
        original={"table:public.units":["reviewed"],"function:public.old()":["old"]}
        a={"version":"a","requires":["table:public.units","function:public.old()"],"creates":["table:toolbox_private.calendar"],"alters":["function:public.old()"]}
        b={"version":"b","requires":["table:toolbox_private.calendar","function:public.old()"],"creates":["function:public.new()"],"alters":[]}
        after={**original,"table:toolbox_private.calendar":["private"],"function:public.old()":["new"]}
        check_pending_prerequisites(original,original,a)
        projected=advance_projected_catalog(original,after,original,a)
        check_pending_prerequisites(after,projected,b)
        self.assertNotIn("table:toolbox_private.calendar",original)
        self.assertEqual(original["function:public.old()"],["old"])
        self.assertEqual(projected["function:public.old()"],["new"])

    def test_host_drift_and_collision_are_not_masked(self):
        before={"table:public.units":["reviewed"]}
        row={"version":"a","requires":["table:public.units"],"creates":["table:toolbox_private.calendar"],"alters":[]}
        with self.assertRaises(SystemExit):
            check_pending_prerequisites(before,{"table:public.units":["drift"]},row)
        with self.assertRaises(SystemExit):
            check_pending_prerequisites(before,{**before,"table:toolbox_private.calendar":["unexpected"]},row)
        with self.assertRaises(SystemExit):
            advance_projected_catalog(before,{**before,"table:toolbox_private.calendar":["private"],"table:public.extra":["unreviewed"]},before,row)
        with self.assertRaises(SystemExit):
            advance_projected_catalog(before,before,before,row)

if __name__=="__main__":
    unittest.main()
