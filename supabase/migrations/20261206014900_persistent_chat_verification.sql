-- An administrator's explicit verification is durable until revoked or eligibility is lost.
-- Keep the existing date column/RPC contract: PostgreSQL date infinity is an attestation
-- without an expiration. Valid finite input from a cached older client is normalized.
-- Expired legacy attestations are NOT reinstated; an administrator must confirm them.
create or replace function public.save_toolbox_chat_room(p_unit_id uuid,p_room_id uuid,p_expected_version integer,p_name text,p_active boolean,p_female_required boolean,p_members jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare rid uuid:=p_room_id; item jsonb; mid uuid; aid uuid; expiry date; female boolean; a record; old toolbox_private.chat_rooms%rowtype; today date:=(now() at time zone 'America/New_York')::date; n int:=0; f boolean:=false;
begin
 if not toolbox_private.chat_admin(p_unit_id) then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.chat_admin(p_unit_id) then raise exception 'Administrator access required';end if;
 if p_name is null or char_length(btrim(p_name)) not between 1 and 100 or p_active is null or p_female_required is null or p_expected_version is null or p_expected_version<0 or p_members is null or jsonb_typeof(p_members)<>'array' or jsonb_array_length(p_members)>150 then raise exception 'Invalid room settings';end if;
 if rid is null then
  if p_expected_version<>0 or (select count(*) from toolbox_private.chat_rooms where unit_id=p_unit_id)>=100 then raise exception 'Room limit or invalid version';end if;
 else
  select * into old from toolbox_private.chat_rooms where unit_id=p_unit_id and id=rid;
  if not found or old.version<>p_expected_version then raise exception 'Room changed; refresh before saving';end if;
 end if;
 -- Validate the entire replacement roster before changing the room.
 if exists(select 1 from jsonb_array_elements(p_members) x where jsonb_typeof(x)<>'object' or not (x ?& array['member_id','profile_id','verified_until','female_supervisor']) or x-array['member_id','profile_id','verified_until','female_supervisor']<>'{}'::jsonb or jsonb_typeof(x->'female_supervisor')<>'boolean') then raise exception 'Invalid room member';end if;
 if (select count(distinct x->>'member_id') from jsonb_array_elements(p_members) x)<>jsonb_array_length(p_members) or (select count(distinct x->>'profile_id') from jsonb_array_elements(p_members) x)<>jsonb_array_length(p_members) then raise exception 'Duplicate room member';end if;
 for item in select * from jsonb_array_elements(p_members) loop
  mid:=(item->>'member_id')::uuid;aid:=(item->>'profile_id')::uuid;expiry:=(item->>'verified_until')::date;female:=(item->>'female_supervisor')::boolean;
  select * into a from toolbox_private.chat_eligible_accounts(p_unit_id) x where x.member_id=mid and x.profile_id=aid;
  if not found then raise exception 'Every room participant must have an active approved account';end if;
  if expiry is not null then
   if not a.staff or (expiry<>'infinity'::date and (expiry<today or expiry>today+365)) then raise exception 'Verify current registered adult leadership, age 21+ and training';end if;
   n:=n+1;f:=f or female;
  elsif female then raise exception 'Female supervisor must be verified';end if;
 end loop;
 if p_active and (n<2 or (p_female_required and not f)) then raise exception 'Room requires two verified 21+ registered leaders and a verified female leader when required; pause the room to revoke supervision if needed';end if;
 if rid is null then
  insert into toolbox_private.chat_rooms(unit_id,name,active,female_required) values(p_unit_id,btrim(p_name),p_active,p_female_required) returning id into rid;
 else
  update toolbox_private.chat_rooms set name=btrim(p_name),active=p_active,female_required=p_female_required,version=version+1,updated_at=clock_timestamp() where unit_id=p_unit_id and id=rid;
 end if;
 delete from toolbox_private.chat_room_members m where m.unit_id=p_unit_id and m.room_id=rid and not exists(select 1 from jsonb_array_elements(p_members) x where (x->>'member_id')::uuid=m.member_id and (x->>'profile_id')::uuid=m.profile_id);
 for item in select * from jsonb_array_elements(p_members) loop
  insert into toolbox_private.chat_room_members(unit_id,room_id,member_id,profile_id,verified_until,female_supervisor,verified_by)
  values(p_unit_id,rid,(item->>'member_id')::uuid,(item->>'profile_id')::uuid,case when item->>'verified_until' is not null then 'infinity'::date end,(item->>'female_supervisor')::boolean,
         case when item->>'verified_until' is not null then auth.uid() end)
  on conflict(unit_id,room_id,member_id) do update set
   verified_until=excluded.verified_until,female_supervisor=excluded.female_supervisor,verified_by=excluded.verified_by
  where (chat_room_members.verified_until,chat_room_members.female_supervisor)
   is distinct from (excluded.verified_until,excluded.female_supervisor);
 end loop;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'chat_room.saved','chat_room',rid);
 return rid;
end;$$;

with candidates as (
 select m.unit_id,m.room_id,m.member_id,
   (m.verified_until >= (now() at time zone 'America/New_York')::date
    and m.verified_by is not null
    and exists (select 1 from toolbox_private.chat_eligible_accounts(m.unit_id) a
      where a.member_id=m.member_id and a.profile_id=m.profile_id and a.staff)) as keep
 from toolbox_private.chat_room_members m
 where m.verified_until is not null and m.verified_until <> 'infinity'::date
), changed as (
 update toolbox_private.chat_room_members m
 set verified_until=case when c.keep then 'infinity'::date end,
     female_supervisor=case when c.keep then m.female_supervisor else false end,
     verified_by=case when c.keep then m.verified_by end
 from candidates c
 where (m.unit_id,m.room_id,m.member_id)=(c.unit_id,c.room_id,c.member_id)
 returning m.unit_id,m.room_id
)
update toolbox_private.chat_rooms r
set version=r.version+1,updated_at=clock_timestamp()
where exists (select 1 from changed c where c.unit_id=r.unit_id and c.room_id=r.id);
