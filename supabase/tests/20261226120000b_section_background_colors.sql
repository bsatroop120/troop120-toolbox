begin;
do $$
declare
  fixture jsonb:='{"id":"10000000-0000-4000-8000-000000000001","label":"Section","hidden":false,"buttons":[],"background":"sage-green"}'::jsonb;
  unit_wide_setting_installed boolean;
begin
  select exists(
    select 1 from information_schema.columns
    where table_schema='public' and table_name='toolbox_unit_theme' and column_name='section_background'
  ) into unit_wide_setting_installed;
  if toolbox_private.admin_layout_entry_valid(fixture,array['id','label','hidden','buttons'])=unit_wide_setting_installed then
    raise exception 'Section background validation does not match the installed color-setting migration';
  end if;
end $$;
rollback;