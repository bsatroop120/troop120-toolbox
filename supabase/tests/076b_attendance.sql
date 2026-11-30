-- 076B: rollback-only attendance, role isolation and version conflict.
begin;
do $$
declare u uuid; a uuid; m uuid; mode text; p uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('attendance.test.unit',u::text,true);
 insert into public.patrols(unit_id,name) values(u,'Fictional Attendance Patrol') returning id into p;
 foreach mode in array array['admin','leader','parent','scribe','spl','aspl','unassigned','inactive','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email) values(a,a::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(a,'Fictional Attendance '||mode);
  perform set_config('attendance.test.'||mode,a::text,true);
  if mode='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Fictional Attendance '||mode,case when mode in ('admin','leader','parent','inactive') then 'adult' else 'youth' end,mode<>'inactive') returning id into m;
  perform set_config('attendance.test.member_'||mode,m::text,true);
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code)
   values(a,u,case when mode='inactive' then 'admin' when mode in ('admin','leader','parent') then mode else 'scout' end);
  if mode in ('scribe','spl','aspl') then
   insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code)
   values(u,m,case mode when 'spl' then 'senior-patrol-leader' when 'aspl' then 'assistant-senior-patrol-leader' else 'scribe' end);
  end if;
  if mode='unassigned' then insert into public.patrol_members(unit_id,patrol_id,member_id) values(u,p,m);end if;
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('attendance.test.unit')::uuid; r jsonb; roster jsonb; statuses jsonb; mid uuid; mode text; denied boolean; scout uuid:=current_setting('attendance.test.member_unassigned')::uuid; expected boolean;
begin
 if has_table_privilege('anon','public.toolbox_attendance','SELECT') or has_table_privilege('authenticated','public.toolbox_attendance','INSERT,UPDATE,DELETE')
 or has_function_privilege('anon','public.save_toolbox_attendance(uuid,uuid,date,text,text,jsonb,integer)','EXECUTE')
 or has_function_privilege('anon','public.get_toolbox_attendance_roster(uuid)','EXECUTE') then raise exception 'FAIL: grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('attendance.test.scribe'),true);
 roster:=public.get_toolbox_attendance_roster(u);
 if not exists(select 1 from jsonb_array_elements(roster) a where a->>'member_id'=scout::text and a->>'patrol_name'='Fictional Attendance Patrol' and a->>'status'='unmarked')
 or exists(select 1 from jsonb_array_elements(roster) a where a->>'member_id'=current_setting('attendance.test.member_admin'))
 then raise exception 'FAIL: Scout roster';end if;
 select jsonb_object_agg(a->>'member_id',case when a->>'member_id'=scout::text then 'present' else 'unmarked' end) into statuses from jsonb_array_elements(roster) a;
 r:=public.save_toolbox_attendance(u,null,date '2026-11-01','troop-meeting','Fictional Attendance',statuses,0);
 mid:=(r->>'id')::uuid;
 if (r->>'version')::int<>1 or not exists(select 1 from jsonb_array_elements(r->'roster') a where a->>'member_id'=scout::text and a->>'status'='present')
 then raise exception 'FAIL: attendance creation';end if;
 foreach mode in array array['admin','leader','parent','scribe','spl','aspl','unassigned','inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('attendance.test.'||mode),true);
  expected:=mode in ('admin','leader','scribe','spl','aspl');
  if (exists(select 1 from public.toolbox_attendance where id=mid)) is distinct from expected then raise exception 'FAIL: attendance RLS %',mode;end if;
  if not expected then
   denied:=false;
   begin perform public.get_toolbox_attendance_roster(u);exception when raise_exception then if sqlerrm<>'Attendance management access required' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: roster read %',mode;end if;
   denied:=false;
   begin perform public.save_toolbox_attendance(u,mid,date '2026-11-01','troop-meeting','Unauthorized',statuses,1);exception when raise_exception then if sqlerrm<>'Attendance management access required' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized write %',mode;end if;
  end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('attendance.test.admin'),true);
 denied:=false;
 begin perform public.save_toolbox_attendance(u,mid,date '2026-11-01','troop-meeting','Invalid',statuses-scout::text,1);
 exception when raise_exception then if sqlerrm<>'Roster changed or invalid statuses; reopen before saving' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: incomplete roster';end if;
 denied:=false;
 begin perform public.save_toolbox_attendance(u,mid,date '2026-11-01','troop-meeting','Invalid',jsonb_set(statuses,array[scout::text],'"invalid"'::jsonb),1);
 exception when raise_exception then if sqlerrm<>'Roster changed or invalid statuses; reopen before saving' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: invalid status';end if;
 r:=public.save_toolbox_attendance(u,mid,date '2026-11-01','troop-meeting','Fictional Revised Attendance',jsonb_set(statuses,array[scout::text],'"excused"'::jsonb),1);
 if (r->>'version')::int<>2 or not exists(select 1 from jsonb_array_elements(r->'roster') a where a->>'member_id'=scout::text and a->>'status'='excused' and a->>'patrol_name'='Fictional Attendance Patrol')
 then raise exception 'FAIL: versioned update';end if;
 denied:=false;
 begin perform public.save_toolbox_attendance(u,mid,date '2026-11-01','troop-meeting','Stale',statuses,1);exception when raise_exception then if sqlerrm<>'Attendance changed; reopen before saving' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: stale write';end if;
 denied:=false;
 begin perform public.get_toolbox_attendance_roster(gen_random_uuid());exception when raise_exception then if sqlerrm<>'Attendance management access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: wrong unit';end if;
end;$$;
reset role;
rollback;
