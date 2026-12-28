begin;
do $$
declare merged jsonb;
begin
 merged:=toolbox_private.attendance_merge_roster('[{"member_id":"1","display_name":"Historical","status":"present"},{"member_id":"2","status":"excused"}]', '[{"member_id":"1","display_name":"Renamed","status":"unmarked"},{"member_id":"3","status":"unmarked"}]');
 if jsonb_array_length(merged)<>3 or merged->0->>'display_name'<>'Historical' or merged->0->>'status'<>'present' or merged->1->>'status'<>'excused' or merged->2->>'status'<>'unmarked' then raise exception 'Roster merge changed history';end if;
 if has_table_privilege('authenticated','toolbox_private.attendance_guest_snapshots','SELECT') or has_function_privilege('anon','public.save_toolbox_attendance_with_guests(uuid,uuid,date,text,text,jsonb,integer,jsonb,jsonb)','EXECUTE') then raise exception 'Guest access exposed';end if;
end;$$;
set local role authenticated;
do $$
declare denied boolean:=false;
begin
 begin perform public.save_toolbox_attendance_with_guests(gen_random_uuid(),null,current_date,'troop-meeting','Denied','{}',0,null,'["Guest"]');exception when others then denied:=true;end;
 if not denied then raise exception 'Unauthorized guest save';end if;
end;$$;
reset role;
do $$
declare u uuid; actor uuid:=gen_random_uuid(); m uuid; s uuid; a uuid; r uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@example.invalid',now());
 insert into public.profiles(id,display_name) values(actor,'Fictional attendance admin');
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional attendance admin','adult',true) returning id into m;
 insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,m);
 insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,'admin');
 insert into toolbox_private.leadership_permission_release(unit_id,revision,matrix,enabled_features,released_by) values(u,1,$matrix${"adult-admin":{"reports":"View All","plc-agendas":"View","plc-minutes":"None","committee-minutes":"View","attendance":"Manage","quartermaster":"None","meeting-plans":"View","announcements":"None"},"adult-leader":{"reports":"View All","plc-agendas":"View","plc-minutes":"None","committee-minutes":"View","attendance":"Manage","quartermaster":"None","meeting-plans":"View","announcements":"None"},"parent":{"reports":"Linked Scout","plc-agendas":"View","plc-minutes":"None","committee-minutes":"View","attendance":"Inherit – View Only","quartermaster":"None","meeting-plans":"View","announcements":"None"},"senior-patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"assistant-senior-patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"junior-assistant-scoutmaster":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"assistant-patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"troop-guide":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"quartermaster":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"scribe":{"reports":"Own Reports","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"Edit","quartermaster":"None","meeting-plans":"None","announcements":"None"},"historian":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"librarian":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"instructor":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"chaplain-aide":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"den-chief":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"outdoor-ethics":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"webmaster":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"bugler":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"oa-representative":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"troop-member":{"reports":"None","plc-agendas":"View","plc-minutes":"None","committee-minutes":"View","attendance":"None","quartermaster":"None","meeting-plans":"View","announcements":"None"}}$matrix$::jsonb,array['attendance'],actor) on conflict(unit_id) do update set enabled_features=array['attendance'];
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Former Scout','youth',false) returning id into s;
 insert into public.members(unit_id,display_name,member_type,active) values(u,'New Scout no account','youth',true) returning id into a;
 insert into public.toolbox_attendance_types(unit_id,code,name) values(u,'troop-meeting','Troop Meeting') on conflict do nothing;
 insert into public.toolbox_attendance(unit_id,event_date,event_type,title,roster) values(u,'2025-02-01','troop-meeting','Fictional Guest Test',jsonb_build_array(jsonb_build_object('member_id',s,'display_name','Former Name','patrol_name','Unassigned','status','present'))) returning id into r;
 insert into toolbox_private.attendance_adult_snapshots(attendance_id,unit_id,roster) values(r,u,'[]');
 perform set_config('guest.test.unit',u::text,true);perform set_config('guest.test.actor',actor::text,true);perform set_config('guest.test.record',r::text,true);perform set_config('guest.test.new',a::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('guest.test.unit')::uuid; r uuid:=current_setting('guest.test.record')::uuid; a jsonb; s jsonb; st jsonb; ast jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('guest.test.actor'),true);
 s:=public.get_toolbox_attendance_record(u,r);if s->>'roster_expanded'<>'true' or not exists(select 1 from jsonb_array_elements(s->'roster') x where x->>'member_id'=current_setting('guest.test.new') and x->>'status'='unmarked') then raise exception 'New Scout missing';end if;
 if (select jsonb_array_length(roster) from public.toolbox_attendance where id=r)<>1 then raise exception 'Opening changed history';end if;
 a:=public.get_toolbox_attendance_adults(u,r);if not (a->>'roster_expanded')::boolean then raise exception 'New adult missing';end if;
 select jsonb_object_agg(x->>'member_id',x->>'status') into st from jsonb_array_elements(s->'roster') x where (x->>'can_edit')::boolean;
 select jsonb_object_agg(x->>'member_id',x->>'status') into ast from jsonb_array_elements(a->'roster') x;
 s:=public.save_toolbox_attendance_with_guests(u,r,'2025-02-01','troop-meeting','Fictional Guest Test',st,1,ast,'["Visitor"]');
 if s->'adult_attendance'->'guests' is distinct from '["Visitor"]'::jsonb or not exists(select 1 from jsonb_array_elements(s->'roster') x where x->>'member_id'=current_setting('guest.test.new') and x->>'status'='absent') then raise exception 'Guest or new roster save failed';end if;
 if not exists(select 1 from jsonb_array_elements(s->'roster') x where x->>'display_name'='Former Name' and x->>'status'='present') then raise exception 'Historical name lost';end if;
end;$$;
reset role;
set local role service_role;
do $$
begin
 if not exists(select 1 from jsonb_array_elements(public.get_historian_attendance_snapshot(current_setting('guest.test.unit')::uuid,current_setting('guest.test.record')::uuid)->'attendees') x where x->>'member_type'='guest' and x->>'display_name'='Visitor') then raise exception 'Historian guest missing';end if;
end;$$;
rollback;
