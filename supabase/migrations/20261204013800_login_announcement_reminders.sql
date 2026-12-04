-- 138: Optional account-specific reminder of unchanged important announcements.
begin;
alter table toolbox_private.login_announcement_acknowledgments add column remind_at timestamptz;

create or replace function public.get_toolbox_login_announcements(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if not toolbox_private.can_read_album_archive(p_unit_id) then raise exception 'Approved member access required';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'revision',a.login_revision,'body',a.body,'expires_at',a.expires_at) order by a.created_at desc,a.id)
 from public.toolbox_announcements a
 where a.unit_id=p_unit_id and a.login_important and (a.expires_at is null or a.expires_at>now())
 and not exists(select 1 from toolbox_private.login_announcement_acknowledgments k where k.unit_id=a.unit_id and k.profile_id=actor and k.announcement_id=a.id and k.revision=a.login_revision and (k.remind_at is null or k.remind_at>now()))),'[]'::jsonb);
end;$$;


create function public.ack_toolbox_login_announcements_with_reminder(p_unit_id uuid,p_items jsonb,p_days integer)
returns integer language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); saved integer; reminder timestamptz;
begin
 if not toolbox_private.can_read_album_archive(p_unit_id) then raise exception 'Approved member access required';end if;
 if p_days is not null and p_days not in (1,2,5,7) then raise exception 'Invalid reminder interval';end if;
 reminder:=case when p_days is null then null else clock_timestamp()+make_interval(hours=>24*p_days) end;
 if p_items is null or jsonb_typeof(p_items)<>'array' then raise exception 'Invalid announcement acknowledgments';end if;
 if jsonb_array_length(p_items)>30 then raise exception 'Invalid announcement acknowledgments';end if;
 -- Serialize against announcement edits; never acknowledge newer revisions not displayed.
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.can_read_album_archive(p_unit_id) then raise exception 'Approved member access required';end if;
 insert into toolbox_private.login_announcement_acknowledgments(unit_id,profile_id,announcement_id,revision,remind_at)
 select distinct a.unit_id,actor,a.id,a.login_revision,reminder
 from jsonb_to_recordset(p_items) as supplied(id uuid,revision uuid)
 join public.toolbox_announcements a on a.id=supplied.id and a.login_revision=supplied.revision
 where a.unit_id=p_unit_id and a.login_important and (a.expires_at is null or a.expires_at>now())
 on conflict(unit_id,profile_id,announcement_id) do update set revision=excluded.revision,remind_at=excluded.remind_at;
 get diagnostics saved=row_count;
 return saved;
end;$$;

-- Preserve older clients' original permanent-dismissal behavior.
create or replace function public.ack_toolbox_login_announcements(p_unit_id uuid,p_items jsonb)
returns integer language sql security definer set search_path='' as $$
 select public.ack_toolbox_login_announcements_with_reminder(p_unit_id,p_items,null);
$$;
revoke all on function public.ack_toolbox_login_announcements_with_reminder(uuid,jsonb,integer) from public,anon,authenticated,service_role;
grant execute on function public.ack_toolbox_login_announcements_with_reminder(uuid,jsonb,integer) to authenticated;
commit;
