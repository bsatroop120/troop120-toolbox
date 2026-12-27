begin;
do $$
declare u uuid; v uuid; actor uuid:=gen_random_uuid(); rid uuid:=gen_random_uuid(); op uuid:=gen_random_uuid();
begin
 insert into public.units(name,slug) values('Fictional history archive','fictional-historian-archive') returning id into u;
 insert into public.units(name,slug) values('Fictional other archive','fictional-historian-archive-other') returning id into v;
 insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@example.invalid',now());
 insert into public.toolbox_google_feature_folders(unit_id,feature_code,version,folder_id,folder_name,shared_drive,verified_at,updated_by)
 values(u,'historian',1,'fictionalFolder123','Test folder',true,now(),actor);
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
 then raise exception 'Unexpected direct history privilege';end if;
end;$$;
set local role service_role;
do $$
declare u uuid:=current_setting('hist.archive.unit')::uuid; v uuid:=current_setting('hist.archive.other')::uuid; actor uuid:=current_setting('hist.archive.actor')::uuid; rid uuid:=current_setting('hist.archive.id')::uuid; op uuid:=current_setting('hist.archive.op')::uuid; r jsonb; denied boolean;
begin
 r:=public.reserve_toolbox_historian_operation(u,rid,actor,op,repeat('a',64),'save',0,null,'Fictional Hike','2025-02-01T13:00:00Z','2025-02-01T14:00:00Z');
 if r->>'state'<>'pending' then raise exception 'Reservation missing';end if;
 if public.attach_toolbox_historian_document(v,rid,op,'fictionalDoc123') then raise exception 'Cross-unit attachment';end if;
 if not public.attach_toolbox_historian_document(u,rid,op,'fictionalDoc123') then raise exception 'Attachment failed';end if;
 r:=public.finish_toolbox_historian_operation(u,rid,op,'fictionalRev1','{"title":"Fictional Hike","starts_at":"2025-02-01T13:00:00Z","ends_at":"2025-02-01T14:00:00Z","status":"published","attendance_unavailable":true}'::jsonb);
 if r->>'state'<>'ready' or (r->>'version')::int<>1 or r->>'pending_operation' is not null then raise exception 'Finish failed';end if;
 denied:=false;
 begin perform public.reserve_toolbox_historian_operation(u,rid,actor,gen_random_uuid(),repeat('b',64),'save',0,null,'Stale edit','2025-02-01T13:00:00Z','2025-02-01T14:00:00Z');exception when others then denied:=true;end;
 if not denied then raise exception 'Stale edit accepted';end if;
 denied:=false;
 begin update public.toolbox_google_feature_folders set folder_id='fictionalFolder456' where unit_id=u;exception when check_violation then denied:=true;end;
 if not denied then raise exception 'Occupied folder could be changed';end if;
 op:=gen_random_uuid();
 perform public.reserve_toolbox_historian_operation(u,rid,actor,op,repeat('c',64),'trash',1,null,'Fictional Hike','2025-02-01T13:00:00Z','2025-02-01T14:00:00Z');
 r:=public.finish_toolbox_historian_operation(u,rid,op,null,null);
 if r->>'state'<>'trashed' or (r->>'version')::int<>2 then raise exception 'Trash did not finalize';end if;
end;$$;
reset role;
rollback;
