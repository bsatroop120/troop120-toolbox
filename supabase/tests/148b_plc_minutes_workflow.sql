begin;
do $$
declare u uuid; actor uuid; m uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 foreach mode in array array['scribe','spl','sm','asm','other'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(actor,'Fictional Workflow '||mode);
  insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Workflow '||mode,case when mode in ('sm','asm') then 'adult' else 'youth' end) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode in ('sm','asm') then 'leader' else 'scout' end);
  if mode in ('scribe','spl') then
    insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code) values(u,m,case mode when 'scribe' then 'scribe' else 'senior-patrol-leader' end);
  elsif mode in ('sm','asm') then
    insert into public.toolbox_adult_positions(unit_id,member_id,unit_position) values(u,m,case mode when 'sm' then 'scoutmaster' else 'assistant-scoutmaster' end);
  end if;
  perform set_config('plc.workflow.'||mode,actor::text,true);
 end loop;
 perform set_config('plc.workflow.unit',u::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('plc.workflow.unit')::uuid; d jsonb; mid uuid; denied boolean;
begin
 perform set_config('request.jwt.claim.sub',current_setting('plc.workflow.scribe'),true);
 d:=public.save_structured_plc_minutes(u,null,'document123456',date '2026-11-01','{"notes":"first"}'::jsonb,0);mid:=(d->>'id')::uuid;perform set_config('plc.workflow.id',mid::text,true);
 d:=public.transition_structured_plc_minutes(u,mid,1,'submit',null);
 denied:=false;
 begin perform public.transition_structured_plc_minutes(u,mid,2,'delete',null); exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: deleted submitted minutes';end if;
 denied:=false;
 begin perform public.save_structured_plc_minutes(u,mid,'document123456',date '2026-11-01','{}'::jsonb,2); exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: submitted draft editable by scribe';end if;
 perform set_config('request.jwt.claim.sub',current_setting('plc.workflow.asm'),true);
 denied:=false;
 begin perform public.transition_structured_plc_minutes(u,mid,2,'approve',null); exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: ASM approval';end if;
 perform set_config('request.jwt.claim.sub',current_setting('plc.workflow.spl'),true);
 d:=public.transition_structured_plc_minutes(u,mid,2,'approve',null);
 denied:=false;
 begin perform public.transition_structured_plc_minutes(u,mid,3,'delete','SPL cannot delete approved minutes'); exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: SPL deleted approved minutes';end if;
 denied:=false;
 begin perform public.save_structured_plc_minutes(u,mid,'document123456',date '2026-11-01','{}'::jsonb,3); exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: approved minutes editable';end if;
 perform set_config('request.jwt.claim.sub',current_setting('plc.workflow.sm'),true);
 denied:=false;
 begin perform public.transition_structured_plc_minutes(u,mid,3,'delete',''); exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: approved deletion without reason';end if;
 d:=public.transition_structured_plc_minutes(u,mid,3,'reopen','Revision needed');
 if d->>'status'<>'returned' then raise exception 'FAIL: reopen';end if;
 if jsonb_array_length(public.get_structured_plc_minutes_history(u,mid))<>3 then raise exception 'FAIL: revision history';end if;
 perform set_config('request.jwt.claim.sub',current_setting('plc.workflow.other'),true);
 denied:=false;
 begin perform public.get_structured_plc_minutes(u,mid); exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unassigned view';end if;
 denied:=false;
 begin perform public.save_structured_plc_minutes(u,mid,'document123456',date '2026-11-01','{}'::jsonb,4); exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unassigned edit';end if;
end;$$;
reset role;
update public.toolbox_scout_responsibilities set position_code=null where member_id=(select member_id from public.member_accounts where profile_id=current_setting('plc.workflow.scribe')::uuid);
set local role authenticated;
do $$
declare denied boolean:=false;
begin
 perform set_config('request.jwt.claim.sub',current_setting('plc.workflow.scribe'),true);
 begin perform public.save_structured_plc_minutes(current_setting('plc.workflow.unit')::uuid,current_setting('plc.workflow.id')::uuid,'document123456',date '2026-11-01','{}'::jsonb,4);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: former creator retained access after assignment removal';end if;
end;$$;
reset role;
rollback;
