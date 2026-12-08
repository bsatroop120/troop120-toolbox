-- Fictional description text only; rollback every fixture.
begin;
do $$
declare u uuid; a uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); m uuid; e text;
begin
 select id into strict u from public.units where slug='troop-120';
 select edition into strict e from public.toolbox_merit_badge_library_editions where unit_id=u and badge_key='camping' and is_current;
 insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now()),(outsider,outsider::text||'@example.invalid',now());
 insert into public.profiles(id,display_name) values(a,'Fictional text admin'),(outsider,'Fictional outsider');
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional text admin','adult',true) returning id into m;
 insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
 insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,'admin');
 perform set_config('mbtext.u',u::text,true);perform set_config('mbtext.a',a::text,true);perform set_config('mbtext.outsider',outsider::text,true);perform set_config('mbtext.e',e,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('mbtext.u')::uuid; e text:=current_setting('mbtext.e'); r jsonb; d jsonb; rows jsonb; denied boolean; original jsonb; revision text;
begin
 if has_table_privilege('authenticated','toolbox_private.merit_badge_requirement_text','SELECT,INSERT,UPDATE,DELETE') or has_function_privilege('anon','public.get_toolbox_merit_badge_requirement_text(uuid,text)','EXECUTE') then raise exception 'FAIL: grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('mbtext.outsider'),true);
 denied:=false;begin perform public.get_toolbox_merit_badge_requirement_text(u,e);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: outsider read';end if;
 denied:=false;begin perform public.set_toolbox_merit_badge_requirement_text(u,e,null,null,false,null);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: outsider write';end if;
 perform set_config('request.jwt.claim.sub',current_setting('mbtext.a'),true);
 select x into strict original from jsonb_array_elements(public.get_toolbox_merit_badge_library(u,false)) x where x->>'edition'=e;
 select jsonb_agg(jsonb_build_object('id',q->>'id','number',q->>'number','description','Fictional test instruction for requirement '||(q->>'id'))) into rows from jsonb_array_elements(original->'requirements') q;
 d:=public.get_toolbox_merit_badge_requirement_text(u,e);
 if d->>'revision' is not null then raise exception 'FAIL: unexpected prepublished text';end if;
 denied:=false;begin perform public.set_toolbox_merit_badge_requirement_text(u,e,rows,'fictional test authorization',false,null);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: missing attestation';end if;
 denied:=false;begin perform public.set_toolbox_merit_badge_requirement_text(u,e,rows-'0'::int,'fictional test authorization',true,null);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: incomplete edition';end if;
 denied:=false;begin perform public.set_toolbox_merit_badge_requirement_text(u,e,jsonb_set(rows,'{0,number}','"wrong"'::jsonb),'fictional test authorization',true,null);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: wrong requirement label';end if;
 r:=public.set_toolbox_merit_badge_requirement_text(u,e,rows,'fictional test authorization',true,null);
 d:=public.get_toolbox_merit_badge_requirement_text(u,e);
 revision:=d->>'revision';
 if r->>'published'<>'true' or revision is null or (select count(*) from jsonb_object_keys(d->'descriptions'))<>jsonb_array_length(rows) then raise exception 'FAIL: published full edition';end if;
 if not exists(select 1 from jsonb_array_elements(public.get_toolbox_merit_badge_library(u,false)) x where x=original) then raise exception 'FAIL: structural library changed';end if;
 denied:=false;begin perform public.set_toolbox_merit_badge_requirement_text(u,e,null,null,false,null);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: stale withdrawal';end if;
 perform public.set_toolbox_merit_badge_requirement_text(u,e,null,null,false,revision);
 if public.get_toolbox_merit_badge_requirement_text(u,e)->>'revision' is not null then raise exception 'FAIL: withdrawal';end if;
end;$$;
reset role;
rollback;
