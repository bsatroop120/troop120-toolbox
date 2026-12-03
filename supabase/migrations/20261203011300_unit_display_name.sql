-- 113: Public display-only unit branding, separate from unit identity and logo.
-- Never rename public.units, alter its slug, change member access, or change feeds.
create table toolbox_private.unit_display_names(
 unit_id uuid primary key references public.units(id) on delete restrict,
 display_name text not null check(char_length(display_name) between 1 and 60 and display_name=btrim(display_name) and display_name !~ '[[:cntrl:]]' and display_name ~ '[^[:space:]]'),
 version integer not null default 1 check(version>0),
 updated_at timestamptz not null default clock_timestamp()
);
alter table toolbox_private.unit_display_names enable row level security;
revoke all on toolbox_private.unit_display_names from public,anon,authenticated,service_role;

create function public.get_toolbox_unit_display_name()
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce((
  select jsonb_build_object('display_name',b.display_name,'version',b.version)
  from toolbox_private.unit_display_names b join public.units u on u.id=b.unit_id
  where u.slug='troop-120'
 ),jsonb_build_object('display_name','Troop 120','version',0));
$$;
revoke all on function public.get_toolbox_unit_display_name() from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_unit_display_name() to anon,authenticated;

create function public.save_toolbox_unit_display_name(p_unit_id uuid,p_expected_version integer,p_display_name text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare b toolbox_private.unit_display_names%rowtype; v_name text:=btrim(p_display_name);
begin
 if auth.uid() is null or not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false)
  or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
 then raise exception 'Administrator access required';end if;
 perform toolbox_private.lock_family_lifecycle(p_unit_id);
 if p_expected_version is null or p_expected_version<0 then raise exception 'Invalid unit name version';end if;
 if v_name is null or char_length(v_name) not between 1 and 60 or v_name ~ '[[:cntrl:]]' or v_name !~ '[^[:space:]]'
 then raise exception 'Enter a unit name of 1 to 60 characters';end if;
 if p_expected_version=0 then
  insert into toolbox_private.unit_display_names(unit_id,display_name) values(p_unit_id,v_name)
  on conflict(unit_id) do nothing returning * into b;
 else
  update toolbox_private.unit_display_names set display_name=v_name,version=version+1,updated_at=clock_timestamp()
  where unit_id=p_unit_id and version=p_expected_version returning * into b;
 end if;
 if b.unit_id is null then raise exception 'Unit name changed; reload before saving';end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'branding.unit_name_saved','unit_display_names',p_unit_id);
 return jsonb_build_object('display_name',b.display_name,'version',b.version);
end;
$$;
revoke all on function public.save_toolbox_unit_display_name(uuid,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_unit_display_name(uuid,integer,text) to authenticated;
