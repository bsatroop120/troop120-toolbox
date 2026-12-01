-- 089: Permanently retire the Uniform Guide category and its shortcuts.
-- Remove only this category and shortcut; preserve other resources and shortcut order.
delete from public.toolbox_resources where category='uniform-guide';
alter table public.toolbox_resources
  drop constraint toolbox_resources_category_check,
  add constraint toolbox_resources_category_check
    check(category in ('electronic-use-policy','eagle-source','leadership-resources','advancement-resources','camping-gear','new-scouts-parents'));
update public.toolbox_personal_quick_access
  set shortcuts=array_remove(shortcuts,'uniform'),updated_at=clock_timestamp()
  where 'uniform'=any(shortcuts);

create or replace function public.save_toolbox_personal_quick_access(p_unit_id uuid,p_shortcuts text[])
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or not coalesce(toolbox_private.can_read_album_archive(p_unit_id),false)
  or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
 then raise exception 'Active troop membership required';end if;
 if p_shortcuts is null then
  delete from public.toolbox_personal_quick_access where unit_id=p_unit_id and profile_id=actor;
  return;
 end if;
 if cardinality(p_shortcuts)>6 or (cardinality(p_shortcuts)>0 and array_ndims(p_shortcuts)<>1)
  or exists(select 1 from unnest(p_shortcuts) as items(item)
   where item is null or case
     when item in ('band','troop-website','venmo','packing','scoutbook','minutes','events','calendar','photos','advancement','my-scouts','meetings','plc','reports','attendance','quartermaster','eagles','trail-eagle','bylaws','electronic-policy','camping-gear','welcome','handbook','orientation','first-campout','certificate','profile','dashboard','leadership','resources','new-parents','rank-scout','rank-tenderfoot','rank-second-class','rank-first-class','merit-badges','study-guide','guide-advancement','scouter-rob','trail-eagle-videos','themed-modules','eagle-workbook','packing-backpacking','packing-truck-camping','packing-day-hikes','packing-summer-camp','packing-uss-yorktown','packing-chuck-box','my-settings','my-access','whats-new','send-scoutmaster','read-messages','report-issue','administration','accounts-members','admin-announcements','admin-appearance','admin-band','admin-eagles','admin-google','admin-issues','admin-patrols','admin-photos','admin-resources','admin-calendar','admin-positions','admin-venmo','admin-camping','admin-policy','admin-meetings','admin-packing','admin-handbook','admin-plc','admin-trail-eagle','admin-bylaws') then false
     when item ~ '^patrol:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:(menu|roster|chuck-box)$'
       then not coalesce(toolbox_private.can_read_meal_patrol(p_unit_id,split_part(item,':',2)::uuid),false)
     else true end)
  or cardinality(p_shortcuts)<>(select count(distinct item) from unnest(p_shortcuts) as items(item))
 then raise exception 'Invalid Quick Access shortcuts';end if;
 insert into public.toolbox_personal_quick_access(unit_id,profile_id,shortcuts,updated_at)
 values(p_unit_id,actor,p_shortcuts,clock_timestamp())
 on conflict(unit_id,profile_id) do update set shortcuts=excluded.shortcuts,updated_at=excluded.updated_at;
end;
$$;
