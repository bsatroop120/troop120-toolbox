"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
let permissions=[];
const context=vm.createContext({Drive:{Permissions:{list:()=>({permissions})}},PropertiesService:{getScriptProperties:()=>({getProperty:()=>"approved@example.invalid"})}});
vm.runInContext(fs.readFileSync("integrations/plc-archive/Code.gs","utf8")+"\nthis.render=plcRender;this.name=plcName;this.check=plcPrivate;",context);
const base={meeting_date:"2026-11-24",minutes_id:"11111111-1111-4111-8111-111111111111",revision:3};
test("minutes PDF escapes source and retains unclassified content",()=>{
 const html=context.render({...base,kind:"minutes",payload:{content:{sections:{events:{items:[{text:"<script>unsafe</script>",note:"Fictional note"}]}},unclassified:[{text:"Other source"}]}}});
 assert.ok(html.includes("&lt;script&gt;unsafe&lt;/script&gt;"));assert.ok(html.includes("Fictional note"));assert.ok(html.includes("Other source"));assert.ok(!html.includes("<script>"));
 assert.equal(context.name({...base,kind:"minutes",payload:{}},false),"2026-11-24 - PLC Minutes.pdf");
 assert.match(context.name({...base,kind:"minutes",payload:{}},true),/Revision 3\.pdf$/);
});
test("archive allows only the owner and explicitly approved individuals",()=>{
 const folder={id:"folder123456",mimeType:"application/vnd.google-apps.folder",ownedByMe:true,capabilities:{canEdit:true}};
 permissions=[{type:"user",role:"owner"},{type:"user",role:"writer",emailAddress:"approved@example.invalid"}];assert.equal(context.check(folder,folder.mimeType),folder);
 permissions=[...permissions,{type:"anyone",role:"reader"}];assert.throws(()=>context.check(folder,folder.mimeType),/unapproved sharing/);
 permissions=[{type:"user",role:"owner"},{type:"user",role:"writer",emailAddress:"unknown@example.invalid"}];assert.throws(()=>context.check(folder,folder.mimeType),/unapproved sharing/);
});
test("report PDF includes written answers and not attended activity details",()=>{
 const html=context.render({...base,kind:"report",payload:{owner_name:"Fictional Scout",position_code:"patrol-leader",answers:[{text:"Concern"},{nothingToReport:true}],participation_data:{individuals:[{display_name:"Fictional Scout",meeting_ytd_present:1,meeting_ytd_eligible:2,activities:[{title:"Private activity detail"}]}]}}});
 assert.ok(html.includes("Fictional Scout"));assert.ok(html.includes("Concern"));assert.ok(html.includes("Nothing to Report"));assert.ok(!html.includes("Private activity detail"));
 assert.ok(html.includes("1/2 (50%)"));
});

test("long PDF titles preserve the extension and revision suffix",()=>{
 const j={...base,kind:"report",payload:{owner_name:"X".repeat(250),position_code:"scribe"}};
 assert.ok(context.name(j,true).length<=200);
 assert.match(context.name(j,true),/Revision 3\.pdf$/);
});
test("isolated Drive sandbox exercises PDF creation, revision names and idempotency without RPCs",()=>{
 const files=new Map(),rendered=new Map();let serial=0;
 const copy=x=>JSON.parse(JSON.stringify(x));
 const create=(metadata,blob)=>{
  const id="fixture-file-"+String(++serial).padStart(8,"0");
  const file={...metadata,id,ownedByMe:true,capabilities:{canEdit:true},trashed:false,parents:metadata.parents||[]};
  files.set(id,file);if(blob)rendered.set(id,blob.html);return copy(file);
 };
 const list=({q})=>{
  let entries=[...files.values()];const parent=q.match(/'([^']+)' in parents/),name=q.match(/name = '([^']+)'/),mime=q.match(/mimeType = '([^']+)'/),job=q.match(/value='([^']+)'/);
  if(parent)entries=entries.filter(f=>f.parents.includes(parent[1]));
  if(name)entries=entries.filter(f=>f.name===name[1]);
  if(mime)entries=entries.filter(f=>f.mimeType===mime[1]);
  if(job)entries=entries.filter(f=>f.properties?.basecampPlcJobId===job[1]);
  return {files:copy(entries)};
 };
 let uuid=0;
 const c=vm.createContext({
  Drive:{Files:{create,get:id=>copy(files.get(id)),list},Permissions:{list:()=>({permissions:[{type:"user",role:"owner"}]})}},
  PropertiesService:{getScriptProperties:()=>({getProperty:()=>""})},Session:{getEffectiveUser:()=>({getEmail:()=>"bsatroop120@gmail.com"})},
  Utilities:{getUuid:()=>("00000000-0000-4000-8000-"+String(++uuid).padStart(12,"0"))},
  HtmlService:{createHtmlOutput:html=>({getBlob:()=>({getAs:()=>({setName:()=>({html})})})})},MimeType:{PDF:"application/pdf"},
  DriveApp:{getFileById:id=>({getBlob:()=>({getBytes:()=>[37,80,68,70,45,...Array(160).fill(0)]})})},
  UrlFetchApp:{fetch:()=>assert.fail("Sandbox contacted Supabase")},console:{log:()=>{}}
 });
 vm.runInContext(fs.readFileSync("integrations/plc-archive/Code.gs","utf8")+"\nthis.runSandbox=verifyPlcArchiveSandbox;this.archive=plcArchive;",c);
 const result=c.runSandbox();
 assert.equal(result.status,"PASS");assert.equal(result.pdfs.length,3);assert.equal(rendered.size,3);
 assert.equal([...files.values()].filter(f=>f.mimeType==="application/pdf").length,3);
 assert.ok([...rendered.values()].some(html=>html.includes("FICTIONAL CORRECTION")));
 assert.ok([...rendered.values()].some(html=>html.includes("Fictional test question")));
 assert.ok([...files.values()].some(f=>f.name==="01-Jan"));
 assert.ok([...files.values()].some(f=>f.name==="Reports"));
 // A different job with the same report title and revision remains distinct.
 const root=[...files.values()].find(f=>f.name.startsWith("PLC-Archive-Test-"));
 const existing=[...files.values()].find(f=>f.mimeType==="application/pdf"&&f.name.includes("Fictional Test Scout"));
 const job={...base,meeting_date:"2000-01-15",minutes_id:"11111111-1111-4111-8111-111111111111",lease_id:"22222222-2222-4222-8222-222222222222",revision:1,kind:"report",payload:{owner_name:"Fictional Test Scout",position_code:"scribe",answers:[{text:"Duplicate-title fixture"}]}};
 const a=c.archive({...job,id:"33333333-3333-4333-8333-333333333333"},root);
 const b=c.archive({...job,id:"44444444-4444-4444-8444-444444444444"},root);
 assert.notEqual(a.name,existing.name);assert.notEqual(a.name,b.name);assert.match(b.name,/Job 44444444-4444-4444-8444-444444444444\.pdf$/);
});

// Apps Script V8 currently rejects logical assignment operators even when Node accepts them.
test("archive source avoids unsupported Apps Script logical assignment operators",()=>{
 const source=fs.readFileSync("integrations/plc-archive/Code.gs","utf8");
 assert.doesNotMatch(source,/\?\?=|\|\|=|&&=/);
});
