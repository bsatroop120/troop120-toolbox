"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
const context={window:{}};vm.runInNewContext(fs.readFileSync(require.resolve("../docs/scoutbook-overlay-v9.js"),"utf8"),context);
const overlay=context.window.BasecampScoutbookOverlay;
const categories=require("../docs/advancement-planning-categories-v1.js");
const {requirementNeeds}=require("../docs/advancement-planning-model-v1.js");
const scout=(id,rows,extra={})=>({id,name:id,patrol:"Eagle",current_report:true,snapshot:{rank_rows:rows,badge_rows:[],...extra}});
test("uses only current explicit incomplete rows across unfinished ranks",()=>{
 const a=scout("A",[["Scout","","","1/1/2025"],["Tenderfoot","1a","",""],["Tenderfoot","1b","","2/1/2025"],["Second Class","2f","",""]]);
 const b=scout("B",[["Tenderfoot","1a","",""]]);
 const stale={...scout("C",[["Tenderfoot","1a","",""]]),current_report:false};
 const result=requirementNeeds([a,b,stale],overlay,categories);
 assert.equal(result.length,2);assert.equal(result[0].id,"1a");assert.equal(result[0].scouts.length,2);
 assert.equal(result[1].category,"Cooking and Tools");
});
test("excludes prior ranks when a higher rank is reported and ignores missing rows",()=>{
 const s=scout("A",[["Scout","4a","",""],["Tenderfoot","1a","",""],["Second Class","2f","",""]],{current_rank:"Tenderfoot"});
 const rows=requirementNeeds([s],overlay,categories);assert.equal(rows.length,1);assert.equal(rows[0].rank,"Second Class");
});
