-- 111: Optional Eastern-time expiration for troop announcements.
begin;
alter table public.toolbox_announcements add column expires_at timestamptz
 check(expires_at is null or (expires_at>=timestamptz '2000-01-01 00:00:00+00' and expires_at<timestamptz '2201-01-01 00:00:00+00'));
alter policy announcements_read_member on public.toolbox_announcements
 using (toolbox_private.can_read_album_archive(unit_id) and
 (expires_at is null or expires_at>now() or public.can_manage_toolbox_announcements(unit_id)));
create function public.save_toolbox_announcement(p_unit_id uuid,p_announcement_id uuid,p_body text,p_expires_local timestamp without time zone,p_expected_body text,p_expected_expires_at timestamptz)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_body text:=btrim(regexp_replace(p_body,'[[:space:]]+',' ','g')); v_expiry timestamptz; prior public.toolbox_announcements%rowtype; v_active boolean;
begin
 if not public.can_manage_toolbox_announcements(p_unit_id) then raise exception 'Announcement management access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not public.can_manage_toolbox_announcements(p_unit_id) then raise exception 'Announcement management access required';end if;
 if v_body is null or char_length(v_body) not between 1 and 240 or v_body ~ '[[:cntrl:]]' then raise exception 'Enter an announcement of 1 to 240 characters';end if;
 if p_expires_local is not null then
  if p_expires_local<timestamp '2000-01-01' or p_expires_local>=timestamp '2201-01-01' then raise exception 'Choose a valid expiration date and time';end if;
  v_expiry:=p_expires_local at time zone 'America/New_York';
  if (v_expiry at time zone 'America/New_York')<>p_expires_local then raise exception 'That Eastern Time does not exist due to daylight saving time';end if;
 end if;
 v_active:=v_expiry is null or v_expiry>now();
 if p_announcement_id is not null then
  select * into prior from public.toolbox_announcements where unit_id=p_unit_id and id=p_announcement_id;
  if not found or prior.body is distinct from p_expected_body or prior.expires_at is distinct from p_expected_expires_at then raise exception 'Announcement changed; reload before editing';end if;
 elsif (select count(*) from public.toolbox_announcements where unit_id=p_unit_id)>=300 then
  raise exception 'Announcement archive full; remove an old announcement (maximum 300)';
 end if;
 if v_active and (select count(*) from public.toolbox_announcements where unit_id=p_unit_id and id is distinct from p_announcement_id and (expires_at is null or expires_at>now()))>=30 then
  raise exception 'Maximum 30 active announcements';
 end if;
 if p_announcement_id is null then
  insert into public.toolbox_announcements(unit_id,body,expires_at) values(p_unit_id,v_body,v_expiry) returning id into v_id;
 else
  update public.toolbox_announcements set body=v_body,expires_at=v_expiry where unit_id=p_unit_id and id=p_announcement_id returning id into v_id;
 end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),case when p_announcement_id is null then 'announcement.added' else 'announcement.updated' end,'announcement',v_id);
 return v_id;
end;$$;
revoke all on function public.save_toolbox_announcement(uuid,uuid,text,timestamp without time zone,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_announcement(uuid,uuid,text,timestamp without time zone,text,timestamptz) to authenticated;
-- Preserve legacy clients, including the original administrator-only endpoint.
create or replace function public.add_toolbox_leadership_announcement(p_unit_id uuid,p_body text)
returns uuid language plpgsql security definer set search_path='' as $$
begin
 return public.save_toolbox_announcement(p_unit_id,null,p_body,null,null,null);
end;$$;
create or replace function public.add_toolbox_announcement(p_unit_id uuid,p_body text)
returns uuid language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not toolbox_private.has_staff_access(p_unit_id,true) or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120') then raise exception 'Administrator access required';end if;
 return public.save_toolbox_announcement(p_unit_id,null,p_body,null,null,null);
end;$$;
commit;
