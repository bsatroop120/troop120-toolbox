"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {render,sections}=require("../docs/plc-minutes-editor-v1.js");
function element(tag){return {tag,textContent:"",dataset:{},children:[],listeners:{},append(...v){this.children.push(...v);},replaceChildren(...v){this.children=v;},setAttribute(){},addEventListener(k,v){this.listeners[k]=v;},querySelectorAll(selector){return selector===".plc-structured-item"?this.children.filter(x=>x.className==="plc-structured-item"):[];},replaceChild(next,old){this.children[this.children.indexOf(old)]=next;},get firstChild(){return this.children[0];}};}
test("renders the nine sections and treats imported text as text",()=>{
 global.document={createElement:element};const container=element("div");const model={sections:{events:{items:[{text:"<script>literal</script>",note:"saved"}]}}};let changes=0;
 render(container,model,{editable:true,onChange:()=>changes++});
 const groups=container.children[0].children;assert.equal(groups.length,9);
 assert.deepEqual(groups.map(x=>x.children[0].textContent),sections.map(x=>x[1]));
 const row=groups[3].children[1];assert.equal(row.children[0].textContent,"<script>literal</script>");
 row.children[2].value="changed";row.children[2].listeners.input();assert.equal(model.sections.events.items[0].note,"changed");assert.equal(changes,1);
});
