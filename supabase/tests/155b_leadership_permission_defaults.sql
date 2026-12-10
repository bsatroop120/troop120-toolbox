-- Use fictional isolated records only. Never execute against production.
begin;
do $$
declare u uuid; other_u uuid; p uuid; m uuid; k text; target uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 if exists(select 1 from toolbox_private.leadership_permission_defaults) then raise exception 'Isolated test database required';end if;
 insert into public.units(name,slug) values('Fictional permission unit','fictional-lp-defaults-other') returning id into other_u;
 perform set_config('lp_test.unit',u::text,true);
 perform set_config('lp_test.other',other_u::text,true);
 foreach k in array array['site','second','delegated','leader','parent','scout','unverified','inactive','otheradmin','outsider'] loop
  p:=gen_random_uuid();target:=case when k='otheradmin' then other_u else u end;
  insert into auth.users(id,email,email_confirmed_at) values(p,p::text||'@example.invalid',case when k='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(p,'Fictional leadership defaults test');
  perform set_config('lp_test.'||k,p::text,true);
  if k='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active)
  values(target,'Fictional leadership defaults test',case when k='scout' then 'youth' else 'adult' end,k<>'inactive') returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(p,target,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(p,target,
   case when k in ('site','second','unverified','inactive','otheradmin') then 'admin' when k='delegated' then 'unit_admin' else k end);
 end loop;
 perform set_config('lp_test.matrix',$matrix${"adult-admin":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"adult-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"parent":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"senior-patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"assistant-senior-patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"junior-assistant-scoutmaster":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"assistant-patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"troop-guide":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"quartermaster":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"scribe":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"historian":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"librarian":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"instructor":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"chaplain-aide":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"den-chief":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"outdoor-ethics":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"webmaster":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"bugler":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"oa-representative":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"troop-member":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"}}$matrix$,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('lp_test.unit')::uuid; other_u uuid:=current_setting('lp_test.other')::uuid;
 matrix jsonb:=current_setting('lp_test.matrix')::jsonb; customized jsonb; invalid jsonb; data jsonb; k text; denied boolean;
begin
 if has_function_privilege('anon','public.get_toolbox_leadership_permission_defaults(uuid)','EXECUTE')
 or has_function_privilege('anon','public.save_toolbox_leadership_permission_defaults(uuid,integer,jsonb)','EXECUTE')
 or has_function_privilege('service_role','public.save_toolbox_leadership_permission_defaults(uuid,integer,jsonb)','EXECUTE')
 or has_table_privilege('authenticated','toolbox_private.leadership_permission_defaults','SELECT')
 or has_table_privilege('authenticated','toolbox_private.leadership_permission_defaults','INSERT')
 or has_table_privilege('authenticated','toolbox_private.leadership_permission_defaults','UPDATE')
 then raise exception 'FAIL: unexpected permission grant';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_test.site'),true);
 data:=public.get_toolbox_leadership_permission_defaults(u);
 if data->>'revision'<>'0' or data->'matrix'<>'null'::jsonb or data->>'enforced'<>'false' then raise exception 'FAIL: initial state';end if;
 customized:=jsonb_set(jsonb_set(matrix,'{quartermaster,quartermaster}','"Manage"'),'{parent,attendance}','"Inherit – View Only"');
 data:=public.save_toolbox_leadership_permission_defaults(u,0,customized);
 if data->>'revision'<>'1' or data->'matrix' is distinct from customized or data->>'enforced'<>'false' then raise exception 'FAIL: exact capture';end if;
 if public.save_toolbox_leadership_permission_defaults(u,1,customized)->>'revision'<>'1' then raise exception 'FAIL: redundant revision';end if;
 foreach invalid in array array[matrix-'scribe',matrix||'{"site-admin":{}}'::jsonb,jsonb_set(matrix,'{scribe,reports}','"Edit"'),jsonb_set(matrix,'{parent,reports}','null'),jsonb_set(matrix,'{parent,attendance}','["View"]'),jsonb_set(matrix,'{adult-admin,committee-minutes}','"Manage"')] loop
  denied:=false;
  begin perform public.save_toolbox_leadership_permission_defaults(u,1,invalid);
  exception when raise_exception then if sqlerrm<>'Invalid leadership permission defaults' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: invalid matrix accepted';end if;
 end loop;
 foreach k in array array['delegated','leader','parent','scout','unverified','inactive','otheradmin','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('lp_test.'||k),true);
  denied:=false;
  begin perform public.get_toolbox_leadership_permission_defaults(u);
  exception when raise_exception then if sqlerrm<>'Site Admin access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized read %',k;end if;
  denied:=false;
  begin perform public.save_toolbox_leadership_permission_defaults(u,1,matrix);
  exception when raise_exception then if sqlerrm<>'Site Admin access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized save %',k;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('lp_test.second'),true);
 if public.get_toolbox_leadership_permission_defaults(u)->'matrix' is distinct from customized then raise exception 'FAIL: shared settings';end if;
 data:=public.save_toolbox_leadership_permission_defaults(u,1,matrix);
 if data->>'revision'<>'2' then raise exception 'FAIL: revision not advanced';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_test.site'),true);
 denied:=false;
 begin perform public.save_toolbox_leadership_permission_defaults(u,1,customized);
 exception when raise_exception then if sqlerrm<>'Defaults changed; reopen Leadership Permissions' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: stale revision allowed';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_test.otheradmin'),true);
 data:=public.get_toolbox_leadership_permission_defaults(other_u);
 if data->>'revision'<>'0' then raise exception 'FAIL: cross-unit leakage';end if;
 perform public.save_toolbox_leadership_permission_defaults(other_u,0,customized);
end;$$;
reset role;
do $$
begin
 if (select count(*) from public.audit_logs where action='permission.leadership.defaults_staged')<>3 then raise exception 'FAIL: audit records';end if;
end;$$;
rollback;
