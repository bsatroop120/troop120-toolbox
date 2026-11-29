-- 024: Central patrol administration and adult-admin meal planning preview.
-- Existing patrol tables and Scout account gate are preserved. No peer access is granted.
begin;
create function public.save_toolbox_patrol(p_unit_id uuid,p_patrol_id uuid,p_name text,p_active boolean)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_id uuid; v_name text:=btrim(p_name);
begin
  perform toolbox_private.lock_family_lifecycle(p_unit_id);
  if v_name is null or char_length(v_name) not between 1 and 100 or v_name ~ '[[:cntrl:]]' or p_active is null
  then raise exception 'Invalid patrol'; end if;
  if p_patrol_id is null then
    insert into public.patrols(unit_id,name,active) values(p_unit_id,v_name,p_active) returning id into v_id;
  else
    update public.patrols set name=v_name,active=p_active where unit_id=p_unit_id and id=p_patrol_id returning id into v_id;
    if not found then raise exception 'Patrol unavailable'; end if;
  end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),case when p_patrol_id is null then 'patrol.created' else 'patrol.updated' end,'patrol',v_id);
  return v_id;
end $$;
create function public.assign_toolbox_patrol(p_unit_id uuid,p_member_id uuid,p_patrol_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
begin
  perform toolbox_private.lock_family_lifecycle(p_unit_id);
  if not exists(select 1 from public.members where unit_id=p_unit_id and id=p_member_id and member_type='youth' and active)
  then raise exception 'Active Scout required'; end if;
  if p_patrol_id is null then
    delete from public.patrol_members where unit_id=p_unit_id and member_id=p_member_id;
  else
    if not exists(select 1 from public.patrols where unit_id=p_unit_id and id=p_patrol_id and active)
    then raise exception 'Active patrol required'; end if;
    insert into public.patrol_members(unit_id,member_id,patrol_id)
    values(p_unit_id,p_member_id,p_patrol_id)
    on conflict(unit_id,member_id) do update set patrol_id=excluded.patrol_id,assigned_at=clock_timestamp();
  end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'patrol.assignment_updated','member',p_member_id);
end $$;
revoke all on function public.save_toolbox_patrol(uuid,uuid,text,boolean),public.assign_toolbox_patrol(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.save_toolbox_patrol(uuid,uuid,text,boolean),public.assign_toolbox_patrol(uuid,uuid,uuid) to authenticated;

create table public.toolbox_meal_plans(
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null,
  patrol_id uuid not null,
  patrol_name text not null,
  event_key text not null check(char_length(event_key) between 1 and 1000),
  event_title text not null,
  event_start timestamptz not null,
  event_end timestamptz not null,
  plan jsonb not null check(jsonb_typeof(plan)='object' and octet_length(plan::text)<=150000),
  duty_names jsonb not null default '{}'::jsonb check(jsonb_typeof(duty_names)='object'),
  version integer not null default 1 check(version>0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key(unit_id,patrol_id) references public.patrols(unit_id,id) on delete restrict,
  unique(unit_id,patrol_id,event_key)
);
alter table public.toolbox_meal_plans enable row level security;
revoke all on public.toolbox_meal_plans from public,anon,authenticated;
grant select on public.toolbox_meal_plans to authenticated;
create policy meal_plan_read_admin on public.toolbox_meal_plans for select to authenticated
  using(toolbox_private.has_staff_access(unit_id,true));

-- Event metadata comes from the synced snapshot; optimistic version prevents overwrites.
create function public.save_toolbox_meal_plan(p_unit_id uuid,p_plan_id uuid,p_expected_version integer,p_patrol_id uuid,p_event_key text,p_plan jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  old_row public.toolbox_meal_plans%rowtype; result_row public.toolbox_meal_plans%rowtype;
  event jsonb; patrol_name_value text; m jsonb; s jsonb; pair record; ref text;
  names jsonb:='{}'::jsonb; member_name text; old_meal jsonb; old_value text;
  meal_ids text[]:=array[]::text[]; idx integer:=0;
  allowed_duties text[]:=array['head-cook','assistant-cook','head-cleanup','assistant-cleanup','fire-water','site-cleanup','tool-yard'];
begin
  perform toolbox_private.lock_family_lifecycle(p_unit_id);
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
    if not found then raise exception 'Select an upcoming BAND event'; end if;
  end if;

  if p_plan is null or jsonb_typeof(p_plan)<>'object' or octet_length(p_plan::text)>150000
    or not(p_plan ?& array['roster_required','meals','shoppers','shopping'])
    or (p_plan - array['roster_required','meals','shoppers','shopping'])<>'{}'::jsonb
    or jsonb_typeof(p_plan->'roster_required') is distinct from 'boolean'
    or jsonb_typeof(p_plan->'meals') is distinct from 'array'
    or jsonb_typeof(p_plan->'shoppers') is distinct from 'array'
    or jsonb_typeof(p_plan->'shopping') is distinct from 'array'
  then raise exception 'Invalid meal plan'; end if;
  if jsonb_array_length(p_plan->'meals') not between 1 and 40
    or jsonb_array_length(p_plan->'shoppers')<>2
    or jsonb_array_length(p_plan->'shopping')>200 then raise exception 'Invalid meal plan size'; end if;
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
revoke all on function public.save_toolbox_meal_plan(uuid,uuid,integer,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.save_toolbox_meal_plan(uuid,uuid,integer,uuid,text,jsonb) to authenticated;
commit;

select (select relrowsecurity from pg_class where oid='public.toolbox_meal_plans'::regclass) as meal_plan_rls,
has_table_privilege('anon','public.toolbox_meal_plans','SELECT') as anon_read,
has_table_privilege('authenticated','public.toolbox_meal_plans','INSERT,UPDATE,DELETE,TRUNCATE') as direct_write,
has_function_privilege('anon','public.save_toolbox_meal_plan(uuid,uuid,integer,uuid,text,jsonb)','EXECUTE') as anon_save,
has_function_privilege('authenticated','public.save_toolbox_meal_plan(uuid,uuid,integer,uuid,text,jsonb)','EXECUTE') as authenticated_save_rpc;
