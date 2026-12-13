-- Verify individual unread receipts, existing read history and account isolation.
begin;
do $$
declare u uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('receipt_test.unit',u::text,true);
 foreach mode in array array['author','reader','other','pending','inactive','unverified','outsider'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(actor,'receipt-'||mode||'@example.invalid',case when mode='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(actor,'Fictional '||mode);
  if mode<>'outsider' then
   insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional '||mode,'adult',mode<>'inactive') returning id into member;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
   if mode<>'pending' then insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,'parent');end if;
  end if;
  perform set_config('receipt_test.'||mode,actor::text,true);
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('receipt_test.unit')::uuid; old_post bigint; first_post bigint; last_post bigint; own_post bigint; r jsonb; denied boolean; mode text;
begin
 if has_function_privilege('anon','public.get_toolbox_communication_unread_details_v2(uuid,text,bigint,uuid)','EXECUTE')
 or has_table_privilege('authenticated','toolbox_private.troop_post_read_baselines','SELECT,INSERT,UPDATE,DELETE')
 or has_table_privilege('authenticated','toolbox_private.troop_post_read_receipts','SELECT,INSERT,UPDATE,DELETE') then raise exception 'FAIL: private receipt grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('receipt_test.author'),true);
 old_post:=public.send_toolbox_troop_posts(u,'post','Previously read fixture',gen_random_uuid());
 first_post:=public.send_toolbox_troop_posts(u,'post','First unread fixture',gen_random_uuid());
 last_post:=public.send_toolbox_troop_posts(u,'post','Last unread fixture',gen_random_uuid());
 perform set_config('request.jwt.claim.sub',current_setting('receipt_test.reader'),true);
 perform public.get_toolbox_troop_post_unread(u,'post',old_post);
 r:=public.get_toolbox_communication_unread_details_v2(u);
 if r->'post_ids'<>jsonb_build_array(last_post,first_post) or (r->>'post')::int<>2 then raise exception 'FAIL: existing history or initial unread';end if;
 r:=public.get_toolbox_communication_unread_details_v2(u,'post',last_post);
 if r->'post_ids'<>jsonb_build_array(first_post) or (r->>'post')::int<>1 then raise exception 'FAIL: opening newer post cleared another';end if;
 perform public.get_toolbox_troop_post_unread(u,'post',last_post);
 if public.get_toolbox_communication_unread_details_v2(u)->'post_ids'<>jsonb_build_array(first_post) then raise exception 'FAIL: old client advanced individual baseline';end if;
 if public.get_toolbox_communication_unread_details_v2(u,'post',last_post)->'post_ids'<>jsonb_build_array(first_post) then raise exception 'FAIL: retry not idempotent';end if;
 if public.get_toolbox_communication_unread_details_v2(u,'post',9223372036854775807)->'post_ids'<>jsonb_build_array(first_post) then raise exception 'FAIL: unknown id changed count';end if;
 own_post:=public.send_toolbox_troop_posts(u,'post','Own fixture',gen_random_uuid());
 if public.get_toolbox_communication_unread_details_v2(u)->'post_ids'<>jsonb_build_array(first_post) then raise exception 'FAIL: own post counted';end if;
 perform set_config('request.jwt.claim.sub',current_setting('receipt_test.other'),true);
 if public.get_toolbox_communication_unread_details_v2(u)->'post_ids'<>jsonb_build_array(own_post,last_post,first_post,old_post) then raise exception 'FAIL: another account affected';end if;
 perform set_config('request.jwt.claim.sub',current_setting('receipt_test.reader'),true);
 if (public.get_toolbox_communication_unread_details_v2(u,'post',first_post)->>'post')::int<>0 then raise exception 'FAIL: individual read not persisted';end if;
 denied:=false;begin perform public.get_toolbox_communication_unread_details_v2(gen_random_uuid());exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit access';end if;
 foreach mode in array array['pending','inactive','unverified','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('receipt_test.'||mode),true);
  denied:=false;begin perform public.get_toolbox_communication_unread_details_v2(u);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: ineligible account %',mode;end if;
 end loop;
end;$$;
reset role;
rollback;
