-- 118: A single Scoutmaster per troop, independent of position order.
-- No existing appointment or conversation is reassigned by this migration.
-- An ambiguous or inactive appointment must be corrected by an administrator.
do $$
begin
 if exists(
   select 1 from public.toolbox_adult_positions ap
   where ap.unit_position='scoutmaster' or 'scoutmaster'=any(ap.extra_unit_positions)
   group by ap.unit_id having count(*)>1
 ) then raise exception 'Multiple Scoutmasters already assigned; resolve existing assignments before applying';end if;
 if exists(
   select 1 from public.toolbox_adult_positions ap
   join public.members m on m.unit_id=ap.unit_id and m.id=ap.member_id
   where (ap.unit_position='scoutmaster' or 'scoutmaster'=any(ap.extra_unit_positions)) and not m.active
 ) then raise exception 'Inactive Scoutmaster assignment exists; resolve before applying';end if;
end;
$$;

-- All stored assignments are unique, including concurrent writes.
-- The existing member-deactivation trigger clears every adult position.
create unique index toolbox_adult_positions_one_scoutmaster_per_unit
 on public.toolbox_adult_positions(unit_id)
 where unit_position='scoutmaster' or 'scoutmaster'=any(extra_unit_positions);

-- The authorized save RPCs already require active adults and lock unit lifecycle.
-- Guard privileged direct writes as well; lock the member against deactivation.
create function toolbox_private.require_active_scoutmaster()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.unit_position='scoutmaster' or 'scoutmaster'=any(new.extra_unit_positions) then
  perform 1 from public.members where unit_id=new.unit_id and id=new.member_id and member_type='adult' and active for share;
  if not found then raise exception 'Scoutmaster must be an active adult';end if;
 end if;
 return new;
end;
$$;
revoke all on function toolbox_private.require_active_scoutmaster() from public,anon,authenticated,service_role;
create trigger adult_positions_require_active_scoutmaster
 before insert or update of unit_id,member_id,unit_position,extra_unit_positions
 on public.toolbox_adult_positions for each row execute function toolbox_private.require_active_scoutmaster();

create or replace function toolbox_private.message_is_scoutmaster(p_unit_id uuid,p_profile_id uuid,p_member_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from toolbox_private.message_accounts(p_unit_id) a
 join public.toolbox_adult_positions ap on ap.unit_id=p_unit_id and ap.member_id=a.member_id and (ap.unit_position='scoutmaster' or 'scoutmaster'=any(ap.extra_unit_positions))
 where a.profile_id=p_profile_id and a.member_id=p_member_id and a.member_type='adult'
 and exists(select 1 from public.user_roles ur where ur.unit_id=p_unit_id and ur.profile_id=a.profile_id and ur.role_code in ('leader','admin')));
$$;

-- Route construction is internal, not a recipient picker. All currently eligible family accounts
-- receive copies. An active guardian who lacks an account is not silently claimed as a recipient.
create or replace function toolbox_private.message_route(p_unit_id uuid,p_origin_member_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare origin record; sm record; sm_count bigint; v_people jsonb; v_family jsonb; missing_family bigint:=0;
begin
 select * into origin from toolbox_private.message_accounts(p_unit_id) where member_id=p_origin_member_id;
 if not found then return jsonb_build_object('reason','Active approved account required');end if;
 select count(*) into sm_count from public.toolbox_adult_positions ap join public.members m on m.unit_id=ap.unit_id and m.id=ap.member_id
 where ap.unit_id=p_unit_id and (ap.unit_position='scoutmaster' or 'scoutmaster'=any(ap.extra_unit_positions)) and m.active and m.member_type='adult';
 if sm_count<>1 then return jsonb_build_object('reason','An administrator must assign exactly one active Scoutmaster in Adult Positions.');end if;
 select a.* into sm from toolbox_private.message_accounts(p_unit_id) a
 where toolbox_private.message_is_scoutmaster(p_unit_id,a.profile_id,a.member_id);
 if not found then return jsonb_build_object('reason','The Scoutmaster needs an active linked adult leader or administrator account.');end if;
 if origin.profile_id=sm.profile_id then return jsonb_build_object('reason','You are the Scoutmaster. Use Read Messages to reply.');end if;
 v_people:=jsonb_build_array(jsonb_build_object('profile_id',origin.profile_id,'member_id',origin.member_id,'kind','origin','name',origin.display_name),
 jsonb_build_object('profile_id',sm.profile_id,'member_id',sm.member_id,'kind','scoutmaster','name',sm.display_name));
 if origin.member_type='youth' then
  select coalesce(jsonb_agg(jsonb_build_object('profile_id',a.profile_id,'member_id',a.member_id,'kind','guardian','name',a.display_name) order by a.member_id),'[]'::jsonb)
  into v_family
  from public.family_relationships f join toolbox_private.message_accounts(p_unit_id) a on a.member_id=f.adult_member_id and a.member_type='adult'
  where f.unit_id=p_unit_id and f.scout_member_id=origin.member_id and a.profile_id<>sm.profile_id;
  if jsonb_array_length(v_family)=0 then return jsonb_build_object('reason','A Scout message requires at least one active linked parent or guardian account other than the Scoutmaster. Ask an administrator to set up family access.');end if;
  select count(*) into missing_family from public.family_relationships f
  join public.members m on m.unit_id=f.unit_id and m.id=f.adult_member_id and m.active
  where f.unit_id=p_unit_id and f.scout_member_id=origin.member_id
  and not exists(select 1 from toolbox_private.message_accounts(p_unit_id) a where a.member_id=f.adult_member_id);
  v_people:=v_people||v_family;
 end if;
 return jsonb_build_object('people',v_people,'missing_family_accounts',missing_family,'reason',null);
end;
$$;


-- Existing participant checks, guardian copies, lifecycle locks and grants are unchanged.
