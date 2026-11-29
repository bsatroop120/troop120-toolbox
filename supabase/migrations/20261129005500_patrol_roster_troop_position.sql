-- 055: authorized patrol roster with current troop position, no additional member IDs.
create function public.get_toolbox_patrol_roster_positions(p_unit_id uuid,p_patrol_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare p public.patrols%rowtype; result jsonb; manage boolean;
begin
  if not toolbox_private.can_read_meal_patrol(p_unit_id,p_patrol_id) then raise exception 'Patrol roster access required'; end if;
  select * into p from public.patrols where unit_id=p_unit_id and id=p_patrol_id;
  if not found then raise exception 'Patrol roster access required'; end if;
  manage:=p.active and toolbox_private.has_staff_access(p_unit_id,true);
  select coalesce(jsonb_agg(jsonb_build_object(
    'member_id',case when manage then m.id else null end,
    'display_name',m.display_name,
    'position',pm.patrol_position,
    'troop_position',sr.position_code
  ) order by case pm.patrol_position when 'patrol-leader' then 0 when 'assistant-patrol-leader' then 1 else 2 end,lower(m.display_name),m.id),'[]'::jsonb)
  into result
  from public.patrol_members pm join public.members m on m.unit_id=pm.unit_id and m.id=pm.member_id
  left join public.toolbox_scout_responsibilities sr on sr.unit_id=m.unit_id and sr.member_id=m.id
  where pm.unit_id=p_unit_id and pm.patrol_id=p_patrol_id and m.active and m.member_type='youth';
  return jsonb_build_object('patrol_id',p.id,'name',p.name,'active',p.active,'can_manage',manage,'members',result);
end;
$$;

revoke all on function public.get_toolbox_patrol_roster_positions(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_patrol_roster_positions(uuid,uuid) to authenticated;
