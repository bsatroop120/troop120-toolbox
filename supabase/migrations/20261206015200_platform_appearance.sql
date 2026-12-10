-- Keep the original mode as desktop; copy existing preferences to mobile once.
alter table public.toolbox_personal_appearance
  add column mobile_mode text not null default 'system'
    check (mobile_mode in ('light','dark','system'));
update public.toolbox_personal_appearance set mobile_mode=mode;

-- Existing clients can still read/save the desktop mode via the original RPC.
-- New clients update exactly one platform, never a stale pair from another device.
create function public.save_toolbox_personal_platform_appearance(
  p_expected_actor uuid,p_platform text,p_mode text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result jsonb;
begin
  if actor is null or actor is distinct from p_expected_actor
    or not exists(select 1 from public.profiles p where p.id=actor) then
    raise exception 'Signed-in member required';
  end if;
  if p_platform is null or p_platform not in ('desktop','mobile')
    or p_mode is null or p_mode not in ('light','dark','system') then
    raise exception 'Invalid appearance preference';
  end if;
  insert into public.toolbox_personal_appearance as pref(profile_id,mode,mobile_mode)
  values(actor,
    case when p_platform='desktop' then p_mode else 'system' end,
    case when p_platform='mobile' then p_mode else 'system' end)
  on conflict(profile_id) do update set
    mode=case when p_platform='desktop' then excluded.mode else pref.mode end,
    mobile_mode=case when p_platform='mobile' then excluded.mobile_mode else pref.mobile_mode end
  returning jsonb_build_object('mode',pref.mode,'mobile_mode',pref.mobile_mode) into result;
  return result;
end;
$$;
revoke all on function public.save_toolbox_personal_platform_appearance(uuid,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_personal_platform_appearance(uuid,text,text)
  to authenticated;
