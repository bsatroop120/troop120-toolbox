-- 134: Member-only Google Photos contribution destination.
begin;
create table toolbox_private.photo_upload_settings(
 unit_id uuid primary key references public.units(id) on delete cascade,
 album_url text not null check(length(album_url)<=2048 and album_url ~ '^https://(photos[.]app[.]goo[.]gl/[A-Za-z0-9_-]+|goo[.]gl/photos/[A-Za-z0-9_-]+|photos[.]google[.]com/share/[A-Za-z0-9_-]+([?]key=[A-Za-z0-9_-]+)?)$')
);
alter table toolbox_private.photo_upload_settings enable row level security;
revoke all on toolbox_private.photo_upload_settings from public,anon,authenticated,service_role;

create function public.get_toolbox_photo_upload_url(p_unit_id uuid)
returns text language plpgsql stable security definer set search_path='' as $$
begin
 if not toolbox_private.can_read_album_archive(p_unit_id) then raise exception 'Approved member access required';end if;
 return (select s.album_url from toolbox_private.photo_upload_settings s where s.unit_id=p_unit_id);
end;$$;

create function public.save_toolbox_photo_upload_url(p_unit_id uuid,p_album_url text)
returns void language plpgsql security definer set search_path='' as $$
declare cleaned text:=nullif(btrim(p_album_url),'');
begin
 if not toolbox_private.can_read_album_archive(p_unit_id) or not toolbox_private.has_staff_access(p_unit_id,true) then raise exception 'Administrator access required';end if;
 if cleaned is null then
  delete from toolbox_private.photo_upload_settings where unit_id=p_unit_id;
 else
  insert into toolbox_private.photo_upload_settings(unit_id,album_url) values(p_unit_id,cleaned)
  on conflict(unit_id) do update set album_url=excluded.album_url;
 end if;
 -- Audit the configuration change, not the contribution link.
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'photos.upload_link_updated','unit',p_unit_id);
end;$$;
revoke all on function public.get_toolbox_photo_upload_url(uuid),public.save_toolbox_photo_upload_url(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_photo_upload_url(uuid),public.save_toolbox_photo_upload_url(uuid,text) to authenticated;
commit;
