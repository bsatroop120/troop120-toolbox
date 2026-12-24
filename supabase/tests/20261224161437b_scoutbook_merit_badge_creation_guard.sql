-- Disposable regression test: a Scout may create notes only for a published
-- in-progress report row for their own Scout and matching edition.
begin;
do $$
declare u uuid; a uuid:=gen_random_uuid(); s uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into auth.users(id,email) values(a,a::text||'@example.invalid');
 insert into public.profiles(id,display_name) values(a,'Fictional MB Guard');
 insert into public.members(unit_id,display_name,member_type,active)
 values(u,'Fictional MB Guard','youth',true) returning id into s;
 insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,s);
 insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,'scout');
 insert into public.toolbox_scoutbook_advancement(unit_id,scout_id,bsa_id,report_id,source_uploaded_at,snapshot)
 values(u,s,'999991234',gen_random_uuid(),now(),jsonb_build_object('mb_report_id',gen_random_uuid(),'mb_progress',jsonb_build_array(jsonb_build_object('badge_name','Fictional Guard','edition_year',2026,'remaining','1'))));
 perform set_config('mbguard.unit',u::text,true);
 perform set_config('mbguard.scout',s::text,true);
 perform set_config('mbguard.actor',a::text,true);
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('mbguard.unit')::uuid; s uuid:=current_setting('mbguard.scout')::uuid;
 req jsonb:='[{"id":"1","number":"1","depth":0,"hint":"Study and discuss."}]';
 w uuid; denied boolean;
begin
 perform set_config('request.jwt.claim.sub',current_setting('mbguard.actor'),true);
 denied:=false; begin
 perform public.import_toolbox_merit_badge(u,s,'unreported','Unreported','unreported-2026','2026-01-01','https://www.scouting.org/skills/merit-badges/all/',req);
 exception when raise_exception then denied:=true; end;
 if not denied then raise exception 'FAIL: unreported badge accepted'; end if;
 denied:=false; begin
 perform public.import_toolbox_merit_badge(u,s,'fictional-guard','Fictional Guard','fictional-guard-2025','2025-01-01','https://www.scouting.org/skills/merit-badges/all/',req);
 exception when raise_exception then denied:=true; end;
 if not denied then raise exception 'FAIL: wrong edition accepted'; end if;
 w:=(public.import_toolbox_merit_badge(u,s,'fictional-guard','Fictional Guard','fictional-guard-2026','2026-01-01','https://www.scouting.org/skills/merit-badges/all/',req)->>'id')::uuid;
 if w is null then raise exception 'FAIL: valid report rejected';end if;
 perform public.save_toolbox_merit_badge_answer(u,s,w,'1','Preserved note',0);
 if not exists(select 1 from public.toolbox_merit_badge_answers where workbook_id=w and answer='Preserved note') then raise exception 'FAIL: note';end if;
end; $$;
reset role;
rollback;
