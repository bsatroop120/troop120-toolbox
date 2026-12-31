"use strict";
// Disposable fictional database; no hosted credentials or network requests.
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const {PGlite}=require("@electric-sql/pglite");
const version="20261206015200",migration=version+"_platform_appearance.sql";
const uid="6fe052f5-1099-4e5b-9072-727091938da8";
const read=p=>fs.readFileSync(p,"utf8");
const gitBytes=p=>Buffer.from(read(p).replace(/\r\n/g,"\n"));
(async()=>{const db=new PGlite();await db.waitReady;try{
 await db.exec(read("supabase/ci/reference-auth.sql"));
 const files=fs.readdirSync("supabase/migrations").filter(x=>x.endsWith(".sql")).sort();
 const manifest=JSON.parse(read("supabase/ci/forward-manifest.json"));
 const entry=manifest.find(x=>x.version===version);
 const bytes=gitBytes("supabase/migrations/"+migration);
 assert.equal(entry.git_blob,crypto.createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex"));
 assert.equal(entry.path,"supabase/migrations/"+migration);
 const catalog=async()=>JSON.parse(Object.values((await db.query(read("supabase/ci/catalog-audit.sql"))).rows[0])[0]);
 for(const file of files){
  try{
   if(file===migration){
    await db.exec(`insert into auth.users(id,email) values('${uid}','platform-fixture@example.invalid');
     insert into public.profiles(id,display_name) values('${uid}','Legacy appearance fixture') on conflict(id) do nothing;
     insert into public.toolbox_personal_appearance(profile_id,mode) values('${uid}','dark');`);
    const before=await catalog();
    await db.exec(read(path.join("supabase/migrations",file)));
    const after=await catalog();
    const changed=Object.keys({...before,...after}).filter(k=>JSON.stringify(before[k])!==JSON.stringify(after[k])).sort();
    const declared=Object.keys(after).filter(k=>entry.creates.some(p=>p.endsWith(".")||p.endsWith("(")||p.endsWith("_")?k.startsWith(p):k===p)).concat(entry.alters).sort();
    assert.deepEqual(changed,declared,"Guarded forward manifest must declare every changed object");
    for(const k of declared)assert.ok(k in after,"No object removals");
    const rows=(await db.query("select mode,mobile_mode from public.toolbox_personal_appearance where profile_id=$1",[uid])).rows;
    assert.deepEqual(rows,[{mode:"dark",mobile_mode:"dark"}],"Legacy preference must be preserved in both versions");
    await db.exec("delete from auth.users where id='"+uid+"'");
    console.log("PASS legacy preference backfill and forward manifest projection");
   }else if(["20261209000200_campfire_personal_theme.sql","20261210204044_denim_linen_personal_theme.sql"].includes(file)){
    const themeEntry=manifest.find(x=>x.path==="supabase/migrations/"+file);
    const themeBytes=gitBytes(themeEntry.path);
    assert.equal(themeEntry.git_blob,crypto.createHash("sha1").update("blob "+themeBytes.length+"\0").update(themeBytes).digest("hex"));
    const before=await catalog();await db.exec(read(path.join("supabase/migrations",file)));const after=await catalog();
    const changed=Object.keys({...before,...after}).filter(k=>JSON.stringify(before[k])!==JSON.stringify(after[k])).sort();
    assert.deepEqual(changed,themeEntry.alters.slice().sort(),"Color scheme migration only alters the existing constraint and save function");
   }else if(file==="20261213190500_individual_post_read_receipts.sql"){
    const receiptEntry=manifest.find(x=>x.path==="supabase/migrations/"+file);
    const receiptBytes=gitBytes(receiptEntry.path);
    assert.equal(receiptEntry.git_blob,crypto.createHash("sha1").update("blob "+receiptBytes.length+"\0").update(receiptBytes).digest("hex"));
    const before=await catalog();await db.exec(read(path.join("supabase/migrations",file)));const after=await catalog();
    const changed=Object.keys({...before,...after}).filter(k=>JSON.stringify(before[k])!==JSON.stringify(after[k])).sort();
    const declared=Object.keys(after).filter(k=>receiptEntry.creates.some(p=>p.endsWith(".")||p.endsWith("(")||p.endsWith("_")?k.startsWith(p):k===p)).concat(receiptEntry.alters||[]).sort();
    assert.deepEqual(changed,declared,"Receipt migration must change only the reviewed catalog objects");
    await db.exec(read(receiptEntry.test));
    console.log("PASS individual post receipts, history preservation, account isolation, authorization and forward manifest");
   }else if(file==="20261223153815_unit_theme_retire_personal_customizations.sql"){
    await db.exec(read("supabase/tests/169b_campfire_personal_theme.sql"));
    await db.exec(read("supabase/tests/170b_denim_linen_personal_theme.sql"));
    const row=manifest.find(x=>x.path==="supabase/migrations/"+file),before=await catalog();
    const bytes=gitBytes(row.path);assert.equal(row.git_blob,crypto.createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex"));
    await db.exec(read(row.path));const after=await catalog();
    // PGlite uses PostgreSQL 18, which also records column NOT NULL constraints in pg_constraint; hosted PG17 tracks them in column metadata.
    const removed=Object.keys(before).filter(k=>!(k in after)&&!(k.startsWith("constraint:public.toolbox_personal_")&&k.endsWith("_not_null")&&/^NOT NULL /.test(before[k][0]))).sort();assert.deepEqual(removed,row.drops.slice().sort());
    const created=Object.keys(after).filter(k=>!(k in before)).sort();assert.deepEqual(created,Object.keys(after).filter(k=>row.creates.some(p=>p.endsWith(".")||p.endsWith("(")||p.endsWith("_")?k.startsWith(p):k===p)).sort());
    assert.deepEqual(Object.keys(before).filter(k=>k in after&&JSON.stringify(before[k])!==JSON.stringify(after[k])),[]);
    await db.exec(read(row.test));console.log("PASS unit theme security and exact retired-object catalog");
   }else if(file==="20261231150000_unit_pdf_navigation.sql"){
    await db.exec(read(path.join("supabase/migrations",file)));
    await db.exec(read("supabase/tests/20261231150000b_unit_pdf_navigation.sql"));
    console.log("PASS unit PDF navigation defaults, permissions and unit isolation");
   }else await db.exec(read(path.join("supabase/migrations",file)));
  }catch(e){console.error("MIGRATION FAILED",file,e.message);throw e;}
 }
 await db.exec(read("supabase/tests/152b_platform_appearance.sql"));
 console.log("PASS all migrations and platform appearance SQL: independent writes, legacy compatibility, invalid values, account isolation and grants");
 }finally{await db.close();}})().catch(e=>{console.error(e);process.exitCode=1});
