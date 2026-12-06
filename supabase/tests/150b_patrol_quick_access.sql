-- 079B: Attendance shortcut persistence with existing account isolation, limits and patrol checks.
begin;
do $$
declare u uuid; actor uuid; member uuid; mode text; patrol_id uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('quick_test.unit',u::text,true);
 insert into public.patrols(unit_id,name) values(u,'Fictional Quick Access Patrol '||gen_random_uuid()) returning id into patrol_id;
 perform set_config('quick_test.patrol',patrol_id::text,true);
 foreach mode in array array['admin','leader','parent','scout','outsider','inactive'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(actor,'Fictional Quick Access Account');
  if mode<>'outsider' then
   insert into public.members(unit_id,display_name,member_type,active)
    values(u,'Fictional Quick Access Member',case when mode='scout' then 'youth' else 'adult' end,mode<>'inactive') returning id into member;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
   insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode='inactive' then 'parent' else mode end);
  end if;
  perform set_config('quick_test.'||mode,actor::text,true);
 end loop;
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('quick_test.unit')::uuid; mode text; denied boolean; choices text[]; p text:=current_setting('quick_test.patrol'); c text;
begin
 if has_table_privilege('anon','public.toolbox_personal_quick_access','SELECT')
 or has_table_privilege('authenticated','public.toolbox_personal_quick_access','INSERT,UPDATE,DELETE,TRUNCATE')
 or has_function_privilege('anon','public.save_toolbox_personal_quick_access(uuid,text[])','EXECUTE')
 then raise exception 'FAIL: grants';end if;
 foreach mode in array array['admin','leader','parent','scout'] loop
  perform set_config('request.jwt.claim.sub',current_setting('quick_test.'||mode),true);
  if exists(select 1 from public.toolbox_personal_quick_access where unit_id=u) then raise exception 'FAIL: cross-account read';end if;
  perform public.save_toolbox_personal_quick_access(u,array['band','calendar','photos','packing','events','handbook']);
  if not exists(select 1 from public.toolbox_personal_quick_access where unit_id=u and profile_id=auth.uid() and shortcuts=array['band','calendar','photos','packing','events','handbook']) then raise exception 'FAIL: ordered six shortcuts';end if;
  choices:=array['annual-calendar','attendance','rank-scout','merit-badges','study-guide','packing-summer-camp'];
  perform public.save_toolbox_personal_quick_access(u,choices);
  if not exists(select 1 from public.toolbox_personal_quick_access where unit_id=u and shortcuts=choices) then raise exception 'FAIL: expanded choices';end if;
  foreach c in array array['center','menu','roster','chuck-box'] loop
   denied:=false;
   begin perform public.save_toolbox_personal_quick_access(u,array['patrol:'||p||':'||c]);
   exception when raise_exception then if sqlerrm<>'Invalid Quick Access shortcuts' then raise;end if;denied:=true;end;
   if denied is distinct from (mode not in ('admin','leader')) then raise exception 'FAIL: patrol shortcut scope %',mode;end if;
  end loop;
  denied:=false;
  begin perform public.save_toolbox_personal_quick_access(u,array['all-patrols']);
  exception when raise_exception then if sqlerrm<>'Invalid Quick Access shortcuts' then raise;end if;denied:=true;end;
  if denied is distinct from (mode not in ('admin','leader')) then raise exception 'FAIL: overview shortcut scope %',mode;end if;
  perform public.save_toolbox_personal_quick_access(u,array[]::text[]);
  if not exists(select 1 from public.toolbox_personal_quick_access where unit_id=u and cardinality(shortcuts)=0) then raise exception 'FAIL: explicit empty selection';end if;
  perform public.save_toolbox_personal_quick_access(u,array['calendar','band']);
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('quick_test.parent'),true);
 denied:=false;
 begin perform public.save_toolbox_personal_quick_access(u,array['band','calendar','photos','packing','events','handbook','minutes']);
 exception when raise_exception then if sqlerrm<>'Invalid Quick Access shortcuts' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: over limit';end if;
 denied:=false;
 begin perform public.save_toolbox_personal_quick_access(u,array['band','band']);
 exception when raise_exception then if sqlerrm<>'Invalid Quick Access shortcuts' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: duplicate';end if;
 denied:=false;
 begin perform public.save_toolbox_personal_quick_access(u,array['patrol:bad:menu']);
 exception when raise_exception then if sqlerrm<>'Invalid Quick Access shortcuts' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: invalid key';end if;
 perform public.save_toolbox_personal_quick_access(u,null);
 if exists(select 1 from public.toolbox_personal_quick_access where unit_id=u) then raise exception 'FAIL: reset';end if;
 perform set_config('request.jwt.claim.sub',current_setting('quick_test.admin'),true);
 if not exists(select 1 from public.toolbox_personal_quick_access where unit_id=u and shortcuts=array['calendar','band']) then raise exception 'FAIL: parent reset affected admin';end if;
 foreach mode in array array['outsider','inactive'] loop
  perform set_config('request.jwt.claim.sub',current_setting('quick_test.'||mode),true);
  if exists(select 1 from public.toolbox_personal_quick_access where unit_id=u) then raise exception 'FAIL: unauthorized read';end if;
  denied:=false;
  begin perform public.save_toolbox_personal_quick_access(u,array['band']);
  exception when raise_exception then if sqlerrm<>'Active troop membership required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized save';end if;
 end loop;
end;
$$;
reset role;
rollback;
