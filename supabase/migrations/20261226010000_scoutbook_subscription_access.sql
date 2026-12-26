begin;
-- Only active, approved members of the requested unit can retrieve its feed.
create function public.get_toolbox_scoutbook_subscription(p_unit_id uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not toolbox_private.can_read_album_archive(p_unit_id) then
    raise exception 'Unit membership required' using errcode = '42501';
  end if;
  return (select s.feed_url from toolbox_private.scoutbook_calendar_settings s
          where s.unit_id = p_unit_id and s.enabled);
end; $$;
revoke all on function public.get_toolbox_scoutbook_subscription(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_toolbox_scoutbook_subscription(uuid) to authenticated;
commit;
