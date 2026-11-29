-- 049B: rollback-only, synthetic identities.
begin;
do $$
declare u uuid; a uuid; m uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('pilot.unit',u::text,true);
 foreach mode in array array['admin','guardian','scout','applicant'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Fictional pilot '||mode);
  perform set_config('pilot.'||mode,a::text,true);
  insert into public.members(unit_id,display_name,member_type,active)
  values(u,'Fictional pilot '||mode,case when mode in ('scout','applicant') then 'youth' else 'adult' end,true) returning id into m;
  perform set_config('pilot.member_'||mode,m::text,true);
  if mode<>'applicant' then insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);end if;
  if mode='admin' then insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,'admin');end if;
 end loop;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values
 (u,current_setting('pilot.member_guardian')::uuid,current_setting('pilot.member_scout')::uuid,'parent'),
 (u,current_setting('pilot.member_guardian')::uuid,current_setting('pilot.member_applicant')::uuid,'guardian');
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('pilot.unit')::uuid; s uuid:=current_setting('pilot.member_scout')::uuid; a uuid:=current_setting('pilot.member_applicant')::uuid; g uuid:=current_setting('pilot.member_guardian')::uuid; r uuid; denied boolean;
begin
 if has_function_privilege('anon','public.record_toolbox_scout_consent(uuid,uuid,uuid,boolean)','EXECUTE') or has_table_privilege('authenticated','toolbox_private.scout_account_consent_events','SELECT,INSERT,UPDATE,DELETE') then raise exception 'FAIL: consent grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('pilot.applicant'),true);
 r:=public.request_toolbox_access('Fictional pilot applicant');
 denied:=false;
 begin perform public.record_toolbox_scout_consent(u,a,g,true);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: non-admin consent';end if;
 perform set_config('request.jwt.claim.sub',current_setting('pilot.admin'),true);
 perform public.record_toolbox_test_scout_consent(u,s,g,true);
 denied:=false;
 begin perform public.grant_toolbox_scout_role(u,s,'scout');exception when raise_exception then if sqlerrm<>'Verified parent or guardian permission required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: fictional consent allowed';end if;
 denied:=false;
 begin perform public.review_toolbox_scout_access(r,true,a,'scout');exception when raise_exception then if sqlerrm<>'Verified parent or guardian permission required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: approval without consent';end if;
 perform public.record_toolbox_scout_consent(u,s,g,true);
 perform public.record_toolbox_scout_consent(u,a,g,true);
 denied:=false;
 begin perform public.grant_toolbox_scout_role(u,g,'leader');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: dedicated Scout RPC permitted adult role';end if;
 perform public.grant_toolbox_scout_role(u,s,'scout');
 perform public.review_toolbox_scout_access(r,true,a,'scout');
 if (select count(*) from public.user_roles where unit_id=u and role_code='scout' and profile_id in (current_setting('pilot.scout')::uuid,current_setting('pilot.applicant')::uuid))<>2 then raise exception 'FAIL: Scout activation';end if;
 perform public.record_toolbox_scout_consent(u,s,g,false);
 if exists(select 1 from public.user_roles where unit_id=u and role_code='scout' and profile_id=current_setting('pilot.scout')::uuid) then raise exception 'FAIL: withdrawal';end if;
 perform public.record_toolbox_scout_consent(u,s,g,true);
 if exists(select 1 from public.user_roles where unit_id=u and role_code='scout' and profile_id=current_setting('pilot.scout')::uuid) then raise exception 'FAIL: automatic regrant';end if;
 perform public.grant_toolbox_scout_role(u,s,'scout');
 perform public.remove_toolbox_family_relationship(u,g,s);
 if exists(select 1 from public.user_roles where unit_id=u and role_code='scout' and profile_id=current_setting('pilot.scout')::uuid) then raise exception 'FAIL: unlink';end if;
 perform public.set_toolbox_family_relationship(u,g,s,'parent');
 denied:=false;
 begin perform public.grant_toolbox_scout_role(u,s,'scout');exception when raise_exception then if sqlerrm<>'Verified parent or guardian permission required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: re-link reused prior consent';end if;
 perform public.set_toolbox_member_active(u,g,false);
 if exists(select 1 from public.user_roles where unit_id=u and role_code='scout' and profile_id=current_setting('pilot.applicant')::uuid) then raise exception 'FAIL: guardian deactivation';end if;
end;
$$;
reset role;
rollback;
