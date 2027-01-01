-- Patrol-authorized event details, limited to saved eligible patrol opportunities.
create or replace function public.get_toolbox_patrol_attendance_report(p_unit_id uuid,p_patrol_id uuid,p_first date,p_last date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or toolbox_private.can_read_meal_patrol(p_unit_id,p_patrol_id) is not true
 then raise exception 'Patrol access required' using errcode='42501';end if;
 if p_first is null or p_last is null or p_first>p_last or p_first<'1900-01-01'::date or p_last>(now() at time zone 'America/New_York')::date
 then raise exception 'Invalid report period' using errcode='22023';end if;
 with members as materialized (
 select m.id,m.display_name from public.patrol_members pm join public.members m on m.unit_id=pm.unit_id and m.id=pm.member_id
 where pm.unit_id=p_unit_id and pm.patrol_id=p_patrol_id and m.active and m.member_type='youth'
 ), opportunities as materialized (
 select * from toolbox_private.attendance_opportunities(p_unit_id,p_first,p_last)
 ), totals as (
 select e.sheet_id,e.event_date,e.title,e.code,e.name,e.matched,e.override_type,e.event_type,e.meeting,
 count(*) filter(where e.status='present') attended,count(*) total,
 coalesce(jsonb_agg(e.display_name order by lower(e.display_name),e.member_id) filter(where e.status='present'),'[]'::jsonb) attended_scouts,
 coalesce(jsonb_agg(e.display_name order by lower(e.display_name),e.member_id) filter(where e.status='absent'),'[]'::jsonb) absent_scouts
 from opportunities e where e.patrol_id=p_patrol_id::text group by 1,2,3,4,5,6,7,8,9
 )
 select jsonb_build_object('types',toolbox_private.annual_catalog_for_unit(p_unit_id)->'types',
 'members',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'name',m.display_name) order by lower(m.display_name),m.id) from members m),'[]'::jsonb),
 'rows',coalesce((select jsonb_agg(to_jsonb(e)-array['display_name','patrol_id','patrol_name','event_date']||jsonb_build_object('date',e.event_date) order by e.event_date desc,e.title,e.sheet_id,e.member_id)
 from opportunities e join members m on m.id::text=e.member_id),'[]'::jsonb),
 'history',coalesce((select jsonb_agg(to_jsonb(t)-'event_date'||jsonb_build_object('date',t.event_date) order by t.event_date desc,t.title,t.sheet_id) from totals t),'[]'::jsonb))
 into result;
 return result;
end;$$;
