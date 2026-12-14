-- Fictional data only. Run after the registered migration in a disposable reference DB.
begin;
do $$
declare u uuid; v uuid; a uuid; m uuid; k text; t uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.units(name,slug) values('Fictional Other Resource Unit','fictional-resources-other') returning id into v;
 perform set_config('rm.unit',u::text,true);perform set_config('rm.other',v::text,true);
 foreach k in array array['site','delegate','parent','leader','scout','youthleader','inactive','unverified','outsider','otheradmin','otherparent'] loop
  t:=case when k in ('otheradmin','otherparent') then v else u end;
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',case when k='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(a,'Fictional resource actor');
  perform set_config('rm.'||k,a::text,true);
  if k='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active)
   values(t,'Fictional resource member',case when k in ('scout','youthleader') then 'youth' else 'adult' end,k<>'inactive') returning id into m;
  perform set_config('rm.'||k||'_member',m::text,true);
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,t,m);
  insert into public.user_roles(profile_id,unit_id,role_code)
   values(a,t,case when k in ('site','otheradmin','inactive') then 'admin'
     when k in ('delegate','unverified') then 'unit_admin'
     when k in ('scout','youthleader') then 'scout'
     when k in ('parent','otherparent') then 'parent' else 'leader' end);
 end loop;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
 values(u,current_setting('rm.parent_member')::uuid,current_setting('rm.scout_member')::uuid,'parent'),
       (u,current_setting('rm.parent_member')::uuid,current_setting('rm.youthleader_member')::uuid,'parent');
 insert into toolbox_private.scout_account_consent_events(unit_id,adult_member_id,scout_member_id,decision,notice_version)
 values(u,current_setting('rm.parent_member')::uuid,current_setting('rm.scout_member')::uuid,'confirmed','scout-account-pilot-v1'),
       (u,current_setting('rm.parent_member')::uuid,current_setting('rm.youthleader_member')::uuid,'confirmed','scout-account-pilot-v1');
 insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code)
 values(u,current_setting('rm.youthleader_member')::uuid,'scribe');
end;$$;

-- The fixture above creates verified users in two distinct units; all
-- metadata mutations below stand in for a trusted Storage API, never for
-- production SQL writes.
set local role authenticated;
do $$
declare u uuid:=current_setting('rm.unit')::uuid; v uuid:=current_setting('rm.other')::uuid;
  r jsonb; f jsonb; c uuid; foreign_card uuid; denied boolean;
begin
 if has_table_privilege('anon','public.toolbox_resource_files','SELECT') or
    has_table_privilege('authenticated','public.toolbox_resource_files','INSERT,UPDATE,DELETE,TRUNCATE') or
    has_function_privilege('anon','public.reserve_toolbox_resource_file(uuid,uuid,text,text)','EXECUTE')
 then raise exception 'FAIL: unexpected direct file privileges';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rm.site'),true);
 if not coalesce((public.get_toolbox_document_source_capabilities(u)->>'native_upload')::boolean,false) then raise exception 'FAIL: admin capability';end if;
 r:=public.save_toolbox_resource_card(u,null,0,'advancement-resources','Fixture file collection',null,'Uploaded documents',array['parent'],false,'native-upload','','document','[]'::jsonb);
 c:=(r->>'id')::uuid;
 perform set_config('ds.card',c::text,true);
 r:=public.save_toolbox_resource_card(u,null,0,'troop-services','Fixture connected folder','https://drive.google.com/drive/folders/fixture_folder_12345', '',array['parent'],false,'connected-folder','','document','[]'::jsonb);
 if r->>'card_type'<>'connected-folder' then raise exception 'FAIL: connected folder save';end if;
 denied:=false;begin
  perform public.save_toolbox_resource_card(u,null,0,'troop-services','Invalid folder','https://drive.google.com.invalid/drive/folders/fixture_folder_12345','',array['parent'],false,'connected-folder','','document','[]'::jsonb);
 exception when raise_exception or check_violation then denied:=true;end;
 if not denied then raise exception 'FAIL: accepted forged provider URL';end if;
 f:=public.reserve_toolbox_resource_file(u,c,'minutes.txt','text/plain');
 if f->>'state'<>'pending' or (f->>'size_bytes')::bigint<>5000000 then raise exception 'FAIL: full-size reservation';end if;
 perform set_config('ds.file',f->>'id',true);perform set_config('ds.path',f->>'object_name',true);
 denied:=false;begin perform public.finish_toolbox_resource_file(u,(f->>'id')::uuid);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unverified storage accepted';end if;
 denied:=false;begin
  perform public.transfer_toolbox_resource(u,c,1,'troop-services',true);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: copying uploaded resource';end if;
 denied:=false;begin
  perform public.save_toolbox_resource_card(u,c,1,'advancement-resources','Type change',null,'Text',array['parent'],false,'written','','book','[]'::jsonb);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: converted nonempty upload resource';end if;
 denied:=false;begin
   insert into storage.objects(bucket_id,name,metadata) values('basecamp-resource-files',f->>'object_name','{"size":12,"mimetype":"text/plain"}');
 exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'FAIL: direct authenticated object upload';end if;
 update storage.buckets set public=true where id='basecamp-resource-files';
 if found then raise exception 'FAIL: client changed private bucket';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rm.otheradmin'),true);
 denied:=false;begin perform public.reserve_toolbox_resource_file(u,c,'foreign.txt','text/plain');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit reservation';end if;
 if exists(select 1 from public.toolbox_resource_files where resource_id=c) then raise exception 'FAIL: cross-unit pending metadata';end if;
 r:=public.save_toolbox_resource_card(v,null,0,'troop-services','Other unit upload',null,'Uploaded documents',array['everyone'],false,'native-upload','','document','[]'::jsonb);
 foreign_card:=(r->>'id')::uuid;
 perform set_config('ds.foreign',foreign_card::text,true);
 perform set_config('request.jwt.claim.sub',current_setting('rm.parent'),true);
 if exists(select 1 from public.toolbox_resource_files where resource_id=c) then raise exception 'FAIL: pending file exposed to parent';end if;
 denied:=false;begin perform public.reserve_toolbox_resource_file(u,c,'parent.txt','text/plain');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: parent uploaded';end if;
end;$$;
reset role;
-- Simulated trusted object metadata. The real byte/HTTP path needs a
-- separate local Supabase Storage integration test before release.
insert into storage.objects(bucket_id,name,metadata) values('basecamp-resource-files',current_setting('ds.path'),'{"size":12,"mimetype":"text/plain"}');
set local role authenticated;
do $$
declare u uuid:=current_setting('rm.unit')::uuid; v uuid:=current_setting('rm.other')::uuid;
  c uuid:=current_setting('ds.card')::uuid; f uuid:=current_setting('ds.file')::uuid; r jsonb; denied boolean;
begin
 perform set_config('request.jwt.claim.sub',current_setting('rm.site'),true);
 r:=public.finish_toolbox_resource_file(u,f);
 if r->>'state'<>'ready' or (r->>'size_bytes')::bigint<>12 then raise exception 'FAIL: finalize actual size';end if;
 if exists(select 1 from storage.objects where bucket_id='basecamp-resource-files') then raise exception 'FAIL: direct object read/sign access';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rm.parent'),true);
 if not exists(select 1 from public.toolbox_resource_files where id=f and state='ready') then raise exception 'FAIL: approved audience denied';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rm.leader'),true);
 if exists(select 1 from public.toolbox_resource_files where id=f) then raise exception 'FAIL: unauthorized role read';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rm.otheradmin'),true);
 if exists(select 1 from public.toolbox_resource_files where id=f) then raise exception 'FAIL: foreign unit metadata';end if;
 denied:=false;begin perform public.delete_toolbox_resource_file(u,f,false);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: other unit delete';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rm.site'),true);
 r:=public.delete_toolbox_resource_file(u,f,false);
 if r->>'state'<>'deleting' then raise exception 'FAIL: deletion reservation';end if;
 denied:=false;begin perform public.delete_toolbox_resource_file(u,f,true);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: deletion completed before Storage removal';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rm.parent'),true);
 if exists(select 1 from public.toolbox_resource_files where id=f) then raise exception 'FAIL: deleting file exposed';end if;
end;$$;
reset role;
delete from storage.objects where bucket_id='basecamp-resource-files' and name=current_setting('ds.path');
set local role authenticated;
do $$
declare u uuid:=current_setting('rm.unit')::uuid; f uuid:=current_setting('ds.file')::uuid; r jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('rm.site'),true);
 r:=public.delete_toolbox_resource_file(u,f,true);
 if r->>'removed'<>'true' or exists(select 1 from public.toolbox_resource_files where id=f) then raise exception 'FAIL: finalized removal';end if;
 perform public.remove_toolbox_resource(u,current_setting('ds.card')::uuid,1);
end;$$;
reset role;
set local role anon;
do $$
begin
 if exists(select 1 from storage.objects where bucket_id='basecamp-resource-files') then raise exception 'FAIL: anonymous storage access';end if;
end;$$;
reset role;
rollback;
