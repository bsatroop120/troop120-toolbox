"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {render,sections,displayText}=require("../docs/plc-minutes-editor-v1.js");
function element(tag){return {tag,textContent:"",dataset:{},children:[],listeners:{},append(...v){this.children.push(...v);},replaceChildren(...v){this.children=v;},insertBefore(next,old){this.children.splice(this.children.indexOf(old),0,next);},focus(){this.focused=true;},setAttribute(){},addEventListener(k,v){this.listeners[k]=v;},querySelectorAll(selector){return selector===".plc-structured-item"?this.children.filter(x=>x.className==="plc-structured-item"):[];},replaceChild(next,old){this.children[this.children.indexOf(old)]=next;},get firstChild(){return this.children[0];}};}
test("renders the nine sections and treats imported text as text",()=>{
 global.document={createElement:element};const container=element("div");const model={sections:{events:{items:[{text:"<script>literal</script>",note:"saved"}]}}};let changes=0;
 render(container,model,{editable:true,onChange:()=>changes++});
 const groups=container.children[0].children;assert.equal(groups.length,9);
 assert.deepEqual(groups.map(x=>x.children[0].textContent),sections.map(x=>x[1]));
 const row=groups[3].children.find(x=>x.className==="plc-structured-item");assert.equal(row.children[0].textContent,"<script>literal</script>");
 row.children[2].value="changed";row.children[2].listeners.input();assert.equal(model.sections.events.items[0].note,"changed");assert.equal(changes,1);
});

test("adding topics preserves the loaded attendance and report DOM and notes",()=>{
 global.document={createElement:element};
 if(!globalThis.crypto)Object.defineProperty(globalThis,"crypto",{value:require("node:crypto").webcrypto,configurable:true});
 const container=element("div"),model={sections:{events:{items:[{id:"existing",text:"Existing",note:"Kept",source:"agenda"}]}}};let changes=0;
 render(container,model,{editable:true,onChange:()=>changes++});
 const groups=container.children[0].children,attendance=element("div"),report=element("div");
 groups[1].append(attendance);groups[2].append(report);groups[2].children.find(x=>x.tag==="textarea").value="Existing notes";
 for(const [index,label,key] of [[3,"Add Upcoming Event","events"],[5,"Add Old Business Item","old"],[6,"Add New Business Item","new"]]){
  const group=groups[index],add=group.children.find(x=>x.textContent==="+ "+label);add.listeners.click();
  const row=group.children[group.children.indexOf(add)-1];
  assert.equal(row.firstChild.tag,"input");assert.equal(row.firstChild.focused,true);
  row.firstChild.value="New topic";row.firstChild.listeners.input();
  assert.equal(model.sections[key].items.at(-1).text,"New topic");
 }
 assert.equal(container.children[0].children,groups);assert.ok(groups[1].children.includes(attendance));assert.ok(groups[2].children.includes(report));
 assert.equal(groups[2].children.find(x=>x.tag==="textarea").value,"Existing notes");
 assert.equal(model.sections.events.items[0].note,"Kept");assert.equal(changes,6);
});
test("approved read-only minutes expose no add buttons or editable notes",()=>{
 global.document={createElement:element};const container=element("div"),model={sections:{events:{items:[{text:"Event",note:"Final",source:"manual"}]}}};
 render(container,model,{editable:false,onChange:()=>assert.fail("Read-only editor changed")});
 const groups=container.children[0].children;
 assert.equal(groups[3].children.find(x=>x.tag==="button"),undefined);
 const row=groups[3].children.find(x=>x.className==="plc-structured-item");assert.equal(row.firstChild.tag,"div");assert.equal(row.children[2].disabled,true);
});

test("soft breaks render as readable lines without changing source or saved notes",()=>{
 global.document={createElement:element};
 const container=element("div"),original="Opening\u000bPledge\u000bScout Oath\n",model={sections:{opening:{items:[{text:original,source:"agenda"}]},events:{items:[{text:"Campout\u000bBring gear\u000bCheck dates\n",note:"Keep me",source:"agenda"}]}}};
 render(container,model,{editable:true,onChange:()=>assert.fail("Display must not save changes")});
 const groups=container.children[0].children;
 const opening=groups[0].children.find(x=>x.className?.includes("plc-structured-item"));
 const event=groups[3].children.find(x=>x.className==="plc-structured-item");
 assert.equal(opening.children[0].textContent,"Opening · Pledge · Scout Oath");
 assert.equal(event.children[0].textContent,"Campout");
 assert.equal(event.children[1].textContent,"Bring gear\nCheck dates");
 assert.equal(event.children[2].value,"Keep me");
 assert.equal(model.sections.opening.items[0].text,original);
 assert.equal(model.sections.events.items[0].text,"Campout\u000bBring gear\u000bCheck dates\n");
 assert.equal(displayText("A\r\nB\u000cC"),"A\nB\nC");
});
