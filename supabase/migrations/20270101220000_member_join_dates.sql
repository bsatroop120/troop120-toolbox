-- Store membership dates privately. The verified BSA identity is authoritative.
create table toolbox_private.member_join_dates (
 unit_id uuid not null, member_id uuid not null, bsa_id text,
 imported_joined_on date, manual_joined_on date,
 primary key(unit_id,member_id),
 foreign key(unit_id,member_id) references public.members(unit_id,id) on delete cascade
);
alter table toolbox_private.member_join_dates enable row level security;
revoke all on toolbox_private.member_join_dates from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION toolbox_private.parse_scoutbook_advancement(p_csv text)
 RETURNS TABLE(bsa_id text, report_name text, snapshot jsonb)
 LANGUAGE plpgsql
 IMMUTABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r text[]; n integer:=0; v_name text; v_bsa text; v_rank text; v_current text;
 v_joined date; v_generated text; v_rows jsonb:='[]'::jsonb; v_badges jsonb:='[]'::jsonb; v_seen text[]:=array[]::text[];
 k text; label text; val text; stage integer:=0;
begin
 for r in select * from toolbox_private.scoutbook_csv_records(p_csv) loop
  n:=n+1;
  if n=1 then
   if cardinality(r)<>1 or r[1] not like 'Generated:%' then raise exception 'Upload a Scoutbook Individual Advancement Record (BIAR) CSV';end if;
   v_generated:=left(r[1],100);continue;
  elsif n=2 then
   if cardinality(r)<>1 or r[1]<>'Scouts BSA Individual Advancement Record' then raise exception 'Upload a Scoutbook Individual Advancement Record (BIAR) CSV';end if;
   continue;
  end if;
  if cardinality(r)=1 then
   if v_bsa is not null then
    bsa_id:=v_bsa;report_name:=v_name;snapshot:=jsonb_build_object('generated',v_generated,'current_rank',v_current,'rank_rows',v_rows,'badge_rows',v_badges)||case when v_joined is null then '{}'::jsonb else jsonb_build_object('scoutbook_joined_on',v_joined) end;return next;
   end if;
   v_joined:=null;v_name:=btrim(r[1]);v_bsa:=null;v_rank:=null;v_current:=null;v_rows:='[]'::jsonb;v_badges:='[]'::jsonb;stage:=1;
   if char_length(v_name) not between 1 and 200 then raise exception 'Invalid Scoutbook member name';end if;
  elsif stage=1 and cardinality(r) in (6,7) then
   -- The labeled BIAR metadata row contains the date; do not infer it from rank dates.
   for i in 1..cardinality(r)-1 loop
    if btrim(r[i])='Date Joined Scouts BSA:' and btrim(r[i+1]) ~ '^[0-9]{1,2}/[0-9]{1,2}/[0-9]{4}$' then
     begin
      v_joined:=make_date(split_part(btrim(r[i+1]),'/',3)::int,split_part(btrim(r[i+1]),'/',1)::int,split_part(btrim(r[i+1]),'/',2)::int);
      if v_joined<'1900-01-01'::date then v_joined:=null;end if;
     exception when datetime_field_overflow then v_joined:=null;end;
    end if;
   end loop;
   v_current:=case when r[6] in ('Scout','Tenderfoot','Second Class','First Class','Star','Life','Eagle') then r[6] else null end;stage:=2;
  elsif stage=2 and cardinality(r) in (4,5) then
   v_bsa:=btrim(r[2]);
   if v_bsa !~ '^[0-9]{5,15}$' or v_bsa=any(v_seen) then raise exception 'Invalid or duplicate Scoutbook member ID';end if;
   v_seen:=array_append(v_seen,v_bsa);stage:=3;
  elsif stage=3 and cardinality(r)=3 then
   k:=btrim(r[1]);label:=btrim(r[2]);val:=btrim(r[3]);
   if k in ('Scout','Tenderfoot','Second Class','First Class','Star','Life','Eagle') and label='' then
    v_rank:=k;
    v_rows:=v_rows||jsonb_build_array(jsonb_build_array(v_rank,'',label,val));
   elsif v_rank is not null and k ~ '^[0-9]{1,2}[a-z]?$' then
    v_rows:=v_rows||jsonb_build_array(jsonb_build_array(v_rank,k,left(label,200),left(val,40)));
   elsif v_rank in ('Star','Life','Eagle') and k='' and label<>'' and label !~ '^_+$' and label<>'Additional Earned Merit Badges'
    and (val ~ '^[0-9]{1,2}/[0-9]{1,2}/[0-9]{4}( [*])?$' or val ~ '^[0-9]{1,3}%$') then
    v_badges:=v_badges||jsonb_build_array(jsonb_build_array(left(label,160),left(val,40)));
   end if;
  else raise exception 'Invalid Scoutbook individual advancement report structure';
  end if;
 end loop;
 if v_bsa is null then raise exception 'No Scoutbook records found';end if;
 bsa_id:=v_bsa;report_name:=v_name;snapshot:=jsonb_build_object('generated',v_generated,'current_rank',v_current,'rank_rows',v_rows,'badge_rows',v_badges)||case when v_joined is null then '{}'::jsonb else jsonb_build_object('scoutbook_joined_on',v_joined) end;return next;
end;
$function$;


-- Capture only previously matched published Scouts and strip the metadata from
-- the advancement payload so member administration remains the access boundary.
create function toolbox_private.capture_member_join_date()
returns trigger language plpgsql security definer set search_path='' as $$
declare d date;
begin
 d:=nullif(new.snapshot->>'scoutbook_joined_on','')::date;
 new.snapshot:=new.snapshot-'scoutbook_joined_on';
 if d is not null and d>(now() at time zone 'America/New_York')::date then d:=null;end if;
 insert into toolbox_private.member_join_dates as j(unit_id,member_id,bsa_id,imported_joined_on)
 values(new.unit_id,new.scout_id,new.bsa_id,d)
 on conflict(unit_id,member_id) do update set bsa_id=excluded.bsa_id,
 imported_joined_on=case when j.bsa_id=excluded.bsa_id then coalesce(excluded.imported_joined_on,j.imported_joined_on) else excluded.imported_joined_on end;
 return new;
end;$$;
revoke all on function toolbox_private.capture_member_join_date() from public,anon,authenticated,service_role;
create trigger capture_member_join_date before insert or update of snapshot,bsa_id on public.toolbox_scoutbook_advancement for each row execute function toolbox_private.capture_member_join_date();

-- Backfill current reports through verified matches only. Invalid retained reports
-- must not prevent installation or erase any previously valid membership data.
do $$
declare r record;
begin
 for r in select unit_id,csv_text from public.toolbox_scoutbook_reports loop
  begin
   insert into toolbox_private.member_join_dates as j(unit_id,member_id,bsa_id,imported_joined_on)
   select r.unit_id,v.scout_id,v.bsa_id,case when (p.snapshot->>'scoutbook_joined_on')::date<=(now() at time zone 'America/New_York')::date then (p.snapshot->>'scoutbook_joined_on')::date end
   from toolbox_private.parse_scoutbook_advancement(r.csv_text) p
   join toolbox_private.scoutbook_verified_matches v on v.unit_id=r.unit_id and v.bsa_id=p.bsa_id
   join public.members m on m.unit_id=v.unit_id and m.id=v.scout_id and m.member_type='youth'
   on conflict(unit_id,member_id) do update set bsa_id=excluded.bsa_id,imported_joined_on=case when j.bsa_id=excluded.bsa_id then coalesce(excluded.imported_joined_on,j.imported_joined_on) else excluded.imported_joined_on end;
  exception when raise_exception then raise notice 'Stored advancement report could not be parsed for join-date backfill';end;
 end loop;
end;$$;

create function public.get_toolbox_member_join_details(p_unit_id uuid,p_member_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or not coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'members'),false) then raise exception 'Administrator access required' using errcode='42501';end if;
 select jsonb_build_object('bsa_id',v.bsa_id,'imported_joined_on',case when v.bsa_id=j.bsa_id then j.imported_joined_on end,'manual_joined_on',j.manual_joined_on,
 'effective_joined_on',coalesce(j.manual_joined_on,case when v.bsa_id=j.bsa_id then j.imported_joined_on end))
 into result from public.members m
 left join toolbox_private.member_join_dates j on j.unit_id=m.unit_id and j.member_id=m.id
 left join toolbox_private.scoutbook_verified_matches v on v.unit_id=m.unit_id and v.scout_id=m.id
 where m.unit_id=p_unit_id and m.id=p_member_id;
 if not found then raise exception 'Member unavailable' using errcode='42501';end if;
 return result;
end;$$;
create function public.set_toolbox_member_join_date(p_unit_id uuid,p_member_id uuid,p_joined_on date)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'members'),false) then raise exception 'Administrator access required' using errcode='42501';end if;
 perform toolbox_private.lock_unit_permission(p_unit_id,'members');
 if p_joined_on is not null and (p_joined_on<'1900-01-01'::date or p_joined_on>(now() at time zone 'America/New_York')::date) then raise exception 'Enter a valid join date';end if;
 if not exists(select from public.members where unit_id=p_unit_id and id=p_member_id) then raise exception 'Member unavailable' using errcode='42501';end if;
 insert into toolbox_private.member_join_dates(unit_id,member_id,manual_joined_on) values(p_unit_id,p_member_id,p_joined_on)
 on conflict(unit_id,member_id) do update set manual_joined_on=excluded.manual_joined_on;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'member.join_date_updated','member',p_member_id);
end;$$;
revoke all on function public.get_toolbox_member_join_details(uuid,uuid),public.set_toolbox_member_join_date(uuid,uuid,date) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_member_join_details(uuid,uuid),public.set_toolbox_member_join_date(uuid,uuid,date) to authenticated;

create or replace function toolbox_private.attendance_opportunities(p_unit_id uuid,p_first date,p_last date)
returns table(sheet_id uuid,event_date date,title text,code text,name text,member_id text,display_name text,patrol_id text,patrol_name text,status text,matched boolean,override_type text,event_type text,meeting boolean)
language sql stable set search_path='' as $$
 with sheets as materialized (
 select a.id,a.event_date,a.event_type,a.title,t.name,a.roster
 from public.toolbox_attendance a
 join public.toolbox_attendance_types t on t.unit_id=a.unit_id and t.code=a.event_type
 where a.unit_id=p_unit_id and a.event_date between p_first and least(p_last,(now() at time zone 'America/New_York')::date)
 and a.plc_cancelled is not true
 and a.event_type not in ('plc','parent','committee','parent-meeting','committee-meeting')
 and (t.name||' '||a.title) !~* '\m(plc|patrol leaders?[''’]? council|parents?[''’]? (meeting|night)|committee meetings?|leader training|adult training|cancelled|canceled|no (troop )?meetings?)\M'
 and (exists(select 1 from jsonb_array_elements(a.roster) x where coalesce(btrim(x->>'member_id'),'')<>'' and x->>'status' in ('present','absent','excused'))
      or (a.plc_roster_verified is true and a.plc_cancelled is false))
 ), live as materialized (
  select 'scoutbook' as source,e from public.toolbox_scoutbook_calendar_events c cross join lateral jsonb_array_elements(c.events) e where c.unit_id=p_unit_id and c.enabled
  union all
  select 'google',e from public.toolbox_google_calendar_events c cross join lateral jsonb_array_elements(c.events) e where c.unit_id=p_unit_id and c.enabled
 ), retained as (
  select 'scoutbook' as source,event as e from toolbox_private.annual_calendar_history where unit_id=p_unit_id
  union all select 'google',event from toolbox_private.annual_google_calendar_history where unit_id=p_unit_id
 ), events as (
  select * from live union all
  select * from retained r where not exists(select from live l where l.source=r.source and l.e->>'event_key'=r.e->>'event_key')
 ), matches as (
  -- Sheets have no calendar FK. Resolve only unique exact event matches.
  select s.id,count(*) as n,min(t.event_type) as override_type,min(e->>'event_type') as calendar_type,
   bool_or(lower(coalesce(e->>'status','')) in ('canceled','cancelled')
    or e->>'cancelled'='true' or e->>'canceled'='true' or t.event_type in ('noMeeting','leadership') or lower(coalesce(e->>'event_type','')) in ('no meeting','no troop meeting','leadership','plc','plc meeting','committee meeting','leader training','adult training')
    or (e->>'ends_at')::timestamptz>now()) as excluded
  from events v join sheets s on lower(btrim(e->>'title'))=lower(btrim(s.title))
   and ((e->>'starts_at')::timestamptz at time zone 'America/New_York')::date=s.event_date
  left join toolbox_private.annual_calendar_event_types t on t.unit_id=p_unit_id and t.source=v.source and t.event_key=e->>'event_key'
  group by s.id
 ), entries as (
 select s.id,s.event_date,s.title,s.event_type,s.name,e->>'member_id' member_id,
 min(nullif(btrim(e->>'display_name'),'')) display_name,
 min(nullif(e->>'patrol_id','')) snapshot_patrol,
 min(nullif(btrim(e->>'patrol_name'),'')) snapshot_name,
 bool_or(e ? 'patrol_id') has_snapshot,
 case when bool_or(e->>'status'='present') then 'present' else 'absent' end status
 from sheets s cross join lateral jsonb_array_elements(s.roster) e
 where coalesce(btrim(e->>'member_id'),'')<>'' 
 group by s.id,s.event_date,s.title,s.event_type,s.name,e->>'member_id'
 having not bool_or(coalesce(e->>'eligible','')='false' or coalesce(e->>'status','')='excused')
 and count(distinct e->>'status') filter(where e->>'status' in ('present','absent'))<=1
 and count(distinct coalesce(e->>'patrol_id',''))<=1
 )
 select e.id,e.event_date,e.title,e.event_type,e.name,e.member_id,coalesce(e.display_name,m.display_name,'Scout'),
 case when e.has_snapshot then e.snapshot_patrol else pm.patrol_id::text end,
 case when e.has_snapshot then coalesce(e.snapshot_name,'Patrol') else p.name end,
 e.status,coalesce(v.n=1,false),case when v.n=1 then v.override_type end,case when v.n=1 then v.calendar_type end,
 case when v.n=1 and v.override_type is not null then v.override_type='meeting'
 when v.n=1 and lower(coalesce(v.calendar_type,'')) in ('meeting','troop meeting','troop meetings') then true else e.event_type='troop-meeting' end
 from entries e
 left join matches v on v.id=e.id
 left join public.members m on m.unit_id=p_unit_id and m.id::text=e.member_id
 left join toolbox_private.member_join_dates j on j.unit_id=p_unit_id and j.member_id=m.id
 left join toolbox_private.scoutbook_verified_matches vm on vm.unit_id=p_unit_id and vm.scout_id=m.id and vm.bsa_id=j.bsa_id
 left join public.patrol_members pm on pm.unit_id=p_unit_id and pm.member_id=m.id
 left join public.patrols p on p.unit_id=p_unit_id and p.id=pm.patrol_id
 where v.excluded is not true
 and (m.id is null or m.member_type='youth')
 and e.event_date>=coalesce(j.manual_joined_on,case when vm.bsa_id is not null then j.imported_joined_on end,nullif(to_jsonb(m)->>'joined_on','')::date,'-infinity'::date);
$$;
