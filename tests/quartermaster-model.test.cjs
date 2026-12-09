"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),M=require("../docs/quartermaster-model-v1.js");
const data={categories:[{id:"tent",name:"Tents"},{id:"light",name:"Lanterns"}],groups:[{id:"g1",category_id:"tent",name:"Coleman Tent",brand:"Coleman",model:"Four Person"},{id:"g2",category_id:"light",name:"Lantern"}],assets:[
 {id:"a",group_id:"g1",asset_id:"TENT-001",status:"available",condition:"good",patrol_id:"falcon"},
 {id:"b",group_id:"g1",asset_id:"TENT-002",status:"checked-out",condition:"fair",patrol_id:"falcon",checkout:{recipient_type:"patrol",recipient_id:"wolf",recipient_name:"Wolf",event_key:"camp",expected_return:"2026-12-05"}},
 {id:"c",group_id:"g1",asset_id:"TENT-003",status:"needs-repair",condition:"broken"},
 {id:"d",group_id:"g1",asset_id:"TENT-004",status:"retired",condition:"poor"},
 {id:"e",group_id:"g2",asset_id:"LANTERN-001",status:"missing",condition:"good"},
 {id:"f",group_id:"g2",asset_id:"LANTERN-002",status:"available",condition:"poor"}
]};
const ids=f=>M.filter(data,f,"2026-12-06").map(x=>x.id);
test("active counts are based on individual records; retired excluded",()=>assert.deepEqual(M.totals(data.assets),{total:5,available:2,"checked-out":1,"needs-repair":1,missing:1,retired:1}));
test("all status filters",()=>{assert.deepEqual(ids({}),["a","b","c","e","f"]);for(const [status,expect] of Object.entries({available:["a","f"],"checked-out":["b"],"needs-repair":["c"],missing:["e"],retired:["d"]}))assert.deepEqual(ids({status}),expect);});
test("name, brand, model, asset ID and combined filters",()=>{assert.deepEqual(ids({q:"coleman"}),["a","b","c"]);assert.deepEqual(ids({q:"four person",condition:"fair"}),["b"]);assert.deepEqual(ids({q:"tent-003"}),["c"]);assert.deepEqual(ids({category:"light",condition:"poor"}),["f"]);assert.deepEqual(ids({patrol:"falcon",recipient:"patrol:wolf",event:"camp",overdue:true}),["b"]);assert.deepEqual(ids({patrol:"troop",status:"available"}),["f"]);assert.deepEqual(ids({category:"light",event:"camp"}),[]);});
test("overdue is not a status and return date is inclusive",()=>{assert.equal(M.overdue(data.assets[1],"2026-12-05"),false);assert.equal(M.overdue(data.assets[1],"2026-12-06"),true);assert.equal(M.overdue({...data.assets[1],status:"missing"},"2026-12-06"),false);assert.equal(M.overdue({...data.assets[1],checkout:{}},"2026-12-06"),false);assert.equal(M.easternDate(new Date("2026-12-06T02:00:00Z")),"2026-12-05");});
test("available poor equipment can be issued, broken cannot",()=>{assert.equal(M.eligible(data.assets[5]),true);assert.equal(M.eligible({...data.assets[5],condition:"broken"}),false);assert.equal(M.eligible(data.assets[2]),false);});
test("group counts recalculate from matching assets and sort",()=>{const a=M.groupRows(data,M.filter(data,{condition:"good"}));assert.equal(a.length,2);assert.equal(a[0].counts.total,1);assert.equal(a[0].assets[0].id,"a");const b=M.groupRows(data,M.filter(data,{}),"-total");assert.equal(b[0].group.id,"g1");assert.equal(b[0].counts.total,3);});
test("current production entrypoint links only hybrid inventory module",()=>{const h=fs.readFileSync("docs/index.html","utf8");assert.match(h,/quartermaster-model-v1\.js/);assert.match(h,/quartermaster-v8\.js/);assert.match(h,/quartermaster-v5\.css/);assert.doesNotMatch(h,/id="(?:qm|qma)-location"/);assert.match(h,/id="leadership-quartermaster-content"/);assert.match(h,/id="quartermaster-admin-panel"/);});
