-- 059: private unit Venmo payment information. No payment processing or credentials.
create table public.toolbox_venmo_settings(
  unit_id uuid primary key references public.units(id) on delete restrict,
  username text not null check(username ~ '^[A-Za-z0-9_-]{1,50}$'),
  instructions text not null default '' check(char_length(instructions)<=10000),
  qr_png text check(qr_png is null or (char_length(qr_png) between 32 and 1400000 and qr_png ~ '^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$' and mod(char_length(qr_png),4)=0)),
  version integer not null default 1 check(version>0),
  updated_at timestamptz not null default clock_timestamp()
);
alter table public.toolbox_venmo_settings enable row level security;
revoke all on public.toolbox_venmo_settings from public,anon,authenticated,service_role;
grant select on public.toolbox_venmo_settings to authenticated;
create policy venmo_read_member on public.toolbox_venmo_settings for select to authenticated
  using(toolbox_private.can_read_album_archive(unit_id));

create function public.save_toolbox_venmo_settings(p_unit_id uuid,p_expected_version integer,p_username text,p_instructions text,p_qr_png text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_row public.toolbox_venmo_settings%rowtype;
begin
  if auth.uid() is null or not toolbox_private.has_staff_access(p_unit_id,true)
    or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
  then raise exception 'Administrator access required';end if;
  perform toolbox_private.lock_family_lifecycle(p_unit_id);
  if not toolbox_private.has_staff_access(p_unit_id,true) then raise exception 'Administrator access required';end if;
  if p_expected_version=0 then
    insert into public.toolbox_venmo_settings(unit_id,username,instructions,qr_png)
      values(p_unit_id,btrim(p_username),coalesce(p_instructions,''),p_qr_png)
      on conflict(unit_id) do nothing returning * into v_row;
  else
    update public.toolbox_venmo_settings set username=btrim(p_username),instructions=coalesce(p_instructions,''),
      qr_png=p_qr_png,version=version+1,updated_at=clock_timestamp()
      where unit_id=p_unit_id and version=p_expected_version returning * into v_row;
  end if;
  if v_row.unit_id is null then raise exception 'Venmo settings changed; refresh before saving';end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'venmo.settings_saved','venmo_settings',p_unit_id);
  return to_jsonb(v_row);
end;
$$;
revoke all on function public.save_toolbox_venmo_settings(uuid,integer,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_venmo_settings(uuid,integer,text,text,text) to authenticated;
