-- Verify per-activity counting, per-post acknowledgment and later activity.
begin;
do $$
declare u uuid; author uuid; reader uuid; supervisor uuid; actor uuid; member uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('receipt_test.unit',u::text,true);
 author:=gen_random_uuid();reader:=gen_random_uuid();supervisor:=gen_random_uuid();
 foreach actor in array array[author,reader,supervisor] loop
  insert into auth.users(id,email,email_confirmed_at) values(actor,'activity-'||actor::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(actor,'Fictional activity member');
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional activity member','adult',true) returning id into member;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
  insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when actor=author then 'admin' when actor=supervisor then 'leader' else 'parent' end);
  perform set_config('receipt_test.'||case when actor=author then 'author' when actor=supervisor then 'supervisor' else 'reader' end,actor::text,true);
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('receipt_test.unit')::uuid; author uuid:=current_setting('receipt_test.author')::uuid; reader uuid:=current_setting('receipt_test.reader')::uuid; supervisor uuid:=current_setting('receipt_test.supervisor')::uuid; post_a bigint; post_b bigint; last_a bigint; last_b bigint; late_a bigint; room uuid; chat_message bigint; roster jsonb; i integer; r jsonb;
begin
 perform set_config('request.jwt.claim.sub',author::text,true);
 select jsonb_agg(jsonb_build_object('member_id',a->>'member_id','profile_id',a->>'profile_id',
  'verified_until',case when a->>'profile_id' in(author::text,supervisor::text) then 'infinity' else null end,
  'female_supervisor',a->>'profile_id'=supervisor::text)) into roster
 from jsonb_array_elements(public.get_toolbox_chat_admin(u)->'accounts') a
 where a->>'profile_id' in(author::text,reader::text,supervisor::text);
 room:=public.save_toolbox_chat_room(u,null,0,'Unread activity fixture',true,true,roster);
 post_a:=public.send_toolbox_troop_posts(u,'post','Post A',gen_random_uuid());
 post_b:=public.send_toolbox_troop_posts(u,'post','Post B',gen_random_uuid());
 perform set_config('request.jwt.claim.sub',reader::text,true);
 perform public.get_toolbox_communication_unread_details_v2(u,'post',post_a);
 perform public.get_toolbox_communication_unread_details_v2(u,'post',post_b);
 perform set_config('request.jwt.claim.sub',author::text,true);
 for i in 1..5 loop last_a:=public.send_toolbox_troop_posts(u,'comment','A comment',gen_random_uuid(),post_a);end loop;
 for i in 1..2 loop last_b:=public.send_toolbox_troop_posts(u,'comment','B comment',gen_random_uuid(),post_b);end loop;
 for i in 1..3 loop chat_message:=public.send_toolbox_chat_room(u,room,'Chat message',gen_random_uuid());end loop;
 perform set_config('request.jwt.claim.sub',reader::text,true);
 r:=public.get_toolbox_communication_unread_details_v2(u);
 if (r->>'post')::int<>7 or (r->>'chat')::int<>3 or ((r->>'post')::int+(r->>'chat')::int)<>10 or r->'post_ids'<>jsonb_build_array(post_b,post_a) then raise exception 'FAIL: example activity must total ten';end if;
 r:=public.get_toolbox_communication_unread_details_v2(u,'post_activity',last_a);
 if (r->>'post')::int<>2 or (r->>'chat')::int<>3 or ((r->>'post')::int+(r->>'chat')::int)<>5 or r->'post_ids'<>jsonb_build_array(post_b) then raise exception 'FAIL: reading Post A must preserve Post B and chat activity';end if;
 perform public.get_toolbox_communication_unread_details_v2(u,'room',chat_message,room);
 r:=public.get_toolbox_communication_unread_details_v2(u);
 if (r->>'post')::int<>2 or (r->>'chat')::int<>0 then raise exception 'FAIL: reading the conversation must leave only Post B';end if;
 perform public.get_toolbox_communication_unread_details_v2(u,'post_activity',last_b);
 r:=public.get_toolbox_communication_unread_details_v2(u);
 if (r->>'post')::int<>0 or (r->>'chat')::int<>0 then raise exception 'FAIL: reading Post B must clear its activity only';end if;
 perform set_config('request.jwt.claim.sub',author::text,true);
 late_a:=public.send_toolbox_troop_posts(u,'comment','Later A comment',gen_random_uuid(),post_a);
 perform set_config('request.jwt.claim.sub',reader::text,true);
 r:=public.get_toolbox_communication_unread_details_v2(u);
 if (r->>'post')::int<>1 or (r->>'chat')::int<>0 or r->'post_ids'<>jsonb_build_array(post_a) then raise exception 'FAIL: later activity on a read post must be unread';end if;
 perform public.get_toolbox_communication_unread_details_v2(u,'post_activity',last_a);
 r:=public.get_toolbox_communication_unread_details_v2(u);
 if (r->>'post')::int<>1 then raise exception 'FAIL: stale displayed cursor cleared a newer comment';end if;
 last_a:=public.send_toolbox_troop_posts(u,'comment','Own comment',gen_random_uuid(),post_a);
 r:=public.get_toolbox_communication_unread_details_v2(u);
 if (r->>'post')::int<>1 then raise exception 'FAIL: own activity must not count';end if;
 perform set_config('request.jwt.claim.sub',author::text,true);
 r:=public.get_toolbox_communication_unread_details_v2(u);
 if (r->>'post')::int<>1 or r->'post_ids'<>jsonb_build_array(post_a) then raise exception 'FAIL: replies to own post must count';end if;
 r:=public.get_toolbox_communication_unread_details_v2(u,'post_activity',last_a);
 if (r->>'post')::int<>0 then raise exception 'FAIL: author could not acknowledge replies on own post';end if;
 perform set_config('request.jwt.claim.sub',reader::text,true);
 r:=public.get_toolbox_communication_unread_details_v2(u,'post_activity',late_a);
 if (r->>'post')::int<>0 then raise exception 'FAIL: later comment was not acknowledged';end if;
end;$$;
reset role;
rollback;
