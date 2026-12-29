-- Count every eligible post and comment as unread activity. A receipt snapshots
-- activity on one post so later comments on that post remain unread.
alter table toolbox_private.troop_post_read_receipts
 add column activity_through bigint not null default 0;

update toolbox_private.troop_post_read_receipts r
set activity_through=coalesce((
 select max(e.id)
 from toolbox_private.posts_chat_entries e
 where e.unit_id=r.unit_id and e.troop_visible
  and (e.id=r.post_id or (e.kind='comment' and e.parent_id=r.post_id))
),0);

create or replace function public.get_toolbox_communication_unread_details_v2(p_unit_id uuid,p_kind text default null,p_through bigint default null,p_room_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); baseline bigint; counts jsonb; unread_ids jsonb; unread_total bigint;
begin
 if actor is null or not toolbox_private.troop_posts_access(p_unit_id) then raise exception 'Approved member access required';end if;
 if (p_kind is null)<>(p_through is null)
 or (p_kind is not null and p_kind not in ('post','post_activity','chat','room'))
 or (p_kind is not distinct from 'room')<>(p_room_id is not null)
 or (p_through is not null and p_through<=0) then raise exception 'Invalid read cursor';end if;

 -- Validate the displayed activity cursor under the same lock as post/comment sends.
 -- The receipt never advances beyond the supplied cursor, even if newer activity exists.
 if p_kind in ('post','post_activity') then
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('toolbox-posts-chat:'||p_unit_id::text,0));
  if not toolbox_private.troop_posts_access(p_unit_id) then raise exception 'Approved member access required';end if;
 end if;
 insert into toolbox_private.troop_post_read_baselines(unit_id,profile_id,read_through)
 values(p_unit_id,actor,coalesce((select s.troop_post_through from toolbox_private.posts_chat_read_state s where s.unit_id=p_unit_id and s.profile_id=actor),0))
 on conflict(unit_id,profile_id) do nothing;
 select b.read_through into strict baseline from toolbox_private.troop_post_read_baselines b where b.unit_id=p_unit_id and b.profile_id=actor;

 if p_kind in ('post','post_activity') then
  insert into toolbox_private.troop_post_read_receipts(unit_id,profile_id,post_id,activity_through)
  select p_unit_id,actor,p.id,e.id
  from toolbox_private.posts_chat_entries e
  join toolbox_private.posts_chat_entries p on p.unit_id=e.unit_id and p.id=case when e.kind='post' then e.id else e.parent_id end and p.kind='post' and p.troop_visible
  where e.unit_id=p_unit_id and e.id=p_through and e.troop_visible
   and (e.kind='post' or (p_kind='post_activity' and e.kind='comment'))
   and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=p.unit_id and z.post_id=p.id)
   and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=e.unit_id and z.post_id=e.id)
  on conflict(unit_id,profile_id,post_id) do update
   set activity_through=greatest(troop_post_read_receipts.activity_through,excluded.activity_through);
  counts:=public.get_toolbox_communication_unread_details(p_unit_id);
 else
  counts:=public.get_toolbox_communication_unread_details(p_unit_id,p_kind,p_through,p_room_id);
 end if;

 with activities as (
  select e.id,case when e.kind='post' then e.id else e.parent_id end as root_id
  from toolbox_private.posts_chat_entries e
  join toolbox_private.posts_chat_entries p on p.unit_id=e.unit_id and p.id=case when e.kind='post' then e.id else e.parent_id end and p.kind='post' and p.troop_visible
  where e.unit_id=p_unit_id and e.troop_visible and e.kind in ('post','comment') and e.id>baseline
   and e.sender_id is distinct from actor
   and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=e.unit_id and z.post_id=e.id)
   and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=p.unit_id and z.post_id=p.id)
   and not exists(select 1 from toolbox_private.troop_post_read_receipts r where r.unit_id=e.unit_id and r.profile_id=actor and r.post_id=p.id and e.id<=r.activity_through)
 )
 select count(*)::bigint,coalesce(jsonb_agg(distinct root_id order by root_id desc),'[]'::jsonb)
 into unread_total,unread_ids from activities;
 return counts||jsonb_build_object('post',unread_total,'post_ids',unread_ids);
end;$$;

revoke all on function public.get_toolbox_communication_unread_details_v2(uuid,text,bigint,uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_communication_unread_details_v2(uuid,text,bigint,uuid) to authenticated;
