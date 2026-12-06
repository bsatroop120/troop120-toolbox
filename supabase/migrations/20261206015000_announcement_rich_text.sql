-- 150: Optional structured announcement formatting, retaining plain text and existing access rules.
begin;
alter table public.toolbox_announcements add column rich_body jsonb
 constraint announcement_rich_body_valid check(rich_body is null or
  (jsonb_typeof(rich_body)='array' and octet_length(rich_body::text)<=16000));

-- Edits by older clients must never leave stale formatted content. Formatting-only
-- changes also invalidate a member's previous login acknowledgment.
create or replace function toolbox_private.refresh_announcement_login_revision()
returns trigger language plpgsql set search_path='' as $$
begin
 if new.body is distinct from old.body and new.rich_body is not distinct from old.rich_body then
  new.rich_body:=null;
 end if;
 if (new.body,new.expires_at,new.login_important,new.rich_body) is distinct from
    (old.body,old.expires_at,old.login_important,old.rich_body) then
  new.login_revision:=gen_random_uuid();
 else
  new.login_revision:=old.login_revision;
 end if;
 return new;
end;$$;

create function public.save_toolbox_announcement_rich(p_unit_id uuid,p_announcement_id uuid,p_body text,p_expires_local timestamp without time zone,p_expected_body text,p_expected_expires_at timestamptz,p_login_important boolean,p_expected_revision uuid,p_rich_body jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
 if not public.can_manage_toolbox_announcements(p_unit_id) then raise exception 'Announcement management access required';end if;
 if p_rich_body is not null and (jsonb_typeof(p_rich_body)<>'array' or octet_length(p_rich_body::text)>16000) then
  raise exception 'Invalid announcement formatting';
 end if;
 -- The existing RPC performs all validation, locking, stale-revision checks and audit.
 v_id:=public.save_toolbox_announcement_with_login(p_unit_id,p_announcement_id,p_body,p_expires_local,p_expected_body,p_expected_expires_at,p_login_important,p_expected_revision);
 update public.toolbox_announcements set rich_body=p_rich_body
 where unit_id=p_unit_id and id=v_id and rich_body is distinct from p_rich_body;
 return v_id;
end;$$;

create or replace function public.get_toolbox_login_announcements(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if not toolbox_private.can_read_album_archive(p_unit_id) then raise exception 'Approved member access required';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'revision',a.login_revision,'body',a.body,'rich_body',a.rich_body,'expires_at',a.expires_at) order by a.created_at desc,a.id)
 from public.toolbox_announcements a
 where a.unit_id=p_unit_id and a.login_important and (a.expires_at is null or a.expires_at>now())
 and not exists(select 1 from toolbox_private.login_announcement_acknowledgments k where k.unit_id=a.unit_id and k.profile_id=actor and k.announcement_id=a.id and k.revision=a.login_revision and (k.remind_at is null or k.remind_at>now()))),'[]'::jsonb);
end;$$;

revoke all on function public.save_toolbox_announcement_rich(uuid,uuid,text,timestamp without time zone,text,timestamptz,boolean,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_announcement_rich(uuid,uuid,text,timestamp without time zone,text,timestamptz,boolean,uuid,jsonb) to authenticated;
commit;
