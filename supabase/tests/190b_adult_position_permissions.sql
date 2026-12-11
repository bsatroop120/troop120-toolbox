-- Disposable reference database only: verify the editable grant and existing role boundaries.
begin;
do $$
declare u uuid; other uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.units(name,slug) values('Fictional Permissions Unit','fictional-adult-position-permissions') returning id into other;
 foreach mode in array array['site','secretary','asm','treasurer','combined','parent','unverified','inactive'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@example.invalid',case when mode='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(actor,'Fictional Adult Position '||mode);
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Adult Position '||mode,'adult',mode<>'inactive') returning id into member;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
  insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode='site' then 'admin' when mode='parent' then 'parent' else 'leader' end);
  if mode<>'site' then
   insert into public.toolbox_adult_positions(unit_id,member_id,unit_position,committee_positions) values(u,member,case when mode in ('asm','combined','inactive') then 'assistant-scoutmaster' else 'committee-member' end,
   case when mode in ('treasurer','combined','parent','unverified') then array['treasurer'] when mode='secretary' then array['secretary'] else array[]::text[] end);
  end if;
  perform set_config('adultpos.'||mode,actor::text,true);
 end loop;
 perform set_config('adultpos.unit',u::text,true);
 perform set_config('adultpos.other',other::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('adultpos.unit')::uuid; other uuid:=current_setting('adultpos.other')::uuid; s jsonb; a jsonb; d jsonb; mid uuid; denied boolean; mode text;
begin
 if has_function_privilege('anon','public.get_toolbox_adult_position_permissions(uuid)','execute') or has_function_privilege('authenticated','toolbox_private.adult_plc_minutes_level(uuid)','execute') or has_table_privilege('authenticated','toolbox_private.adult_position_permission_settings','SELECT') then raise exception 'FAIL: direct permission access';end if;
 perform set_config('request.jwt.claim.sub',current_setting('adultpos.asm'),true);
 if not (public.get_toolbox_plc_role_access(u)->>'can_create')::boolean then raise exception 'FAIL: default ASM creation lost';end if;
 denied:=false;begin perform public.save_toolbox_adult_position_permissions(u,0,'{"assistant-scoutmaster":"Manage"}');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: nonadmin settings write';end if;
 perform set_config('request.jwt.claim.sub',current_setting('adultpos.site'),true);
 s:=public.get_toolbox_adult_position_permissions(u);
 if s->>'revision'<>'0' or s->'overrides'<>'{}'::jsonb then raise exception 'FAIL: default settings';end if;
 denied:=false;begin perform public.save_toolbox_adult_position_permissions(other,0,'{"secretary":"Manage"}');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit setting';end if;
 denied:=false;begin perform public.save_toolbox_adult_position_permissions(u,0,'{"not-a-position":"Manage"}');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unknown position';end if;
 denied:=false;begin perform public.save_toolbox_adult_position_permissions(u,0,'{"secretary":"Approve"}');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unsupported level';end if;
 s:=public.save_toolbox_adult_position_permissions(u,0,'{"assistant-scoutmaster":"None","treasurer":"Create","secretary":"Edit"}');
 if s->>'revision'<>'1' then raise exception 'FAIL: save revision';end if;
 denied:=false;begin perform public.save_toolbox_adult_position_permissions(u,0,'{}');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: stale save';end if;
 perform set_config('request.jwt.claim.sub',current_setting('adultpos.asm'),true);
 a:=public.get_toolbox_plc_role_access(u);
 if (a->>'can_create')::boolean or (a->>'can_view')::boolean then raise exception 'FAIL: ASM revocation';end if;
 foreach mode in array array['treasurer','combined','secretary','parent','unverified','inactive'] loop
  perform set_config('request.jwt.claim.sub',current_setting('adultpos.'||mode),true);
  a:=public.get_toolbox_plc_role_access(u);
  if (a->>'can_create')::boolean is distinct from (mode in ('treasurer','combined','secretary')) or (a->>'can_edit_shared')::boolean is distinct from (mode='secretary') or (a->>'can_review')::boolean or (a->>'can_reopen')::boolean then raise exception 'FAIL: role %: %',mode,a;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('adultpos.treasurer'),true);
 d:=public.save_structured_plc_minutes(u,null,null,date '2026-12-01','{}',0);mid:=(d->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',current_setting('adultpos.secretary'),true);
 d:=public.save_structured_plc_minutes(u,mid,null,date '2026-12-01','{"notes":"shared edit"}',1);
 if d->>'version'<>'2' then raise exception 'FAIL: configured shared edit';end if;
 denied:=false;begin perform public.transition_structured_plc_minutes(u,mid,2,'delete',null);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: Edit permits deletion';end if;
 d:=public.transition_structured_plc_minutes(u,mid,2,'submit',null);
 denied:=false;begin perform public.transition_structured_plc_minutes(u,mid,3,'approve',null);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: adult approval';end if;
 perform set_config('request.jwt.claim.sub',current_setting('adultpos.site'),true);
 s:=public.save_toolbox_adult_position_permissions(u,1,'{"secretary":"Manage","treasurer":"View"}');
 perform set_config('request.jwt.claim.sub',current_setting('adultpos.secretary'),true);
 a:=public.get_toolbox_plc_role_access(u);
 if not (a->>'can_reopen')::boolean or (a->>'can_review')::boolean then raise exception 'FAIL: Manage scope';end if;
 perform set_config('request.jwt.claim.sub',current_setting('adultpos.treasurer'),true);
 a:=public.get_toolbox_plc_role_access(u);
 if not (a->>'can_view')::boolean or (a->>'can_create')::boolean then raise exception 'FAIL: View scope';end if;
 perform set_config('request.jwt.claim.sub',current_setting('adultpos.site'),true);
 s:=public.save_toolbox_adult_position_permissions(u,2,'{}');
 if s->>'revision'<>'3' or s->'overrides'<>'{}'::jsonb then raise exception 'FAIL: reset';end if;
 perform set_config('request.jwt.claim.sub',current_setting('adultpos.asm'),true);
 if not (public.get_toolbox_plc_role_access(u)->>'can_create')::boolean then raise exception 'FAIL: reset did not restore default';end if;
end;$$;
reset role;
do $$
begin
 if (select count(*) from public.audit_logs where action='permission.adult_positions.saved' and unit_id=current_setting('adultpos.unit')::uuid)<>3 then raise exception 'FAIL: permission audit';end if;
end;$$;
rollback;
