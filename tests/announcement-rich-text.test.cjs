"use strict";
const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const ctx={URL,TextEncoder};vm.runInNewContext(fs.readFileSync("docs/"+activeAsset("announcement-rich-text"),"utf8"),ctx);
const rich=ctx.BasecampAnnouncementRich;
test("Visible text is preserved, and unsafe tags and links are rejected",()=>{
 assert.equal(rich.validate([{tag:"h3",children:["Campout"]},{tag:"ul",children:[{tag:"li",children:[{tag:"strong",children:["Bring"]}," boots"]},{tag:"li",children:["Water"]}]}]),"Campout Bring boots Water");
 assert.equal(rich.safeLink("https://example.org/"),"https://example.org/");
 for(const url of ["javascript:alert(1)","data:text/html,hi","//example.org","https://user:pass@example.org","https://example.org/\n"])assert.equal(rich.safeLink(url),null);
 for(const tag of ["script","img","iframe","svg"])assert.throws(()=>rich.validate([{tag,children:["bad"]}]));
 assert.throws(()=>rich.validate([{tag:"a",href:"javascript:alert(1)",children:["Link"]}]));
});
test("Renderer uses only DOM nodes and falls back to plain text for invalid content",()=>{
 class Node{constructor(tag){this.tag=tag;this.children=[];this.textContent="";}append(...nodes){this.children.push(...nodes);}replaceChildren(...nodes){this.children=nodes;}}
 ctx.document={createTextNode:s=>s,createElement:t=>new Node(t)};
 const box=new Node("div");
 rich.render(box,{body:"Hello",rich_body:[{tag:"strong",children:["Hello"]}]});
 assert.equal(box.children[0].tag,"strong");assert.equal(box.children[0].children[0],"Hello");
 rich.render(box,{body:"Safe",rich_body:[{tag:"img",children:[]}]});assert.equal(box.textContent,"Safe");
 rich.render(box,{body:"Original",rich_body:[{tag:"strong",children:["Different"]}]});assert.equal(box.textContent,"Original");
 const link=new Node("div");rich.render(link,{body:"Link",rich_body:[{tag:"a",href:"https://example.org",children:["Link"]}]});assert.equal(link.children[0].rel,"noopener noreferrer");
});
test("Editor, dashboard and login renderer are linked",()=>{
 const h=fs.readFileSync("docs/index.html","utf8"),a=fs.readFileSync("docs/"+activeAsset("app-email-auth"),"utf8"),d=fs.readFileSync("docs/"+activeAsset("dashboard"),"utf8"),l=fs.readFileSync("docs/"+activeAsset("login-announcements"),"utf8");
 for(const cmd of ["bold","italic","underline","formatBlock","insertUnorderedList","insertOrderedList","createLink","undo","redo"])assert.ok(h.includes('data-command="'+cmd+'"'));
 assert.match(a,/save_toolbox_announcement_rich/);assert.match(a,/p_rich_body=value\.rich_body/);
 for(const src of [a,d,l])assert.match(src,/BasecampAnnouncementRich\.render\(body,row\)/);
 assert.match(d,/rows\.map\(r=>typeof r\?\.body/);
});
