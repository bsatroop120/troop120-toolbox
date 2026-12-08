-- Reuse existing verified chat supervisors automatically. No Event Chat roster
-- selection is required. Retain any female-supervisor requirement explicitly
-- configured on active managed chats; fail conservatively with no active room policy.
begin;
create or replace function toolbox_private.event_chat_safe(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select count(distinct v.member_id)>=2
 and (not coalesce((select bool_or(r.female_required)
   from toolbox_private.chat_rooms r where r.unit_id=p_unit_id and r.active),true)
   or coalesce(bool_or(v.female),false))
 from toolbox_private.event_chat_verified(p_unit_id) v;
$$;
commit;
