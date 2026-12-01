-- 081: Separate administrator-only Merit Badge In-Progress Report staging.
-- No advancement publication or requirement interpretation until the format is verified.
create table public.toolbox_scoutbook_mb_reports(
 unit_id uuid primary key references public.units(id) on delete restrict,
 id uuid not null unique default gen_random_uuid(),
 filename text not null check(char_length(filename) between 5 and 180 and lower(right(filename,4))='.csv'),
 csv_text text not null check(octet_length(csv_text) between 1 and 2097152),
 row_count integer not null check(row_count>=0),
 column_count integer not null check(column_count between 2 and 512),
 uploaded_at timestamptz not null default clock_timestamp(),
 uploaded_by uuid references public.profiles(id) on delete set null
);
alter table public.toolbox_scoutbook_mb_reports enable row level security;
revoke all on public.toolbox_scoutbook_mb_reports from public,anon,authenticated,service_role;

-- Format-neutral CSV staging: validate CSV syntax, not Scoutbook semantics.
-- Native reports may contain titles, repeated headings or varying row widths.
create function toolbox_private.validate_scoutbook_mb_csv(p_csv text)
returns integer[] language plpgsql immutable security definer set search_path='' as $$
declare b bytea; n integer; i integer:=0; c integer; state integer:=0;
 fields integer:=1; cols integer:=0; records integer:=0; seen boolean:=false;
begin
 if p_csv is null or octet_length(p_csv)<1 then raise exception 'Select a CSV file';end if;
 if octet_length(p_csv)>2097152 then raise exception 'CSV exceeds the 2 MB limit';end if;
 b:=convert_to(p_csv,'UTF8')||decode('0a','hex');n:=length(b);
 if n>=4 and get_byte(b,0)=239 and get_byte(b,1)=187 and get_byte(b,2)=191 then i:=3;end if;
 while i<n loop
  c:=get_byte(b,i);
  if (c<32 and c not in (9,10,13)) or c=127 then raise exception 'CSV contains invalid characters or quotes';end if;
  if state=2 then
   if c=34 then state:=3;end if;
  elsif state=3 and c=34 then state:=2;
  elsif c=44 then
   fields:=fields+1;seen:=true;state:=0;
   if fields>512 then raise exception 'CSV has too many columns';end if;
  elsif c in (10,13) then
   if seen then records:=records+1;cols:=greatest(cols,fields);end if;
   fields:=1;seen:=false;state:=0;
   if c=13 and i+1<n then if get_byte(b,i+1)=10 then i:=i+1;end if;end if;
  elsif c=34 then
   if state<>0 then raise exception 'CSV contains invalid characters or quotes';end if;
   state:=2;seen:=true;
  else
   if state=3 then raise exception 'CSV contains invalid characters or quotes';end if;
   state:=1;seen:=true;
  end if;
  i:=i+1;
 end loop;
 if state=2 then raise exception 'CSV contains invalid characters or quotes';end if;
 if records=0 or cols<2 then raise exception 'CSV must contain at least two columns';end if;
 return array[records,cols];
end;
$$;

create function public.get_toolbox_scoutbook_mb_report(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 select jsonb_build_object('id',r.id,'filename',r.filename,'uploaded_at',r.uploaded_at,'row_count',r.row_count,'column_count',r.column_count,'byte_count',octet_length(r.csv_text))
 into result from public.toolbox_scoutbook_mb_reports r where r.unit_id=p_unit_id;
 return result;
end;
$$;

create function public.save_toolbox_scoutbook_mb_report(p_unit_id uuid,p_filename text,p_csv text,p_expected_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare dims integer[]; current_id uuid; new_id uuid:=gen_random_uuid();
begin
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 if p_filename is null or char_length(p_filename) not between 5 and 180 or lower(right(p_filename,4))<>'.csv'
  or p_filename<>btrim(p_filename) or p_filename ~ '[[:cntrl:]]' or strpos(p_filename,'/')>0 or strpos(p_filename,chr(92))>0
 then raise exception 'Select a CSV file';end if;
 dims:=toolbox_private.validate_scoutbook_mb_csv(p_csv);
 perform toolbox_private.lock_family_lifecycle(p_unit_id);
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 select id into current_id from public.toolbox_scoutbook_mb_reports where unit_id=p_unit_id;
 if current_id is distinct from p_expected_id then raise exception 'Current report changed; refresh before continuing';end if;
 insert into public.toolbox_scoutbook_mb_reports(unit_id,id,filename,csv_text,row_count,column_count,uploaded_at,uploaded_by)
 values(p_unit_id,new_id,p_filename,p_csv,dims[1],dims[2],clock_timestamp(),auth.uid())
 on conflict(unit_id) do update set id=excluded.id,filename=excluded.filename,csv_text=excluded.csv_text,row_count=excluded.row_count,column_count=excluded.column_count,uploaded_at=excluded.uploaded_at,uploaded_by=excluded.uploaded_by;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),case when current_id is null then 'scoutbook.mb_report_uploaded' else 'scoutbook.mb_report_replaced' end,'scoutbook_mb_report',new_id);
 return public.get_toolbox_scoutbook_mb_report(p_unit_id);
end;
$$;

create function public.download_toolbox_scoutbook_mb_report(p_unit_id uuid,p_report_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 select jsonb_build_object('id',r.id,'filename',r.filename,'csv',r.csv_text) into result
 from public.toolbox_scoutbook_mb_reports r where r.unit_id=p_unit_id and r.id=p_report_id;
 if not found then raise exception 'Current report changed; refresh before continuing';end if;
 return result;
end;
$$;

create function public.remove_toolbox_scoutbook_mb_report(p_unit_id uuid,p_report_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 perform toolbox_private.lock_family_lifecycle(p_unit_id);
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 delete from public.toolbox_scoutbook_mb_reports where unit_id=p_unit_id and id=p_report_id;
 if not found then raise exception 'Current report changed; refresh before continuing';end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'scoutbook.mb_report_removed','scoutbook_mb_report',p_report_id);
end;
$$;

revoke all on function toolbox_private.validate_scoutbook_mb_csv(text) from public,anon,authenticated,service_role;
revoke all on function public.get_toolbox_scoutbook_mb_report(uuid),public.save_toolbox_scoutbook_mb_report(uuid,text,text,uuid),public.download_toolbox_scoutbook_mb_report(uuid,uuid),public.remove_toolbox_scoutbook_mb_report(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_scoutbook_mb_report(uuid),public.save_toolbox_scoutbook_mb_report(uuid,text,text,uuid),public.download_toolbox_scoutbook_mb_report(uuid,uuid),public.remove_toolbox_scoutbook_mb_report(uuid,uuid) to authenticated;
