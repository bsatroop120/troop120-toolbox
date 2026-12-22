"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {parse,render}=require("../docs/structured-document-viewer-v1.js");
test("structured document parser recognizes Bylaws and written-content headings",()=>{
 const bylaws=parse("Cover\n1. Introduction\nText\n1.1 Purpose\nMore\n2. Membership\nText");
 assert.equal(bylaws.structured,true);assert.deepEqual(bylaws.sections.map(s=>s.heading),["Document","1. Introduction","1.1 Purpose","2. Membership"]);
 const written=parse("# Campout Guide\nBring water\n## Arrival\n- Check in");
 assert.equal(written.structured,true);assert.equal(written.sections[0].heading,"Campout Guide");assert.equal(written.sections[1].level,2);
});
test("unstructured text has a safe single-section fallback",()=>{
 const result=parse("A simple note\nwithout a recognizable heading.");
 assert.equal(result.structured,false);assert.equal(result.sections.length,1);assert.equal(result.sections[0].heading,"Document");
});
test("structured document retains headings and text beyond the former 30,000-character cap",()=>{
 const text="# Introduction\n"+"a".repeat(42518)+"\n## Final section\nSearchable closing content";
 const result=parse(text);
 assert.deepEqual(result.sections.map(s=>s.heading),["Introduction","Final section"]);
 assert.equal(result.sections[1].lines[0],"Searchable closing content");
});
function fakeElement(tag=""){
 return {
  tagName:tag.toUpperCase(),children:[],hidden:false,events:{},scrolled:false,
  append(...items){this.children.push(...items);},
  replaceChildren(...items){this.children=items;},
  addEventListener(name,fn){this.events[name]=fn;},
  scrollIntoView(){this.scrolled=true;},
  get lastElementChild(){return [...this.children].reverse().find(item=>item&&item.tagName)||null;},
  get textContent(){return this.children.map(item=>item?.textContent??item?.nodeValue??"").join("");},
  set textContent(value){this.children=[{textContent:String(value)}];}
 };
}
test("table of contents lists main headings only while keeping subsections searchable and clickable",()=>{
 const doc={createElement:tag=>fakeElement(tag),createTextNode:value=>({nodeValue:String(value),textContent:String(value)})};
 const toc=fakeElement("nav"),content=fakeElement("article"),search={value:""},count=fakeElement("p");
 const text="1. Introduction\nMain text\n1.1 Purpose\nSubsection details\n2. Membership\nMembership details";
 const result=render({document:doc,toc,content,search,count,text,prefix:"sample"});
 assert.deepEqual(toc.children.map(item=>item.textContent),["1. Introduction","2. Membership"]);
 assert.match(content.textContent,/1\.1 Purpose/);
 assert.match(content.textContent,/Subsection details/);
 toc.children[0].events.click();
 assert.equal(content.children[0].scrolled,true);
 assert.deepEqual(result.sections.map(section=>section.level),[1,2,1]);
 search.value="Purpose";
 render({document:doc,toc,content,search,count,text,prefix:"sample"});
 assert.match(content.textContent,/1\.1 Purpose/);
 assert.match(content.textContent,/Subsection details/);
 assert.equal(toc.children.length,0);
});
