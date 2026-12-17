-- Store a reference to a layout button. Resolve it through the member-filtered layout on every read.
-- Extend private layout JSON with audience-filtered sections and protected section attachments.
create or replace function toolbox_private.admin_layout_entry_valid(p_entry jsonb,p_allowed text[])
returns boolean language sql immutable security invoker set search_path='' as $$
  select coalesce(
    jsonb_typeof(p_entry)='object'
    and (p_entry - (p_allowed || case when 'buttons'=any(p_allowed) or 'kind'=any(p_allowed) then case when 'buttons'=any(p_allowed) then array['display','roles','builtin'] else array['display','structured'] end else array[]::text[] end))='{}'
    and (not (p_entry ? 'display') or (
      ('buttons'=any(p_allowed) or 'kind'=any(p_allowed))
      and jsonb_typeof(p_entry->'display')='string'
      and p_entry->>'display' in ('page','nav','both')
    ))
    and (not (p_entry ? 'structured') or (p_entry->'structured'='true'::jsonb and p_entry->>'kind' in ('resource','google-document','website')))
    and (not (p_entry ? 'roles') or jsonb_typeof(p_entry->'roles')='array')
    and (not (p_entry ? 'builtin') or jsonb_typeof(p_entry->'builtin')='string')
    and jsonb_typeof(p_entry->'label')='string'
    and char_length(p_entry->>'label') between 1 and 80
    and p_entry->>'label'=btrim(p_entry->>'label')
    and p_entry->>'label' !~ '[[:cntrl:]]'
    and jsonb_typeof(p_entry->'hidden')='boolean'
    and p_entry->>'id' ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$',
    false
  );
$$;
alter table public.toolbox_dashboard_resource_assignments add column button_id uuid;

create function toolbox_private.dashboard_document_button(btn jsonb)
returns boolean language sql immutable security invoker set search_path='' as $$
 select btn->>'kind' in ('google-folder','google-document')
    or (btn->>'kind'='website' and btn->>'target' ~ '^https://(docs|drive)[.]google[.]com/')
    or (btn->>'kind'='resource' and btn->'structured'='true'::jsonb)
$$;
revoke all on function toolbox_private.dashboard_document_button(jsonb) from public,anon,authenticated,service_role;

create or replace function public.get_toolbox_dashboard_resource_assignments(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare manager boolean:=toolbox_private.can_manage_unit_permission(p_unit_id,'resources');
begin
 if auth.uid() is null then raise exception 'Membership required';end if;
 return coalesce((
   select jsonb_agg(jsonb_build_object('slot',a.slot,'resource_id',a.resource_id,'version',a.version,'button_id',a.button_id,'button',b.doc) order by a.slot)
   from public.toolbox_dashboard_resource_assignments a
   left join lateral (
     select btn as doc from jsonb_array_elements(
       case when a.button_id is not null and toolbox_private.resource_audience_matches(p_unit_id,array['everyone'])
       then toolbox_private.get_admin_layout(p_unit_id,false)->'items' else '[]'::jsonb end) i,
       jsonb_array_elements(i->'sections') s,jsonb_array_elements(s->'buttons') btn
     where btn->>'id'=a.button_id::text and toolbox_private.dashboard_document_button(btn)
   ) b on true
   where a.unit_id=p_unit_id and (manager or b.doc is not null or (a.resource_id is not null and toolbox_private.admin_layout_resource_visible(p_unit_id,a.resource_id::text)))
 ),'[]'::jsonb);
end;
$$;

create or replace function public.save_toolbox_dashboard_resource_assignment(p_unit_id uuid,p_slot text,p_resource_id uuid,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result public.toolbox_dashboard_resource_assignments%rowtype;
begin
 if auth.uid() is null or p_slot not in ('meeting-plans','plc-agenda','plc-minutes') or p_expected_version is null or p_expected_version<0 then raise exception 'Invalid dashboard assignment';end if;
 perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
 if p_resource_id is not null and not toolbox_private.dashboard_resource_compatible(p_unit_id,p_resource_id) then raise exception 'Resource is not compatible with this dashboard card';end if;
 if p_expected_version=0 then
   insert into public.toolbox_dashboard_resource_assignments(unit_id,slot,resource_id)
   values(p_unit_id,p_slot,p_resource_id)
   on conflict(unit_id,slot) do nothing returning * into result;
   if not found then raise exception 'Dashboard assignment changed; refresh before saving';end if;
 else
   update public.toolbox_dashboard_resource_assignments set button_id=null,resource_id=p_resource_id,version=version+1,updated_at=clock_timestamp()
    where unit_id=p_unit_id and slot=p_slot and version=p_expected_version returning * into result;
   if not found then raise exception 'Dashboard assignment changed; refresh before saving';end if;
 end if;
 return jsonb_build_object('slot',result.slot,'resource_id',result.resource_id,'version',result.version);
end;
$$;

create function public.save_toolbox_dashboard_button_assignment(p_unit_id uuid,p_slot text,p_button_id uuid,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare saved jsonb;
begin
 -- Reuse the same authorization, locking, slot and version checks. Any error rolls back both writes.
 saved:=public.save_toolbox_dashboard_resource_assignment(p_unit_id,p_slot,null,p_expected_version);
 if not exists (
   select 1 from jsonb_array_elements(toolbox_private.get_admin_layout(p_unit_id,true)->'items') i,
   jsonb_array_elements(i->'sections') s,jsonb_array_elements(s->'buttons') btn
   where btn->>'id'=p_button_id::text and toolbox_private.dashboard_document_button(btn)
   and case when btn->>'kind'='resource' then toolbox_private.dashboard_resource_compatible(p_unit_id,(btn->>'target')::uuid) else true end
 ) then raise exception 'Incompatible document button';end if;
 update public.toolbox_dashboard_resource_assignments set button_id=p_button_id where unit_id=p_unit_id and slot=p_slot;
 return saved||jsonb_build_object('button_id',p_button_id);
end;
$$;
revoke all on function public.save_toolbox_dashboard_button_assignment(uuid,text,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_dashboard_button_assignment(uuid,text,uuid,integer) to authenticated;
