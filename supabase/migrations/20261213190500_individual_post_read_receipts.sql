-- Private account-specific post receipts; retain the legacy cursor as a frozen baseline.
create table toolbox_private.troop_post_read_baselines (
 unit_id uuid not null references public.units(id) on delete restrict,
 profile_id uuid not null references public.profiles(id) on delete cascade,
 read_through bigint not null default 0 check(read_through>=0),
 primary key(unit_id,profile_id)
);
create table toolbox_private.troop_post_read_receipts (
 unit_id uuid not null,
 profile_id uuid not null,
 post_id bigint not null references toolbox_private.posts_chat_entries(id) on delete cascade,
 primary key(unit_id,profile_id,post_id),
 foreign key(unit_id,profile_id) references toolbox_private.troop_post_read_baselines(unit_id,profile_id) on delete cascade
);
alter table toolbox_private.troop_post_read_baselines enable row level security;
alter table toolbox_private.troop_post_read_receipts enable row level security;
revoke all on toolbox_private.troop_post_read_baselines,toolbox_private.troop_post_read_receipts from public,anon,authenticated,service_role;

create function public.get_toolbox_communication_unread_details_v2(p_unit_id uuid,p_kind text default null,p_through bigint default null,p_room_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); baseline bigint; counts jsonb; unread_ids jsonb;
begin
 if actor is null or not toolbox_private.troop_posts_access(p_unit_id) then raise exception 'Approved member access required';end if;
 if (p_kind is null)<>(p_through is null)
 or (p_kind is not null and p_kind not in ('post','chat','room'))
 or (p_kind is not distinct from 'room')<>(p_room_id is not null)
 or (p_through is not null and p_through<=0) then raise exception 'Invalid read cursor';end if;
 insert into toolbox_private.troop_post_read_baselines(unit_id,profile_id,read_through)
 values(p_unit_id,actor,coalesce((select s.troop_post_through from toolbox_private.posts_chat_read_state s where s.unit_id=p_unit_id and s.profile_id=actor),0))
 on conflict(unit_id,profile_id) do nothing;
 select b.read_through into strict baseline from toolbox_private.troop_post_read_baselines b where b.unit_id=p_unit_id and b.profile_id=actor;
 if p_kind='post' then
  insert into toolbox_private.troop_post_read_receipts(unit_id,profile_id,post_id)
  select e.unit_id,actor,e.id from toolbox_private.posts_chat_entries e
  where e.unit_id=p_unit_id and e.id=p_through and e.kind='post' and e.troop_visible
   and e.id>baseline and e.sender_id is distinct from actor
   and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=e.unit_id and z.post_id=e.id)
  on conflict do nothing;
  counts:=public.get_toolbox_communication_unread_details(p_unit_id);
 else
  counts:=public.get_toolbox_communication_unread_details(p_unit_id,p_kind,p_through,p_room_id);
 end if;
 select coalesce(jsonb_agg(e.id order by e.id desc),'[]'::jsonb) into unread_ids
 from toolbox_private.posts_chat_entries e
 where e.unit_id=p_unit_id and e.kind='post' and e.troop_visible and e.id>baseline
  and e.sender_id is distinct from actor
  and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=e.unit_id and z.post_id=e.id)
  and not exists(select 1 from toolbox_private.troop_post_read_receipts r where r.unit_id=e.unit_id and r.profile_id=actor and r.post_id=e.id);
 return counts||jsonb_build_object('post',jsonb_array_length(unread_ids),'post_ids',unread_ids);
end;$$;
revoke all on function public.get_toolbox_communication_unread_details_v2(uuid,text,bigint,uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_communication_unread_details_v2(uuid,text,bigint,uuid) to authenticated;
