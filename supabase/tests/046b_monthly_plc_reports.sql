-- 046B: monthly PLC reporting, including existing weekly rows and all role/family scopes.
begin;
create function public.fixture_save_monthly_report(p_unit_id uuid,p_owner_member_id uuid,p_position_code text,p_patrol_id uuid,p_month date,p_completed text,p_planned text,p_assistance text,p_expected_version integer)
returns jsonb language sql security invoker set search_path='' as $$
  select public.save_toolbox_monthly_leadership_report(p_unit_id,p_owner_member_id,p_position_code,p_patrol_id,p_month,
    case when p_expected_version=0 then null else (
      select id from public.toolbox_leadership_reports where unit_id=p_unit_id and owner_member_id=p_owner_member_id
        and position_code=p_position_code and patrol_id is not distinct from p_patrol_id and report_month=p_month
      order by week_of,id limit 1
    ) end,p_completed,p_planned,p_assistance,p_expected_version)
$$;
revoke all on function public.fixture_save_monthly_report(uuid,uuid,text,uuid,date,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.fixture_save_monthly_report(uuid,uuid,text,uuid,date,text,text,text,integer) to authenticated;
do $$
declare u uuid; other_u uuid; p1 uuid; p2 uuid; m uuid; a uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.units(name,slug) values('Fictional Reports Other Unit','fictional-reports-other') returning id into other_u;
 insert into public.patrols(unit_id,name) values(u,'Fictional Reports Patrol One') returning id into p1;
 insert into public.patrols(unit_id,name) values(u,'Fictional Reports Patrol Two') returning id into p2;
 foreach mode in array array['admin','leader','spl','apl','aspl','pl1','pl2','scribe1','scribe2','unassigned','parent','inactive','outsider','guardian','parent_nolink','no_login'] loop
   if mode='no_login' then
     insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Scout Without Account','youth') returning id into m;
     insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code) values(u,m,'historian');
     perform set_config('report_test.member_no_login',m::text,true);
     continue;
   end if;
   a:=gen_random_uuid();
   insert into auth.users(id,email) values(a,a::text||'@example.invalid');
   insert into public.profiles(id,display_name) values(a,'Fictional Reports '||mode);
   perform set_config('report_test.'||mode,a::text,true);
   if mode='outsider' then continue;end if;
   insert into public.members(unit_id,display_name,member_type,active)
     values(u,'Fictional Reports '||mode,case when mode in ('admin','leader','parent','inactive','guardian','parent_nolink') then 'adult' else 'youth' end,mode<>'inactive')
     returning id into m;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
   insert into public.user_roles(profile_id,unit_id,role_code)
     values(a,u,case when mode='inactive' then 'admin' when mode in ('guardian','parent_nolink') then 'parent' when mode in ('admin','leader','parent') then mode else 'scout' end);
   perform set_config('report_test.member_'||mode,m::text,true);
   if mode in ('spl','aspl','scribe1','scribe2') then
     insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code)
       values(u,m,case mode when 'spl' then 'senior-patrol-leader' when 'aspl' then 'assistant-senior-patrol-leader' else 'scribe' end);
   elsif mode in ('apl','pl1','pl2') then
     insert into public.patrol_members(unit_id,patrol_id,member_id,patrol_position)
       values(u,case when mode='pl2' then p2 else p1 end,m,case when mode='apl' then 'assistant-patrol-leader' else 'patrol-leader' end);
   end if;
 end loop;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values
 (u,current_setting('report_test.member_parent')::uuid,current_setting('report_test.member_no_login')::uuid,'parent'),
 (u,current_setting('report_test.member_parent')::uuid,current_setting('report_test.member_pl1')::uuid,'parent'),
 (u,current_setting('report_test.member_guardian')::uuid,current_setting('report_test.member_scribe2')::uuid,'guardian'),
 (u,current_setting('report_test.member_admin')::uuid,current_setting('report_test.member_scribe1')::uuid,'parent'),
 (u,current_setting('report_test.member_leader')::uuid,current_setting('report_test.member_unassigned')::uuid,'parent'),
 (u,current_setting('report_test.member_inactive')::uuid,current_setting('report_test.member_no_login')::uuid,'parent');
 perform set_config('report_test.unit',u::text,true);
 perform set_config('report_test.other_unit',other_u::text,true);
 perform set_config('report_test.p1',p1::text,true);
 perform set_config('report_test.p2',p2::text,true);
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('report_test.unit')::uuid;
 p1 uuid:=current_setting('report_test.p1')::uuid; p2 uuid:=current_setting('report_test.p2')::uuid;
 mode text; code text; p uuid; a jsonb; r jsonb; denied boolean; cnt integer;
 w date:=date '2026-01-01';
 scribe uuid:=current_setting('report_test.member_scribe1')::uuid;
 no_login uuid:=current_setting('report_test.member_no_login')::uuid;
begin
 if has_table_privilege('anon','public.toolbox_leadership_reports','SELECT')
 or has_table_privilege('authenticated','public.toolbox_leadership_reports','INSERT,UPDATE,DELETE,TRUNCATE')
 or has_function_privilege('anon','public.get_toolbox_leadership_report_access(uuid)','EXECUTE')
 or has_function_privilege('anon','public.save_toolbox_monthly_leadership_report(uuid,uuid,text,uuid,date,uuid,text,text,text,integer)','EXECUTE')
 or has_function_privilege('authenticated','public.save_toolbox_leadership_report(uuid,uuid,text,uuid,date,text,text,text,integer)','EXECUTE')
 then raise exception 'FAIL: grants';end if;
 foreach mode in array array['admin','leader','spl','apl','aspl','pl1','pl2','scribe1','scribe2','parent','guardian','parent_nolink','unassigned','inactive','outsider'] loop
   perform set_config('request.jwt.claim.sub',current_setting('report_test.'||mode),true);
   a:=public.get_toolbox_leadership_report_access(u);
   if (a->>'supervisor')::boolean is distinct from (mode in ('admin','leader','spl','apl','aspl')) then raise exception 'FAIL: supervisor scope %',mode;end if;
   if jsonb_array_length(a->'assignments')<>(case when mode in ('admin','leader','spl','apl','aspl') then 8 when mode='parent' then 2 when mode in ('pl1','pl2','scribe1','scribe2','guardian') then 1 else 0 end) then raise exception 'FAIL: assignment scope %',mode;end if;
   select count(*) into cnt from jsonb_array_elements(a->'assignments') as x(v) where (v->>'can_submit')::boolean;
   if cnt<>(case when mode in ('leader','parent_nolink','unassigned','inactive','outsider') then 0 when mode='parent' then 2 else 1 end) then raise exception 'FAIL: submit scope %',mode;end if;
   if exists(select 1 from jsonb_array_elements(a->'assignments') as x(v) where v->>'position_code'='adult-leader') then raise exception 'FAIL: adult report slot';end if;
   a:=public.get_toolbox_leadership_report_access(current_setting('report_test.other_unit')::uuid);
   if jsonb_array_length(a->'assignments')<>0 then raise exception 'FAIL: cross-unit access';end if;
 end loop;
 -- All Scout-owned assignments remain independently writable.
 foreach mode in array array['spl','apl','aspl','pl1','pl2','scribe2'] loop
   perform set_config('request.jwt.claim.sub',current_setting('report_test.'||mode),true);
   code:=case mode when 'spl' then 'senior-patrol-leader' when 'apl' then 'assistant-patrol-leader' when 'aspl' then 'assistant-senior-patrol-leader' when 'pl1' then 'patrol-leader' when 'pl2' then 'patrol-leader' else 'scribe' end;
   p:=case when mode in ('apl','pl1') then p1 when mode='pl2' then p2 else null end;
   r:=public.fixture_save_monthly_report(u,current_setting('report_test.member_'||mode)::uuid,code,p,w,'Fictional accomplishment','Fictional plan','',0);
   if (r->>'version')::int<>1 or (r->>'last_edit_by_parent')::boolean then raise exception 'FAIL: Scout creation %',mode;end if;
   if (r->>'report_month')::date<>w or extract(isodow from (r->>'week_of')::date)<>1 then raise exception 'FAIL: monthly key';end if;
 end loop;
 -- Parent creates without any linked Scout account and edits both linked Scouts.
 perform set_config('request.jwt.claim.sub',current_setting('report_test.parent'),true);
 r:=public.fixture_save_monthly_report(u,no_login,'historian',null,w,'Submitted by linked parent','','',0);
 if (r->>'owner_member_id')::uuid<>no_login or not (r->>'last_edit_by_parent')::boolean or (r->>'last_edit_by_supervisor')::boolean or r->>'last_editor_name'<>'Fictional Reports parent' then raise exception 'FAIL: parent creation attribution';end if;
 r:=public.fixture_save_monthly_report(u,no_login,'historian',null,w,'Parent edit','','',1);
 if (r->>'version')::int<>2 then raise exception 'FAIL: parent edit';end if;
 r:=public.fixture_save_monthly_report(u,current_setting('report_test.member_pl1')::uuid,'patrol-leader',p1,w,'Second linked Scout edit','','',1);
 if (r->>'version')::int<>2 then raise exception 'FAIL: second Scout edit';end if;
 perform set_config('request.jwt.claim.sub',current_setting('report_test.guardian'),true);
 r:=public.fixture_save_monthly_report(u,current_setting('report_test.member_scribe2')::uuid,'scribe',null,w,'Guardian edit','','',1);
 if not (r->>'last_edit_by_parent')::boolean then raise exception 'FAIL: guardian edit';end if;
 -- A verified linked admin may create for their Scout, never for unrelated youth.
 perform set_config('request.jwt.claim.sub',current_setting('report_test.admin'),true);
 r:=public.fixture_save_monthly_report(u,scribe,'scribe',null,w,'Staff parent submitted','','',0);
 if not (r->>'last_edit_by_parent')::boolean or (r->>'last_edit_by_supervisor')::boolean then raise exception 'FAIL: staff parent attribution';end if;
 foreach mode in array array['admin','leader','spl','apl','aspl','pl1','pl2','scribe1','scribe2','parent','guardian','parent_nolink','unassigned','inactive','outsider'] loop
   perform set_config('request.jwt.claim.sub',current_setting('report_test.'||mode),true);
   select count(*) into cnt from public.toolbox_leadership_reports where unit_id=u;
   if cnt<>(case when mode in ('admin','leader','spl','apl','aspl') then 8 when mode='parent' then 2 when mode in ('pl1','pl2','scribe1','scribe2','guardian') then 1 else 0 end) then raise exception 'FAIL: report visibility %',mode;end if;
   if mode not in ('admin','leader','spl','apl','aspl','scribe1') then
     denied:=false;
     begin perform public.fixture_save_monthly_report(u,scribe,'scribe',null,w,'Unauthorized','','',1);
     exception when raise_exception then if sqlerrm<>'Leadership report access required' then raise;end if;denied:=true;end;
     if not denied then raise exception 'FAIL: unrelated edit %',mode;end if;
   end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('report_test.parent'),true);
 denied:=false;
 begin perform public.fixture_save_monthly_report(u,current_setting('report_test.member_pl2')::uuid,'patrol-leader',p2,(w+interval '1 month')::date,'Unauthorized','','',0);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unrelated parent creation';end if;
 denied:=false;
 begin perform public.fixture_save_monthly_report(u,no_login,'quartermaster',null,w,'Unassigned','','',0);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unassigned child position';end if;
 perform set_config('request.jwt.claim.sub',current_setting('report_test.pl1'),true);
 denied:=false;
 begin perform public.fixture_save_monthly_report(u,current_setting('report_test.member_pl2')::uuid,'patrol-leader',p2,w,'Unauthorized','','',1);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: other patrol write';end if;
 perform set_config('request.jwt.claim.sub',current_setting('report_test.scribe1'),true);
 r:=public.fixture_save_monthly_report(u,scribe,'scribe',null,w,'Owner updated','','',1);
 if (r->>'version')::int<>2 or (r->>'last_edit_by_parent')::boolean then raise exception 'FAIL: Scout edits parent report';end if;
 foreach mode in array array['leader','spl','apl','aspl','admin'] loop
   perform set_config('request.jwt.claim.sub',current_setting('report_test.'||mode),true);
   r:=public.fixture_save_monthly_report(u,scribe,'scribe',null,w,'Supervisor updated','','',(r->>'version')::int);
   if (r->>'owner_member_id')::uuid<>scribe or r->>'last_editor_name'<>('Fictional Reports '||mode) then raise exception 'FAIL: edit attribution %',mode;end if;
   if (r->>'last_edit_by_parent')::boolean is distinct from (mode='admin') or (r->>'last_edit_by_supervisor')::boolean is distinct from (mode<>'admin') then raise exception 'FAIL: edit kind %',mode;end if;
   denied:=false;
   begin perform public.fixture_save_monthly_report(u,no_login,'historian',null,(w+interval '1 month')::date,'Unrelated creation','','',0);
   exception when raise_exception then if sqlerrm<>'Only the assigned Scout or linked parent may create a report' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: supervisor impersonation';end if;
 end loop;
 denied:=false;
 begin perform public.fixture_save_monthly_report(u,scribe,'scribe',null,w,'Stale','','',1);
 exception when raise_exception then if sqlerrm<>'Report changed; refresh before saving' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: stale version';end if;
 perform set_config('request.jwt.claim.sub',current_setting('report_test.leader'),true);
 denied:=false;
 begin perform public.fixture_save_monthly_report(u,current_setting('report_test.member_leader')::uuid,'adult-leader',null,w,'No adult report','','',0);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: adult creation';end if;
end;
$$;
reset role;
delete from public.family_relationships where unit_id=current_setting('report_test.unit')::uuid and adult_member_id=current_setting('report_test.member_parent')::uuid and scout_member_id=current_setting('report_test.member_no_login')::uuid;
update public.patrol_members set patrol_position=null where unit_id=current_setting('report_test.unit')::uuid and member_id=current_setting('report_test.member_apl')::uuid;
update public.toolbox_scout_responsibilities set position_code=null where unit_id=current_setting('report_test.unit')::uuid and member_id in (current_setting('report_test.member_scribe1')::uuid,current_setting('report_test.member_aspl')::uuid);
update public.members set active=false where unit_id=current_setting('report_test.unit')::uuid and id=current_setting('report_test.member_spl')::uuid;
do $$
declare u uuid:=current_setting('report_test.unit')::uuid;
begin
 if not exists(select 1 from public.audit_logs where unit_id=u and actor_profile_id=current_setting('report_test.parent')::uuid and action='leadership_report.created' and details->>'parent_delegate'='true') then raise exception 'FAIL: parent audit';end if;
 if not exists(select 1 from public.audit_logs where unit_id=u and actor_profile_id=current_setting('report_test.apl')::uuid and action='leadership_report.updated' and details->>'supervisor_edit'='true') then raise exception 'FAIL: supervisor audit';end if;
 if not exists(select 1 from public.audit_logs where unit_id=u and actor_profile_id=current_setting('report_test.aspl')::uuid and action='leadership_report.updated' and details->>'supervisor_edit'='true') then raise exception 'FAIL: ASPL audit';end if;
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('report_test.unit')::uuid; mode text; a jsonb; denied boolean;
begin
 foreach mode in array array['apl','scribe1','spl','aspl'] loop
   perform set_config('request.jwt.claim.sub',current_setting('report_test.'||mode),true);
   a:=public.get_toolbox_leadership_report_access(u);
   if (a->>'supervisor')::boolean or jsonb_array_length(a->'assignments')<>0 or exists(select 1 from public.toolbox_leadership_reports where unit_id=u) then raise exception 'FAIL: revoked access %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('report_test.parent'),true);
 if (select count(*) from public.toolbox_leadership_reports where unit_id=u)<>1 then raise exception 'FAIL: unlinked parent visibility';end if;
 denied:=false;
 begin perform public.fixture_save_monthly_report(u,current_setting('report_test.member_no_login')::uuid,'historian',null,date '2026-01-01','Unlinked','','',2);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unlinked parent write';end if;
 perform set_config('request.jwt.claim.sub',current_setting('report_test.leader'),true);
 if (select count(*) from public.toolbox_leadership_reports where unit_id=u)<>8 then raise exception 'FAIL: historical reports lost';end if;
end;
$$;
-- A second report cannot be created in the same month. Old weekly duplicates,
-- if any, remain selectable and individually editable via their original IDs.
reset role;
insert into public.toolbox_leadership_reports(unit_id,owner_member_id,position_code,owner_name,week_of,completed,last_editor_name)
values(current_setting('report_test.unit')::uuid,current_setting('report_test.member_pl1')::uuid,'scribe','Fictional Legacy Scout',date '2026-02-02','Legacy report A','Fictional Editor'),
(current_setting('report_test.unit')::uuid,current_setting('report_test.member_pl1')::uuid,'scribe','Fictional Legacy Scout',date '2026-02-09','Legacy report B','Fictional Editor');
set local role authenticated;
do $$
declare u uuid:=current_setting('report_test.unit')::uuid;
 p uuid:=current_setting('report_test.member_pl1')::uuid;
 p1 uuid:=current_setting('report_test.p1')::uuid;
 a uuid; b uuid; r jsonb; denied boolean; next_month date:=(date_trunc('month',clock_timestamp() at time zone 'America/New_York')+interval '1 month')::date;
begin
 perform set_config('request.jwt.claim.sub',current_setting('report_test.leader'),true);
 select id into strict a from public.toolbox_leadership_reports where unit_id=u and owner_member_id=p and position_code='scribe' and week_of=date '2026-02-02';
 select id into strict b from public.toolbox_leadership_reports where unit_id=u and owner_member_id=p and position_code='scribe' and week_of=date '2026-02-09';
 r:=public.save_toolbox_monthly_leadership_report(u,p,'scribe',null,date '2026-02-01',b,'Legacy report B updated','','',1);
 if (r->>'id')::uuid<>b or (r->>'report_month')::date<>date '2026-02-01' or (r->>'week_of')::date<>date '2026-02-09' then raise exception 'FAIL: legacy edit identity';end if;
 if not exists(select 1 from public.toolbox_leadership_reports where id=a and completed='Legacy report A' and version=1) then raise exception 'FAIL: legacy report overwritten';end if;
 denied:=false;
 begin perform public.save_toolbox_monthly_leadership_report(u,p,'scribe',null,date '2026-03-01',b,'Wrong month','','',2);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-month update';end if;
 perform set_config('request.jwt.claim.sub',current_setting('report_test.pl1'),true);
 denied:=false;
 begin perform public.save_toolbox_monthly_leadership_report(u,p,'patrol-leader',p1,date '2026-01-01',null,'Duplicate','','',0);
 exception when raise_exception then if sqlerrm<>'Report changed; refresh before saving' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: duplicate month';end if;
 denied:=false;
 begin perform public.save_toolbox_monthly_leadership_report(u,p,'patrol-leader',p1,date '2026-01-02',null,'Not first day','','',0);
 exception when raise_exception then if sqlerrm<>'Invalid report fields' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: invalid month';end if;
 r:=public.save_toolbox_monthly_leadership_report(u,p,'patrol-leader',p1,next_month,null,'Next PLC report','','',0);
 if (r->>'report_month')::date<>next_month then raise exception 'FAIL: next month preparation';end if;
 denied:=false;
 begin perform public.save_toolbox_monthly_leadership_report(u,p,'patrol-leader',p1,(next_month+interval '1 month')::date,null,'Too early','','',0);
 exception when raise_exception then if sqlerrm<>'Invalid report fields' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: future month';end if;
end;
$$;
reset role;
rollback;
