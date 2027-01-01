begin;
do $test$
declare u uuid; other_unit uuid; candidate jsonb; layout jsonb;
 base_layout jsonb:='[{"id":"00000000-0000-4000-8000-000000000001","label":"Fictional resource page","icon":"book","hidden":false,"roles":["everyone"],"sections":[{"id":"00000000-0000-4000-8000-000000000002","label":"Resources","display":"page","hidden":false,"buttons":[]}]}]';
begin
 if exists(select 1 from toolbox_private.admin_navigation_layout l,jsonb_array_elements(l.items) i,jsonb_array_elements(i->'sections') s,jsonb_array_elements(s->'buttons') b where b->>'native'='trip-archive' and b->>'label'='Trip Details Archive') then
  raise exception 'Old native archive label remains';
 end if;
 insert into public.units(name,slug) values('Fictional history unit','fictional-history-navigation') returning id into u;
 insert into public.units(name,slug) values('Fictional other history unit','fictional-other-history-navigation') returning id into other_unit;
 candidate:='{"id":"00000000-0000-4000-8000-000000000003","label":"Trip Planner","kind":"tool","target":"trip-planner","native":"trip-planner","icon":"pack","roles":["everyone"],"hidden":false,"display":"page"}';
 layout:=jsonb_set(base_layout,'{0,sections,0,buttons}',jsonb_build_array(candidate));
 perform toolbox_private.validate_admin_layout(u,layout);
 perform toolbox_private.validate_admin_layout(other_unit,layout);
 begin
  perform toolbox_private.validate_admin_layout(u,jsonb_set(base_layout,'{0,sections,0,buttons}',jsonb_build_array(candidate,candidate||'{"id":"00000000-0000-4000-8000-000000000004"}'::jsonb)));
  raise exception 'Duplicate native Trip Planner accepted';
 exception when invalid_parameter_value then null; end;
 candidate:=candidate-'native'||'{"label":"Administrator-configured planner","hidden":true}'::jsonb;
 perform toolbox_private.validate_admin_layout(u,jsonb_set(base_layout,'{0,sections,0,buttons}',jsonb_build_array(candidate)));
 candidate:=candidate||'{"target":"trip-archive","native":"trip-archive","label":"Custom archive label"}'::jsonb;
 perform toolbox_private.validate_admin_layout(u,jsonb_set(base_layout,'{0,sections,0,buttons}',jsonb_build_array(candidate)));
end;
$test$;
rollback;
