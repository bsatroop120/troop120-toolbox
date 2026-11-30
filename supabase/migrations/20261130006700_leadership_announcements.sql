-- 067: Announcement-only delegation to currently assigned SPL and ASPL.
-- Do not alter application roles, parent access, or direct table privileges.
create function public.can_manage_toolbox_announcements(p_unit_id uuid)
returns boolean language sql stable security definer set search_path=''
as $$
 select auth.uid() is not null
   and exists(select 1 from public.units u where u.id=p_unit_id and u.slug='troop-120')
   and (
     coalesce(toolbox_private.has_staff_access(p_unit_id,true),false)
     or exists(
       select 1
       from public.member_accounts ma
       join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id
         and m.active and m.member_type='youth'
       join public.toolbox_scout_responsibilities sr on sr.unit_id=m.unit_id and sr.member_id=m.id
       where ma.profile_id=(select auth.uid()) and ma.unit_id=p_unit_id
         and sr.position_code in ('senior-patrol-leader','assistant-senior-patrol-leader')
         and exists(select 1 from public.user_roles ur where ur.profile_id=ma.profile_id
           and ur.unit_id=ma.unit_id and ur.role_code='scout')
     )
   );
$$;
revoke all on function public.can_manage_toolbox_announcements(uuid) from public,anon,authenticated,service_role;
grant execute on function public.can_manage_toolbox_announcements(uuid) to authenticated;

create function public.add_toolbox_leadership_announcement(p_unit_id uuid,p_body text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_body text := btrim(regexp_replace(p_body,'[[:space:]]+',' ','g'));
begin
  if not public.can_manage_toolbox_announcements(p_unit_id)
  then raise exception 'Announcement management access required'; end if;
  -- Take the same unit row lock as membership and responsibility updates.
  -- The admin-only lifecycle helper is intentionally not callable by youth.
  perform 1 from public.units where id=p_unit_id for no key update;
  if not found then raise exception 'Announcement management access required';end if;
  if not public.can_manage_toolbox_announcements(p_unit_id)
  then raise exception 'Announcement management access required'; end if;
  if v_body is null or char_length(v_body) not between 1 and 240 or v_body ~ '[[:cntrl:]]'
  then raise exception 'Enter an announcement of 1 to 240 characters'; end if;
  if (select count(*) from public.toolbox_announcements where unit_id=p_unit_id)>=30
  then raise exception 'Remove an old announcement before adding another (maximum 30)'; end if;
  insert into public.toolbox_announcements(unit_id,body)
    values(p_unit_id,v_body) returning id into v_id;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'announcement.added','announcement',v_id);
  return v_id;
end;
$$;

create function public.remove_toolbox_leadership_announcement(p_unit_id uuid,p_announcement_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if not public.can_manage_toolbox_announcements(p_unit_id)
  then raise exception 'Announcement management access required'; end if;
  -- Take the same unit row lock as membership and responsibility updates.
  -- The admin-only lifecycle helper is intentionally not callable by youth.
  perform 1 from public.units where id=p_unit_id for no key update;
  if not found then raise exception 'Announcement management access required';end if;
  if not public.can_manage_toolbox_announcements(p_unit_id)
  then raise exception 'Announcement management access required'; end if;
  delete from public.toolbox_announcements
    where unit_id=p_unit_id and id=p_announcement_id;
  if not found then raise exception 'Announcement not found'; end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'announcement.removed','announcement',p_announcement_id);
  return true;
end;
$$;


revoke all on function public.add_toolbox_leadership_announcement(uuid,text),public.remove_toolbox_leadership_announcement(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.add_toolbox_leadership_announcement(uuid,text),public.remove_toolbox_leadership_announcement(uuid,uuid) to authenticated;
