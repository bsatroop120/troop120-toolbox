"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {parse}=require("../docs/structured-document-viewer-v1.js");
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
