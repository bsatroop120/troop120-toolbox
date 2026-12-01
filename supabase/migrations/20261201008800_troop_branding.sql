-- 088: Public troop logo only. Administrator-only replacement, private storage.
-- The existing bundled logo remains the fallback; no other troop data is public.
create table toolbox_private.troop_branding(
 unit_id uuid primary key references public.units(id) on delete restrict,
 logo_png text check(logo_png is null or (char_length(logo_png) between 48 and 400000
  and logo_png ~ '^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$' and mod(char_length(logo_png),4)=0)),
 version integer not null default 1 check(version>0),
 updated_at timestamptz not null default clock_timestamp()
);
alter table toolbox_private.troop_branding enable row level security;
revoke all on toolbox_private.troop_branding from public,anon,authenticated,service_role;

create function public.get_toolbox_troop_logo()
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce((
  select jsonb_build_object('logo_png',b.logo_png,'version',b.version)
  from toolbox_private.troop_branding b join public.units u on u.id=b.unit_id
  where u.slug='troop-120'
 ),jsonb_build_object('logo_png',null,'version',0));
$$;
revoke all on function public.get_toolbox_troop_logo() from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_troop_logo() to anon,authenticated;

create function public.save_toolbox_troop_logo(p_unit_id uuid,p_expected_version integer,p_logo_png text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare b toolbox_private.troop_branding%rowtype; img bytea; w bigint; h bigint;
begin
 if auth.uid() is null or not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false)
  or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
 then raise exception 'Administrator access required';end if;
 perform toolbox_private.lock_family_lifecycle(p_unit_id);
 if not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false) then raise exception 'Administrator access required';end if;
 if p_expected_version is null or p_expected_version<0 then raise exception 'Invalid logo version';end if;
 if p_logo_png is not null then
  if char_length(p_logo_png) not between 48 and 400000 or mod(char_length(p_logo_png),4)<>0
   or p_logo_png !~ '^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$'
  then raise exception 'Invalid logo image';end if;
  begin img:=decode(p_logo_png,'base64');
  exception when data_exception then raise exception 'Invalid logo image';end;
  if octet_length(img)<45 or substring(img from 1 for 16)<>decode('89504e470d0a1a0a0000000d49484452','hex')
   or substring(img from octet_length(img)-11 for 12)<>decode('0000000049454e44ae426082','hex')
  then raise exception 'Invalid logo image';end if;
  w:=get_byte(img,16)::bigint*16777216+get_byte(img,17)*65536+get_byte(img,18)*256+get_byte(img,19);
  h:=get_byte(img,20)::bigint*16777216+get_byte(img,21)*65536+get_byte(img,22)*256+get_byte(img,23);
  if w not between 1 and 256 or h not between 1 and 256 then raise exception 'Invalid logo image dimensions';end if;
 end if;
 if p_expected_version=0 then
  insert into toolbox_private.troop_branding(unit_id,logo_png) values(p_unit_id,p_logo_png)
  on conflict(unit_id) do nothing returning * into b;
 else
  update toolbox_private.troop_branding set logo_png=p_logo_png,version=version+1,updated_at=clock_timestamp()
  where unit_id=p_unit_id and version=p_expected_version returning * into b;
 end if;
 if b.unit_id is null then raise exception 'Troop logo changed; reload before saving';end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),case when p_logo_png is null then 'branding.logo_restored' else 'branding.logo_saved' end,'troop_branding',p_unit_id);
 return jsonb_build_object('logo_png',b.logo_png,'version',b.version);
end;
$$;
revoke all on function public.save_toolbox_troop_logo(uuid,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_troop_logo(uuid,integer,text) to authenticated;
