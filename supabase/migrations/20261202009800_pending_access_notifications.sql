-- 098: Private per-administrator outbox for newly submitted access requests.
-- No historical backfill, applicant information in emails, or client-controlled recipients.
create table toolbox_private.pending_access_mail_queue(
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null references public.access_requests(id) on delete cascade,
 unit_id uuid not null references public.units(id) on delete restrict,
 admin_profile_id uuid not null references public.profiles(id) on delete cascade,
 state text not null default 'pending' check(state in ('pending','sending','accepted','failed','uncertain','skipped')),
 attempts integer not null default 0 check(attempts between 0 and 5),
 queued_at timestamptz not null default clock_timestamp(),
 available_at timestamptz not null default clock_timestamp(),
 lease_id uuid,
 lease_until timestamptz,
 finished_at timestamptz,
 unique(request_id,admin_profile_id)
);
create index pending_access_mail_queue_ready_idx on toolbox_private.pending_access_mail_queue(state,available_at,queued_at);
alter table toolbox_private.pending_access_mail_queue enable row level security;
revoke all on toolbox_private.pending_access_mail_queue from public,anon,authenticated,service_role;

create function toolbox_private.queue_pending_access_mail()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status='pending' and exists(select 1 from public.units where id=new.unit_id and slug='troop-120') then
  insert into toolbox_private.pending_access_mail_queue(request_id,unit_id,admin_profile_id)
  select distinct new.id,new.unit_id,ur.profile_id
  from public.user_roles ur
  join public.member_accounts ma on ma.unit_id=ur.unit_id and ma.profile_id=ur.profile_id
  join public.members m on m.id=ma.member_id and m.unit_id=ma.unit_id and m.active and m.member_type='adult'
  join auth.users au on au.id=ur.profile_id and au.email_confirmed_at is not null
  where ur.unit_id=new.unit_id and ur.role_code='admin' and ur.profile_id<>new.profile_id
   and au.email ~ '^[^[:space:],;<>@]+@[^[:space:],;<>@]+[.][^[:space:],;<>@]+$'
  on conflict(request_id,admin_profile_id) do nothing;
 end if;
 return new;
end;$$;
revoke all on function toolbox_private.queue_pending_access_mail() from public,anon,authenticated,service_role;
create trigger toolbox_pending_access_mail_after_request after insert on public.access_requests
 for each row execute function toolbox_private.queue_pending_access_mail();

-- Resolve the address at send time, excluding revoked, inactive, unverified
-- administrators and requests that have already been reviewed.
create function toolbox_private.pending_access_mail_recipient(p_request_id uuid,p_unit_id uuid,p_admin_profile_id uuid)
returns text language sql stable security definer set search_path='' as $$
 select au.email
 from public.access_requests ar
 join public.units u on u.id=ar.unit_id and u.slug='troop-120'
 join public.user_roles ur on ur.unit_id=ar.unit_id and ur.profile_id=p_admin_profile_id and ur.role_code='admin'
 join public.member_accounts ma on ma.unit_id=ur.unit_id and ma.profile_id=ur.profile_id
 join public.members m on m.id=ma.member_id and m.unit_id=ma.unit_id and m.active and m.member_type='adult'
 join auth.users au on au.id=ur.profile_id and au.email_confirmed_at is not null
 where ar.id=p_request_id and ar.unit_id=p_unit_id and ar.status='pending' and ar.profile_id<>p_admin_profile_id
 and au.email ~ '^[^[:space:],;<>@]+@[^[:space:],;<>@]+[.][^[:space:],;<>@]+$'
 limit 1;
$$;
revoke all on function toolbox_private.pending_access_mail_recipient(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create function toolbox_private.claim_pending_access_mail()
returns jsonb language plpgsql security definer set search_path='' as $$
declare q toolbox_private.pending_access_mail_queue%rowtype; recipient text; v_unit uuid;
begin
 select id into v_unit from public.units where slug='troop-120' for no key update;
 if not found then return null;end if;
 update toolbox_private.pending_access_mail_queue set state='uncertain',lease_id=null,lease_until=null,finished_at=clock_timestamp()
 where unit_id=v_unit and state='sending' and lease_until<=clock_timestamp();
 update toolbox_private.pending_access_mail_queue d set state='skipped',finished_at=clock_timestamp()
 where d.unit_id=v_unit and d.state='pending' and toolbox_private.pending_access_mail_recipient(d.request_id,d.unit_id,d.admin_profile_id) is null;
 select * into q from toolbox_private.pending_access_mail_queue
 where unit_id=v_unit and state='pending' and attempts<5 and available_at<=clock_timestamp()
 order by queued_at,id limit 1 for update skip locked;
 if not found then return null;end if;
 recipient:=toolbox_private.pending_access_mail_recipient(q.request_id,q.unit_id,q.admin_profile_id);
 if recipient is null then
  update toolbox_private.pending_access_mail_queue set state='skipped',finished_at=clock_timestamp() where id=q.id;
  return null;
 end if;
 update toolbox_private.pending_access_mail_queue set state='sending',attempts=attempts+1,
 lease_id=gen_random_uuid(),lease_until=clock_timestamp()+interval '15 minutes'
 where id=q.id returning * into q;
 return jsonb_build_object('request_id',q.request_id,'job_id',q.id,'lease_id',q.lease_id,'recipient',recipient);
end;$$;

create function toolbox_private.finish_pending_access_mail(p_job_id uuid,p_lease_id uuid,p_result text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_result is null or p_result not in ('accepted','retry','failed','uncertain') then raise exception 'Invalid mail outcome';end if;
 update toolbox_private.pending_access_mail_queue
 set state=case when p_result='retry' then case when attempts>=5 then 'failed' else 'pending' end else p_result end,
 available_at=clock_timestamp()+interval '30 minutes',lease_id=null,lease_until=null,
 finished_at=case when p_result='retry' and attempts<5 then null else clock_timestamp() end
 where id=p_job_id and state='sending' and lease_id=p_lease_id;
 return found;
end;$$;
revoke all on function toolbox_private.claim_pending_access_mail(),toolbox_private.finish_pending_access_mail(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.claim_pending_access_mail(),toolbox_private.finish_pending_access_mail(uuid,uuid,text) to postgres;
