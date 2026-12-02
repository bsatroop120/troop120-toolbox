-- 095: One exclusive, expiring edit lease per patrol, across all meal-plan sections.
-- Existing patrol authorization, event validation, and optimistic versions remain intact.
create table toolbox_private.meal_edit_locks(
 unit_id uuid not null,
 patrol_id uuid not null,
 owner_profile_id uuid not null references public.profiles(id) on delete cascade,
 owner_name text not null check(char_length(owner_name) between 1 and 100),
 token uuid not null,
 expires_at timestamptz not null,
 primary key(unit_id,patrol_id),
 foreign key(unit_id,patrol_id) references public.patrols(unit_id,id) on delete cascade
);
alter table toolbox_private.meal_edit_locks enable row level security;
revoke all on toolbox_private.meal_edit_locks from public,anon,authenticated,service_role;

-- Callers only see status for patrols they are already allowed to read.
-- The token belongs to one editor/tab, not just the account.
create function public.manage_toolbox_meal_lock(p_unit_id uuid,p_patrol_id uuid,p_token uuid,p_action text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid();
 owner_label text;
 current_lock toolbox_private.meal_edit_locks%rowtype;
begin
 if actor is null or p_token is null or p_action is null or p_action not in ('status','acquire','renew','release')
 then raise exception 'Invalid meal lock request';end if;
 if p_action='release' then
  -- Owner may release a lease even if their patrol authorization was revoked.
  perform 1 from public.units where id=p_unit_id for no key update;
  delete from toolbox_private.meal_edit_locks l where l.unit_id=p_unit_id and l.patrol_id=p_patrol_id
    and l.owner_profile_id=actor and l.token=p_token;
  return jsonb_build_object('released',true);
 end if;
 if not coalesce(toolbox_private.can_read_meal_patrol(p_unit_id,p_patrol_id),false)
 then raise exception 'Meal plan access required';end if;
 if p_action in ('acquire','renew') then
  if not coalesce(toolbox_private.can_edit_meal_patrol(p_unit_id,p_patrol_id),false)
  then raise exception 'Meal plan edit access required';end if;
  perform 1 from public.units where id=p_unit_id for no key update;
  if not found or not coalesce(toolbox_private.can_edit_meal_patrol(p_unit_id,p_patrol_id),false)
  then raise exception 'Meal plan edit access required';end if;
  select m.display_name into owner_label from public.member_accounts ma
   join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id and m.active
   where ma.unit_id=p_unit_id and ma.profile_id=actor;
  if not found then raise exception 'Meal plan edit access required';end if;
  if p_action='acquire' then
   insert into toolbox_private.meal_edit_locks as l(unit_id,patrol_id,owner_profile_id,owner_name,token,expires_at)
    values(p_unit_id,p_patrol_id,actor,left(owner_label,100),p_token,clock_timestamp()+interval '5 minutes')
    on conflict(unit_id,patrol_id) do update set owner_profile_id=excluded.owner_profile_id,
      owner_name=excluded.owner_name,token=excluded.token,expires_at=excluded.expires_at
    where l.expires_at<=clock_timestamp() or (l.owner_profile_id=actor and l.token=p_token);
  else
   update toolbox_private.meal_edit_locks l set expires_at=clock_timestamp()+interval '5 minutes',owner_name=left(owner_label,100)
   where l.unit_id=p_unit_id and l.patrol_id=p_patrol_id and l.owner_profile_id=actor and l.token=p_token
     and l.expires_at>clock_timestamp();
  end if;
 end if;
 select * into current_lock from toolbox_private.meal_edit_locks l where l.unit_id=p_unit_id and l.patrol_id=p_patrol_id
  and l.expires_at>clock_timestamp();
 if not found then return jsonb_build_object('locked',false,'mine',false);end if;
 return jsonb_build_object('locked',true,'mine',current_lock.owner_profile_id=actor and current_lock.token=p_token,
  'owner_name',current_lock.owner_name,'remaining_ms',greatest(0,floor(extract(epoch from current_lock.expires_at-clock_timestamp())*1000)::integer));
end;$$;

create function toolbox_private.require_meal_edit_lease(p_unit_id uuid,p_patrol_id uuid,p_token uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not coalesce(toolbox_private.can_edit_meal_patrol(p_unit_id,p_patrol_id),false)
 then raise exception 'Meal plan edit access required';end if;
 -- Lock ordering matches the existing save/remove routines and acquisition.
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not coalesce(toolbox_private.can_edit_meal_patrol(p_unit_id,p_patrol_id),false)
 then raise exception 'Meal plan edit access required';end if;
 if p_token is null or not exists(select 1 from toolbox_private.meal_edit_locks l
  where l.unit_id=p_unit_id and l.patrol_id=p_patrol_id and l.owner_profile_id=auth.uid()
  and l.token=p_token and l.expires_at>clock_timestamp())
 then raise exception 'Meal plan edit lock required or expired';end if;
end;$$;

-- Database guard also blocks outdated browser clients that call the old RPCs.
-- No authenticated application writer may bypass the current editor's token.
-- Direct owner maintenance without an authenticated JWT is not an app write.
create function toolbox_private.guard_meal_edit_lease()
returns trigger language plpgsql security definer set search_path='' as $$
declare u uuid; p uuid; token_text text:=current_setting('basecamp.meal_edit_token',true);
begin
 if tg_op='DELETE' then u:=old.unit_id;p:=old.patrol_id;else u:=new.unit_id;p:=new.patrol_id;end if;
 if tg_op='UPDATE' and (new.unit_id is distinct from old.unit_id or new.patrol_id is distinct from old.patrol_id)
 then raise exception 'Event and patrol cannot be changed';end if;
 if auth.uid() is null and session_user='postgres' then
  if tg_op='DELETE' then return old;else return new;end if;
 end if;
 if token_text is null or token_text='' then raise exception 'Meal plan edit lock required or expired';end if;
 perform toolbox_private.require_meal_edit_lease(u,p,token_text::uuid);
 if tg_op='DELETE' then return old;else return new;end if;
end;$$;
create trigger meal_edit_lease_guard before insert or update or delete on public.toolbox_meal_plans
 for each row execute function toolbox_private.guard_meal_edit_lease();

-- Save and finish are atomic: validation failure retains the current lease.
create function public.save_toolbox_locked_meal_plan(p_unit_id uuid,p_plan_id uuid,p_expected_version integer,p_patrol_id uuid,p_event_key text,p_plan jsonb,p_token uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform toolbox_private.require_meal_edit_lease(p_unit_id,p_patrol_id,p_token);
 perform set_config('basecamp.meal_edit_token',p_token::text,true);
 result:=public.save_toolbox_meal_plan(p_unit_id,p_plan_id,p_expected_version,p_patrol_id,p_event_key,p_plan);
 perform set_config('basecamp.meal_edit_token','',true);
 delete from toolbox_private.meal_edit_locks where unit_id=p_unit_id and patrol_id=p_patrol_id and owner_profile_id=auth.uid() and token=p_token;
 return result;
end;$$;

create function public.remove_toolbox_locked_meal_plan(p_unit_id uuid,p_plan_id uuid,p_patrol_id uuid,p_expected_version integer,p_token uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare result boolean;
begin
 perform toolbox_private.require_meal_edit_lease(p_unit_id,p_patrol_id,p_token);
 perform set_config('basecamp.meal_edit_token',p_token::text,true);
 result:=public.remove_toolbox_meal_plan(p_unit_id,p_plan_id,p_patrol_id,p_expected_version);
 perform set_config('basecamp.meal_edit_token','',true);
 delete from toolbox_private.meal_edit_locks where unit_id=p_unit_id and patrol_id=p_patrol_id and owner_profile_id=auth.uid() and token=p_token;
 return result;
end;$$;

revoke all on function toolbox_private.require_meal_edit_lease(uuid,uuid,uuid),toolbox_private.guard_meal_edit_lease() from public,anon,authenticated,service_role;
revoke all on function public.manage_toolbox_meal_lock(uuid,uuid,uuid,text),public.save_toolbox_locked_meal_plan(uuid,uuid,integer,uuid,text,jsonb,uuid),public.remove_toolbox_locked_meal_plan(uuid,uuid,uuid,integer,uuid) from public,anon,authenticated,service_role;
grant execute on function public.manage_toolbox_meal_lock(uuid,uuid,uuid,text),public.save_toolbox_locked_meal_plan(uuid,uuid,integer,uuid,text,jsonb,uuid),public.remove_toolbox_locked_meal_plan(uuid,uuid,uuid,integer,uuid) to authenticated;
