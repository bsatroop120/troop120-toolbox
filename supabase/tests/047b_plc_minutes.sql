-- 047B: synthetic minutes permissions, shared history, version conflict.
begin;
do $$
declare u uuid; a uuid; m uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 foreach mode in array array['admin','leader','parent','scribe','spl','aspl','unassigned','inactive','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email) values(a,a::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(a,'Fictional Minutes '||mode);
  perform set_config('minutes.test.'||mode,a::text,true);
  if mode='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Fictional Minutes '||mode,case when mode in ('admin','leader','parent','inactive') then 'adult' else 'youth' end,mode<>'inactive') returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code)
   values(a,u,case when mode='inactive' then 'admin' when mode in ('admin','leader','parent') then mode else 'scout' end);
  if mode in ('scribe','spl','aspl') then
   insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code)
   values(u,m,case mode when 'spl' then 'senior-patrol-leader' when 'aspl' then 'assistant-senior-patrol-leader' else 'scribe' end);
  end if;
 end loop;
 perform set_config('minutes.test.unit',u::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('minutes.test.unit')::uuid; r jsonb; mid uuid; mode text; denied boolean;
begin
 if has_table_privilege('anon','public.toolbox_plc_minutes','SELECT') or has_table_privilege('authenticated','public.toolbox_plc_minutes','INSERT,UPDATE,DELETE') or has_function_privilege('anon','public.save_toolbox_plc_minutes(uuid,uuid,text,date,text,integer)','EXECUTE') then raise exception 'FAIL: grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('minutes.test.scribe'),true);
 r:=public.save_toolbox_plc_minutes(u,null,'Fictional Minutes',date '2026-11-01','<p>Fictional discussion</p>',0);
 mid:=(r->>'id')::uuid;
 if (r->>'version')::int<>1 then raise exception 'FAIL: create';end if;
 foreach mode in array array['admin','leader','parent','scribe','spl','aspl','unassigned','inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('minutes.test.'||mode),true);
  if public.can_read_toolbox_plc_minutes(u) is distinct from (mode not in ('inactive','outsider')) then raise exception 'FAIL: read %',mode;end if;
  if public.can_edit_toolbox_plc_minutes(u) is distinct from (mode in ('admin','leader','scribe','spl','aspl')) then raise exception 'FAIL: edit %',mode;end if;
  if (exists(select 1 from public.toolbox_plc_minutes where id=mid)) is distinct from (mode not in ('inactive','outsider')) then raise exception 'FAIL: RLS %',mode;end if;
  if mode not in ('admin','leader','scribe','spl','aspl') then
   denied:=false;
   begin perform public.save_toolbox_plc_minutes(u,mid,'Unauthorized',date '2026-11-01','<p>Unauthorized</p>',1);
   exception when raise_exception then if sqlerrm<>'PLC minutes edit access required' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: denied edit %',mode;end if;
  end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('minutes.test.admin'),true);
 r:=public.save_toolbox_plc_minutes(u,mid,'Revised Minutes',date '2026-11-01','<p><b>Fictional edit</b></p>',1);
 if (r->>'version')::int<>2 then raise exception 'FAIL: update';end if;
 denied:=false;
 begin perform public.save_toolbox_plc_minutes(u,mid,'Stale',date '2026-11-01','<p>Stale</p>',1);
 exception when raise_exception then if sqlerrm<>'Minutes changed; reopen before saving' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: stale write';end if;
 if public.can_read_toolbox_plc_minutes(gen_random_uuid()) or public.can_edit_toolbox_plc_minutes(gen_random_uuid()) then raise exception 'FAIL: wrong unit';end if;
end;$$;
reset role;
rollback;
