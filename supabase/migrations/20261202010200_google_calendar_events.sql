-- 102: Independent private Google Calendar source. Existing BAND snapshots and meal plans remain intact.
begin;
create table toolbox_private.google_calendar_settings (
 unit_id uuid primary key references public.units(id) on delete restrict,
 feed_url text,
 enabled boolean not null default false,
 lease_id uuid,
 actor_id uuid,
 lease_until timestamptz,
 retry_after timestamptz,
 check(not enabled or feed_url is not null)
);
alter table toolbox_private.google_calendar_settings enable row level security;
revoke all on toolbox_private.google_calendar_settings from public,anon,authenticated,service_role;

create table public.toolbox_google_calendar_events (
 unit_id uuid primary key references public.units(id) on delete restrict,
 enabled boolean not null default false,
 events jsonb not null default '[]'::jsonb check(jsonb_typeof(events)='array' and jsonb_array_length(events)<=1000 and octet_length(events::text)<=500000),
 refreshed_at timestamptz
);
alter table public.toolbox_google_calendar_events enable row level security;
revoke all on public.toolbox_google_calendar_events from public,anon,authenticated,service_role;
grant select on public.toolbox_google_calendar_events to authenticated;
create policy google_calendar_member_read on public.toolbox_google_calendar_events for select to authenticated using(toolbox_private.can_read_album_archive(unit_id));

create function public.get_toolbox_google_calendar_settings(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s toolbox_private.google_calendar_settings%rowtype; e public.toolbox_google_calendar_events%rowtype;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required'; end if;
 select * into s from toolbox_private.google_calendar_settings where unit_id=p_unit_id;
 select * into e from public.toolbox_google_calendar_events where unit_id=p_unit_id;
 return jsonb_build_object('configured',s.feed_url is not null,'enabled',coalesce(s.enabled,false),'refreshed_at',e.refreshed_at,'event_count',coalesce(jsonb_array_length(e.events),0));
end; $$;
create function public.save_toolbox_google_calendar_settings(p_unit_id uuid,p_feed_url text,p_enabled boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s toolbox_private.google_calendar_settings%rowtype; v_url text; v_changed boolean;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required'; end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required'; end if;
 select * into s from toolbox_private.google_calendar_settings where unit_id=p_unit_id;
 v_url:=coalesce(nullif(btrim(p_feed_url),''),s.feed_url);
 if p_enabled is null or (p_enabled and v_url is null) or (v_url is not null and (length(v_url)>1500 or v_url !~ '^https://calendar[.]google[.]com/calendar/ical/[A-Za-z0-9_@.+%~-]+/private-[A-Za-z0-9_-]{16,128}/basic[.]ics$')) then raise exception 'Enter a valid private Google Calendar iCal address'; end if;
 v_changed:=v_url is distinct from s.feed_url or p_enabled is distinct from coalesce(s.enabled,false);
 insert into toolbox_private.google_calendar_settings(unit_id,feed_url,enabled)
 values(p_unit_id,v_url,p_enabled)
 on conflict(unit_id) do update set feed_url=excluded.feed_url,enabled=excluded.enabled,
 lease_id=case when v_changed then null else google_calendar_settings.lease_id end,
 actor_id=case when v_changed then null else google_calendar_settings.actor_id end,
 lease_until=case when v_changed then null else google_calendar_settings.lease_until end,
 retry_after=case when v_changed then null else google_calendar_settings.retry_after end;
 insert into public.toolbox_google_calendar_events(unit_id,enabled)
 values(p_unit_id,p_enabled)
 on conflict(unit_id) do update set enabled=excluded.enabled,
 events=case when v_changed then '[]'::jsonb else toolbox_google_calendar_events.events end,
 refreshed_at=case when v_changed then null else toolbox_google_calendar_events.refreshed_at end;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'google_calendar.settings_saved','google_calendar',p_unit_id);
 return public.get_toolbox_google_calendar_settings(p_unit_id);
end; $$;

create function public.claim_toolbox_google_calendar_refresh(p_unit_id uuid,p_actor_id uuid,p_force boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s toolbox_private.google_calendar_settings%rowtype; v_last timestamptz; v_now timestamptz; v_lease uuid;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,p_actor_id,p_force) then return jsonb_build_object('status','denied'); end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,p_actor_id,p_force) then return jsonb_build_object('status','denied'); end if;
 select * into s from toolbox_private.google_calendar_settings where unit_id=p_unit_id;
 if not coalesce(s.enabled,false) or s.feed_url is null then return jsonb_build_object('status','disabled'); end if;
 select refreshed_at into v_last from public.toolbox_google_calendar_events where unit_id=p_unit_id;
 v_now:=clock_timestamp();
 if not p_force and v_last>v_now-interval '15 minutes' then return jsonb_build_object('status','cached','refreshed_at',v_last);end if;
 if s.lease_until>v_now then return jsonb_build_object('status','busy','refreshed_at',v_last);end if;
 if not p_force and s.retry_after>v_now then return jsonb_build_object('status','backoff','refreshed_at',v_last);end if;
 v_lease:=gen_random_uuid();
 update toolbox_private.google_calendar_settings set lease_id=v_lease,actor_id=p_actor_id,lease_until=v_now+interval '90 seconds',retry_after=v_now+interval '2 minutes' where unit_id=p_unit_id;
 return jsonb_build_object('status','claimed','lease_id',v_lease,'feed_url',s.feed_url);
end; $$;
create function public.finish_toolbox_google_calendar_refresh(p_unit_id uuid,p_actor_id uuid,p_lease_id uuid,p_force boolean,p_events jsonb)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare s toolbox_private.google_calendar_settings%rowtype; v_refreshed timestamptz;
begin
 perform 1 from public.units where id=p_unit_id for no key update;
 select * into s from toolbox_private.google_calendar_settings where unit_id=p_unit_id;
 if not coalesce(s.enabled,false) or p_lease_id is null or p_actor_id is null or s.lease_id is distinct from p_lease_id or s.actor_id is distinct from p_actor_id or s.lease_until is null or s.lease_until<=clock_timestamp() then raise exception 'Refresh lease expired or changed'; end if;
 if p_events is not null and toolbox_private.band_actor_allowed(p_unit_id,p_actor_id,p_force) then
  update public.toolbox_google_calendar_events set events=p_events,refreshed_at=clock_timestamp() where unit_id=p_unit_id and enabled returning refreshed_at into v_refreshed;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,p_actor_id,'google_calendar.refreshed','google_calendar',p_unit_id);
 end if;
 update toolbox_private.google_calendar_settings set lease_id=null,actor_id=null,lease_until=null,retry_after=case when v_refreshed is null then clock_timestamp()+interval '2 minutes' else null end where unit_id=p_unit_id;
 return v_refreshed;
end; $$;
revoke all on function public.get_toolbox_google_calendar_settings(uuid),public.save_toolbox_google_calendar_settings(uuid,text,boolean),public.claim_toolbox_google_calendar_refresh(uuid,uuid,boolean),public.finish_toolbox_google_calendar_refresh(uuid,uuid,uuid,boolean,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_google_calendar_settings(uuid),public.save_toolbox_google_calendar_settings(uuid,text,boolean) to authenticated;
grant execute on function public.claim_toolbox_google_calendar_refresh(uuid,uuid,boolean),public.finish_toolbox_google_calendar_refresh(uuid,uuid,uuid,boolean,jsonb) to service_role;

-- Retain the reviewed meal-plan validation and existing BAND keys; add a second authoritative lookup only for new Google event keys.
create or replace function public.save_toolbox_meal_plan(p_unit_id uuid,p_plan_id uuid,p_expected_version integer,p_patrol_id uuid,p_event_key text,p_plan jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  old_row public.toolbox_meal_plans%rowtype; result_row public.toolbox_meal_plans%rowtype;
  event jsonb; patrol_name_value text; m jsonb; s jsonb; pair record; ref text;
  names jsonb:='{}'::jsonb; member_name text; old_meal jsonb; old_value text;
  meal_ids text[]:=array[]::text[]; idx integer:=0;
  allowed_duties text[]:=array['head-cook','assistant-cook','head-cleanup','assistant-cleanup'];
  daily_keys text[]:=array['fire-water','site-cleanup','tool-yard'];
  day_keys text[]:=array[]::text[]; day_row jsonb; day_key text;
  previous_daily boolean;
begin
  -- Check before acquiring the unit lock, then again after waiting for any lifecycle change.
  if not toolbox_private.can_edit_meal_patrol(p_unit_id,p_patrol_id) then
    raise exception 'Meal plan edit access required';
  end if;
  perform 1 from public.units where id=p_unit_id for no key update;
  if not found or not toolbox_private.can_edit_meal_patrol(p_unit_id,p_patrol_id) then
    raise exception 'Meal plan edit access required';
  end if;
  if p_plan_id is not null then
    select * into old_row from public.toolbox_meal_plans where unit_id=p_unit_id and id=p_plan_id for update;
    if not found then raise exception 'Meal plan unavailable'; end if;
    if old_row.version is distinct from p_expected_version then raise exception 'Meal plan changed; reload before saving'; end if;
    if old_row.patrol_id is distinct from p_patrol_id or old_row.event_key is distinct from p_event_key
    then raise exception 'Event and patrol cannot be changed'; end if;
  else
    if p_expected_version is distinct from 0 then raise exception 'Invalid plan version'; end if;
    select name into patrol_name_value from public.patrols where unit_id=p_unit_id and id=p_patrol_id and active;
    if not found then raise exception 'Active patrol required'; end if;
    select e into event from public.toolbox_band_events b cross join lateral jsonb_array_elements(b.events) e
      where b.unit_id=p_unit_id and coalesce(nullif(e->>'event_url',''),(e->>'starts_at')||'|'||(e->>'title'))=p_event_key
      and greatest((e->>'starts_at')::timestamptz,(e->>'ends_at')::timestamptz)>=now() limit 1;
    if not found and p_event_key ~ '^google:[a-f0-9]{64}
  end if;

  if p_plan is null or jsonb_typeof(p_plan)<>'object' or octet_length(p_plan::text)>150000
    or not(p_plan ?& array['roster_required','meals','shoppers','shopping'])
    or (p_plan - array['roster_required','meals','daily_duties','shoppers','shopping','attending'])<>'{}'::jsonb
    or (p_plan ? 'daily_duties' and jsonb_typeof(p_plan->'daily_duties') is distinct from 'array')
    or jsonb_typeof(p_plan->'roster_required') is distinct from 'boolean'
    or jsonb_typeof(p_plan->'meals') is distinct from 'array'
    or jsonb_typeof(p_plan->'shoppers') is distinct from 'array'
    or jsonb_typeof(p_plan->'shopping') is distinct from 'array'
  then raise exception 'Invalid meal plan'; end if;
  -- Missing means an older client; preserve an existing count instead of erasing it.
  -- Explicit JSON null means the editor cleared the count or does not know it yet.
  if not (p_plan ? 'attending') and coalesce(old_row.plan ? 'attending',false) then
    p_plan:=jsonb_set(p_plan,array['attending'],old_row.plan->'attending',true);
  end if;
  if p_plan ? 'attending' and jsonb_typeof(p_plan->'attending') is distinct from 'null' then
    if jsonb_typeof(p_plan->'attending') is distinct from 'number' then
      raise exception 'Invalid attending count';
    end if;
    if (p_plan->>'attending')::numeric not between 0 and 500
      or trunc((p_plan->>'attending')::numeric)<>(p_plan->>'attending')::numeric then
      raise exception 'Invalid attending count';
    end if;
  end if;
  if jsonb_array_length(p_plan->'meals') not between 1 and 40
    or jsonb_array_length(p_plan->'shoppers')<>2
    or jsonb_array_length(p_plan->'shopping')>200 then raise exception 'Invalid meal plan size'; end if;
  -- Cached legacy clients cannot overwrite a converted roster or drop old daily assignments.
  if not (p_plan ? 'daily_duties') and (
    coalesce(old_row.plan ? 'daily_duties',false) or exists (
      select 1 from jsonb_array_elements(coalesce(old_row.plan->'meals','[]'::jsonb)) as legacy(value)
      where (legacy.value->'duties') ?| daily_keys
    )
  ) then raise exception 'Reload the Toolbox to use daily duties'; end if;
  if jsonb_array_length(coalesce(p_plan->'daily_duties','[]'::jsonb))>40 then raise exception 'Too many daily duty days'; end if;
  if p_plan->'shoppers'->>0 is not null and p_plan->'shoppers'->>0=p_plan->'shoppers'->>1
  then raise exception 'Choose two different Shoppers'; end if;

  for m in select value from jsonb_array_elements(p_plan->'meals') loop
    if jsonb_typeof(m)<>'object' or not(m ?& array['id','day','kind','menu','duties'])
      or (m-array['id','day','kind','menu','duties'])<>'{}'::jsonb
      or jsonb_typeof(m->'id') is distinct from 'string'
      or jsonb_typeof(m->'day') is distinct from 'string'
      or jsonb_typeof(m->'kind') is distinct from 'string'
      or jsonb_typeof(m->'menu') is distinct from 'string'
      or jsonb_typeof(m->'duties') is distinct from 'object'
      or (m->>'id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or (m->>'id')=any(meal_ids) or char_length(btrim(m->>'day')) not between 1 and 40
      or char_length(m->>'day')>40 or char_length(btrim(m->>'kind')) not between 1 and 40
      or char_length(m->>'kind')>40 or char_length(m->>'menu')>3000
    then raise exception 'Invalid meal'; end if;
    meal_ids:=array_append(meal_ids,m->>'id');
    select value into old_meal from jsonb_array_elements(coalesce(old_row.plan->'meals','[]'::jsonb)) where value->>'id'=m->>'id';
    for pair in select key,value from jsonb_each(m->'duties') loop
      if not(pair.key=any(allowed_duties)) or jsonb_typeof(pair.value)<>'string' then raise exception 'Invalid duty'; end if;
      ref:=pair.value#>>'{}';
      if ref !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'Invalid Scout assignment'; end if;
      old_value:=old_meal->'duties'->>pair.key;
      if ref=old_value and old_row.duty_names ? ref then member_name:=old_row.duty_names->>ref;
      else
        select mm.display_name into member_name from public.patrol_members pm join public.members mm on mm.unit_id=pm.unit_id and mm.id=pm.member_id
        where pm.unit_id=p_unit_id and pm.patrol_id=p_patrol_id and mm.active and mm.member_type='youth' and mm.id=ref::uuid;
        if not found then raise exception 'Select a Scout assigned to this patrol'; end if;
      end if;
      names:=jsonb_set(names,array[ref],to_jsonb(coalesce(old_row.duty_names->>ref,member_name)),true);
    end loop;
  end loop;
  -- Validate one assignment per duty per day, including existing legacy names
  -- only in the same day/duty slot. Day labels are independent of meal IDs.
  for day_row in select value from jsonb_array_elements(coalesce(p_plan->'daily_duties','[]'::jsonb)) loop
    if jsonb_typeof(day_row)<>'object'
      or not(day_row ?& array['day','duties'])
      or (day_row-array['day','duties'])<>'{}'::jsonb
      or jsonb_typeof(day_row->'day') is distinct from 'string'
      or jsonb_typeof(day_row->'duties') is distinct from 'object'
      or char_length(btrim(day_row->>'day')) not between 1 and 40
      or char_length(day_row->>'day')>40
    then raise exception 'Invalid daily duty day'; end if;
    day_key:=lower(btrim(day_row->>'day'));
    if day_key=any(day_keys) then raise exception 'Duplicate daily duty day';end if;
    day_keys:=array_append(day_keys,day_key);
    for pair in select key,value from jsonb_each(day_row->'duties') loop
      if not(pair.key=any(daily_keys)) or jsonb_typeof(pair.value)<>'string' then raise exception 'Invalid daily duty';end if;
      ref:=pair.value#>>'{}';
      if ref !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'Invalid daily Scout assignment';end if;
      previous_daily:=exists (
        select 1 from jsonb_array_elements(coalesce(old_row.plan->'daily_duties','[]'::jsonb)) as old_day(value)
        where lower(btrim(old_day.value->>'day'))=day_key and old_day.value->'duties'->>pair.key=ref
      ) or (
        not coalesce(old_row.plan ? 'daily_duties',false) and exists (
          select 1 from jsonb_array_elements(coalesce(old_row.plan->'meals','[]'::jsonb)) as old_meal_row(value)
          where lower(btrim(old_meal_row.value->>'day'))=day_key and old_meal_row.value->'duties'->>pair.key=ref
        )
      );
      if previous_daily and old_row.duty_names ? ref then member_name:=old_row.duty_names->>ref;
      else
        select mm.display_name into member_name from public.patrol_members pm join public.members mm on mm.unit_id=pm.unit_id and mm.id=pm.member_id
        where pm.unit_id=p_unit_id and pm.patrol_id=p_patrol_id and mm.active and mm.member_type='youth' and mm.id=ref::uuid;
        if not found then raise exception 'Select a Scout assigned to this patrol';end if;
      end if;
      names:=jsonb_set(names,array[ref],to_jsonb(coalesce(old_row.duty_names->>ref,member_name)),true);
    end loop;
  end loop;
  for s in select value from jsonb_array_elements(p_plan->'shoppers') loop
    if jsonb_typeof(s)='null' then idx:=idx+1;continue;end if;
    if jsonb_typeof(s)<>'string' then raise exception 'Invalid Shopper'; end if;
    ref:=s#>>'{}';
    if ref !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'Invalid Shopper'; end if;
    if ref=(old_row.plan->'shoppers'->>idx) and old_row.duty_names ? ref then member_name:=old_row.duty_names->>ref;
    else
      select mm.display_name into member_name from public.patrol_members pm join public.members mm on mm.unit_id=pm.unit_id and mm.id=pm.member_id
      where pm.unit_id=p_unit_id and pm.patrol_id=p_patrol_id and mm.active and mm.member_type='youth' and mm.id=ref::uuid;
      if not found then raise exception 'Select a Shopper assigned to this patrol'; end if;
    end if;
    names:=jsonb_set(names,array[ref],to_jsonb(coalesce(old_row.duty_names->>ref,member_name)),true);idx:=idx+1;
  end loop;
  for s in select value from jsonb_array_elements(p_plan->'shopping') loop
    if jsonb_typeof(s)<>'object' or not(s ?& array['item','quantity','purchased'])
      or (s-array['item','quantity','purchased'])<>'{}'::jsonb
      or jsonb_typeof(s->'item') is distinct from 'string'
      or jsonb_typeof(s->'quantity') is distinct from 'string'
      or jsonb_typeof(s->'purchased') is distinct from 'boolean'
      or char_length(btrim(s->>'item')) not between 1 and 160 or char_length(s->>'item')>160
      or char_length(s->>'quantity')>80 then raise exception 'Invalid shopping item'; end if;
  end loop;
  if p_plan_id is null then
    insert into public.toolbox_meal_plans(unit_id,patrol_id,patrol_name,event_key,event_title,event_start,event_end,plan,duty_names)
    values(p_unit_id,p_patrol_id,patrol_name_value,p_event_key,event->>'title',(event->>'starts_at')::timestamptz,(event->>'ends_at')::timestamptz,p_plan,names)
    returning * into result_row;
  else
    update public.toolbox_meal_plans set plan=p_plan,duty_names=names,version=version+1,updated_at=clock_timestamp()
      where unit_id=p_unit_id and id=p_plan_id returning * into result_row;
  end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'meal_plan.saved','meal_plan',result_row.id);
  return to_jsonb(result_row);
end $$;
 then
      select e into event from public.toolbox_google_calendar_events g cross join lateral jsonb_array_elements(g.events) e
       where g.unit_id=p_unit_id and g.enabled and e->>'event_key'=p_event_key
       and greatest((e->>'starts_at')::timestamptz,(e->>'ends_at')::timestamptz)>=now() limit 1;
    end if;
    if event is null then raise exception 'Select an upcoming calendar event'; end if;
  end if;

  if p_plan is null or jsonb_typeof(p_plan)<>'object' or octet_length(p_plan::text)>150000
    or not(p_plan ?& array['roster_required','meals','shoppers','shopping'])
    or (p_plan - array['roster_required','meals','daily_duties','shoppers','shopping','attending'])<>'{}'::jsonb
    or (p_plan ? 'daily_duties' and jsonb_typeof(p_plan->'daily_duties') is distinct from 'array')
    or jsonb_typeof(p_plan->'roster_required') is distinct from 'boolean'
    or jsonb_typeof(p_plan->'meals') is distinct from 'array'
    or jsonb_typeof(p_plan->'shoppers') is distinct from 'array'
    or jsonb_typeof(p_plan->'shopping') is distinct from 'array'
  then raise exception 'Invalid meal plan'; end if;
  -- Missing means an older client; preserve an existing count instead of erasing it.
  -- Explicit JSON null means the editor cleared the count or does not know it yet.
  if not (p_plan ? 'attending') and coalesce(old_row.plan ? 'attending',false) then
    p_plan:=jsonb_set(p_plan,array['attending'],old_row.plan->'attending',true);
  end if;
  if p_plan ? 'attending' and jsonb_typeof(p_plan->'attending') is distinct from 'null' then
    if jsonb_typeof(p_plan->'attending') is distinct from 'number' then
      raise exception 'Invalid attending count';
    end if;
    if (p_plan->>'attending')::numeric not between 0 and 500
      or trunc((p_plan->>'attending')::numeric)<>(p_plan->>'attending')::numeric then
      raise exception 'Invalid attending count';
    end if;
  end if;
  if jsonb_array_length(p_plan->'meals') not between 1 and 40
    or jsonb_array_length(p_plan->'shoppers')<>2
    or jsonb_array_length(p_plan->'shopping')>200 then raise exception 'Invalid meal plan size'; end if;
  -- Cached legacy clients cannot overwrite a converted roster or drop old daily assignments.
  if not (p_plan ? 'daily_duties') and (
    coalesce(old_row.plan ? 'daily_duties',false) or exists (
      select 1 from jsonb_array_elements(coalesce(old_row.plan->'meals','[]'::jsonb)) as legacy(value)
      where (legacy.value->'duties') ?| daily_keys
    )
  ) then raise exception 'Reload the Toolbox to use daily duties'; end if;
  if jsonb_array_length(coalesce(p_plan->'daily_duties','[]'::jsonb))>40 then raise exception 'Too many daily duty days'; end if;
  if p_plan->'shoppers'->>0 is not null and p_plan->'shoppers'->>0=p_plan->'shoppers'->>1
  then raise exception 'Choose two different Shoppers'; end if;

  for m in select value from jsonb_array_elements(p_plan->'meals') loop
    if jsonb_typeof(m)<>'object' or not(m ?& array['id','day','kind','menu','duties'])
      or (m-array['id','day','kind','menu','duties'])<>'{}'::jsonb
      or jsonb_typeof(m->'id') is distinct from 'string'
      or jsonb_typeof(m->'day') is distinct from 'string'
      or jsonb_typeof(m->'kind') is distinct from 'string'
      or jsonb_typeof(m->'menu') is distinct from 'string'
      or jsonb_typeof(m->'duties') is distinct from 'object'
      or (m->>'id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or (m->>'id')=any(meal_ids) or char_length(btrim(m->>'day')) not between 1 and 40
      or char_length(m->>'day')>40 or char_length(btrim(m->>'kind')) not between 1 and 40
      or char_length(m->>'kind')>40 or char_length(m->>'menu')>3000
    then raise exception 'Invalid meal'; end if;
    meal_ids:=array_append(meal_ids,m->>'id');
    select value into old_meal from jsonb_array_elements(coalesce(old_row.plan->'meals','[]'::jsonb)) where value->>'id'=m->>'id';
    for pair in select key,value from jsonb_each(m->'duties') loop
      if not(pair.key=any(allowed_duties)) or jsonb_typeof(pair.value)<>'string' then raise exception 'Invalid duty'; end if;
      ref:=pair.value#>>'{}';
      if ref !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'Invalid Scout assignment'; end if;
      old_value:=old_meal->'duties'->>pair.key;
      if ref=old_value and old_row.duty_names ? ref then member_name:=old_row.duty_names->>ref;
      else
        select mm.display_name into member_name from public.patrol_members pm join public.members mm on mm.unit_id=pm.unit_id and mm.id=pm.member_id
        where pm.unit_id=p_unit_id and pm.patrol_id=p_patrol_id and mm.active and mm.member_type='youth' and mm.id=ref::uuid;
        if not found then raise exception 'Select a Scout assigned to this patrol'; end if;
      end if;
      names:=jsonb_set(names,array[ref],to_jsonb(coalesce(old_row.duty_names->>ref,member_name)),true);
    end loop;
  end loop;
  -- Validate one assignment per duty per day, including existing legacy names
  -- only in the same day/duty slot. Day labels are independent of meal IDs.
  for day_row in select value from jsonb_array_elements(coalesce(p_plan->'daily_duties','[]'::jsonb)) loop
    if jsonb_typeof(day_row)<>'object'
      or not(day_row ?& array['day','duties'])
      or (day_row-array['day','duties'])<>'{}'::jsonb
      or jsonb_typeof(day_row->'day') is distinct from 'string'
      or jsonb_typeof(day_row->'duties') is distinct from 'object'
      or char_length(btrim(day_row->>'day')) not between 1 and 40
      or char_length(day_row->>'day')>40
    then raise exception 'Invalid daily duty day'; end if;
    day_key:=lower(btrim(day_row->>'day'));
    if day_key=any(day_keys) then raise exception 'Duplicate daily duty day';end if;
    day_keys:=array_append(day_keys,day_key);
    for pair in select key,value from jsonb_each(day_row->'duties') loop
      if not(pair.key=any(daily_keys)) or jsonb_typeof(pair.value)<>'string' then raise exception 'Invalid daily duty';end if;
      ref:=pair.value#>>'{}';
      if ref !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'Invalid daily Scout assignment';end if;
      previous_daily:=exists (
        select 1 from jsonb_array_elements(coalesce(old_row.plan->'daily_duties','[]'::jsonb)) as old_day(value)
        where lower(btrim(old_day.value->>'day'))=day_key and old_day.value->'duties'->>pair.key=ref
      ) or (
        not coalesce(old_row.plan ? 'daily_duties',false) and exists (
          select 1 from jsonb_array_elements(coalesce(old_row.plan->'meals','[]'::jsonb)) as old_meal_row(value)
          where lower(btrim(old_meal_row.value->>'day'))=day_key and old_meal_row.value->'duties'->>pair.key=ref
        )
      );
      if previous_daily and old_row.duty_names ? ref then member_name:=old_row.duty_names->>ref;
      else
        select mm.display_name into member_name from public.patrol_members pm join public.members mm on mm.unit_id=pm.unit_id and mm.id=pm.member_id
        where pm.unit_id=p_unit_id and pm.patrol_id=p_patrol_id and mm.active and mm.member_type='youth' and mm.id=ref::uuid;
        if not found then raise exception 'Select a Scout assigned to this patrol';end if;
      end if;
      names:=jsonb_set(names,array[ref],to_jsonb(coalesce(old_row.duty_names->>ref,member_name)),true);
    end loop;
  end loop;
  for s in select value from jsonb_array_elements(p_plan->'shoppers') loop
    if jsonb_typeof(s)='null' then idx:=idx+1;continue;end if;
    if jsonb_typeof(s)<>'string' then raise exception 'Invalid Shopper'; end if;
    ref:=s#>>'{}';
    if ref !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'Invalid Shopper'; end if;
    if ref=(old_row.plan->'shoppers'->>idx) and old_row.duty_names ? ref then member_name:=old_row.duty_names->>ref;
    else
      select mm.display_name into member_name from public.patrol_members pm join public.members mm on mm.unit_id=pm.unit_id and mm.id=pm.member_id
      where pm.unit_id=p_unit_id and pm.patrol_id=p_patrol_id and mm.active and mm.member_type='youth' and mm.id=ref::uuid;
      if not found then raise exception 'Select a Shopper assigned to this patrol'; end if;
    end if;
    names:=jsonb_set(names,array[ref],to_jsonb(coalesce(old_row.duty_names->>ref,member_name)),true);idx:=idx+1;
  end loop;
  for s in select value from jsonb_array_elements(p_plan->'shopping') loop
    if jsonb_typeof(s)<>'object' or not(s ?& array['item','quantity','purchased'])
      or (s-array['item','quantity','purchased'])<>'{}'::jsonb
      or jsonb_typeof(s->'item') is distinct from 'string'
      or jsonb_typeof(s->'quantity') is distinct from 'string'
      or jsonb_typeof(s->'purchased') is distinct from 'boolean'
      or char_length(btrim(s->>'item')) not between 1 and 160 or char_length(s->>'item')>160
      or char_length(s->>'quantity')>80 then raise exception 'Invalid shopping item'; end if;
  end loop;
  if p_plan_id is null then
    insert into public.toolbox_meal_plans(unit_id,patrol_id,patrol_name,event_key,event_title,event_start,event_end,plan,duty_names)
    values(p_unit_id,p_patrol_id,patrol_name_value,p_event_key,event->>'title',(event->>'starts_at')::timestamptz,(event->>'ends_at')::timestamptz,p_plan,names)
    returning * into result_row;
  else
    update public.toolbox_meal_plans set plan=p_plan,duty_names=names,version=version+1,updated_at=clock_timestamp()
      where unit_id=p_unit_id and id=p_plan_id returning * into result_row;
  end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'meal_plan.saved','meal_plan',result_row.id);
  return to_jsonb(result_row);
end $$;

commit;
