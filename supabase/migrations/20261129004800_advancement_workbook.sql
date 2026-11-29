-- 048: individual rank workbooks. Answers are notes, not official advancement.
create function toolbox_private.advancement_is_staff(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from public.member_accounts ma join public.members m on m.id=ma.member_id and m.unit_id=ma.unit_id
  join public.units u on u.id=ma.unit_id and u.slug='troop-120'
  where ma.unit_id=p_unit_id and ma.profile_id=(select auth.uid()) and m.active and m.member_type='adult'
  and exists(select 1 from public.user_roles ur where ur.profile_id=ma.profile_id and ur.unit_id=ma.unit_id and ur.role_code in ('admin','leader'))
 );
$$;

create function toolbox_private.advancement_workbook_scope(p_unit_id uuid)
returns table(scout_id uuid,display_name text,can_edit boolean)
language sql stable security definer set search_path='' as $$
 select s.id,s.display_name,not toolbox_private.advancement_is_staff(p_unit_id)
 from public.members s join public.units u on u.id=s.unit_id and u.slug='troop-120'
 where s.unit_id=p_unit_id and s.active and s.member_type='youth'
 and (
  toolbox_private.advancement_is_staff(p_unit_id)
  or exists(
   select 1 from public.member_accounts ma join public.members m on m.id=ma.member_id and m.unit_id=ma.unit_id and m.active
   where ma.unit_id=p_unit_id and ma.profile_id=(select auth.uid())
   and ((m.member_type='youth' and m.id=s.id and exists(
     select 1 from public.user_roles ur where ur.profile_id=ma.profile_id and ur.unit_id=ma.unit_id and ur.role_code='scout'))
    or (m.member_type='adult' and exists(
     select 1 from public.user_roles ur where ur.profile_id=ma.profile_id and ur.unit_id=ma.unit_id and ur.role_code='parent')
     and exists(select 1 from public.family_relationships fr where fr.unit_id=p_unit_id and fr.adult_member_id=m.id and fr.scout_member_id=s.id)))
  )
 );
$$;

create function public.get_toolbox_advancement_access(p_unit_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('staff',toolbox_private.advancement_is_staff(p_unit_id),
 'scouts',coalesce((select jsonb_agg(to_jsonb(s) order by lower(s.display_name),s.scout_id) from toolbox_private.advancement_workbook_scope(p_unit_id) s),'[]'::jsonb));
$$;
create function public.can_read_toolbox_advancement(p_unit_id uuid,p_scout_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from toolbox_private.advancement_workbook_scope(p_unit_id) s where s.scout_id=p_scout_id);
$$;

create table public.toolbox_advancement_answers(
 unit_id uuid not null references public.units(id) on delete restrict,
 scout_id uuid not null references public.members(id) on delete restrict,
 rank_name text not null,
 requirement_id text not null,
 requirement_edition integer not null default 2025 check(requirement_edition=2025),
 answer text not null default '' check(char_length(answer)<=6000),
 version integer not null default 1 check(version>0),
 updated_at timestamptz not null default now(),
 primary key(unit_id,scout_id,rank_name,requirement_edition,requirement_id),
 check((rank_name='Scout' and requirement_id in ('1a','1b','1c','1d','1e','1f','2a','2b','2c','2d','3a','3b','4a','4b','5','6a','6b','7'))
   or (rank_name='Tenderfoot' and requirement_id in ('1a','1b','1c','2a','2b','2c','3a','3b','3c','3d','4a','4b','4c','4d','5a','5b','5c','5d','6a','6b','6c','7a','7b','8','9','10','11'))
   or (rank_name='Second Class' and requirement_id in ('1a','1b','1c','2a','2b','2c','2d','2e','2f','2g','3a','3b','3c','3d','4','5a','5b','5c','5d','6a','6b','6c','6d','6e','7a','7b','7c','8a','8b','8c','8d','8e','9a','9b','10','11','12'))
   or (rank_name='First Class' and requirement_id in ('1a','1b','2a','2b','2c','2d','2e','3a','3b','3c','3d','4a','4b','5a','5b','5c','5d','6a','6b','6c','6d','6e','7a','7b','7c','7d','7e','7f','8a','8b','9a','9b','9c','9d','10','11','12','13')))
);
alter table public.toolbox_advancement_answers enable row level security;
revoke all on public.toolbox_advancement_answers from public,anon,authenticated,service_role;
grant select on public.toolbox_advancement_answers to authenticated;
create policy advancement_workbook_read on public.toolbox_advancement_answers for select to authenticated
 using(public.can_read_toolbox_advancement(unit_id,scout_id));

create function public.save_toolbox_advancement_answer(p_unit_id uuid,p_scout_id uuid,p_rank_name text,p_requirement_id text,p_answer text,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.toolbox_advancement_answers%rowtype;
begin
 if not exists(select 1 from toolbox_private.advancement_workbook_scope(p_unit_id) s where s.scout_id=p_scout_id and s.can_edit)
 then raise exception 'Workbook edit access required';end if;
 -- Serialize with administrative family/lifecycle changes, without requiring an admin role.
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found then raise exception 'Workbook edit access required';end if;
 if not exists(select 1 from toolbox_private.advancement_workbook_scope(p_unit_id) s where s.scout_id=p_scout_id and s.can_edit)
 then raise exception 'Workbook edit access required';end if;
 if p_answer is null or char_length(p_answer)>6000 or p_expected_version is null or p_expected_version<0 or p_expected_version>=2147483647
 then raise exception 'Invalid workbook answer';end if;
 if p_expected_version=0 then
  insert into public.toolbox_advancement_answers(unit_id,scout_id,rank_name,requirement_id,answer)
   values(p_unit_id,p_scout_id,p_rank_name,p_requirement_id,p_answer)
   on conflict(unit_id,scout_id,rank_name,requirement_edition,requirement_id) do nothing returning * into r;
 else
  update public.toolbox_advancement_answers set answer=p_answer,version=version+1,updated_at=clock_timestamp()
   where unit_id=p_unit_id and scout_id=p_scout_id and rank_name=p_rank_name and requirement_id=p_requirement_id
   and requirement_edition=2025 and version=p_expected_version returning * into r;
 end if;
 if not found then raise exception 'Workbook answer changed; reload before saving';end if;
 return jsonb_build_object('version',r.version);
end;
$$;
revoke all on function toolbox_private.advancement_is_staff(uuid),toolbox_private.advancement_workbook_scope(uuid) from public,anon,authenticated,service_role;
revoke all on function public.get_toolbox_advancement_access(uuid),public.can_read_toolbox_advancement(uuid,uuid),public.save_toolbox_advancement_answer(uuid,uuid,text,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_advancement_access(uuid),public.can_read_toolbox_advancement(uuid,uuid),public.save_toolbox_advancement_answer(uuid,uuid,text,text,text,integer) to authenticated;
