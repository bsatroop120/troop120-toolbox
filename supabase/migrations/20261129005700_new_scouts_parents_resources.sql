-- 057: add New Scouts & Parents to the authenticated resource library.
-- Preserve existing records, member-read RLS, administrator writes and audit.
alter table public.toolbox_resources
  drop constraint toolbox_resources_category_check,
  add constraint toolbox_resources_category_check
    check(category in ('electronic-use-policy','uniform-guide','eagle-source','leadership-resources','advancement-resources','camping-gear','new-scouts-parents'));
