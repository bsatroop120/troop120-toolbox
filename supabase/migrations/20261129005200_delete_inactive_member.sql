-- 052: permanent removal of inactive, unused membership records.
create function public.delete_toolbox_inactive_member(p_unit_id uuid,p_member_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare
 v_actor uuid:=auth.uid();
 v_member public.members%rowtype;
 v_profile uuid;
 fk record;
 v_has_refs boolean;
begin
 if v_actor is null or not toolbox_private.has_staff_access(p_unit_id,true) then raise exception 'Administrator access required';end if;
 perform toolbox_private.lock_family_lifecycle(p_unit_id);
 if not toolbox_private.has_staff_access(p_unit_id,true) then raise exception 'Administrator access required';end if;
 select * into v_member from public.members where id=p_member_id and unit_id=p_unit_id for update;
 if not found then raise exception 'Member not found';end if;
 if v_member.active then raise exception 'Deactivate the member before deleting';end if;
 select profile_id into v_profile from public.member_accounts where unit_id=p_unit_id and member_id=p_member_id;
 if v_profile is not null then
  if v_profile=v_actor or exists(select 1 from toolbox_private.permanent_administrator where unit_id=p_unit_id and profile_id=v_profile)
   then raise exception 'Protected administrator cannot be deleted';end if;
  if exists(select 1 from public.user_roles where unit_id=p_unit_id and profile_id=v_profile)
   then raise exception 'Remove all assigned roles before deleting';end if;
  if exists(select 1 from public.access_requests where unit_id=p_unit_id and profile_id=v_profile and status='pending')
   then raise exception 'Resolve pending account requests before deleting';end if;
 end if;
 -- Fail closed for ALL dependent foreign-key rows, including cascade/set-null
 -- constraints. Never erase history or silently detach another member's family.
 for fk in
  select n.nspname,c.relname,
   string_agg(format('t.%I = m.%I',a.attname,b.attname),' and ' order by k.ord) as predicate
  from pg_catalog.pg_constraint con
  join pg_catalog.pg_class c on c.oid=con.conrelid
  join pg_catalog.pg_namespace n on n.oid=c.relnamespace
  cross join lateral unnest(con.conkey,con.confkey) with ordinality k(src,dst,ord)
  join pg_catalog.pg_attribute a on a.attrelid=con.conrelid and a.attnum=k.src
  join pg_catalog.pg_attribute b on b.attrelid=con.confrelid and b.attnum=k.dst
  where con.contype='f' and con.confrelid='public.members'::regclass
    and con.conrelid<>'public.member_accounts'::regclass
  group by con.oid,n.nspname,c.relname
 loop
  execute format('select exists(select 1 from %I.%I t join public.members m on %s where m.id=$1 and m.unit_id=$2)',fk.nspname,fk.relname,fk.predicate)
   into v_has_refs using p_member_id,p_unit_id;
  if v_has_refs then raise exception 'Member has linked records or history; remove eligible links first or retain the inactive member';end if;
 end loop;
 -- Keep Google identity, access-request history and audit history intact.
 delete from public.member_accounts where unit_id=p_unit_id and member_id=p_member_id;
 delete from public.members where unit_id=p_unit_id and id=p_member_id and not active;
 if not found then raise exception 'Member changed; refresh before deleting';end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,v_actor,'member.deleted','member',p_member_id);
end;
$$;
revoke all on function public.delete_toolbox_inactive_member(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.delete_toolbox_inactive_member(uuid,uuid) to authenticated;
