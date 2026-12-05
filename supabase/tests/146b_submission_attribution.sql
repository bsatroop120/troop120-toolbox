-- 091B: rollback-only draft privacy, optional-first autosave, versioning and submission.
begin;
do $$
declare u uuid; actor uuid; m uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('draft.test.unit',u::text,true);
 foreach mode in array array['scout','parent','spl','admin','other'] loop
   actor:=gen_random_uuid();
   insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
   insert into public.profiles(id,display_name) values(actor,'Fictional Draft '||mode);
   insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Draft '||mode,case when mode in ('admin','parent') then 'adult' else 'youth' end,true) returning id into m;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,m);
   insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode in ('admin','parent') then mode else 'scout' end);
   if mode in ('scout','spl','other') then
     insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code) values(u,m,case mode when 'spl' then 'senior-patrol-leader' when 'scout' then 'scribe' else 'historian' end);
   end if;
   perform set_config('draft.test.actor_'||mode,actor::text,true);
   perform set_config('draft.test.member_'||mode,m::text,true);
 end loop;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values(u,current_setting('draft.test.member_parent')::uuid,current_setting('draft.test.member_scout')::uuid,'parent');
end;
$$;
do $$
declare u uuid:=current_setting('draft.test.unit')::uuid; r uuid;
begin
  insert into public.toolbox_attendance(unit_id,event_date,event_type,title,roster)
  values(u,date '2026-01-01','troop-meeting','Legacy attendance',
    (select jsonb_agg(jsonb_build_object('member_id',id,'status','unmarked')) from public.members where unit_id=u and active and member_type='youth')) returning id into r;
  perform set_config('draft.test.historical_attendance',r::text,true);
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('draft.test.unit')::uuid; scout uuid:=current_setting('draft.test.member_scout')::uuid;
  first_submitter uuid:=current_setting('draft.test.member_parent')::uuid; r jsonb; id uuid; saved_at text; statuses jsonb;
begin
  if has_table_privilege('authenticated','public.toolbox_leadership_reports','INSERT,UPDATE')
    or has_table_privilege('authenticated','public.toolbox_attendance','INSERT,UPDATE')
  then raise exception 'FAIL: attribution tables writable by browser'; end if;
  perform set_config('request.jwt.claim.sub',current_setting('draft.test.actor_scout'),true);
  r:=public.save_toolbox_monthly_leadership_report_state(u,scout,'scribe',null,date '2026-01-01',null,'','Draft','',0,false);
  if r->>'submitted_by_member_id' is not null then raise exception 'FAIL: draft declared submitted'; end if;
  id:=(r->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',current_setting('draft.test.actor_parent'),true);
  r:=public.save_toolbox_monthly_leadership_report_state(u,scout,'scribe',null,date '2026-01-01',id,'Submitted','','',1,true);
  saved_at:=r->>'submitted_at';
  if r->>'submitted_by_member_id' is distinct from first_submitter::text
    or r->>'submitted_by_name' is distinct from 'Fictional Draft parent' or saved_at is null
  then raise exception 'FAIL: actual delegate missing from submission'; end if;
  perform set_config('request.jwt.claim.sub',current_setting('draft.test.actor_admin'),true);
  r:=public.save_toolbox_monthly_leadership_report_state(u,scout,'scribe',null,date '2026-01-01',id,'Edited','','',2,false);
  if r->>'submitted_by_member_id' is distinct from first_submitter::text
    or r->>'submitted_by_name' is distinct from 'Fictional Draft parent' or r->>'submitted_at' is distinct from saved_at
  then raise exception 'FAIL: editing rewrote first submission'; end if;

  perform set_config('request.jwt.claim.sub',current_setting('draft.test.actor_spl'),true);
  select jsonb_object_agg(a->>'member_id','present'::text) into statuses
    from jsonb_array_elements(public.get_toolbox_attendance_roster(u)) a;
  r:=public.save_toolbox_attendance(u,null,date '2026-01-01','troop-meeting','New attendance',statuses,0);
  id:=(r->>'id')::uuid; saved_at:=r->>'submitted_at';
  if r->>'submitted_by_member_id' is distinct from current_setting('draft.test.member_spl')
    or r->>'submitted_by_name' is distinct from 'Fictional Draft spl' or saved_at is null
  then raise exception 'FAIL: attendance attribution'; end if;
  perform set_config('request.jwt.claim.sub',current_setting('draft.test.actor_admin'),true);
  r:=public.save_toolbox_attendance(u,id,date '2026-01-01','troop-meeting','Updated attendance',statuses,1);
  if r->>'submitted_by_member_id' is distinct from current_setting('draft.test.member_spl')
    or r->>'submitted_at' is distinct from saved_at then raise exception 'FAIL: attendance attribution was rewritten'; end if;
  r:=public.save_toolbox_attendance(u,current_setting('draft.test.historical_attendance')::uuid,date '2026-01-01',
    'troop-meeting','Edited legacy attendance',statuses,1);
  if r->>'submitted_by_name' is not null or r->>'submitted_at' is not null
    then raise exception 'FAIL: invented historical provenance'; end if;
end;
$$;
reset role;
rollback;
