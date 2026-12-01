-- 090B: rollback-only oversight/own-report regression using the monthly writer.
begin;
do $$
declare u uuid; p uuid; actor uuid; m uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.patrols(unit_id,name) values(u,'Fictional Archive Patrol') returning id into p;
 perform set_config('archive.test.unit',u::text,true);
 perform set_config('archive.test.patrol',p::text,true);
 foreach mode in array array['admin','leader','spl','aspl','apl','scribe','parent'] loop
   actor:=gen_random_uuid();
   insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
   insert into public.profiles(id,display_name) values(actor,'Fictional Archive '||mode);
   insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Archive '||mode,case when mode in ('admin','leader','parent') then 'adult' else 'youth' end,true) returning id into m;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,m);
   insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode in ('admin','leader','parent') then mode else 'scout' end);
   if mode='apl' then
     insert into public.patrol_members(unit_id,patrol_id,member_id,patrol_position) values(u,p,m,'assistant-patrol-leader');
   elsif mode in ('spl','aspl','scribe') then
     insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code) values(u,m,case mode when 'spl' then 'senior-patrol-leader' when 'aspl' then 'assistant-senior-patrol-leader' else 'scribe' end);
   end if;
   perform set_config('archive.test.actor_'||mode,actor::text,true);
   perform set_config('archive.test.member_'||mode,m::text,true);
 end loop;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values(u,current_setting('archive.test.member_parent')::uuid,current_setting('archive.test.member_apl')::uuid,'parent');
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('archive.test.unit')::uuid; p uuid:=current_setting('archive.test.patrol')::uuid; apl uuid:=current_setting('archive.test.member_apl')::uuid; scribe uuid:=current_setting('archive.test.member_scribe')::uuid; r jsonb; a jsonb; mode text; rid uuid; denied boolean;
begin
 perform set_config('request.jwt.claim.sub',current_setting('archive.test.actor_apl'),true);
 r:=public.save_toolbox_monthly_leadership_report(u,apl,'assistant-patrol-leader',p,date '2026-01-01',null,'Own report','','',0);
 if r->>'owner_member_id' is distinct from apl::text then raise exception 'FAIL: APL own report';end if;
 perform set_config('request.jwt.claim.sub',current_setting('archive.test.actor_scribe'),true);
 r:=public.save_toolbox_monthly_leadership_report(u,scribe,'scribe',null,date '2026-01-01',null,'Scribe report','','',0);
 rid:=(r->>'id')::uuid;
 foreach mode in array array['admin','leader','spl','aspl','apl','scribe','parent'] loop
   perform set_config('request.jwt.claim.sub',current_setting('archive.test.actor_'||mode),true);
   a:=public.get_toolbox_leadership_report_access(u);
   if (a->>'supervisor')::boolean is distinct from (mode in ('admin','leader','spl','aspl')) then raise exception 'FAIL: oversight %',mode;end if;
   if (select count(*) from public.toolbox_leadership_reports where unit_id=u and owner_member_id in (apl,scribe))<>(case when mode in ('admin','leader','spl','aspl') then 2 else 1 end) then raise exception 'FAIL: archive scope %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('archive.test.actor_apl'),true);
 denied:=false;
 begin perform public.save_toolbox_monthly_leadership_report(u,scribe,'scribe',null,date '2026-01-01',rid,'Unauthorized','','',1);
 exception when raise_exception then if sqlerrm<>'Leadership report access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: APL unrelated edit';end if;
end;
$$;
reset role;
rollback;
