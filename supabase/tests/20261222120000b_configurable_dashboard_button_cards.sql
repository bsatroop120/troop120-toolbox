begin;
do $$
declare buttons jsonb; items jsonb; i integer; rejected boolean:=false;
begin
  buttons:='[]'::jsonb;
  for i in 1..4 loop
    buttons:=buttons||jsonb_build_array(jsonb_build_object(
      'id',lpad(i::text,8,'0')||'-0000-4000-8000-'||lpad(i::text,12,'0'),
      'label','Card '||i,'icon','file','hidden',false,'roles',jsonb_build_array('everyone'),
      'kind','website','target','https://example.invalid/'||i,'dashboard',true,'dashboardOrder',i));
  end loop;
  items:=jsonb_build_array(jsonb_build_object(
    'id','00000000-0000-4000-8000-000000000001','label','Dashboard','icon','home',
    'roles',jsonb_build_array('everyone'),'hidden',false,'anchor','dashboard',
    'sections',jsonb_build_array(jsonb_build_object(
      'id','00000000-0000-4000-8000-000000000002','label','Announcements','hidden',false,
      'display','both','builtin','announcements','buttons',buttons))));
  perform toolbox_private.validate_admin_layout('00000000-0000-4000-8000-000000000099'::uuid,items);
  buttons:=buttons||jsonb_build_array(jsonb_build_object(
    'id','00000005-0000-4000-8000-000000000005','label','Card 5','icon','file','hidden',false,
    'roles',jsonb_build_array('everyone'),'kind','website','target','https://example.invalid/5',
    'dashboard',true,'dashboardOrder',1));
  items:=jsonb_set(items,'{0,sections,0,buttons}',buttons);
  begin
    perform toolbox_private.validate_admin_layout('00000000-0000-4000-8000-000000000099'::uuid,items);
  exception when invalid_parameter_value then rejected:=true;
  end;
  if not rejected then raise exception 'Fifth Dashboard card was not rejected'; end if;
  rejected:=false;
  buttons:=buttons-4;
  items:=jsonb_set(items,'{0,sections,0,buttons}',buttons);
  items:=jsonb_set(items,'{0,sections}',items#>'{0,sections}'||jsonb_build_array(jsonb_build_object(
    'id','00000009-0000-4000-8000-000000000009','label','PLC Agenda','hidden',false,
    'display','both','builtin','plc-agenda','buttons','[]'::jsonb)));
  begin
    perform toolbox_private.validate_admin_layout('00000000-0000-4000-8000-000000000099'::uuid,items);
  exception when invalid_parameter_value then rejected:=true;
  end;
  if not rejected then raise exception 'Retired protected PLC Agenda Dashboard section was accepted'; end if;
end $$;
rollback;
