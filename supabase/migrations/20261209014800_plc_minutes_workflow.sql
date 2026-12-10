-- New structured minutes are isolated from the legacy rich-text archive.
create table toolbox_private.plc_minutes_documents (
 id uuid primary key default gen_random_uuid(),
 unit_id uuid not null references public.units(id) on delete restrict,
 creator_member_id uuid not null,
 agenda_id text check(agenda_id is null or agenda_id ~ '^[A-Za-z0-9_-]{10,200}$'),
 meeting_date date not null check(meeting_date between date '2000-01-01' and date '2100-12-31'),
 content jsonb not null check(jsonb_typeof(content)='object' and octet_length(content::text)<=500000),
 status text not null default 'draft' check(status in ('draft','submitted','returned','approved')),
 version integer not null default 1 check(version>0),
 review_comment text check(char_length(review_comment)<=4000),
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 deleted_at timestamptz,
 foreign key(unit_id,creator_member_id) references public.members(unit_id,id) on delete restrict
);
create unique index plc_minutes_one_agenda on toolbox_private.plc_minutes_documents(unit_id,agenda_id) where agenda_id is not null and deleted_at is null;
create table toolbox_private.plc_minutes_revisions (
 id bigint generated always as identity primary key,
 unit_id uuid not null references public.units(id) on delete restrict,
 minutes_id uuid not null references toolbox_private.plc_minutes_documents(id) on delete restrict,
 version integer not null,
 status text not null,
 snapshot jsonb not null,
 action text not null,
 actor uuid not null,
 comment text,
 created_at timestamptz not null default clock_timestamp(),
 unique(minutes_id,version,action)
);
alter table toolbox_private.plc_minutes_documents enable row level security;
alter table toolbox_private.plc_minutes_revisions enable row level security;
revoke all on toolbox_private.plc_minutes_documents,toolbox_private.plc_minutes_revisions from public,anon,authenticated,service_role;

create function public.get_structured_plc_minutes(p_unit_id uuid,p_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a record;
begin
 select * into a from toolbox_private.plc_role_access(p_unit_id);
 if not found or not toolbox_private.plc_minutes_allowed(p_unit_id,'draft',false) then raise exception 'PLC minutes access required';end if;
 return coalesce((select jsonb_agg(to_jsonb(d) order by d.meeting_date desc,d.created_at desc)
   from toolbox_private.plc_minutes_documents d where d.unit_id=p_unit_id and d.deleted_at is null and (p_id is null or d.id=p_id) and toolbox_private.plc_minutes_allowed(p_unit_id,d.status,false)),'[]'::jsonb);
end;$$;

create function public.save_structured_plc_minutes(p_unit_id uuid,p_id uuid,p_agenda_id text,p_meeting_date date,p_content jsonb,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a record; d toolbox_private.plc_minutes_documents%rowtype;
begin
 perform 1 from public.units where id=p_unit_id for no key update;
 select * into a from toolbox_private.plc_role_access(p_unit_id);
 if not found or not toolbox_private.plc_minutes_allowed(p_unit_id,'draft',true) then raise exception 'PLC minutes edit access required';end if;
 if p_content is null or jsonb_typeof(p_content)<>'object' or octet_length(p_content::text)>500000 or p_meeting_date is null
   or p_expected_version is null or p_expected_version<0 then raise exception 'Invalid minutes fields';end if;
 if p_id is null then
   if not(a.is_spl or a.is_aspl or a.is_scribe or a.is_pl or a.is_sm) or p_expected_version<>0 then raise exception 'PLC minutes create access required';end if;
   insert into toolbox_private.plc_minutes_documents(unit_id,creator_member_id,agenda_id,meeting_date,content)
    values(p_unit_id,a.member_id,p_agenda_id,p_meeting_date,p_content) returning * into d;
 else
   select * into d from toolbox_private.plc_minutes_documents where id=p_id and unit_id=p_unit_id and deleted_at is null for update;
   if not found or d.version<>p_expected_version then raise exception 'Minutes changed; reopen before saving';end if;
   if not toolbox_private.plc_minutes_allowed(p_unit_id,d.status,true) or not ((d.status in ('draft','returned') and (d.creator_member_id=a.member_id or a.is_spl or a.is_aspl or a.is_sm)) or (d.status='submitted' and a.is_spl)) then raise exception 'PLC minutes edit access required';end if;
   if d.agenda_id is distinct from p_agenda_id then raise exception 'Agenda cannot be changed';end if;
   update toolbox_private.plc_minutes_documents set content=p_content,meeting_date=p_meeting_date,version=version+1,updated_at=clock_timestamp() where id=d.id returning * into d;
 end if;
 return to_jsonb(d);
end;$$;

create function public.transition_structured_plc_minutes(p_unit_id uuid,p_id uuid,p_expected_version integer,p_action text,p_comment text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a record; d toolbox_private.plc_minutes_documents%rowtype; next_status text;
begin
 perform 1 from public.units where id=p_unit_id for no key update;
 select * into a from toolbox_private.plc_role_access(p_unit_id);
 if not found or not toolbox_private.plc_minutes_allowed(p_unit_id,'draft',true) then raise exception 'PLC minutes access required';end if;
 select * into d from toolbox_private.plc_minutes_documents where unit_id=p_unit_id and id=p_id and deleted_at is null for update;
 if not found or d.version<>p_expected_version then raise exception 'Minutes changed; reopen before saving';end if;
 if not toolbox_private.plc_minutes_allowed(p_unit_id,d.status,true) then raise exception 'PLC minutes transition not permitted';end if;
 if char_length(coalesce(p_comment,''))>4000 then raise exception 'Comment too long';end if;
 if p_action='submit' and d.status in ('draft','returned') and (d.creator_member_id=a.member_id or a.is_spl or a.is_aspl or a.is_sm) then next_status:='submitted';
 elsif p_action='approve' and d.status='submitted' and a.is_spl then next_status:='approved';
 elsif p_action='return' and d.status='submitted' and a.is_spl then next_status:='returned';
 elsif p_action='reopen' and d.status='approved' and (a.is_spl or a.is_sm) then next_status:='returned';
 elsif p_action='delete' and ((d.status in ('draft','returned') and (d.creator_member_id=a.member_id or a.is_spl or a.is_sm)) or (d.status='approved' and a.is_sm and length(btrim(coalesce(p_comment,'')))>0)) then next_status:=d.status;
 else raise exception 'PLC minutes transition not permitted';end if;
 update toolbox_private.plc_minutes_documents set status=next_status,review_comment=nullif(btrim(coalesce(p_comment,'')),''),
   deleted_at=case when p_action='delete' then clock_timestamp() else deleted_at end,
   version=version+1,updated_at=clock_timestamp() where id=d.id returning * into d;
 insert into toolbox_private.plc_minutes_revisions(unit_id,minutes_id,version,status,snapshot,action,actor,comment)
   values(p_unit_id,d.id,d.version,d.status,to_jsonb(d),p_action,auth.uid(),d.review_comment);
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
   values(p_unit_id,auth.uid(),'plc_minutes.'||p_action,'plc_minutes',d.id);
 return to_jsonb(d);
end;$$;

create function public.get_structured_plc_minutes_history(p_unit_id uuid,p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a record;
begin
 select * into a from toolbox_private.plc_role_access(p_unit_id);
 if not found or not toolbox_private.plc_minutes_allowed(p_unit_id,'draft',false) then raise exception 'PLC minutes access required';end if;
 if not exists(select 1 from toolbox_private.plc_minutes_documents d where d.unit_id=p_unit_id and d.id=p_id and d.deleted_at is null and toolbox_private.plc_minutes_allowed(p_unit_id,d.status,false)) then raise exception 'PLC minutes access required';end if;
 return coalesce((select jsonb_agg(to_jsonb(r) order by version desc) from toolbox_private.plc_minutes_revisions r where r.unit_id=p_unit_id and r.minutes_id=p_id and toolbox_private.plc_minutes_allowed(p_unit_id,r.status,false)),'[]'::jsonb);
end;$$;
revoke all on function public.get_structured_plc_minutes(uuid,uuid),public.save_structured_plc_minutes(uuid,uuid,text,date,jsonb,integer),public.transition_structured_plc_minutes(uuid,uuid,integer,text,text),public.get_structured_plc_minutes_history(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_structured_plc_minutes(uuid,uuid),public.save_structured_plc_minutes(uuid,uuid,text,date,jsonb,integer),public.transition_structured_plc_minutes(uuid,uuid,integer,text,text),public.get_structured_plc_minutes_history(uuid,uuid) to authenticated;
