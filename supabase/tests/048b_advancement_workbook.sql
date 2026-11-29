-- 048B: synthetic accounts only. Strict staff review, family and Scout isolation.
begin;
do $$
declare u uuid; a uuid; m uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 foreach mode in array array['admin','leader','parent','otherparent','scout','other','inactive','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email) values(a,a::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(a,'Fictional Workbook '||mode);
  perform set_config('workbook.test.'||mode,a::text,true);
  if mode='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Fictional Workbook '||mode,case when mode in ('scout','other') then 'youth' else 'adult' end,mode<>'inactive') returning id into m;
  perform set_config('workbook.test.member_'||mode,m::text,true);
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code)
   values(a,u,case when mode='inactive' then 'admin' when mode in ('parent','otherparent') then 'parent' when mode in ('scout','other') then 'scout' else mode end);
 end loop;
 insert into public.user_roles(profile_id,unit_id,role_code) values(current_setting('workbook.test.admin')::uuid,u,'parent');
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values
 (u,current_setting('workbook.test.member_admin')::uuid,current_setting('workbook.test.member_scout')::uuid,'parent'),
 (u,current_setting('workbook.test.member_parent')::uuid,current_setting('workbook.test.member_scout')::uuid,'parent'),
 (u,current_setting('workbook.test.member_otherparent')::uuid,current_setting('workbook.test.member_other')::uuid,'guardian');
 perform set_config('workbook.test.unit',u::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('workbook.test.unit')::uuid; s uuid:=current_setting('workbook.test.member_scout')::uuid; o uuid:=current_setting('workbook.test.member_other')::uuid; r jsonb; mode text; denied boolean;
begin
 if has_table_privilege('anon','public.toolbox_advancement_answers','SELECT') or has_table_privilege('authenticated','public.toolbox_advancement_answers','INSERT,UPDATE,DELETE') or has_function_privilege('anon','public.save_toolbox_advancement_answer(uuid,uuid,text,text,text,integer)','EXECUTE') then raise exception 'FAIL: grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('workbook.test.scout'),true);
 r:=public.save_toolbox_advancement_answer(u,s,'Scout','1a','Fictional own notes',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: create';end if;
 perform set_config('request.jwt.claim.sub',current_setting('workbook.test.parent'),true);
 r:=public.save_toolbox_advancement_answer(u,s,'Scout','1a','Fictional parent notes',1);
 if (r->>'version')::int<>2 then raise exception 'FAIL: parent update';end if;
 r:=public.save_toolbox_advancement_answer(u,s,'Tenderfoot','1a','Independent rank',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: independent rank';end if;
 foreach mode in array array['admin','leader','parent','otherparent','scout','other','inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('workbook.test.'||mode),true);
  if public.can_read_toolbox_advancement(u,s) is distinct from (mode in ('admin','leader','parent','scout')) then raise exception 'FAIL: read %',mode;end if;
  if (exists(select 1 from public.toolbox_advancement_answers where unit_id=u and scout_id=s)) is distinct from (mode in ('admin','leader','parent','scout')) then raise exception 'FAIL: RLS %',mode;end if;
  r:=public.get_toolbox_advancement_access(u);
  if (r->>'staff')::boolean is distinct from (mode in ('admin','leader')) then raise exception 'FAIL: staff %',mode;end if;
  if mode in ('admin','leader') and exists(select 1 from jsonb_array_elements(r->'scouts') q(v) where (v->>'can_edit')::boolean) then raise exception 'FAIL: staff editable';end if;
  if mode in ('parent','scout','otherparent','other') and (jsonb_array_length(r->'scouts')<>1 or not ((r->'scouts'->0->>'can_edit')::boolean)) then raise exception 'FAIL: family scope %',mode;end if;
  if mode not in ('parent','scout') then
   denied:=false;
   begin perform public.save_toolbox_advancement_answer(u,s,'Scout','1a','Unauthorized',2);
   exception when raise_exception then if sqlerrm<>'Workbook edit access required' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized update %',mode;end if;
  end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('workbook.test.parent'),true);
 denied:=false;
 begin perform public.save_toolbox_advancement_answer(u,o,'Scout','1a','Unauthorized',0);
 exception when raise_exception then if sqlerrm<>'Workbook edit access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: unrelated create';end if;
 denied:=false;
 begin perform public.save_toolbox_advancement_answer(u,s,'Scout','1a','Stale',1);
 exception when raise_exception then if sqlerrm<>'Workbook answer changed; reload before saving' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: stale write';end if;
 denied:=false;
 begin perform public.save_toolbox_advancement_answer(u,s,'Scout','99','Invalid ID',0);
 exception when check_violation then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid requirement';end if;
 if public.can_read_toolbox_advancement(gen_random_uuid(),s) then raise exception 'FAIL: wrong unit';end if;
end;$$;
reset role;
rollback;
