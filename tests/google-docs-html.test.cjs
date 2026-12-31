const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function setup(failure){
 const calls=[],downloads=[],tabs=[],revoked=[];
 class Element{
  constructor(){this.children=[]}
  append(b){this.children.push(b)}
  addEventListener(_,fn){this.click=fn}
  setAttribute(k,v){this[k]=v}
  removeAttribute(k){delete this[k]}
  click(){downloads.push(this.href)}
  remove(){}
 }
 const frame=new Element(),actions=new Element(),status=new Element();
 const window={open(){const tab={location:{replace:u=>tabs.push(u)}};return tab}};
 vm.runInNewContext(fs.readFileSync("docs/google-docs-html-v1.js","utf8"),{window,document:{createElement:()=>new Element()},navigator:{},performance,Blob,AbortController,URL:{createObjectURL:()=>"blob:pdf",revokeObjectURL:u=>revoked.push(u)}});
 window.renderGoogleExport=async(_,f)=>{if(failure==="render")throw Error();if(failure==="empty")return;f.srcdoc="safe"};
 const dispose=window.mountGoogleDocument({frame,actions,status,title:"Test",valid:()=>true,request:async format=>{
  calls.push(format);if(format==="html"&&failure==="deny")throw Object.assign(Error(),{denied:true});
  return new Blob([format==="pdf"?"%PDF-":"PK\x03\x04fixture"]);
 }});
 return {calls,downloads,tabs,revoked,frame,dispose,buttons:actions.children,status};
}
test("HTML first, lazy shared printable PDF, cleanup",async()=>{
 const h=setup();await tick();assert.deepEqual(h.calls,["html"]);assert.equal(h.frame.sandbox,"");
 await Promise.all(h.buttons.slice(1).map(b=>b.click()));
 assert.deepEqual(h.calls,["html","pdf"]);assert.deepEqual(h.downloads,["blob:pdf"]);assert.deepEqual(h.tabs,h.downloads);
 await h.buttons[0].click();assert.equal(h.frame.srcdoc,"safe");h.dispose();assert.equal(h.frame.srcdoc,undefined);assert.deepEqual(h.revoked,["blob:pdf"]);
});
test("failed render falls back, denied access stops",async()=>{
 const h=setup("render"),denied=setup("deny"),empty=setup("empty");await tick();
 assert.deepEqual(empty.calls,["html","pdf"]);
 assert.deepEqual(h.calls,["html","pdf"]);assert.match(h.frame.src,/^blob:/);assert.deepEqual(denied.calls,["html"]);
});
test("closing during retrieval suppresses stale content",async()=>{
 const h=setup();h.dispose();await tick();assert.equal(h.frame.srcdoc,undefined);assert.equal(h.frame.src,undefined);
});
