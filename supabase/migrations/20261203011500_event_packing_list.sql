-- 115: Optional event packing list, shared across existing event aliases.
-- Legacy event saves remain compatible and preserve the association.
begin;
alter table toolbox_private.event_information add column packing_list_id uuid;
alter table toolbox_private.event_information add constraint event_information_packing_list_fk foreign key(packing_list_id) references public.toolbox_packing_lists(id) on delete set null;
create index event_information_packing_list_idx on toolbox_private.event_information(packing_list_id);
create or replace function public.get_toolbox_event_information(p_unit_id uuid,p_event_key text)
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
 return jsonb_build_object('body_html',coalesce(r.body_html,''),'version',coalesce(r.version,0),'updated_at',r.updated_at,'can_edit',toolbox_private.has_staff_access(p_unit_id,false),'packing_list',case when coalesce(toolbox_private.can_read_album_archive(p_unit_id),false) then (select jsonb_build_object('id',l.id,'title',coalesce(l.display_title,l.title),'category',l.category) from public.toolbox_packing_lists l where l.id=r.packing_list_id and l.unit_id=p_unit_id) else null end);
end;$$;
create function public.save_toolbox_event_information_with_packing(p_unit_id uuid,p_event_key text,p_body_html text,p_expected_version integer,p_packing_list_id uuid)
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
 if p_packing_list_id is not null and (not coalesce(toolbox_private.can_read_album_archive(p_unit_id),false) or not exists(select 1 from public.toolbox_packing_lists where unit_id=p_unit_id and id=p_packing_list_id)) then raise exception 'Packing list unavailable';end if;
 select array_agg(distinct a.information_id) into ids from toolbox_private.event_information_aliases a where a.unit_id=p_unit_id and a.event_key=any(g.keys);
 if coalesce(cardinality(ids),0)>1 then raise exception 'Conflicting event information records';end if;
 rid:=ids[1];
 if rid is null then
  if p_expected_version<>0 then raise exception 'Event information changed; refresh before saving';end if;
  if (select count(*) from toolbox_private.event_information where unit_id=p_unit_id)>=3000 then raise exception 'Event information capacity reached';end if;
  insert into toolbox_private.event_information(unit_id,body_html,updated_by,packing_list_id) values(p_unit_id,p_body_html,auth.uid(),p_packing_list_id) returning id into rid;
 else
  update toolbox_private.event_information set body_html=p_body_html,packing_list_id=p_packing_list_id,version=version+1,updated_at=clock_timestamp(),updated_by=auth.uid()
  where unit_id=p_unit_id and id=rid and version=p_expected_version;
  if not found then raise exception 'Event information changed; refresh before saving';end if;
 end if;
 insert into toolbox_private.event_information_aliases(unit_id,event_key,information_id)
 select p_unit_id,k,rid from unnest(g.keys) k on conflict(unit_id,event_key) do nothing;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'event_information.saved','event_information',rid);
 return public.get_toolbox_event_information(p_unit_id,p_event_key);
end;$$;
revoke all on function public.save_toolbox_event_information_with_packing(uuid,text,text,integer,uuid) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_event_information_with_packing(uuid,text,text,integer,uuid) to authenticated;
commit;
