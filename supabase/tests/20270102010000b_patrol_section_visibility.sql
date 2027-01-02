begin;
do $$
declare u uuid; other uuid; p uuid; q uuid; foreign_p uuid; s uuid; t uuid; parent_member uuid; admin_member uuid; a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); items jsonb; button jsonb; all_button jsonb; scoped jsonb; empty_section jsonb;
begin
 insert into public.units(name,slug) values('Patrol resource fixture','patrol-resources-'||gen_random_uuid()) returning id into u;
 insert into public.units(name,slug) values('Other unit fixture','patrol-other-'||gen_random_uuid()) returning id into other;
 insert into public.patrols(unit_id,name) values(u,'Alpha Patrol') returning id into p;
 insert into public.patrols(unit_id,name) values(u,'Beta Patrol') returning id into q;
 insert into public.patrols(unit_id,name) values(other,'Foreign Patrol') returning id into foreign_p;
 insert into public.members(unit_id,display_name,member_type) values(u,'Alpha Scout','youth') returning id into s;
 insert into public.members(unit_id,display_name,member_type) values(u,'Beta Scout','youth') returning id into t;
 insert into public.members(unit_id,display_name,member_type) values(u,'Guardian','adult') returning id into parent_member;
 insert into public.members(unit_id,display_name,member_type) values(u,'Admin','adult') returning id into admin_member;
 insert into public.patrol_members(unit_id,patrol_id,member_id) values(u,p,s),(u,q,t);
 insert into auth.users(id,email) values(a,a::text||'@example.invalid'),(b,b::text||'@example.invalid'),(c,c::text||'@example.invalid'),(d,d::text||'@example.invalid');
 insert into public.profiles(id,display_name) values(a,'Alpha'),(b,'Beta'),(c,'Guardian'),(d,'Admin');
 insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,s),(b,u,t),(c,u,parent_member),(d,u,admin_member);
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values(u,parent_member,s,'guardian'),(u,parent_member,t,'guardian');
 insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,'scout'),(b,u,'scout'),(c,u,'parent'),(d,u,'admin');
 insert into toolbox_private.scout_account_consent_events(unit_id,adult_member_id,scout_member_id,decision,notice_version) values(u,parent_member,s,'confirmed','scout-account-pilot-v1'),(u,parent_member,t,'confirmed','scout-account-pilot-v1');
 button:=jsonb_build_object('id',gen_random_uuid(),'label','Selected Guide','kind','website','target','https://example.invalid/selected','icon','link','hidden',false,'roles',jsonb_build_array('everyone'),'display','page','patrolIds',jsonb_build_array(p));
 all_button:=(button-'patrolIds')||jsonb_build_object('id',gen_random_uuid(),'label','All Guide','target','https://example.invalid/all');
 items:=jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'anchor','patrols','label','Patrols','icon','people','hidden',false,'roles',jsonb_build_array('everyone'),'sections',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'label','Sites & Resources','builtin','patrol-sites','hidden',false,'display','both','buttons',jsonb_build_array(button,all_button)))));
 scoped:=jsonb_build_object('id',gen_random_uuid(),'label','Alpha Only Section','hidden',false,'display','page','patrolIds',jsonb_build_array(p),'buttons',jsonb_build_array(
   (all_button||jsonb_build_object('id',gen_random_uuid(),'label','Alpha Section Guide','target','https://example.invalid/alpha-section')),
   (button||jsonb_build_object('id',gen_random_uuid(),'label','Disjoint Guide','target','https://example.invalid/disjoint','patrolIds',jsonb_build_array(q)))));
 empty_section:=jsonb_build_object('id',gen_random_uuid(),'label','Empty All Section','hidden',false,'display','page','buttons','[]'::jsonb);
 items:=jsonb_set(items,'{0,sections}',items#>'{0,sections}'||jsonb_build_array(scoped,empty_section));
 perform toolbox_private.validate_admin_layout(u,items);
 begin perform toolbox_private.validate_admin_layout(u,jsonb_set(items,'{0,sections,1,patrolIds}',jsonb_build_array(foreign_p)));raise exception 'Foreign section patrol accepted';exception when invalid_parameter_value then null;end;
 begin perform toolbox_private.validate_admin_layout(u,jsonb_set(items,'{0,sections,1,display}','"both"'));raise exception 'Global section assignment accepted';exception when invalid_parameter_value then null;end;
 begin perform toolbox_private.validate_admin_layout(u,jsonb_set(items,'{0,sections,1,patrolIds}','[]'));raise exception 'Empty section scope accepted';exception when invalid_parameter_value then null;end;
 begin perform toolbox_private.validate_admin_layout(u,jsonb_set(items,'{0,sections,0,buttons,0,patrolIds}',jsonb_build_array(foreign_p)));raise exception 'Foreign patrol accepted';exception when invalid_parameter_value then null;end;
 begin perform toolbox_private.validate_admin_layout(u,jsonb_set(items,'{0,sections,0,buttons,0,display}','"both"'));raise exception 'Global navigation assignment accepted';exception when invalid_parameter_value then null;end;
 insert into public.patrols(unit_id,name) values(u,'New Patrol');
 perform set_config('patrol_resource.u',u::text,true);perform set_config('patrol_resource.other',other::text,true);
 perform set_config('patrol_resource.a',a::text,true);perform set_config('patrol_resource.b',b::text,true);perform set_config('patrol_resource.c',c::text,true);perform set_config('patrol_resource.d',d::text,true);perform set_config('patrol_resource.items',items::text,true);perform set_config('patrol_resource.p',p::text,true);
end; $$;
set local role authenticated;
do $$
declare u uuid:=current_setting('patrol_resource.u')::uuid;items jsonb:=current_setting('patrol_resource.items')::jsonb;r jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('patrol_resource.d'),true);
 perform public.save_toolbox_admin_navigation_layout(u,0,items);
 r:=public.get_toolbox_admin_navigation_layout(u,true);
 if jsonb_array_length(r->'patrols')<>3 or r->'items'<>items then raise exception 'Admin layout or patrol options not preserved';end if;
 perform set_config('request.jwt.claim.sub',current_setting('patrol_resource.a'),true);
 r:=public.get_toolbox_admin_navigation_layout(u,false);
 if r::text not like '%Selected Guide%' or r::text not like '%All Guide%' or r::text not like '%Alpha Section Guide%' or r::text not like '%Empty All Section%' or r::text like '%Disjoint Guide%' or r?'patrols' then raise exception 'Authorized Scout scope missing';end if;
 begin perform public.save_toolbox_admin_navigation_layout(u,1,items);raise exception 'Scout write allowed';exception when insufficient_privilege then null;when raise_exception then if sqlerrm<>'Unit administration permission required' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',current_setting('patrol_resource.b'),true);
 r:=public.get_toolbox_admin_navigation_layout(u,false);
 if r::text like '%Selected Guide%' or r::text like '%example.invalid/selected%' or r::text like '%Alpha Only Section%' or r::text like '%alpha-section%' or r::text not like '%Empty All Section%' or r::text not like '%All Guide%' then raise exception 'Other patrol received selected destination';end if;
 perform set_config('request.jwt.claim.sub',current_setting('patrol_resource.c'),true);
 r:=public.get_toolbox_admin_navigation_layout(u,false);
 if r::text not like '%Selected Guide%' or r::text not like '%All Guide%' or r::text not like '%Alpha Section Guide%' or r::text like '%Disjoint Guide%' then raise exception 'Linked parent scope missing';end if;
 begin perform public.get_toolbox_admin_navigation_layout(current_setting('patrol_resource.other')::uuid,false);raise exception 'Cross-unit layout allowed';exception when insufficient_privilege then null;end;
end; $$;
rollback;
