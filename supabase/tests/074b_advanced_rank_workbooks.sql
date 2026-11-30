-- 074B: Retain dual-role and scope tests; exercise all new rank note IDs.
begin;
do $$
declare u uuid; a uuid; m uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 foreach mode in array array['admin','leader','parent','otherparent','scout','other','inactive','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email) values(a,a::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(a,'Fictional Dual Role '||mode);
  perform set_config('dual.test.'||mode,a::text,true);
  if mode='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Fictional Dual Role '||mode,case when mode in ('scout','other') then 'youth' else 'adult' end,mode<>'inactive') returning id into m;
  perform set_config('dual.test.member_'||mode,m::text,true);
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code)
   values(a,u,case when mode='inactive' then 'admin' when mode in ('parent','otherparent') then 'parent' when mode in ('scout','other') then 'scout' else mode end);
 end loop;
 insert into public.user_roles(profile_id,unit_id,role_code) values(current_setting('dual.test.admin')::uuid,u,'parent');
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values
 (u,current_setting('dual.test.member_admin')::uuid,current_setting('dual.test.member_scout')::uuid,'parent'),
 (u,current_setting('dual.test.member_parent')::uuid,current_setting('dual.test.member_scout')::uuid,'parent'),
 (u,current_setting('dual.test.member_otherparent')::uuid,current_setting('dual.test.member_other')::uuid,'guardian');
 perform set_config('dual.test.unit',u::text,true);
end;$$;
-- Exercise both explicitly assigned Parent and verified family link + staff.
insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
 values(current_setting('dual.test.unit')::uuid,current_setting('dual.test.member_leader')::uuid,current_setting('dual.test.member_other')::uuid,'guardian');
set local role authenticated;
do $$
declare u uuid:=current_setting('dual.test.unit')::uuid; s uuid:=current_setting('dual.test.member_scout')::uuid; o uuid:=current_setting('dual.test.member_other')::uuid;
 r jsonb; w uuid; mode text; denied boolean; can_s boolean; can_o boolean; req jsonb:='[{"id":"1","number":"1","depth":0,"hint":"Study and discuss."}]';
begin
 foreach mode in array array['admin','leader','parent','otherparent','scout','other','inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('dual.test.'||mode),true);
  r:=public.get_toolbox_advancement_access(u);
  if (r->>'staff')::boolean is distinct from (mode in ('admin','leader')) then raise exception 'FAIL: staff scope %',mode;end if;
  can_s:=exists(select 1 from jsonb_array_elements(r->'scouts') q(v) where (v->>'scout_id')::uuid=s and (v->>'can_edit')::boolean);
  can_o:=exists(select 1 from jsonb_array_elements(r->'scouts') q(v) where (v->>'scout_id')::uuid=o and (v->>'can_edit')::boolean);
  if can_s is distinct from (mode in ('admin','parent','scout')) or can_o is distinct from (mode in ('leader','otherparent','other')) then raise exception 'FAIL: per-Scout edit scope %',mode;end if;
  if mode in ('admin','leader') and (not public.can_read_toolbox_advancement(u,s) or not public.can_read_toolbox_advancement(u,o)) then raise exception 'FAIL: staff review %',mode;end if;
  if not can_s then
   denied:=false;
   begin perform public.import_toolbox_merit_badge(u,s,'fictional-unauthorized','Unauthorized','fictional-2026','2026-01-01','https://www.scouting.org/skills/merit-badges/all/',req);
   exception when raise_exception then if sqlerrm<>'Workbook edit access required' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: unrelated import %',mode;end if;
  end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('dual.test.admin'),true);
 r:=public.import_toolbox_merit_badge(u,s,'fictional','Fictional badge','fictional-2026','2026-01-01','https://www.scouting.org/skills/merit-badges/all/',req);
 w:=(r->>'id')::uuid;
 r:=public.save_toolbox_merit_badge_answer(u,s,w,'1','Fictional note',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: dual-role badge edit';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Scout','1a','Fictional rank note',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: dual-role rank edit';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Star','1','Fictional Star note 1',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: Star 1 create';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Star','2','Fictional Star note 2',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: Star 2 create';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Star','3','Fictional Star note 3',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: Star 3 create';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Star','4','Fictional Star note 4',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: Star 4 create';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Star','5','Fictional Star note 5',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: Star 5 create';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Star','6a','Fictional Star note 6a',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: Star 6a create';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Star','6b','Fictional Star note 6b',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: Star 6b create';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Star','7','Fictional Star note 7',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: Star 7 create';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Star','8','Fictional Star note 8',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: Star 8 create';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Life','1','Fictional Life note 1',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: Life 1 create';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Life','2','Fictional Life note 2',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: Life 2 create';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Life','3','Fictional Life note 3',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: Life 3 create';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Life','4','Fictional Life note 4',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: Life 4 create';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Life','5','Fictional Life note 5',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: Life 5 create';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Life','6','Fictional Life note 6',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: Life 6 create';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Life','7','Fictional Life note 7',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: Life 7 create';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Life','8','Fictional Life note 8',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: Life 8 create';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Eagle','1','Fictional Eagle note 1',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: Eagle 1 create';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Eagle','2','Fictional Eagle note 2',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: Eagle 2 create';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Eagle','3','Fictional Eagle note 3',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: Eagle 3 create';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Eagle','4','Fictional Eagle note 4',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: Eagle 4 create';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Eagle','5','Fictional Eagle note 5',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: Eagle 5 create';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Eagle','6','Fictional Eagle note 6',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: Eagle 6 create';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Eagle','7','Fictional Eagle note 7',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: Eagle 7 create';end if;
 perform set_config('request.jwt.claim.sub',current_setting('dual.test.scout'),true);
 r:=public.save_toolbox_advancement_answer(u,s,'Star','1','Updated Scout note',1);
 if (r->>'version')::int<>2 then raise exception 'FAIL: Star update';end if;
 if (select answer from public.toolbox_advancement_answers where unit_id=u and scout_id=s and rank_name='Scout' and requirement_id='1a') is distinct from 'Fictional rank note' then raise exception 'FAIL: existing note changed';end if;
 denied:=false;
 begin perform public.save_toolbox_advancement_answer(u,s,'Eagle','99','Invalid',0);exception when check_violation then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid Eagle requirement';end if;
 denied:=false;
 begin perform public.save_toolbox_advancement_answer(u,s,'Life','6a','Invalid',0);exception when check_violation then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid Life requirement';end if;
 perform set_config('request.jwt.claim.sub',current_setting('dual.test.other'),true);
 if exists(select 1 from public.toolbox_advancement_answers where unit_id=u and scout_id=s and rank_name in ('Star','Life','Eagle')) then raise exception 'FAIL: other Scout rank visibility';end if;
 denied:=false;
 begin perform public.save_toolbox_advancement_answer(u,s,'Star','1','Unauthorized',2);exception when raise_exception then if sqlerrm<>'Workbook edit access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: unauthorized Star edit';end if;
 perform set_config('request.jwt.claim.sub',current_setting('dual.test.admin'),true);
 if not public.remove_toolbox_merit_badge(u,s,w,1) then raise exception 'FAIL: dual-role remove';end if;
 denied:=false;
 begin perform public.import_toolbox_merit_badge(u,o,'fictional','Unauthorized','fictional-2026','2026-01-01','https://www.scouting.org/skills/merit-badges/all/',req);
 exception when raise_exception then if sqlerrm<>'Workbook edit access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: administrator edit unrelated Scout';end if;
 perform set_config('request.jwt.claim.sub',current_setting('dual.test.leader'),true);
 r:=public.import_toolbox_merit_badge(u,o,'fictional','Fictional badge','fictional-2026','2026-01-01','https://www.scouting.org/skills/merit-badges/all/',req);
 if (r->>'version')::int<>1 then raise exception 'FAIL: staff family without Parent role';end if;
end;$$;
reset role;
delete from public.family_relationships where unit_id=current_setting('dual.test.unit')::uuid and adult_member_id=current_setting('dual.test.member_admin')::uuid and scout_member_id=current_setting('dual.test.member_scout')::uuid;
set local role authenticated;
do $$
declare u uuid:=current_setting('dual.test.unit')::uuid; s uuid:=current_setting('dual.test.member_scout')::uuid; r jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('dual.test.admin'),true);
 r:=public.get_toolbox_advancement_access(u);
 if not public.can_read_toolbox_advancement(u,s) or exists(select 1 from jsonb_array_elements(r->'scouts') q(v) where (v->>'scout_id')::uuid=s and (v->>'can_edit')::boolean) then raise exception 'FAIL: removed family link retained editing';end if;
end;$$;
reset role;
-- A Scout's membership and family link are sufficient; no Scout auth user,
-- profile, account link, Scout role, or account consent event is needed.
do $$
declare u uuid:=current_setting('dual.test.unit')::uuid; s uuid;
begin
 insert into public.members(unit_id,display_name,member_type,active)
 values(u,'Fictional Scout without login','youth',true) returning id into s;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values
 (u,current_setting('dual.test.member_parent')::uuid,s,'parent'),
 (u,current_setting('dual.test.member_admin')::uuid,s,'parent');
 perform set_config('dual.test.no_login_scout',s::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('dual.test.unit')::uuid; s uuid:=current_setting('dual.test.no_login_scout')::uuid;
 r jsonb; w uuid; denied boolean;
 req jsonb:='[{"id":"1","number":"1","depth":0,"hint":"Study and discuss."}]';
begin
 perform set_config('request.jwt.claim.sub',current_setting('dual.test.parent'),true);
 r:=public.get_toolbox_advancement_access(u);
 if not exists(select 1 from jsonb_array_elements(r->'scouts') q(v) where (v->>'scout_id')::uuid=s and (v->>'can_edit')::boolean) then raise exception 'FAIL: parent cannot edit Scout without login';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Scout','1a','Fictional parent-assisted note',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: no-login rank save';end if;
 r:=public.import_toolbox_merit_badge(u,s,'fictional-no-login','Fictional badge','fictional-2026','2026-01-01','https://www.scouting.org/skills/merit-badges/all/',req);
 w:=(r->>'id')::uuid;
 r:=public.save_toolbox_merit_badge_answer(u,s,w,'1','Fictional parent-assisted badge note',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: no-login badge save';end if;
 perform set_config('request.jwt.claim.sub',current_setting('dual.test.admin'),true);
 if not exists(select 1 from public.toolbox_advancement_answers where unit_id=u and scout_id=s and answer='Fictional parent-assisted note') then raise exception 'FAIL: linked staff parent sees different rank workbook';end if;
 r:=public.save_toolbox_merit_badge_answer(u,s,w,'1','Fictional shared workbook update',1);
 if (r->>'version')::int<>2 then raise exception 'FAIL: linked staff parent cannot edit same badge';end if;
 perform set_config('request.jwt.claim.sub',current_setting('dual.test.otherparent'),true);
 if public.can_read_toolbox_advancement(u,s) then raise exception 'FAIL: unrelated parent read';end if;
 denied:=false;
 begin perform public.save_toolbox_merit_badge_answer(u,s,w,'1','Unauthorized',2);
 exception when raise_exception then if sqlerrm<>'Workbook edit access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: unrelated parent write';end if;
 perform set_config('request.jwt.claim.sub',current_setting('dual.test.parent'),true);
 if not exists(select 1 from public.toolbox_merit_badge_answers where unit_id=u and scout_id=s and workbook_id=w and answer='Fictional shared workbook update' and version=2) then raise exception 'FAIL: same workbook not shared';end if;
 if not public.remove_toolbox_merit_badge(u,s,w,1) then raise exception 'FAIL: no-login badge removal';end if;
end;$$;
reset role;
do $$
begin
 if exists(select 1 from public.member_accounts where unit_id=current_setting('dual.test.unit')::uuid and member_id=current_setting('dual.test.no_login_scout')::uuid) then raise exception 'FAIL: parent workbook actions created Scout login';end if;
end;$$;
rollback;
