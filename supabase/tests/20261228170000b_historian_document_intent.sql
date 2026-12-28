begin;
do $$
declare u uuid; v uuid; actor uuid:=gen_random_uuid(); rid uuid:=gen_random_uuid(); op uuid:=gen_random_uuid(); att uuid;
begin
 insert into public.units(name,slug) values('Fictional history archive','fictional-historian-archive') returning id into u;
 insert into public.units(name,slug) values('Fictional other archive','fictional-historian-archive-other') returning id into v;
 insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@example.invalid',now());
 insert into public.toolbox_google_feature_folders(unit_id,feature_code,version,folder_id,folder_name,shared_drive,verified_at,updated_by)
 values(u,'historian',1,'fictionalFolder123','Test folder',false,now(),actor);
 insert into public.toolbox_google_feature_folders(unit_id,feature_code,version,folder_id,folder_name,shared_drive,verified_at,updated_by)
 values(v,'historian',1,'fictionalFolder789','Other test folder',false,now(),actor);
 insert into public.toolbox_attendance_types(unit_id,code,name) values(u,'campout','Campout') on conflict do nothing;
 insert into public.toolbox_attendance(unit_id,event_date,event_type,title,roster) values(u,'2025-02-01','campout','Fictional Hike','[{"member_id":"00000000-0000-4000-8000-000000000099","display_name":"Fictional Scout","status":"present"}]') returning id into att;
 insert into toolbox_private.attendance_adult_snapshots(attendance_id,unit_id,roster) values(att,u,'[{"member_id":"00000000-0000-4000-8000-000000000098","display_name":"Fictional Adult","status":"present"}]');
 insert into toolbox_private.attendance_guest_snapshots(attendance_id,unit_id,guests) values(att,u,'[]');
 perform set_config('hist.archive.att',att::text,true);
 perform set_config('hist.archive.unit',u::text,true);
 perform set_config('hist.archive.other',v::text,true);
 perform set_config('hist.archive.actor',actor::text,true);
 perform set_config('hist.archive.id',rid::text,true);
 perform set_config('hist.archive.op',op::text,true);
 if has_table_privilege('authenticated','public.toolbox_historian_archive','SELECT') or has_table_privilege('anon','public.toolbox_historian_archive','SELECT')
 or has_table_privilege('authenticated','toolbox_private.attendance_adult_snapshots','SELECT')
 or has_function_privilege('authenticated','public.reserve_toolbox_historian_operation(uuid,uuid,uuid,uuid,text,text,integer,text,text,timestamptz,timestamptz)','EXECUTE')
 or has_function_privilege('authenticated','public.get_historian_attendance_snapshot(uuid,uuid)','EXECUTE')
 or has_function_privilege('anon','public.get_toolbox_attendance_adults(uuid,uuid)','EXECUTE')
 or has_function_privilege('authenticated','public.claim_toolbox_historian_recovery(uuid,uuid,uuid,integer)','EXECUTE')
 or has_function_privilege('authenticated','public.stage_toolbox_historian_operation(uuid,uuid,uuid,jsonb,text)','EXECUTE')
 or has_function_privilege('authenticated','public.release_toolbox_historian_operation(uuid,uuid,uuid)','EXECUTE')
 then raise exception 'Unexpected direct history privilege';end if;
end;$$;
set local role service_role;
do $$
declare u uuid:=current_setting('hist.archive.unit')::uuid; v uuid:=current_setting('hist.archive.other')::uuid; actor uuid:=current_setting('hist.archive.actor')::uuid; rid uuid:=current_setting('hist.archive.id')::uuid; op uuid:=current_setting('hist.archive.op')::uuid; r jsonb; denied boolean; att uuid:=current_setting('hist.archive.att')::uuid; meta jsonb;
begin
 r:=public.reserve_toolbox_historian_operation(u,rid,actor,op,repeat('a',64),'save',0,null,'Fictional Hike','2025-02-01T13:00:00Z','2025-02-01T14:00:00Z');
 if r->>'state'<>'pending' then raise exception 'Reservation missing';end if;
 if public.attach_toolbox_historian_document(v,rid,op,'fictionalDoc123') then raise exception 'Cross-unit attachment';end if;
 if not public.attach_toolbox_historian_document(u,rid,op,'fictionalDoc123') then raise exception 'Attachment failed';end if;

 denied:=false;
 begin
  perform public.reserve_toolbox_historian_operation(v,gen_random_uuid(),actor,gen_random_uuid(),repeat('b',64),'save',0,null,'Duplicate','2025-02-01T13:00:00Z','2025-02-01T14:00:00Z');
  insert into public.toolbox_historian_archive(unit_id,id,folder_id,title,starts_at,ends_at,file_id) values(v,gen_random_uuid(),'fictionalFolder789','Duplicate','2025-02-01T13:00:00Z','2025-02-01T14:00:00Z','fictionalDoc123');
 exception when unique_violation then denied:=true;end;
 if not denied then raise exception 'Duplicate Google document permitted';end if;
 if public.get_historian_attendance_snapshot(u,att)->>'guest_attendance_recorded' <> 'true' then raise exception 'Recorded zero guests not distinguished';end if;
 meta:=jsonb_build_object('document_name','Original Calendar Event','title','Fictional Hike','starts_at','2025-02-01T13:00:00Z','ends_at','2025-02-01T14:00:00Z','status','published','attendance_unavailable',false,'attendance_id',att,'attendance_version',1,'scout_count',1,'adult_count',1);
 if (public.get_historian_attendance_snapshot(u,att)->'attendees') is distinct from '[{"display_name":"Fictional Scout","member_type":"youth"},{"display_name":"Fictional Adult","member_type":"adult"}]'::jsonb or public.get_historian_attendance_snapshot(v,att) is not null then raise exception 'Attendance snapshot scope or names invalid';end if;
 denied:=false;
 begin perform public.stage_toolbox_historian_operation(u,rid,op,meta||'{"narrative":"must not persist"}'::jsonb,null);exception when others then denied:=true;end;
 if not denied then raise exception 'Narrative entered index';end if;
 if not public.stage_toolbox_historian_operation(u,rid,op,meta,null) then raise exception 'Stage failed';end if;
 denied:=false;
 begin perform public.claim_toolbox_historian_recovery(u,rid,op,0);exception when others then denied:=true;end;
 if not denied then raise exception 'Active operation lease was overridden';end if;
 update public.toolbox_historian_archive set operation_expires=clock_timestamp()-interval '1 second' where unit_id=u and id=rid;
 denied:=false;
 begin perform public.claim_toolbox_historian_recovery(v,rid,op,0);exception when others then denied:=true;end;
 if not denied then raise exception 'Cross-unit recovery accepted';end if;
 r:=public.claim_toolbox_historian_recovery(u,rid,op,0);
 if r->'pending_metadata' is distinct from meta then raise exception 'Recovered intent lost';end if;
 r:=public.finish_toolbox_historian_operation(u,rid,op,'fictionalRev1',meta);

 if r->>'title'<>'Fictional Hike' or r->>'state'<>'ready' or (r->>'version')::int<>1 or r->>'pending_operation' is not null then raise exception 'Finish failed';end if;
 denied:=false;
 begin perform public.reserve_toolbox_historian_operation(u,rid,actor,gen_random_uuid(),repeat('b',64),'save',0,null,'Stale edit','2025-02-01T13:00:00Z','2025-02-01T14:00:00Z');exception when others then denied:=true;end;
 if not denied then raise exception 'Stale edit accepted';end if;
 denied:=false;
 begin update public.toolbox_google_feature_folders set folder_id='fictionalFolder456' where unit_id=u;exception when check_violation then denied:=true;end;
 if not denied then raise exception 'Occupied folder could be changed';end if;

 op:=gen_random_uuid();
 perform public.reserve_toolbox_historian_operation(u,rid,actor,op,repeat('d',64),'save',1,null,'Fictional Hike','2025-02-01T13:00:00Z','2025-02-01T14:00:00Z');
 if not public.stage_toolbox_historian_operation(u,rid,op,meta,'fictionalRev1') then raise exception 'Edit staging failed';end if;
 r:=public.release_toolbox_historian_operation(u,rid,op);
 if r->>'state'<>'ready' or (r->>'version')::int<>1 or r->>'pending_operation' is not null or r->>'google_revision'<>'fictionalRev1' then raise exception 'Release changed saved version';end if;
 op:=gen_random_uuid();
 perform public.reserve_toolbox_historian_operation(u,rid,actor,op,repeat('c',64),'trash',1,null,'Fictional Hike','2025-02-01T13:00:00Z','2025-02-01T14:00:00Z');
 r:=public.finish_toolbox_historian_operation(u,rid,op,null,null);
 if r->>'state'<>'trashed' or (r->>'version')::int<>2 then raise exception 'Trash did not finalize';end if;
end;$$;
reset role;
do $$
declare u uuid:=current_setting('hist.archive.unit')::uuid; rid uuid:=current_setting('hist.archive.id')::uuid; att uuid:=current_setting('hist.archive.att')::uuid;
begin
 update public.toolbox_historian_archive set state='ready',attendance_dirty=false where unit_id=u and id=rid;
 update public.toolbox_attendance set version=version+1 where id=att and unit_id=u;
 if not (select attendance_dirty from public.toolbox_historian_archive where unit_id=u and id=rid) then raise exception 'Attendance correction did not enqueue synchronization';end if;
end;$$;
rollback;
