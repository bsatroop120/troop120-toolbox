-- 117: Independent, opt-in notification preferences. No delivery or history backfill.
create table public.toolbox_notification_preferences(
 unit_id uuid not null references public.units(id) on delete restrict,
 profile_id uuid not null references public.profiles(id) on delete cascade,
 category text not null check(category in ('new_event','event_change','event_reminder','announcement','new_post','post_comment','chat_message','rsvp_reminder','system_update')),
 email_enabled boolean not null default false,
 push_enabled boolean not null default false,
 updated_at timestamptz not null default clock_timestamp(),
 primary key(unit_id,profile_id,category)
);
alter table public.toolbox_notification_preferences enable row level security;
revoke all on public.toolbox_notification_preferences from public,anon,authenticated;
grant select on public.toolbox_notification_preferences to authenticated;
create policy notification_preferences_read_own on public.toolbox_notification_preferences for select to authenticated
 using(profile_id=auth.uid() and toolbox_private.can_read_album_archive(unit_id));
create function public.save_toolbox_notification_preference(p_unit_id uuid,p_category text,p_channel text,p_enabled boolean)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or not coalesce(toolbox_private.can_read_album_archive(p_unit_id),false)
   or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
 then raise exception 'Active troop membership required';end if;
 if p_category is null or p_category not in ('new_event','event_change','event_reminder','announcement','new_post','post_comment','chat_message','rsvp_reminder','system_update')
   or p_channel is null or p_channel not in ('email','push') or p_enabled is null
 then raise exception 'Invalid notification preference';end if;
 insert into public.toolbox_notification_preferences(unit_id,profile_id,category,email_enabled,push_enabled)
 values(p_unit_id,actor,p_category,p_channel='email' and p_enabled,p_channel='push' and p_enabled)
 on conflict(unit_id,profile_id,category) do update set
 email_enabled=case when p_channel='email' then p_enabled else toolbox_notification_preferences.email_enabled end,
 push_enabled=case when p_channel='push' then p_enabled else toolbox_notification_preferences.push_enabled end,
 updated_at=clock_timestamp();
end;
$$;
revoke all on function public.save_toolbox_notification_preference(uuid,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_notification_preference(uuid,text,text,boolean) to authenticated;
