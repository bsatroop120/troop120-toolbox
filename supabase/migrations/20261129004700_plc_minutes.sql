-- 047: shared PLC minutes, separate from individual leadership reports.
create table public.toolbox_plc_minutes(
 id uuid primary key default gen_random_uuid(),
 unit_id uuid not null references public.units(id) on delete restrict,
 title text not null check(char_length(btrim(title)) between 1 and 160),
 meeting_date date not null,
 body text not null check(char_length(body) between 1 and 60000),
 version integer not null default 1 check(version>0),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index toolbox_plc_minutes_unit_date_idx on public.toolbox_plc_minutes(unit_id,meeting_date desc,created_at desc);
alter table public.toolbox_plc_minutes enable row level security;
revoke all on public.toolbox_plc_minutes from public,anon,authenticated,service_role;
grant select on public.toolbox_plc_minutes to authenticated;
create function public.can_read_toolbox_plc_minutes(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from toolbox_private.leadership_report_actor(p_unit_id));
$$;
create function public.can_edit_toolbox_plc_minutes(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from toolbox_private.leadership_report_actor(p_unit_id) a
 join public.members m on m.id=a.member_id and m.unit_id=p_unit_id
 where (m.member_type='adult' and a.supervisor)
 or (m.member_type='youth' and exists(select 1 from public.toolbox_scout_responsibilities s
 where s.unit_id=p_unit_id and s.member_id=m.id
 and s.position_code in ('scribe','senior-patrol-leader','assistant-senior-patrol-leader'))));
$$;
create policy plc_minutes_read on public.toolbox_plc_minutes for select to authenticated
 using(public.can_read_toolbox_plc_minutes(unit_id));
create function public.save_toolbox_plc_minutes(p_unit_id uuid,p_id uuid,p_title text,p_meeting_date date,p_body text,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.toolbox_plc_minutes%rowtype;
begin
 if not public.can_edit_toolbox_plc_minutes(p_unit_id) then raise exception 'PLC minutes edit access required'; end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not public.can_edit_toolbox_plc_minutes(p_unit_id) then raise exception 'PLC minutes edit access required'; end if;
 if p_title is null or char_length(btrim(p_title)) not between 1 and 160 or p_meeting_date is null
 or p_meeting_date not between date '2000-01-01' and date '2100-12-31'
 or p_body is null or char_length(btrim(p_body)) not between 1 and 60000
 or p_expected_version is null or p_expected_version<0 or p_expected_version>=2147483647
 then raise exception 'Invalid minutes fields';end if;
 if p_id is null then
  if p_expected_version<>0 then raise exception 'Invalid minutes version';end if;
  if (select count(*) from public.toolbox_plc_minutes where unit_id=p_unit_id)>=2000 then raise exception 'PLC minutes archive capacity reached';end if;
  insert into public.toolbox_plc_minutes(unit_id,title,meeting_date,body)
  values(p_unit_id,btrim(p_title),p_meeting_date,p_body) returning * into r;
 else
  update public.toolbox_plc_minutes set title=btrim(p_title),meeting_date=p_meeting_date,body=p_body,
    version=version+1,updated_at=clock_timestamp()
    where id=p_id and unit_id=p_unit_id and version=p_expected_version returning * into r;
  if not found then raise exception 'Minutes changed; reopen before saving';end if;
 end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),case when p_id is null then 'plc_minutes.created' else 'plc_minutes.updated' end,'plc_minutes',r.id);
 return to_jsonb(r);
end;
$$;
revoke all on function public.can_read_toolbox_plc_minutes(uuid),public.can_edit_toolbox_plc_minutes(uuid),public.save_toolbox_plc_minutes(uuid,uuid,text,date,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.can_read_toolbox_plc_minutes(uuid),public.can_edit_toolbox_plc_minutes(uuid),public.save_toolbox_plc_minutes(uuid,uuid,text,date,text,integer) to authenticated;
