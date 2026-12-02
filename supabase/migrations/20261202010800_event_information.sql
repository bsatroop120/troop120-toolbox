-- 108: Native, member-facing rich-text event information. Retire Google event-document creation.
begin;
create table toolbox_private.event_information(
 id uuid primary key default gen_random_uuid(),
 unit_id uuid not null references public.units(id) on delete restrict,
 body_html text not null default '' check(char_length(body_html)<=100000 and octet_length(body_html)<=400000),
 version integer not null default 1 check(version>0),
 updated_at timestamptz not null default clock_timestamp(),
 updated_by uuid,
 unique(unit_id,id)
);
create table toolbox_private.event_information_aliases(
 unit_id uuid not null,
 event_key text not null check(char_length(event_key) between 1 and 2000),
 information_id uuid not null,
 primary key(unit_id,event_key),
 foreign key(unit_id,information_id) references toolbox_private.event_information(unit_id,id) on delete cascade
);
alter table toolbox_private.event_information enable row level security;
alter table toolbox_private.event_information_aliases enable row level security;
revoke all on toolbox_private.event_information,toolbox_private.event_information_aliases from public,anon,authenticated,service_role;

-- Retain any member-facing text already synchronized from a Google Doc. Escape it as plain text.
insert into toolbox_private.event_information(id,unit_id,body_html,updated_at)
select d.id,d.unit_id,'<div>'||replace(replace(replace(replace(d.body_text,'&','&amp;'),'<','&lt;'),'>','&gt;'),chr(10),'<br>')||'</div>',coalesce(d.synced_at,clock_timestamp())
from toolbox_private.event_docs d where d.body_text is not null and not d.sync_error
and char_length(replace(replace(replace(replace(d.body_text,'&','&amp;'),'<','&lt;'),'>','&gt;'),chr(10),'<br>'))<=99989;
insert into toolbox_private.event_information_aliases(unit_id,event_key,information_id)
select a.unit_id,a.event_key,a.doc_record_id from toolbox_private.event_doc_aliases a join toolbox_private.event_information i on i.unit_id=a.unit_id and i.id=a.doc_record_id;
-- Preserve the previous metadata and any Drive files; prevent all further worker writes/creation.
update toolbox_private.event_doc_settings set enabled=false,token_hash=null,heartbeat=null;
revoke execute on function public.save_toolbox_event_doc_settings(uuid,integer,text,boolean,boolean) from public,anon,authenticated,service_role;
revoke execute on function public.claim_toolbox_event_doc_job(text),public.finish_toolbox_event_doc_job(text,uuid,uuid,text,text,boolean) from public,anon,authenticated,service_role;

create function public.get_toolbox_event_information(p_unit_id uuid,p_event_key text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare g record; ids uuid[]; r toolbox_private.event_information%rowtype;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 if not toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)) then raise exception 'Calendar is hidden';end if;
 select * into g from toolbox_private.rsvp_groups(p_unit_id) where event_key=p_event_key;
 if not found then raise exception 'Calendar event unavailable';end if;
 select array_agg(distinct a.information_id) into ids from toolbox_private.event_information_aliases a where a.unit_id=p_unit_id and a.event_key=any(g.keys);
 if coalesce(cardinality(ids),0)>1 then raise exception 'Conflicting event information records';end if;
 select * into r from toolbox_private.event_information where unit_id=p_unit_id and id=ids[1];
 return jsonb_build_object('body_html',coalesce(r.body_html,''),'version',coalesce(r.version,0),'updated_at',r.updated_at,'can_edit',toolbox_private.has_staff_access(p_unit_id,false));
end;$$;
create function public.save_toolbox_event_information(p_unit_id uuid,p_event_key text,p_body_html text,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare g record; ids uuid[]; r toolbox_private.event_information%rowtype; rid uuid;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) or not toolbox_private.has_staff_access(p_unit_id,false) then raise exception 'Adult leadership access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) or not toolbox_private.has_staff_access(p_unit_id,false) then raise exception 'Adult leadership access required';end if;
 if not toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)) then raise exception 'Calendar is hidden';end if;
 select * into g from toolbox_private.rsvp_groups(p_unit_id) where event_key=p_event_key;
 if not found then raise exception 'Calendar event unavailable';end if;
 if p_body_html is null or char_length(p_body_html)>100000 or octet_length(p_body_html)>400000 or p_expected_version is null or p_expected_version<0 or p_expected_version>=2147483647 then raise exception 'Invalid event information';end if;
 select array_agg(distinct a.information_id) into ids from toolbox_private.event_information_aliases a where a.unit_id=p_unit_id and a.event_key=any(g.keys);
 if coalesce(cardinality(ids),0)>1 then raise exception 'Conflicting event information records';end if;
 rid:=ids[1];
 if rid is null then
  if p_expected_version<>0 then raise exception 'Event information changed; refresh before saving';end if;
  if (select count(*) from toolbox_private.event_information where unit_id=p_unit_id)>=3000 then raise exception 'Event information capacity reached';end if;
  insert into toolbox_private.event_information(unit_id,body_html,updated_by) values(p_unit_id,p_body_html,auth.uid()) returning id into rid;
 else
  update toolbox_private.event_information set body_html=p_body_html,version=version+1,updated_at=clock_timestamp(),updated_by=auth.uid()
  where unit_id=p_unit_id and id=rid and version=p_expected_version;
  if not found then raise exception 'Event information changed; refresh before saving';end if;
 end if;
 insert into toolbox_private.event_information_aliases(unit_id,event_key,information_id)
 select p_unit_id,k,rid from unnest(g.keys) k on conflict(unit_id,event_key) do nothing;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'event_information.saved','event_information',rid);
 return public.get_toolbox_event_information(p_unit_id,p_event_key);
end;$$;
revoke all on function public.get_toolbox_event_information(uuid,text),public.save_toolbox_event_information(uuid,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_event_information(uuid,text),public.save_toolbox_event_information(uuid,text,text,integer) to authenticated;
commit;
