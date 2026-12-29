-- Unit-scoped location for the shared Welcome page; no change to provisioning.
create table toolbox_private.unit_locations(
 unit_id uuid primary key references public.units(id) on delete restrict,
 city text,
 state text,
 version integer not null default 1 check(version>0),
 updated_at timestamptz not null default clock_timestamp(),
 check((city is null and state is null) or (city is not null and state is not null
  and char_length(city) between 1 and 80 and city=btrim(city) and city !~ '[[:cntrl:]]'
  and city ~ '[^[:space:]]' and state in ('AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY')))
);
alter table toolbox_private.unit_locations enable row level security;
revoke all on toolbox_private.unit_locations from public,anon,authenticated,service_role;
insert into toolbox_private.unit_locations(unit_id,city,state)
 select id,'Seneca','SC' from public.units where slug='troop-120' on conflict(unit_id) do nothing;

create function public.get_toolbox_unit_location(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or not (
   coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'settings'),false)
   or exists(select 1 from public.member_accounts a join public.members m on m.id=a.member_id and m.unit_id=a.unit_id
      where a.profile_id=auth.uid() and a.unit_id=p_unit_id and m.active)
 ) then raise exception 'Unit membership required';end if;
 select jsonb_build_object('unit_name',coalesce(b.display_name,u.name),'city',l.city,'state',l.state,'version',coalesce(l.version,0))
 into result from public.units u left join toolbox_private.unit_display_names b on b.unit_id=u.id
 left join toolbox_private.unit_locations l on l.unit_id=u.id where u.id=p_unit_id;
 if result is null then raise exception 'Unit membership required';end if;
 return result;
end;$$;
revoke all on function public.get_toolbox_unit_location(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_unit_location(uuid) to authenticated;

create function public.save_toolbox_unit_location(p_unit_id uuid,p_expected_version integer,p_city text,p_state text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare loc toolbox_private.unit_locations%rowtype; v_city text:=nullif(btrim(p_city),''); v_state text:=nullif(btrim(p_state),'');
begin
 perform toolbox_private.lock_unit_permission(p_unit_id,'settings');
 if p_expected_version is null or p_expected_version<0 then raise exception 'Invalid location version';end if;
 if (v_city is null)<>(v_state is null) or (v_city is not null and (char_length(v_city)>80
    or v_city ~ '[[:cntrl:]]' or v_city !~ '[^[:space:]]' or v_state not in ('AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY')))
 then raise exception 'Enter a valid city and state or clear both';end if;
 if p_expected_version=0 then
  insert into toolbox_private.unit_locations(unit_id,city,state) values(p_unit_id,v_city,v_state)
   on conflict(unit_id) do nothing returning * into loc;
 else
  update toolbox_private.unit_locations set city=v_city,state=v_state,version=version+1,updated_at=clock_timestamp()
   where unit_id=p_unit_id and version=p_expected_version returning * into loc;
 end if;
 if loc.unit_id is null then raise exception 'Location changed; reload before saving';end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'branding.unit_location_saved','unit_locations',p_unit_id);
 return public.get_toolbox_unit_location(p_unit_id);
end;$$;
revoke all on function public.save_toolbox_unit_location(uuid,integer,text,text) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_unit_location(uuid,integer,text,text) to authenticated;
