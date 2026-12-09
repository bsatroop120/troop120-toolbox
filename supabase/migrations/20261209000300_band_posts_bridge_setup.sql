-- Phase 1 foundation: no live connector, no data import, no credentials stored here.
-- Existing native posts and chat permissions remain unchanged.
alter table toolbox_private.posts_chat_entries
  add column source text not null default 'campfire'
  constraint posts_chat_entries_source_valid check (source in ('campfire','band') and (source='campfire' or (troop_visible and kind in ('post','comment'))));

create table toolbox_private.band_posts_bridge_setup (
  unit_id uuid primary key references public.units(id) on delete restrict,
  band_key text not null check (char_length(band_key) between 1 and 512),
  audience_verified boolean not null default false,
  updated_at timestamptz not null default clock_timestamp()
);
alter table toolbox_private.band_posts_bridge_setup enable row level security;
revoke all on toolbox_private.band_posts_bridge_setup from public,anon,authenticated,service_role;

create function public.get_toolbox_band_posts_bridge_setup(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not toolbox_private.chat_admin(p_unit_id) then raise exception 'Administrator access required';end if;
  return coalesce((select jsonb_build_object('band_key',s.band_key,'audience_verified',s.audience_verified,
     'updated_at',s.updated_at,'connected',false)
    from toolbox_private.band_posts_bridge_setup s where s.unit_id=p_unit_id),
    jsonb_build_object('band_key','','audience_verified',false,'connected',false));
end;$$;

create function public.save_toolbox_band_posts_bridge_setup(p_unit_id uuid,p_band_key text,p_audience_verified boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not toolbox_private.chat_admin(p_unit_id) then raise exception 'Administrator access required';end if;
  if p_band_key is null or char_length(btrim(p_band_key))>512 then raise exception 'Invalid BAND group ID';end if;
  if btrim(p_band_key)='' then
    delete from toolbox_private.band_posts_bridge_setup where unit_id=p_unit_id;
  else
    insert into toolbox_private.band_posts_bridge_setup(unit_id,band_key,audience_verified)
      values(p_unit_id,btrim(p_band_key),p_audience_verified is true)
    on conflict(unit_id) do update set band_key=excluded.band_key,audience_verified=excluded.audience_verified,updated_at=clock_timestamp();
  end if;
  return public.get_toolbox_band_posts_bridge_setup(p_unit_id);
end;$$;

revoke all on function public.get_toolbox_band_posts_bridge_setup(uuid),public.save_toolbox_band_posts_bridge_setup(uuid,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_band_posts_bridge_setup(uuid),public.save_toolbox_band_posts_bridge_setup(uuid,text,boolean) to authenticated;

create or replace function public.sync_toolbox_troop_posts(p_unit_id uuid,p_ids bigint[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare is_admin boolean;
begin
 if not toolbox_private.troop_posts_access(p_unit_id) then raise exception 'Approved member access required';end if;
 if coalesce(cardinality(p_ids),0)>1000 then raise exception 'Too many post identifiers';end if;
 is_admin:=toolbox_private.chat_admin(p_unit_id);
 return coalesce((select jsonb_agg(jsonb_build_object(
  'id',e.id,'name',e.sender_name,'body',e.body,'created_at',e.created_at,
  'source',e.source,'kind',e.kind,'parent_id',e.parent_id,'mine',coalesce(e.sender_id=auth.uid(),false),
  'can_manage',is_admin or coalesce(e.sender_id=auth.uid(),false),'version',e.version,'edited_at',e.edited_at,
  'comments',case when e.kind='post' then (
   select count(*) from toolbox_private.posts_chat_entries c
   where c.unit_id=p_unit_id and c.kind='comment' and c.troop_visible and c.parent_id=e.id
   and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=c.unit_id and z.post_id=c.id)
  ) else 0 end) order by e.id desc)
 from toolbox_private.posts_chat_entries e
 where e.unit_id=p_unit_id and e.troop_visible and e.kind in ('post','comment') and e.id=any(p_ids)
 and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=e.unit_id and z.post_id=e.id)
 and (e.parent_id is null or exists(
  select 1 from toolbox_private.posts_chat_entries p
  where p.unit_id=e.unit_id and p.id=e.parent_id and p.troop_visible and p.kind='post'
  and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=p.unit_id and z.post_id=p.id)
 ))),'[]'::jsonb);
end;$$;


