-- 077B: configurable types, administration-only writes, historic retired types.
begin;
do $$
declare u uuid; a uuid; m uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('types.test.unit',u::text,true);
 foreach mode in array array['admin','leader','parent','scout'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email) values(a,a::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(a,'Fictional Types '||mode);
  perform set_config('types.test.'||mode,a::text,true);
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Types '||mode,case when mode='scout' then 'youth' else 'adult' end,true) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,mode);
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('types.test.unit')::uuid; r jsonb; v_code text; sid uuid; statuses jsonb; denied boolean; mode text;
begin
 if has_table_privilege('authenticated','public.toolbox_attendance_types','SELECT,INSERT,UPDATE,DELETE') or has_function_privilege('anon','public.save_toolbox_attendance_type(uuid,text,text,boolean,integer)','EXECUTE') then raise exception 'FAIL: direct access';end if;
 perform set_config('request.jwt.claim.sub',current_setting('types.test.admin'),true);
 if jsonb_array_length(public.get_toolbox_attendance_types(u))<>5 then raise exception 'FAIL: defaults';end if;
 r:=public.save_toolbox_attendance_type(u,null,'Fictional Hike',true,0);
 v_code:=r->>'code';
 select jsonb_object_agg(a->>'member_id','present') into statuses from jsonb_array_elements(public.get_toolbox_attendance_roster(u)) a;
 r:=public.save_toolbox_attendance(u,null,date '2026-11-01',v_code,'Fictional Hike',statuses,0);sid:=(r->>'id')::uuid;
 foreach mode in array array['leader','parent','scout'] loop
  perform set_config('request.jwt.claim.sub',current_setting('types.test.'||mode),true);
  denied:=false;begin perform public.save_toolbox_attendance_type(u,v_code,'Unauthorized',true,1);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized type change %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('types.test.leader'),true);
 if not exists(select 1 from jsonb_array_elements(public.get_toolbox_attendance_types(u)) a where a->>'code'=v_code) then raise exception 'FAIL: leader choices';end if;
 perform set_config('request.jwt.claim.sub',current_setting('types.test.admin'),true);
 r:=public.save_toolbox_attendance_type(u,v_code,'Fictional Trail Hike',true,1);
 if r->>'code'<>v_code or (r->>'version')::int<>2 then raise exception 'FAIL: stable code';end if;
 denied:=false;begin perform public.save_toolbox_attendance_type(u,v_code,'Stale',true,1);exception when raise_exception then if sqlerrm<>'Activity type changed; refresh before saving' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: stale type edit';end if;
 perform public.save_toolbox_attendance_type(u,v_code,'Fictional Trail Hike',false,2);
 denied:=false;begin perform public.save_toolbox_attendance(u,null,date '2026-11-02',v_code,'New retired',statuses,0);exception when raise_exception then if sqlerrm<>'Select an active activity type' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: retired type used for new sheet';end if;
 r:=public.save_toolbox_attendance(u,sid,date '2026-11-01',v_code,'Corrected historic sheet',statuses,1);
 if r->>'event_type'<>v_code or (r->>'version')::int<>2 then raise exception 'FAIL: historic retired type edit';end if;
end;$$;
reset role;
rollback;
