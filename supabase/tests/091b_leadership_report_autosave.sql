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
set local role authenticated;
do $$
declare u uuid:=current_setting('draft.test.unit')::uuid; scout uuid:=current_setting('draft.test.member_scout')::uuid; r jsonb; rid uuid; mode text; denied boolean;
begin
 perform set_config('request.jwt.claim.sub',current_setting('draft.test.actor_scout'),true);
 r:=public.save_toolbox_monthly_leadership_report_state(u,scout,'scribe',null,date '2026-01-01',null,'','First plan','',0,false);
 rid:=(r->>'id')::uuid;
 if (r->>'is_submitted')::boolean or r->>'planned'<>'First plan' or r->>'completed'<>'' or (r->>'version')::int<>1 then raise exception 'FAIL: optional-first draft';end if;
 foreach mode in array array['scout','parent','spl','admin','other'] loop
   perform set_config('request.jwt.claim.sub',current_setting('draft.test.actor_'||mode),true);
   if exists(select 1 from public.toolbox_leadership_reports where id=rid) is distinct from (mode in ('scout','parent')) then raise exception 'FAIL: private draft %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('draft.test.actor_spl'),true);
 denied:=false;
 begin perform public.save_toolbox_monthly_leadership_report_state(u,scout,'scribe',null,date '2026-01-01',rid,'Unauthorized','','',1,true);
 exception when raise_exception then if sqlerrm<>'Leadership report access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: unrelated draft submission';end if;
 denied:=false;
 begin perform public.save_toolbox_monthly_leadership_report(u,scout,'scribe',null,date '2026-01-01',rid,'Unauthorized','','',1);
 exception when raise_exception then if sqlerrm<>'Leadership report access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: old writer bypass';end if;
 perform set_config('request.jwt.claim.sub',current_setting('draft.test.actor_parent'),true);
 r:=public.save_toolbox_monthly_leadership_report_state(u,scout,'scribe',null,date '2026-01-01',rid,'','Parent plan','Help',1,false);
 if (r->>'is_submitted')::boolean or not (r->>'last_edit_by_parent')::boolean or (r->>'version')::int<>2 then raise exception 'FAIL: parent autosave';end if;
 denied:=false;
 begin perform public.save_toolbox_monthly_leadership_report_state(u,scout,'scribe',null,date '2026-01-01',rid,'Stale','','',1,false);
 exception when raise_exception then if sqlerrm<>'Report changed; refresh before saving' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: stale draft';end if;
 denied:=false;
 begin perform public.save_toolbox_monthly_leadership_report_state(u,scout,'scribe',null,date '2026-01-01',rid,'','','',2,true);
 exception when raise_exception then if sqlerrm<>'Invalid report fields' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: empty submission';end if;
 perform set_config('request.jwt.claim.sub',current_setting('draft.test.actor_scout'),true);
 r:=public.save_toolbox_monthly_leadership_report_state(u,scout,'scribe',null,date '2026-01-01',rid,'Completed','Parent plan','Help',2,true);
 if not (r->>'is_submitted')::boolean or (r->>'version')::int<>3 then raise exception 'FAIL: submit existing draft';end if;
 perform set_config('request.jwt.claim.sub',current_setting('draft.test.actor_spl'),true);
 if not exists(select 1 from public.toolbox_leadership_reports where id=rid and is_submitted) then raise exception 'FAIL: submitted report oversight';end if;
 r:=public.save_toolbox_monthly_leadership_report_state(u,scout,'scribe',null,date '2026-01-01',rid,'Completed','Updated plan','Help',3,false);
 if not (r->>'is_submitted')::boolean or not (r->>'last_edit_by_supervisor')::boolean or (r->>'version')::int<>4 then raise exception 'FAIL: submitted autosave';end if;
end;
$$;
reset role;
rollback;
