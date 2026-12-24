-- New note workbooks must be backed by the unit's published Scoutbook
-- merit-badge report. Existing workbooks and saved answers are not rewritten.
create function toolbox_private.require_scoutbook_merit_badge_report()
returns trigger language plpgsql security definer set search_path='' as $$
declare report_count integer;
begin
 if tg_op='UPDATE' and (old.active or not new.active) then return new; end if;
 if not new.active then return new; end if;
 select count(*) into report_count
 from public.toolbox_scoutbook_advancement a
 cross join lateral jsonb_array_elements(
   case when jsonb_typeof(a.snapshot->'mb_progress')='array'
   then a.snapshot->'mb_progress' else '[]'::jsonb end
 ) r
 where a.unit_id=new.unit_id and a.scout_id=new.scout_id
   and nullif(a.snapshot->>'mb_report_id','') is not null
   and toolbox_private.mb_library_key(r->>'badge_name')=toolbox_private.mb_library_key(new.badge_key);
 if report_count<>1 or not exists (
   select 1 from public.toolbox_scoutbook_advancement a
   cross join lateral jsonb_array_elements(
     case when jsonb_typeof(a.snapshot->'mb_progress')='array'
     then a.snapshot->'mb_progress' else '[]'::jsonb end
   ) r
   where a.unit_id=new.unit_id and a.scout_id=new.scout_id
     and nullif(a.snapshot->>'mb_report_id','') is not null
     and toolbox_private.mb_library_key(r->>'badge_name')=toolbox_private.mb_library_key(new.badge_key)
     and r->>'edition_year'=substring(new.effective_from from '^[0-9]{4}')
 ) then raise exception 'A matching published Scoutbook merit badge report and edition are required'; end if;
 return new;
end; $$;
revoke all on function toolbox_private.require_scoutbook_merit_badge_report() from public,anon,authenticated,service_role;
create trigger merit_badge_requires_scoutbook_report
before insert or update of active on public.toolbox_merit_badge_workbooks
for each row execute function toolbox_private.require_scoutbook_merit_badge_report();
