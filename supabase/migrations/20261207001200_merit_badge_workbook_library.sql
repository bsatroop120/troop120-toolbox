-- Resolve a saved workbook against the central immutable edition library.
-- Existing storage IDs are NEVER repurposed or deleted. Canonical display IDs
-- and note storage IDs are separate. Ambiguous workbooks remain unchanged.
create function toolbox_private.mb_workbook_library_plan(p_w public.toolbox_merit_badge_workbooks)
returns jsonb language plpgsql stable set search_path='' as $$
declare e public.toolbox_merit_badge_library_editions%rowtype; a jsonb; old_q jsonb; q jsonb;
 reports jsonb; report_count integer; report_year text; current_report boolean;
 report_only boolean; found_count integer; mapped jsonb:='{}'; storage jsonb:='[]';
 display_rows jsonb:='[]'; used_ids text[]; new_id text; next_id integer:=900000000;
 badge text:=toolbox_private.mb_library_key(p_w.badge_key);
 legacy jsonb:=jsonb_build_object('state','review','reason','No verified matching library edition. Saved notes are preserved.',
 'requirements',p_w.requirements,'edition',p_w.edition,'effective_from',p_w.effective_from,'source_url',p_w.source_url);
begin
 select s.snapshot into a from public.toolbox_scoutbook_advancement s
 where s.unit_id=p_w.unit_id and s.scout_id=p_w.scout_id;
 select coalesce(jsonb_agg(v),'[]'::jsonb) into reports
 from jsonb_array_elements(case when jsonb_typeof(a->'mb_progress')='array' then a->'mb_progress' else '[]'::jsonb end) v
 where toolbox_private.mb_library_key(v->>'badge_name')=badge;
 report_count:=jsonb_array_length(reports);
 report_only:=p_w.edition ~ '-report-codes-[0-9]{4}$';
 if report_count>1 then return legacy||jsonb_build_object('reason','Multiple Scoutbook editions require review. Saved notes are preserved.');end if;
 if report_count=1 then
  report_year:=reports->0->>'edition_year';
  if coalesce(report_year,'') !~ '^[0-9]{4}$' then return legacy;end if;
  select count(*) into found_count from public.toolbox_merit_badge_library_editions l
   where l.unit_id=p_w.unit_id and l.badge_key=badge and left(l.effective_from,4)=report_year;
  if found_count<>1 then return legacy||jsonb_build_object('reason','The reported edition is missing or ambiguous in the library. Saved notes are preserved.');end if;
  select * into e from public.toolbox_merit_badge_library_editions l
   where l.unit_id=p_w.unit_id and l.badge_key=badge and left(l.effective_from,4)=report_year;
  if report_only then
   select exists(select 1 from public.toolbox_scoutbook_mb_reports s where s.unit_id=p_w.unit_id and s.id::text=a->>'mb_report_id') into current_report;
   if not current_report or left(p_w.effective_from,4)<>report_year or right(p_w.edition,4)<>report_year then
    return legacy||jsonb_build_object('reason','The saved report-only notes cannot be matched to a current report for the same edition.','preview',e.requirements,'preview_edition',e.effective_from);
   end if;
  elsif e.edition<>p_w.edition then
   return legacy||jsonb_build_object('reason','The saved edition differs from Scoutbook. No automatic edition switch was made.','preview',e.requirements,'preview_edition',e.effective_from);
  end if;
 else
  if report_only then return legacy;end if;
  select * into e from public.toolbox_merit_badge_library_editions l where l.unit_id=p_w.unit_id and l.badge_key=badge and l.edition=p_w.edition;
  if not found then return legacy;end if;
 end if;
 legacy:=legacy||jsonb_build_object('reason','Requirement labels cannot be mapped unambiguously. Saved notes are preserved.','preview',e.requirements,'preview_edition',e.effective_from);
 -- Exact existing catalog snapshots need no remapping, even if the source
 -- includes duplicate labels. The client independently avoids inferred status.
 if p_w.requirements=e.requirements and not exists(
  select 1 from public.toolbox_merit_badge_answers n where n.workbook_id=p_w.id
  and not exists(select 1 from jsonb_array_elements(p_w.requirements) v where v->>'id'=n.requirement_id)) then
  return jsonb_build_object('state','ready','edition',e.edition,'effective_from',e.effective_from,'source_url',e.source_url,
   'requirements',e.requirements,'storage',p_w.requirements,'source_commit',e.source_commit);
 end if;
 if exists(select 1 from public.toolbox_merit_badge_answers n where n.workbook_id=p_w.id
  and not exists(select 1 from jsonb_array_elements(p_w.requirements) v where v->>'id'=n.requirement_id)) then return legacy;end if;
 select array_agg(v->>'id') into used_ids from jsonb_array_elements(p_w.requirements) v;
 if cardinality(used_ids)<>(select count(distinct v->>'id') from jsonb_array_elements(p_w.requirements) v) then return legacy;end if;
 for old_q in select value from jsonb_array_elements(p_w.requirements) loop
  -- Previously linked storage has an explicit, verified mapping.
  if p_w.catalog_edition=e.edition and old_q?'catalog_id' then
   select count(*) into found_count from jsonb_array_elements(e.requirements) v
   where v->>'id'=old_q->>'catalog_id' and lower(btrim(v->>'number'))=lower(btrim(old_q->>'number'));
   if found_count<>1 then return legacy;end if;
   select v into q from jsonb_array_elements(e.requirements) v where v->>'id'=old_q->>'catalog_id';
  else
   -- Never map by positional ID alone. Only unique exact labels in the
   -- same verified edition may be carried across an incomplete snapshot.
   if (select count(*) from jsonb_array_elements(p_w.requirements) v where lower(btrim(v->>'number'))=lower(btrim(old_q->>'number')))<>1 then return legacy;end if;
   select count(*) into found_count from jsonb_array_elements(e.requirements) v where lower(btrim(v->>'number'))=lower(btrim(old_q->>'number'));
   if found_count<>1 then return legacy;end if;
   select v into q from jsonb_array_elements(e.requirements) v where lower(btrim(v->>'number'))=lower(btrim(old_q->>'number'));
  end if;
  if mapped?(q->>'id') then return legacy;end if;
  mapped:=mapped||jsonb_build_object(q->>'id',old_q->>'id');
  storage:=storage||jsonb_build_array(old_q||jsonb_build_object('catalog_id',q->>'id'));
 end loop;
 -- Keep every old storage ID reserved, even when it was originally a
 -- report-only code. New fields use a never-before-used storage ID.
 for q in select value from jsonb_array_elements(e.requirements) loop
  new_id:=mapped->>(q->>'id');
  if new_id is null then
   new_id:=q->>'id';
   if new_id=any(used_ids) then
    loop
     next_id:=next_id+1;new_id:=next_id::text;
     exit when not(new_id=any(used_ids));
    end loop;
   end if;
   used_ids:=array_append(used_ids,new_id);
   storage:=storage||jsonb_build_array(q||jsonb_build_object('id',new_id,'catalog_id',q->>'id'));
  end if;
  display_rows:=display_rows||jsonb_build_array(q||jsonb_build_object('note_id',new_id));
 end loop;
 if jsonb_array_length(storage)>400 or octet_length(storage::text)>120000 then return legacy;end if;
 return jsonb_build_object('state','ready','edition',e.edition,'effective_from',e.effective_from,'source_url',e.source_url,
  'requirements',display_rows,'storage',storage,'source_commit',e.source_commit);
end;$$;

create function toolbox_private.mb_apply_workbook_library_plan(p_w public.toolbox_merit_badge_workbooks,p_plan jsonb)
returns void language plpgsql set search_path='' as $$
begin
 if p_plan->>'state' is distinct from 'ready' then return;end if;
 if (p_w.edition,p_w.catalog_edition,p_w.requirements,p_w.effective_from,p_w.source_url)
 is distinct from (p_plan->>'edition',p_plan->>'edition',p_plan->'storage',p_plan->>'effective_from',p_plan->>'source_url') then
  update public.toolbox_merit_badge_workbooks set edition=p_plan->>'edition',catalog_edition=p_plan->>'edition',
   requirements=p_plan->'storage',effective_from=p_plan->>'effective_from',source_url=p_plan->>'source_url',
   version=version+1,updated_at=clock_timestamp()
  where id=p_w.id and unit_id=p_w.unit_id and scout_id=p_w.scout_id and version=p_w.version;
  if not found then raise exception 'Merit badge changed; reload';end if;
 end if;
end;$$;

-- Read-only staff can see the full canonical list without a write. Only
-- existing authorized editors may prepare missing storage rows on opening.
create function public.get_toolbox_merit_badge_workbook_library(p_unit_id uuid,p_scout_id uuid,p_workbook_id uuid,p_repair boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare w public.toolbox_merit_badge_workbooks%rowtype; plan jsonb;
begin
 if not public.can_read_toolbox_advancement(p_unit_id,p_scout_id) then raise exception 'Workbook access required';end if;
 if p_repair is true then
  if not toolbox_private.merit_badge_edit_allowed(p_unit_id,p_scout_id) then raise exception 'Workbook edit access required';end if;
  perform 1 from public.units where id=p_unit_id for no key update;
  if not toolbox_private.merit_badge_edit_allowed(p_unit_id,p_scout_id) then raise exception 'Workbook edit access required';end if;
 end if;
 select * into w from public.toolbox_merit_badge_workbooks where id=p_workbook_id and unit_id=p_unit_id and scout_id=p_scout_id and active;
 if not found then raise exception 'Merit badge workbook unavailable';end if;
 plan:=toolbox_private.mb_workbook_library_plan(w);
 if p_repair is true then
  perform toolbox_private.mb_apply_workbook_library_plan(w,plan);
  select * into w from public.toolbox_merit_badge_workbooks where id=p_workbook_id and unit_id=p_unit_id and scout_id=p_scout_id and active;
 end if;
 return (plan-'storage')||jsonb_build_object('id',w.id,'scout_id',w.scout_id,'badge_key',w.badge_key,'title',w.title,'version',w.version);
end;$$;
revoke all on function toolbox_private.mb_workbook_library_plan(public.toolbox_merit_badge_workbooks),
 toolbox_private.mb_apply_workbook_library_plan(public.toolbox_merit_badge_workbooks,jsonb),
 public.get_toolbox_merit_badge_workbook_library(uuid,uuid,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_merit_badge_workbook_library(uuid,uuid,uuid,boolean) to authenticated;

-- Repair existing safe matches transactionally. No answer rows are modified,
-- deleted, or copied. Unresolved cases remain available for review.
do $$
declare u record; w public.toolbox_merit_badge_workbooks%rowtype; plan jsonb;
begin
 for u in select id from public.units order by id for no key update loop
  for w in select * from public.toolbox_merit_badge_workbooks where unit_id=u.id and active and catalog_edition is null loop
   plan:=toolbox_private.mb_workbook_library_plan(w);
   perform toolbox_private.mb_apply_workbook_library_plan(w,plan);
  end loop;
 end loop;
end;$$;
