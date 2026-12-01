-- 083B: Fictional fixtures only; verify independent dates and metadata privacy.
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
declare u uuid:=current_setting('report_card.unit')::uuid; d jsonb; mode text; denied boolean; a jsonb; m jsonb;
begin
 if has_function_privilege('anon','public.get_toolbox_dashboard_sb_report_dates(uuid)','EXECUTE')
 or has_function_privilege('service_role','public.get_toolbox_dashboard_sb_report_dates(uuid)','EXECUTE')
 then raise exception 'FAIL: unauthorized RPC grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('report_card.admin'),true);
 d:=public.get_toolbox_dashboard_sb_report_dates(u);
 if d is distinct from jsonb_build_object('advancement_uploaded_at',null,'merit_badge_uploaded_at',null) then raise exception 'FAIL: empty dates';end if;
 a:=public.save_toolbox_scoutbook_report(u,'Fictional advancement.csv','A,B',null);
 d:=public.get_toolbox_dashboard_sb_report_dates(u);
 if d->>'advancement_uploaded_at' is distinct from a->>'uploaded_at' or d->>'merit_badge_uploaded_at' is not null then raise exception 'FAIL: advancement only';end if;
 m:=public.save_toolbox_scoutbook_mb_report(u,'Fictional merit badge.csv','A,B',null);
 foreach mode in array array['admin','leader','parent','scout'] loop
  perform set_config('request.jwt.claim.sub',current_setting('report_card.'||mode),true);
  d:=public.get_toolbox_dashboard_sb_report_dates(u);
  if d is distinct from jsonb_build_object('advancement_uploaded_at',a->'uploaded_at','merit_badge_uploaded_at',m->'uploaded_at')
  then raise exception 'FAIL: date-only metadata %',mode;end if;
 end loop;
 foreach mode in array array['inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('report_card.'||mode),true);
  denied:=false;
  begin perform public.get_toolbox_dashboard_sb_report_dates(u);exception when raise_exception then if sqlerrm<>'Active troop membership required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized metadata %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('report_card.admin'),true);
 denied:=false;
 begin perform public.get_toolbox_dashboard_sb_report_dates(gen_random_uuid());exception when raise_exception then if sqlerrm<>'Active troop membership required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: cross unit';end if;
 perform public.remove_toolbox_scoutbook_report(u,(a->>'id')::uuid);
 d:=public.get_toolbox_dashboard_sb_report_dates(u);
 if d->>'advancement_uploaded_at' is not null or d->>'merit_badge_uploaded_at' is distinct from m->>'uploaded_at' then raise exception 'FAIL: merit badge only';end if;
end;
$$;
reset role;
rollback;
