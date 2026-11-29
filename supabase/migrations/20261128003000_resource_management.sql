-- 030: Troop-wide resource links and approved written guidance.
-- CLI-compatible migration. No documents or member data are seeded.
create table public.toolbox_resources(
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id) on delete restrict,
  category text not null check(category in ('electronic-use-policy','uniform-guide','eagle-source','leadership-resources','advancement-resources')),
  title text not null check(char_length(title) between 1 and 160 and title=btrim(title) and title !~ '[[:cntrl:]]' and title ~ '[^[:space:]]'),
  url text check(url is null or (char_length(url) between 9 and 2048 and url ~ '^https://[^/?#[:space:]@]+([/?#][^[:space:]]*)?$' and url !~ '[[:cntrl:]]' and strpos(url,chr(92))=0)),
  body text not null default '' check(char_length(body)<=30000),
  version integer not null default 1 check(version>0),
  updated_at timestamptz not null default clock_timestamp(),
  check(url is not null or body ~ '[^[:space:]]')
);
create index toolbox_resources_category_idx on public.toolbox_resources(unit_id,category,title,id);
alter table public.toolbox_resources enable row level security;
revoke all on public.toolbox_resources from public,anon,authenticated;
grant select on public.toolbox_resources to authenticated;
create policy resources_read_member on public.toolbox_resources for select to authenticated
  using(toolbox_private.can_read_album_archive(unit_id));

create function public.save_toolbox_resource(p_unit_id uuid,p_resource_id uuid,p_expected_version integer,p_category text,p_title text,p_url text,p_body text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_row public.toolbox_resources%rowtype;
  v_title text:=btrim(p_title);
  v_url text:=nullif(btrim(p_url),'');
  v_body text:=btrim(coalesce(p_body,''));
begin
  perform toolbox_private.lock_family_lifecycle(p_unit_id);
  if not exists(select 1 from public.units where id=p_unit_id and slug='troop-120') then raise exception 'Administrator access required';end if;
  if p_resource_id is null then
    if p_expected_version is distinct from 0 then raise exception 'Invalid resource version';end if;
    if (select count(*) from public.toolbox_resources where unit_id=p_unit_id)>=200 then raise exception 'Resource capacity reached';end if;
    insert into public.toolbox_resources(unit_id,category,title,url,body)
      values(p_unit_id,p_category,v_title,v_url,v_body) returning * into v_row;
  else
    update public.toolbox_resources set category=p_category,title=v_title,url=v_url,body=v_body,
      version=version+1,updated_at=clock_timestamp()
      where unit_id=p_unit_id and id=p_resource_id and version=p_expected_version returning * into v_row;
    if not found then raise exception 'Resource changed or unavailable; refresh before saving';end if;
  end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),case when p_resource_id is null then 'resource.created' else 'resource.updated' end,'resource',v_row.id);
  return to_jsonb(v_row);
end;
$$;

create function public.remove_toolbox_resource(p_unit_id uuid,p_resource_id uuid,p_expected_version integer)
returns boolean language plpgsql security definer set search_path=''
as $$
begin
  perform toolbox_private.lock_family_lifecycle(p_unit_id);
  if not exists(select 1 from public.units where id=p_unit_id and slug='troop-120') then raise exception 'Administrator access required';end if;
  delete from public.toolbox_resources where unit_id=p_unit_id and id=p_resource_id and version=p_expected_version;
  if not found then raise exception 'Resource changed or unavailable; refresh before saving';end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'resource.removed','resource',p_resource_id);
  return true;
end;
$$;
revoke all on function public.save_toolbox_resource(uuid,uuid,integer,text,text,text,text),public.remove_toolbox_resource(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.save_toolbox_resource(uuid,uuid,integer,text,text,text,text),public.remove_toolbox_resource(uuid,uuid,integer) to authenticated;
