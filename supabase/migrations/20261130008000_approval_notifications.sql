-- 080: transactional approval outbox, no historical backfill and no external mail call in approval.
create table toolbox_private.approval_mail_queue(
 request_id uuid primary key references public.access_requests(id) on delete cascade,
 unit_id uuid not null references public.units(id) on delete restrict,
 state text not null default 'pending' check(state in ('pending','sending','accepted','failed','uncertain','skipped')),
 attempts integer not null default 0 check(attempts between 0 and 5),
 queued_at timestamptz not null default clock_timestamp(),
 available_at timestamptz not null default clock_timestamp(),
 lease_id uuid,
 lease_until timestamptz,
 finished_at timestamptz
);
create index approval_mail_queue_ready_idx on toolbox_private.approval_mail_queue(state,available_at,queued_at);
alter table toolbox_private.approval_mail_queue enable row level security;
revoke all on toolbox_private.approval_mail_queue from public,anon,authenticated,service_role;

create function toolbox_private.queue_approval_mail()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.status='pending' and new.status='approved'
 and exists(select 1 from public.units where id=new.unit_id and slug='troop-120') then
  insert into toolbox_private.approval_mail_queue(request_id,unit_id) values(new.id,new.unit_id)
  on conflict(request_id) do nothing;
 end if;
 return new;
end;$$;
revoke all on function toolbox_private.queue_approval_mail() from public,anon,authenticated,service_role;
create trigger toolbox_approval_mail_after_approval after update of status on public.access_requests
 for each row when(old.status is distinct from new.status) execute function toolbox_private.queue_approval_mail();

-- Recheck current membership, role, verified address and youth consent before claim.
-- No recipient address is persisted in the queue.
create function toolbox_private.approval_mail_recipient(p_request_id uuid,p_unit_id uuid)
returns text language sql stable security definer set search_path='' as $$
 select au.email from public.access_requests ar
 join public.units u on u.id=ar.unit_id and u.slug='troop-120'
 join auth.users au on au.id=ar.profile_id and au.email_confirmed_at is not null
 join public.member_accounts ma on ma.unit_id=ar.unit_id and ma.profile_id=ar.profile_id
 join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id and m.active
 join public.user_roles ur on ur.unit_id=ar.unit_id and ur.profile_id=ar.profile_id and ur.role_code=ar.assigned_role
 where ar.id=p_request_id and ar.unit_id=p_unit_id and ar.status='approved'
 and au.email ~ '^[^[:space:],;<>@]+@[^[:space:],;<>@]+[.][^[:space:],;<>@]+$'
 and ((m.member_type='adult' and ur.role_code in ('admin','leader','parent'))
   or (m.member_type='youth' and ur.role_code='scout' and toolbox_private.scout_account_consent_valid(p_unit_id,m.id)))
 limit 1;
$$;
revoke all on function toolbox_private.approval_mail_recipient(uuid,uuid) from public,anon,authenticated,service_role;

-- Only the trusted database worker can claim or finalize mail. A crashed or
-- ambiguous send becomes uncertain, not an automatic duplicate.
create function toolbox_private.claim_approval_mail()
returns jsonb language plpgsql security definer set search_path='' as $$
declare q toolbox_private.approval_mail_queue%rowtype; recipient text; v_unit uuid;
begin
 select id into v_unit from public.units where slug='troop-120' for no key update;
 if not found then return null;end if;
 update toolbox_private.approval_mail_queue set state='uncertain',lease_id=null,lease_until=null,finished_at=clock_timestamp()
 where unit_id=v_unit and state='sending' and lease_until<=clock_timestamp();
 update toolbox_private.approval_mail_queue d set state='skipped',finished_at=clock_timestamp()
 where d.unit_id=v_unit and d.state='pending' and toolbox_private.approval_mail_recipient(d.request_id,d.unit_id) is null;
 select * into q from toolbox_private.approval_mail_queue
 where unit_id=v_unit and state='pending' and attempts<5 and available_at<=clock_timestamp()
 order by queued_at,request_id limit 1 for update skip locked;
 if not found then return null;end if;
 recipient:=toolbox_private.approval_mail_recipient(q.request_id,q.unit_id);
 if recipient is null then
  update toolbox_private.approval_mail_queue set state='skipped',finished_at=clock_timestamp() where request_id=q.request_id;
  return null;
 end if;
 update toolbox_private.approval_mail_queue set state='sending',attempts=attempts+1,
 lease_id=gen_random_uuid(),lease_until=clock_timestamp()+interval '15 minutes'
 where request_id=q.request_id returning * into q;
 return jsonb_build_object('request_id',q.request_id,'lease_id',q.lease_id,'recipient',recipient);
end;$$;

create function toolbox_private.finish_approval_mail(p_request_id uuid,p_lease_id uuid,p_result text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_result is null or p_result not in ('accepted','retry','failed','uncertain') then raise exception 'Invalid mail outcome';end if;
 update toolbox_private.approval_mail_queue
 set state=case when p_result='retry' then case when attempts>=5 then 'failed' else 'pending' end else p_result end,
 available_at=clock_timestamp()+interval '30 minutes',
 lease_id=null,lease_until=null,
 finished_at=case when p_result='retry' and attempts<5 then null else clock_timestamp() end
 where request_id=p_request_id and state='sending' and lease_id=p_lease_id;
 return found;
end;$$;
revoke all on function toolbox_private.claim_approval_mail(),toolbox_private.finish_approval_mail(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.claim_approval_mail(),toolbox_private.finish_approval_mail(uuid,uuid,text) to postgres;

create function public.get_toolbox_approval_mail_status(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false) then raise exception 'Administrator access required';end if;
 return coalesce((select jsonb_object_agg(q.request_id::text,q.state) from
  (select request_id,state from toolbox_private.approval_mail_queue where unit_id=p_unit_id order by queued_at desc limit 500) q),'{}'::jsonb);
end;$$;
revoke all on function public.get_toolbox_approval_mail_status(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_approval_mail_status(uuid) to authenticated;
