-- 087B: use fictional accounts to verify cross-account isolation and revoked access.
begin;
do $$
declare u uuid; p uuid; m uuid; l uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.toolbox_packing_lists(unit_id,source_id,category,title,body_text,source_modified_at)
 values(u,'fixture_packing_087_test','backpacking','Fictional packing test','- Water bottle',now()) returning id into l;
 perform set_config('packing_test.list',l::text,true);
 foreach mode in array array['first','second','outsider','inactive'] loop
   p:=gen_random_uuid();
   insert into auth.users(id,email) values(p,p::text||'@example.invalid');
   insert into public.profiles(id,display_name) values(p,'Fictional Packing Account');
   if mode<>'outsider' then
     insert into public.members(unit_id,display_name,member_type,active)
     values(u,'Fictional Packing Member','adult',mode<>'inactive') returning id into m;
     insert into public.member_accounts(profile_id,unit_id,member_id) values(p,u,m);
     insert into public.user_roles(profile_id,unit_id,role_code) values(p,u,'leader');
   end if;
   perform set_config('packing_test.'||mode,p::text,true);
 end loop;
end;
$$;
set local role authenticated;
do $$
declare l uuid:=current_setting('packing_test.list')::uuid;
 first_id uuid:=current_setting('packing_test.first')::uuid;
 second_id uuid:=current_setting('packing_test.second')::uuid;
 k text:=repeat('a',64);
 denied boolean;
 mode text;
begin
 if has_table_privilege('anon','public.toolbox_personal_packing_checks','SELECT,INSERT,UPDATE')
 or has_table_privilege('authenticated','public.toolbox_personal_packing_checks','DELETE,TRUNCATE')
 then raise exception 'FAIL: grants';end if;
 perform set_config('request.jwt.claim.sub',first_id::text,true);
 insert into public.toolbox_personal_packing_checks(list_id,profile_id,checked) values(l,first_id,array[k]);
 update public.toolbox_personal_packing_checks set checked='{}' where list_id=l;
 if not exists(select 1 from public.toolbox_personal_packing_checks where list_id=l and cardinality(checked)=0)
 then raise exception 'FAIL: own write/read/reset';end if;
 denied:=false;
 begin
  update public.toolbox_personal_packing_checks set checked=array['invalid'] where list_id=l;
 exception when check_violation then denied:=true;
 end;
 if not denied then raise exception 'FAIL: invalid item key';end if;
 perform set_config('request.jwt.claim.sub',second_id::text,true);
 if exists(select 1 from public.toolbox_personal_packing_checks where list_id=l)
 then raise exception 'FAIL: cross-account read';end if;
 denied:=false;
 begin
  insert into public.toolbox_personal_packing_checks(list_id,profile_id,checked)
  values(l,first_id,array[k]) on conflict(list_id,profile_id) do update set checked=excluded.checked;
 exception when insufficient_privilege then denied:=true;
 end;
 if not denied then raise exception 'FAIL: cross-account write';end if;
 insert into public.toolbox_personal_packing_checks(list_id,profile_id,checked) values(l,second_id,array[k]);
 foreach mode in array array['outsider','inactive'] loop
  perform set_config('request.jwt.claim.sub',current_setting('packing_test.'||mode),true);
  denied:=false;
  begin
   insert into public.toolbox_personal_packing_checks(list_id,profile_id,checked) values(l,auth.uid(),array[k]);
  exception when insufficient_privilege then denied:=true;
  end;
  if not denied then raise exception 'FAIL: unauthorized checklist write';end if;
 end loop;
end;
$$;
rollback;
