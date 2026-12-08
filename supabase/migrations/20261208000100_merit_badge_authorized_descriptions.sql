-- Optional, explicitly authorized text overlay; never duplicate wording into
-- Scout workbooks or public catalog files. No official wording is seeded.
create table toolbox_private.merit_badge_requirement_text(
 unit_id uuid not null,
 edition text not null,
 descriptions jsonb not null,
 permission_reference text not null,
 published_at timestamptz not null default clock_timestamp(),
 published_by uuid references public.profiles(id) on delete set null,
 primary key(unit_id,edition),
 foreign key(unit_id,edition) references public.toolbox_merit_badge_library_editions(unit_id,edition) on delete restrict,
 check(jsonb_typeof(descriptions)='object' and octet_length(descriptions::text)<=2000000),
 check(char_length(permission_reference) between 5 and 2000)
);
alter table toolbox_private.merit_badge_requirement_text enable row level security;
revoke all on toolbox_private.merit_badge_requirement_text from public,anon,authenticated,service_role;

create function public.get_toolbox_merit_badge_requirement_text(p_unit_id uuid,p_edition text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not coalesce(toolbox_private.has_site_admin_access(p_unit_id),false)
 and not exists(select 1 from toolbox_private.advancement_workbook_scope(p_unit_id)) then raise exception 'Advancement access required';end if;
 select jsonb_build_object('edition',t.edition,'descriptions',t.descriptions,'revision',md5(t.published_at::text||t.descriptions::text||t.permission_reference))
 into result from toolbox_private.merit_badge_requirement_text t where t.unit_id=p_unit_id and t.edition=p_edition;
 return coalesce(result,jsonb_build_object('edition',p_edition,'descriptions',null,'revision',null));
end;$$;

-- Publish a complete edition only after the administrator confirms actual
-- reproduction permission. Validate IDs AND labels against the catalog.
-- Null rows means withdraw the overlay, without changing notes or edition.
create function public.set_toolbox_merit_badge_requirement_text(p_unit_id uuid,p_edition text,p_rows jsonb,p_permission_reference text,p_authorized boolean,p_expected_revision text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.toolbox_merit_badge_library_editions%rowtype; q jsonb; v jsonb; descriptions jsonb:='{}'; revision text;
begin
 if not coalesce(toolbox_private.has_site_admin_access(p_unit_id),false) then raise exception 'Site Admin access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not coalesce(toolbox_private.has_site_admin_access(p_unit_id),false) then raise exception 'Site Admin access required';end if;
 select * into e from public.toolbox_merit_badge_library_editions where unit_id=p_unit_id and edition=p_edition;
 if not found then raise exception 'Unknown edition';end if;
 select md5(t.published_at::text||t.descriptions::text||t.permission_reference) into revision
 from toolbox_private.merit_badge_requirement_text t where t.unit_id=p_unit_id and t.edition=p_edition;
 if revision is distinct from p_expected_revision then raise exception 'Description publication changed; reload';end if;
 if p_rows is null then
  delete from toolbox_private.merit_badge_requirement_text where unit_id=p_unit_id and edition=p_edition;
  return jsonb_build_object('published',false,'edition',p_edition);
 end if;
 if p_authorized is not true or char_length(btrim(coalesce(p_permission_reference,''))) not between 5 and 2000 then raise exception 'Documented reproduction permission required';end if;
 if jsonb_typeof(p_rows)<>'array' or octet_length(p_rows::text)>2000000 then raise exception 'Invalid descriptions';end if;
 if jsonb_array_length(p_rows)<>jsonb_array_length(e.requirements) then raise exception 'Complete edition required';end if;
 for v in select value from jsonb_array_elements(p_rows) loop
  if jsonb_typeof(v)<>'object' or jsonb_typeof(v->'description') is distinct from 'string'
   or char_length(btrim(v->>'description')) not between 1 and 12000
   or coalesce(v->>'id','')='' or descriptions?(v->>'id') then raise exception 'Invalid or duplicate description';end if;
  select x into q from jsonb_array_elements(e.requirements) x where x->>'id'=v->>'id';
  if not found or q->>'number' is distinct from v->>'number' then raise exception 'Requirement ID or number does not match edition';end if;
  descriptions:=descriptions||jsonb_build_object(v->>'id',v->>'description');
 end loop;
 insert into toolbox_private.merit_badge_requirement_text(unit_id,edition,descriptions,permission_reference,published_by)
 values(p_unit_id,p_edition,descriptions,btrim(p_permission_reference),auth.uid())
 on conflict(unit_id,edition) do update set descriptions=excluded.descriptions,permission_reference=excluded.permission_reference,published_at=clock_timestamp(),published_by=excluded.published_by;
 return jsonb_build_object('published',true,'edition',p_edition);
end;$$;

revoke all on function public.get_toolbox_merit_badge_requirement_text(uuid,text),
 public.set_toolbox_merit_badge_requirement_text(uuid,text,jsonb,text,boolean,text) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_merit_badge_requirement_text(uuid,text),
 public.set_toolbox_merit_badge_requirement_text(uuid,text,jsonb,text,boolean,text) to authenticated;
