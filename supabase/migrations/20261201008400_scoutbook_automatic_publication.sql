-- 084: Remember administrator-confirmed BSA IDs independently of report snapshots.
-- Report upload and automatic publication run in one transaction. Never infer identity from names.
create table toolbox_private.scoutbook_verified_matches(
 unit_id uuid not null references public.units(id) on delete restrict,
 bsa_id text not null check(bsa_id ~ '^[0-9]{5,15}$'),
 scout_id uuid not null references public.members(id) on delete cascade,
 verified_at timestamptz not null default clock_timestamp(),
 primary key(unit_id,bsa_id), unique(unit_id,scout_id)
);
alter table toolbox_private.scoutbook_verified_matches enable row level security;
revoke all on toolbox_private.scoutbook_verified_matches from public,anon,authenticated,service_role;

-- These snapshots were published only after a prior administrator confirmation.
insert into toolbox_private.scoutbook_verified_matches(unit_id,bsa_id,scout_id,verified_at)
select a.unit_id,a.bsa_id,a.scout_id,a.published_at
from public.toolbox_scoutbook_advancement a
join public.members m on m.id=a.scout_id and m.unit_id=a.unit_id and m.active and m.member_type='youth';

create function toolbox_private.sync_verified_scoutbook_reports(p_unit_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare ar public.toolbox_scoutbook_reports%rowtype; mb public.toolbox_scoutbook_mb_reports%rowtype;
 v_adv jsonb:='[]'::jsonb; v_mb jsonb:='[]'::jsonb;
 adv_invalid boolean:=false; mb_invalid boolean:=false;
 v_count integer:=0; v_mb_count integer:=0;
begin
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 perform toolbox_private.lock_family_lifecycle(p_unit_id);
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 select * into ar from public.toolbox_scoutbook_reports where unit_id=p_unit_id;
 select * into mb from public.toolbox_scoutbook_mb_reports where unit_id=p_unit_id;
 -- Older stored files might have been accepted by the format-neutral staging RPC.
 -- An invalid counterpart does not prevent the other valid report from updating.
 if ar.id is not null then
  begin
   select coalesce(jsonb_agg(jsonb_build_object('bsa_id',p.bsa_id,'snapshot',p.snapshot)),'[]'::jsonb)
   into v_adv from toolbox_private.parse_scoutbook_advancement(ar.csv_text) p;
  exception when raise_exception then adv_invalid:=true;
  end;
 end if;
 if mb.id is not null then
  begin
   select coalesce(jsonb_agg(to_jsonb(p)),'[]'::jsonb) into v_mb from toolbox_private.parse_scoutbook_mb_progress(mb.csv_text) p;
  exception when raise_exception then mb_invalid:=true;
  end;
 end if;
 if ar.id is not null and not adv_invalid then
  -- Update only known, active, unit-scoped identities in this export.
  -- Do not erase omitted Scouts' snapshots or reassign conflicting identities.
  insert into public.toolbox_scoutbook_advancement as a(unit_id,scout_id,bsa_id,report_id,source_uploaded_at,snapshot)
  select p_unit_id,v.scout_id,p.bsa_id,ar.id,ar.uploaded_at,p.snapshot
  from jsonb_to_recordset(v_adv) p(bsa_id text,snapshot jsonb)
  join toolbox_private.scoutbook_verified_matches v on v.unit_id=p_unit_id and v.bsa_id=p.bsa_id
  join public.members m on m.id=v.scout_id and m.unit_id=p_unit_id and m.active and m.member_type='youth'
  where not exists(select 1 from public.toolbox_scoutbook_advancement old
   where old.unit_id=p_unit_id and ((old.scout_id=v.scout_id and old.bsa_id<>p.bsa_id)
    or (old.bsa_id=p.bsa_id and old.scout_id<>v.scout_id)))
  on conflict(unit_id,scout_id) do update set report_id=excluded.report_id,source_uploaded_at=excluded.source_uploaded_at,
   published_at=clock_timestamp(),
   snapshot=excluded.snapshot||case when a.snapshot?'mb_report_id' then
    jsonb_build_object('mb_report_id',a.snapshot->'mb_report_id','mb_source_uploaded_at',a.snapshot->'mb_source_uploaded_at',
     'mb_progress',coalesce(a.snapshot->'mb_progress','[]'::jsonb)) else '{}'::jsonb end
  where a.bsa_id=excluded.bsa_id;
  get diagnostics v_count=row_count;
 end if;
 if mb.id is not null and not mb_invalid then
  -- Both export guides require ALL Scouts. Empty lists are meaningful only for
  -- verified Scouts present in the current BIAR. A Scout omitted from BIAR is
  -- updated only if the MB report explicitly contains their verified BSA ID.
  update public.toolbox_scoutbook_advancement a
  set snapshot=a.snapshot||jsonb_build_object('mb_report_id',mb.id,'mb_source_uploaded_at',mb.uploaded_at,
    'mb_progress',coalesce((select jsonb_agg(x-'bsa_id' order by x->>'badge_name',x->>'edition_year')
     from jsonb_array_elements(v_mb) x where x->>'bsa_id'=a.bsa_id),'[]'::jsonb)),
    published_at=clock_timestamp()
  where a.unit_id=p_unit_id
   and exists(select 1 from toolbox_private.scoutbook_verified_matches v
    join public.members m on m.id=v.scout_id and m.unit_id=v.unit_id and m.active and m.member_type='youth'
    where v.unit_id=a.unit_id and v.scout_id=a.scout_id and v.bsa_id=a.bsa_id)
   and ((ar.id is not null and not adv_invalid and a.report_id=ar.id)
    or exists(select 1 from jsonb_array_elements(v_mb) x where x->>'bsa_id'=a.bsa_id));
  select count(*) into v_mb_count from jsonb_array_elements(v_mb) x
  join public.toolbox_scoutbook_advancement a on a.unit_id=p_unit_id and a.bsa_id=x->>'bsa_id' and a.snapshot->>'mb_report_id'=mb.id::text
  join toolbox_private.scoutbook_verified_matches v on v.unit_id=a.unit_id and v.bsa_id=a.bsa_id and v.scout_id=a.scout_id
  join public.members m on m.id=v.scout_id and m.unit_id=v.unit_id and m.active and m.member_type='youth';
 end if;
 return jsonb_build_object('scout_count',v_count,'unmatched_scout_count',jsonb_array_length(v_adv)-v_count,
  'mb_count',v_mb_count,'mb_unmatched_count',jsonb_array_length(v_mb)-v_mb_count,
  'advancement_invalid',adv_invalid,'merit_badge_invalid',mb_invalid,
  'has_advancement_report',ar.id is not null,'has_mb_report',mb.id is not null);
end;
$$;

-- Upload wrappers retain legacy staging RPCs for older clients while providing
-- atomic, server-side publication for the new interface.
create function public.upload_toolbox_scoutbook_report(p_unit_id uuid,p_filename text,p_csv text,p_expected_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare saved jsonb; synced jsonb;
begin
 saved:=public.save_toolbox_scoutbook_report(p_unit_id,p_filename,p_csv,p_expected_id);
 synced:=toolbox_private.sync_verified_scoutbook_reports(p_unit_id);
 if (synced->>'advancement_invalid')::boolean then raise exception 'Upload a Scoutbook Individual Advancement Record (BIAR) CSV';end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'scoutbook.auto_published','scoutbook_report',(saved->>'id')::uuid);
 return public.get_toolbox_scoutbook_report(p_unit_id)||jsonb_build_object('automation',synced);
end;
$$;

create function public.upload_toolbox_scoutbook_mb_report(p_unit_id uuid,p_filename text,p_csv text,p_expected_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare saved jsonb; synced jsonb;
begin
 saved:=public.save_toolbox_scoutbook_mb_report(p_unit_id,p_filename,p_csv,p_expected_id);
 synced:=toolbox_private.sync_verified_scoutbook_reports(p_unit_id);
 if (synced->>'merit_badge_invalid')::boolean then raise exception 'Upload a Merit Badge In-Progress Report CSV';end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'scoutbook.auto_published','scoutbook_mb_report',(saved->>'id')::uuid);
 return public.get_toolbox_scoutbook_mb_report(p_unit_id)||jsonb_build_object('automation',synced);
end;
$$;

-- Review always uses the durable verified links, not inferred names.
create or replace function public.preview_toolbox_scoutbook_reports(p_unit_id uuid,p_report_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_preview jsonb; r public.toolbox_scoutbook_mb_reports%rowtype; v_counts jsonb:='{}'::jsonb; v_rows integer:=0; v_unmatched integer:=0;
begin
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 v_preview:=public.preview_toolbox_scoutbook_advancement(p_unit_id,p_report_id);
 v_preview:=jsonb_set(v_preview,'{scouts}',coalesce((
  select jsonb_agg(x||jsonb_build_object('prior_scout_id',v.scout_id,'verified',v.scout_id is not null)
    order by x->>'name',x->>'bsa_id')
  from jsonb_array_elements(v_preview->'scouts') x
  left join toolbox_private.scoutbook_verified_matches v on v.unit_id=p_unit_id and v.bsa_id=x->>'bsa_id'
   and exists(select 1 from public.members m where m.id=v.scout_id and m.unit_id=v.unit_id and m.active and m.member_type='youth')
 ),'[]'::jsonb));
 select * into r from public.toolbox_scoutbook_mb_reports where unit_id=p_unit_id;
 if found then
  select coalesce(jsonb_object_agg(p.bsa_id,p.n),'{}'::jsonb),coalesce(sum(p.n),0)
  into v_counts,v_rows from (select m.bsa_id,count(*) n from toolbox_private.parse_scoutbook_mb_progress(r.csv_text) m group by m.bsa_id) p;
  select coalesce(sum(value::integer),0) into v_unmatched from jsonb_each_text(v_counts) c
  where not exists(select 1 from jsonb_array_elements(v_preview->'scouts') s where s->>'bsa_id'=c.key);
 end if;
 return v_preview||jsonb_build_object('mb_report_id',r.id,'mb_counts',v_counts,'mb_rows',v_rows,'mb_unmatched_rows',v_unmatched);
end;
$$;

-- Explicit administrator review is the only way to create, correct, or revoke
-- a verified link. Preserve snapshots and links of Scouts omitted from BIAR.
create or replace function public.publish_toolbox_scoutbook_reports(p_unit_id uuid,p_report_id uuid,p_mb_report_id uuid,p_matches jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare ar public.toolbox_scoutbook_reports%rowtype; mbid uuid; ids text[]; v_result jsonb;
begin
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 if p_matches is null or jsonb_typeof(p_matches)<>'array' then raise exception 'Select at least one verified Scout match';end if;
 if jsonb_array_length(p_matches) not between 1 and 500 or octet_length(p_matches::text)>100000 then raise exception 'Select at least one verified Scout match';end if;
 if exists(select 1 from jsonb_array_elements(p_matches) x where jsonb_typeof(x)<>'object'
  or coalesce(x->>'bsa_id','') !~ '^[0-9]{5,15}$'
  or coalesce(x->>'scout_id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  or (select count(distinct x->>'bsa_id') from jsonb_array_elements(p_matches) x)<>jsonb_array_length(p_matches)
  or (select count(distinct x->>'scout_id') from jsonb_array_elements(p_matches) x)<>jsonb_array_length(p_matches)
 then raise exception 'Invalid or duplicate Scout matches';end if;
 perform toolbox_private.lock_family_lifecycle(p_unit_id);
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 select * into ar from public.toolbox_scoutbook_reports where unit_id=p_unit_id and id=p_report_id;
 if not found then raise exception 'Current report changed; refresh before continuing';end if;
 select id into mbid from public.toolbox_scoutbook_mb_reports where unit_id=p_unit_id;
 if mbid is distinct from p_mb_report_id then raise exception 'Merit badge report changed; review Scout matches again';end if;
 select array_agg(p.bsa_id) into ids from toolbox_private.parse_scoutbook_advancement(ar.csv_text) p;
 if exists(select 1 from jsonb_array_elements(p_matches) x where not (x->>'bsa_id'=any(ids))
  or not exists(select 1 from public.members m where m.id=(x->>'scout_id')::uuid and m.unit_id=p_unit_id and m.active and m.member_type='youth'))
 then raise exception 'Invalid or unavailable Scout match';end if;
 if exists(select 1 from toolbox_private.scoutbook_verified_matches v join jsonb_array_elements(p_matches) x on v.scout_id=(x->>'scout_id')::uuid
  where v.unit_id=p_unit_id and v.bsa_id<>x->>'bsa_id' and not(v.bsa_id=any(ids)))
 then raise exception 'A Scout is already verified to another BSA ID; review a full troop Advancement Report';end if;
 -- Remove only explicitly reviewed or conflicting snapshots, not omitted Scouts.
 delete from public.toolbox_scoutbook_advancement a where a.unit_id=p_unit_id
  and (a.bsa_id=any(ids) or exists(select 1 from jsonb_array_elements(p_matches) x where a.scout_id=(x->>'scout_id')::uuid))
  and not exists(select 1 from jsonb_array_elements(p_matches) x where x->>'bsa_id'=a.bsa_id and (x->>'scout_id')::uuid=a.scout_id);
 delete from toolbox_private.scoutbook_verified_matches v where v.unit_id=p_unit_id and v.bsa_id=any(ids);
 insert into toolbox_private.scoutbook_verified_matches(unit_id,bsa_id,scout_id)
 select p_unit_id,x->>'bsa_id',(x->>'scout_id')::uuid from jsonb_array_elements(p_matches) x;
 v_result:=toolbox_private.sync_verified_scoutbook_reports(p_unit_id);
 if (v_result->>'advancement_invalid')::boolean or (v_result->>'scout_count')::int<>jsonb_array_length(p_matches)
 then raise exception 'Invalid or unavailable Scout match';end if;
 if (v_result->>'merit_badge_invalid')::boolean then raise exception 'Upload a Merit Badge In-Progress Report CSV';end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'scoutbook.verified_matches_published','scoutbook_report',ar.id);
 return v_result;
end;
$$;

revoke all on function toolbox_private.sync_verified_scoutbook_reports(uuid) from public,anon,authenticated,service_role;
revoke all on function public.upload_toolbox_scoutbook_report(uuid,text,text,uuid),public.upload_toolbox_scoutbook_mb_report(uuid,text,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.upload_toolbox_scoutbook_report(uuid,text,text,uuid),public.upload_toolbox_scoutbook_mb_report(uuid,text,text,uuid) to authenticated;
