-- 092: Unit-scoped trip planning with separated adult-only details and opt-in Drive synchronization.
create table toolbox_private.trip_plans(
 id uuid primary key default gen_random_uuid(),
 unit_id uuid not null references public.units(id) on delete restrict,
 title text not null check(char_length(btrim(title)) between 1 and 160),
 start_date date not null check(start_date between date '2020-01-01' and date '2100-12-31'),
 end_date date not null check(end_date between start_date and date '2100-12-31'),
 status text not null default 'draft' check(status in ('draft','planning','ready','completed','cancelled')),
 general jsonb not null default '{}'::jsonb check(jsonb_typeof(general)='object' and octet_length(general::text)<=65000),
 adult_details jsonb not null default '{}'::jsonb check(jsonb_typeof(adult_details)='object' and octet_length(adult_details::text)<=35000),
 version integer not null default 1 check(version>0),
 updated_at timestamptz not null default clock_timestamp(),
 doc_id text unique check(doc_id is null or doc_id ~ '^[A-Za-z0-9_-]{10,150}$'),
 synced_version integer not null default 0 check(synced_version>=0 and synced_version<=version),
 sync_error boolean not null default false,
 lease_id uuid,
 lease_until timestamptz,
 lease_version integer,
 sync_attempt_at timestamptz
);
create index trip_plans_unit_date_idx on toolbox_private.trip_plans(unit_id,start_date desc,id);
alter table toolbox_private.trip_plans enable row level security;
revoke all on toolbox_private.trip_plans from public,anon,authenticated,service_role;

create table toolbox_private.trip_drive_settings(
 unit_id uuid primary key references public.units(id) on delete restrict,
 template_id text not null default '1LdnfSPKO-F1cNaEipCkoIVy5Jaavl8UjozYPeuj6qIE' check(template_id ~ '^[A-Za-z0-9_-]{10,150}$'),
 folder_id text check(folder_id is null or folder_id ~ '^[A-Za-z0-9_-]{10,150}$'),
 enabled boolean not null default false,
 token_hash bytea check(token_hash is null or octet_length(token_hash)=32),
 heartbeat timestamptz,
 version integer not null default 1 check(version>0)
);
alter table toolbox_private.trip_drive_settings enable row level security;
revoke all on toolbox_private.trip_drive_settings from public,anon,authenticated,service_role;

create function toolbox_private.trip_access(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(select 1 from public.units u where u.id=p_unit_id and u.slug='troop-120')
 and (coalesce(toolbox_private.has_staff_access(p_unit_id,false),false)
 or exists(select 1 from public.member_accounts ma join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id
   join public.user_roles ur on ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id
   join public.toolbox_scout_responsibilities sr on sr.unit_id=m.unit_id and sr.member_id=m.id
   where ma.profile_id=auth.uid() and ma.unit_id=p_unit_id and m.active and m.member_type='youth'
   and ur.role_code='scout' and sr.position_code in ('senior-patrol-leader','assistant-senior-patrol-leader')));
$$;
revoke all on function toolbox_private.trip_access(uuid) from public,anon,authenticated,service_role;

create function toolbox_private.trip_validate(p_general jsonb,p_adult jsonb)
returns void language plpgsql immutable set search_path='' as $$
declare k text; v jsonb; item jsonb; key text;
begin
 if p_general is null or jsonb_typeof(p_general)<>'object' or octet_length(p_general::text)>65000
 or p_adult is null or jsonb_typeof(p_adult)<>'object' or octet_length(p_adult::text)>35000 then raise exception 'Invalid trip details';end if;
 for k,v in select * from jsonb_each(p_general) loop
  if k not in ('event_type','packing_list','departure_location','pickup_location','departure_time','pickup_time','destination','address','distance','details','scout_count','adult_count','food','scout_fee','adult_fee','fuel','rental','other','travel_money','sunrise','sunset','purpose','permits','water','hazards','notes','itinerary','forecast','band_event') or jsonb_typeof(v)<>'string' or char_length(v#>>'{}')>(case when k in ('details','notes','itinerary','forecast','hazards','permits','water','purpose') then 6000 else 500 end) then raise exception 'Invalid trip details';end if;
  if k in ('scout_count','adult_count','distance','food','scout_fee','adult_fee','fuel','rental','other','travel_money') and (v#>>'{}')<>'' then
   if (v#>>'{}') !~ '^[0-9]{1,7}(\.[0-9]{1,2})?$' then raise exception 'Invalid trip number';end if;
   if k in ('scout_count','adult_count') and ((v#>>'{}') !~ '^[0-9]{1,4}$' or (v#>>'{}')::numeric>2000) then raise exception 'Invalid participant count';end if;
  end if;
  if k in ('departure_time','pickup_time','sunrise','sunset') and (v#>>'{}')<>'' and (v#>>'{}') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Invalid trip time';end if;
 end loop;
 for k,v in select * from jsonb_each(p_adult) loop
  if k not in ('trip_leader','trip_leader_phone','second_adult','second_adult_phone','coordinator','coordinator_phone','emergency_contact','emergency_phone','equipment','safety_coordinator','safety_phone','medical_facility','medical_phone','medical_address','nearest_town','police_phone','wfa','first_aid','vehicles','checklist') then raise exception 'Invalid adult details';end if;
  if k='vehicles' then
   if jsonb_typeof(v)<>'array' or jsonb_array_length(v)>5 then raise exception 'Invalid vehicles';end if;
   for item in select * from jsonb_array_elements(v) loop
    if jsonb_typeof(item)<>'object' then raise exception 'Invalid vehicle';end if;
    for key in select jsonb_object_keys(item) loop
     if key not in ('driver','type','belts','passengers','trailer') or jsonb_typeof(item->key)<>'string' or char_length(item->>key)>160 then raise exception 'Invalid vehicle';end if;
    end loop;
    if coalesce(item->>'belts','') !~ '^([0-9]{1,2})?$' or coalesce(item->>'passengers','') !~ '^([0-9]{1,2})?$'
      or coalesce(item->>'trailer','') not in ('','Yes','No') then raise exception 'Invalid vehicle capacity';end if;
   end loop;
  elsif k='checklist' then
   if jsonb_typeof(v)<>'object' then raise exception 'Invalid checklist';end if;
   for key,item in select * from jsonb_each(v) loop
    if key not in ('consent','deposit','health','local','reservation','permits','insurance','other') or jsonb_typeof(item)<>'object'
     or item - 'done' - 'by' - 'label'<>'{}'::jsonb or jsonb_typeof(item->'done') is distinct from 'boolean' or jsonb_typeof(item->'by') is distinct from 'string' or char_length(item->>'by')>160
     or (item ? 'label' and (jsonb_typeof(item->'label')<>'string' or char_length(item->>'label')>160)) then raise exception 'Invalid checklist entry';end if;
   end loop;
  elsif jsonb_typeof(v)<>'string' or char_length(v#>>'{}')>500 then raise exception 'Invalid adult details';end if;
 end loop;
end;
$$;
revoke all on function toolbox_private.trip_validate(jsonb,jsonb) from public,anon,authenticated,service_role;

create function public.get_toolbox_trip_access(p_unit_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('allowed',toolbox_private.trip_access(p_unit_id),
 'staff',toolbox_private.trip_access(p_unit_id) and coalesce(toolbox_private.has_staff_access(p_unit_id,false),false),
 'admin',toolbox_private.trip_access(p_unit_id) and coalesce(toolbox_private.has_staff_access(p_unit_id,true),false));
$$;
create function public.list_toolbox_trip_plans(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare staff boolean;
begin
 if not toolbox_private.trip_access(p_unit_id) then raise exception 'Trip planning access required';end if;
 staff:=coalesce(toolbox_private.has_staff_access(p_unit_id,false),false);
 return coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'title',p.title,'start_date',p.start_date,'end_date',p.end_date,'status',p.status,'version',p.version,'updated_at',p.updated_at,
 'document_id',case when staff then p.doc_id end,'synced_version',case when staff then p.synced_version end,'sync_error',case when staff then p.sync_error end) order by p.start_date desc,p.title,p.id)
 from toolbox_private.trip_plans p where p.unit_id=p_unit_id),'[]'::jsonb);
end;
$$;
create function public.get_toolbox_trip_plan(p_unit_id uuid,p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare p toolbox_private.trip_plans%rowtype; staff boolean;
begin
 if not toolbox_private.trip_access(p_unit_id) then raise exception 'Trip planning access required';end if;
 staff:=coalesce(toolbox_private.has_staff_access(p_unit_id,false),false);
 select * into p from toolbox_private.trip_plans where unit_id=p_unit_id and id=p_id;
 if not found then raise exception 'Trip plan unavailable';end if;
 return jsonb_build_object('id',p.id,'title',p.title,'start_date',p.start_date,'end_date',p.end_date,'status',p.status,'general',p.general,'adult_details',case when staff then p.adult_details else null end,
 'version',p.version,'updated_at',p.updated_at,'document_id',case when staff then p.doc_id end,'synced_version',case when staff then p.synced_version end,'sync_error',case when staff then p.sync_error end);
end;
$$;
create function public.save_toolbox_trip_plan(p_unit_id uuid,p_id uuid,p_expected_version integer,p_title text,p_start date,p_end date,p_status text,p_general jsonb,p_adult jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare staff boolean; p toolbox_private.trip_plans%rowtype; target uuid; new_status text;
begin
 if not toolbox_private.trip_access(p_unit_id) then raise exception 'Trip planning access required';end if;
 -- Serialize with family lifecycle changes without requiring an admin role for SPL/ASPL edits.
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.trip_access(p_unit_id) then raise exception 'Trip planning access required';end if;
 staff:=coalesce(toolbox_private.has_staff_access(p_unit_id,false),false);
 if p_expected_version is null or p_expected_version<0 or p_expected_version>=2147483647 or p_title is null or char_length(btrim(p_title)) not between 1 and 160
 or p_start is null or p_end is null or p_start<date '2020-01-01' or p_end<p_start or p_end>date '2100-12-31'
 or p_status is null or p_status not in ('draft','planning','ready','completed','cancelled') then raise exception 'Invalid trip plan';end if;
 if not staff and p_adult is not null then raise exception 'Adult planning fields are restricted';end if;
 perform toolbox_private.trip_validate(p_general,coalesce(p_adult,'{}'::jsonb));
 if p_id is null then
   if p_expected_version<>0 or (select count(*) from toolbox_private.trip_plans where unit_id=p_unit_id)>=1000 then raise exception 'Trip plan capacity or version';end if;
   if not staff and p_status not in ('draft','planning') then raise exception 'Adult review required';end if;
   insert into toolbox_private.trip_plans(unit_id,title,start_date,end_date,status,general,adult_details)
   values(p_unit_id,btrim(p_title),p_start,p_end,p_status,p_general,coalesce(p_adult,'{}'::jsonb)) returning id into target;
 else
   select * into p from toolbox_private.trip_plans where unit_id=p_unit_id and id=p_id;
   if not found or p.version<>p_expected_version then raise exception 'Trip plan changed; reload before saving';end if;
   if not staff and (p.status not in ('draft','planning') or p_status not in ('draft','planning')) then raise exception 'Adult review required';end if;
   update toolbox_private.trip_plans set title=btrim(p_title),start_date=p_start,end_date=p_end,status=p_status,general=p_general,
   adult_details=case when staff then coalesce(p_adult,'{}'::jsonb) else adult_details end,version=version+1,updated_at=clock_timestamp(),sync_error=false
   where unit_id=p_unit_id and id=p_id and version=p_expected_version returning id into target;
   if target is null then raise exception 'Trip plan changed; reload before saving';end if;
 end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),case when p_id is null then 'trip_plan.created' else 'trip_plan.updated' end,'trip_plan',target);
 return public.get_toolbox_trip_plan(p_unit_id,target);
end;
$$;

create function public.get_toolbox_trip_drive_settings(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s toolbox_private.trip_drive_settings%rowtype;
begin
 if not toolbox_private.trip_access(p_unit_id) or not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false) then raise exception 'Administrator access required';end if;
 select * into s from toolbox_private.trip_drive_settings where unit_id=p_unit_id;
 return jsonb_build_object('template_id',coalesce(s.template_id,'1LdnfSPKO-F1cNaEipCkoIVy5Jaavl8UjozYPeuj6qIE'),'folder_id',s.folder_id,'enabled',coalesce(s.enabled,false),
 'paired',s.token_hash is not null,'heartbeat',s.heartbeat,'version',coalesce(s.version,0));
end;
$$;
create function public.save_toolbox_trip_drive_settings(p_unit_id uuid,p_expected_version integer,p_template_id text,p_folder_id text,p_enabled boolean,p_rotate boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s toolbox_private.trip_drive_settings%rowtype; token text; h bytea; result jsonb;
begin
 if not toolbox_private.trip_access(p_unit_id) or not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false) then raise exception 'Administrator access required';end if;
 perform toolbox_private.lock_family_lifecycle(p_unit_id);
 if not toolbox_private.trip_access(p_unit_id) or not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false) then raise exception 'Administrator access required';end if;
 if p_expected_version is null or p_expected_version<0 or p_template_id is null or p_template_id !~ '^[A-Za-z0-9_-]{10,150}$'
 or (p_folder_id is not null and p_folder_id !~ '^[A-Za-z0-9_-]{10,150}$') or p_enabled is null or p_rotate is null
 or (p_enabled and p_folder_id is null) then raise exception 'Invalid Drive settings';end if;
 select * into s from toolbox_private.trip_drive_settings where unit_id=p_unit_id for update;
 if coalesce(s.version,0)<>p_expected_version then raise exception 'Drive settings changed; reload';end if;
 if s.folder_id is not null and p_folder_id is distinct from s.folder_id and exists(select 1 from toolbox_private.trip_plans where unit_id=p_unit_id and (doc_id is not null or lease_id is not null)) then raise exception 'Existing documents use the current folder';end if;
 h:=s.token_hash;
 if p_rotate then token:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');h:=sha256(convert_to(token,'UTF8'));end if;
 if p_enabled and h is null then raise exception 'Generate a connection key first';end if;
 insert into toolbox_private.trip_drive_settings(unit_id,template_id,folder_id,enabled,token_hash,heartbeat)
 values(p_unit_id,p_template_id,p_folder_id,p_enabled,h,null)
 on conflict(unit_id) do update set template_id=excluded.template_id,folder_id=excluded.folder_id,enabled=excluded.enabled,token_hash=excluded.token_hash,
 heartbeat=case when p_rotate or not p_enabled then null else toolbox_private.trip_drive_settings.heartbeat end,version=toolbox_private.trip_drive_settings.version+1;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'trip_drive.settings_saved','trip_drive_settings',p_unit_id);
 result:=public.get_toolbox_trip_drive_settings(p_unit_id);
 return result||jsonb_build_object('connection_key',token);
end;
$$;

-- The script is paired with a narrow revocable key, never a service-role or DB key.
create function toolbox_private.trip_drive_unit(p_token text)
returns uuid language sql stable security definer set search_path='' as $$
 select s.unit_id from toolbox_private.trip_drive_settings s join public.units u on u.id=s.unit_id and u.slug='troop-120'
 where s.enabled and s.folder_id is not null and s.token_hash is not null and p_token ~ '^[a-f0-9]{64}$'
 and s.token_hash=sha256(convert_to(p_token,'UTF8'));
$$;
revoke all on function toolbox_private.trip_drive_unit(text) from public,anon,authenticated,service_role;

create function public.claim_toolbox_trip_drive_job(p_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid; s toolbox_private.trip_drive_settings%rowtype; p toolbox_private.trip_plans%rowtype; lease uuid:=gen_random_uuid();
begin
 u:=toolbox_private.trip_drive_unit(p_token);
 if u is null then raise exception 'Drive connection unavailable';end if;
 select * into s from toolbox_private.trip_drive_settings where unit_id=u for update;
 if toolbox_private.trip_drive_unit(p_token) is distinct from u then raise exception 'Drive connection unavailable';end if;
 update toolbox_private.trip_drive_settings set heartbeat=clock_timestamp() where unit_id=u;
 select * into p from toolbox_private.trip_plans where unit_id=u and version>synced_version
 and updated_at<clock_timestamp()-interval '5 seconds' and (lease_until is null or lease_until<clock_timestamp())
 and (sync_attempt_at is null or sync_attempt_at<clock_timestamp()-interval '4 minutes')
 order by sync_attempt_at nulls first,updated_at,id limit 1 for update skip locked;
 if not found then return null;end if;
 update toolbox_private.trip_plans set lease_id=lease,lease_until=clock_timestamp()+interval '5 minutes',lease_version=p.version,sync_attempt_at=clock_timestamp() where id=p.id;
 return jsonb_build_object('id',p.id,'lease_id',lease,'version',p.version,'title',p.title,'start_date',p.start_date,'end_date',p.end_date,'status',p.status,
 'general',p.general,'adult_details',p.adult_details,'document_id',p.doc_id,'template_id',s.template_id,'folder_id',s.folder_id);
end;
$$;
create function public.finish_toolbox_trip_drive_job(p_token text,p_id uuid,p_lease uuid,p_version integer,p_document_id text,p_success boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare u uuid; p toolbox_private.trip_plans%rowtype; s toolbox_private.trip_drive_settings%rowtype;
begin
 u:=toolbox_private.trip_drive_unit(p_token);
 if u is null then raise exception 'Drive connection unavailable';end if;
 select * into s from toolbox_private.trip_drive_settings where unit_id=u for update;
 if toolbox_private.trip_drive_unit(p_token) is distinct from u then raise exception 'Drive connection unavailable';end if;
 select * into p from toolbox_private.trip_plans where unit_id=u and id=p_id for update;
 if not found or p.lease_id is distinct from p_lease or p.lease_version is distinct from p_version or p.lease_until<clock_timestamp() or p_success is null then return false;end if;
 if p_success and (p_document_id is null or p_document_id !~ '^[A-Za-z0-9_-]{10,150}$' or p_document_id=s.template_id or (p.doc_id is not null and p.doc_id<>p_document_id)) then return false;end if;
 update toolbox_private.trip_plans set doc_id=case when p_success then p_document_id else doc_id end,
 synced_version=case when p_success then greatest(synced_version,p_version) else synced_version end,sync_error=not p_success,lease_id=null,lease_until=null,lease_version=null
 where unit_id=u and id=p_id;
 return true;
end;
$$;
revoke all on function public.get_toolbox_trip_access(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_trip_access(uuid) to authenticated;
revoke all on function public.list_toolbox_trip_plans(uuid) from public,anon,authenticated,service_role;
grant execute on function public.list_toolbox_trip_plans(uuid) to authenticated;
revoke all on function public.get_toolbox_trip_plan(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_trip_plan(uuid,uuid) to authenticated;
revoke all on function public.save_toolbox_trip_plan(uuid,uuid,integer,text,date,date,text,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_trip_plan(uuid,uuid,integer,text,date,date,text,jsonb,jsonb) to authenticated;
revoke all on function public.get_toolbox_trip_drive_settings(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_trip_drive_settings(uuid) to authenticated;
revoke all on function public.save_toolbox_trip_drive_settings(uuid,integer,text,text,boolean,boolean) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_trip_drive_settings(uuid,integer,text,text,boolean,boolean) to authenticated;
revoke all on function public.claim_toolbox_trip_drive_job(text) from public,anon,authenticated,service_role;
grant execute on function public.claim_toolbox_trip_drive_job(text) to anon;
revoke all on function public.finish_toolbox_trip_drive_job(text,uuid,uuid,integer,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.finish_toolbox_trip_drive_job(text,uuid,uuid,integer,text,boolean) to anon;
