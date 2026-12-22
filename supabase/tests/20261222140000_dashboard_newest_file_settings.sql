do $$
declare
  button jsonb := '{
    "id":"11111111-1111-4111-8111-111111111111",
    "label":"Shared folder",
    "icon":"file",
    "hidden":false,
    "kind":"google-folder",
    "target":"https://drive.google.com/drive/folders/folder_123456789",
    "dashboard":true,
    "dashboardOrder":1,
    "dashboardOpenBehavior":"newest-file",
    "dashboardShowFilename":true,
    "dashboardIncludeSubfolders":true,
    "dashboardExcludedFolders":["folder_987654321","folder_abcdefghij"]
  }'::jsonb;
  allowed constant text[]:=array['id','label','icon','roles','hidden','kind','target','dashboard','dashboardOrder'];
begin
  if not toolbox_private.admin_layout_entry_valid(button,allowed) then raise exception 'valid newest-file button rejected'; end if;
  if not toolbox_private.admin_layout_entry_valid(button-'dashboardOpenBehavior'-'dashboardShowFilename'-'dashboardIncludeSubfolders'-'dashboardExcludedFolders',allowed) then
    raise exception 'legacy configurable Dashboard button rejected';
  end if;
  if toolbox_private.admin_layout_entry_valid(button||jsonb_build_object('dashboardExcludedFolders',jsonb_build_array('folder_987654321','folder_987654321')),allowed) then
    raise exception 'duplicate excluded folder IDs accepted';
  end if;
  if toolbox_private.admin_layout_entry_valid(button||jsonb_build_object('dashboardExcludedFolders',jsonb_build_array('not a Drive ID')),allowed) then
    raise exception 'invalid excluded folder ID accepted';
  end if;
  if toolbox_private.admin_layout_entry_valid(button||jsonb_build_object('kind','website'),allowed) then
    raise exception 'newest-file enabled for a non-folder destination';
  end if;
  if toolbox_private.admin_layout_entry_valid(button||jsonb_build_object('dashboardIncludeSubfolders',false),allowed) then
    raise exception 'folder exclusions accepted while subfolder lookup is disabled';
  end if;
  if toolbox_private.admin_layout_entry_valid(button-'dashboardShowFilename',allowed) then
    raise exception 'incomplete newest-file settings accepted';
  end if;
end
$$;
