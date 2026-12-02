-- 106: Existing per-source checkbox controls whole-calendar display, not just RSVP setup.
-- The existing private settings and saved values are retained. Source sync is independent.
begin;
create function public.get_toolbox_calendar_visibility(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 return jsonb_build_object('band',toolbox_private.rsvp_setup_visible(p_unit_id,'band'),'google',toolbox_private.rsvp_setup_visible(p_unit_id,'google'),'scoutbook',toolbox_private.rsvp_setup_visible(p_unit_id,'scoutbook'));
end;$$;
revoke all on function public.get_toolbox_calendar_visibility(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_calendar_visibility(uuid) to authenticated;
create or replace function public.list_toolbox_rsvp_events(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; staff boolean;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 staff:=toolbox_private.has_staff_access(p_unit_id,false);
 with mapped as (
  select g.event_key,array_agg(distinct a.event_id) filter(where a.event_id is not null) as ids
  from toolbox_private.rsvp_groups(p_unit_id) g left join toolbox_private.rsvp_aliases a on a.unit_id=p_unit_id and a.event_key=any(g.keys) group by g.event_key
 ), counts as (
  select r.event_id,count(*) filter(where r.status='going') as going
  from toolbox_private.rsvp_responses r join public.members m on m.unit_id=r.unit_id and m.id=r.member_id and m.active
  where r.unit_id=p_unit_id group by r.event_id
 )
 select coalesce(jsonb_agg(jsonb_build_object('key',m.event_key,'enabled',coalesce(e.enabled,false),'going',coalesce(c.going,0),'conflict',coalesce(cardinality(m.ids),0)>1)),'[]'::jsonb) into result
 from mapped m left join toolbox_private.rsvp_events e on e.unit_id=p_unit_id and e.id=m.ids[1] and cardinality(m.ids)=1 left join counts c on c.event_id=e.id
 where toolbox_private.rsvp_setup_visible(p_unit_id,split_part(m.event_key,':',1)) and (staff or e.enabled or cardinality(m.ids)>1);
 return jsonb_build_object('can_manage',staff,'events',result);
end;$$;
create or replace function public.configure_toolbox_rsvp(p_unit_id uuid,p_event_key text,p_enabled boolean,p_deadline_date date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; g record;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) or not toolbox_private.has_staff_access(p_unit_id,false) then raise exception 'Adult leadership access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) or not toolbox_private.has_staff_access(p_unit_id,false) then raise exception 'Adult leadership access required';end if;
 if p_enabled is null then raise exception 'Invalid RSVP settings';end if;
 select * into g from toolbox_private.rsvp_groups(p_unit_id) where event_key=p_event_key;
 if not found then raise exception 'Calendar event unavailable';end if;
 if p_deadline_date is not null and (p_deadline_date<date '2000-01-01' or p_deadline_date>(g.ends_at at time zone 'America/New_York')::date) then raise exception 'RSVP deadline must be on or before the event ends';end if;
 if not toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)) then raise exception 'Calendar is hidden';end if;
 rid:=toolbox_private.rsvp_resolve(p_unit_id,p_event_key,true);
 update toolbox_private.rsvp_events set enabled=p_enabled,deadline_date=p_deadline_date,title=g.title,starts_at=g.starts_at,ends_at=g.ends_at where unit_id=p_unit_id and id=rid;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'rsvp.configured','rsvp_event',rid);
 return public.get_toolbox_rsvp(p_unit_id,p_event_key);
end;$$;
create or replace function public.get_toolbox_rsvp(p_unit_id uuid,p_event_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; ev toolbox_private.rsvp_events%rowtype; g record; staff boolean; accepting boolean; roster jsonb;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 staff:=toolbox_private.has_staff_access(p_unit_id,false);
 if not toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)) then raise exception 'Calendar is hidden';end if;
 rid:=toolbox_private.rsvp_resolve(p_unit_id,p_event_key,false);
 select * into g from toolbox_private.rsvp_groups(p_unit_id) where event_key=p_event_key;
 select * into ev from toolbox_private.rsvp_events where unit_id=p_unit_id and id=rid;
 accepting:=coalesce(ev.enabled,false) and (ev.deadline_date is null or (now() at time zone 'America/New_York')::date<=ev.deadline_date);
 if not coalesce(ev.enabled,false) and not staff then
  return jsonb_build_object('enabled',false,'can_manage',false,'accepting',false,'roster','[]'::jsonb);
 end if;
 with members as (
  select m.id,m.display_name,m.member_type,
   case when m.member_type='youth' then 'Scout'
    when exists(select 1 from public.member_accounts ma join public.user_roles ur on ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id where ma.unit_id=m.unit_id and ma.member_id=m.id and ur.role_code in ('leader','admin'))
    or exists(select 1 from public.toolbox_adult_positions ap where ap.unit_id=m.unit_id and ap.member_id=m.id and (ap.unit_position is not null or cardinality(ap.committee_positions)>0)) then 'Adult Leader' else 'Parent / Adult' end as kind,
   toolbox_private.rsvp_personal(p_unit_id,m.id) as personal,
   exists(select 1 from public.member_accounts ma where ma.unit_id=m.unit_id and ma.member_id=m.id and ma.profile_id=auth.uid()) as is_self,
   r.status,coalesce(r.version,0) as version
  from public.members m left join toolbox_private.rsvp_responses r on r.unit_id=m.unit_id and r.member_id=m.id and r.event_id=rid
  where m.unit_id=p_unit_id and m.active
 )
 select coalesce(jsonb_agg(jsonb_build_object('member_id',case when staff or personal then id else null end,'name',display_name,'kind',kind,'personal',personal,'self',is_self,'status',status,'version',version,'editable',coalesce(ev.enabled,false) and (staff or (personal and accepting))) order by lower(display_name),id),'[]'::jsonb) into roster from members;
 return jsonb_build_object('enabled',coalesce(ev.enabled,false),'can_manage',staff,'accepting',accepting,'deadline_date',ev.deadline_date,'roster',roster);
end;$$;
create or replace function public.save_toolbox_rsvp(p_unit_id uuid,p_event_key text,p_member_id uuid,p_status text,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; ev toolbox_private.rsvp_events%rowtype; staff boolean; old_version integer;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 staff:=toolbox_private.has_staff_access(p_unit_id,false);
 if p_status is null or p_status not in ('going','not-going') or p_expected_version is null or p_expected_version<0 then raise exception 'Invalid RSVP response';end if;
 if not exists(select 1 from public.members where unit_id=p_unit_id and id=p_member_id and active)
 or not (staff or toolbox_private.rsvp_personal(p_unit_id,p_member_id)) then raise exception 'You cannot RSVP for this member';end if;
 if not toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)) then raise exception 'Calendar is hidden';end if;
 rid:=toolbox_private.rsvp_resolve(p_unit_id,p_event_key,false);
 select * into ev from toolbox_private.rsvp_events where unit_id=p_unit_id and id=rid;
 if not coalesce(ev.enabled,false) then raise exception 'RSVP is not enabled';end if;
 if not staff and ev.deadline_date is not null and (now() at time zone 'America/New_York')::date>ev.deadline_date then raise exception 'RSVP deadline has passed';end if;
 select version into old_version from toolbox_private.rsvp_responses where unit_id=p_unit_id and event_id=rid and member_id=p_member_id;
 if coalesce(old_version,0)<>p_expected_version then raise exception 'Response changed; refresh before saving';end if;
 insert into toolbox_private.rsvp_responses(unit_id,event_id,member_id,status,actor_id) values(p_unit_id,rid,p_member_id,p_status,auth.uid())
 on conflict(unit_id,event_id,member_id) do update set status=excluded.status,actor_id=excluded.actor_id,version=rsvp_responses.version+1,updated_at=clock_timestamp();
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'rsvp.responded','rsvp_event',rid);
 return public.get_toolbox_rsvp(p_unit_id,p_event_key);
end;$$;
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
      where b.unit_id=p_unit_id and toolbox_private.rsvp_setup_visible(p_unit_id,'band') and coalesce(nullif(e->>'event_url',''),(e->>'starts_at')||'|'||(e->>'title'))=p_event_key
      and greatest((e->>'starts_at')::timestamptz,(e->>'ends_at')::timestamptz)>=now() limit 1;
    if not found and p_event_key ~ '^google:[a-f0-9]{64}$' then
      select e into event from public.toolbox_google_calendar_events g cross join lateral jsonb_array_elements(g.events) e
       where g.unit_id=p_unit_id and g.enabled and toolbox_private.rsvp_setup_visible(p_unit_id,'google') and e->>'event_key'=p_event_key
       and greatest((e->>'starts_at')::timestamptz,(e->>'ends_at')::timestamptz)>=now() limit 1;
    end if;
    if event is null and p_event_key ~ '^scoutbook:[a-f0-9]{64}$' then
      select e into event from public.toolbox_scoutbook_calendar_events g cross join lateral jsonb_array_elements(g.events) e
       where g.unit_id=p_unit_id and g.enabled and toolbox_private.rsvp_setup_visible(p_unit_id,'scoutbook') and e->>'event_key'=p_event_key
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
