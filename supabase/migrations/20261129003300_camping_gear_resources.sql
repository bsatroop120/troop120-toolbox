-- 033: Add Camping Gear to the existing resource category catalog.
-- Preserve all existing resource records, policies, grants and RPCs.
alter table public.toolbox_resources
  drop constraint toolbox_resources_category_check,
  add constraint toolbox_resources_category_check
    check(category in ('electronic-use-policy','uniform-guide','eagle-source','leadership-resources','advancement-resources','camping-gear'));
