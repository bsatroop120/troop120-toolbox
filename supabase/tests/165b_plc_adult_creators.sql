-- Synthetic accounts and documents; all fixture changes roll back.
begin;
do $$
declare u uuid; actor uuid; m uuid; mode text; roles text[]:=array['asm','extra-asm','treasurer','other-adult','parent-treasurer','inactive-asm','unverified-treasurer','admin-asm'];
begin
 select id into strict u from public.units where slug='troop-120';
 foreach mode in array roles loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@example.invalid',case when mode='unverified-treasurer' then null else now() end);
  insert into public.profiles(id,display_name) values(actor,'Fictional PLC Creator '||mode);
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional PLC Creator '||mode,'adult',mode<>'inactive-asm') returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode='parent-treasurer' then 'parent' when mode='admin-asm' then 'unit_admin' else 'leader' end);
  insert into public.toolbox_adult_positions(unit_id,member_id,unit_position,extra_unit_positions,committee_positions) values(u,m,
   case when mode in ('asm','inactive-asm','admin-asm') then 'assistant-scoutmaster' else 'committee-member' end,
   case when mode='extra-asm' then array['assistant-scoutmaster'] when mode='admin-asm' then array['scoutmaster'] else array[]::text[] end,
   case when mode in ('treasurer','parent-treasurer','unverified-treasurer') then array['treasurer'] else array[]::text[] end);
  perform set_config('plc.creator.'||replace(mode,'-','_'),actor::text,true);
 end loop;
 perform set_config('plc.creator.unit',u::text,true);
 -- Ensure the released matrix explicitly gives Troop Admin View and Adult Leader Manage.
 insert into toolbox_private.leadership_permission_release(unit_id,revision,matrix,enabled_features,released_by) values(u,1,$matrix${"adult-admin":{"reports":"None","plc-agendas":"None","plc-minutes":"View","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"adult-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"Manage","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"parent":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"senior-patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"assistant-senior-patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"junior-assistant-scoutmaster":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"assistant-patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"troop-guide":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"quartermaster":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"scribe":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"historian":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"librarian":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"instructor":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"chaplain-aide":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"den-chief":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"outdoor-ethics":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"webmaster":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"bugler":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"oa-representative":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"troop-member":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"}}$matrix$::jsonb,array['plc-minutes'],current_setting('plc.creator.asm')::uuid)
 on conflict(unit_id) do update set matrix=excluded.matrix,enabled_features=excluded.enabled_features;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('plc.creator.unit')::uuid; mode text; a jsonb; d jsonb; mid uuid; first_id uuid; denied boolean;
begin
 if has_function_privilege('authenticated','toolbox_private.plc_minutes_is_treasurer(uuid,uuid)','execute') then raise exception 'FAIL: private helper exposed';end if;
 foreach mode in array array['asm','extra-asm','treasurer','other-adult','parent-treasurer','inactive-asm','unverified-treasurer','admin-asm'] loop
  perform set_config('request.jwt.claim.sub',current_setting('plc.creator.'||replace(mode,'-','_')),true);
  a:=public.get_toolbox_plc_role_access(u);
  if (a->>'can_create')::boolean is distinct from (mode in ('asm','extra-asm','treasurer','admin-asm')) or (a->>'can_edit_shared')::boolean or (a->>'can_review')::boolean or (a->>'can_reopen')::boolean then raise exception 'FAIL: wrong role scope %: %',mode,a;end if;
  if (public.get_toolbox_plc_role_access(gen_random_uuid())->>'can_create')::boolean then raise exception 'FAIL: cross-unit permission';end if;
  if mode in ('asm','extra-asm','treasurer','admin-asm') then
   d:=public.save_structured_plc_minutes(u,null,null,date '2026-11-01','{"notes":"draft"}'::jsonb,0);mid:=(d->>'id')::uuid;
   if jsonb_array_length(public.get_structured_plc_minutes(u,mid))<>1 then raise exception 'FAIL: cannot read own draft %',mode;end if;
   perform public.get_plc_participation_data(u,mid,null);
   d:=public.save_structured_plc_minutes(u,mid,null,date '2026-11-01','{"notes":"edited"}'::jsonb,1);
   if d->>'version'<>'2' then raise exception 'FAIL: own autosave %',mode;end if;
   if first_id is null then first_id:=mid;
   else
    denied:=false;begin perform public.save_structured_plc_minutes(u,first_id,null,date '2026-11-01','{}'::jsonb,2);exception when raise_exception then denied:=true;end;
    if not denied then raise exception 'FAIL: shared edit %',mode;end if;
   end if;
   -- No creator-only grant permits deleting minutes.
   denied:=false;begin perform public.transition_structured_plc_minutes(u,mid,2,'delete',null);exception when raise_exception then denied:=true;end;
   if not denied then raise exception 'FAIL: new creator has delete access %',mode;end if;
   -- Leave the first draft open so the next creators cannot edit it.
   if mid<>first_id then
    d:=public.transition_structured_plc_minutes(u,mid,2,'submit',null);
    if d->>'status'<>'submitted' then raise exception 'FAIL: cannot submit %',mode;end if;
    denied:=false;begin perform public.transition_structured_plc_minutes(u,mid,3,'approve',null);exception when raise_exception then denied:=true;end;
    if not denied then raise exception 'FAIL: self approval %',mode;end if;
   end if;
  else
   denied:=false;begin perform public.save_structured_plc_minutes(u,null,null,date '2026-11-01','{}'::jsonb,0);exception when raise_exception then denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized create %',mode;end if;
  end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('plc.creator.asm'),true);
 d:=public.transition_structured_plc_minutes(u,first_id,2,'submit',null);
 if d->>'status'<>'submitted' then raise exception 'FAIL: ASM submit';end if;
end;$$;
reset role;
update public.toolbox_adult_positions set committee_positions=array[]::text[] where member_id=(select member_id from public.member_accounts where profile_id=current_setting('plc.creator.treasurer')::uuid);
set local role authenticated;
do $$
declare u uuid:=current_setting('plc.creator.unit')::uuid;
begin
 perform set_config('request.jwt.claim.sub',current_setting('plc.creator.treasurer'),true);
 if (public.get_toolbox_plc_role_access(u)->>'can_create')::boolean then raise exception 'FAIL: removed assignment retains create access';end if;
end;$$;
reset role;
update toolbox_private.leadership_permission_release set matrix=jsonb_set(matrix,'{adult-leader,plc-minutes}','"None"'::jsonb) where unit_id=current_setting('plc.creator.unit')::uuid;
set local role authenticated;
do $$
declare u uuid:=current_setting('plc.creator.unit')::uuid;
begin
 perform set_config('request.jwt.claim.sub',current_setting('plc.creator.asm'),true);
 if (public.get_toolbox_plc_role_access(u)->>'can_create')::boolean then
  raise exception 'FAIL: explicit None not enforced';
 end if;
end;$$;
reset role;
rollback;
