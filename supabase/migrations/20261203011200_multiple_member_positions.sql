-- 112: Multiple troop positions on the same active member record.
-- Preserve legacy scalar assignments as the first position; no account role changes.
-- Existing rows retain their assigned position without a data rewrite.
alter table public.toolbox_scout_responsibilities add column extra_position_codes text[] not null default array[]::text[];
alter table public.toolbox_scout_responsibilities add constraint scout_extra_position_codes_valid check(
  cardinality(extra_position_codes)<=14 and extra_position_codes <@ array['senior-patrol-leader','assistant-senior-patrol-leader','troop-guide','quartermaster','scribe','historian','librarian','chaplain-aide','instructor','den-chief','outdoor-ethics','webmaster','bugler','oa-representative','junior-assistant-scoutmaster']::text[]
  and array_position(extra_position_codes,null) is null
  and (cardinality(extra_position_codes)=0 or (position_code is not null and not(position_code=any(extra_position_codes))))
);
alter table public.toolbox_adult_positions add column extra_unit_positions text[] not null default array[]::text[];
alter table public.toolbox_adult_positions add constraint adult_extra_unit_positions_valid check(
  cardinality(extra_unit_positions)<=10 and extra_unit_positions <@ array['scoutmaster','assistant-scoutmaster','chartered-organization-representative','executive-officer','committee-chair','committee-member','new-member-coordinator','unit-chaplain','unit-religious-emblems-coordinator','unit-scouter-reserve','unit-college-scouter-reserve']::text[]
  and array_position(extra_unit_positions,null) is null
  and (cardinality(extra_unit_positions)=0 or (unit_position is not null and not(unit_position=any(extra_unit_positions))))
);

create or replace function toolbox_private.clear_inactive_scout_responsibility()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  update public.toolbox_scout_responsibilities
  set position_code=null,extra_position_codes=array[]::text[],version=version+1,updated_at=clock_timestamp()
  where unit_id=new.unit_id and member_id=new.id and position_code is not null;
  return new;
end;
$$;

create or replace function toolbox_private.clear_inactive_adult_positions()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.toolbox_adult_positions set unit_position=null,extra_unit_positions=array[]::text[],committee_positions=array[]::text[],version=version+1,updated_at=clock_timestamp()
 where unit_id=new.unit_id and member_id=new.id and (unit_position is not null or cardinality(committee_positions)>0);
 return new;
end;
$$;

create or replace function public.get_toolbox_scout_responsibility(p_unit_id uuid,p_member_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_member public.members%rowtype; v_admin boolean; v_result jsonb;
begin
  v_admin:=toolbox_private.has_staff_access(p_unit_id,true);
  select * into v_member from public.members
  where unit_id=p_unit_id and id=p_member_id and member_type='youth';
  if auth.uid() is null or not found or not (
    v_admin or (v_member.active and (toolbox_private.has_staff_access(p_unit_id,false)
       or toolbox_private.can_read_member(p_unit_id,p_member_id)))
  ) then raise exception 'Scout profile access required';end if;
  select jsonb_build_object('troop_position',case when v_member.active then sr.position_code else null end,
    'troop_positions',case when v_member.active then array_remove(array_prepend(sr.position_code,coalesce(sr.extra_position_codes,array[]::text[])),null) else array[]::text[] end,
    'version',coalesce(sr.version,0),'patrol_id',pm.patrol_id,'patrol_name',p.name,
    'patrol_active',coalesce(p.active,false),
    'patrol_position',case when v_member.active and p.active then pm.patrol_position else null end,
    'can_manage',v_admin and v_member.active)
  into v_result
  from public.members m
  left join public.toolbox_scout_responsibilities sr on sr.unit_id=m.unit_id and sr.member_id=m.id
  left join public.patrol_members pm on pm.unit_id=m.unit_id and pm.member_id=m.id
  left join public.patrols p on p.unit_id=pm.unit_id and p.id=pm.patrol_id
  where m.unit_id=p_unit_id and m.id=p_member_id;
  return v_result;
end;
$$;

create or replace function public.get_toolbox_adult_positions(p_unit_id uuid,p_member_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_member public.members%rowtype; v_admin boolean; v_result jsonb;
begin
 v_admin:=toolbox_private.has_staff_access(p_unit_id,true);
 select * into v_member from public.members where unit_id=p_unit_id and id=p_member_id and member_type='adult';
 if auth.uid() is null or not found or not (v_admin or (v_member.active and exists(
  select 1 from public.member_accounts ma join public.user_roles ur on ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id
  where ma.unit_id=p_unit_id and ma.member_id=p_member_id and ma.profile_id=auth.uid() and ur.role_code in ('admin','leader','parent')
 ))) then raise exception 'Adult profile access required';end if;
 select jsonb_build_object('unit_position',case when v_member.active then ap.unit_position else null end,
  'unit_positions',case when v_member.active then array_remove(array_prepend(ap.unit_position,coalesce(ap.extra_unit_positions,array[]::text[])),null) else array[]::text[] end,
  'committee_positions',case when v_member.active then coalesce(ap.committee_positions,array[]::text[]) else array[]::text[] end,
  'version',coalesce(ap.version,0),'can_manage',v_admin and v_member.active)
 into v_result from public.members m
 left join public.toolbox_adult_positions ap on ap.unit_id=m.unit_id and ap.member_id=m.id
 where m.unit_id=p_unit_id and m.id=p_member_id;
 return v_result;
end;
$$;

create or replace function public.save_toolbox_scout_responsibility(
  p_unit_id uuid,p_member_id uuid,p_expected_version integer,p_troop_position text,
  p_expected_patrol_id uuid,p_expected_patrol_position text,p_patrol_position text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_version integer; v_old_position text; v_patrol uuid; v_patrol_active boolean; v_old_patrol_position text;
begin
  perform toolbox_private.lock_family_lifecycle(p_unit_id);
  if exists(select 1 from public.toolbox_scout_responsibilities where unit_id=p_unit_id and member_id=p_member_id and cardinality(extra_position_codes)>0)
    then raise exception 'Multiple positions assigned; refresh Basecamp before saving';end if;
  if not exists(select 1 from public.members where unit_id=p_unit_id and id=p_member_id and member_type='youth' and active)
    then raise exception 'Active Scout required';end if;
  if p_troop_position is not null and p_troop_position not in ('senior-patrol-leader','assistant-senior-patrol-leader','troop-guide','quartermaster','scribe','historian','librarian','chaplain-aide','instructor','den-chief','outdoor-ethics','webmaster','bugler','oa-representative','junior-assistant-scoutmaster')
    then raise exception 'Invalid troop position';end if;
  if p_patrol_position is not null and p_patrol_position not in ('patrol-leader','assistant-patrol-leader')
    then raise exception 'Invalid patrol position';end if;
  select version,position_code into v_version,v_old_position from public.toolbox_scout_responsibilities
    where unit_id=p_unit_id and member_id=p_member_id;
  select pm.patrol_id,p.active,case when p.active then pm.patrol_position else null end
    into v_patrol,v_patrol_active,v_old_patrol_position
    from public.patrol_members pm join public.patrols p on p.unit_id=pm.unit_id and p.id=pm.patrol_id
    where pm.unit_id=p_unit_id and pm.member_id=p_member_id;
  if coalesce(v_version,0) is distinct from p_expected_version
    or v_patrol is distinct from p_expected_patrol_id
    or v_old_patrol_position is distinct from p_expected_patrol_position
    then raise exception 'Scout responsibility changed; refresh before saving';end if;
  if p_patrol_position is not null and not coalesce(v_patrol_active,false)
    then raise exception 'Assign an active patrol first';end if;
  if p_patrol_position is not null and exists(
    select 1 from public.patrol_members where unit_id=p_unit_id and patrol_id=v_patrol
      and member_id<>p_member_id and patrol_position=p_patrol_position)
    then raise exception 'Patrol position already assigned; use Patrol Roster to change leadership';end if;
  if v_old_position is distinct from p_troop_position or v_old_patrol_position is distinct from p_patrol_position then
    insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code)
      values(p_unit_id,p_member_id,p_troop_position)
      on conflict(unit_id,member_id) do update
      set position_code=excluded.position_code,version=public.toolbox_scout_responsibilities.version+1,updated_at=clock_timestamp();
    if v_old_patrol_position is distinct from p_patrol_position then
      update public.patrol_members set patrol_position=p_patrol_position
      where unit_id=p_unit_id and member_id=p_member_id and patrol_id=v_patrol;
    end if;
    insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
      values(p_unit_id,auth.uid(),'scout.responsibility_updated','member',p_member_id);
  end if;
  return public.get_toolbox_scout_responsibility(p_unit_id,p_member_id);
end;
$$;

create or replace function public.save_toolbox_scout_positions(
  p_unit_id uuid,p_member_id uuid,p_expected_version integer,p_troop_positions text[],
  p_expected_patrol_id uuid,p_expected_patrol_position text,p_patrol_position text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_version integer; v_old_position text; v_old_extra text[]; v_new_position text; v_new_extra text[]; v_codes text[]; v_patrol uuid; v_patrol_active boolean; v_old_patrol_position text;
begin
  perform toolbox_private.lock_family_lifecycle(p_unit_id);
  if not exists(select 1 from public.members where unit_id=p_unit_id and id=p_member_id and member_type='youth' and active)
    then raise exception 'Active Scout required';end if;
  if p_troop_positions is null or cardinality(p_troop_positions)>15 or coalesce(array_ndims(p_troop_positions),1)<>1
    or not(p_troop_positions <@ array['senior-patrol-leader','assistant-senior-patrol-leader','troop-guide','quartermaster','scribe','historian','librarian','chaplain-aide','instructor','den-chief','outdoor-ethics','webmaster','bugler','oa-representative','junior-assistant-scoutmaster']::text[])
    then raise exception 'Invalid troop positions';end if;
  select coalesce(array_agg(code order by case code when 'senior-patrol-leader' then 0 when 'assistant-senior-patrol-leader' then 1 else 2 end,code),array[]::text[])
    into v_codes from (select distinct code from unnest(p_troop_positions) as x(code)) canonical;
  if cardinality(v_codes)<>cardinality(p_troop_positions) or array_position(v_codes,null) is not null
    then raise exception 'Invalid troop positions';end if;
  v_new_position:=v_codes[1];
  v_new_extra:=coalesce(v_codes[2:cardinality(v_codes)],array[]::text[]);
  if p_patrol_position is not null and p_patrol_position not in ('patrol-leader','assistant-patrol-leader')
    then raise exception 'Invalid patrol position';end if;
  select version,position_code,extra_position_codes into v_version,v_old_position,v_old_extra from public.toolbox_scout_responsibilities
    where unit_id=p_unit_id and member_id=p_member_id;
  select pm.patrol_id,p.active,case when p.active then pm.patrol_position else null end
    into v_patrol,v_patrol_active,v_old_patrol_position
    from public.patrol_members pm join public.patrols p on p.unit_id=pm.unit_id and p.id=pm.patrol_id
    where pm.unit_id=p_unit_id and pm.member_id=p_member_id;
  if coalesce(v_version,0) is distinct from p_expected_version
    or v_patrol is distinct from p_expected_patrol_id
    or v_old_patrol_position is distinct from p_expected_patrol_position
    then raise exception 'Scout responsibility changed; refresh before saving';end if;
  if p_patrol_position is not null and not coalesce(v_patrol_active,false)
    then raise exception 'Assign an active patrol first';end if;
  if p_patrol_position is not null and exists(
    select 1 from public.patrol_members where unit_id=p_unit_id and patrol_id=v_patrol
      and member_id<>p_member_id and patrol_position=p_patrol_position)
    then raise exception 'Patrol position already assigned; use Patrol Roster to change leadership';end if;
  if v_old_position is distinct from v_new_position or coalesce(v_old_extra,array[]::text[]) is distinct from v_new_extra or v_old_patrol_position is distinct from p_patrol_position then
    insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code,extra_position_codes)
      values(p_unit_id,p_member_id,v_new_position,v_new_extra)
      on conflict(unit_id,member_id) do update
      set position_code=excluded.position_code,extra_position_codes=excluded.extra_position_codes,version=public.toolbox_scout_responsibilities.version+1,updated_at=clock_timestamp();
    if v_old_patrol_position is distinct from p_patrol_position then
      update public.patrol_members set patrol_position=p_patrol_position
      where unit_id=p_unit_id and member_id=p_member_id and patrol_id=v_patrol;
    end if;
    insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
      values(p_unit_id,auth.uid(),'scout.responsibility_updated','member',p_member_id);
  end if;
  return public.get_toolbox_scout_responsibility(p_unit_id,p_member_id);
end;
$$;

create or replace function public.save_toolbox_adult_positions(p_unit_id uuid,p_member_id uuid,p_expected_version integer,p_unit_position text,p_committee_positions text[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_old public.toolbox_adult_positions%rowtype; v_codes text[];
begin
 perform toolbox_private.lock_family_lifecycle(p_unit_id);
 if exists(select 1 from public.toolbox_adult_positions where unit_id=p_unit_id and member_id=p_member_id and cardinality(extra_unit_positions)>0)
 then raise exception 'Multiple positions assigned; refresh Basecamp before saving';end if;
 if not exists(select 1 from public.members where unit_id=p_unit_id and id=p_member_id and member_type='adult' and active)
 then raise exception 'Active adult required';end if;
 if p_unit_position is not null and p_unit_position not in ('scoutmaster','assistant-scoutmaster','chartered-organization-representative','executive-officer','committee-chair','committee-member','new-member-coordinator','unit-chaplain','unit-religious-emblems-coordinator','unit-scouter-reserve','unit-college-scouter-reserve')
 then raise exception 'Invalid adult troop position';end if;
 if p_committee_positions is null or cardinality(p_committee_positions)>15
 or not(p_committee_positions <@ array['secretary','treasurer','advancement','outdoor-activities','equipment','training','membership','fundraising','communications','merit-badge-coordinator','life-to-eagle','youth-protection','transportation','key-3-delegate','cor-delegate']::text[])
 then raise exception 'Invalid committee assignments';end if;
 select coalesce(array_agg(code order by code),array[]::text[]) into v_codes from (select distinct code from unnest(p_committee_positions) as x(code)) as canonical;
 if cardinality(v_codes)<>cardinality(p_committee_positions) or array_position(v_codes,null) is not null
 then raise exception 'Invalid committee assignments';end if;
 select * into v_old from public.toolbox_adult_positions where unit_id=p_unit_id and member_id=p_member_id;
 if coalesce(v_old.version,0) is distinct from p_expected_version then raise exception 'Adult positions changed; refresh before saving';end if;
 if v_old.unit_position is distinct from p_unit_position or coalesce(v_old.committee_positions,array[]::text[]) is distinct from v_codes then
  insert into public.toolbox_adult_positions(unit_id,member_id,unit_position,committee_positions)
  values(p_unit_id,p_member_id,p_unit_position,v_codes)
  on conflict(unit_id,member_id) do update set unit_position=excluded.unit_position,committee_positions=excluded.committee_positions,
   version=public.toolbox_adult_positions.version+1,updated_at=clock_timestamp();
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
  values(p_unit_id,auth.uid(),'adult.positions_updated','member',p_member_id);
 end if;
 return public.get_toolbox_adult_positions(p_unit_id,p_member_id);
end;
$$;

create or replace function public.save_toolbox_adult_position_list(p_unit_id uuid,p_member_id uuid,p_expected_version integer,p_unit_positions text[],p_committee_positions text[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_old public.toolbox_adult_positions%rowtype; v_codes text[]; v_unit_codes text[]; v_new_position text; v_new_extra text[];
begin
 perform toolbox_private.lock_family_lifecycle(p_unit_id);
 if not exists(select 1 from public.members where unit_id=p_unit_id and id=p_member_id and member_type='adult' and active)
 then raise exception 'Active adult required';end if;
 if p_unit_positions is null or cardinality(p_unit_positions)>11 or coalesce(array_ndims(p_unit_positions),1)<>1
 or not(p_unit_positions <@ array['scoutmaster','assistant-scoutmaster','chartered-organization-representative','executive-officer','committee-chair','committee-member','new-member-coordinator','unit-chaplain','unit-religious-emblems-coordinator','unit-scouter-reserve','unit-college-scouter-reserve']::text[])
 then raise exception 'Invalid adult troop positions';end if;
 select coalesce(array_agg(code order by code),array[]::text[]) into v_unit_codes
 from (select distinct code from unnest(p_unit_positions) as x(code)) canonical;
 if cardinality(v_unit_codes)<>cardinality(p_unit_positions) or array_position(v_unit_codes,null) is not null
 then raise exception 'Invalid adult troop positions';end if;
 v_new_position:=v_unit_codes[1];
 v_new_extra:=coalesce(v_unit_codes[2:cardinality(v_unit_codes)],array[]::text[]);
 if p_committee_positions is null or cardinality(p_committee_positions)>15
 or not(p_committee_positions <@ array['secretary','treasurer','advancement','outdoor-activities','equipment','training','membership','fundraising','communications','merit-badge-coordinator','life-to-eagle','youth-protection','transportation','key-3-delegate','cor-delegate']::text[])
 then raise exception 'Invalid committee assignments';end if;
 select coalesce(array_agg(code order by code),array[]::text[]) into v_codes from (select distinct code from unnest(p_committee_positions) as x(code)) as canonical;
 if cardinality(v_codes)<>cardinality(p_committee_positions) or array_position(v_codes,null) is not null
 then raise exception 'Invalid committee assignments';end if;
 select * into v_old from public.toolbox_adult_positions where unit_id=p_unit_id and member_id=p_member_id;
 if coalesce(v_old.version,0) is distinct from p_expected_version then raise exception 'Adult positions changed; refresh before saving';end if;
 if v_old.unit_position is distinct from v_new_position or coalesce(v_old.extra_unit_positions,array[]::text[]) is distinct from v_new_extra or coalesce(v_old.committee_positions,array[]::text[]) is distinct from v_codes then
  insert into public.toolbox_adult_positions(unit_id,member_id,unit_position,extra_unit_positions,committee_positions)
  values(p_unit_id,p_member_id,v_new_position,v_new_extra,v_codes)
  on conflict(unit_id,member_id) do update set unit_position=excluded.unit_position,extra_unit_positions=excluded.extra_unit_positions,committee_positions=excluded.committee_positions,
   version=public.toolbox_adult_positions.version+1,updated_at=clock_timestamp();
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
  values(p_unit_id,auth.uid(),'adult.positions_updated','member',p_member_id);
 end if;
 return public.get_toolbox_adult_positions(p_unit_id,p_member_id);
end;
$$;

create or replace function public.get_toolbox_patrol_roster_positions(p_unit_id uuid,p_patrol_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare p public.patrols%rowtype; result jsonb; manage boolean;
begin
  if not toolbox_private.can_read_meal_patrol(p_unit_id,p_patrol_id) then raise exception 'Patrol roster access required'; end if;
  select * into p from public.patrols where unit_id=p_unit_id and id=p_patrol_id;
  if not found then raise exception 'Patrol roster access required'; end if;
  manage:=p.active and toolbox_private.has_staff_access(p_unit_id,true);
  select coalesce(jsonb_agg(jsonb_build_object(
    'member_id',case when manage then m.id else null end,
    'display_name',m.display_name,
    'position',pm.patrol_position,
    'troop_position',sr.position_code,
    'troop_positions',array_remove(array_prepend(sr.position_code,coalesce(sr.extra_position_codes,array[]::text[])),null)
  ) order by case pm.patrol_position when 'patrol-leader' then 0 when 'assistant-patrol-leader' then 1 else 2 end,lower(m.display_name),m.id),'[]'::jsonb)
  into result
  from public.patrol_members pm join public.members m on m.unit_id=pm.unit_id and m.id=pm.member_id
  left join public.toolbox_scout_responsibilities sr on sr.unit_id=m.unit_id and sr.member_id=m.id
  where pm.unit_id=p_unit_id and pm.patrol_id=p_patrol_id and m.active and m.member_type='youth';
  return jsonb_build_object('patrol_id',p.id,'name',p.name,'active',p.active,'can_manage',manage,'members',result);
end;
$$;

create or replace function toolbox_private.leadership_report_assignments(p_unit_id uuid)
returns table(owner_member_id uuid,owner_name text,position_code text,patrol_id uuid,patrol_name text)
language sql stable security definer set search_path='' as $$
  select m.id,m.display_name,assigned.code,null::uuid,null::text
  from public.toolbox_scout_responsibilities sr
  join public.members m on m.unit_id=sr.unit_id and m.id=sr.member_id
  cross join lateral unnest(array_remove(array_prepend(sr.position_code,sr.extra_position_codes),null)) assigned(code)
  where sr.unit_id=p_unit_id and m.active and m.member_type='youth'
  union all
  select m.id,m.display_name,pm.patrol_position,p.id,p.name
  from public.patrol_members pm
  join public.members m on m.unit_id=pm.unit_id and m.id=pm.member_id
  join public.patrols p on p.unit_id=pm.unit_id and p.id=pm.patrol_id and p.active
  where pm.unit_id=p_unit_id and m.active and m.member_type='youth'
    and pm.patrol_position in ('patrol-leader','assistant-patrol-leader')

$$;

create or replace function toolbox_private.leadership_report_actor(p_unit_id uuid)
returns table(member_id uuid,member_name text,supervisor boolean)
language sql stable security definer set search_path='' as $$
  select m.id,m.display_name,
    ((m.member_type='adult' and exists(select 1 from public.user_roles ur where ur.profile_id=ma.profile_id and ur.unit_id=ma.unit_id and ur.role_code in ('leader','admin'))) or
      (m.member_type='youth' and (
        exists(select 1 from public.toolbox_scout_responsibilities sr
          where sr.unit_id=m.unit_id and sr.member_id=m.id and array_prepend(sr.position_code,sr.extra_position_codes) && array['senior-patrol-leader','assistant-senior-patrol-leader']::text[])
      )))
  from public.member_accounts ma
  join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id and m.active
  join public.units u on u.id=ma.unit_id and u.slug='troop-120'
  where ma.profile_id=(select auth.uid()) and ma.unit_id=p_unit_id
    and exists(select 1 from public.user_roles ur where ur.profile_id=ma.profile_id and ur.unit_id=ma.unit_id
      and ((m.member_type='adult' and ur.role_code in ('leader','admin','parent'))
        or (m.member_type='youth' and ur.role_code='scout')));
$$;

create or replace function public.can_manage_toolbox_announcements(p_unit_id uuid)
returns boolean language sql stable security definer set search_path=''
as $$
 select auth.uid() is not null
   and exists(select 1 from public.units u where u.id=p_unit_id and u.slug='troop-120')
   and (
     coalesce(toolbox_private.has_staff_access(p_unit_id,true),false)
     or exists(
       select 1
       from public.member_accounts ma
       join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id
         and m.active and m.member_type='youth'
       join public.toolbox_scout_responsibilities sr on sr.unit_id=m.unit_id and sr.member_id=m.id
       where ma.profile_id=(select auth.uid()) and ma.unit_id=p_unit_id
         and array_prepend(sr.position_code,sr.extra_position_codes) && array['senior-patrol-leader','assistant-senior-patrol-leader']::text[]
         and exists(select 1 from public.user_roles ur where ur.profile_id=ma.profile_id
           and ur.unit_id=ma.unit_id and ur.role_code='scout')
     )
   );
$$;

revoke all on function public.save_toolbox_scout_positions(uuid,uuid,integer,text[],uuid,text,text),public.save_toolbox_adult_position_list(uuid,uuid,integer,text[],text[]) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_scout_positions(uuid,uuid,integer,text[],uuid,text,text),public.save_toolbox_adult_position_list(uuid,uuid,integer,text[],text[]) to authenticated;
