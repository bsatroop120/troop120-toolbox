-- 086: Suggested starter equipment, not a claim of actual inventory.
-- Existing records are never overwritten. A starter item must be verified before use.
alter table toolbox_private.quartermaster_items drop constraint quartermaster_items_condition_check;
alter table toolbox_private.quartermaster_items add constraint quartermaster_items_condition_check
 check(condition in ('good','fair','repair','unusable','unverified'));

create or replace function public.save_toolbox_quartermaster_item(p_unit_id uuid,p_id uuid,p_name text,p_category text,p_asset_tag text,p_storage_location text,p_condition text,p_active boolean,p_expected_version integer)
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
 or p_condition is null or p_condition not in ('good','fair','repair','unusable','unverified')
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
  if p_condition='unverified' and old.status<>'available' then raise exception 'Check in equipment or resolve missing status before marking unverified';end if;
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

create or replace function public.update_toolbox_quartermaster_item(p_unit_id uuid,p_id uuid,p_action text,p_patrol_id uuid,p_condition text,p_note text,p_expected_version integer)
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
 if old.condition='unverified' and p_action<>'condition' then raise exception 'Verify equipment before recording transactions';end if;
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


-- Seed only the troop's inventory. Respect the existing 2,000-record capacity.
with unit as (
 select id from public.units where slug='troop-120'
), defaults(category,name) as (values
 ('Tents & Shelter','Troop tent'),
 ('Tents & Shelter','Dining fly'),
 ('Tents & Shelter','Pop-up canopy'),
 ('Tents & Shelter','Ground tarp'),
 ('Tents & Shelter','Tent stake kit'),
 ('Tents & Shelter','Shelter pole and guyline kit'),
 ('Chuck Boxes','Patrol chuck box'),
 ('Cooking','Two-burner camp stove'),
 ('Cooking','Propane hose and regulator'),
 ('Cooking','Dutch oven'),
 ('Cooking','Camp griddle'),
 ('Cooking','Pots and pans kit'),
 ('Cooking','Cooking utensil kit'),
 ('Cooking','Camp coffee pot'),
 ('Water & Cleanup','Water jug'),
 ('Water & Cleanup','Cooler'),
 ('Water & Cleanup','Dishwashing basin set'),
 ('Water & Cleanup','Handwashing station'),
 ('Water & Cleanup','Trash bag holder'),
 ('Lighting','Camp lantern'),
 ('Lighting','Lantern stand'),
 ('Tools','Rubber mallet'),
 ('Tools','Shovel'),
 ('Tools','Rake'),
 ('Tools','Camp saw'),
 ('Tools','Broom and dustpan'),
 ('Safety','Troop first aid kit'),
 ('Safety','Fire extinguisher'),
 ('Safety','Fire bucket'),
 ('Storage & Transport','Storage tote'),
 ('Storage & Transport','Cargo tie-down straps'),
 ('Storage & Transport','Trailer wheel chocks'),
 ('Storage & Transport','Folding camp table'),
 ('Storage & Transport','Camp chair')
), added as (
 insert into toolbox_private.quartermaster_items(unit_id,name,category,condition)
 select u.id,d.name,d.category,'unverified' from unit u cross join defaults d
 where not exists(select 1 from toolbox_private.quartermaster_items i where i.unit_id=u.id and lower(btrim(i.name))=lower(btrim(d.name)))
 order by d.category,d.name
 limit (select greatest(0,2000-count(*)) from toolbox_private.quartermaster_items i join unit u on u.id=i.unit_id)
 returning *
)
insert into toolbox_private.quartermaster_history(unit_id,item_id,action,actor_name,note,after_state)
select a.unit_id,a.id,'added','Starter inventory','Suggested item; ownership and condition need verification. No quantity or equipment ID assumed.',to_jsonb(a)
from added a;
