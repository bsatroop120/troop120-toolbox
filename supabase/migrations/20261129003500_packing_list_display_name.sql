-- 035: optional Basecamp-only packing list name; source title remains owned by Drive.
alter table public.toolbox_packing_lists
  add column display_title text
  constraint toolbox_packing_lists_display_title_check
    check(display_title is null or
      (char_length(display_title) between 1 and 240 and display_title=btrim(display_title)
       and display_title !~ '[[:cntrl:]]' and display_title ~ '[^[:space:]]'));

create function public.rename_toolbox_packing_list(p_unit_id uuid,p_id uuid,p_expected_version integer,p_display_title text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_row public.toolbox_packing_lists%rowtype;
        v_title text:=nullif(btrim(p_display_title),'');
begin
  perform toolbox_private.lock_family_lifecycle(p_unit_id);
  if not toolbox_private.has_staff_access(p_unit_id,true)
    or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
    then raise exception 'Administrator access required';end if;
  select * into v_row from public.toolbox_packing_lists where unit_id=p_unit_id and id=p_id;
  if not found or v_row.version is distinct from p_expected_version
    then raise exception 'Packing list changed; refresh before renaming';end if;
  if v_title=v_row.title then v_title:=null;end if;
  if v_row.display_title is distinct from v_title then
    update public.toolbox_packing_lists
      set display_title=v_title,version=version+1
      where unit_id=p_unit_id and id=p_id and version=p_expected_version
      returning * into v_row;
    if not found then raise exception 'Packing list changed; refresh before renaming';end if;
    insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
      values(p_unit_id,auth.uid(),'packing.renamed','packing_list',p_id);
  end if;
  return to_jsonb(v_row)-'body_text';
end;
$$;

revoke all on function public.rename_toolbox_packing_list(uuid,uuid,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.rename_toolbox_packing_list(uuid,uuid,integer,text) to authenticated;
