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
