-- 054: inspect exact member dependencies and remove explicitly approved personal data.
create function public.preview_toolbox_member_deletion(p_unit_id uuid,p_member_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_member public.members%rowtype; v_profile uuid; fk record; n bigint;
 v_remove jsonb; v_blockers jsonb:='[]'::jsonb;
begin
 if auth.uid() is null or not toolbox_private.has_staff_access(p_unit_id,true) then raise exception 'Administrator access required';end if;
 select * into v_member from public.members where unit_id=p_unit_id and id=p_member_id;
 if not found then raise exception 'Member not found';end if;
 if v_member.active then raise exception 'Deactivate the member before deleting';end if;
 select profile_id into v_profile from public.member_accounts where unit_id=p_unit_id and member_id=p_member_id;
 if v_profile is not null then
  if v_profile=auth.uid() or exists(select 1 from toolbox_private.permanent_administrator where unit_id=p_unit_id and profile_id=v_profile) then
   v_blockers:=v_blockers||jsonb_build_array('Protected administrator');
  end if;
  if exists(select 1 from public.user_roles where unit_id=p_unit_id and profile_id=v_profile) then
   v_blockers:=v_blockers||jsonb_build_array('Assigned access roles');
  end if;
  if exists(select 1 from public.access_requests where unit_id=p_unit_id and profile_id=v_profile and status='pending') then
   v_blockers:=v_blockers||jsonb_build_array('Pending access requests');
  end if;
 end if;
 select jsonb_build_object(
  'Patrol assignments',(select count(*) from public.patrol_members where unit_id=p_unit_id and member_id=p_member_id),
  'Position records',(select count(*) from public.toolbox_scout_responsibilities where unit_id=p_unit_id and member_id=p_member_id),
  'Rank workbook answers',(select count(*) from public.toolbox_advancement_answers where unit_id=p_unit_id and scout_id=p_member_id),
  'Merit badge workbooks',(select count(*) from public.toolbox_merit_badge_workbooks where unit_id=p_unit_id and scout_id=p_member_id),
  'Merit badge answers',(select count(*) from public.toolbox_merit_badge_answers where unit_id=p_unit_id and scout_id=p_member_id),
  'Account links',(select count(*) from public.member_accounts where unit_id=p_unit_id and member_id=p_member_id)
 ) into v_remove;
 -- Inspect all other direct references, including ON DELETE CASCADE constraints.
 for fk in
  select ns.nspname,c.relname,con.conname,
   string_agg(format('t.%I = m.%I',a.attname,b.attname),' and ' order by k.ord) as predicate
  from pg_catalog.pg_constraint con
  join pg_catalog.pg_class c on c.oid=con.conrelid
  join pg_catalog.pg_namespace ns on ns.oid=c.relnamespace
  cross join lateral unnest(con.conkey,con.confkey) with ordinality k(src,dst,ord)
  join pg_catalog.pg_attribute a on a.attrelid=con.conrelid and a.attnum=k.src
  join pg_catalog.pg_attribute b on b.attrelid=con.confrelid and b.attnum=k.dst
  where con.contype='f' and con.confrelid='public.members'::regclass
    and con.conrelid not in ('public.member_accounts'::regclass,'public.patrol_members'::regclass,
      'public.toolbox_scout_responsibilities'::regclass,'public.toolbox_advancement_answers'::regclass,
      'public.toolbox_merit_badge_workbooks'::regclass)
  group by con.oid,ns.nspname,c.relname,con.conname
  order by ns.nspname,c.relname,con.conname
 loop
  execute format('select count(*) from %I.%I t join public.members m on %s where m.id=$1 and m.unit_id=$2',fk.nspname,fk.relname,fk.predicate)
   into n using p_member_id,p_unit_id;
  if n>0 then
   v_blockers:=v_blockers||jsonb_build_array(
    (case fk.relname when 'family_relationships' then 'Family relationships'
      when 'scout_account_consent_events' then 'Guardian permission history'
      when 'toolbox_leadership_reports' then 'Leadership report history'
      else replace(fk.relname,'_',' ') end)||' ('||n::text||')');
  end if;
 end loop;
 return jsonb_build_object('remove',v_remove,'blockers',v_blockers);
end;$$;

create function public.delete_toolbox_member_with_cleanup(p_unit_id uuid,p_member_id uuid,p_expected_preview jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare v_preview jsonb;
begin
 if auth.uid() is null or not toolbox_private.has_staff_access(p_unit_id,true) then raise exception 'Administrator access required';end if;
 perform toolbox_private.lock_family_lifecycle(p_unit_id);
 perform 1 from public.members where unit_id=p_unit_id and id=p_member_id and not active for update;
 if not found then raise exception 'Inactive member required';end if;
 v_preview:=public.preview_toolbox_member_deletion(p_unit_id,p_member_id);
 if v_preview is distinct from p_expected_preview then raise exception 'Member dependencies changed; review deletion again';end if;
 if jsonb_array_length(v_preview->'blockers')<>0 then raise exception 'Protected linked records prevent deletion';end if;
 -- Abort rather than allowing an unexpected cascade into a shared table.
 if exists(select 1 from pg_catalog.pg_constraint c where c.contype='f' and c.confrelid in
   ('public.patrol_members'::regclass,'public.toolbox_scout_responsibilities'::regclass,
    'public.toolbox_advancement_answers'::regclass,'public.toolbox_merit_badge_answers'::regclass,
    'public.toolbox_merit_badge_workbooks'::regclass)
   and c.confdeltype in ('c','n','d') and not (c.conrelid='public.toolbox_merit_badge_answers'::regclass and c.confrelid='public.toolbox_merit_badge_workbooks'::regclass))
 then raise exception 'Unexpected dependent schema; deletion blocked to protect history';end if;
 delete from public.toolbox_merit_badge_answers where unit_id=p_unit_id and scout_id=p_member_id;
 delete from public.toolbox_merit_badge_workbooks where unit_id=p_unit_id and scout_id=p_member_id;
 delete from public.toolbox_advancement_answers where unit_id=p_unit_id and scout_id=p_member_id;
 delete from public.toolbox_scout_responsibilities where unit_id=p_unit_id and member_id=p_member_id;
 delete from public.patrol_members where unit_id=p_unit_id and member_id=p_member_id;
 -- Existing guarded delete rechecks all remaining references, roles and account protection.
 -- Any exception rolls back every preceding delete.
 perform public.delete_toolbox_inactive_member(p_unit_id,p_member_id);
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
 values(p_unit_id,auth.uid(),'member.cleanup_deleted','member',p_member_id,v_preview->'remove');
end;$$;
revoke all on function public.preview_toolbox_member_deletion(uuid,uuid),public.delete_toolbox_member_with_cleanup(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.preview_toolbox_member_deletion(uuid,uuid),public.delete_toolbox_member_with_cleanup(uuid,uuid,jsonb) to authenticated;
