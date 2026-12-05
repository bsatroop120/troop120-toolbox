begin;
do $$
declare uid uuid;
begin
  foreach uid in array array[gen_random_uuid(),gen_random_uuid()] loop
    insert into auth.users(id,email) values(uid,uid||'@example.invalid');
    insert into public.profiles(id,display_name) values(uid,'Appearance fixture');
    if coalesce(current_setting('appearance_test.one',true),'')='' then
      perform set_config('appearance_test.one',uid::text,true);
    else
      perform set_config('appearance_test.two',uid::text,true);
    end if;
  end loop;
end;
$$;
set local role authenticated;
do $$
declare
  one uuid:=current_setting('appearance_test.one')::uuid;
  two uuid:=current_setting('appearance_test.two')::uuid;
begin
  perform set_config('request.jwt.claim.sub',one::text,true);
  perform public.save_toolbox_personal_appearance(one,'dark');
  if (select mode from public.toolbox_personal_appearance where profile_id=one) is distinct from 'dark' then
    raise exception 'FAIL: receipt of personal appearance';
  end if;
  perform set_config('request.jwt.claim.sub',two::text,true);
  if exists(select 1 from public.toolbox_personal_appearance) then
    raise exception 'FAIL: another account can read the preference';
  end if;
  begin
    perform public.save_toolbox_personal_appearance(one,'light');
    raise exception 'FAIL: another account can overwrite the preference' using errcode='XX000';
  exception when raise_exception then null;
  end;
  perform public.save_toolbox_personal_appearance(two,'system');
  if (select mode from public.toolbox_personal_appearance) is distinct from 'system' then
    raise exception 'FAIL: system preference was not saved';
  end if;
end;
$$;
reset role;
rollback;
