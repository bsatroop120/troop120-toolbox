-- Isolated rollback-only test. No live data or secrets.
begin;
do $$
declare u uuid; a uuid; m uuid; outsider uuid; other uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 if (select count(*) from public.toolbox_merit_badge_library_editions where unit_id=u and is_current)<>140
 or (select count(*) from public.toolbox_merit_badge_library_editions where unit_id=u and not is_current)<>228 then raise exception 'FAIL: initial catalog counts';end if;
 if has_table_privilege('authenticated','public.toolbox_merit_badge_library_editions','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('anon','public.sync_toolbox_merit_badge_library(uuid,jsonb,text,boolean,text)','EXECUTE')
 or has_function_privilege('service_role','public.get_toolbox_merit_badge_library_admin(uuid)','EXECUTE') then raise exception 'FAIL: catalog grants';end if;
 a:=gen_random_uuid();outsider:=gen_random_uuid();
 insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now()),(outsider,outsider::text||'@example.invalid',now());
 insert into public.profiles(id,display_name) values(a,'Fictional catalog administrator'),(outsider,'Fictional catalog outsider');
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional catalog administrator','adult',true) returning id into m;
 insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
 insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,'admin');
 insert into public.units(name,slug) values('Fictional catalog unit','fictional-catalog-unit') returning id into other;
 perform set_config('mbl.unit',u::text,true);perform set_config('mbl.admin',a::text,true);perform set_config('mbl.outsider',outsider::text,true);perform set_config('mbl.other',other::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('mbl.unit')::uuid; other uuid:=current_setting('mbl.other')::uuid; d jsonb; candidate jsonb; first jsonb; newrow jsonb; check_result jsonb; applied jsonb; commit_hash text:=repeat('a',40); denied boolean; archived text;
begin
 perform set_config('request.jwt.claim.sub',current_setting('mbl.outsider'),true);
 denied:=false;begin perform public.get_toolbox_merit_badge_library_admin(u);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: outsider admin access';end if;
 denied:=false;begin perform public.get_toolbox_merit_badge_library(u,false);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: outsider catalog access';end if;
 denied:=false;begin perform public.sync_toolbox_merit_badge_library(u,'[]',commit_hash,false,null);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: outsider sync';end if;
 perform set_config('request.jwt.claim.sub',current_setting('mbl.admin'),true);
 denied:=false;begin perform public.get_toolbox_merit_badge_library_admin(other);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit admin access';end if;
 d:=public.get_toolbox_merit_badge_library_admin(u);
 if jsonb_array_length(d->'editions')<>368 or not exists(select 1 from jsonb_array_elements(d->'editions') e where (e->>'ambiguous')::boolean) then raise exception 'FAIL: admin diagnostics';end if;
 candidate:=public.get_toolbox_merit_badge_library(u,false)||public.get_toolbox_merit_badge_library(u,true);
 check_result:=public.sync_toolbox_merit_badge_library(u,candidate,commit_hash,false,null);
 if (check_result->>'added')::int<>0 or (check_result->>'changed')::int<>0 or (check_result->>'conflicts')::int<>0 then raise exception 'FAIL: unchanged preview';end if;
 select e into strict first from jsonb_array_elements(candidate) e where e->>'id'='first-aid' and (e->>'current')::boolean;
 archived:=first->>'edition';
 newrow:=first||jsonb_build_object('edition','first-aid-2099-fictional-test','effective_from','2099-01-01','current',true);
 select jsonb_agg(case when e->>'edition'=archived then e||jsonb_build_object('current',false) else e end) into candidate from jsonb_array_elements(candidate) e;
 candidate:=candidate||jsonb_build_array(newrow);
 check_result:=public.sync_toolbox_merit_badge_library(u,candidate,commit_hash,false,null);
 if (check_result->>'added')::int<>1 or (check_result->>'changed')::int<>1 or (check_result->>'conflicts')::int<>0 then raise exception 'FAIL: version preview';end if;
 if jsonb_array_length(public.get_toolbox_merit_badge_library(u,true))<>228 then raise exception 'FAIL: preview changed catalog';end if;
 denied:=false;begin perform public.sync_toolbox_merit_badge_library(u,candidate,commit_hash,true,'incorrect');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: stale preview accepted';end if;
 applied:=public.sync_toolbox_merit_badge_library(u,candidate,commit_hash,true,check_result->>'digest');
 if applied->>'applied'<>'true' or jsonb_array_length(public.get_toolbox_merit_badge_library(u,true))<>229 or
 not exists(select 1 from jsonb_array_elements(public.get_toolbox_merit_badge_library(u,true)) e where e->>'edition'=archived and e->'requirements'=first->'requirements') then raise exception 'FAIL: preserve prior edition';end if;
 if not exists(select 1 from jsonb_array_elements(public.get_toolbox_merit_badge_library(u,false)) e where e->>'edition'='first-aid-2099-fictional-test') then raise exception 'FAIL: new current edition';end if;
end;$$;
reset role;
rollback;
