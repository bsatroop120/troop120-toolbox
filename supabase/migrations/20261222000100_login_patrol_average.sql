-- Patrol login averages reuse existing session history and the current Scout patrol roster.
create function toolbox_private.read_login_patrol_leaderboard(p_unit_id uuid,p_period text,p_day date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); sid uuid; today date:=(statement_timestamp() at time zone 'America/New_York')::date;
 first_day date;last_day date;tracking date;out_rows jsonb;mine jsonb;
begin
 if not toolbox_private.login_race_member(p_unit_id,actor,false) then
  raise exception 'Active unit membership required' using errcode='42501';end if;
 sid:=nullif(auth.jwt()->>'session_id','')::uuid;
 if not exists(select 1 from auth.sessions s where s.id=sid and s.user_id=actor) then
  raise exception 'Valid session required' using errcode='42501';end if;
 if p_period='month' and (p_day is null or p_day<=today) then
  first_day:=date_trunc('month',coalesce(p_day,today)::timestamp)::date;
  last_day:=(first_day+interval '1 month - 1 day')::date;
  if p_day is not null then last_day:=least(last_day,today);end if;
 elsif p_period='since' and p_day is not null and p_day<=today then first_day:=p_day;last_day:=today;
 else raise exception 'Invalid login leaderboard period' using errcode='22023';end if;
 select (tracking_started_at at time zone 'America/New_York')::date into tracking
 from toolbox_private.login_race_settings where singleton;
 with eligible as (
  select distinct p.id as patrol_id,p.name as patrol_name,m.id as member_id
  from public.patrols p
  join public.patrol_members pm on pm.unit_id=p.unit_id and pm.patrol_id=p.id
  join public.members m on m.unit_id=pm.unit_id and m.id=pm.member_id
  where p.unit_id=p_unit_id and p.active and m.active and m.member_type='youth'
 ), member_counts as (
  select e.patrol_id,e.patrol_name,e.member_id,
   count(distinct l.session_id)::numeric as n,
   exists(select 1 from public.member_accounts own join public.user_roles role
    on role.unit_id=own.unit_id and role.profile_id=own.profile_id and role.role_code='scout'
    where own.unit_id=p_unit_id and own.member_id=e.member_id and own.profile_id=actor) as is_self
  from eligible e
  left join public.member_accounts a on a.unit_id=p_unit_id and a.member_id=e.member_id
  left join public.user_roles r on r.unit_id=a.unit_id and r.profile_id=a.profile_id and r.role_code='scout'
  left join toolbox_private.login_race_events l on l.unit_id=p_unit_id and l.profile_id=a.profile_id
   and l.snapshot_member_type='youth'
   and l.signed_in_at>=first_day::timestamp at time zone 'America/New_York'
   and l.signed_in_at<(last_day+1)::timestamp at time zone 'America/New_York'
  where r.profile_id is not null or a.profile_id is null
  group by e.patrol_id,e.patrol_name,e.member_id
 ), scores as (
  select patrol_id as id,patrol_name as name,round(avg(n),1) as score,bool_or(is_self) as is_self
  from member_counts group by patrol_id,patrol_name
 ), ranked as (
  select *,rank() over(order by score desc) as pos from scores
 )
 select coalesce(jsonb_agg(jsonb_build_object('name',name,'count',score,'rank',pos,'self',is_self) order by pos,name,id),'[]'::jsonb),
  (jsonb_agg(jsonb_build_object('count',score,'rank',pos) order by id) filter(where is_self))->0
 into out_rows,mine from ranked;
 return jsonb_build_object('rows',out_rows,'mine',mine,'start',first_day,'end',last_day,'today',today,
  'tracking_start',tracking,'group','patrols','metric','logins',
  'unattributed_events',(select count(*) from toolbox_private.login_race_events l where l.unit_id=p_unit_id
   and l.snapshot_label is null
   and l.signed_in_at>=first_day::timestamp at time zone 'America/New_York'
   and l.signed_in_at<(last_day+1)::timestamp at time zone 'America/New_York'));
end;$$;
revoke all on function toolbox_private.read_login_patrol_leaderboard(uuid,text,date) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.read_login_patrol_leaderboard(uuid,text,date) to authenticated;
create function public.get_toolbox_login_patrol_leaderboard(p_unit_id uuid,p_period text,p_day date)
returns jsonb language sql stable security invoker set search_path='' as $$
 select toolbox_private.read_login_patrol_leaderboard(p_unit_id,p_period,p_day);
$$;
revoke all on function public.get_toolbox_login_patrol_leaderboard(uuid,text,date) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_login_patrol_leaderboard(uuid,text,date) to authenticated;
