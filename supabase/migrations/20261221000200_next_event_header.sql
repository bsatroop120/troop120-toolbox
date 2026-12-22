-- Store the Next Event header choice alongside existing event information.
-- NULL means use the portable title/type default; explicit true/false is a leader override.
begin;
alter table toolbox_private.event_information
 add column show_in_next_event boolean;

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
 return jsonb_build_object(
  'body_html',coalesce(r.body_html,''),'version',coalesce(r.version,0),'updated_at',r.updated_at,
  'can_edit',toolbox_private.has_staff_access(p_unit_id,false),
  'show_in_next_event',r.show_in_next_event,
  'packing_list',case when coalesce(toolbox_private.can_read_album_archive(p_unit_id),false)
   then (select jsonb_build_object('id',l.id,'title',coalesce(l.display_title,l.title),'category',l.category)
         from public.toolbox_packing_lists l where l.id=r.packing_list_id and l.unit_id=p_unit_id)
   else null end);
end;$$;

-- Keep header choices scoped to event aliases the signed-in unit member may see.
create function public.get_toolbox_next_event_settings(p_unit_id uuid,p_event_keys text[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 if p_event_keys is null or cardinality(p_event_keys)>500 or exists(
   select 1 from unnest(p_event_keys) k where k is null or char_length(k)<1 or char_length(k)>2000
 ) then raise exception 'Invalid event list';end if;
 select coalesce(jsonb_object_agg(a.event_key,i.show_in_next_event),'{}'::jsonb) into result
 from toolbox_private.event_information_aliases a
 join toolbox_private.event_information i on i.unit_id=a.unit_id and i.id=a.information_id
 where a.unit_id=p_unit_id and a.event_key=any(p_event_keys) and i.show_in_next_event is not null
   and toolbox_private.rsvp_setup_visible(p_unit_id,split_part(a.event_key,':',1));
 return result;
end;$$;

-- Wrap the established optimistic saves so event text, packing selection and
-- header choice commit or roll back together under the existing staff checks.
create function public.save_toolbox_event_information_with_next_event(
 p_unit_id uuid,p_event_key text,p_body_html text,p_expected_version integer,p_show_in_next_event boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid;
begin
 if p_show_in_next_event is null then raise exception 'Invalid event information';end if;
 perform public.save_toolbox_event_information(p_unit_id,p_event_key,p_body_html,p_expected_version);
 select information_id into rid from toolbox_private.event_information_aliases
  where unit_id=p_unit_id and event_key=p_event_key;
 if rid is null then raise exception 'Calendar event unavailable';end if;
 update toolbox_private.event_information set show_in_next_event=p_show_in_next_event
  where unit_id=p_unit_id and id=rid;
 return public.get_toolbox_event_information(p_unit_id,p_event_key);
end;$$;

create function public.save_toolbox_event_information_with_packing_and_next_event(
 p_unit_id uuid,p_event_key text,p_body_html text,p_expected_version integer,p_packing_list_id uuid,p_show_in_next_event boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid;
begin
 if p_show_in_next_event is null then raise exception 'Invalid event information';end if;
 perform public.save_toolbox_event_information_with_packing(p_unit_id,p_event_key,p_body_html,p_expected_version,p_packing_list_id);
 select information_id into rid from toolbox_private.event_information_aliases
  where unit_id=p_unit_id and event_key=p_event_key;
 if rid is null then raise exception 'Calendar event unavailable';end if;
 update toolbox_private.event_information set show_in_next_event=p_show_in_next_event
  where unit_id=p_unit_id and id=rid;
 return public.get_toolbox_event_information(p_unit_id,p_event_key);
end;$$;

revoke all on function public.get_toolbox_next_event_settings(uuid,text[]),
 public.save_toolbox_event_information_with_next_event(uuid,text,text,integer,boolean),
 public.save_toolbox_event_information_with_packing_and_next_event(uuid,text,text,integer,uuid,boolean)
 from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_next_event_settings(uuid,text[]),
 public.save_toolbox_event_information_with_next_event(uuid,text,text,integer,boolean),
 public.save_toolbox_event_information_with_packing_and_next_event(uuid,text,text,integer,uuid,boolean)
 to authenticated;
commit;
