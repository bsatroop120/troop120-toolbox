-- Keep the existing private pilot allowlist reusable for recipient selection.
create function toolbox_private.posts_chat_actor_allowed(p_unit_id uuid,p_actor uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select p_actor is not null and exists(
  select 1 from auth.users a
  join public.member_accounts ma on ma.profile_id=a.id and ma.unit_id=p_unit_id
  join public.members m on m.id=ma.member_id and m.unit_id=ma.unit_id
  join public.units u on u.id=ma.unit_id
  where a.id=p_actor and a.email_confirmed_at is not null
  and pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(lower(btrim(a.email)),'UTF8')),'hex') in (
   'f8922bd1a4378d4c3da8897503c143560da60ef59c97217f703f06324be28095',
   'a0afec256e6c60f916d2db0aa95200f369f6e154e70d8f24494c7fdeb3fbb383',
   '2f0664a269b6a917334562a078a0d9fbe640cf936f5ad7fc97f83e7bee272782'
  )
  and u.slug='troop-120' and m.active and m.member_type='adult'
  and exists(select 1 from public.user_roles r where r.unit_id=ma.unit_id and r.profile_id=a.id and r.role_code in ('admin','leader','parent'))
 );
$$;

create or replace function toolbox_private.posts_chat_access(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select toolbox_private.posts_chat_actor_allowed(p_unit_id,auth.uid());
$$;
revoke all on function toolbox_private.posts_chat_actor_allowed(uuid,uuid) from public,anon,authenticated,service_role;

-- Only opaque change signals are published. In particular, a deleted row's
-- replica identity contains a random UUID, with no member or conversation ID.
create table public.toolbox_communication_signal(
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  revision bigint not null default 1,
  unique(unit_id,profile_id)
);
alter table public.toolbox_communication_signal enable row level security;
revoke all on public.toolbox_communication_signal from public,anon,authenticated,service_role;
grant select on public.toolbox_communication_signal to authenticated;

create function toolbox_private.can_read_communication_signal(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select toolbox_private.troop_posts_access(p_unit_id);
$$;
revoke all on function toolbox_private.can_read_communication_signal(uuid) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.can_read_communication_signal(uuid) to authenticated;
create policy communication_signal_own on public.toolbox_communication_signal for select to authenticated
  using(profile_id=(select auth.uid()) and toolbox_private.can_read_communication_signal(unit_id));

create function toolbox_private.signal_communication_change()
returns trigger language plpgsql security definer set search_path='' as $$
declare recipients uuid[]; is_troop_post boolean;
begin
  case tg_table_name
    when 'chat_room_messages' then
      if not toolbox_private.chat_room_safe(new.unit_id,new.room_id) then return null; end if;
      select array_agg(a.profile_id) into recipients
      from toolbox_private.chat_room_members m
      join toolbox_private.chat_eligible_accounts(new.unit_id) a
        on a.member_id=m.member_id and a.profile_id=m.profile_id
      where m.unit_id=new.unit_id and m.room_id=new.room_id and new.created_at>=m.joined_at;
    when 'chat_room_members' then
      if new.read_through<=old.read_through then return null; end if;
      recipients:=array[new.profile_id];
    when 'posts_chat_read_state' then
      if tg_op='UPDATE' and
        (new.post_through,new.chat_through,new.troop_post_through)
        is not distinct from (old.post_through,old.chat_through,old.troop_post_through)
      then return null; end if;
      recipients:=array[new.profile_id];
    else
      if tg_table_name='post_moderation' then
        select p.troop_visible into is_troop_post
        from toolbox_private.posts_chat_entries p where p.unit_id=new.unit_id and p.id=new.post_id;
      else
        is_troop_post:=new.troop_visible;
      end if;
      select array_agg(a.profile_id) into recipients
      from toolbox_private.chat_eligible_accounts(new.unit_id) a
      where is_troop_post or toolbox_private.posts_chat_actor_allowed(new.unit_id,a.profile_id);
  end case;

  insert into public.toolbox_communication_signal as signal(unit_id,profile_id)
  select distinct new.unit_id,p from unnest(recipients) p order by p
  on conflict(unit_id,profile_id) do update set revision=signal.revision+1;
  return null;
end;
$$;
revoke all on function toolbox_private.signal_communication_change() from public,anon,authenticated,service_role;

create trigger communication_room_message_signal after insert on toolbox_private.chat_room_messages
  for each row execute function toolbox_private.signal_communication_change();
create trigger communication_room_read_signal after update of read_through on toolbox_private.chat_room_members
  for each row execute function toolbox_private.signal_communication_change();
create trigger communication_post_signal after insert on toolbox_private.posts_chat_entries
  for each row execute function toolbox_private.signal_communication_change();
create trigger communication_post_read_signal after insert or update on toolbox_private.posts_chat_read_state
  for each row execute function toolbox_private.signal_communication_change();
create trigger communication_moderation_signal after insert on toolbox_private.post_moderation
  for each row execute function toolbox_private.signal_communication_change();

do $$
begin
  -- Supabase already provides this publication. A disposable PostgreSQL test
  -- database starts without it.
  if not exists(select 1 from pg_publication where pubname='supabase_realtime') then
    execute 'create publication supabase_realtime with (publish = ''insert, update'')';
  end if;
  if not exists(select 1 from pg_publication_tables
    where pubname='supabase_realtime' and schemaname='public' and tablename='toolbox_communication_signal')
  then
    execute 'alter publication supabase_realtime add table public.toolbox_communication_signal';
  end if;
end;
$$;
