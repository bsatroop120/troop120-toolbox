-- 107: member-facing event documents, separate from private Trip Planner documents.
begin;
create table toolbox_private.event_doc_settings(
 unit_id uuid primary key references public.units(id) on delete restrict,
 folder_id text check(folder_id is null or folder_id ~ '^[A-Za-z0-9_-]{10,150}$'),
 enabled boolean not null default false,
 token_hash bytea,
 heartbeat timestamptz,
 version integer not null default 1 check(version>0),
 check(not enabled or (folder_id is not null and token_hash is not null))
);
create table toolbox_private.event_docs(
 id uuid primary key default gen_random_uuid(),
 unit_id uuid not null references public.units(id) on delete restrict,
 title text not null check(char_length(title) between 1 and 1000),
 starts_at timestamptz not null,
 ends_at timestamptz not null,
 doc_id text check(doc_id is null or doc_id ~ '^[A-Za-z0-9_-]{10,150}$'),
 body_text text check(body_text is null or (char_length(body_text)<=40000 and octet_length(body_text)<=160000)),
 synced_at timestamptz,
 attempt_at timestamptz,
 sync_error boolean not null default false,
 lease_id uuid,
 lease_until timestamptz,
 unique(unit_id,id),
 unique(unit_id,doc_id)
);
create index event_docs_unit_attempt_idx on toolbox_private.event_docs(unit_id,attempt_at);
create table toolbox_private.event_doc_aliases(
 unit_id uuid not null,
 event_key text not null check(char_length(event_key) between 1 and 2000),
 doc_record_id uuid not null,
 primary key(unit_id,event_key),
 foreign key(unit_id,doc_record_id) references toolbox_private.event_docs(unit_id,id) on delete cascade
);
alter table toolbox_private.event_doc_settings enable row level security;
alter table toolbox_private.event_docs enable row level security;
alter table toolbox_private.event_doc_aliases enable row level security;
revoke all on toolbox_private.event_doc_settings,toolbox_private.event_docs,toolbox_private.event_doc_aliases from public,anon,authenticated,service_role;

create function toolbox_private.event_doc_candidates(p_unit_id uuid)
returns table(event_key text,title text,starts_at timestamptz,ends_at timestamptz,keys text[])
language sql stable security definer set search_path='' as $$
 select distinct on(g.keys) g.event_key,g.title,g.starts_at,g.ends_at,g.keys
 from toolbox_private.rsvp_groups(p_unit_id) g
 where toolbox_private.rsvp_setup_visible(p_unit_id,split_part(g.event_key,':',1))
 and char_length(g.title) between 1 and 1000
 and btrim(g.title) !~* '^troop meetings?$'
 order by g.keys,case split_part(g.event_key,':',1) when 'band' then 1 when 'google' then 2 else 3 end,g.event_key;
$$;
create function public.get_toolbox_event_doc_settings(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s toolbox_private.event_doc_settings%rowtype;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 select * into s from toolbox_private.event_doc_settings where unit_id=p_unit_id;
 return jsonb_build_object('enabled',coalesce(s.enabled,false),'folder_id',s.folder_id,'paired',s.token_hash is not null,'heartbeat',s.heartbeat,'version',coalesce(s.version,0));
end;$$;
create function public.save_toolbox_event_doc_settings(p_unit_id uuid,p_expected_version integer,p_folder_id text,p_enabled boolean,p_rotate boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s toolbox_private.event_doc_settings%rowtype; token text; h bytea;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 if p_expected_version is null or p_expected_version<0 or p_enabled is null or p_rotate is null or (p_folder_id is not null and p_folder_id !~ '^[A-Za-z0-9_-]{10,150}$') or (p_enabled and p_folder_id is null) then raise exception 'Invalid event document settings';end if;
 if p_folder_id is not null and exists(select 1 from toolbox_private.trip_drive_settings where unit_id=p_unit_id and folder_id=p_folder_id) then raise exception 'Choose a separate event information folder';end if;
 select * into s from toolbox_private.event_doc_settings where unit_id=p_unit_id;
 if coalesce(s.version,0)<>p_expected_version then raise exception 'Settings changed; reopen Administration';end if;
 if s.folder_id is not null and p_folder_id is distinct from s.folder_id and exists(select 1 from toolbox_private.event_docs where unit_id=p_unit_id and attempt_at is not null) then raise exception 'Existing event documents use the current folder';end if;
 h:=s.token_hash;
 if p_rotate then token:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');h:=sha256(convert_to(token,'UTF8'));end if;
 if p_enabled and h is null then raise exception 'Generate a connection key first';end if;
 insert into toolbox_private.event_doc_settings(unit_id,folder_id,enabled,token_hash,heartbeat) values(p_unit_id,p_folder_id,p_enabled,h,null)
 on conflict(unit_id) do update set folder_id=excluded.folder_id,enabled=excluded.enabled,token_hash=excluded.token_hash,heartbeat=case when p_rotate or not p_enabled then null else event_doc_settings.heartbeat end,version=event_doc_settings.version+1;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'event_doc.settings_saved','event_doc_settings',p_unit_id);
 return public.get_toolbox_event_doc_settings(p_unit_id)||jsonb_build_object('connection_key',token);
end;$$;
create function toolbox_private.event_doc_worker_unit(p_token text)
returns uuid language sql stable security definer set search_path='' as $$
 select s.unit_id from toolbox_private.event_doc_settings s join public.units u on u.id=s.unit_id and u.slug='troop-120'
 where s.enabled and s.folder_id is not null and p_token ~ '^[a-f0-9]{64}$' and s.token_hash=sha256(convert_to(p_token,'UTF8'));
$$;
create function public.claim_toolbox_event_doc_job(p_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid; settings toolbox_private.event_doc_settings%rowtype; g record; d toolbox_private.event_docs%rowtype; rid uuid; lease uuid:=gen_random_uuid();
begin
 u:=toolbox_private.event_doc_worker_unit(p_token);
 if u is null then raise exception 'Event document connection unavailable';end if;
 perform 1 from public.units where id=u for no key update;
 if toolbox_private.event_doc_worker_unit(p_token) is distinct from u then raise exception 'Event document connection unavailable';end if;
 select * into settings from toolbox_private.event_doc_settings where unit_id=u;
 update toolbox_private.event_doc_settings set heartbeat=clock_timestamp() where unit_id=u;
 -- A visible duplicate can reuse any already-known alias, including a hidden source.
 with candidates as materialized (
  select c.*,a.ids from toolbox_private.event_doc_candidates(u) c
  cross join lateral(select array_agg(distinct x.doc_record_id) as ids from toolbox_private.event_doc_aliases x where x.unit_id=u and x.event_key=any(c.keys)) a
 ), capacity as (select count(*)<1500 as room from toolbox_private.event_docs where unit_id=u)
 select c.*,x.id as existing_id into g from candidates c left join toolbox_private.event_docs x on x.unit_id=u and x.id=c.ids[1] cross join capacity
 where coalesce(cardinality(c.ids),0)<=1
 and (x.id is not null or capacity.room)
 and (x.lease_until is null or x.lease_until<clock_timestamp())
 and (x.attempt_at is null or x.attempt_at<clock_timestamp()-interval '5 minutes')
 and (x.synced_at is null or x.synced_at<clock_timestamp()-interval '30 minutes' or x.sync_error)
 order by (x.doc_id is not null),x.attempt_at nulls first,c.starts_at,c.event_key limit 1;
 if not found then return null;end if;
 rid:=g.existing_id;
 if rid is null then
  insert into toolbox_private.event_docs(unit_id,title,starts_at,ends_at) values(u,g.title,g.starts_at,g.ends_at) returning id into rid;
 end if;
 insert into toolbox_private.event_doc_aliases(unit_id,event_key,doc_record_id)
 select u,k,rid from unnest(g.keys) k on conflict(unit_id,event_key) do nothing;
 update toolbox_private.event_docs set title=g.title,starts_at=g.starts_at,ends_at=g.ends_at,lease_id=lease,lease_until=clock_timestamp()+interval '5 minutes',attempt_at=clock_timestamp()
 where unit_id=u and id=rid returning * into d;
 return jsonb_build_object('id',d.id,'lease_id',lease,'title',d.title,'start_date',(d.starts_at at time zone 'America/New_York')::date,'end_date',(d.ends_at at time zone 'America/New_York')::date,
 'folder_id',settings.folder_id,'document_id',d.doc_id);
end;$$;
create function public.finish_toolbox_event_doc_job(p_token text,p_id uuid,p_lease uuid,p_document_id text,p_body_text text,p_success boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare u uuid; d toolbox_private.event_docs%rowtype;
begin
 u:=toolbox_private.event_doc_worker_unit(p_token);
 if u is null then raise exception 'Event document connection unavailable';end if;
 perform 1 from public.units where id=u for no key update;
 if toolbox_private.event_doc_worker_unit(p_token) is distinct from u then raise exception 'Event document connection unavailable';end if;
 select * into d from toolbox_private.event_docs where unit_id=u and id=p_id;
 if not found or p_lease is null or d.lease_id is distinct from p_lease or d.lease_until<clock_timestamp() or p_success is null then return false;end if;
 if p_success and (p_document_id is null or p_document_id !~ '^[A-Za-z0-9_-]{10,150}$' or (d.doc_id is not null and d.doc_id<>p_document_id) or p_body_text is null or char_length(p_body_text)>40000 or octet_length(p_body_text)>160000) then return false;end if;
 update toolbox_private.event_docs set doc_id=case when p_success then p_document_id else doc_id end,
 body_text=case when p_success then p_body_text else null end,synced_at=case when p_success then clock_timestamp() else null end,
 sync_error=not p_success,lease_id=null,lease_until=null where unit_id=u and id=p_id;
 return true;
end;$$;
create function public.get_toolbox_event_doc(p_unit_id uuid,p_event_key text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare g record; s toolbox_private.event_doc_settings%rowtype; d toolbox_private.event_docs%rowtype; ids uuid[]; staff boolean;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 if not toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)) then raise exception 'Calendar is hidden';end if;
 select * into g from toolbox_private.rsvp_groups(p_unit_id) where event_key=p_event_key;
 if not found then raise exception 'Calendar event unavailable';end if;
 select * into s from toolbox_private.event_doc_settings where unit_id=p_unit_id;
 if not coalesce(s.enabled,false) then return jsonb_build_object('status','disabled');end if;
 select array_agg(distinct a.doc_record_id) into ids from toolbox_private.event_doc_aliases a where a.unit_id=p_unit_id and a.event_key=any(g.keys);
 if coalesce(cardinality(ids),0)>1 then return jsonb_build_object('status','conflict');end if;
 select * into d from toolbox_private.event_docs where unit_id=p_unit_id and id=ids[1];
 staff:=toolbox_private.has_staff_access(p_unit_id,false);
 return jsonb_build_object('status',case when d.sync_error then 'error' when d.doc_id is not null and d.body_text is not null then 'ready' else 'pending' end,
 'body_text',case when not coalesce(d.sync_error,false) then d.body_text end,'synced_at',d.synced_at,
 'document_id',case when staff and not coalesce(d.sync_error,false) then d.doc_id end);
end;$$;

revoke all on function toolbox_private.event_doc_candidates(uuid),toolbox_private.event_doc_worker_unit(text),public.get_toolbox_event_doc_settings(uuid),public.save_toolbox_event_doc_settings(uuid,integer,text,boolean,boolean),public.claim_toolbox_event_doc_job(text),public.finish_toolbox_event_doc_job(text,uuid,uuid,text,text,boolean),public.get_toolbox_event_doc(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_event_doc_settings(uuid),public.save_toolbox_event_doc_settings(uuid,integer,text,boolean,boolean),public.get_toolbox_event_doc(uuid,text) to authenticated;
grant execute on function public.claim_toolbox_event_doc_job(text),public.finish_toolbox_event_doc_job(text,uuid,uuid,text,text,boolean) to anon;
commit;
