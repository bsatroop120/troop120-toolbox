const fs=require("fs"),path=require("path");
// Run against an in-memory disposable database; install PGlite as a test-only dependency.
const {PGlite}=require("@electric-sql/pglite");
(async()=>{const db=new PGlite();await db.waitReady;try{
 await db.exec(fs.readFileSync("supabase/ci/reference-auth.sql","utf8"));
 for(const file of fs.readdirSync("supabase/migrations").filter(f=>f.endsWith(".sql")).sort()){
  try{await db.exec(fs.readFileSync(path.join("supabase/migrations",file),"utf8"));}
  catch(e){console.error("MIGRATION FAILED",file,e.message);throw e;}
 }
 console.log("All migrations applied in isolated PGlite");
 await db.exec(`alter table auth.users add column aud text,add column role text,add column created_at timestamptz,add column updated_at timestamptz,add column raw_app_meta_data jsonb,add column raw_user_meta_data jsonb;
 do $$ declare u uuid; m uuid; a uuid:='10000000-0000-4000-8000-000000000001'; begin
 select id into strict u from public.units where slug='troop-120';
 insert into auth.users(id,email,email_confirmed_at) values(a,'fictional-admin@example.invalid',now());
 insert into public.profiles(id,display_name) values(a,'Fictional Admin') on conflict(id) do nothing;
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Admin','adult',true) returning id into m;
 insert into public.member_accounts(unit_id,profile_id,member_id) values(u,a,m);
 insert into public.user_roles(unit_id,profile_id,role_code) values(u,a,'admin'); end $$;`);
 for(const file of ["151b_patrol_quick_access.sql","177b_patrol_patches.sql","178b_patrol_patch_crop.sql"]){
  try{await db.exec(fs.readFileSync("supabase/tests/"+file,"utf8"));console.log("PASS "+file);}
  catch(e){console.error("FAIL "+file+": "+e.message);throw e;}
 }
 }finally{await db.close();}})().catch(e=>{console.error(e.message);process.exitCode=1});
