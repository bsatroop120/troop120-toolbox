-- 063: Adult troop and local committee assignments, separate from login roles.
create table public.toolbox_adult_positions(
 unit_id uuid not null,
 member_id uuid not null,
 member_type text not null default 'adult' check(member_type='adult'),
 unit_position text check(unit_position in ('scoutmaster','assistant-scoutmaster','chartered-organization-representative','executive-officer','committee-chair','committee-member','new-member-coordinator','unit-chaplain','unit-religious-emblems-coordinator','unit-scouter-reserve','unit-college-scouter-reserve')),
 committee_positions text[] not null default array[]::text[] check(committee_positions <@ array['secretary','treasurer','advancement','outdoor-activities','equipment','training','membership','fundraising','communications','merit-badge-coordinator','life-to-eagle','youth-protection','transportation','key-3-delegate','cor-delegate']::text[]),
 version integer not null default 1 check(version>0),
 updated_at timestamptz not null default clock_timestamp(),
 primary key(unit_id,member_id),
 foreign key(unit_id,member_id,member_type) references public.members(unit_id,id,member_type) on delete restrict
);
alter table public.toolbox_adult_positions enable row level security;
revoke all on public.toolbox_adult_positions from public,anon,authenticated;
create function toolbox_private.clear_inactive_adult_positions()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.toolbox_adult_positions set unit_position=null,committee_positions=array[]::text[],version=version+1,updated_at=clock_timestamp()
 where unit_id=new.unit_id and member_id=new.id and (unit_position is not null or cardinality(committee_positions)>0);
 return new;
end;
$$;
revoke all on function toolbox_private.clear_inactive_adult_positions() from public,anon,authenticated;
create trigger adult_positions_on_deactivation after update of active on public.members
for each row when(old.active and not new.active and new.member_type='adult')
execute function toolbox_private.clear_inactive_adult_positions();

create function public.get_toolbox_adult_positions(p_unit_id uuid,p_member_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_member public.members%rowtype; v_admin boolean; v_result jsonb;
begin
 v_admin:=toolbox_private.has_staff_access(p_unit_id,true);
 select * into v_member from public.members where unit_id=p_unit_id and id=p_member_id and member_type='adult';
 if auth.uid() is null or not found or not (v_admin or (v_member.active and exists(
  select 1 from public.member_accounts ma join public.user_roles ur on ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id
  where ma.unit_id=p_unit_id and ma.member_id=p_member_id and ma.profile_id=auth.uid() and ur.role_code in ('admin','leader','parent')
 ))) then raise exception 'Adult profile access required';end if;
 select jsonb_build_object('unit_position',case when v_member.active then ap.unit_position else null end,
  'committee_positions',case when v_member.active then coalesce(ap.committee_positions,array[]::text[]) else array[]::text[] end,
  'version',coalesce(ap.version,0),'can_manage',v_admin and v_member.active)
 into v_result from public.members m
 left join public.toolbox_adult_positions ap on ap.unit_id=m.unit_id and ap.member_id=m.id
 where m.unit_id=p_unit_id and m.id=p_member_id;
 return v_result;
end;
$$;

create function public.save_toolbox_adult_positions(p_unit_id uuid,p_member_id uuid,p_expected_version integer,p_unit_position text,p_committee_positions text[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_old public.toolbox_adult_positions%rowtype; v_codes text[];
begin
 perform toolbox_private.lock_family_lifecycle(p_unit_id);
 if not exists(select 1 from public.members where unit_id=p_unit_id and id=p_member_id and member_type='adult' and active)
 then raise exception 'Active adult required';end if;
 if p_unit_position is not null and p_unit_position not in ('scoutmaster','assistant-scoutmaster','chartered-organization-representative','executive-officer','committee-chair','committee-member','new-member-coordinator','unit-chaplain','unit-religious-emblems-coordinator','unit-scouter-reserve','unit-college-scouter-reserve')
 then raise exception 'Invalid adult troop position';end if;
 if p_committee_positions is null or cardinality(p_committee_positions)>15
 or not(p_committee_positions <@ array['secretary','treasurer','advancement','outdoor-activities','equipment','training','membership','fundraising','communications','merit-badge-coordinator','life-to-eagle','youth-protection','transportation','key-3-delegate','cor-delegate']::text[])
 then raise exception 'Invalid committee assignments';end if;
 select coalesce(array_agg(code order by code),array[]::text[]) into v_codes from (select distinct code from unnest(p_committee_positions) as x(code)) as canonical;
 if cardinality(v_codes)<>cardinality(p_committee_positions) or array_position(v_codes,null) is not null
 then raise exception 'Invalid committee assignments';end if;
 select * into v_old from public.toolbox_adult_positions where unit_id=p_unit_id and member_id=p_member_id;
 if coalesce(v_old.version,0) is distinct from p_expected_version then raise exception 'Adult positions changed; refresh before saving';end if;
 if v_old.unit_position is distinct from p_unit_position or coalesce(v_old.committee_positions,array[]::text[]) is distinct from v_codes then
  insert into public.toolbox_adult_positions(unit_id,member_id,unit_position,committee_positions)
  values(p_unit_id,p_member_id,p_unit_position,v_codes)
  on conflict(unit_id,member_id) do update set unit_position=excluded.unit_position,committee_positions=excluded.committee_positions,
   version=public.toolbox_adult_positions.version+1,updated_at=clock_timestamp();
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
  values(p_unit_id,auth.uid(),'adult.positions_updated','member',p_member_id);
 end if;
 return public.get_toolbox_adult_positions(p_unit_id,p_member_id);
end;
$$;
revoke all on function public.get_toolbox_adult_positions(uuid,uuid),public.save_toolbox_adult_positions(uuid,uuid,integer,text,text[]) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_adult_positions(uuid,uuid),public.save_toolbox_adult_positions(uuid,uuid,integer,text,text[]) to authenticated;
