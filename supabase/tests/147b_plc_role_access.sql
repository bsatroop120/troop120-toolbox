-- Synthetic role checks; no production data is changed.
begin;
do $$
declare u uuid; guardian uuid; actor uuid; m uuid; patrol uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional PLC Guardian','adult') returning id into guardian;
 insert into public.patrols(unit_id,name) values(u,'Fictional PLC Role Patrol') returning id into patrol;
 foreach mode in array array['spl','aspl','scribe','pl','sm','asm','unassigned','inactive','unverified','unconsented','parentonly'] loop
   actor:=gen_random_uuid();
   insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@example.invalid',case when mode='unverified' then null else now() end);
   insert into public.profiles(id,display_name) values(actor,'Fictional PLC '||mode);
   insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional PLC '||mode,case when mode in ('sm','asm','parentonly') then 'adult' else 'youth' end,mode<>'inactive') returning id into m;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,m);
  if exists(select 1 from public.members where unit_id=u and id=m and active and member_type='youth') and mode<>'unconsented' then
   insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values(u,guardian,m,'guardian');
   insert into toolbox_private.scout_account_consent_events(unit_id,adult_member_id,scout_member_id,decision,notice_version) values(u,guardian,m,'confirmed','scout-account-pilot-v1');
  end if;
   insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode='parentonly' then 'parent' when mode in ('sm','asm') then 'leader' else 'scout' end);
   if mode in ('spl','aspl','scribe','unverified','unconsented') then
     insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code,extra_position_codes)
       values(u,m,'historian',array[case mode when 'spl' then 'senior-patrol-leader' when 'aspl' then 'assistant-senior-patrol-leader' else 'scribe' end]);
   elsif mode='pl' then
     insert into public.patrol_members(unit_id,patrol_id,member_id,patrol_position) values(u,patrol,m,'patrol-leader');
   elsif mode in ('sm','asm','parentonly') then
     insert into public.toolbox_adult_positions(unit_id,member_id,unit_position,extra_unit_positions)
       values(u,m,'committee-member',array[case mode when 'sm' then 'scoutmaster' else 'assistant-scoutmaster' end]);
   end if;
   perform set_config('plc.role.'||mode,actor::text,true);
 end loop;
 perform set_config('plc.role.unit',u::text,true);
 -- This test also runs after all forward migrations have been replayed.
 perform set_config('plc.role.adult_creator_migration',(to_regprocedure('toolbox_private.plc_adult_creator_allowed(uuid)') is not null)::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('plc.role.unit')::uuid; mode text; a jsonb;
begin
 if has_function_privilege('anon','public.get_toolbox_plc_role_access(uuid)','execute') then raise exception 'FAIL: anonymous grant';end if;
 foreach mode in array array['spl','aspl','scribe','pl','sm','asm','unassigned','inactive','unverified','unconsented','parentonly'] loop
   perform set_config('request.jwt.claim.sub',current_setting('plc.role.'||mode),true);
   a:=public.get_toolbox_plc_role_access(u);
   if (a->>'can_view')::boolean is distinct from (mode in ('spl','aspl','scribe','pl','sm','asm'))
    or (a->>'can_create')::boolean is distinct from (mode in ('spl','aspl','scribe','pl','sm') or (mode='asm' and current_setting('plc.role.adult_creator_migration')::boolean))
    or (a->>'can_review')::boolean is distinct from (mode='spl')
    or (a->>'can_reopen')::boolean is distinct from (mode in ('spl','sm'))
   then raise exception 'FAIL: role scope %: %',mode,a;end if;
   if (public.get_toolbox_plc_role_access(gen_random_uuid())->>'can_view')::boolean then raise exception 'FAIL: cross unit';end if;
 end loop;
end;$$;
reset role;
rollback;
