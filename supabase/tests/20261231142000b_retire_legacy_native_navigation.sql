begin;
do $test$
declare
 u uuid; other_unit uuid; key text; candidate jsonb; layout jsonb;
 base_layout jsonb:='[{"id":"00000000-0000-4000-8000-000000000001","label":"Fictional resource page","icon":"book","hidden":false,"roles":["everyone"],"sections":[{"id":"00000000-0000-4000-8000-000000000002","label":"Resources","display":"page","hidden":false,"buttons":[]}]}]';
begin
 if exists(select 1 from toolbox_private.admin_navigation_layout l,
  jsonb_array_elements(l.items) i,jsonb_array_elements(i->'sections') s,jsonb_array_elements(s->'buttons') b
  where b->>'native' in ('meeting-plans','committee-minutes','camping-gear','electronic-use-policy'))
 then raise exception 'Retired native button remains'; end if;
 insert into public.units(name,slug) values('Fictional retirement unit','fictional-retirement-unit') returning id into u;
 insert into public.units(name,slug) values('Fictional other unit','fictional-other-retirement-unit') returning id into other_unit;
 foreach key in array array['meeting-plans','committee-minutes','camping-gear','electronic-use-policy'] loop
  candidate:=jsonb_build_object('id','00000000-0000-4000-8000-000000000003','label','Administrator-created replacement','kind','tool','target',key,'icon','file','roles',jsonb_build_array('everyone'),'hidden',false,'display','page');
  layout:=jsonb_set(base_layout,'{0,sections,0,buttons}',jsonb_build_array(candidate));
  -- Non-native destinations are deliberately still valid for both units.
  perform toolbox_private.validate_admin_layout(u,layout);
  perform toolbox_private.validate_admin_layout(other_unit,layout);
  begin
   perform toolbox_private.validate_admin_layout(u,jsonb_set(base_layout,'{0,sections,0,buttons}',jsonb_build_array(candidate||jsonb_build_object('native',key))));
   raise exception 'Retired native identity accepted: %',key;
  exception when invalid_parameter_value then null; end;
  -- A previously assigned Dashboard card keeps its ID and destination,
  -- even when its original section only appears on the page.
  candidate:=candidate||jsonb_build_object('display','dashboard','dashboard',true,'dashboardOrder',1);
  perform toolbox_private.validate_admin_layout(u,jsonb_set(base_layout,'{0,sections,0,buttons}',jsonb_build_array(candidate)));
  begin
   perform toolbox_private.validate_admin_layout(u,jsonb_set(base_layout,'{0,sections,0,buttons}',jsonb_build_array(candidate-'dashboard'-'dashboardOrder')));
   raise exception 'Dashboard-only location accepted without a Dashboard assignment';
  exception when invalid_parameter_value then null; end;
 end loop;
 -- Remaining built-ins remain valid native identities, including a page-managed card.
 candidate:=jsonb_build_object('id','00000000-0000-4000-8000-000000000003','label','Annual Calendar','kind','tool','target','annual-calendar','native','annual-calendar','icon','calendar','roles',jsonb_build_array('everyone'),'hidden',false,'display','page');
 perform toolbox_private.validate_admin_layout(u,jsonb_set(base_layout,'{0,sections,0,buttons}',jsonb_build_array(candidate)));
end;
$test$;
rollback;
