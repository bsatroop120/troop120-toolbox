begin;
do $$
declare u uuid; v uuid; p uuid; m uuid; kind text; ids jsonb:='{}'; mem jsonb:='{}';
begin
 insert into public.units(name,slug) values('Historian permission test','fictional-historian-permissions') returning id into u;
 insert into public.units(name,slug) values('Other test','fictional-historian-other') returning id into v;
 foreach kind in array array['admin','leader','historian','ordinary','parent','unconsented','other'] loop
  p:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(p,p::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(p,'Fictional History Test');
  insert into public.members(unit_id,display_name,member_type,active)
   values(case when kind='other' then v else u end,'Fictional History Test',case when kind in ('historian','ordinary','unconsented') then 'youth' else 'adult' end,true) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(p,case when kind='other' then v else u end,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(p,case when kind='other' then v else u end,case when kind in ('historian','ordinary','unconsented') then 'scout' when kind='parent' then 'parent' when kind='admin' then 'admin' else 'leader' end);
  ids:=ids||jsonb_build_object(kind,p);mem:=mem||jsonb_build_object(kind,m);
 end loop;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
 values(u,(mem->>'parent')::uuid,(mem->>'historian')::uuid,'parent'),(u,(mem->>'parent')::uuid,(mem->>'ordinary')::uuid,'parent'),(u,(mem->>'parent')::uuid,(mem->>'unconsented')::uuid,'parent');
 insert into toolbox_private.scout_account_consent_events(unit_id,adult_member_id,scout_member_id,decision,notice_version)
 values(u,(mem->>'parent')::uuid,(mem->>'historian')::uuid,'confirmed','scout-account-pilot-v1'),(u,(mem->>'parent')::uuid,(mem->>'ordinary')::uuid,'confirmed','scout-account-pilot-v1');
 insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code,extra_position_codes)
 values(u,(mem->>'historian')::uuid,'historian',array[]::text[]),(u,(mem->>'unconsented')::uuid,'historian',array[]::text[]);
 insert into public.toolbox_adult_positions(unit_id,member_id,unit_position) values(u,(mem->>'leader')::uuid,'scoutmaster');
 perform set_config('hist.unit',u::text,true);perform set_config('hist.other',v::text,true);perform set_config('hist.ids',ids::text,true);
 if not toolbox_private.valid_adult_position_permissions('{"historian:scoutmaster":"Manage"}'::jsonb) or toolbox_private.valid_adult_position_permissions('{"historian:scoutmaster":"Create"}'::jsonb) then raise exception 'Historian adult choices invalid';end if;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('hist.unit')::uuid; ids jsonb:=current_setting('hist.ids')::jsonb; actor text; expected integer; matrix jsonb; result jsonb;
begin
 foreach actor in array array['admin','leader','historian','ordinary','parent','unconsented','other'] loop
  perform set_config('request.jwt.claim.sub',ids->>actor,true);
  expected:=case actor when 'admin' then 3 when 'leader' then 1 when 'historian' then 2 else 0 end;
  if (public.get_toolbox_historian_access(u)->>'level')::integer<>expected then raise exception 'Unexpected level for fictional %',actor; end if;
  if actor<>'other' and (public.get_toolbox_historian_access(current_setting('hist.other')::uuid)->>'level')::integer<>0 then raise exception 'Cross-unit leak';end if;
 end loop;
 -- Existing save API accepts the expanded matrix; unrelated permissions retain their choices.
 select jsonb_object_agg(role,jsonb_build_object('reports','None','plc-agendas','None','plc-minutes','None','committee-minutes','None','attendance','None','quartermaster','None','meeting-plans','None','announcements','None','historian',case role when 'adult-leader' then 'Edit' when 'historian' then 'View' else 'None' end))
 into matrix from unnest(array['adult-admin','adult-leader','parent','senior-patrol-leader','assistant-senior-patrol-leader','junior-assistant-scoutmaster','patrol-leader','assistant-patrol-leader','troop-guide','quartermaster','scribe','historian','librarian','instructor','chaplain-aide','den-chief','outdoor-ethics','webmaster','bugler','oa-representative','troop-member']) role;
 perform set_config('request.jwt.claim.sub',ids->>'admin',true);
 result:=public.save_toolbox_leadership_permission_settings(u,0,0,matrix);
 if result->'matrix' is distinct from matrix then raise exception 'Historian matrix not saved exactly';end if;
 perform public.save_toolbox_adult_position_permissions(u,0,'{"historian:scoutmaster":"View"}');
 perform set_config('request.jwt.claim.sub',ids->>'leader',true);
 if (public.get_toolbox_historian_access(u)->>'level')::integer<>1 then raise exception 'Position cap failed';end if;
 perform set_config('request.jwt.claim.sub',ids->>'historian',true);
 if (public.get_toolbox_historian_access(u)->>'level')::integer<>1 then raise exception 'Saved scout grant not applied';end if;
 if has_function_privilege('anon','public.get_toolbox_historian_access(uuid)','execute') or has_function_privilege('authenticated','toolbox_private.historian_access_level(uuid)','execute') then raise exception 'Unexpected Historian function grant';end if;
end;$$;
reset role;
rollback;
