-- 085: Simple unit-scoped equipment inventory. One record per item or kit.
-- Catalog changes: adult admins and assigned Quartermaster. Transactions: leaders, SPL, ASPL, Quartermaster.
create table toolbox_private.quartermaster_items(
 id uuid primary key default gen_random_uuid(),
 unit_id uuid not null references public.units(id) on delete restrict,
 name text not null check(char_length(btrim(name)) between 1 and 120),
 category text not null check(char_length(btrim(category)) between 1 and 80),
 asset_tag text not null default '' check(char_length(asset_tag)<=50),
 storage_location text not null default '' check(char_length(storage_location)<=120),
 condition text not null default 'good' check(condition in ('good','fair','repair','unusable')),
 status text not null default 'available' check(status in ('available','checked-out','missing')),
 assigned_to text not null default '' check(char_length(assigned_to)<=160),
 checked_out_at timestamptz,
 active boolean not null default true,
 version integer not null default 1 check(version>0),
 updated_at timestamptz not null default clock_timestamp(),
 check((status='checked-out' and assigned_to<>'' and checked_out_at is not null) or
       (status<>'checked-out' and assigned_to='' and checked_out_at is null)),
 check(active or status<>'checked-out')
);
create index quartermaster_items_unit_idx on toolbox_private.quartermaster_items(unit_id,active,category,name);
create unique index quartermaster_items_asset_tag_idx on toolbox_private.quartermaster_items(unit_id,lower(asset_tag)) where asset_tag<>'';
alter table toolbox_private.quartermaster_items enable row level security;
revoke all on toolbox_private.quartermaster_items from public,anon,authenticated,service_role;

create table toolbox_private.quartermaster_history(
 id uuid primary key default gen_random_uuid(),
 unit_id uuid not null references public.units(id) on delete restrict,
 item_id uuid not null references toolbox_private.quartermaster_items(id) on delete cascade,
 action text not null check(action in ('added','edited','archived','restored','checkout','checkin','condition','missing','found')),
 actor_name text not null,
 note text not null default '' check(char_length(note)<=1000),
 before_state jsonb,
 after_state jsonb not null,
 occurred_at timestamptz not null default clock_timestamp()
);
create index quartermaster_history_item_idx on toolbox_private.quartermaster_history(unit_id,item_id,occurred_at desc,id);
alter table toolbox_private.quartermaster_history enable row level security;
revoke all on toolbox_private.quartermaster_history from public,anon,authenticated,service_role;

create function toolbox_private.can_manage_quartermaster(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from toolbox_private.leadership_report_actor(p_unit_id) a
 join public.members m on m.id=a.member_id and m.unit_id=p_unit_id and m.active
 where (m.member_type='adult' and a.supervisor)
 or (m.member_type='youth' and exists(select 1 from public.toolbox_scout_responsibilities s
 where s.unit_id=p_unit_id and s.member_id=m.id
 and s.position_code in ('quartermaster','senior-patrol-leader','assistant-senior-patrol-leader'))));
$$;

-- Inventory-specific delegation; no general administrator privileges.
create function toolbox_private.can_administer_quartermaster(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from toolbox_private.leadership_report_actor(p_unit_id) a
  join public.members m on m.id=a.member_id and m.unit_id=p_unit_id and m.active
  where (m.member_type='adult' and coalesce(toolbox_private.has_staff_access(p_unit_id,true),false))
   or (m.member_type='youth' and exists(
    select 1 from public.toolbox_scout_responsibilities s
    where s.unit_id=p_unit_id and s.member_id=m.id and s.position_code='quartermaster'
   ))
 );
$$;

create function public.get_toolbox_quartermaster(p_unit_id uuid,p_admin boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_admin boolean; v_edit boolean; v_items jsonb; v_patrols jsonb;
begin
 if not coalesce(public.can_read_toolbox_plc_minutes(p_unit_id),false) then raise exception 'Quartermaster access required';end if;
 v_admin:=toolbox_private.can_administer_quartermaster(p_unit_id);
 if coalesce(p_admin,false) and not v_admin then raise exception 'Quartermaster administration access required';end if;
 v_edit:=toolbox_private.can_manage_quartermaster(p_unit_id);
 select coalesce(jsonb_agg(to_jsonb(i) order by lower(i.category),lower(i.name),i.asset_tag,i.id),'[]'::jsonb) into v_items
 from toolbox_private.quartermaster_items i where i.unit_id=p_unit_id and (i.active or coalesce(p_admin,false));
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name) order by lower(p.name),p.id),'[]'::jsonb) into v_patrols
 from public.patrols p where p.unit_id=p_unit_id and p.active and v_edit;
 return jsonb_build_object('can_edit',v_edit,'can_admin',v_admin,'items',v_items,'patrols',v_patrols);
end;$$;

create function public.save_toolbox_quartermaster_item(p_unit_id uuid,p_id uuid,p_name text,p_category text,p_asset_tag text,p_storage_location text,p_condition text,p_active boolean,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare old toolbox_private.quartermaster_items%rowtype; row_out toolbox_private.quartermaster_items%rowtype; v_actor text; v_action text;
begin
 if not toolbox_private.can_administer_quartermaster(p_unit_id)
 then raise exception 'Quartermaster administration access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.can_administer_quartermaster(p_unit_id)
 then raise exception 'Quartermaster administration access required';end if;
 if p_name is null or char_length(btrim(p_name)) not between 1 and 120
 or p_category is null or char_length(btrim(p_category)) not between 1 and 80
 or char_length(btrim(coalesce(p_asset_tag,'')))>50 or char_length(btrim(coalesce(p_storage_location,'')))>120
 or p_condition is null or p_condition not in ('good','fair','repair','unusable')
 or p_active is null or p_expected_version is null or p_expected_version<0 or p_expected_version>=2147483647
 then raise exception 'Invalid equipment fields';end if;
 select a.member_name into v_actor from toolbox_private.leadership_report_actor(p_unit_id) a limit 1;
 if p_id is null then
  if p_expected_version<>0 or not p_active then raise exception 'Invalid equipment fields';end if;
  if (select count(*) from toolbox_private.quartermaster_items i where i.unit_id=p_unit_id)>=2000 then raise exception 'Inventory capacity reached';end if;
  insert into toolbox_private.quartermaster_items(unit_id,name,category,asset_tag,storage_location,condition)
  values(p_unit_id,btrim(p_name),btrim(p_category),btrim(coalesce(p_asset_tag,'')),btrim(coalesce(p_storage_location,'')),p_condition) returning * into row_out;
  v_action:='added';
 else
  select * into old from toolbox_private.quartermaster_items where unit_id=p_unit_id and id=p_id and version=p_expected_version for update;
  if not found then raise exception 'Equipment changed; refresh before saving';end if;
  if not p_active and old.status='checked-out' then raise exception 'Check in equipment before archiving';end if;
  update toolbox_private.quartermaster_items set name=btrim(p_name),category=btrim(p_category),asset_tag=btrim(coalesce(p_asset_tag,'')),storage_location=btrim(coalesce(p_storage_location,'')),condition=p_condition,
   active=p_active,version=version+1,updated_at=clock_timestamp() where unit_id=p_unit_id and id=p_id returning * into row_out;
  v_action:=case when old.active and not p_active then 'archived' when not old.active and p_active then 'restored' else 'edited' end;
 end if;
 insert into toolbox_private.quartermaster_history(unit_id,item_id,action,actor_name,before_state,after_state)
 values(p_unit_id,row_out.id,v_action,coalesce(v_actor,'Administrator'),case when p_id is null then null else to_jsonb(old) end,to_jsonb(row_out));
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'quartermaster.'||v_action,'quartermaster_item',row_out.id);
 return to_jsonb(row_out);
exception when unique_violation then raise exception 'Equipment ID is already in use';
end;$$;

create function public.update_toolbox_quartermaster_item(p_unit_id uuid,p_id uuid,p_action text,p_patrol_id uuid,p_condition text,p_note text,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare old toolbox_private.quartermaster_items%rowtype; row_out toolbox_private.quartermaster_items%rowtype;
 v_actor text; v_status text; v_assigned text; v_checkout timestamptz;
begin
 if not toolbox_private.can_manage_quartermaster(p_unit_id) then raise exception 'Quartermaster management access required';end if;
 -- Serialize with membership changes without requiring general admin privileges.
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.can_manage_quartermaster(p_unit_id) then raise exception 'Quartermaster management access required';end if;
 if p_id is null or p_expected_version is null or p_expected_version<1 or p_expected_version>=2147483647
 or p_action is null or p_action not in ('checkout','checkin','condition','missing','found')
 or p_condition is null or p_condition not in ('good','fair','repair','unusable')
 or char_length(coalesce(p_note,''))>1000 or (p_action<>'checkout' and p_patrol_id is not null)
 then raise exception 'Invalid equipment action';end if;
 select * into old from toolbox_private.quartermaster_items where unit_id=p_unit_id and id=p_id and active and version=p_expected_version for update;
 if not found then raise exception 'Equipment changed; refresh before saving';end if;
 v_status:=old.status;v_assigned:=old.assigned_to;v_checkout:=old.checked_out_at;
 if p_action='checkout' then
  if old.status<>'available' or old.condition not in ('good','fair') or p_condition not in ('good','fair') then raise exception 'Equipment is not available for checkout';end if;
  if p_patrol_id is null then v_assigned:='Troop';
  else select p.name into v_assigned from public.patrols p where p.unit_id=p_unit_id and p.id=p_patrol_id and p.active;
   if not found then raise exception 'Select an active patrol';end if;
  end if;
  v_status:='checked-out';v_checkout:=clock_timestamp();
 elsif p_action='checkin' then
  if old.status<>'checked-out' then raise exception 'Equipment is not checked out';end if;
  v_status:='available';v_assigned:='';v_checkout:=null;
 elsif p_action='missing' then
  if old.status='missing' then raise exception 'Equipment is already missing';end if;
  v_status:='missing';v_assigned:='';v_checkout:=null;
 elsif p_action='found' then
  if old.status<>'missing' then raise exception 'Equipment is not missing';end if;
  v_status:='available';v_assigned:='';v_checkout:=null;
 end if;
 update toolbox_private.quartermaster_items set status=v_status,assigned_to=v_assigned,checked_out_at=v_checkout,condition=p_condition,
  version=version+1,updated_at=clock_timestamp() where unit_id=p_unit_id and id=p_id returning * into row_out;
 select a.member_name into v_actor from toolbox_private.leadership_report_actor(p_unit_id) a limit 1;
 insert into toolbox_private.quartermaster_history(unit_id,item_id,action,actor_name,note,before_state,after_state)
 values(p_unit_id,p_id,p_action,coalesce(v_actor,'Leader'),btrim(coalesce(p_note,'')),to_jsonb(old),to_jsonb(row_out));
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'quartermaster.'||p_action,'quartermaster_item',p_id);
 return to_jsonb(row_out);
end;$$;

create function public.get_toolbox_quartermaster_history(p_unit_id uuid,p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not toolbox_private.can_manage_quartermaster(p_unit_id) then raise exception 'Quartermaster management access required';end if;
 if not exists(select 1 from toolbox_private.quartermaster_items i where i.unit_id=p_unit_id and i.id=p_id)
 then raise exception 'Equipment not found';end if;
 select coalesce(jsonb_agg(to_jsonb(h) order by h.occurred_at desc,h.id),'[]'::jsonb) into result
 from (select id,action,actor_name,note,occurred_at,before_state,after_state from toolbox_private.quartermaster_history
 where unit_id=p_unit_id and item_id=p_id order by occurred_at desc,id limit 100) h;
 return result;
end;$$;

revoke all on function toolbox_private.can_manage_quartermaster(uuid),toolbox_private.can_administer_quartermaster(uuid) from public,anon,authenticated,service_role;
revoke all on function public.get_toolbox_quartermaster(uuid,boolean),public.save_toolbox_quartermaster_item(uuid,uuid,text,text,text,text,text,boolean,integer),public.update_toolbox_quartermaster_item(uuid,uuid,text,uuid,text,text,integer),public.get_toolbox_quartermaster_history(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_quartermaster(uuid,boolean),public.save_toolbox_quartermaster_item(uuid,uuid,text,text,text,text,text,boolean,integer),public.update_toolbox_quartermaster_item(uuid,uuid,text,uuid,text,text,integer),public.get_toolbox_quartermaster_history(uuid,uuid) to authenticated;
