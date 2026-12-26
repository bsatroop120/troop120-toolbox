begin;
do $$
declare
  fixture jsonb:='{"id":"10000000-0000-4000-8000-000000000001","label":"Section","hidden":false,"buttons":[],"background":"sage-green"}'::jsonb;
begin
  if toolbox_private.admin_layout_entry_valid(fixture,array['id','label','hidden','buttons']) then
    raise exception 'Per-section background remains valid';
  end if;
end $$;
rollback;
