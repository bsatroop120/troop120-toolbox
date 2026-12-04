-- 137: Permanent deletion is distinct from pausing a supervised room.
begin;
create function public.delete_toolbox_chat_room(p_unit_id uuid,p_room_id uuid,p_expected_version integer)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not toolbox_private.chat_admin(p_unit_id) then raise exception 'Administrator access required';end if;
 -- Use the same serialization as room edits, pauses and message sends.
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.chat_admin(p_unit_id) then raise exception 'Administrator access required';end if;
 perform 1 from toolbox_private.chat_rooms where unit_id=p_unit_id and id=p_room_id and version=p_expected_version for update;
 if not found then raise exception 'Room changed or removed; refresh before deleting';end if;
 delete from toolbox_private.chat_room_messages where unit_id=p_unit_id and room_id=p_room_id;
 -- Room membership and each member's unread cursor cascade with the room.
 delete from toolbox_private.chat_rooms where unit_id=p_unit_id and id=p_room_id;
 if not found then raise exception 'Room changed or removed; refresh before deleting';end if;
 -- Retain only the existing administrative audit metadata, not message bodies.
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'chat_room.deleted','chat_room',p_room_id);
 return true;
end;$$;
revoke all on function public.delete_toolbox_chat_room(uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.delete_toolbox_chat_room(uuid,uuid,integer) to authenticated;
commit;
