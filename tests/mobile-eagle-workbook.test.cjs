"use strict";
const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const html=fs.readFileSync("docs/index.html","utf8"),js=fs.readFileSync("docs/"+activeAsset("eagle-resources","js"),"utf8"),css=fs.readFileSync("docs/"+activeAsset("eagle-mobile-workbook","css"),"utf8");
const official="https://www.scouting.org/wp-content/uploads/2026/10/Eagle-Scout-Leadership-Service-Project-Workbook-1.pdf";
function fixture(mobile){
 class Node{
  constructor(){this.dataset={};this.hidden=false;this.children=[];this.handlers={};this.textContent="";this.attributes={};}
  addEventListener(name,fn){this.handlers[name]=fn}
  append(...items){this.children.push(...items)}
  replaceChildren(...items){this.children=items}
  querySelectorAll(){return this.children.filter(x=>x.type==="button")}
  removeAttribute(name){delete this.attributes[name];delete this[name]}
  setAttribute(name,value){this.attributes[name]=value}
 }
 const nodes=new Map(),el=id=>{if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id)};
 const document={documentElement:{dataset:{mobilePreview:String(mobile)}},createElement:()=>new Node()};
 const window={};
 const row={id:"other",source_id:"exampleDocument123",title:"Fictional document",mime_type:"application/pdf",version:1};
 const client={from(table){const result={data:table==="toolbox_eagle_resources"?[row]:[]};return {select(){return this},eq(){return this},order(){return this},limit(){return Promise.resolve(result)}}}};
 vm.runInNewContext(js,{window,document,URL});
 const controller=window.createBasecampEagleResources({client,el,message(){},getUnit:()=>"unit",getAdminUnit:()=>null,getGeneration:()=>1});
 return {controller,el,select:id=>el("eagle-resources-documents").children.find(x=>x.dataset.id===id).handlers.click()};
}
test("Mobile official workbook uses the direct PDF link without loading an embedded PDF",async()=>{
 const f=fixture(true);await f.controller.open(true);
 assert.equal(f.el("eagle-resources-preview").dataset.mobileWorkbook,"true");
 assert.equal(f.el("eagle-resources-frame").hidden,true);assert.equal(f.el("eagle-resources-frame").src,undefined);
 assert.equal(f.el("eagle-resources-original").href,official);assert.equal(f.el("eagle-resources-original").textContent,"Open Eagle Scout Workbook (PDF)");
 assert.equal(f.el("eagle-resources-print").hidden,true);
 assert.match(f.el("eagle-workbook-guidance").textContent,/CAMPfire does not save your entries/);
 assert.match(html,/<a id="eagle-resources-original"[^>]*target="_blank" rel="noopener noreferrer"/);
 assert.match(css,/#eagle-resources-frame[^{}]*\{display:none!important\}/);
 assert.match(css,/min-height:48px/);
 f.select("other");assert.equal(f.el("eagle-resources-preview").dataset.mobileWorkbook,undefined);assert.equal(f.el("eagle-resources-frame").hidden,false);assert.equal(f.el("eagle-resources-frame").src,"https://drive.google.com/file/d/exampleDocument123/preview");assert.equal(f.el("eagle-resources-print").hidden,false);
 f.select("official-eagle-workbook");assert.equal(f.el("eagle-resources-frame").src,undefined);
 f.controller.closeReader();assert.equal(f.el("eagle-resources-preview").hidden,true);assert.equal(f.el("eagle-resources-preview").dataset.mobileWorkbook,undefined);assert.equal(f.el("eagle-resources-original").href,undefined);
});
test("Desktop retains the official embedded PDF and original/print links",async()=>{
 const f=fixture(false);await f.controller.open();
 assert.equal(f.el("eagle-resources-preview").dataset.mobileWorkbook,undefined);assert.equal(f.el("eagle-resources-frame").src,official);assert.equal(f.el("eagle-resources-frame").hidden,false);
 assert.equal(f.el("eagle-resources-original").href,official);assert.equal(f.el("eagle-resources-print").href,official);
});
