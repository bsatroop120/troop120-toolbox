-- 075B: Synthetic dashboard metadata, publication state and privacy checks.
begin;
do $$
declare u uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('report_card.unit',u::text,true);
 foreach mode in array array['admin','leader','parent','scout','inactive','outsider'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(actor,'Fictional Report Card '||mode);
  if mode<>'outsider' then
   insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Fictional Report Card '||mode,case when mode='scout' then 'youth' else 'adult' end,mode<>'inactive') returning id into member;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
   insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode='inactive' then 'admin' else mode end);
   if mode='scout' then perform set_config('report_card.scout_member',member::text,true);end if;
  end if;
  perform set_config('report_card.'||mode,actor::text,true);
 end loop;
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('report_card.unit')::uuid; d jsonb; mode text; denied boolean; rid uuid;
begin
 if has_function_privilege('anon','public.get_toolbox_dashboard_advancement_report(uuid)','EXECUTE')
 or has_table_privilege('authenticated','public.toolbox_scoutbook_reports','SELECT,INSERT,UPDATE,DELETE')
 or has_table_privilege('authenticated','public.toolbox_scoutbook_advancement','SELECT,INSERT,UPDATE,DELETE')
 then raise exception 'FAIL: report card grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('report_card.admin'),true);
 d:=public.get_toolbox_dashboard_advancement_report(u);
 if d is null or (d->>'has_report')::boolean or (d->>'has_published_data')::boolean then raise exception 'FAIL: empty report';end if;
 d:=public.save_toolbox_scoutbook_report(u,'Troop0000BIAR_20260101.csv',E'A,B\nFictional,Private',null);
 rid:=(d->>'id')::uuid;perform set_config('report_card.report_id',rid::text,true);
 foreach mode in array array['admin','leader','parent','scout'] loop
  perform set_config('request.jwt.claim.sub',current_setting('report_card.'||mode),true);
  d:=public.get_toolbox_dashboard_advancement_report(u);
  if (d->>'has_report')::boolean is distinct from true or d->>'filename' is distinct from 'Troop0000BIAR_20260101.csv' or d->>'uploaded_at' is null
   or (d->>'current_published')::boolean or (d->>'has_published_data')::boolean
   or (select count(*) from jsonb_object_keys(d))<>5
  then raise exception 'FAIL: dashboard metadata %',mode;end if;
  if mode<>'admin' then
   denied:=false;
   begin perform public.download_toolbox_scoutbook_report(u,rid);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: report contents disclosed';end if;
  end if;
 end loop;
 foreach mode in array array['inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('report_card.'||mode),true);
  denied:=false;
  begin perform public.get_toolbox_dashboard_advancement_report(u);exception when raise_exception then if sqlerrm<>'Active troop membership required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized metadata %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('report_card.admin'),true);
 denied:=false;
 begin perform public.get_toolbox_dashboard_advancement_report(gen_random_uuid());exception when raise_exception then if sqlerrm<>'Active troop membership required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: cross unit';end if;
end;
$$;
reset role;
insert into public.toolbox_scoutbook_advancement(unit_id,scout_id,bsa_id,report_id,source_uploaded_at,snapshot)
select r.unit_id,current_setting('report_card.scout_member')::uuid,'123456789',r.id,r.uploaded_at,'{"rank_rows":[],"badge_rows":[]}'::jsonb
from public.toolbox_scoutbook_reports r where r.unit_id=current_setting('report_card.unit')::uuid;
set local role authenticated;
do $$
declare u uuid:=current_setting('report_card.unit')::uuid; d jsonb; rid uuid:=current_setting('report_card.report_id')::uuid; mode text;
begin
 perform set_config('request.jwt.claim.sub',current_setting('report_card.parent'),true);
 d:=public.get_toolbox_dashboard_advancement_report(u);
 if not (d->>'current_published')::boolean or not (d->>'has_published_data')::boolean then raise exception 'FAIL: current publication';end if;
 perform set_config('request.jwt.claim.sub',current_setting('report_card.admin'),true);
 d:=public.save_toolbox_scoutbook_report(u,'Fictional private name.csv','A,B',rid);rid:=(d->>'id')::uuid;
 d:=public.get_toolbox_dashboard_advancement_report(u);
 if d->>'filename' is distinct from 'Fictional private name.csv' or (d->>'current_published')::boolean or not (d->>'has_published_data')::boolean then raise exception 'FAIL: replaced report state';end if;
 foreach mode in array array['leader','parent','scout'] loop
  perform set_config('request.jwt.claim.sub',current_setting('report_card.'||mode),true);
  d:=public.get_toolbox_dashboard_advancement_report(u);
  if d->>'filename' is not null or not (d->>'has_report')::boolean or d->>'uploaded_at' is null then raise exception 'FAIL: arbitrary filename privacy %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('report_card.admin'),true);
 perform public.remove_toolbox_scoutbook_report(u,rid);
 d:=public.get_toolbox_dashboard_advancement_report(u);
 if (d->>'has_report')::boolean or (d->>'current_published')::boolean or not (d->>'has_published_data')::boolean then raise exception 'FAIL: removed report state';end if;
end;
$$;
reset role;
rollback;
