-- 050: personal merit badge workbooks, independent of rank workbooks.
create table public.toolbox_merit_badge_workbooks(
 id uuid primary key default gen_random_uuid(),
 unit_id uuid not null references public.units(id) on delete restrict,
 scout_id uuid not null references public.members(id) on delete restrict,
 badge_key text not null check(badge_key ~ '^[a-z0-9][a-z0-9-]{0,99}$'),
 title text not null check(char_length(title) between 1 and 160),
 edition text not null check(edition ~ '^[a-z0-9][a-z0-9-]{0,139}$'),
 effective_from text not null check(char_length(effective_from)<=20),
 source_url text not null check(source_url ~ '^https://www[.]scouting[.]org/(merit-badges/[a-z0-9-]+/?|skills/merit-badges/all/)$'),
 requirements jsonb not null check(jsonb_typeof(requirements)='array' and jsonb_array_length(requirements) between 1 and 400 and octet_length(requirements::text)<=120000),
 active boolean not null default true,
 version integer not null default 1 check(version>0),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(unit_id,scout_id,badge_key),
 unique(id,unit_id,scout_id)
);
create index toolbox_merit_badge_workbooks_scope_idx on public.toolbox_merit_badge_workbooks(unit_id,scout_id,active);
create table public.toolbox_merit_badge_answers(
 workbook_id uuid not null,
 unit_id uuid not null,
 scout_id uuid not null,
 requirement_id text not null check(requirement_id ~ '^[0-9]+([.][0-9]+){0,15}$' and char_length(requirement_id)<=80),
 answer text not null default '' check(char_length(answer)<=6000),
 version integer not null default 1 check(version>0),
 updated_at timestamptz not null default now(),
 primary key(workbook_id,requirement_id),
 foreign key(workbook_id,unit_id,scout_id) references public.toolbox_merit_badge_workbooks(id,unit_id,scout_id) on delete restrict
);
create index toolbox_merit_badge_answers_scope_idx on public.toolbox_merit_badge_answers(unit_id,scout_id,workbook_id);
alter table public.toolbox_merit_badge_workbooks enable row level security;
alter table public.toolbox_merit_badge_answers enable row level security;
revoke all on public.toolbox_merit_badge_workbooks,public.toolbox_merit_badge_answers from public,anon,authenticated,service_role;
grant select on public.toolbox_merit_badge_workbooks,public.toolbox_merit_badge_answers to authenticated;
create policy merit_badge_workbooks_read on public.toolbox_merit_badge_workbooks for select to authenticated
 using(active and public.can_read_toolbox_advancement(unit_id,scout_id));
create policy merit_badge_answers_read on public.toolbox_merit_badge_answers for select to authenticated
 using(public.can_read_toolbox_advancement(unit_id,scout_id) and exists(
 select 1 from public.toolbox_merit_badge_workbooks w where w.id=workbook_id and w.active));
create function toolbox_private.merit_badge_edit_allowed(p_unit_id uuid,p_scout_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from toolbox_private.advancement_workbook_scope(p_unit_id) s where s.scout_id=p_scout_id and s.can_edit);
$$;
create function public.import_toolbox_merit_badge(p_unit_id uuid,p_scout_id uuid,p_badge_key text,p_title text,p_edition text,p_effective_from text,p_source_url text,p_requirements jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare w public.toolbox_merit_badge_workbooks%rowtype; item jsonb; n integer;
begin
 if not toolbox_private.merit_badge_edit_allowed(p_unit_id,p_scout_id) then raise exception 'Workbook edit access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not toolbox_private.merit_badge_edit_allowed(p_unit_id,p_scout_id) then raise exception 'Workbook edit access required';end if;
 if p_requirements is null or jsonb_typeof(p_requirements)<>'array' then raise exception 'Invalid merit badge requirements';end if;
 if jsonb_array_length(p_requirements) not between 1 and 400 or octet_length(p_requirements::text)>120000 then raise exception 'Invalid merit badge requirements';end if;
 for item in select value from jsonb_array_elements(p_requirements) loop
  if jsonb_typeof(item)<>'object' or coalesce(item->>'id','') !~ '^[0-9]+([.][0-9]+){0,15}$' or char_length(item->>'id')>80
    or char_length(coalesce(item->>'number','')) not between 1 and 100
    or char_length(coalesce(item->>'hint','')) not between 1 and 200
    or coalesce(item->>'depth','') !~ '^[0-9]{1,2}$'
    or (item->>'depth')::int>15 then raise exception 'Invalid merit badge requirement';end if;
 end loop;
 select count(distinct value->>'id') into n from jsonb_array_elements(p_requirements);
 if n<>jsonb_array_length(p_requirements) then raise exception 'Duplicate merit badge requirements';end if;
 select * into w from public.toolbox_merit_badge_workbooks where unit_id=p_unit_id and scout_id=p_scout_id and badge_key=p_badge_key;
 if found then
  if not w.active then
   update public.toolbox_merit_badge_workbooks set active=true,version=version+1,updated_at=clock_timestamp() where id=w.id returning * into w;
  end if;
 else
  if (select count(*) from public.toolbox_merit_badge_workbooks where unit_id=p_unit_id and scout_id=p_scout_id)>=200 then raise exception 'Merit badge workbook limit reached';end if;
  insert into public.toolbox_merit_badge_workbooks(unit_id,scout_id,badge_key,title,edition,effective_from,source_url,requirements)
  values(p_unit_id,p_scout_id,p_badge_key,p_title,p_edition,p_effective_from,p_source_url,p_requirements) returning * into w;
 end if;
 return jsonb_build_object('id',w.id,'version',w.version);
end;
$$;
create function public.remove_toolbox_merit_badge(p_unit_id uuid,p_scout_id uuid,p_workbook_id uuid,p_expected_version integer)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not toolbox_private.merit_badge_edit_allowed(p_unit_id,p_scout_id) then raise exception 'Workbook edit access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not toolbox_private.merit_badge_edit_allowed(p_unit_id,p_scout_id) then raise exception 'Workbook edit access required';end if;
 update public.toolbox_merit_badge_workbooks set active=false,version=version+1,updated_at=clock_timestamp()
 where id=p_workbook_id and unit_id=p_unit_id and scout_id=p_scout_id and active and version=p_expected_version;
 if not found then raise exception 'Merit badge changed; reload before removing';end if;
 return true;
end;
$$;
create function public.save_toolbox_merit_badge_answer(p_unit_id uuid,p_scout_id uuid,p_workbook_id uuid,p_requirement_id text,p_answer text,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare w public.toolbox_merit_badge_workbooks%rowtype; r public.toolbox_merit_badge_answers%rowtype;
begin
 if not toolbox_private.merit_badge_edit_allowed(p_unit_id,p_scout_id) then raise exception 'Workbook edit access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not toolbox_private.merit_badge_edit_allowed(p_unit_id,p_scout_id) then raise exception 'Workbook edit access required';end if;
 if p_answer is null or char_length(p_answer)>6000 or p_expected_version is null or p_expected_version<0 or p_expected_version>=2147483647 then raise exception 'Invalid workbook answer';end if;
 select * into w from public.toolbox_merit_badge_workbooks where id=p_workbook_id and unit_id=p_unit_id and scout_id=p_scout_id and active;
 if not found or not exists(select 1 from jsonb_array_elements(w.requirements) x(v) where x.v->>'id'=p_requirement_id) then raise exception 'Merit badge or requirement unavailable';end if;
 if p_expected_version=0 then
  insert into public.toolbox_merit_badge_answers(workbook_id,unit_id,scout_id,requirement_id,answer)
  values(p_workbook_id,p_unit_id,p_scout_id,p_requirement_id,p_answer)
  on conflict(workbook_id,requirement_id) do nothing returning * into r;
 else
  update public.toolbox_merit_badge_answers set answer=p_answer,version=version+1,updated_at=clock_timestamp()
  where workbook_id=p_workbook_id and unit_id=p_unit_id and scout_id=p_scout_id and requirement_id=p_requirement_id and version=p_expected_version returning * into r;
 end if;
 if not found then raise exception 'Workbook answer changed; reload before saving';end if;
 return jsonb_build_object('version',r.version);
end;
$$;
revoke all on function toolbox_private.merit_badge_edit_allowed(uuid,uuid),public.import_toolbox_merit_badge(uuid,uuid,text,text,text,text,text,jsonb),public.remove_toolbox_merit_badge(uuid,uuid,uuid,integer),public.save_toolbox_merit_badge_answer(uuid,uuid,uuid,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.import_toolbox_merit_badge(uuid,uuid,text,text,text,text,text,jsonb),public.remove_toolbox_merit_badge(uuid,uuid,uuid,integer),public.save_toolbox_merit_badge_answer(uuid,uuid,uuid,text,text,integer) to authenticated;
