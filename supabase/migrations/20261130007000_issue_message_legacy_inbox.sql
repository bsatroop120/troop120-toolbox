-- 070: Include original issue reports in the admin message inbox without
-- silently sharing older youth reports with new family recipients.
create table toolbox_private.issue_message_legacy_reads(
 unit_id uuid not null references public.units(id) on delete restrict,
 report_id uuid not null references public.toolbox_issue_reports(id) on delete cascade,
 profile_id uuid not null references public.profiles(id) on delete cascade,
 primary key(unit_id,report_id,profile_id)
);
alter table toolbox_private.issue_message_legacy_reads enable row level security;
revoke all on toolbox_private.issue_message_legacy_reads from public,anon,authenticated;

-- Current administrators already have access to the original report via
-- get_toolbox_issue_admin. Do not expose conversation replies to new admins
-- who were not original participants. Do not show older reports to other users.
create function toolbox_private.issue_message_legacy_rows(p_unit_id uuid)
returns table(id uuid,subject text,description text,reporter_profile_id uuid,reporter_name text,created_at timestamptz,is_read boolean)
language sql stable security definer set search_path='' as $$
 select r.id,r.subject,r.description,r.reporter_profile_id,r.reporter_name,r.created_at,
  exists(select 1 from toolbox_private.issue_message_legacy_reads v where v.unit_id=r.unit_id and v.report_id=r.id and v.profile_id=auth.uid())
 from public.toolbox_issue_reports r
 where r.unit_id=p_unit_id
  and exists(select 1 from toolbox_private.message_accounts(p_unit_id) a where a.profile_id=auth.uid() and toolbox_private.issue_message_is_admin(p_unit_id,a.profile_id,a.member_id))
  and not exists(select 1 from toolbox_private.issue_message_visible(p_unit_id) t where t.thread_id=r.id);
$$;

create function toolbox_private.issue_message_total_unread(p_unit_id uuid)
returns bigint language sql stable security definer set search_path='' as $$
 select toolbox_private.issue_message_unread(p_unit_id)+
 (select count(*) from toolbox_private.issue_message_legacy_rows(p_unit_id) r where not r.is_read and r.reporter_profile_id<>auth.uid());
$$;

create function public.get_toolbox_issue_message_context_v2(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare ctx jsonb;
begin
 ctx:=public.get_toolbox_issue_message_context(p_unit_id);
 return ctx||jsonb_build_object('unread',toolbox_private.issue_message_total_unread(p_unit_id));
end;
$$;

create function public.get_toolbox_issue_message_inbox_v2(p_unit_id uuid,p_offset integer default 0,p_unread_only boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_threads jsonb; v_total bigint;
begin
 if not exists(select 1 from toolbox_private.message_accounts(p_unit_id) where profile_id=auth.uid())
 then raise exception 'Active approved account required';end if;
 if p_offset is null or p_offset<0 or p_offset>100000 or p_unread_only is null then raise exception 'Invalid inbox page';end if;
 with rows as (
  select t.id,t.subject,t.updated_at,origin.display_name as sender_name,
   last_message.author_name as last_sender,left(last_message.body,180) as preview,
   (select count(*) from public.toolbox_issue_messages m where m.unit_id=t.unit_id and m.thread_id=t.id and m.id>v.last_read_id and m.author_profile_id<>auth.uid()) as unread
  from toolbox_private.issue_message_visible(p_unit_id) v
  join public.toolbox_issue_message_threads t on t.unit_id=p_unit_id and t.id=v.thread_id
  join public.toolbox_issue_message_participants origin on origin.unit_id=t.unit_id and origin.thread_id=t.id and origin.kind='origin'
  join lateral(select m.author_name,m.body from public.toolbox_issue_messages m where m.unit_id=t.unit_id and m.thread_id=t.id order by m.id desc limit 1) last_message on true
  union all
  select r.id,r.subject,r.created_at,r.reporter_name,r.reporter_name,left(r.description,180),
    case when r.reporter_profile_id=auth.uid() or r.is_read then 0::bigint else 1::bigint end
  from toolbox_private.issue_message_legacy_rows(p_unit_id) r
 ), filtered as (
  select * from rows where not p_unread_only or unread>0
 ), page as (
  select * from filtered order by updated_at desc,id limit 30 offset p_offset
 )
 select coalesce((select jsonb_agg(to_jsonb(page) order by updated_at desc,id) from page),'[]'::jsonb),(select count(*) from filtered)
 into v_threads,v_total;
 return jsonb_build_object('threads',v_threads,'total',v_total,'unread',toolbox_private.issue_message_total_unread(p_unit_id));
end;
$$;


create function public.get_toolbox_issue_message_thread_v2(p_unit_id uuid,p_thread_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r record; origin record; route jsonb; result jsonb; created boolean:=false;
begin
 -- Normal conversations keep the original participant-only read rules.
 if exists(select 1 from toolbox_private.issue_message_visible(p_unit_id) where thread_id=p_thread_id) then
  result:=public.get_toolbox_issue_message_thread(p_unit_id,p_thread_id);
  return result||jsonb_build_object('unread',toolbox_private.issue_message_total_unread(p_unit_id));
 end if;
 if not exists(select 1 from toolbox_private.issue_message_legacy_rows(p_unit_id) l where l.id=p_thread_id) then
  raise exception 'Conversation unavailable';
 end if;
 -- Serialize conversion with membership changes and ordinary message creation.
 perform toolbox_private.message_lock(p_unit_id);
 if exists(select 1 from toolbox_private.issue_message_visible(p_unit_id) where thread_id=p_thread_id) then
  result:=public.get_toolbox_issue_message_thread(p_unit_id,p_thread_id);
  return result||jsonb_build_object('unread',toolbox_private.issue_message_total_unread(p_unit_id));
 end if;
 select * into r from toolbox_private.issue_message_legacy_rows(p_unit_id) l where l.id=p_thread_id;
 if not found then raise exception 'Conversation unavailable';end if;
 -- Adult original reporters can continue the issue in the new inbox.
 -- All current admin recipients already have access to the original report.
 -- Never convert an older Scout report, an unlinked reporter, or an existing
 -- thread whose participants do not include the requesting administrator.
 if not exists(select 1 from public.toolbox_issue_message_threads t where t.unit_id=p_unit_id and t.id=p_thread_id) then
  select * into origin from toolbox_private.message_accounts(p_unit_id) a
   where a.profile_id=r.reporter_profile_id and a.member_type='adult' and a.display_name=r.reporter_name;
  if found then
   route:=toolbox_private.issue_message_route(p_unit_id,origin.member_id);
   if route->'people' is not null and exists(select 1 from jsonb_array_elements(route->'people') x where (x->>'profile_id')::uuid=auth.uid())
    and not exists(select 1 from public.toolbox_issue_messages m where m.unit_id=p_unit_id and m.author_profile_id=origin.profile_id and m.request_id=p_thread_id) then
    insert into public.toolbox_issue_message_threads(unit_id,id,origin_member_id,subject,created_at,updated_at)
    values(p_unit_id,p_thread_id,origin.member_id,r.subject,r.created_at,r.created_at);
    insert into public.toolbox_issue_message_participants(unit_id,thread_id,profile_id,member_id,kind,display_name)
    select p_unit_id,p_thread_id,(x->>'profile_id')::uuid,(x->>'member_id')::uuid,x->>'kind',x->>'name'
    from jsonb_array_elements(route->'people') x;
    insert into public.toolbox_issue_messages(unit_id,thread_id,author_profile_id,author_name,body,request_id,created_at)
    values(p_unit_id,p_thread_id,origin.profile_id,r.reporter_name,r.description,p_thread_id,r.created_at);
    -- Preserve individual read receipts from previous original-report views.
    update public.toolbox_issue_message_participants p
    set last_read_id=(select max(m.id) from public.toolbox_issue_messages m where m.unit_id=p_unit_id and m.thread_id=p_thread_id)
    where p.unit_id=p_unit_id and p.thread_id=p_thread_id and exists(
     select 1 from toolbox_private.issue_message_legacy_reads v where v.unit_id=p_unit_id and v.report_id=p_thread_id and v.profile_id=p.profile_id);
    created:=true;
   end if;
  end if;
 end if;
 if created then
  result:=public.get_toolbox_issue_message_thread(p_unit_id,p_thread_id);
  return result||jsonb_build_object('unread',toolbox_private.issue_message_total_unread(p_unit_id));
 end if;
 insert into toolbox_private.issue_message_legacy_reads(unit_id,report_id,profile_id)
 values(p_unit_id,p_thread_id,auth.uid()) on conflict do nothing;
 return jsonb_build_object('id',r.id,'subject',r.subject,
  'people',jsonb_build_array(jsonb_build_object('name',r.reporter_name,'kind','origin'),jsonb_build_object('name','Authorized administrators','kind','admin')),
  'messages',jsonb_build_array(jsonb_build_object('author',r.reporter_name,'body',r.description,'created_at',r.created_at,'mine',r.reporter_profile_id=auth.uid())),
  'can_reply',false,'reason','Original report (read-only). A reply requires a currently authorized conversation. For an older Scout report, start a new safeguarded conversation through the reporting process.',
  'missing_family_accounts',0,'unread',toolbox_private.issue_message_total_unread(p_unit_id));
end;
$$;

revoke all on function toolbox_private.issue_message_legacy_rows(uuid),toolbox_private.issue_message_total_unread(uuid) from public,anon,authenticated,service_role;
revoke all on function public.get_toolbox_issue_message_context_v2(uuid),public.get_toolbox_issue_message_inbox_v2(uuid,integer,boolean),public.get_toolbox_issue_message_thread_v2(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_issue_message_context_v2(uuid),public.get_toolbox_issue_message_inbox_v2(uuid,integer,boolean),public.get_toolbox_issue_message_thread_v2(uuid,uuid) to authenticated;
