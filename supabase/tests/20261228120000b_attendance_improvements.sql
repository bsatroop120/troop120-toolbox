begin;
do $$
declare c jsonb;
begin
 c:=toolbox_private.attendance_counts('[{"status":"present"},{"status":"absent"},{"status":"excused"},{"status":"unmarked"}]');
 if c is distinct from '{"present":1,"absent":1,"excused":1,"unmarked":1}'::jsonb then raise exception 'Incorrect counts';end if;
 if toolbox_private.attendance_adult_access(gen_random_uuid(),true) then raise exception 'Unauthorized adult edit';end if;
 if has_function_privilege('authenticated','toolbox_private.attendance_counts(jsonb)','EXECUTE') or has_function_privilege('authenticated','toolbox_private.attendance_adult_access(uuid,boolean)','EXECUTE') then raise exception 'Unexpected internal grant';end if;
end;$$;
set local role authenticated;
do $$
declare denied boolean:=false;
begin
 begin perform public.get_toolbox_attendance_adults(gen_random_uuid(),null);exception when others then denied:=true;end;
 if not denied then raise exception 'Cross-unit adult roster exposed';end if;
end;$$;
rollback;
