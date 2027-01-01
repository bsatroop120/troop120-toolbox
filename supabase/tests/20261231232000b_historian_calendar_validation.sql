begin;
do $$
declare u uuid; v uuid; actor uuid:=gen_random_uuid(); rid uuid:=gen_random_uuid(); op uuid:=gen_random_uuid();
 t timestamptz:=now(); d timestamptz:=now()-interval '2 years'; lo date:=make_date(toolbox_private.annual_scouting_year(now())-1,8,1);
 a text:='scoutbook:'||repeat('a',64); b text:='google:'||repeat('b',64); c text:='google:'||repeat('c',64); x text:='scoutbook:'||repeat('d',64); f text:='scoutbook:'||repeat('e',64); z text:='google:'||repeat('f',64); ev jsonb;
begin
 insert into public.units(name,slug) values('History validation fixture','history-validation-fixture') returning id into u;
 insert into public.units(name,slug) values('Other history fixture','history-validation-other') returning id into v;
 insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@example.invalid',now());
 insert into public.toolbox_google_feature_folders(unit_id,feature_code,version,folder_id,folder_name,shared_drive,verified_at,updated_by)
 values(u,'historian',1,'fictionalFolder123','Test folder',true,now(),actor);
 insert into public.toolbox_scoutbook_calendar_events(unit_id,enabled,events,refreshed_at) values(u,true,'[]',t)
 on conflict(unit_id) do update set enabled=true,events='[]',refreshed_at=t;
 insert into public.toolbox_google_calendar_events(unit_id,enabled,events,refreshed_at) values(u,true,'[]',t)
 on conflict(unit_id) do update set enabled=true,events='[]',refreshed_at=t;
 insert into toolbox_private.annual_calendar_snapshots(unit_id,source,window_start,window_end,events,refreshed_at)
 values(u,'scoutbook',lo,(lo+interval '3 years')::date,'[]',t),(u,'google',lo,(lo+interval '3 years')::date,'[]',t);
 ev:=jsonb_build_object('title','Fictional camp','source','scoutbook','event_key',a,'starts_at',d,'ends_at',d+interval '1 hour','all_day',false);
 insert into toolbox_private.annual_calendar_history(unit_id,event_key,starts_at,ends_at,event,last_seen_at)
 values(u,a,d,d+interval '1 hour',ev,t),
 (u,x,d,d+interval '1 hour',ev||jsonb_build_object('event_key',x,'title','Canceled camp'),t),
 (v,f,d,d+interval '1 hour',ev||jsonb_build_object('event_key',f),t);
 insert into toolbox_private.annual_google_calendar_history(unit_id,event_key,starts_at,ends_at,event,last_seen_at)
 values(u,b,d,d+interval '1 hour',ev||jsonb_build_object('event_key',b,'source','google'),t),
 (u,c,d,d+interval '1 hour',ev||jsonb_build_object('event_key',c,'source','google','title','Another camp'),t),
 (u,z,d,d+interval '1 hour',ev||jsonb_build_object('event_key',z,'source','google','title','Rescheduled camp'),t);
 -- A newer current entry blocks stale archived data, even if canceled.
 update public.toolbox_google_calendar_events set events=jsonb_build_array(ev||jsonb_build_object('event_key',z,'source','google','title','Rescheduled camp','starts_at',t+interval '1 day','ends_at',t+interval '2 days')) where unit_id=u;
 perform set_config('hist.validation.unit',u::text,true);
 perform set_config('hist.validation.actor',actor::text,true);
 perform set_config('hist.validation.date',d::text,true);
 perform set_config('hist.validation.rid',rid::text,true);
 perform set_config('hist.validation.op',op::text,true);
end;$$;
set local role service_role;
do $$
declare u uuid:=current_setting('hist.validation.unit')::uuid; actor uuid:=current_setting('hist.validation.actor')::uuid;
 d timestamptz:=current_setting('hist.validation.date')::timestamptz; rid uuid:=current_setting('hist.validation.rid')::uuid; op uuid:=current_setting('hist.validation.op')::uuid;
 k text; r jsonb;
begin
 r:=public.reserve_toolbox_historian_operation(u,rid,actor,op,repeat('a',64),'save',0,'scoutbook:'||repeat('a',64),'Fictional camp',d,d+interval '1 hour');
 if r->>'state'<>'pending' then raise exception 'Archived Scoutbook reservation failed';end if;
 perform public.release_toolbox_historian_operation(u,rid,op);
 foreach k in array array['google:'||repeat('b',64),'scoutbook:'||repeat('d',64),'scoutbook:'||repeat('e',64),'google:'||repeat('f',64)] loop
  begin
   perform public.reserve_toolbox_historian_operation(u,gen_random_uuid(),actor,gen_random_uuid(),repeat('b',64),'save',0,k,'Fixture',d,d+interval '1 hour');
   raise exception 'Invalid event accepted';
  exception when raise_exception then
   if sqlerrm not in ('Select a past, non-canceled event from this unit','A history record already references this calendar event') then raise;end if;
   if k='google:'||repeat('b',64) and sqlerrm<>'A history record already references this calendar event' then raise exception 'Cross-source duplicate not recognized';end if;
  end;
 end loop;
 r:=public.reserve_toolbox_historian_operation(u,gen_random_uuid(),actor,gen_random_uuid(),repeat('c',64),'save',0,'google:'||repeat('c',64),'Another camp',d,d+interval '1 hour');
 if r->>'state'<>'pending' then raise exception 'Archived Google reservation failed';end if;
end;$$;
reset role;
rollback;
