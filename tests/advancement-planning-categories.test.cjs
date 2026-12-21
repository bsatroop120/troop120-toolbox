"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {category}=require("../docs/advancement-planning-categories-v1.js");

test("official combined and separate headings remain distinct",()=>{
  assert.equal(category("Second Class","2f"),"Cooking and Tools");
  assert.equal(category("Tenderfoot","2a"),"Cooking");
  assert.equal(category("Tenderfoot","3a"),"Tools");
  assert.equal(category("First Class","3d"),"Tools");
});
test("unheaded requirements are not assigned invented categories",()=>{
  assert.equal(category("Scout","4a"),null);
  assert.equal(category("Tenderfoot","10"),null);
  assert.equal(category("Second Class","12"),null);
  assert.equal(category("First Class","13"),null);
});
test("invalid requirements and unknown ranks cannot inherit a heading",()=>{
  assert.equal(category("Second Class","2z"),undefined);
  assert.equal(category("Eagle","2"),undefined);
  assert.equal(category("First Class","9"),undefined);
});
