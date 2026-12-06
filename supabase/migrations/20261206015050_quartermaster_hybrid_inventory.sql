-- 153: Hybrid inventory, scoped to a unit. Legacy records and audit history are retained.
-- Starter suggestions are NOT counted as owned equipment until explicitly verified.
create table toolbox_private.qm_categories (
 unit_id uuid not null references public.units(id) on delete restrict,
 id uuid not null default gen_random_uuid(), name text not null check(length(btrim(name)) between 1 and 80),
 prefix text not null check(prefix ~ '^[A-Z][A-Z0-9]{0,19}$'), sort_order integer not null default 0,
 archived boolean not null default false, primary key(unit_id,id)
);
create unique index qm_categories_name_idx on toolbox_private.qm_categories(unit_id,lower(name));
create table toolbox_private.qm_groups (
 unit_id uuid not null references public.units(id) on delete restrict, id uuid not null default gen_random_uuid(),
 category_id uuid not null, name text not null check(length(btrim(name)) between 1 and 120),
 brand text not null default '', model text not null default '', description text not null default '', notes text not null default '',
 version integer not null default 1, primary key(unit_id,id),
 foreign key(unit_id,category_id) references toolbox_private.qm_categories(unit_id,id) on delete restrict,
 check(length(brand)<=120 and length(model)<=120 and length(description)<=4000 and length(notes)<=4000)
);
create table toolbox_private.qm_asset_counters (
 unit_id uuid not null references public.units(id) on delete restrict, prefix text not null,
 last_number bigint not null check(last_number>0), primary key(unit_id,prefix)
);
create table toolbox_private.qm_assets (
 unit_id uuid not null references public.units(id) on delete restrict, id uuid not null default gen_random_uuid(),
 group_id uuid not null, asset_id text not null check(length(btrim(asset_id)) between 1 and 50),
 status text not null check(status in ('available','checked-out','needs-repair','missing','retired')),
 condition text not null check(condition in ('excellent','good','fair','poor','broken')),
 patrol_id uuid, patrol_name text not null default 'Troop', purchase_date date,
 replacement_value numeric(12,2) check(replacement_value>=0), missing_parts text not null default '',
 notes text not null default '', last_checkout_at timestamptz, last_inspection_at timestamptz, last_maintenance_at timestamptz,
 legacy_id uuid references toolbox_private.quartermaster_items(id) on delete restrict,
 version integer not null default 1 check(version>0),
 primary key(unit_id,id), unique(legacy_id),
 foreign key(unit_id,group_id) references toolbox_private.qm_groups(unit_id,id) on delete restrict,
 check(status not in ('available','checked-out') or condition<>'broken'),
 check(length(missing_parts)<=4000 and length(notes)<=4000)
);
create unique index qm_assets_code_idx on toolbox_private.qm_assets(unit_id,lower(asset_id));
create index qm_assets_group_idx on toolbox_private.qm_assets(unit_id,group_id,status);
create table toolbox_private.qm_checkouts (
 unit_id uuid not null, id uuid not null default gen_random_uuid(), asset_uuid uuid not null,
 recipient_type text not null check(recipient_type in ('patrol','scout','leader','event','legacy')),
 recipient_id text, recipient_name text not null, event_key text, event_title text,
 checkout_at timestamptz not null, expected_return date, checkout_condition text not null,
 checkout_note text not null default '', checkout_by uuid,
 closed_at timestamptz, outcome text check(outcome in ('returned','missing')),
 return_condition text, return_note text, return_by uuid,
 primary key(unit_id,id), foreign key(unit_id,asset_uuid) references toolbox_private.qm_assets(unit_id,id) on delete restrict,
 check((closed_at is null)=(outcome is null)),
 check(expected_return is not null or recipient_type='legacy'),
 check(length(checkout_note)<=4000 and length(coalesce(return_note,''))<=4000)
);
create unique index qm_one_open_checkout on toolbox_private.qm_checkouts(unit_id,asset_uuid) where closed_at is null;
create table toolbox_private.qm_repairs (
 unit_id uuid not null, id uuid not null default gen_random_uuid(), asset_uuid uuid not null,
 issue text not null check(length(btrim(issue)) between 1 and 4000),
 reported_at timestamptz not null default clock_timestamp(), reported_by uuid,
 assigned_to uuid, assigned_name text, repair_notes text not null default '',
 cost numeric(12,2) check(cost>=0), completed_at timestamptz, completed_by uuid, condition_after text,
 outcome text check(outcome in ('repaired','missing','retired')),
 primary key(unit_id,id), foreign key(unit_id,asset_uuid) references toolbox_private.qm_assets(unit_id,id) on delete restrict,
 check((completed_at is null)=(outcome is null)),check(length(repair_notes)<=4000)
);
create unique index qm_one_open_repair on toolbox_private.qm_repairs(unit_id,asset_uuid) where completed_at is null;
create table toolbox_private.qm_history (
 unit_id uuid not null, id uuid not null default gen_random_uuid(), asset_uuid uuid not null,
 action text not null, actor_id uuid, actor_name text not null, occurred_at timestamptz not null default clock_timestamp(),
 before_state jsonb, after_state jsonb not null, details jsonb not null default '{}'::jsonb,
 primary key(unit_id,id), foreign key(unit_id,asset_uuid) references toolbox_private.qm_assets(unit_id,id) on delete restrict
);
create index qm_history_asset_idx on toolbox_private.qm_history(unit_id,asset_uuid,occurred_at desc,id);
create table toolbox_private.qm_suggestion_resolutions (
 unit_id uuid not null references public.units(id) on delete restrict, legacy_id uuid not null references toolbox_private.quartermaster_items(id) on delete restrict,
 resolution text not null check(resolution in ('verified','dismissed')), actor_id uuid not null, resolved_at timestamptz not null default clock_timestamp(),
 primary key(unit_id,legacy_id)
);
do $$
declare t text;
begin
 foreach t in array array['qm_categories','qm_groups','qm_asset_counters','qm_assets','qm_checkouts','qm_repairs','qm_history','qm_suggestion_resolutions'] loop
  execute format('alter table toolbox_private.%I enable row level security',t);
  execute format('revoke all on toolbox_private.%I from public,anon,authenticated,service_role',t);
 end loop;
end;$$;

-- Existing member-account links and roles are authoritative; do not trust UI role flags.
-- Adult equipment committee assignment is the explicit existing authorization.
create function toolbox_private.qm_access(p_unit_id uuid)
returns text language sql stable security definer set search_path='' as $$
 select coalesce((
  select case when m.member_type='adult' and ur.role_code='admin' then 'admin'
   when m.member_type='adult' and ur.role_code='leader' and exists(
    select 1 from public.toolbox_adult_positions ap where ap.unit_id=m.unit_id and ap.member_id=m.id and 'equipment'=any(ap.committee_positions)
   ) then 'manager'
   when m.member_type='youth' and ur.role_code='scout' and exists(
    select 1 from public.toolbox_scout_responsibilities sr where sr.unit_id=m.unit_id and sr.member_id=m.id
     and 'quartermaster'=any(array_prepend(sr.position_code,sr.extra_position_codes))
   ) then 'manager'
   when m.member_type='adult' and ur.role_code='leader' then 'reader'
   else 'none' end as access
  from public.member_accounts ma join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id and m.active
  join public.user_roles ur on ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id
  where ma.unit_id=p_unit_id and ma.profile_id=auth.uid()
  order by case when m.member_type='adult' and ur.role_code='admin' then 1
    when m.member_type='adult' and ur.role_code='leader' and exists(select 1 from public.toolbox_adult_positions ap where ap.unit_id=m.unit_id and ap.member_id=m.id and 'equipment'=any(ap.committee_positions)) then 2
    when m.member_type='youth' and ur.role_code='scout' then 3 when m.member_type='adult' and ur.role_code='leader' then 4 else 5 end
  limit 1
 ),'none');
$$;
create function toolbox_private.qm_lock(p_unit_id uuid,p_admin boolean default false)
returns void language plpgsql security definer set search_path='' as $$
begin
 if toolbox_private.qm_access(p_unit_id) not in ('admin','manager') then raise exception 'Quartermaster management access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or toolbox_private.qm_access(p_unit_id) not in ('admin','manager') then raise exception 'Quartermaster management access required';end if;
 if p_admin and toolbox_private.qm_access(p_unit_id)<>'admin' then raise exception 'Quartermaster administrator required';end if;
end;$$;
create function toolbox_private.qm_seed_categories(p_unit_id uuid)
returns void language sql security definer set search_path='' as $$
 insert into toolbox_private.qm_categories(unit_id,name,prefix,sort_order)
 select p_unit_id,v.name,v.prefix,v.pos from (values
 ('Tents','TENT',10),('Lanterns','LANTERN',20),('Stoves','STOVE',30),('Chuck Boxes','CHUCK',40),
 ('Cooking Equipment','COOK',50),('Water Equipment','WATER',60),('Dining Flies & Canopies','SHELTER',70),('Coolers','COOLER',80),
 ('Tools','TOOL',90),('Rope & Pioneering','ROPE',100),('First Aid','AID',110),('Flags & Ceremony Equipment','FLAG',120),
 ('Trailer Equipment','TRAILER',130),('Miscellaneous','GEAR',140)) v(name,prefix,pos)
 where not exists(select 1 from toolbox_private.qm_categories c where c.unit_id=p_unit_id);
$$;
create function toolbox_private.qm_seed_unit()
returns trigger language plpgsql security definer set search_path='' as $$
begin perform toolbox_private.qm_seed_categories(new.id);return new;end;$$;
create trigger qm_seed_unit_categories after insert on public.units for each row execute function toolbox_private.qm_seed_unit();
select toolbox_private.qm_seed_categories(id) from public.units;

-- Unit lock is acquired by all live mutations; counter never decreases, and retired IDs remain reserved.
create function toolbox_private.qm_next_asset_id(p_unit_id uuid,p_prefix text)
returns text language plpgsql security definer set search_path='' as $$
declare n bigint; code text;
begin
 loop
  insert into toolbox_private.qm_asset_counters(unit_id,prefix,last_number) values(p_unit_id,p_prefix,1)
  on conflict(unit_id,prefix) do update set last_number=qm_asset_counters.last_number+1 returning last_number into n;
  code:=p_prefix||'-'||lpad(n::text,greatest(3,length(n::text)),'0');
  exit when not exists(select 1 from toolbox_private.qm_assets where unit_id=p_unit_id and lower(asset_id)=lower(code))
   and not exists(select 1 from toolbox_private.quartermaster_items where unit_id=p_unit_id and lower(asset_tag)=lower(code));
 end loop;
 return code;
end;$$;

-- Preserve verified legacy UUIDs and explicit tags; old suggested inventory remains in the legacy table.
-- No physical condition or due date is invented. Repair/unusable map conservatively to needs-repair/broken.
do $$
declare l toolbox_private.quartermaster_items%rowtype; cat toolbox_private.qm_categories%rowtype; gid uuid; c text; s text; code text;
begin
 for l in select * from toolbox_private.quartermaster_items where condition<>'unverified' order by unit_id,category,name,id loop
  c:=case
   when lower(l.name) like '%tent%' and lower(l.name) not like '%stake%' then 'Tents'
   when lower(l.name) like '%lantern%' then 'Lanterns'
   when lower(l.name) like '%stove%' then 'Stoves'
   when lower(l.name) like '%cooler%' then 'Coolers'
   when lower(l.name) like '%dining fly%' or lower(l.name) like '%canopy%' then 'Dining Flies & Canopies'
   when lower(l.category) in ('tents','tents & shelter') then 'Tents'
   when lower(l.category) in ('chuck boxes') then 'Chuck Boxes'
   when lower(l.category) in ('cooking','cooking equipment') then 'Cooking Equipment'
   when lower(l.category) in ('water & cleanup','water equipment') then 'Water Equipment'
   when lower(l.category)='lighting' then 'Lanterns'
   when lower(l.category)='tools' then 'Tools'
   when lower(l.category)='safety' then 'First Aid'
   when lower(l.category)='storage & transport' then 'Trailer Equipment'
   else 'Miscellaneous' end;
  select * into strict cat from toolbox_private.qm_categories where unit_id=l.unit_id and name=c;
  select id into gid from toolbox_private.qm_groups where unit_id=l.unit_id and category_id=cat.id and lower(name)=lower(btrim(l.name)) and brand='' and model='' limit 1;
  if gid is null then insert into toolbox_private.qm_groups(unit_id,category_id,name) values(l.unit_id,cat.id,l.name) returning id into gid;end if;
  code:=case when btrim(l.asset_tag)<>'' then l.asset_tag else toolbox_private.qm_next_asset_id(l.unit_id,cat.prefix) end;
  s:=case when not l.active then 'retired' when l.status='missing' then 'missing' when l.status='checked-out' then 'checked-out' when l.condition in ('repair','unusable') then 'needs-repair' else 'available' end;
  c:=case when l.condition='unusable' and s<>'checked-out' then 'broken' when l.condition in ('repair','unusable') then 'poor' else l.condition end;
  insert into toolbox_private.qm_assets(unit_id,id,group_id,asset_id,status,condition,legacy_id,last_checkout_at)
   values(l.unit_id,l.id,gid,code,s,c,l.id,coalesce(l.checked_out_at,(select max(h.occurred_at) from toolbox_private.quartermaster_history h where h.unit_id=l.unit_id and h.item_id=l.id and h.action='checkout')));
  if s='checked-out' then
   insert into toolbox_private.qm_checkouts(unit_id,asset_uuid,recipient_type,recipient_name,checkout_at,checkout_condition)
   values(l.unit_id,l.id,'legacy',l.assigned_to,l.checked_out_at,c);
  elsif s='needs-repair' then
   insert into toolbox_private.qm_repairs(unit_id,asset_uuid,issue,reported_at)
   values(l.unit_id,l.id,'Legacy equipment requires condition and repair review',l.updated_at);
  end if;
 end loop;
end;$$;

create function toolbox_private.qm_log(p_unit_id uuid,p_asset uuid,p_action text,p_before jsonb,p_after jsonb,p_details jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare actor text; group_snapshot jsonb;
begin
 select m.display_name into actor from public.member_accounts ma join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id and m.active
 where ma.unit_id=p_unit_id and ma.profile_id=auth.uid() limit 1;
 select jsonb_build_object('group_name',g.name,'category_id',c.id,'category_name',c.name) into group_snapshot
 from toolbox_private.qm_assets a join toolbox_private.qm_groups g on g.unit_id=a.unit_id and g.id=a.group_id join toolbox_private.qm_categories c on c.unit_id=g.unit_id and c.id=g.category_id
 where a.unit_id=p_unit_id and a.id=p_asset;
 insert into toolbox_private.qm_history(unit_id,asset_uuid,action,actor_id,actor_name,before_state,after_state,details)
 values(p_unit_id,p_asset,p_action,auth.uid(),coalesce(actor,'Account'),p_before,p_after,p_details||coalesce(group_snapshot,'{}'::jsonb));
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'quartermaster.'||replace(p_action,'-','_'),'quartermaster_item',p_asset);
end;$$;

create function public.get_toolbox_quartermaster_v2(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare access text:=toolbox_private.qm_access(p_unit_id); manager boolean;
begin
 if access='none' then raise exception 'Quartermaster access required';end if;
 manager:=access in ('admin','manager');
 return jsonb_build_object('access',access,'unit', (select name from public.units where id=p_unit_id),
  'categories',coalesce((select jsonb_agg(to_jsonb(c)-'unit_id' order by sort_order,name) from toolbox_private.qm_categories c where c.unit_id=p_unit_id),'[]'::jsonb),
  'groups',coalesce((select jsonb_agg(to_jsonb(g)-'unit_id' order by name,id) from toolbox_private.qm_groups g where g.unit_id=p_unit_id),'[]'::jsonb),
  'assets',coalesce((select jsonb_agg((to_jsonb(a)-'unit_id')||jsonb_build_object('checkout',case when x.id is null then null else case when manager then to_jsonb(x)-'unit_id' else jsonb_build_object('recipient_name',x.recipient_name,'recipient_type',x.recipient_type,'recipient_id',x.recipient_id,'event_key',x.event_key,'event_title',x.event_title,'checkout_at',x.checkout_at,'expected_return',x.expected_return) end end,'repair',case when rp.id is null then null else case when manager then (to_jsonb(rp)-'unit_id')||jsonb_build_object('reported_by_name',(select display_name from public.profiles where id=rp.reported_by)) else jsonb_build_object('issue',rp.issue,'reported_at',rp.reported_at) end end) order by a.asset_id)
    from toolbox_private.qm_assets a left join toolbox_private.qm_checkouts x on x.unit_id=a.unit_id and x.asset_uuid=a.id and x.closed_at is null
    left join toolbox_private.qm_repairs rp on rp.unit_id=a.unit_id and rp.asset_uuid=a.id and rp.completed_at is null where a.unit_id=p_unit_id),'[]'::jsonb),
  'patrols',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name) order by p.name) from public.patrols p where p.unit_id=p_unit_id and p.active),'[]'::jsonb),
  'members',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'name',m.display_name,'type',m.member_type) order by m.display_name) from public.members m where manager and m.unit_id=p_unit_id and m.active and (m.member_type='youth' or exists(select 1 from public.member_accounts ma join public.user_roles ur on ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id and ur.role_code in ('leader','admin') where ma.unit_id=m.unit_id and ma.member_id=m.id))),'[]'::jsonb),
  'events',coalesce((select jsonb_agg(jsonb_build_object('key',e.event_key,'title',e.title,'starts_at',e.starts_at) order by e.starts_at) from toolbox_private.rsvp_groups(p_unit_id) e where manager),'[]'::jsonb),
  'history_events',coalesce((select jsonb_agg(to_jsonb(ev) order by ev.title) from (select distinct event_key as key,event_title as title from toolbox_private.qm_checkouts where unit_id=p_unit_id and event_key is not null and manager) ev),'[]'::jsonb),
  'suggestions',coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'name',l.name,'category',l.category) order by l.name)
    from toolbox_private.quartermaster_items l where manager and l.unit_id=p_unit_id and l.active and l.condition='unverified'
     and not exists(select 1 from toolbox_private.qm_suggestion_resolutions q where q.unit_id=l.unit_id and q.legacy_id=l.id)),'[]'::jsonb));
end;$$;

create function public.save_toolbox_qm_category(p_unit_id uuid,p_id uuid,p_name text,p_sort integer,p_archived boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform toolbox_private.qm_lock(p_unit_id,true);
 if p_name is null or length(btrim(p_name)) not between 1 and 80 or p_sort is null or p_archived is null then raise exception 'Invalid category';end if;
 if p_id is null then
  insert into toolbox_private.qm_categories(unit_id,name,prefix,sort_order,archived)
  values(p_unit_id,btrim(p_name),coalesce(nullif(left(regexp_replace(upper(p_name),'[^A-Z]','','g'),20),''),'GEAR'),p_sort,p_archived);
 else
  update toolbox_private.qm_categories set name=btrim(p_name),sort_order=p_sort,archived=p_archived where unit_id=p_unit_id and id=p_id;
  if not found then raise exception 'Category not found';end if;
 end if;
end;$$;

create function public.save_toolbox_qm_group(p_unit_id uuid,p_group uuid,p_version integer,p_fields jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare g uuid; cat uuid:=(p_fields->>'category_id')::uuid; old toolbox_private.qm_groups%rowtype; updated toolbox_private.qm_groups%rowtype; a toolbox_private.qm_assets%rowtype;
begin
 perform toolbox_private.qm_lock(p_unit_id);
 if not exists(select 1 from toolbox_private.qm_categories where unit_id=p_unit_id and id=cat and (not archived or exists(select 1 from toolbox_private.qm_groups where unit_id=p_unit_id and id=p_group and category_id=cat))) then raise exception 'Select an active category';end if;
 if p_group is null then
  insert into toolbox_private.qm_groups(unit_id,category_id,name,brand,model,description,notes)
  values(p_unit_id,cat,btrim(p_fields->>'name'),coalesce(p_fields->>'brand',''),coalesce(p_fields->>'model',''),coalesce(p_fields->>'description',''),coalesce(p_fields->>'notes','')) returning id into g;
 else
  select * into old from toolbox_private.qm_groups where unit_id=p_unit_id and id=p_group and version=p_version;
  if not found then raise exception 'Equipment group changed; refresh';end if;
  update toolbox_private.qm_groups set category_id=cat,name=btrim(p_fields->>'name'),brand=coalesce(p_fields->>'brand',''),model=coalesce(p_fields->>'model',''),description=coalesce(p_fields->>'description',''),notes=coalesce(p_fields->>'notes',''),version=version+1
  where unit_id=p_unit_id and id=p_group and version=p_version returning id into g;
  if not found then raise exception 'Equipment group changed; refresh';end if;
  select * into updated from toolbox_private.qm_groups where unit_id=p_unit_id and id=g;
  for a in select * from toolbox_private.qm_assets where unit_id=p_unit_id and group_id=g loop
   perform toolbox_private.qm_log(p_unit_id,a.id,'group-edit',to_jsonb(a),to_jsonb(a),jsonb_build_object('before_group',to_jsonb(old),'after_group',to_jsonb(updated)));
  end loop;
 end if;
 return g;
end;$$;

-- Batch create: all items, the optional group and suggestion resolution commit together.
create function public.add_toolbox_qm_assets(p_unit_id uuid,p_group uuid,p_group_fields jsonb,p_quantity integer,p_fields jsonb,p_suggestion uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare g uuid:=p_group; prefix text; pat uuid:=nullif(p_fields->>'patrol_id','')::uuid; patname text:='Troop'; c text:=p_fields->>'condition'; a toolbox_private.qm_assets%rowtype; n integer; result jsonb:='[]'::jsonb;
begin
 perform toolbox_private.qm_lock(p_unit_id);
 if p_quantity is null or p_quantity not between 1 and 200 or (select count(*) from toolbox_private.qm_assets where unit_id=p_unit_id)+p_quantity>2000 then raise exception 'Invalid quantity or inventory capacity reached';end if;
 if c is null or c not in ('excellent','good','fair','poor','broken') then raise exception 'Select condition';end if;
 if p_suggestion is not null then
  if not exists(select 1 from toolbox_private.quartermaster_items l where l.unit_id=p_unit_id and l.id=p_suggestion and l.active and l.condition='unverified')
   or exists(select 1 from toolbox_private.qm_suggestion_resolutions where unit_id=p_unit_id and legacy_id=p_suggestion) then raise exception 'Suggestion already resolved or unavailable';end if;
 end if;
 if g is null then g:=public.save_toolbox_qm_group(p_unit_id,null,0,p_group_fields);end if;
 select cat.prefix into prefix from toolbox_private.qm_groups gr join toolbox_private.qm_categories cat on cat.unit_id=gr.unit_id and cat.id=gr.category_id
 where gr.unit_id=p_unit_id and gr.id=g and not cat.archived;
 if not found then raise exception 'Select an active equipment group';end if;
 if pat is not null then select name into patname from public.patrols where unit_id=p_unit_id and id=pat and active;if not found then raise exception 'Select an active patrol';end if;end if;
 for n in 1..p_quantity loop
  insert into toolbox_private.qm_assets(unit_id,group_id,asset_id,status,condition,patrol_id,patrol_name,purchase_date,replacement_value,notes,missing_parts,last_inspection_at,legacy_id)
  values(p_unit_id,g,case when n=1 and p_suggestion is not null then coalesce((select nullif(btrim(asset_tag),'') from toolbox_private.quartermaster_items where unit_id=p_unit_id and id=p_suggestion),toolbox_private.qm_next_asset_id(p_unit_id,prefix)) else toolbox_private.qm_next_asset_id(p_unit_id,prefix) end,case when c='broken' then 'needs-repair' else 'available' end,c,pat,patname,
   nullif(p_fields->>'purchase_date','')::date,nullif(p_fields->>'replacement_value','')::numeric,coalesce(p_fields->>'notes',''),coalesce(p_fields->>'missing_parts',''),case when p_suggestion is not null then clock_timestamp() end,case when n=1 then p_suggestion end)
  returning * into a;
  if c='broken' then insert into toolbox_private.qm_repairs(unit_id,asset_uuid,issue,reported_by) values(p_unit_id,a.id,'Broken condition recorded when added',auth.uid());end if;
  perform toolbox_private.qm_log(p_unit_id,a.id,'added',null,to_jsonb(a),jsonb_build_object('suggestion_id',p_suggestion));
  result:=result||jsonb_build_array(to_jsonb(a));
 end loop;
 if p_suggestion is not null then insert into toolbox_private.qm_suggestion_resolutions(unit_id,legacy_id,resolution,actor_id) values(p_unit_id,p_suggestion,'verified',auth.uid());end if;
 return result;
end;$$;
create function public.dismiss_toolbox_qm_suggestion(p_unit_id uuid,p_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform toolbox_private.qm_lock(p_unit_id);
 if not exists(select 1 from toolbox_private.quartermaster_items where unit_id=p_unit_id and id=p_id and active and condition='unverified') then raise exception 'Suggestion unavailable';end if;
 insert into toolbox_private.qm_suggestion_resolutions(unit_id,legacy_id,resolution,actor_id) values(p_unit_id,p_id,'dismissed',auth.uid());
end;$$;

-- Atomic, version-checked batch transaction. Each item can carry its own reviewed condition and notes.
create function public.transact_toolbox_qm_assets(p_unit_id uuid,p_action text,p_items jsonb,p_fields jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare item jsonb; a toolbox_private.qm_assets%rowtype; old toolbox_private.qm_assets%rowtype; x toolbox_private.qm_checkouts%rowtype;
 rep toolbox_private.qm_repairs%rowtype; details jsonb; c text; s text; note text; parts text; issue text; kind text; recipient text; act text; recipient_name text;
 ev text; evtitle text; checkout_time timestamptz; return_time timestamptz; due date; pat uuid; patname text; assignee uuid; assignee_name text; result jsonb:='[]'::jsonb;
begin
 perform toolbox_private.qm_lock(p_unit_id,p_action='retire');
 if jsonb_typeof(p_fields) is distinct from 'object' or p_action is null or p_action not in ('checkout','return','missing','found','repair','complete-repair','inspect','edit','retire')
  or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 200 then raise exception 'Invalid transaction';end if;
 if (select count(distinct value->>'id') from jsonb_array_elements(p_items))<>jsonb_array_length(p_items) then raise exception 'Duplicate or missing asset';end if;
 if p_action='checkout' then
  kind:=p_fields->>'recipient_type';recipient:=p_fields->>'recipient_id';ev:=nullif(p_fields->>'event_key','');
  if kind='patrol' then select name into recipient_name from public.patrols where unit_id=p_unit_id and id=recipient::uuid and active;
  elsif kind in ('scout','leader') then select display_name into recipient_name from public.members where unit_id=p_unit_id and id=recipient::uuid and active and member_type=case kind when 'scout' then 'youth' else 'adult' end
   and (kind='scout' or exists(select 1 from public.member_accounts ma join public.user_roles ur on ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id and ur.role_code in ('leader','admin') where ma.unit_id=p_unit_id and ma.member_id=recipient::uuid));
  elsif kind='event' then ev:=nullif(recipient,'');
  else raise exception 'Select a valid checkout recipient';end if;
  if ev is not null then select title into evtitle from toolbox_private.rsvp_groups(p_unit_id) where event_key=ev;if not found then raise exception 'Select a valid event';end if;end if;
  if kind='event' then recipient_name:=evtitle;end if;
  if recipient_name is null then raise exception 'Select a valid checkout recipient';end if;
  checkout_time:=coalesce(nullif(p_fields->>'checkout_at','')::timestamptz,clock_timestamp());
  due:=nullif(p_fields->>'expected_return','')::date;
  if due is null or due<(checkout_time at time zone 'America/New_York')::date or checkout_time>clock_timestamp() then raise exception 'Invalid checkout or expected return date';end if;
 end if;
 for item in select value from jsonb_array_elements(p_items) order by value->>'id' loop
  select * into old from toolbox_private.qm_assets where unit_id=p_unit_id and id=(item->>'id')::uuid and version=(item->>'version')::integer for update;
  if not found then raise exception 'Equipment changed; refresh before saving';end if;
  if old.status='retired' then raise exception 'Retired equipment is read-only';end if;
  select * into x from toolbox_private.qm_checkouts where unit_id=p_unit_id and asset_uuid=old.id and closed_at is null;
  select * into rep from toolbox_private.qm_repairs where unit_id=p_unit_id and asset_uuid=old.id and completed_at is null;
  c:=coalesce(item->>'condition',p_fields->>'condition',old.condition);
  note:=coalesce(item->>'note',p_fields->>'note','');parts:=coalesce(item->>'missing_parts',p_fields->>'missing_parts',old.missing_parts);
  issue:=coalesce(nullif(item->>'issue',''),nullif(p_fields->>'issue',''),nullif(note,''),'Condition requires attention');
  if c not in ('excellent','good','fair','poor','broken') or length(note)>4000 or length(parts)>4000 or length(issue)>4000 then raise exception 'Invalid transaction fields';end if;
  act:=p_action;
  if p_action='inspect' then
   if item->>'decision'='missing' then act:='missing';
   elsif item->>'decision'='found' then act:='found';
   elsif item->>'decision'='repair' then act:='repair';
   elsif item->>'decision' is distinct from 'accounted' then raise exception 'Select an explicit inspection result';end if;
  end if;
  s:=old.status;details:=jsonb_build_object('note',note,'inspection',p_action='inspect');
  if act='checkout' then
   if s<>'available' or old.condition='broken' or c='broken' or x.id is not null or rep.id is not null then raise exception 'Equipment is not available for checkout';end if;
   insert into toolbox_private.qm_checkouts(unit_id,asset_uuid,recipient_type,recipient_id,recipient_name,event_key,event_title,checkout_at,expected_return,checkout_condition,checkout_note,checkout_by)
   values(p_unit_id,old.id,kind,recipient,recipient_name,ev,evtitle,checkout_time,due,c,note,auth.uid()) returning * into x;
   s:='checked-out'; details:=details||jsonb_build_object('checkout',to_jsonb(x));
  elsif act='return' then
   if s<>'checked-out' or x.id is null then raise exception 'Equipment is not checked out';end if;
   if not (item?'condition' or p_fields?'condition') then raise exception 'Reassess returned equipment condition';end if;
   return_time:=coalesce(nullif(p_fields->>'return_at','')::timestamptz,clock_timestamp());
   if return_time<x.checkout_at or return_time>clock_timestamp() then raise exception 'Invalid return date';end if;
   update toolbox_private.qm_checkouts set closed_at=return_time,outcome='returned',return_condition=c,return_note=note,return_by=auth.uid()
    where unit_id=p_unit_id and id=x.id returning * into x;
   s:=case when c='broken' or coalesce((item->>'needs_repair')::boolean,(p_fields->>'needs_repair')::boolean,false) then 'needs-repair' else 'available' end;
   details:=details||jsonb_build_object('checkout',to_jsonb(x));
  elsif act='missing' then
   if s='missing' then raise exception 'Equipment already missing';end if;
   if x.id is not null then update toolbox_private.qm_checkouts set closed_at=clock_timestamp(),outcome='missing',return_note=note,return_by=auth.uid() where unit_id=p_unit_id and id=x.id returning * into x;details:=details||jsonb_build_object('checkout',to_jsonb(x));end if;
   if rep.id is not null then update toolbox_private.qm_repairs set completed_at=clock_timestamp(),outcome='missing',completed_by=auth.uid() where unit_id=p_unit_id and id=rep.id returning * into rep;details:=details||jsonb_build_object('repair',to_jsonb(rep));end if;
   s:='missing';c:=old.condition;
  elsif act='found' then
   if s<>'missing' or not (item?'condition' or p_fields?'condition') then raise exception 'Reassess missing equipment condition';end if;
   s:=case when c='broken' or coalesce((item->>'needs_repair')::boolean,(p_fields->>'needs_repair')::boolean,false) then 'needs-repair' else 'available' end;
  elsif act='repair' then
   if s not in ('available','needs-repair') then raise exception 'Return or find equipment before repair';end if;
   s:='needs-repair';
   assignee:=nullif(p_fields->>'assigned_to','')::uuid;assignee_name:=null;
   if assignee is not null then select display_name into assignee_name from public.members where unit_id=p_unit_id and id=assignee and active;if not found then raise exception 'Select active repair assignee';end if;end if;
   if rep.id is not null and p_action<>'inspect' then
    update toolbox_private.qm_repairs set assigned_to=assignee,assigned_name=assignee_name,repair_notes=note,cost=coalesce(nullif(p_fields->>'cost','')::numeric,cost)
     where unit_id=p_unit_id and id=rep.id returning * into rep;
    details:=details||jsonb_build_object('repair',to_jsonb(rep));
   end if;
  elsif act='complete-repair' then
   if s<>'needs-repair' or rep.id is null or c='broken' or not (item?'condition' or p_fields?'condition') then raise exception 'Complete repair with functional condition';end if;
   update toolbox_private.qm_repairs set completed_at=clock_timestamp(),completed_by=auth.uid(),outcome='repaired',condition_after=c,repair_notes=note,cost=coalesce(nullif(p_fields->>'cost','')::numeric,cost)
    where unit_id=p_unit_id and id=rep.id returning * into rep;
   s:='available'; details:=details||jsonb_build_object('repair',to_jsonb(rep));
  elsif act='inspect' then
   if s='missing' then raise exception 'Use Mark Found to reassess missing equipment';end if;
   if s='checked-out' and (c='broken' or coalesce((item->>'needs_repair')::boolean,false)) then raise exception 'Return checked-out equipment before repair';end if;
   if s='available' and (c='broken' or coalesce((item->>'needs_repair')::boolean,false)) then s:='needs-repair';end if;
  elsif act='edit' then
   c:=old.condition;
   pat:=old.patrol_id;patname:=old.patrol_name;
   if p_fields?'patrol_id' then
    pat:=nullif(p_fields->>'patrol_id','')::uuid;patname:='Troop';
    if pat is not null then select name into patname from public.patrols where unit_id=p_unit_id and id=pat and active;if not found then raise exception 'Select active patrol';end if;end if;
   end if;
  elsif act='retire' then
   if s='checked-out' then raise exception 'Return equipment before retirement';end if;
   if rep.id is not null then update toolbox_private.qm_repairs set completed_at=clock_timestamp(),outcome='retired',completed_by=auth.uid() where unit_id=p_unit_id and id=rep.id returning * into rep;details:=details||jsonb_build_object('repair',to_jsonb(rep));end if;
   s:='retired';c:=old.condition;
  end if;
  if s='needs-repair' and rep.id is null then
   insert into toolbox_private.qm_repairs(unit_id,asset_uuid,issue,reported_by,assigned_to,assigned_name,repair_notes,cost)
   values(p_unit_id,old.id,issue,auth.uid(),case when act='repair' then assignee end,case when act='repair' then assignee_name end,note,case when act='repair' then nullif(p_fields->>'cost','')::numeric end) returning * into rep;
   details:=details||jsonb_build_object('repair',to_jsonb(rep));
  end if;
  update toolbox_private.qm_assets set status=s,condition=c,missing_parts=parts,
   patrol_id=case when p_action='edit' then pat else old.patrol_id end,
   patrol_name=case when p_action='edit' then patname else old.patrol_name end,
   purchase_date=case when p_action='edit' and p_fields?'purchase_date' then nullif(p_fields->>'purchase_date','')::date else old.purchase_date end,
   replacement_value=case when p_action='edit' and p_fields?'replacement_value' then nullif(p_fields->>'replacement_value','')::numeric else old.replacement_value end,
   notes=case when p_action='edit' and p_fields?'notes' then p_fields->>'notes' else old.notes end,
   last_checkout_at=case when p_action='checkout' then checkout_time else old.last_checkout_at end,
   last_inspection_at=case when p_action in ('inspect','found') then clock_timestamp() else old.last_inspection_at end,
   last_maintenance_at=case when p_action='complete-repair' then clock_timestamp() else old.last_maintenance_at end,version=version+1
   where unit_id=p_unit_id and id=old.id returning * into a;
  if x.id is not null then details:=details||jsonb_build_object('checkout',to_jsonb(x));end if;
  perform toolbox_private.qm_log(p_unit_id,a.id,case when p_action='inspect' and act<>'inspect' then 'inspect-'||act else p_action end,to_jsonb(old),to_jsonb(a),details);
  result:=result||jsonb_build_array(to_jsonb(a));
 end loop;
 return result;
end;$$;

-- Legacy history is kept in place and sanitized at the read boundary.
create function public.get_toolbox_qm_history(p_unit_id uuid,p_asset uuid default null,p_offset integer default 0,p_filters jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if toolbox_private.qm_access(p_unit_id) not in ('manager','admin') then raise exception 'Quartermaster management access required';end if;
 if p_offset is null or p_offset<0 then raise exception 'Invalid history page';end if;
 return coalesce((select jsonb_agg(to_jsonb(h) order by occurred_at desc,id) from (
  select * from (
   select h.id,h.asset_uuid,h.action,h.actor_id,h.actor_name,h.occurred_at,h.before_state,h.after_state,h.details
   from toolbox_private.qm_history h where h.unit_id=p_unit_id and (p_asset is null or h.asset_uuid=p_asset)
   union all
   select h.id,a.id,h.action,null::uuid,h.actor_name,h.occurred_at,h.before_state-'storage_location',h.after_state-'storage_location',jsonb_build_object('note',h.note,'legacy',true)
   from toolbox_private.quartermaster_history h join toolbox_private.qm_assets a on a.unit_id=h.unit_id and a.legacy_id=h.item_id
   where h.unit_id=p_unit_id and (p_asset is null or a.id=p_asset)
  ) all_history
  where (coalesce(p_filters->>'action','')='' or action=p_filters->>'action')
   and (coalesce(p_filters->>'from','')='' or (occurred_at at time zone 'America/New_York')::date >= (p_filters->>'from')::date)
   and (coalesce(p_filters->>'to','')='' or (occurred_at at time zone 'America/New_York')::date <= (p_filters->>'to')::date)
   and (coalesce(p_filters->>'category','')='' or coalesce(details->>'category_id',(
    select g.category_id::text from toolbox_private.qm_assets a join toolbox_private.qm_groups g on g.unit_id=a.unit_id and g.id=a.group_id where a.unit_id=p_unit_id and a.id=all_history.asset_uuid))=p_filters->>'category')
   and (coalesce(p_filters->>'patrol','')='' or before_state->>'patrol_id'=p_filters->>'patrol' or after_state->>'patrol_id'=p_filters->>'patrol'
    or (p_filters->>'patrol'='troop' and ((before_state is not null and before_state->>'patrol_id' is null) or after_state->>'patrol_id' is null)))
   and (coalesce(p_filters->>'event','')='' or details->'checkout'->>'event_key'=p_filters->>'event')
   order by occurred_at desc,id offset p_offset limit 200
 ) h),'[]'::jsonb);
end;$$;

-- Prevent legacy cached clients from bypassing the new authorization and state machine.
-- Keep legacy tables and all records intact. Legacy read RPCs are also disabled on the new release.
revoke execute on function public.get_toolbox_quartermaster(uuid,boolean),public.save_toolbox_quartermaster_item(uuid,uuid,text,text,text,text,text,boolean,integer),public.update_toolbox_quartermaster_item(uuid,uuid,text,uuid,text,text,integer),public.get_toolbox_quartermaster_history(uuid,uuid) from authenticated;
revoke all on function toolbox_private.qm_access(uuid),toolbox_private.qm_lock(uuid,boolean),toolbox_private.qm_seed_categories(uuid),toolbox_private.qm_seed_unit(),toolbox_private.qm_next_asset_id(uuid,text),toolbox_private.qm_log(uuid,uuid,text,jsonb,jsonb,jsonb) from public,anon,authenticated,service_role;
revoke all on function public.get_toolbox_quartermaster_v2(uuid),public.save_toolbox_qm_category(uuid,uuid,text,integer,boolean),public.save_toolbox_qm_group(uuid,uuid,integer,jsonb),public.add_toolbox_qm_assets(uuid,uuid,jsonb,integer,jsonb,uuid),public.dismiss_toolbox_qm_suggestion(uuid,uuid),public.transact_toolbox_qm_assets(uuid,text,jsonb,jsonb),public.get_toolbox_qm_history(uuid,uuid,integer,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_quartermaster_v2(uuid),public.save_toolbox_qm_category(uuid,uuid,text,integer,boolean),public.save_toolbox_qm_group(uuid,uuid,integer,jsonb),public.add_toolbox_qm_assets(uuid,uuid,jsonb,integer,jsonb,uuid),public.dismiss_toolbox_qm_suggestion(uuid,uuid),public.transact_toolbox_qm_assets(uuid,text,jsonb,jsonb),public.get_toolbox_qm_history(uuid,uuid,integer,jsonb) to authenticated;
