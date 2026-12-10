-- Login Race schema candidate. Promote to a generated migration only after staging verification.
begin;
create table toolbox_private.login_race_settings (
  singleton boolean primary key default true check(singleton),
  tracking_started_at timestamptz not null default statement_timestamp()
);
insert into toolbox_private.login_race_settings(singleton) values(true);
create table toolbox_private.login_race_events (
  unit_id uuid not null references public.units(id) on delete cascade,
  profile_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  signed_in_at timestamptz not null,
  primary key(unit_id,profile_id,session_id)
);
create index login_race_period_idx on toolbox_private.login_race_events(unit_id,signed_in_at,profile_id);
alter table toolbox_private.login_race_settings enable row level security;
alter table toolbox_private.login_race_events enable row level security;
revoke all on toolbox_private.login_race_settings,toolbox_private.login_race_events from public,anon,authenticated,service_role;

create function toolbox_private.login_race_member(p_unit_id uuid,p_actor uuid,p_scout_only boolean)
returns boolean language sql stable security definer set search_path='' as $$
 select p_actor is not null and exists (
  select 1 from public.member_accounts a
  join public.members m on m.unit_id=a.unit_id and m.id=a.member_id
  join public.user_roles r on r.unit_id=a.unit_id and r.profile_id=a.profile_id
  where a.unit_id=p_unit_id and a.profile_id=p_actor and m.active and
    ((m.member_type='youth' and r.role_code='scout') or
     (not p_scout_only and m.member_type='adult' and r.role_code in ('admin','unit_admin','leader','parent')))
 );
$$;
revoke all on function toolbox_private.login_race_member(uuid,uuid,boolean) from public,anon,authenticated,service_role;

create function toolbox_private.record_login_race(p_unit_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); sid uuid; started timestamptz; tracking timestamptz;
begin
 if not toolbox_private.login_race_member(p_unit_id,actor,true) then return false; end if;
 sid:=nullif(auth.jwt()->>'session_id','')::uuid;
 select s.created_at into started from auth.sessions s where s.id=sid and s.user_id=actor;
 if not found then return false;end if;
 select tracking_started_at into tracking from toolbox_private.login_race_settings where singleton;
 if started is null or started<tracking then return false;end if;
 insert into toolbox_private.login_race_events(unit_id,profile_id,session_id,signed_in_at)
 values(p_unit_id,actor,sid,started) on conflict do nothing;
 return true;
end;$$;

create function toolbox_private.read_login_race(p_unit_id uuid,p_period text,p_day date)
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
 select (tracking_started_at at time zone 'America/New_York')::date into tracking from toolbox_private.login_race_settings where singleton;
 with eligible as (
  select distinct a.profile_id,m.display_name from public.member_accounts a
  join public.members m on m.unit_id=a.unit_id and m.id=a.member_id
  join public.user_roles r on r.unit_id=a.unit_id and r.profile_id=a.profile_id and r.role_code='scout'
  where a.unit_id=p_unit_id and m.active and m.member_type='youth'
 ), counted as (
  select e.profile_id,e.display_name,count(l.session_id)::int as n
  from eligible e left join toolbox_private.login_race_events l
   on l.unit_id=p_unit_id and l.profile_id=e.profile_id
   and l.signed_in_at>=first_day::timestamp at time zone 'America/New_York'
   and l.signed_in_at<(last_day+1)::timestamp at time zone 'America/New_York'
  group by e.profile_id,e.display_name
 ), ranked as (
  select *,case when n>0 then rank() over(order by n desc) else null end as pos from counted
 ), shown as (
  select *,split_part(trim(display_name),' ',1)||
   case when position(' ' in trim(display_name))>0 then ' '||left(regexp_replace(trim(display_name),'^.*[[:space:]]+',''),1)||'.' else '' end as label
  from ranked
 )
 select coalesce(jsonb_agg(jsonb_build_object('name',label,'count',n,'rank',pos,'self',profile_id=actor) order by pos,label,profile_id) filter(where n>0),'[]'::jsonb),
   (jsonb_agg(jsonb_build_object('count',n,'rank',pos)) filter(where profile_id=actor))->0
 into out_rows,mine from shown;
 return jsonb_build_object('rows',out_rows,'mine',mine,'start',first_day,'end',last_day,'today',today,'tracking_start',tracking);
end;$$;
revoke all on function toolbox_private.record_login_race(uuid),toolbox_private.read_login_race(uuid,text,date) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.record_login_race(uuid),toolbox_private.read_login_race(uuid,text,date) to authenticated;
-- Invoker wrappers expose only the constrained operations. Private schema must not be exposed by PostgREST.
create function public.record_toolbox_login_race(p_unit_id uuid)
returns boolean language sql security invoker set search_path='' as $$
 select toolbox_private.record_login_race(p_unit_id);
$$;
create function public.get_toolbox_login_race(p_unit_id uuid,p_period text,p_day date default null)
returns jsonb language sql stable security invoker set search_path='' as $$
 select toolbox_private.read_login_race(p_unit_id,p_period,p_day);
$$;
revoke all on function public.record_toolbox_login_race(uuid),public.get_toolbox_login_race(uuid,text,date) from public,anon,authenticated,service_role;
grant execute on function public.record_toolbox_login_race(uuid),public.get_toolbox_login_race(uuid,text,date) to authenticated;
commit;
