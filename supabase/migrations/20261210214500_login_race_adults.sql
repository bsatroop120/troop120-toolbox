-- Extend the private Login Race to verified adult troop participants, without
-- changing the existing Scout-only API or sharing raw authentication records.
begin;
alter table toolbox_private.login_race_settings add column adult_tracking_started_at timestamptz not null default statement_timestamp();

-- Seed only real retained sessions after the account's current membership and
-- eligible role were linked. Earlier history is explicitly incomplete.
insert into toolbox_private.login_race_events(unit_id,profile_id,session_id,signed_in_at)
select a.unit_id,a.profile_id,s.id,s.created_at
from auth.sessions s
join public.member_accounts a on a.profile_id=s.user_id
join public.members m on m.unit_id=a.unit_id and m.id=a.member_id
join public.user_roles r on r.unit_id=a.unit_id and r.profile_id=a.profile_id
cross join toolbox_private.login_race_settings cfg
where cfg.singleton and m.active and m.member_type='adult'
  and r.role_code in ('admin','unit_admin','leader','parent')
  and not toolbox_private.is_system_profile(a.unit_id,a.profile_id)
  and s.created_at>=greatest(a.linked_at,r.assigned_at)
  and s.created_at<cfg.adult_tracking_started_at
on conflict do nothing;

create or replace function toolbox_private.record_login_race(p_unit_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); sid uuid; started timestamptz; tracking timestamptz;
begin
 if not toolbox_private.login_race_member(p_unit_id,actor,false)
   or toolbox_private.is_system_profile(p_unit_id,actor) then return false;end if;
 sid:=nullif(auth.jwt()->>'session_id','')::uuid;
 select s.created_at into started from auth.sessions s where s.id=sid and s.user_id=actor;
 if not found or started is null then return false;end if;
 select case when m.member_type='youth' then cfg.tracking_started_at else cfg.adult_tracking_started_at end
 into tracking
 from public.member_accounts a join public.members m on m.unit_id=a.unit_id and m.id=a.member_id
 join public.user_roles r on r.unit_id=a.unit_id and r.profile_id=a.profile_id
 cross join toolbox_private.login_race_settings cfg
 where a.unit_id=p_unit_id and a.profile_id=actor and m.active and cfg.singleton
 and ((m.member_type='youth' and r.role_code='scout') or (m.member_type='adult' and r.role_code in ('admin','unit_admin','leader','parent')))
 and started>=greatest(a.linked_at,r.assigned_at)
 limit 1;
 if not found or started<tracking then return false;end if;
 insert into toolbox_private.login_race_events(unit_id,profile_id,session_id,signed_in_at)
 values(p_unit_id,actor,sid,started) on conflict do nothing;
 return true;
end;$$;
create function toolbox_private.read_login_race_v2(p_unit_id uuid,p_period text,p_day date,p_include_adults boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); sid uuid; today date:=(statement_timestamp() at time zone 'America/New_York')::date;
 first_day date; last_day date; tracking date; out_rows jsonb; mine jsonb;
begin
 if not toolbox_private.login_race_member(p_unit_id,actor,false) then raise exception 'Active unit membership required' using errcode='42501';end if;
 sid:=nullif(auth.jwt()->>'session_id','')::uuid;
 if not exists(select 1 from auth.sessions s where s.id=sid and s.user_id=actor) then raise exception 'Valid session required' using errcode='42501';end if;
 if p_period='week' then first_day:=date_trunc('week',today::timestamp)::date;last_day:=first_day+6;
 elsif p_period='month' then first_day:=date_trunc('month',today::timestamp)::date;last_day:=(first_day+interval '1 month - 1 day')::date;
 elsif p_period='day' and p_day is not null and p_day<=today then first_day:=p_day;last_day:=p_day;
 else raise exception 'Invalid race period' using errcode='22023';end if;
 select ((case when p_include_adults then greatest(tracking_started_at,adult_tracking_started_at) else tracking_started_at end) at time zone 'America/New_York')::date into tracking from toolbox_private.login_race_settings where singleton;
 with eligible as (
  select distinct a.profile_id,m.display_name,m.member_type from public.member_accounts a
  join public.members m on m.unit_id=a.unit_id and m.id=a.member_id
  join public.user_roles r on r.unit_id=a.unit_id and r.profile_id=a.profile_id
  where a.unit_id=p_unit_id and m.active and not toolbox_private.is_system_profile(a.unit_id,a.profile_id)
    and ((m.member_type='youth' and r.role_code='scout') or
      (coalesce(p_include_adults,false) and m.member_type='adult' and r.role_code in ('admin','unit_admin','leader','parent')))
 ), counted as (
  select e.profile_id,e.display_name,e.member_type,count(l.session_id)::int as n
  from eligible e left join toolbox_private.login_race_events l
   on l.unit_id=p_unit_id and l.profile_id=e.profile_id
   and l.signed_in_at>=first_day::timestamp at time zone 'America/New_York'
   and l.signed_in_at<(last_day+1)::timestamp at time zone 'America/New_York'
  group by e.profile_id,e.display_name,e.member_type
 ), ranked as (
  select *,case when n>0 then rank() over(order by n desc) else null end as pos from counted
 ), shown as (
  select *,split_part(trim(display_name),' ',1)||
   case when position(' ' in trim(display_name))>0 then ' '||left(regexp_replace(trim(display_name),'^.*[[:space:]]+',''),1)||'.' else '' end as label
  from ranked
 )
 select coalesce(jsonb_agg(jsonb_build_object('name',label,'count',n,'rank',pos,'self',profile_id=actor,'member_type',member_type) order by pos,label,profile_id) filter(where n>0),'[]'::jsonb),
   (jsonb_agg(jsonb_build_object('count',n,'rank',pos)) filter(where profile_id=actor))->0
 into out_rows,mine from shown;
 return jsonb_build_object('rows',out_rows,'mine',mine,'start',first_day,'end',last_day,'today',today,'tracking_start',tracking,'include_adults',coalesce(p_include_adults,false));
end;$$;

revoke all on function toolbox_private.read_login_race_v2(uuid,text,date,boolean) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.read_login_race_v2(uuid,text,date,boolean) to authenticated;
create function public.get_toolbox_login_race_v2(p_unit_id uuid,p_period text,p_day date default null,p_include_adults boolean default false)
returns jsonb language sql stable security invoker set search_path='' as $$
 select toolbox_private.read_login_race_v2(p_unit_id,p_period,p_day,p_include_adults);
$$;
revoke all on function public.get_toolbox_login_race_v2(uuid,text,date,boolean) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_login_race_v2(uuid,text,date,boolean) to authenticated;
commit;
