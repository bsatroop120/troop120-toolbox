-- 078B: rollback-only deletion permissions, stale versions, audit and isolation.
begin;
do $$
declare u uuid; a uuid; m uuid; mode text; p uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('attendance_delete.test.unit',u::text,true);
 insert into public.patrols(unit_id,name) values(u,'Fictional Deletion Patrol') returning id into p;
 foreach mode in array array['admin','leader','parent','scribe','spl','aspl','unassigned','inactive','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email) values(a,a::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(a,'Fictional Deletion '||mode);
  perform set_config('attendance_delete.test.'||mode,a::text,true);
  if mode='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Fictional Deletion '||mode,case when mode in ('admin','leader','parent','inactive') then 'adult' else 'youth' end,mode<>'inactive') returning id into m;
  perform set_config('attendance_delete.test.member_'||mode,m::text,true);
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
declare u uuid:=current_setting('attendance_delete.test.unit')::uuid; r jsonb; statuses jsonb; target uuid; other_id uuid; mode text; denied boolean;
begin
 if has_table_privilege('authenticated','public.toolbox_attendance','DELETE') or has_function_privilege('anon','public.delete_toolbox_attendance(uuid,uuid,integer)','EXECUTE') then raise exception 'FAIL: deletion grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('attendance_delete.test.admin'),true);
 select jsonb_object_agg(a->>'member_id','present') into statuses from jsonb_array_elements(public.get_toolbox_attendance_roster(u)) a;
 r:=public.save_toolbox_attendance(u,null,date '2026-11-01','troop-meeting','Fictional Delete Target',statuses,0);
 target:=(r->>'id')::uuid;
 r:=public.save_toolbox_attendance(u,null,date '2026-11-02','troop-meeting','Fictional Retained Sheet',statuses,0);
 other_id:=(r->>'id')::uuid;
 foreach mode in array array['leader','parent','scribe','spl','aspl','unassigned','inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('attendance_delete.test.'||mode),true);
  denied:=false;
  begin perform public.delete_toolbox_attendance(u,target,1);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized deletion %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('attendance_delete.test.admin'),true);
 denied:=false;
 begin perform public.delete_toolbox_attendance(gen_random_uuid(),target,1);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: wrong unit';end if;
 denied:=false;
 begin perform public.delete_toolbox_attendance(u,target,2);exception when raise_exception then if sqlerrm<>'Attendance changed or no longer exists; refresh before deleting' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: stale version';end if;
 if not exists(select 1 from public.toolbox_attendance where id=target) then raise exception 'FAIL: target removed prematurely';end if;
 if public.delete_toolbox_attendance(u,target,1) is distinct from true then raise exception 'FAIL: delete';end if;
 if exists(select 1 from public.toolbox_attendance where id=target) or not exists(select 1 from public.toolbox_attendance where id=other_id) then raise exception 'FAIL: record isolation';end if;
 denied:=false;
 begin perform public.delete_toolbox_attendance(u,target,1);exception when raise_exception then if sqlerrm<>'Attendance changed or no longer exists; refresh before deleting' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: duplicate deletion';end if;
 perform set_config('attendance_delete.test.target',target::text,true);
end;$$;
reset role;
do $$
begin
 if (select count(*) from public.audit_logs where unit_id=current_setting('attendance_delete.test.unit')::uuid and actor_profile_id=current_setting('attendance_delete.test.admin')::uuid and action='attendance.deleted' and entity_type='attendance' and entity_id=current_setting('attendance_delete.test.target')::uuid)<>1 then raise exception 'FAIL: deletion audit';end if;
end;$$;
rollback;
