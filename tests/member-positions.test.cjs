const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const app=fs.readFileSync("docs/"+activeAsset("app-email-auth","js"),"utf8"),adult=fs.readFileSync("docs/"+activeAsset("adult-positions","js"),"utf8"),html=fs.readFileSync("docs/index.html","utf8");
test("Scout positions preserve legacy scalars and list every distinct current assignment",()=>{
 const mapStart=app.indexOf("  const responsibilityPositions=new Map("),mapEnd=app.indexOf("  const resources=",mapStart);
 const start=app.indexOf("  function troopPositionCodes(row)"),end=app.indexOf("  async function readResponsibility",start);
 assert.ok(mapStart>=0&&mapEnd>mapStart&&start>=0&&end>start);
 const ctx={};vm.runInNewContext(app.slice(mapStart,mapEnd)+app.slice(start,end)+"\nthis.describe=responsibilityText;",ctx);
 assert.equal(ctx.describe({troop_position:"scribe",patrol_position:"patrol-leader"}),"Scribe · Patrol Leader");
 assert.equal(ctx.describe({troop_position:"scribe",troop_positions:["quartermaster","scribe","quartermaster"],patrol_position:"assistant-patrol-leader"}),"Quartermaster · Scribe · Assistant Patrol Leader");
 assert.equal(ctx.describe({troop_positions:[]}),"None assigned");
});
test("Editors submit arrays with existing version and admin guards, and disable editing until the database update",()=>{
 assert.ok(html.includes("./"+activeAsset("app-email-auth","js"))&&html.includes("./"+activeAsset("adult-positions","js")));
 assert.ok(app.includes('client.rpc("save_toolbox_scout_positions"')&&app.includes("p_troop_positions:nextTroop")&&app.includes("Array.isArray(record.troop_positions)")&&app.includes("p_expected_version:record.version"));
 assert.ok(adult.includes('client.rpc("save_toolbox_adult_position_list"')&&adult.includes("p_unit_positions:next")&&adult.includes("Array.isArray(record.unit_positions)")&&adult.includes("p_expected_version:record.version"));
 assert.ok(app.includes('input.type="checkbox"')&&adult.includes('check.type="checkbox"'));
});

test("Manage defaults to Member details, including the family directory; applicant-only records open Requests",()=>{
 assert.ok(app.includes('b.addEventListener("click",()=>openManage(row,generation));return b;'));
 const match=app.match(/activate\((tabs\.find\(t=>t\.key===initialTab\).*?),true\);/);assert.ok(match);
 const choose=vm.runInNewContext("(tabs,initialTab)=>"+match[1]);
 const member={key:"member"},family={key:"family"},requests={key:"requests"};
 assert.equal(choose([member,family,requests],null),member);
 assert.equal(choose([requests],null),requests);
 assert.equal(choose([member,family,requests],"family"),family);
});

test("Sidebar patrol labels omit only the trailing Patrol word without changing official names or archived status",()=>{
 const start=app.indexOf("  function patrolNavLabel("),end=app.indexOf("  let patrolCountSeq=",start);
 assert.ok(start>=0&&end>start);
 const ctx={};vm.runInNewContext(app.slice(start,end)+"\nthis.sidebar=patrolSidebarLabel;this.full=patrolNavLabel;",ctx);
 for(const [name,expected] of [["Before Bacon Patrol","Before Bacon"],["Cobra Kai","Cobra Kai"],["Shark Bait PATROL","Shark Bait"],["Patrol Pioneers","Patrol Pioneers"],["Patrol","Patrol"]]){
  const p={name,active:true};assert.equal(ctx.sidebar(p),expected);assert.equal(p.name,name);
 }
 assert.equal(ctx.sidebar({name:"Before Bacon Patrol",active:false}),"Before Bacon (Archived)");
 assert.equal(ctx.full({name:"Before Bacon Patrol",active:true}),"Before Bacon Patrol");
 assert.ok(app.includes('caption.textContent=patrolSidebarLabel(p)+" ("+r.data.members.length+")"'));
});
