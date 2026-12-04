-- 135: Return a single consistent breakdown and total using existing read cursors.
begin;
create function public.get_toolbox_communication_unread_details(p_unit_id uuid,p_kind text default null,p_through bigint default null,p_room_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); counts jsonb; room_counts jsonb; managed_count bigint; pilot_count bigint;
begin
 if not toolbox_private.troop_posts_access(p_unit_id) then raise exception 'Approved member access required';end if;
 if (p_kind is null)<>(p_through is null)
 or (p_kind is not null and p_kind not in ('post','chat','room'))
 or (p_kind is not distinct from 'room')<>(p_room_id is not null)
 or (p_through is not null and p_through<=0) then raise exception 'Invalid read cursor';end if;
 if p_kind='room' then
  -- Only an eligible, currently supervised participant can acknowledge a
  -- real message from their own membership's visible history.
  update toolbox_private.chat_room_members m set read_through=greatest(m.read_through,p_through)
  where m.unit_id=p_unit_id and m.room_id=p_room_id and m.profile_id=actor
   and m.read_through<p_through
   and exists(select 1 from toolbox_private.chat_eligible_accounts(p_unit_id) a where a.member_id=m.member_id and a.profile_id=actor)
   and toolbox_private.chat_room_safe(p_unit_id,m.room_id)
   and exists(select 1 from toolbox_private.chat_room_messages q where q.unit_id=m.unit_id and q.room_id=m.room_id and q.id=p_through and q.created_at>=m.joined_at);
  counts:=public.get_toolbox_troop_post_unread(p_unit_id);
 elsif p_kind='chat' and not toolbox_private.posts_chat_access(p_unit_id) then
  counts:=public.get_toolbox_troop_post_unread(p_unit_id);
 else
  counts:=public.get_toolbox_troop_post_unread(p_unit_id,p_kind,p_through);
 end if;
 select coalesce(jsonb_object_agg(q.room_id::text,q.unread),'{}'::jsonb),coalesce(sum(q.unread),0)::bigint
 into room_counts,managed_count
 from (
  select m.room_id,count(*) as unread
  from toolbox_private.chat_room_members m
  join toolbox_private.chat_eligible_accounts(p_unit_id) a on a.member_id=m.member_id and a.profile_id=m.profile_id
  join toolbox_private.chat_room_messages q on q.unit_id=m.unit_id and q.room_id=m.room_id
  where m.unit_id=p_unit_id and m.profile_id=actor and q.id>m.read_through and q.created_at>=m.joined_at
  and q.sender_id is distinct from actor and toolbox_private.chat_room_safe(p_unit_id,m.room_id)
  group by m.room_id
 ) q;
 pilot_count:=(counts->>'chat')::bigint;
 if pilot_count>0 then
  room_counts:=room_counts||jsonb_build_object('pilot-testing-group',pilot_count);
 end if;
 return jsonb_build_object('post',(counts->>'post')::bigint,'chat',pilot_count+managed_count,'rooms',room_counts);
end;$$;
revoke all on function public.get_toolbox_communication_unread_details(uuid,text,bigint,uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_communication_unread_details(uuid,text,bigint,uuid) to authenticated;
commit;
