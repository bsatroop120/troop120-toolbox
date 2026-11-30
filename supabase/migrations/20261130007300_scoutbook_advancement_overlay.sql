-- 073: Confirmed Scoutbook snapshot overlay, independent of workbook notes.
create table public.toolbox_scoutbook_advancement(
 unit_id uuid not null references public.units(id) on delete restrict,
 scout_id uuid not null references public.members(id) on delete cascade,
 bsa_id text not null check(bsa_id ~ '^[0-9]{5,15}$'),
 report_id uuid not null,
 source_uploaded_at timestamptz not null,
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
 published_at timestamptz not null default clock_timestamp(),
 primary key(unit_id,scout_id), unique(unit_id,bsa_id)
);
alter table public.toolbox_scoutbook_advancement enable row level security;
revoke all on public.toolbox_scoutbook_advancement from public,anon,authenticated,service_role;

create function toolbox_private.scoutbook_csv_records(p_csv text)
returns setof text[] language plpgsql immutable security definer set search_path='' as $$
declare b bytea; n integer; i integer:=0; c integer; start_at integer; state integer:=0;
 field_value text; row_values text[]:=array[]::text[]; seen boolean:=false;
begin
 perform toolbox_private.validate_scoutbook_csv(p_csv);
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

create function toolbox_private.parse_scoutbook_advancement(p_csv text)
returns table(bsa_id text,report_name text,snapshot jsonb)
language plpgsql immutable security definer set search_path='' as $$
declare r text[]; n integer:=0; v_name text; v_bsa text; v_rank text; v_current text;
 v_generated text; v_rows jsonb:='[]'::jsonb; v_badges jsonb:='[]'::jsonb; v_seen text[]:=array[]::text[];
 k text; label text; val text; stage integer:=0;
begin
 for r in select * from toolbox_private.scoutbook_csv_records(p_csv) loop
  n:=n+1;
  if n=1 then
   if cardinality(r)<>1 or r[1] not like 'Generated:%' then raise exception 'Upload a Scoutbook Individual Advancement Record (BIAR) CSV';end if;
   v_generated:=left(r[1],100);continue;
  elsif n=2 then
   if cardinality(r)<>1 or r[1]<>'Scouts BSA Individual Advancement Record' then raise exception 'Upload a Scoutbook Individual Advancement Record (BIAR) CSV';end if;
   continue;
  end if;
  if cardinality(r)=1 then
   if v_bsa is not null then
    bsa_id:=v_bsa;report_name:=v_name;snapshot:=jsonb_build_object('generated',v_generated,'current_rank',v_current,'rank_rows',v_rows,'badge_rows',v_badges);return next;
   end if;
   v_name:=btrim(r[1]);v_bsa:=null;v_rank:=null;v_current:=null;v_rows:='[]'::jsonb;v_badges:='[]'::jsonb;stage:=1;
   if char_length(v_name) not between 1 and 200 then raise exception 'Invalid Scoutbook member name';end if;
  elsif stage=1 and cardinality(r) in (6,7) then
   v_current:=case when r[6] in ('Scout','Tenderfoot','Second Class','First Class','Star','Life','Eagle') then r[6] else null end;stage:=2;
  elsif stage=2 and cardinality(r) in (4,5) then
   v_bsa:=btrim(r[2]);
   if v_bsa !~ '^[0-9]{5,15}$' or v_bsa=any(v_seen) then raise exception 'Invalid or duplicate Scoutbook member ID';end if;
   v_seen:=array_append(v_seen,v_bsa);stage:=3;
  elsif stage=3 and cardinality(r)=3 then
   k:=btrim(r[1]);label:=btrim(r[2]);val:=btrim(r[3]);
   if k in ('Scout','Tenderfoot','Second Class','First Class','Star','Life','Eagle') and label='' then
    v_rank:=k;
    v_rows:=v_rows||jsonb_build_array(jsonb_build_array(v_rank,'',label,val));
   elsif v_rank is not null and k ~ '^[0-9]{1,2}[a-z]?$' then
    v_rows:=v_rows||jsonb_build_array(jsonb_build_array(v_rank,k,left(label,200),left(val,40)));
   elsif v_rank in ('Star','Life','Eagle') and k='' and label<>'' and label !~ '^_+$' and label<>'Additional Earned Merit Badges'
    and (val ~ '^[0-9]{1,2}/[0-9]{1,2}/[0-9]{4}( [*])?$' or val ~ '^[0-9]{1,3}%$') then
    v_badges:=v_badges||jsonb_build_array(jsonb_build_array(left(label,160),left(val,40)));
   end if;
  else raise exception 'Invalid Scoutbook individual advancement report structure';
  end if;
 end loop;
 if v_bsa is null then raise exception 'No Scoutbook records found';end if;
 bsa_id:=v_bsa;report_name:=v_name;snapshot:=jsonb_build_object('generated',v_generated,'current_rank',v_current,'rank_rows',v_rows,'badge_rows',v_badges);return next;
end;
$$;

create function public.preview_toolbox_scoutbook_advancement(p_unit_id uuid,p_report_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare report public.toolbox_scoutbook_reports%rowtype; result jsonb;
begin
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 select * into report from public.toolbox_scoutbook_reports r where r.unit_id=p_unit_id and r.id=p_report_id;
 if not found then raise exception 'Current report changed; refresh before continuing';end if;
 select jsonb_build_object(
 'report_id',report.id,
 'scouts',coalesce((select jsonb_agg(jsonb_build_object('bsa_id',p.bsa_id,'name',p.report_name,'current_rank',p.snapshot->>'current_rank','prior_scout_id',a.scout_id) order by p.report_name,p.bsa_id)
 from toolbox_private.parse_scoutbook_advancement(report.csv_text) p
 left join public.toolbox_scoutbook_advancement a on a.unit_id=p_unit_id and a.bsa_id=p.bsa_id
 and exists(select 1 from public.members m where m.id=a.scout_id and m.unit_id=p_unit_id and m.active and m.member_type='youth')),'[]'::jsonb),
 'members',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'name',m.display_name) order by m.display_name,m.id)
 from public.members m where m.unit_id=p_unit_id and m.active and m.member_type='youth'),'[]'::jsonb),
 'published_count',(select count(*) from public.toolbox_scoutbook_advancement a where a.unit_id=p_unit_id and a.report_id=report.id)
 ) into result;
 return result;
end;
$$;

create function public.publish_toolbox_scoutbook_advancement(p_unit_id uuid,p_report_id uuid,p_matches jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare report public.toolbox_scoutbook_reports%rowtype; count_in integer; count_saved integer;
begin
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 if p_matches is null or jsonb_typeof(p_matches)<>'array' then raise exception 'Select at least one verified Scout match';end if;
 if jsonb_array_length(p_matches) not between 1 and 500 or octet_length(p_matches::text)>100000 then raise exception 'Select at least one verified Scout match';end if;
 count_in:=jsonb_array_length(p_matches);
 if exists(select 1 from jsonb_array_elements(p_matches) x where jsonb_typeof(x)<>'object' or coalesce(x->>'bsa_id','') !~ '^[0-9]{5,15}$' or coalesce(x->>'scout_id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
 or (select count(distinct x->>'bsa_id') from jsonb_array_elements(p_matches) x)<>count_in
 or (select count(distinct x->>'scout_id') from jsonb_array_elements(p_matches) x)<>count_in
 then raise exception 'Invalid or duplicate Scout matches';end if;
 perform toolbox_private.lock_family_lifecycle(p_unit_id);
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 select * into report from public.toolbox_scoutbook_reports r where r.unit_id=p_unit_id and r.id=p_report_id;
 if not found then raise exception 'Current report changed; refresh before continuing';end if;
 delete from public.toolbox_scoutbook_advancement where unit_id=p_unit_id;
 insert into public.toolbox_scoutbook_advancement(unit_id,scout_id,bsa_id,report_id,source_uploaded_at,snapshot)
 select p_unit_id,m.id,p.bsa_id,report.id,report.uploaded_at,p.snapshot
 from toolbox_private.parse_scoutbook_advancement(report.csv_text) p
 join jsonb_array_elements(p_matches) x on x->>'bsa_id'=p.bsa_id
 join public.members m on m.id=(x->>'scout_id')::uuid and m.unit_id=p_unit_id and m.active and m.member_type='youth';
 get diagnostics count_saved=row_count;
 if count_saved<>count_in then raise exception 'Invalid or unavailable Scout match';end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'scoutbook.advancement_published','scoutbook_report',report.id);
 return count_saved;
end;
$$;

create function public.get_toolbox_scoutbook_advancement(p_unit_id uuid,p_scout_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not public.can_read_toolbox_advancement(p_unit_id,p_scout_id) then raise exception 'Workbook access required';end if;
 select a.snapshot||jsonb_build_object('source_uploaded_at',a.source_uploaded_at,'current_report',exists(select 1 from public.toolbox_scoutbook_reports r where r.unit_id=a.unit_id and r.id=a.report_id))
 into result from public.toolbox_scoutbook_advancement a where a.unit_id=p_unit_id and a.scout_id=p_scout_id;
 return result;
end;
$$;

create function public.clear_toolbox_scoutbook_advancement(p_unit_id uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare removed integer;
begin
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 perform toolbox_private.lock_family_lifecycle(p_unit_id);
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 delete from public.toolbox_scoutbook_advancement where unit_id=p_unit_id;
 get diagnostics removed=row_count;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'scoutbook.advancement_cleared','unit',p_unit_id);
 return removed;
end;
$$;
revoke all on function toolbox_private.scoutbook_csv_records(text),toolbox_private.parse_scoutbook_advancement(text) from public,anon,authenticated,service_role;
revoke all on function public.preview_toolbox_scoutbook_advancement(uuid,uuid),public.publish_toolbox_scoutbook_advancement(uuid,uuid,jsonb),public.get_toolbox_scoutbook_advancement(uuid,uuid),public.clear_toolbox_scoutbook_advancement(uuid) from public,anon,authenticated,service_role;
grant execute on function public.preview_toolbox_scoutbook_advancement(uuid,uuid),public.publish_toolbox_scoutbook_advancement(uuid,uuid,jsonb),public.get_toolbox_scoutbook_advancement(uuid,uuid),public.clear_toolbox_scoutbook_advancement(uuid) to authenticated;
