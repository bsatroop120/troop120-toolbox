-- 118B: Fictional accounts in the isolated reference database only.
begin;
do $$
declare u uuid; actor uuid; m uuid; mode text; denied boolean;
begin
 select id into strict u from public.units where slug='troop-120';
 if exists(select 1 from public.toolbox_adult_positions where unit_id=u and (unit_position='scoutmaster' or 'scoutmaster'=any(extra_unit_positions))) then
  raise exception 'Single Scoutmaster test requires a clean reference troop';
 end if;
 perform set_config('sm118.unit',u::text,true);
 foreach mode in array array['admin','oldsm','newsm','assistant','guardian','scout','inactive'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(actor,'Fictional 118 '||mode);
  insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Fictional 118 '||mode,case when mode='scout' then 'youth' else 'adult' end,mode<>'inactive') returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,
   case when mode='scout' then 'scout' when mode='guardian' then 'parent' when mode='admin' then 'admin' else 'leader' end);
  perform set_config('sm118.actor_'||mode,actor::text,true);
  perform set_config('sm118.member_'||mode,m::text,true);
 end loop;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
 values(u,current_setting('sm118.member_guardian')::uuid,current_setting('sm118.member_scout')::uuid,'parent');
 denied:=false;
 begin
  insert into public.toolbox_adult_positions(unit_id,member_id,unit_position) values(u,current_setting('sm118.member_inactive')::uuid,'scoutmaster');
 exception when raise_exception then
  if sqlerrm<>'Scoutmaster must be an active adult' then raise;end if;denied:=true;
 end;
 if not denied then raise exception 'FAIL: inactive appointment';end if;
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('sm118.unit')::uuid;
 oldsm uuid:=current_setting('sm118.member_oldsm')::uuid; newsm uuid:=current_setting('sm118.member_newsm')::uuid;
 asm uuid:=current_setting('sm118.member_assistant')::uuid;
 r jsonb; denied boolean; idx text; t uuid;
begin
 if has_function_privilege('authenticated','toolbox_private.require_active_scoutmaster()','EXECUTE')
 or has_function_privilege('authenticated','toolbox_private.message_route(uuid,uuid)','EXECUTE')
 or has_table_privilege('authenticated','public.toolbox_adult_positions','INSERT,UPDATE,DELETE') then raise exception 'FAIL: private grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('sm118.actor_scout'),true);
 if (public.get_toolbox_message_context(u)->>'can_send')::boolean then raise exception 'FAIL: routing with no Scoutmaster';end if;
 perform set_config('request.jwt.claim.sub',current_setting('sm118.actor_admin'),true);
 r:=public.save_toolbox_adult_position_list(u,oldsm,0,array['scoutmaster','committee-member'],array[]::text[]);
 if r->>'unit_position'<>'committee-member' or r->'unit_positions' is distinct from '["committee-member","scoutmaster"]'::jsonb then raise exception 'FAIL: additional Scoutmaster assignment';end if;
 perform public.save_toolbox_adult_position_list(u,newsm,0,array['assistant-scoutmaster'],array[]::text[]);
 perform public.save_toolbox_adult_position_list(u,asm,0,array['assistant-scoutmaster'],array[]::text[]);
 denied:=false;
 begin
  perform public.save_toolbox_adult_position_list(u,newsm,1,array['assistant-scoutmaster','scoutmaster'],array[]::text[]);
 exception when unique_violation then
  get stacked diagnostics idx=constraint_name;
  if idx<>'toolbox_adult_positions_one_scoutmaster_per_unit' then raise;end if;denied:=true;
 end;
 if not denied then raise exception 'FAIL: second Scoutmaster via multi-position API';end if;
 denied:=false;
 begin
  perform public.save_toolbox_adult_positions(u,newsm,1,'scoutmaster',array[]::text[]);
 exception when unique_violation then
  get stacked diagnostics idx=constraint_name;
  if idx<>'toolbox_adult_positions_one_scoutmaster_per_unit' then raise;end if;denied:=true;
 end;
 if not denied then raise exception 'FAIL: second Scoutmaster via legacy API';end if;
 perform set_config('request.jwt.claim.sub',current_setting('sm118.actor_scout'),true);
 r:=public.get_toolbox_message_context(u);
 if not (r->>'can_send')::boolean or jsonb_array_length(r->'recipients')<>2
 or not exists(select 1 from jsonb_array_elements(r->'recipients') x where x->>'kind'='scoutmaster' and x->>'name'='Fictional 118 oldsm')
 or not exists(select 1 from jsonb_array_elements(r->'recipients') x where x->>'kind'='guardian' and x->>'name'='Fictional 118 guardian') then raise exception 'FAIL: route to additional position and guardian';end if;
 t:=public.send_toolbox_scoutmaster_message(u,'conference','Fictional old appointment',gen_random_uuid());
 perform set_config('sm118.old_thread',t::text,true);
 perform set_config('request.jwt.claim.sub',current_setting('sm118.actor_oldsm'),true);
 if not (public.get_toolbox_message_context(u)->>'is_scoutmaster')::boolean or not (public.get_toolbox_message_thread(u,t)->>'can_reply')::boolean then raise exception 'FAIL: current Scoutmaster access';end if;
 perform set_config('request.jwt.claim.sub',current_setting('sm118.actor_guardian'),true);
 if jsonb_array_length(public.get_toolbox_message_thread(u,t)->'people')<>3 then raise exception 'FAIL: guardian included';end if;
 perform set_config('request.jwt.claim.sub',current_setting('sm118.actor_admin'),true);
 perform public.save_toolbox_adult_position_list(u,oldsm,1,array['committee-member'],array[]::text[]);
 perform public.save_toolbox_adult_position_list(u,newsm,1,array['scoutmaster'],array[]::text[]);
 perform set_config('request.jwt.claim.sub',current_setting('sm118.actor_oldsm'),true);
 denied:=false;begin perform public.get_toolbox_message_thread(u,t);exception when raise_exception then if sqlerrm<>'Conversation unavailable' then raise;end if;denied:=true;end;
 if not denied or (public.get_toolbox_message_context(u)->>'is_scoutmaster')::boolean then raise exception 'FAIL: former Scoutmaster access';end if;
 perform set_config('request.jwt.claim.sub',current_setting('sm118.actor_newsm'),true);
 denied:=false;begin perform public.get_toolbox_message_thread(u,t);exception when raise_exception then if sqlerrm<>'Conversation unavailable' then raise;end if;denied:=true;end;
 if not denied or not (public.get_toolbox_message_context(u)->>'is_scoutmaster')::boolean then raise exception 'FAIL: new Scoutmaster inherited history or not recognized';end if;
 perform set_config('request.jwt.claim.sub',current_setting('sm118.actor_scout'),true);
 if (public.get_toolbox_message_thread(u,t)->>'can_reply')::boolean then raise exception 'FAIL: old conversation still writable';end if;
 t:=public.send_toolbox_scoutmaster_message(u,'conference','Fictional new appointment',gen_random_uuid());
 perform set_config('sm118.new_thread',t::text,true);
 perform set_config('request.jwt.claim.sub',current_setting('sm118.actor_newsm'),true);
 if not (public.get_toolbox_message_thread(u,t)->>'can_reply')::boolean then raise exception 'FAIL: new conversation not routed';end if;
 perform set_config('request.jwt.claim.sub',current_setting('sm118.actor_guardian'),true);
 if jsonb_array_length(public.get_toolbox_message_thread(u,t)->'people')<>3 then raise exception 'FAIL: guardian missing after transfer';end if;
end;
$$;
reset role;
do $$
declare u uuid:=current_setting('sm118.unit')::uuid; newsm uuid:=current_setting('sm118.member_newsm')::uuid;
 asm uuid:=current_setting('sm118.member_assistant')::uuid; denied boolean; idx text;
begin
 denied:=false;
 begin update public.toolbox_adult_positions set extra_unit_positions=array['scoutmaster'] where unit_id=u and member_id=asm;
 exception when unique_violation then get stacked diagnostics idx=constraint_name;if idx<>'toolbox_adult_positions_one_scoutmaster_per_unit' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: direct duplicate update';end if;
 update public.members set active=false where unit_id=u and id=newsm;
 if exists(select 1 from public.toolbox_adult_positions where unit_id=u and member_id=newsm and (unit_position='scoutmaster' or 'scoutmaster'=any(extra_unit_positions))) then raise exception 'FAIL: deactivation did not release position';end if;
 update public.toolbox_adult_positions set extra_unit_positions=array['scoutmaster'] where unit_id=u and member_id=asm;
 update public.members set active=true where unit_id=u and id=newsm;
 if (select count(*) from public.toolbox_adult_positions where unit_id=u and (unit_position='scoutmaster' or 'scoutmaster'=any(extra_unit_positions)))<>1 then raise exception 'FAIL: reactivation created duplicate';end if;
 if not exists(select 1 from public.toolbox_adult_positions where unit_id=u and member_id=asm and 'scoutmaster'=any(extra_unit_positions)) then raise exception 'FAIL: reassignment after deactivation';end if;
end;
$$;
rollback;
