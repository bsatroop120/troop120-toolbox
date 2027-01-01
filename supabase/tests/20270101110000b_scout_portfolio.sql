begin;
do $$
declare u uuid; a uuid:=gen_random_uuid(); s uuid; other_id uuid:=gen_random_uuid(); kind text;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into auth.users(id,email) values(a,a::text||'@example.invalid');
 insert into public.profiles(id,display_name) values(a,'Fictional Portfolio Scout');
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Portfolio Scout','youth',true) returning id into s;
 insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,s);
 insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,'scout');
 perform set_config('portfolio.test.unit',u::text,true);
 perform set_config('portfolio.test.scout',s::text,true);
 perform set_config('portfolio.test.expected',case when to_regprocedure('toolbox_private.attendance_opportunities(uuid,date,date)') is not null then '3' else '2' end,true);
 perform set_config('request.jwt.claim.sub',a::text,true);
 foreach kind in array array['present','absent','excused','unmarked','future','Committee Meeting','plc'] loop
  insert into public.toolbox_attendance(unit_id,event_date,event_type,title,roster) values
   (u,case when kind='future' then current_date+2 else current_date-2 end,case when kind='plc' then 'plc' else 'campout' end,
   'Portfolio test '||kind,jsonb_build_array(jsonb_build_object('member_id',s,'status',case when kind in ('absent','excused','unmarked') then kind else 'present' end),
    jsonb_build_object('member_id',other_id,'status','present','display_name','PRIVATE ROSTER')));
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('portfolio.test.unit')::uuid; s uuid:=current_setting('portfolio.test.scout')::uuid; r jsonb;
begin
 r:=public.get_toolbox_scout_portfolio_attendance(u,s);
 if jsonb_array_length(r->'rows') is distinct from current_setting('portfolio.test.expected')::int or r::text like '%PRIVATE ROSTER%' or r::text like '%member_id%'
 then raise exception 'Incorrect personal attendance';end if;
 begin perform public.get_toolbox_scout_portfolio_attendance(gen_random_uuid(),s);raise exception 'Cross-unit read';exception when insufficient_privilege then null;end;
 begin perform public.get_toolbox_scout_portfolio_attendance(u,gen_random_uuid());raise exception 'Unlinked read';exception when insufficient_privilege then null;end;
end;$$;
rollback;
