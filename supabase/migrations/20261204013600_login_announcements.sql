-- 136: Important announcements at sign-in, with private account-specific acknowledgments.
begin;
alter table public.toolbox_announcements add column login_important boolean not null default false;
alter table public.toolbox_announcements add column login_revision uuid not null default gen_random_uuid();

-- A changed message, expiry, or priority is a new revision even through older clients.
create function toolbox_private.refresh_announcement_login_revision()
returns trigger language plpgsql set search_path='' as $$
begin
 if (new.body,new.expires_at,new.login_important) is distinct from (old.body,old.expires_at,old.login_important) then
  new.login_revision:=gen_random_uuid();
 else
  new.login_revision:=old.login_revision;
 end if;
 return new;
end;$$;
revoke all on function toolbox_private.refresh_announcement_login_revision() from public,anon,authenticated,service_role;
create trigger announcement_login_revision before update on public.toolbox_announcements
 for each row execute function toolbox_private.refresh_announcement_login_revision();

create table toolbox_private.login_announcement_acknowledgments(
 unit_id uuid not null references public.units(id) on delete cascade,
 profile_id uuid not null references public.profiles(id) on delete cascade,
 announcement_id uuid not null references public.toolbox_announcements(id) on delete cascade,
 revision uuid not null,
 primary key(unit_id,profile_id,announcement_id)
);
create index login_announcement_acknowledgments_announcement_idx on toolbox_private.login_announcement_acknowledgments(announcement_id);
alter table toolbox_private.login_announcement_acknowledgments enable row level security;
revoke all on toolbox_private.login_announcement_acknowledgments from public,anon,authenticated,service_role;

-- Preserve all existing announcement validation, limits, audit events and manager roles.
create function public.save_toolbox_announcement_with_login(p_unit_id uuid,p_announcement_id uuid,p_body text,p_expires_local timestamp without time zone,p_expected_body text,p_expected_expires_at timestamptz,p_login_important boolean,p_expected_revision uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
 if not public.can_manage_toolbox_announcements(p_unit_id) then raise exception 'Announcement management access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not public.can_manage_toolbox_announcements(p_unit_id) then raise exception 'Announcement management access required';end if;
 if p_login_important is null then raise exception 'Choose announcement priority';end if;
 if p_announcement_id is not null and not exists(select 1 from public.toolbox_announcements where unit_id=p_unit_id and id=p_announcement_id and login_revision=p_expected_revision) then
  raise exception 'Announcement changed; reload before editing';
 end if;
 v_id:=public.save_toolbox_announcement(p_unit_id,p_announcement_id,p_body,p_expires_local,p_expected_body,p_expected_expires_at);
 update public.toolbox_announcements set login_important=p_login_important where unit_id=p_unit_id and id=v_id and login_important is distinct from p_login_important;
 return v_id;
end;$$;

create function public.get_toolbox_login_announcements(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if not toolbox_private.can_read_album_archive(p_unit_id) then raise exception 'Approved member access required';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'revision',a.login_revision,'body',a.body,'expires_at',a.expires_at) order by a.created_at desc,a.id)
 from public.toolbox_announcements a
 where a.unit_id=p_unit_id and a.login_important and (a.expires_at is null or a.expires_at>now())
 and not exists(select 1 from toolbox_private.login_announcement_acknowledgments k where k.unit_id=a.unit_id and k.profile_id=actor and k.announcement_id=a.id and k.revision=a.login_revision)),'[]'::jsonb);
end;$$;

create function public.ack_toolbox_login_announcements(p_unit_id uuid,p_items jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); saved integer;
begin
 if not toolbox_private.can_read_album_archive(p_unit_id) then raise exception 'Approved member access required';end if;
 if p_items is null or jsonb_typeof(p_items)<>'array' then raise exception 'Invalid announcement acknowledgments';end if;
 if jsonb_array_length(p_items)>30 then raise exception 'Invalid announcement acknowledgments';end if;
 -- Serialize against announcement edits; never acknowledge newer revisions not displayed.
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.can_read_album_archive(p_unit_id) then raise exception 'Approved member access required';end if;
 insert into toolbox_private.login_announcement_acknowledgments(unit_id,profile_id,announcement_id,revision)
 select distinct a.unit_id,actor,a.id,a.login_revision
 from jsonb_to_recordset(p_items) as supplied(id uuid,revision uuid)
 join public.toolbox_announcements a on a.id=supplied.id and a.login_revision=supplied.revision
 where a.unit_id=p_unit_id and a.login_important and (a.expires_at is null or a.expires_at>now())
 on conflict(unit_id,profile_id,announcement_id) do update set revision=excluded.revision;
 get diagnostics saved=row_count;
 return saved;
end;$$;
revoke all on function public.save_toolbox_announcement_with_login(uuid,uuid,text,timestamp without time zone,text,timestamptz,boolean,uuid),public.get_toolbox_login_announcements(uuid),public.ack_toolbox_login_announcements(uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_announcement_with_login(uuid,uuid,text,timestamp without time zone,text,timestamptz,boolean,uuid),public.get_toolbox_login_announcements(uuid),public.ack_toolbox_login_announcements(uuid,jsonb) to authenticated;
commit;
