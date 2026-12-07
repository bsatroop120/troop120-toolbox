-- Versioned, unit-scoped merit badge reference library. Existing notes and official progress are not rewritten.
begin;
create table public.toolbox_merit_badge_library_editions(
 unit_id uuid not null references public.units(id) on delete restrict,
 edition text not null check(edition ~ '^[a-z0-9][a-z0-9-]{0,139}$'),
 badge_key text not null check(badge_key ~ '^[a-z0-9][a-z0-9-]{0,99}$'),
 title text not null check(char_length(title) between 1 and 160),
 effective_from text not null check(effective_from ~ '^[0-9]{4}' and char_length(effective_from)<=20),
 source_url text not null check(source_url ~ '^https://www[.]scouting[.]org/(merit-badges/[a-z0-9-]+/?|skills/merit-badges/all/)$'),
 source_commit text not null check(source_commit ~ '^[0-9a-f]{40}$'),
 requirements jsonb not null check(jsonb_typeof(requirements)='array' and jsonb_array_length(requirements) between 1 and 400 and octet_length(requirements::text)<=120000),
 is_current boolean not null,
 added_at timestamptz not null default clock_timestamp(),
 primary key(unit_id,edition)
);
create unique index toolbox_mb_library_current_idx on public.toolbox_merit_badge_library_editions(unit_id,badge_key) where is_current;
create index toolbox_mb_library_badge_idx on public.toolbox_merit_badge_library_editions(unit_id,badge_key,effective_from);
alter table public.toolbox_merit_badge_library_editions enable row level security;
revoke all on public.toolbox_merit_badge_library_editions from public,anon,authenticated,service_role;
alter table public.toolbox_merit_badge_workbooks add column catalog_edition text;
alter table public.toolbox_merit_badge_workbooks add constraint toolbox_mb_workbook_catalog_fk foreign key(unit_id,catalog_edition) references public.toolbox_merit_badge_library_editions(unit_id,edition) on delete restrict;
alter table public.toolbox_merit_badge_workbooks add constraint toolbox_mb_workbook_catalog_match check(catalog_edition is null or catalog_edition=edition);
create table toolbox_private.merit_badge_library_syncs(
 id uuid primary key default gen_random_uuid(),
 unit_id uuid not null references public.units(id) on delete restrict,
 actor_profile_id uuid references public.profiles(id) on delete set null,
 source_commit text not null,
 added_count integer not null,
 changed_count integer not null,
 applied_at timestamptz not null default clock_timestamp()
);
alter table toolbox_private.merit_badge_library_syncs enable row level security;
revoke all on toolbox_private.merit_badge_library_syncs from public,anon,authenticated,service_role;

-- Match exactly the aliases used by the existing Scoutbook overlay.
create function toolbox_private.mb_library_key(p_name text) returns text language sql immutable set search_path='' as $$
 select case k when 'cit-in-comm' then 'citizenship-in-the-community' when 'cit-in-nation' then 'citizenship-in-the-nation'
 when 'cit-in-world' then 'citizenship-in-the-world' when 'pers-fitness' then 'personal-fitness' when 'personal-mgmt' then 'personal-management'
 when 'emergency-prep' then 'emergency-preparedness' when 'enviro-science' then 'environmental-science' when 'amer-heritage' then 'american-heritage'
 when 'digital-tech' then 'digital-technology' when 'scout-heritage' then 'scouting-heritage' when 'soil-and-water-con' then 'soil-and-water-conservation'
 when 'wilderness-surv' then 'wilderness-survival' else k end
 from (select trim(both '-' from regexp_replace(lower(coalesce(p_name,'')),'[^a-z0-9]+','-','g')) k) n;
$$;
create function toolbox_private.mb_library_definition(e public.toolbox_merit_badge_library_editions) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('id',e.badge_key,'title',e.title,'edition',e.edition,'effective_from',e.effective_from,
 'source_url',e.source_url,'requirements',e.requirements,'current',e.is_current,'source_commit',e.source_commit);
$$;
create function public.get_toolbox_merit_badge_library(p_unit_id uuid,p_archived boolean) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not (toolbox_private.has_site_admin_access(p_unit_id) or exists(select 1 from toolbox_private.advancement_workbook_scope(p_unit_id))) then
  raise exception 'Advancement access required';
 end if;
 return coalesce((select jsonb_agg(toolbox_private.mb_library_definition(e) order by e.title,e.effective_from,e.edition)
 from public.toolbox_merit_badge_library_editions e where e.unit_id=p_unit_id and e.is_current=not p_archived),'[]'::jsonb);
end;$$;
create function public.get_toolbox_merit_badge_library_admin(p_unit_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required'; end if;
 return jsonb_build_object(
 'editions',coalesce((select jsonb_agg(jsonb_build_object('id',e.badge_key,'title',e.title,'edition',e.edition,
 'effective_from',e.effective_from,'current',e.is_current,'source_url',e.source_url,'source_commit',e.source_commit,
 'count',jsonb_array_length(e.requirements),'ambiguous',
 (select count(*)<>count(distinct lower(trim(q->>'number'))) from jsonb_array_elements(e.requirements) q)) order by e.title,e.effective_from desc)
 from public.toolbox_merit_badge_library_editions e where e.unit_id=p_unit_id),'[]'::jsonb),
 'missing',coalesce((select jsonb_agg(to_jsonb(m) order by m.badge_key,m.edition_year) from (
 select toolbox_private.mb_library_key(q->>'badge_name') badge_key,q->>'edition_year' edition_year,count(*) affected
 from public.toolbox_scoutbook_advancement a cross join lateral jsonb_array_elements(coalesce(a.snapshot->'mb_progress','[]'::jsonb)) q
 where a.unit_id=p_unit_id and coalesce(q->>'edition_year','') ~ '^[0-9]{4}$' and
 (select count(*) from public.toolbox_merit_badge_library_editions e where e.unit_id=p_unit_id
 and e.badge_key=toolbox_private.mb_library_key(q->>'badge_name') and left(e.effective_from,4)=q->>'edition_year')<>1
 group by 1,2) m),'[]'::jsonb),
 'unlinked_workbooks',(select count(*) from public.toolbox_merit_badge_workbooks w where w.unit_id=p_unit_id and w.active and w.catalog_edition is null),
 'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.applied_at desc) from (
 select source_commit,added_count,changed_count,applied_at from toolbox_private.merit_badge_library_syncs
 where unit_id=p_unit_id order by applied_at desc limit 30) h),'[]'::jsonb));
end;$$;

-- Two-step sync, no deletion or rewriting of published editions. A preview digest
-- binds the candidate to the current catalog; a concurrent update requires a new preview.
create function public.sync_toolbox_merit_badge_library(p_unit_id uuid,p_catalog jsonb,p_source_commit text,p_apply boolean default false,p_expected_digest text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare b jsonb; q jsonb; n integer; additions integer; changes integer; conflicts integer; digest text; result jsonb; review jsonb;
begin
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required'; end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required'; end if;
 if p_catalog is null or jsonb_typeof(p_catalog)<>'array' or octet_length(p_catalog::text)>8000000 or
 coalesce(p_source_commit,'') !~ '^[0-9a-f]{40}$' then raise exception 'Invalid catalog';end if;
 n:=jsonb_array_length(p_catalog);
 if n not between 130 and 1500 then raise exception 'Invalid catalog size';end if;
 for b in select value from jsonb_array_elements(p_catalog) loop
  if jsonb_typeof(b)<>'object' or coalesce(b->>'id','') !~ '^[a-z0-9][a-z0-9-]{0,99}$' or
  coalesce(b->>'edition','') !~ '^[a-z0-9][a-z0-9-]{0,139}$' or char_length(coalesce(b->>'title','')) not between 1 and 160 or
  coalesce(b->>'effective_from','') !~ '^[0-9]{4}' or char_length(b->>'effective_from')>20 or
  coalesce(b->>'source_url','') !~ '^https://www[.]scouting[.]org/(merit-badges/[a-z0-9-]+/?|skills/merit-badges/all/)$' or
  jsonb_typeof(b->'current') is distinct from 'boolean' or jsonb_typeof(b->'requirements') is distinct from 'array'
  then raise exception 'Invalid edition';end if;
  if jsonb_array_length(b->'requirements') not between 1 and 400 or octet_length((b->'requirements')::text)>120000 then raise exception 'Invalid requirements';end if;
  for q in select value from jsonb_array_elements(b->'requirements') loop
   if jsonb_typeof(q)<>'object' or coalesce(q->>'id','') !~ '^[0-9]+([.][0-9]+){0,15}$' or char_length(q->>'id')>80 or
   char_length(coalesce(q->>'number','')) not between 1 and 100 or char_length(coalesce(q->>'hint','')) not between 1 and 200 or
   coalesce(q->>'depth','') !~ '^[0-9]{1,2}$' or (q->>'depth')::int>15 or
   (q->>'depth')::int<>length(q->>'id')-length(replace(q->>'id','.',''))
   then raise exception 'Invalid requirement structure';end if;
   if (q->>'depth')::int>0 and not exists(select 1 from jsonb_array_elements(b->'requirements') parent
    where parent->>'id'=regexp_replace(q->>'id','[.][0-9]+$','')) then raise exception 'Missing requirement parent';end if;
  end loop;
  if (select count(distinct v->>'id') from jsonb_array_elements(b->'requirements') v)<>jsonb_array_length(b->'requirements') then raise exception 'Duplicate requirement ID';end if;
 end loop;
 if (select count(distinct v->>'edition') from jsonb_array_elements(p_catalog) v)<>n or
 (select count(*) from jsonb_array_elements(p_catalog) v where (v->>'current')::boolean) not between 130 and 250 or
 (select count(*) from jsonb_array_elements(p_catalog) v where (v->>'current')::boolean) <>
 (select count(distinct v->>'id') from jsonb_array_elements(p_catalog) v where (v->>'current')::boolean)
 then raise exception 'Duplicate or incomplete catalog';end if;
 select count(*) filter(where e.edition is null),
 count(*) filter(where e.edition is not null and e.is_current is distinct from (v->>'current')::boolean),
 count(*) filter(where e.edition is not null and (e.badge_key,e.title,e.effective_from,e.source_url,e.requirements)
 is distinct from (v->>'id',v->>'title',v->>'effective_from',v->>'source_url',v->'requirements'))
 into additions,changes,conflicts from jsonb_array_elements(p_catalog) v left join public.toolbox_merit_badge_library_editions e
 on e.unit_id=p_unit_id and e.edition=v->>'edition';
 -- A missing current edition is not implicitly discontinued unless a new
 -- current edition for the same badge is present in the reviewed candidate.
 select changes+count(*) into changes from public.toolbox_merit_badge_library_editions e where e.unit_id=p_unit_id and e.is_current
 and not exists(select 1 from jsonb_array_elements(p_catalog) v where v->>'edition'=e.edition)
 and exists(select 1 from jsonb_array_elements(p_catalog) v where v->>'id'=e.badge_key and (v->>'current')::boolean);
 digest:=md5(p_catalog::text||p_source_commit||coalesce((select string_agg(e.edition||':'||e.is_current::text||':'||e.source_commit,',' order by e.edition)
 from public.toolbox_merit_badge_library_editions e where e.unit_id=p_unit_id),''));
 select coalesce(jsonb_agg(jsonb_build_object('title',v->>'title','edition',v->>'edition','current',(v->>'current')::boolean,
 'action',case when e.edition is null then 'New edition'
 when (e.badge_key,e.title,e.effective_from,e.source_url,e.requirements) is distinct from (v->>'id',v->>'title',v->>'effective_from',v->>'source_url',v->'requirements') then 'Edition conflict'
 else 'Current status changed' end) order by v->>'title',v->>'edition'),'[]'::jsonb) into review
 from jsonb_array_elements(p_catalog) v left join public.toolbox_merit_badge_library_editions e on e.unit_id=p_unit_id and e.edition=v->>'edition'
 where e.edition is null or e.is_current is distinct from (v->>'current')::boolean or
 (e.badge_key,e.title,e.effective_from,e.source_url,e.requirements) is distinct from (v->>'id',v->>'title',v->>'effective_from',v->>'source_url',v->'requirements');
 result:=jsonb_build_object('digest',digest,'added',additions,'changed',changes,'conflicts',conflicts,'review',review,'source_commit',p_source_commit);
 if p_apply is not true then return result;end if;
 if p_expected_digest is distinct from digest or conflicts<>0 then raise exception 'Preview expired or edition conflicts require review';end if;
 if additions=0 and changes=0 then return result||jsonb_build_object('applied',true);end if;
 update public.toolbox_merit_badge_library_editions e set is_current=false where e.unit_id=p_unit_id and e.is_current and
 (exists(select 1 from jsonb_array_elements(p_catalog) v where v->>'edition'=e.edition and not (v->>'current')::boolean)
 or exists(select 1 from jsonb_array_elements(p_catalog) v where v->>'id'=e.badge_key and v->>'edition'<>e.edition and (v->>'current')::boolean));
 insert into public.toolbox_merit_badge_library_editions(unit_id,edition,badge_key,title,effective_from,source_url,source_commit,requirements,is_current)
 select p_unit_id,v->>'edition',v->>'id',v->>'title',v->>'effective_from',v->>'source_url',p_source_commit,v->'requirements',(v->>'current')::boolean
 from jsonb_array_elements(p_catalog) v on conflict(unit_id,edition) do nothing;
 update public.toolbox_merit_badge_library_editions e set is_current=true where e.unit_id=p_unit_id and not e.is_current and
 exists(select 1 from jsonb_array_elements(p_catalog) v where v->>'edition'=e.edition and (v->>'current')::boolean);
 insert into toolbox_private.merit_badge_library_syncs(unit_id,actor_profile_id,source_commit,added_count,changed_count)
 values(p_unit_id,auth.uid(),p_source_commit,additions,changes);
 return result||jsonb_build_object('applied',true);
end;$$;

-- Read and write access are exclusively through scoped RPCs.
revoke all on function toolbox_private.mb_library_key(text),toolbox_private.mb_library_definition(public.toolbox_merit_badge_library_editions),
 public.get_toolbox_merit_badge_library(uuid,boolean),public.get_toolbox_merit_badge_library_admin(uuid),
 public.sync_toolbox_merit_badge_library(uuid,jsonb,text,boolean,text) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_merit_badge_library(uuid,boolean),public.get_toolbox_merit_badge_library_admin(uuid),
 public.sync_toolbox_merit_badge_library(uuid,jsonb,text,boolean,text) to authenticated;

-- Keep the existing workbook API for compatibility. Canonical catalog rows
-- are server-controlled; unresolved historical workbooks remain visibly unlinked.
create or replace function public.import_toolbox_merit_badge(p_unit_id uuid,p_scout_id uuid,p_badge_key text,p_title text,p_edition text,p_effective_from text,p_source_url text,p_requirements jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare w public.toolbox_merit_badge_workbooks%rowtype; item jsonb; n integer; e public.toolbox_merit_badge_library_editions%rowtype;
begin
 if not toolbox_private.merit_badge_edit_allowed(p_unit_id,p_scout_id) then raise exception 'Workbook edit access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not toolbox_private.merit_badge_edit_allowed(p_unit_id,p_scout_id) then raise exception 'Workbook edit access required';end if;
 select * into e from public.toolbox_merit_badge_library_editions where unit_id=p_unit_id and edition=p_edition;
 if found then
  if e.badge_key<>p_badge_key then raise exception 'Catalog badge does not match edition';end if;
  p_title:=e.title;p_effective_from:=e.effective_from;p_source_url:=e.source_url;p_requirements:=e.requirements;
 end if;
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
  insert into public.toolbox_merit_badge_workbooks(unit_id,scout_id,badge_key,title,edition,effective_from,source_url,requirements,catalog_edition)
  values(p_unit_id,p_scout_id,p_badge_key,p_title,p_edition,p_effective_from,p_source_url,p_requirements,e.edition) returning * into w;
 end if;
 return jsonb_build_object('id',w.id,'version',w.version);
end;
$$;
commit;
