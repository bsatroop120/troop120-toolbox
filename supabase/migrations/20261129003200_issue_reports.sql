-- 032: private issue reports and narrowly scoped mail notification queue.
-- No message content or administrator addresses are exposed to ordinary members.
create table public.toolbox_issue_reports(
  id uuid primary key,
  unit_id uuid not null references public.units(id) on delete restrict,
  reporter_profile_id uuid not null,
  reporter_name text not null check(char_length(reporter_name) between 1 and 100),
  subject text not null check(char_length(subject) between 1 and 120 and subject=btrim(subject) and subject !~ '[[:cntrl:]]' and subject ~ '[^[:space:]]'),
  description text not null check(char_length(description) between 1 and 4000 and description ~ '[^[:space:]]'),
  created_at timestamptz not null default clock_timestamp()
);
create index toolbox_issue_reports_unit_created_idx on public.toolbox_issue_reports(unit_id,created_at desc,id);
create index toolbox_issue_reports_reporter_idx on public.toolbox_issue_reports(unit_id,reporter_profile_id,created_at desc);
alter table public.toolbox_issue_reports enable row level security;
revoke all on public.toolbox_issue_reports from public,anon,authenticated;

create table toolbox_private.issue_mailer_settings(
  unit_id uuid primary key references public.units(id) on delete restrict,
  token_hash bytea not null unique check(octet_length(token_hash)=32),
  configured_at timestamptz not null default clock_timestamp(),
  last_poll_at timestamptz
);
create table toolbox_private.issue_mail_deliveries(
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.toolbox_issue_reports(id) on delete cascade,
  recipient_profile_id uuid not null,
  state text not null default 'pending' check(state in ('pending','leased','sent','failed','skipped')),
  attempts integer not null default 0 check(attempts between 0 and 5),
  available_at timestamptz not null default clock_timestamp(),
  lease_id uuid,
  lease_until timestamptz,
  sent_at timestamptz,
  unique(report_id,recipient_profile_id)
);
create index issue_mail_deliveries_pending_idx on toolbox_private.issue_mail_deliveries(state,available_at,lease_until);
alter table toolbox_private.issue_mailer_settings enable row level security;
alter table toolbox_private.issue_mail_deliveries enable row level security;
revoke all on toolbox_private.issue_mailer_settings,toolbox_private.issue_mail_deliveries from public,anon,authenticated;

create function public.submit_toolbox_issue(p_unit_id uuid,p_request_id uuid,p_subject text,p_description text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_actor uuid:=auth.uid(); v_name text; v_existing public.toolbox_issue_reports%rowtype;
  v_subject text:=btrim(p_subject); v_description text:=btrim(p_description);
begin
  if v_actor is null or not toolbox_private.can_read_album_archive(p_unit_id)
    then raise exception 'Active troop membership required';end if;
  -- Serialize the rate check and recipient snapshot with membership changes.
  perform 1 from public.units where id=p_unit_id and slug='troop-120' for no key update;
  if not found or not toolbox_private.can_read_album_archive(p_unit_id)
    then raise exception 'Active troop membership required';end if;
  if p_request_id is null or v_subject is null or char_length(v_subject) not between 1 and 120
    or v_subject ~ '[[:cntrl:]]' or v_subject !~ '[^[:space:]]'
    or v_description is null or char_length(v_description) not between 1 and 4000
    or v_description !~ '[^[:space:]]'
    then raise exception 'Enter a valid subject and description';end if;
  select * into v_existing from public.toolbox_issue_reports where id=p_request_id;
  if found then
    if v_existing.unit_id=p_unit_id and v_existing.reporter_profile_id=v_actor
       and v_existing.subject=v_subject and v_existing.description=v_description then return p_request_id;end if;
    raise exception 'Report reference conflict';
  end if;
  if (select count(*) from public.toolbox_issue_reports where unit_id=p_unit_id
      and reporter_profile_id=v_actor and created_at>clock_timestamp()-interval '1 hour')>=3
    or (select count(*) from public.toolbox_issue_reports where unit_id=p_unit_id
      and reporter_profile_id=v_actor and created_at>clock_timestamp()-interval '24 hours')>=10
    then raise exception 'Issue report limit reached; try again later';end if;
  select m.display_name into strict v_name from public.member_accounts ma
    join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id
    where ma.unit_id=p_unit_id and ma.profile_id=v_actor and m.active;
  insert into public.toolbox_issue_reports(id,unit_id,reporter_profile_id,reporter_name,subject,description)
    values(p_request_id,p_unit_id,v_actor,v_name,v_subject,v_description);
  insert into toolbox_private.issue_mail_deliveries(report_id,recipient_profile_id)
    select p_request_id,ur.profile_id from public.user_roles ur
    join public.member_accounts ma on ma.unit_id=ur.unit_id and ma.profile_id=ur.profile_id
    join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id
    where ur.unit_id=p_unit_id and ur.role_code='admin' and m.active and m.member_type='adult';
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,v_actor,'issue.submitted','issue',p_request_id);
  return p_request_id;
end;
$$;

create function public.get_toolbox_issue_admin(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_result jsonb;
begin
  if not toolbox_private.has_staff_access(p_unit_id,true) then raise exception 'Administrator access required';end if;
  select jsonb_build_object(
    'mailer_configured',exists(select 1 from toolbox_private.issue_mailer_settings where unit_id=p_unit_id),
    'last_poll_at',(select last_poll_at from toolbox_private.issue_mailer_settings where unit_id=p_unit_id),
    'reports',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id)
      from (select r.id,r.reporter_name,r.subject,r.description,r.created_at,
        (select count(*) from toolbox_private.issue_mail_deliveries d where d.report_id=r.id) as recipients,
        (select count(*) from toolbox_private.issue_mail_deliveries d where d.report_id=r.id and d.state='sent') as sent,
        (select count(*) from toolbox_private.issue_mail_deliveries d where d.report_id=r.id and d.state in ('pending','leased')) as queued,
        (select count(*) from toolbox_private.issue_mail_deliveries d where d.report_id=r.id and d.state='failed') as failed,
        (select count(*) from toolbox_private.issue_mail_deliveries d where d.report_id=r.id and d.state='skipped') as skipped
        from public.toolbox_issue_reports r where r.unit_id=p_unit_id order by r.created_at desc,r.id limit 100) x),'[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

create function public.set_toolbox_issue_mailer(p_unit_id uuid,p_token text)
returns void language plpgsql security definer set search_path=''
as $$
begin
  perform toolbox_private.lock_family_lifecycle(p_unit_id);
  if p_token is null then
    delete from toolbox_private.issue_mailer_settings where unit_id=p_unit_id;
  else
    if p_token !~ '^[a-f0-9]{64}$' then raise exception 'Invalid mailer token';end if;
    insert into toolbox_private.issue_mailer_settings(unit_id,token_hash)
      values(p_unit_id,sha256(convert_to(p_token,'UTF8')))
      on conflict(unit_id) do update set token_hash=excluded.token_hash,configured_at=clock_timestamp(),last_poll_at=null;
  end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),case when p_token is null then 'issue.mailer_revoked' else 'issue.mailer_configured' end,'issue_mailer',p_unit_id);
end;
$$;

-- These two RPCs accept only an independently generated 256-bit mailer token.
-- They cannot read report subjects, descriptions, names, or general member data.
create function public.claim_toolbox_issue_mail(p_token text,p_limit integer)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_unit uuid; v_result jsonb;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{64}$' or p_limit is null or p_limit not between 0 and 10
    then raise exception 'Mailer access required';end if;
  select unit_id into v_unit from toolbox_private.issue_mailer_settings
    where token_hash=sha256(convert_to(p_token,'UTF8')) for update;
  if not found then raise exception 'Mailer access required';end if;
  update toolbox_private.issue_mailer_settings set last_poll_at=clock_timestamp() where unit_id=v_unit;
  -- Do not notify accounts whose administrator access has since been removed.
  update toolbox_private.issue_mail_deliveries d set state='skipped',lease_id=null,lease_until=null
    from public.toolbox_issue_reports r where d.report_id=r.id and r.unit_id=v_unit
      and (d.state='pending' or (d.state='leased' and d.lease_until<=clock_timestamp()))
      and not exists(select 1 from public.user_roles ur
        join public.member_accounts ma on ma.unit_id=ur.unit_id and ma.profile_id=ur.profile_id
        join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id
        join auth.users au on au.id=ur.profile_id
        where ur.unit_id=v_unit and ur.profile_id=d.recipient_profile_id and ur.role_code='admin'
          and m.active and m.member_type='adult' and au.email ~ '^[^[:space:],;<>@]+@[^[:space:],;<>@]+[.][^[:space:],;<>@]+$');
  update toolbox_private.issue_mail_deliveries d set state='failed',lease_id=null,lease_until=null
    from public.toolbox_issue_reports r where d.report_id=r.id and r.unit_id=v_unit
      and d.state='leased' and d.lease_until<=clock_timestamp() and d.attempts>=5;
  with picks as (
    select d.id from toolbox_private.issue_mail_deliveries d
    join public.toolbox_issue_reports r on r.id=d.report_id
    where r.unit_id=v_unit and d.attempts<5
      and ((d.state='pending' and d.available_at<=clock_timestamp())
        or (d.state='leased' and d.lease_until<=clock_timestamp()))
    order by d.available_at,d.id limit p_limit for update of d skip locked
  ), leased as (
    update toolbox_private.issue_mail_deliveries d
    set state='leased',attempts=d.attempts+1,lease_id=gen_random_uuid(),lease_until=clock_timestamp()+interval '10 minutes'
    from picks where d.id=picks.id returning d.id,d.report_id,d.recipient_profile_id,d.lease_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('delivery_id',l.id,'report_id',l.report_id,
      'lease_id',l.lease_id,'recipient',au.email)),'[]'::jsonb)
    into v_result from leased l join auth.users au on au.id=l.recipient_profile_id;
  return v_result;
end;
$$;

create function public.finish_toolbox_issue_mail(p_token text,p_delivery_id uuid,p_lease_id uuid,p_sent boolean)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_unit uuid;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{64}$' or p_sent is null then raise exception 'Mailer access required';end if;
  select unit_id into v_unit from toolbox_private.issue_mailer_settings
    where token_hash=sha256(convert_to(p_token,'UTF8')) for update;
  if not found then raise exception 'Mailer access required';end if;
  update toolbox_private.issue_mail_deliveries d
    set state=case when p_sent then 'sent' when d.attempts>=5 then 'failed' else 'pending' end,
      sent_at=case when p_sent then clock_timestamp() else null end,
      available_at=clock_timestamp()+interval '15 minutes',lease_id=null,lease_until=null
    from public.toolbox_issue_reports r
    where d.report_id=r.id and r.unit_id=v_unit and d.id=p_delivery_id
      and d.state='leased' and d.lease_id=p_lease_id;
  return found;
end;
$$;

revoke all on function public.submit_toolbox_issue(uuid,uuid,text,text),public.get_toolbox_issue_admin(uuid),public.set_toolbox_issue_mailer(uuid,text),public.claim_toolbox_issue_mail(text,integer),public.finish_toolbox_issue_mail(text,uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.submit_toolbox_issue(uuid,uuid,text,text),public.get_toolbox_issue_admin(uuid),public.set_toolbox_issue_mailer(uuid,text) to authenticated;
grant execute on function public.claim_toolbox_issue_mail(text,integer),public.finish_toolbox_issue_mail(text,uuid,uuid,boolean) to anon;
