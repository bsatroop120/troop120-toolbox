-- Add inclusive start-date-through-today standings. Keep existing day, week,
-- month, role boundaries and session validation unchanged for older clients.
begin;
create or replace function toolbox_private.read_login_race_v2(p_unit_id uuid,p_period text,p_day date,p_include_adults boolean)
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
 elsif p_period='since' and p_day is not null and p_day<=today then first_day:=p_day;last_day:=today;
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
commit;
