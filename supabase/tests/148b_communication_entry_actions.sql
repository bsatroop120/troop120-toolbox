-- 148B: Author/admin controls, bounded reconciliation and private revision history.
-- All identities and content are fictional and the entire test rolls back.
begin;

create function pg_temp.entry_action_denied(p_sql text,p_label text)
returns void language plpgsql as $$
declare denied boolean:=false;
begin
 begin execute p_sql;
 exception when raise_exception or insufficient_privilege then denied:=true;
 end;
 if not denied then raise exception 'FAIL: %',p_label;end if;
end;$$;

do $$
declare u uuid; actor uuid; member uuid; mode text;
begin
 select unit.id into strict u from public.units unit where unit.slug='troop-120';
 perform set_config('entry_test.unit',u::text,true);
 foreach mode in array array['admin','reviewer','leader','owner','scout','other','late','inactive','pending','unverified','outsider'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at)
  values(actor,'entry-actions-'||mode||'@example.invalid',case when mode='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(actor,'Fictional entry '||mode);
  if mode<>'outsider' then
   insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Fictional entry '||mode,case when mode='scout' then 'youth' else 'adult' end,mode<>'inactive') returning id into member;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
   if mode<>'pending' then
    insert into public.user_roles(profile_id,unit_id,role_code)
    values(actor,u,case when mode='scout' then 'scout' when mode in('admin','reviewer') then 'admin' when mode='leader' then 'leader' else 'parent' end);
   end if;
   perform set_config('entry_test.member_'||mode,member::text,true);
  end if;
  perform set_config('entry_test.'||mode,actor::text,true);
 end loop;
end;$$;

set local role authenticated;
do $$
declare u uuid:=current_setting('entry_test.unit')::uuid; room uuid; room2 uuid; roster jsonb; supervisors jsonb; sig text; privilege_role text; p bigint; c bigint; q bigint; retained bigint; value jsonb; message_request uuid:=gen_random_uuid();
begin
 foreach sig in array array[
  'public.edit_toolbox_post(uuid,bigint,integer,text)',
  'public.delete_toolbox_post(uuid,bigint,integer)',
  'public.edit_toolbox_chat_message(uuid,uuid,bigint,integer,text)',
  'public.delete_toolbox_chat_message(uuid,uuid,bigint,integer)',
  'public.sync_toolbox_troop_posts(uuid,bigint[])',
  'public.sync_toolbox_chat_messages(uuid,uuid,bigint[],boolean)'
 ] loop
  if not has_function_privilege('authenticated',sig,'EXECUTE') or has_function_privilege('anon',sig,'EXECUTE') or has_function_privilege('service_role',sig,'EXECUTE') then
   raise exception 'FAIL: RPC grants %',sig;
  end if;
 end loop;
 foreach privilege_role in array array['anon','authenticated','service_role'] loop
  if has_table_privilege(privilege_role,'toolbox_private.communication_entry_revisions','SELECT,INSERT,UPDATE,DELETE') then raise exception 'FAIL: revision history exposed';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('entry_test.admin'),true);
 select jsonb_agg(jsonb_build_object('member_id',a->>'member_id','profile_id',a->>'profile_id',
  'verified_until',case when a->>'profile_id' in(current_setting('entry_test.admin'),current_setting('entry_test.leader')) then (now() at time zone 'America/New_York')::date+30 end,
  'female_supervisor',a->>'profile_id'=current_setting('entry_test.leader'))) into roster
 from jsonb_array_elements(public.get_toolbox_chat_admin(u)->'accounts') a
 where a->>'profile_id' in(current_setting('entry_test.admin'),current_setting('entry_test.leader'),current_setting('entry_test.owner'),current_setting('entry_test.scout'),current_setting('entry_test.other'));
 select jsonb_agg(a) into supervisors from jsonb_array_elements(roster) a where a->>'profile_id' in(current_setting('entry_test.admin'),current_setting('entry_test.leader'));
 room:=public.save_toolbox_chat_room(u,null,0,'Entry action fixture',true,true,roster);
 room2:=public.save_toolbox_chat_room(u,null,0,'Unrelated entry action fixture',true,true,supervisors);
 retained:=public.send_toolbox_chat_room(u,room2,'Unrelated retained message',gen_random_uuid());
 perform set_config('entry_test.room',room::text,true);
 perform set_config('entry_test.room2',room2::text,true);
 perform set_config('entry_test.unrelated_message',retained::text,true);
 perform set_config('request.jwt.claim.sub',current_setting('entry_test.owner'),true);
 p:=public.send_toolbox_troop_posts(u,'post','Original owner post',gen_random_uuid());
 c:=public.send_toolbox_troop_posts(u,'comment','Original owner comment',gen_random_uuid(),p);
 q:=public.send_toolbox_chat_room(u,room,'Original owner message',message_request);
 perform set_config('entry_test.post',p::text,true);
 perform set_config('entry_test.comment',c::text,true);
 perform set_config('entry_test.message',q::text,true);
 perform set_config('entry_test.message_request',message_request::text,true);
 perform set_config('entry_test.extra_post',public.send_toolbox_troop_posts(u,'post','Other owner post',gen_random_uuid())::text,true);
 perform set_config('entry_test.extra_message',public.send_toolbox_chat_room(u,room,'Other owner message',gen_random_uuid())::text,true);
 value:=public.sync_toolbox_troop_posts(u,array[p])->0;
 if value->>'can_manage' is distinct from 'true' or value->>'mine' is distinct from 'true' or (value->>'version')::int is distinct from 1 or value->>'edited_at' is not null then raise exception 'FAIL: initial owner post flags';end if;
 perform set_config('entry_test.post_created',value->>'created_at',true);
 value:=public.sync_toolbox_chat_messages(u,room,array[q])->0;
 if value->>'can_manage' is distinct from 'true' or (value->>'version')::int is distinct from 1 or value->>'edited_at' is not null then raise exception 'FAIL: initial owner message flags';end if;
 perform set_config('entry_test.message_created',value->>'created_at',true);
 select v into value from jsonb_array_elements(public.list_toolbox_troop_posts(u,'post')) v where (v->>'id')::bigint=p;
 if value->>'can_manage' is distinct from 'true' or (value->>'version')::int is distinct from 1 then raise exception 'FAIL: initial post feed omitted action metadata';end if;
 select v into value from jsonb_array_elements(public.read_toolbox_chat_room(u,room)->'messages') v where (v->>'id')::bigint=q;
 if value->>'can_manage' is distinct from 'true' or (value->>'version')::int is distinct from 1 then raise exception 'FAIL: initial room reader omitted action metadata';end if;
 perform set_config('request.jwt.claim.sub',current_setting('entry_test.scout'),true);
 perform set_config('entry_test.scout_comment',public.send_toolbox_troop_posts(u,'comment','Scout reply preserved privately',gen_random_uuid(),p)::text,true);
 perform set_config('entry_test.scout_message',public.send_toolbox_chat_room(u,room,'Scout-owned message',gen_random_uuid())::text,true);
end;$$;

-- Ownership must be enforced by the mutation itself, not only by menu flags.
do $$
declare u uuid:=current_setting('entry_test.unit')::uuid; room uuid:=current_setting('entry_test.room')::uuid; room2 uuid:=current_setting('entry_test.room2')::uuid; p bigint:=current_setting('entry_test.post')::bigint; q bigint:=current_setting('entry_test.message')::bigint; mode text; value jsonb;
begin
 foreach mode in array array['other','leader','scout','inactive','pending','unverified','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('entry_test.'||mode),true);
  perform pg_temp.entry_action_denied(format('select public.edit_toolbox_post(%L,%s,1,%L)',u,p,'Unauthorized change'),'nonowner post edit '||mode);
  perform pg_temp.entry_action_denied(format('select public.delete_toolbox_post(%L,%s,1)',u,p),'nonowner post delete '||mode);
  perform pg_temp.entry_action_denied(format('select public.edit_toolbox_chat_message(%L,%L,%s,1,%L)',u,room,q,'Unauthorized change'),'nonowner message edit '||mode);
  perform pg_temp.entry_action_denied(format('select public.delete_toolbox_chat_message(%L,%L,%s,1)',u,room,q),'nonowner message delete '||mode);
  if mode in('other','leader','scout') then
   if public.sync_toolbox_troop_posts(u,array[p])->0->>'can_manage' is distinct from 'false' or public.sync_toolbox_chat_messages(u,room,array[q])->0->>'can_manage' is distinct from 'false' then raise exception 'FAIL: nonowner controls %',mode;end if;
  else
   perform pg_temp.entry_action_denied(format('select public.sync_toolbox_troop_posts(%L,array[%s]::bigint[])',u,p),'ineligible post sync '||mode);
   perform pg_temp.entry_action_denied(format('select public.sync_toolbox_chat_messages(%L,%L,array[%s]::bigint[])',u,room,q),'ineligible chat sync '||mode);
  end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('entry_test.owner'),true);
 perform pg_temp.entry_action_denied(format('select public.edit_toolbox_post(%L,%s,1,%L)',gen_random_uuid(),p,'Cross unit'),'cross-unit post edit');
 perform pg_temp.entry_action_denied(format('select public.delete_toolbox_post(%L,%s,1)',gen_random_uuid(),p),'cross-unit post delete');
 perform pg_temp.entry_action_denied(format('select public.edit_toolbox_chat_message(%L,%L,%s,1,%L)',gen_random_uuid(),room,q,'Cross unit'),'cross-unit chat edit');
 perform pg_temp.entry_action_denied(format('select public.delete_toolbox_chat_message(%L,%L,%s,1)',u,room2,q),'cross-room chat delete');
 perform pg_temp.entry_action_denied(format('select public.sync_toolbox_chat_messages(%L,%L,array[%s]::bigint[],true)',u,room,q),'owner cannot claim admin review');
 perform pg_temp.entry_action_denied(format('select public.sync_toolbox_troop_posts(%L,array_fill(1::bigint,array[1001]))',u),'post sync limit');
 perform pg_temp.entry_action_denied(format('select public.sync_toolbox_chat_messages(%L,%L,array_fill(1::bigint,array[1001]))',u,room),'chat sync limit');
 perform set_config('request.jwt.claim.sub',current_setting('entry_test.reviewer'),true);
 if public.sync_toolbox_chat_messages(u,room2,array[q],true)<>'[]'::jsonb then raise exception 'FAIL: cross-room sync leaked';end if;
 perform pg_temp.entry_action_denied(format('select public.edit_toolbox_chat_message(%L,%L,%s,1,%L)',u,room2,q,'Cross room'),'admin cross-room edit');
 value:=public.sync_toolbox_chat_messages(u,room,array[q],true)->0;
 if value->>'can_manage' is distinct from 'true' or value->>'mine' is distinct from 'false' then raise exception 'FAIL: reviewer controls';end if;
end;$$;

do $$
declare u uuid:=current_setting('entry_test.unit')::uuid; room uuid:=current_setting('entry_test.room')::uuid; p bigint:=current_setting('entry_test.post')::bigint; c bigint:=current_setting('entry_test.comment')::bigint; q bigint:=current_setting('entry_test.message')::bigint; body text; value jsonb; started bigint; unread_before bigint; same_request_other_actor bigint;
begin
 perform set_config('request.jwt.claim.sub',current_setting('entry_test.owner'),true);
 foreach body in array array['',E' \n\t ',repeat('a',2001),repeat('😀',1001),null] loop
  perform pg_temp.entry_action_denied(format('select public.edit_toolbox_post(%L,%s,1,%L)',u,p,body),'invalid post body');
  perform pg_temp.entry_action_denied(format('select public.edit_toolbox_chat_message(%L,%L,%s,1,%L)',u,room,q,body),'invalid chat body');
 end loop;
 perform pg_temp.entry_action_denied(format('select public.edit_toolbox_post(%L,%s,null,%L)',u,p,'Missing version'),'missing post version');
 perform pg_temp.entry_action_denied(format('select public.delete_toolbox_chat_message(%L,%L,%s,0)',u,room,q),'zero chat version');
 select revision into started from public.toolbox_communication_signal where unit_id=u;
 value:=public.edit_toolbox_post(u,p,1,'Owner edited post');
 if value->>'body' is distinct from 'Owner edited post' or (value->>'version')::int<>2 or value->>'edited_at' is null or (value->>'created_at')::timestamptz<>current_setting('entry_test.post_created')::timestamptz then raise exception 'FAIL: post edit result';end if;
 if (select revision from public.toolbox_communication_signal where unit_id=u)<=started then raise exception 'FAIL: post edit signal missing';end if;
 value:=public.edit_toolbox_chat_message(u,room,q,1,'Owner edited message');
 if value->>'body' is distinct from 'Owner edited message' or (value->>'version')::int<>2 or value->>'edited_at' is null or (value->>'created_at')::timestamptz<>current_setting('entry_test.message_created')::timestamptz then raise exception 'FAIL: message edit result';end if;
 select revision into started from public.toolbox_communication_signal where unit_id=u;
 if (public.edit_toolbox_post(u,p,2,'Owner edited post')->>'version')::int<>2 or (public.edit_toolbox_chat_message(u,room,q,2,'Owner edited message')->>'version')::int<>2 then raise exception 'FAIL: unchanged edit incremented version';end if;
 if (select revision from public.toolbox_communication_signal where unit_id=u)<>started then raise exception 'FAIL: unchanged edits emitted signals';end if;
 perform pg_temp.entry_action_denied(format('select public.edit_toolbox_post(%L,%s,1,%L)',u,p,'Stale edit'),'stale post edit');
 perform pg_temp.entry_action_denied(format('select public.delete_toolbox_post(%L,%s,1)',u,p),'stale post delete');
 perform pg_temp.entry_action_denied(format('select public.edit_toolbox_chat_message(%L,%L,%s,1,%L)',u,room,q,'Stale edit'),'stale chat edit');
 perform pg_temp.entry_action_denied(format('select public.delete_toolbox_chat_message(%L,%L,%s,1)',u,room,q),'stale chat delete');
 if (public.edit_toolbox_post(u,c,1,'Edited owner comment')->>'version')::int<>2 then raise exception 'FAIL: own comment edit';end if;
 if not public.delete_toolbox_post(u,c,2) then raise exception 'FAIL: own comment delete';end if;
 if public.sync_toolbox_troop_posts(u,array[c])<>'[]'::jsonb or (public.sync_toolbox_troop_posts(u,array[p])->0->>'comments')::int<>1 then raise exception 'FAIL: deleted comment/count';end if;
 perform set_config('request.jwt.claim.sub',current_setting('entry_test.reviewer'),true);
 if (public.edit_toolbox_post(u,p,2,'Administrator edited post')->>'version')::int<>3 then raise exception 'FAIL: administrator post edit';end if;
 if (public.edit_toolbox_chat_message(u,room,q,2,'Administrator edited message')->>'version')::int<>3 then raise exception 'FAIL: administrator review edit';end if;
 if not public.delete_toolbox_post(u,current_setting('entry_test.extra_post')::bigint,1) then raise exception 'FAIL: administrator post delete';end if;
 perform set_config('request.jwt.claim.sub',current_setting('entry_test.scout'),true);
 unread_before:=(public.get_toolbox_communication_unread_details(u)->>'chat')::bigint;
 select revision into started from public.toolbox_communication_signal where unit_id=u;
 perform set_config('entry_test.scout_signal',started::text,true);
 perform set_config('request.jwt.claim.sub',current_setting('entry_test.owner'),true);
 if public.sync_toolbox_troop_posts(u,array[p])->0->>'body' is distinct from 'Administrator edited post' or public.sync_toolbox_chat_messages(u,room,array[q])->0->>'body' is distinct from 'Administrator edited message' then raise exception 'FAIL: reconciliation did not update old loaded rows';end if;
 if not public.delete_toolbox_post(u,p,3) or not public.delete_toolbox_chat_message(u,room,q,3) then raise exception 'FAIL: owner delete';end if;
 if public.sync_toolbox_troop_posts(u,array[p,current_setting('entry_test.scout_comment')::bigint])<>'[]'::jsonb then raise exception 'FAIL: deleted post or child visible';end if;
 if public.sync_toolbox_chat_messages(u,room,array[q])<>'[]'::jsonb then raise exception 'FAIL: deleted message returned';end if;
 perform pg_temp.entry_action_denied(format('select public.edit_toolbox_post(%L,%s,3,%L)',u,p,'Resurrect post'),'deleted post edit');
 perform pg_temp.entry_action_denied(format('select public.edit_toolbox_chat_message(%L,%L,%s,3,%L)',u,room,q,'Resurrect message'),'deleted message edit');
 perform set_config('request.jwt.claim.sub',current_setting('entry_test.scout'),true);
 if (public.get_toolbox_communication_unread_details(u)->>'chat')::bigint<>unread_before-1 then raise exception 'FAIL: deleted message still unread';end if;
 if (public.get_toolbox_communication_unread_details(u)->>'post')::bigint<>0 then raise exception 'FAIL: deleted post still unread';end if;
 if (select revision from public.toolbox_communication_signal where unit_id=u)<=current_setting('entry_test.scout_signal')::bigint then raise exception 'FAIL: recipient deletion signal missing';end if;
 perform pg_temp.entry_action_denied(format('select public.edit_toolbox_post(%L,%s,1,%L)',u,current_setting('entry_test.scout_comment')::bigint,'Hidden child'),'child of deleted post remains editable');
 -- A delayed original send retry must not recreate a message after deletion.
 perform set_config('request.jwt.claim.sub',current_setting('entry_test.owner'),true);
 perform pg_temp.entry_action_denied(format('select public.send_toolbox_chat_room(%L,%L,%L,%L)',u,room,'Original owner message',current_setting('entry_test.message_request')),'deleted message send retry');
 if public.sync_toolbox_chat_messages(u,room,array[q])<>'[]'::jsonb then raise exception 'FAIL: delayed send resurrected deleted message';end if;
 -- Request identifiers remain scoped to the original sending account.
 perform set_config('request.jwt.claim.sub',current_setting('entry_test.other'),true);
 same_request_other_actor:=public.send_toolbox_chat_room(u,room,'Other sender with same request UUID',current_setting('entry_test.message_request')::uuid);
 if same_request_other_actor=q or not public.delete_toolbox_chat_message(u,room,same_request_other_actor,1) then raise exception 'FAIL: deleted send request affected another account';end if;
end;$$;

reset role;
-- A prior membership's messages and rows whose original account is gone cannot
-- become newly owned merely because the current viewer has room access.
do $$
declare u uuid:=current_setting('entry_test.unit')::uuid; room uuid:=current_setting('entry_test.room')::uuid; fixture_id bigint;
begin
 insert into toolbox_private.chat_room_messages(unit_id,room_id,sender_id,sender_name,body,request_id,created_at)
 values(u,room,current_setting('entry_test.owner')::uuid,'Former membership','Before current membership',gen_random_uuid(),now()-interval '1 day') returning chat_room_messages.id into fixture_id;
 perform set_config('entry_test.prejoin',fixture_id::text,true);
 insert into toolbox_private.chat_room_messages(unit_id,room_id,sender_id,sender_name,body,request_id)
 values(u,room,null,'Former account','Message without an account',gen_random_uuid()) returning chat_room_messages.id into fixture_id;
 perform set_config('entry_test.orphan_message',fixture_id::text,true);
 insert into toolbox_private.posts_chat_entries(unit_id,sender_id,sender_name,kind,body,request_id,troop_visible)
 values(u,null,'Former account','post','Post without an account',gen_random_uuid(),true) returning posts_chat_entries.id into fixture_id;
 perform set_config('entry_test.orphan_post',fixture_id::text,true);
 insert into toolbox_private.posts_chat_entries(unit_id,sender_id,sender_name,kind,body,request_id,troop_visible)
 values(u,current_setting('entry_test.owner')::uuid,'Private pilot account','post','Private historical post',gen_random_uuid(),false) returning posts_chat_entries.id into fixture_id;
 perform set_config('entry_test.private_post',fixture_id::text,true);
end;$$;

set local role authenticated;
do $$
declare u uuid:=current_setting('entry_test.unit')::uuid; room uuid:=current_setting('entry_test.room')::uuid; p bigint:=current_setting('entry_test.orphan_post')::bigint; q bigint:=current_setting('entry_test.orphan_message')::bigint; prejoin bigint:=current_setting('entry_test.prejoin')::bigint; private_post bigint:=current_setting('entry_test.private_post')::bigint; value jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('entry_test.owner'),true);
 if public.sync_toolbox_chat_messages(u,room,array[prejoin])<>'[]'::jsonb then raise exception 'FAIL: prior membership message leaked';end if;
 perform pg_temp.entry_action_denied(format('select public.edit_toolbox_chat_message(%L,%L,%s,1,%L)',u,room,prejoin,'Old membership'),'prior membership edit');
 perform pg_temp.entry_action_denied(format('select public.delete_toolbox_chat_message(%L,%L,%s,1)',u,room,prejoin),'prior membership delete');
 if public.sync_toolbox_troop_posts(u,array[p])->0->>'can_manage' is distinct from 'false' or public.sync_toolbox_chat_messages(u,room,array[q])->0->>'can_manage' is distinct from 'false' then raise exception 'FAIL: null sender considered owned';end if;
 perform pg_temp.entry_action_denied(format('select public.edit_toolbox_post(%L,%s,1,%L)',u,p,'Claim orphan'),'orphan post owner edit');
 perform pg_temp.entry_action_denied(format('select public.delete_toolbox_post(%L,%s,1)',u,p),'orphan post owner delete');
 perform pg_temp.entry_action_denied(format('select public.edit_toolbox_chat_message(%L,%L,%s,1,%L)',u,room,q,'Claim orphan'),'orphan message owner edit');
 perform pg_temp.entry_action_denied(format('select public.delete_toolbox_chat_message(%L,%L,%s,1)',u,room,q),'orphan message owner delete');
 if public.sync_toolbox_troop_posts(u,array[private_post])<>'[]'::jsonb then raise exception 'FAIL: private pilot post leaked';end if;
 perform pg_temp.entry_action_denied(format('select public.edit_toolbox_post(%L,%s,1,%L)',u,private_post,'Publish private'),'private pilot post mutation');
 perform set_config('request.jwt.claim.sub',current_setting('entry_test.reviewer'),true);
 if public.sync_toolbox_troop_posts(u,array[p])->0->>'can_manage' is distinct from 'true' or public.sync_toolbox_chat_messages(u,room,array[q],true)->0->>'can_manage' is distinct from 'true' then raise exception 'FAIL: administrator cannot manage orphaned rows';end if;
 if not public.delete_toolbox_chat_message(u,room,q,1) or not public.delete_toolbox_post(u,p,1) then raise exception 'FAIL: administrator orphan removal';end if;
end;$$;

-- Recheck membership and supervision immediately before each mutation.
do $$
declare u uuid:=current_setting('entry_test.unit')::uuid; room uuid:=current_setting('entry_test.room')::uuid; value jsonb; roster jsonb; q bigint:=current_setting('entry_test.extra_message')::bigint;
begin
 perform set_config('request.jwt.claim.sub',current_setting('entry_test.admin'),true);
 select r into value from jsonb_array_elements(public.get_toolbox_chat_admin(u)->'rooms') r where r->>'id'=room::text;
 select jsonb_agg(jsonb_build_object('member_id',m->>'member_id','profile_id',m->>'profile_id','verified_until',m->>'verified_until','female_supervisor',(m->>'female_supervisor')::boolean)) into roster
 from jsonb_array_elements(value->'members') m where m->>'profile_id'<>current_setting('entry_test.owner');
 perform public.save_toolbox_chat_room(u,room,(value->>'version')::int,value->>'name',true,true,roster);
 perform set_config('request.jwt.claim.sub',current_setting('entry_test.owner'),true);
 perform pg_temp.entry_action_denied(format('select public.edit_toolbox_chat_message(%L,%L,%s,1,%L)',u,room,q,'Removed member'),'removed room member edit');
 perform pg_temp.entry_action_denied(format('select public.delete_toolbox_chat_message(%L,%L,%s,1)',u,room,q),'removed room member delete');
 perform pg_temp.entry_action_denied(format('select public.sync_toolbox_chat_messages(%L,%L,array[%s]::bigint[])',u,room,q),'removed room member sync');
 perform set_config('request.jwt.claim.sub',current_setting('entry_test.admin'),true);
 perform public.pause_toolbox_chat_room(u,room,2);
 perform set_config('request.jwt.claim.sub',current_setting('entry_test.scout'),true);
 q:=current_setting('entry_test.scout_message')::bigint;
 perform pg_temp.entry_action_denied(format('select public.edit_toolbox_chat_message(%L,%L,%s,1,%L)',u,room,q,'Unsafe room'),'unsafe room owner edit');
 perform pg_temp.entry_action_denied(format('select public.delete_toolbox_chat_message(%L,%L,%s,1)',u,room,q),'unsafe room owner delete');
 perform set_config('request.jwt.claim.sub',current_setting('entry_test.reviewer'),true);
 if public.edit_toolbox_chat_message(u,room,q,1,'Administrator corrected paused message')->>'can_manage' is distinct from 'true' then raise exception 'FAIL: administrator paused review';end if;
 if not public.delete_toolbox_chat_message(u,room,q,2) then raise exception 'FAIL: administrator paused deletion';end if;
end;$$;

reset role;
do $$
declare u uuid:=current_setting('entry_test.unit')::uuid; fixture_id bigint;
begin
 insert into toolbox_private.posts_chat_entries(unit_id,sender_id,sender_name,kind,body,request_id,troop_visible)
 values(u,current_setting('entry_test.owner')::uuid,'Fictional owner','post','Post by subsequently inactive author',gen_random_uuid(),true) returning posts_chat_entries.id into fixture_id;
 perform set_config('entry_test.inactive_owned_post',fixture_id::text,true);
 update public.members m set active=false where m.unit_id=u and m.id=current_setting('entry_test.member_owner')::uuid;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('entry_test.unit')::uuid; p bigint:=current_setting('entry_test.inactive_owned_post')::bigint;
begin
 perform set_config('request.jwt.claim.sub',current_setting('entry_test.owner'),true);
 perform pg_temp.entry_action_denied(format('select public.edit_toolbox_post(%L,%s,1,%L)',u,p,'Inactive author edit'),'inactive actual author edit');
 perform pg_temp.entry_action_denied(format('select public.delete_toolbox_post(%L,%s,1)',u,p),'inactive actual author delete');
end;$$;
reset role;
do $$
declare u uuid:=current_setting('entry_test.unit')::uuid; room uuid:=current_setting('entry_test.room')::uuid; p bigint:=current_setting('entry_test.post')::bigint; q bigint:=current_setting('entry_test.message')::bigint;
begin
 if not exists(select 1 from pg_class where oid='toolbox_private.communication_entry_revisions'::regclass and relrowsecurity) then raise exception 'FAIL: private history RLS missing';end if;
 if not exists(select 1 from toolbox_private.communication_entry_revisions where unit_id=u and entry_id=p and previous_body='Original owner post') or not exists(select 1 from toolbox_private.communication_entry_revisions where unit_id=u and room_id=room and entry_id=q and previous_body='Original owner message') then raise exception 'FAIL: original edit content not preserved privately';end if;
 if not exists(select 1 from toolbox_private.communication_entry_revisions where unit_id=u and room_id=room and entry_id=q and action='delete' and previous_body='Administrator edited message') then raise exception 'FAIL: private deletion history missing';end if;
 if exists(select 1 from toolbox_private.chat_room_messages where unit_id=u and id=q) then raise exception 'FAIL: deleted message still active';end if;
 if not exists(select 1 from toolbox_private.post_moderation where unit_id=u and post_id=p) or not exists(select 1 from toolbox_private.posts_chat_entries where unit_id=u and id=p) then raise exception 'FAIL: post moderation history lost';end if;
 if exists(select 1 from public.audit_logs where unit_id=u and (details::text like '%Original owner%' or details::text like '%Administrator edited%' or details::text like '%Owner edited%')) then raise exception 'FAIL: content copied to broad audit';end if;
 perform set_config('entry_test.room_revision_count',(select count(*)::text from toolbox_private.communication_entry_revisions where unit_id=u and room_id=room),true);
 if current_setting('entry_test.room_revision_count')::int=0 then raise exception 'FAIL: no room history to test cascade';end if;
end;$$;

set local role authenticated;
do $$
declare u uuid:=current_setting('entry_test.unit')::uuid; room uuid:=current_setting('entry_test.room')::uuid;
begin
 perform set_config('request.jwt.claim.sub',current_setting('entry_test.admin'),true);
 if not public.delete_toolbox_chat_room(u,room,3) then raise exception 'FAIL: room deletion with revision history';end if;
end;$$;
reset role;
do $$
declare u uuid:=current_setting('entry_test.unit')::uuid; room uuid:=current_setting('entry_test.room')::uuid;
begin
 if exists(select 1 from toolbox_private.communication_entry_revisions where unit_id=u and room_id=room) then raise exception 'FAIL: room deletion retained message revision bodies';end if;
 if not exists(select 1 from toolbox_private.communication_entry_revisions where unit_id=u and entry_id=current_setting('entry_test.post')::bigint and room_id is null) then raise exception 'FAIL: room deletion removed unrelated post history';end if;
 if not exists(select 1 from toolbox_private.chat_room_messages where unit_id=u and room_id=current_setting('entry_test.room2')::uuid and id=current_setting('entry_test.unrelated_message')::bigint) then raise exception 'FAIL: room deletion removed unrelated messages';end if;
end;$$;
rollback;
