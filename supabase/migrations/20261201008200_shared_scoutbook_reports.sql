-- 082: shared BSA-ID matching and atomic publication of both Scoutbook reports.
-- The MB report contains remaining requirement codes and editions, not completion dates.
create function toolbox_private.scoutbook_mb_csv_records(p_csv text)
returns setof text[] language plpgsql immutable security definer set search_path='' as $$
declare b bytea; n integer; i integer:=0; c integer; start_at integer; state integer:=0;
 field_value text; row_values text[]:=array[]::text[]; seen boolean:=false;
begin
 perform toolbox_private.validate_scoutbook_mb_csv(p_csv);
 b:=convert_to(p_csv,'UTF8')||decode('0a','hex');n:=length(b);
 if n>=4 and get_byte(b,0)=239 and get_byte(b,1)=187 and get_byte(b,2)=191 then i:=3;end if;
 start_at:=i;
 while i<n loop
  c:=get_byte(b,i);
  if state=2 then
   if c=34 then state:=3;end if;
  elsif state=3 and c=34 then state:=2;
  elsif c in (44,10,13) then
   field_value:=convert_from(substring(b from start_at+1 for i-start_at),'UTF8');
   if left(field_value,1)='"' then field_value:=replace(substring(field_value from 2 for greatest(char_length(field_value)-2,0)),'""','"');end if;
   row_values:=array_append(row_values,field_value);state:=0;
   if c=44 then seen:=true;
   else
    if seen then return next row_values;end if;
    row_values:=array[]::text[];seen:=false;
    if c=13 and i+1<n then if get_byte(b,i+1)=10 then i:=i+1;end if;end if;
   end if;
   start_at:=i+1;
  elsif c=34 then state:=2;seen:=true;
  else state:=1;seen:=true;
  end if;
  i:=i+1;
 end loop;
end;
$$;


create function toolbox_private.parse_scoutbook_mb_progress(p_csv text)
returns table(bsa_id text,badge_name text,edition_year integer,remaining text)
language plpgsql immutable security definer set search_path='' as $$
declare r text[]; n integer:=0; header_seen boolean:=false; parts text[]; seen text[]:=array[]::text[]; k text;
begin
 for r in select * from toolbox_private.scoutbook_mb_csv_records(p_csv) loop
  n:=n+1;
  if n=1 then
   if cardinality(r)<>1 or r[1] not like 'Generated:%' then raise exception 'Upload a Merit Badge In-Progress Report CSV';end if;
  elsif n=2 then
   if cardinality(r)<>1 or btrim(r[1])<>'Merit Badge In-Progress Report' then raise exception 'Upload a Merit Badge In-Progress Report CSV';end if;
  elsif not header_seen then
   if cardinality(r) in (8,9) and r[1:8]=array['Member ID','Scout First','Scout Last','MBC','Rank','Location','Merit Badge','Requirements']::text[] and (cardinality(r)=8 or coalesce(r[9],'')='') then
    header_seen:=true;
   elsif n>12 or cardinality(r)<>2 or coalesce(btrim(r[2]),'')<>'' then
    raise exception 'Invalid Merit Badge In-Progress Report header';
   end if;
  else
   if cardinality(r) not in (8,9) or (cardinality(r)=9 and coalesce(r[9],'')<>'') then raise exception 'Invalid Merit Badge In-Progress Report row';end if;
   bsa_id:=btrim(r[1]);parts:=regexp_match(btrim(r[7]),'^(.+) [(]([0-9]{4})[)]$');
   if bsa_id !~ '^[0-9]{5,15}$' or parts is null or char_length(parts[1]) not between 1 and 160 or parts[1] ~ '[[:cntrl:]]' or char_length(r[8])>4000 or r[8] ~ '[[:cntrl:]]' then raise exception 'Invalid Merit Badge In-Progress Report row';end if;
   badge_name:=btrim(parts[1]);edition_year:=parts[2]::integer;remaining:=btrim(r[8]);
   if edition_year not between 1900 and 2100 then raise exception 'Invalid merit badge edition';end if;
   k:=bsa_id||':'||lower(badge_name)||':'||edition_year;
   if k=any(seen) or cardinality(seen)>=5000 then raise exception 'Duplicate or excessive merit badge report records';end if;
   seen:=array_append(seen,k);return next;
  end if;
 end loop;
 if not header_seen then raise exception 'Invalid Merit Badge In-Progress Report header';end if;
end;$$;

create function public.preview_toolbox_scoutbook_reports(p_unit_id uuid,p_report_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_preview jsonb; r public.toolbox_scoutbook_mb_reports%rowtype; v_counts jsonb:='{}'::jsonb; v_rows integer:=0; v_unmatched integer:=0;
begin
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 v_preview:=public.preview_toolbox_scoutbook_advancement(p_unit_id,p_report_id);
 select * into r from public.toolbox_scoutbook_mb_reports where unit_id=p_unit_id;
 if found then
  select coalesce(jsonb_object_agg(p.bsa_id,p.n),'{}'::jsonb),coalesce(sum(p.n),0)
  into v_counts,v_rows from (select m.bsa_id,count(*) n from toolbox_private.parse_scoutbook_mb_progress(r.csv_text) m group by m.bsa_id) p;
  select coalesce(sum(value::integer),0) into v_unmatched from jsonb_each_text(v_counts) c
  where not exists(select 1 from jsonb_array_elements(v_preview->'scouts') s where s->>'bsa_id'=c.key);
 end if;
 return v_preview||jsonb_build_object('mb_report_id',r.id,'mb_counts',v_counts,'mb_rows',v_rows,'mb_unmatched_rows',v_unmatched);
end;$$;

create function public.publish_toolbox_scoutbook_reports(p_unit_id uuid,p_report_id uuid,p_mb_report_id uuid,p_matches jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.toolbox_scoutbook_mb_reports%rowtype; v_data jsonb:='[]'::jsonb; v_count integer; v_mb_count integer:=0;
begin
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 perform toolbox_private.lock_family_lifecycle(p_unit_id);
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 select * into r from public.toolbox_scoutbook_mb_reports where unit_id=p_unit_id;
 if r.id is distinct from p_mb_report_id then raise exception 'Merit badge report changed; review Scout matches again';end if;
 if r.id is not null then
  select coalesce(jsonb_agg(to_jsonb(p)),'[]'::jsonb) into v_data from toolbox_private.parse_scoutbook_mb_progress(r.csv_text) p;
 end if;
 -- Existing RPC verifies every mapping and replaces only published official snapshots.
 v_count:=public.publish_toolbox_scoutbook_advancement(p_unit_id,p_report_id,p_matches);
 if r.id is not null then
  update public.toolbox_scoutbook_advancement a set snapshot=a.snapshot||jsonb_build_object(
   'mb_report_id',r.id,'mb_source_uploaded_at',r.uploaded_at,'mb_progress',
   coalesce((select jsonb_agg(x-'bsa_id' order by x->>'badge_name',x->>'edition_year') from jsonb_array_elements(v_data) x where x->>'bsa_id'=a.bsa_id),'[]'::jsonb))
  where a.unit_id=p_unit_id and a.report_id=p_report_id;
  select coalesce(sum(jsonb_array_length(a.snapshot->'mb_progress')),0) into v_mb_count
  from public.toolbox_scoutbook_advancement a where a.unit_id=p_unit_id and a.report_id=p_report_id;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
  values(p_unit_id,auth.uid(),'scoutbook.mb_progress_published','scoutbook_mb_report',r.id);
 end if;
 return jsonb_build_object('scout_count',v_count,'mb_count',v_mb_count,'mb_unmatched_count',jsonb_array_length(v_data)-v_mb_count);
end;$$;

create or replace function public.get_toolbox_scoutbook_advancement(p_unit_id uuid,p_scout_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not public.can_read_toolbox_advancement(p_unit_id,p_scout_id) then raise exception 'Workbook access required';end if;
 select (a.snapshot-'mb_report_id')||jsonb_build_object('source_uploaded_at',a.source_uploaded_at,'current_report',exists(select 1 from public.toolbox_scoutbook_reports r where r.unit_id=a.unit_id and r.id=a.report_id),
 'mb_current_report',case when a.snapshot?'mb_report_id' then exists(select 1 from public.toolbox_scoutbook_mb_reports r where r.unit_id=a.unit_id and r.id::text=a.snapshot->>'mb_report_id') else null end)
 into result from public.toolbox_scoutbook_advancement a where a.unit_id=p_unit_id and a.scout_id=p_scout_id;
 return result;
end;
$$;

create or replace function public.get_toolbox_scoutbook_mb_report(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 select jsonb_build_object('id',r.id,'filename',r.filename,'uploaded_at',r.uploaded_at,'row_count',r.row_count,'column_count',r.column_count,'byte_count',octet_length(r.csv_text),
 'published_count',(select count(*) from public.toolbox_scoutbook_advancement a where a.unit_id=r.unit_id and a.snapshot->>'mb_report_id'=r.id::text),
 'published_badge_count',(select coalesce(sum(jsonb_array_length(a.snapshot->'mb_progress')),0) from public.toolbox_scoutbook_advancement a where a.unit_id=r.unit_id and a.snapshot->>'mb_report_id'=r.id::text))
 into result from public.toolbox_scoutbook_mb_reports r where r.unit_id=p_unit_id;
 return result;
end;
$$;


revoke all on function toolbox_private.scoutbook_mb_csv_records(text),toolbox_private.parse_scoutbook_mb_progress(text) from public,anon,authenticated,service_role;
revoke all on function public.preview_toolbox_scoutbook_reports(uuid,uuid),public.publish_toolbox_scoutbook_reports(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.preview_toolbox_scoutbook_reports(uuid,uuid),public.publish_toolbox_scoutbook_reports(uuid,uuid,uuid,jsonb) to authenticated;
