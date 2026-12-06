begin;
do $$
declare uid uuid;
begin
  foreach uid in array array[gen_random_uuid(),gen_random_uuid()] loop
    insert into auth.users(id,email) values(uid,uid||'@example.invalid');
    insert into public.profiles(id,display_name) values(uid,'Platform appearance fixture');
    if coalesce(current_setting('appearance_platform_test.one',true),'')='' then
      perform set_config('appearance_platform_test.one',uid::text,true);
    else
      perform set_config('appearance_platform_test.two',uid::text,true);
    end if;
  end loop;
end;
$$;
set local role authenticated;
do $$
declare
  one uuid:=current_setting('appearance_platform_test.one')::uuid;
  two uuid:=current_setting('appearance_platform_test.two')::uuid;
  result jsonb;
begin
  perform set_config('request.jwt.claim.sub',one::text,true);
  result:=public.save_toolbox_personal_platform_appearance(one,'mobile','dark');
  if result is distinct from '{"mode":"system","mobile_mode":"dark"}'::jsonb then
    raise exception 'FAIL: mobile first write must leave desktop on system';
  end if;
  result:=public.save_toolbox_personal_platform_appearance(one,'desktop','light');
  if result is distinct from '{"mode":"light","mobile_mode":"dark"}'::jsonb then
    raise exception 'FAIL: desktop write changed mobile';
  end if;
  result:=public.save_toolbox_personal_platform_appearance(one,'mobile','system');
  if result is distinct from '{"mode":"light","mobile_mode":"system"}'::jsonb then
    raise exception 'FAIL: mobile write changed desktop';
  end if;
  perform public.save_toolbox_personal_appearance(one,'dark');
  if not exists(select 1 from public.toolbox_personal_appearance
    where profile_id=one and mode='dark' and mobile_mode='system') then
    raise exception 'FAIL: legacy client overwrote mobile or did not save desktop';
  end if;
  begin
    perform public.save_toolbox_personal_platform_appearance(one,'tablet','light');
    raise exception 'FAIL: unsupported platform accepted' using errcode='XX000';
  exception when raise_exception then null;
  end;
  begin
    perform public.save_toolbox_personal_platform_appearance(one,'desktop','purple');
    raise exception 'FAIL: unsupported mode accepted' using errcode='XX000';
  exception when raise_exception then null;
  end;
  perform set_config('request.jwt.claim.sub',two::text,true);
  if exists(select 1 from public.toolbox_personal_appearance) then
    raise exception 'FAIL: other account can read preferences';
  end if;
  begin
    perform public.save_toolbox_personal_platform_appearance(one,'mobile','light');
    raise exception 'FAIL: other account can overwrite preferences' using errcode='XX000';
  exception when raise_exception then null;
  end;
  result:=public.save_toolbox_personal_platform_appearance(two,'desktop','dark');
  if result is distinct from '{"mode":"dark","mobile_mode":"system"}'::jsonb then
    raise exception 'FAIL: desktop first write must leave mobile on system';
  end if;
  begin
    update public.toolbox_personal_appearance set mobile_mode='light' where profile_id=two;
    raise exception 'FAIL: direct writes bypass RPC' using errcode='XX000';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
do $$
begin
  if has_function_privilege('anon','public.save_toolbox_personal_platform_appearance(uuid,text,text)','EXECUTE')
    or has_function_privilege('service_role','public.save_toolbox_personal_platform_appearance(uuid,text,text)','EXECUTE') then
    raise exception 'FAIL: unexpected RPC grant';
  end if;
end;
$$;
rollback;
