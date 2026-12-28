const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const ctx={window:{}};vm.runInNewContext(fs.readFileSync("docs/"+activeAsset("attendance","js"),"utf8"),ctx);
const state=ctx.window.BasecampAttendanceRules.saveState;
test("New attendance can be saved, even before changing any roster values",()=>{
 const result=state({busy:false,editing:true,recorded:false,dirty:false});assert.equal(result.label,"Save Attendance");assert.equal(result.disabled,false);assert.equal(result.recorded,false);
});
test("Saving is disabled until acknowledged; a confirmed unchanged record displays success",()=>{
 const saving=state({busy:true,editing:true,recorded:false,dirty:true});assert.equal(saving.label,"Saving Attendance…");assert.equal(saving.disabled,true);assert.equal(saving.recorded,false);
 const saved=state({busy:false,editing:true,recorded:true,dirty:false});assert.equal(saved.label,"Attendance Recorded");assert.equal(saved.disabled,true);assert.equal(saved.recorded,true);
});
test("Edits to an existing sheet restore the save button; reverting restores confirmation",()=>{
 const edited=state({busy:false,editing:true,recorded:true,dirty:true});assert.equal(edited.label,"Save Attendance");assert.equal(edited.disabled,false);assert.equal(edited.recorded,false);
 assert.equal(state({busy:false,editing:true,recorded:true,dirty:false}).recorded,true);
});
test("Attendance confirmation is wired to the existing save and edit lifecycle",()=>{
 const js=fs.readFileSync("docs/"+activeAsset("attendance","js"),"utf8"),h=fs.readFileSync("docs/index.html","utf8"),css=fs.readFileSync("docs/"+activeAsset("attendance","css"),"utf8");
 assert.match(js,/showEditor\(data,data\.roster\);await loadAdults\(call,unit,ticket,data\.adult_attendance\|\|null\);if\(!valid\(call,unit,ticket\)\)return;status\("Attendance recorded successfully\."\)/);assert.ok(js.includes("record?.id&&!dirty()"));assert.ok(js.includes('form.addEventListener("input",syncSaveButton)'));assert.ok(js.includes('form.addEventListener("change",syncSaveButton)'));assert.ok(h.includes("./"+activeAsset("attendance","js")));assert.ok(css.includes('data-recorded="true"'));
});

const rules=ctx.window.BasecampAttendanceRules;
const now=Date.parse("2026-12-07T23:30:00Z");
const event=(title,start,end=start+3600000,all_day=false)=>({title,starts_at:new Date(start).toISOString(),ends_at:new Date(end).toISOString(),all_day});
test("New attendance title defaults to Troop Meeting and changes at the exact 30-minute boundary",()=>{
 assert.equal(rules.defaultTitle([],now),"Troop Meeting");
 assert.equal(rules.defaultTitle([event("Campout",now+1800001)],now),"Troop Meeting");
 assert.equal(rules.defaultTitle([event("Campout",now+1800000)],now),"Campout");
 assert.equal(rules.defaultTitle([event("Campout",now-3600000,now+1)],now),"Campout");
 assert.equal(rules.defaultTitle([event("Campout",now-3600000,now)],now),"Troop Meeting");
});
test("Next imminent timed event wins over ongoing and all-day activities; invalid rows are ignored",()=>{
 assert.equal(rules.defaultTitle([event("All day",now-3600000,now+3600000,true),event("Earlier outing",now-3600000,now+3600000),event("Later meeting",now+1200000),event("Next outing",now+600000)],now),"Next outing");
 assert.equal(rules.defaultTitle([event("All day tomorrow",now+600000,now+86400000,true)],now),"Troop Meeting");
 assert.equal(rules.defaultTitle([event("All day",now-3600000,now+3600000,true)],now),"All day");
 assert.equal(rules.defaultTitle([null,{title:"Bad date",starts_at:"invalid",ends_at:"invalid"},event(" ",now),event("Invalid interval",now+1000,now)],now),"Troop Meeting");
 assert.equal(rules.defaultTitle([event("A".repeat(200),now)],now).length,160);
 assert.equal(rules.defaultTitle([],now,"Other Activity"),"Other Activity");
});
test("Attendance calendar reads only enabled unit calendars, fails closed when visibility is unknown, and uses the existing merge",async()=>{
 const calls=[],row=event("Upcoming",now+600000),unit="test-unit";
 const client={from(table){calls.push(table);return {select(){return this},eq(k,v){assert.equal(k,"unit_id");assert.equal(v,unit);return this},async maybeSingle(){return {data:{events:[row]},error:null}}}}};
 const sources={async readVisibility(c,u){assert.equal(c,client);assert.equal(u,unit);return {band:true,google:false,scoutbook:true}},async readGoogle(){throw Error("Hidden source must not be read")},async readScoutbook(c,u){assert.equal(u,unit);calls.push("scoutbook");return {events:[row]}},merge(b,g,s,v){assert.equal(b[0],row);assert.equal(g,undefined);assert.equal(s[0],row);assert.equal(v.google,false);return b}};
 const result=await rules.readCalendarEvents(client,unit,sources);assert.equal(result[0],row);assert.deepEqual(calls,["toolbox_band_events","scoutbook"]);
 const hidden=await rules.readCalendarEvents(client,unit,{...sources,readVisibility:async()=>null});assert.equal(hidden.length,0);assert.equal(calls.length,2);
});
test("Saved attendance names bypass calendar defaults; calendar lookup occurs only when starting a new authorized sheet",()=>{
 const js=fs.readFileSync("docs/"+activeAsset("attendance","js"),"utf8");
 assert.ok(js.includes('saved?.title||window.BasecampAttendanceRules.defaultTitle(events,Date.now(),typeName(selected))'));
 assert.ok(js.includes('if(!active||!ready||busy)return;'));
 assert.ok(js.includes('showEditor(data,data.roster)'));
 assert.ok(js.includes('showEditor(null,data,events)'));
 assert.equal((js.match(/BasecampAttendanceRules.readCalendarEvents\(/g)||[]).length,1);
});

test("Attendance shared Back uses the same guarded history return as the local control",()=>{
 const js=fs.readFileSync("docs/"+activeAsset("attendance","js"),"utf8"),app=fs.readFileSync("docs/"+activeAsset("app-email-auth","js"),"utf8");
 assert.ok(!fs.readFileSync("docs/index.html","utf8").includes('id="attendance-back"'));assert.ok(js.includes('if(!active||form.hidden)return false;if(canLeave())'));assert.ok(js.includes('"Back to Attendance History":"Back to PLC & Leadership"'));assert.ok(app.includes('if(!el("leadership-attendance-content").hidden&&attendance.handleBack())return;'));
});

test("Unmarked writable members save as absent without replacing explicit statuses",()=>{
 const rows=[{member_id:"a",status:"unmarked"},{member_id:"b",status:"present"},{member_id:"c",status:"excused"},{member_id:"d",status:"absent"}];
 assert.equal(JSON.stringify(rules.statuses(rows)),JSON.stringify({a:"absent",b:"present",c:"excused",d:"absent"}));
 assert.equal(JSON.stringify(rules.counts(rows)),JSON.stringify({present:1,absent:1,excused:1,unmarked:1}));assert.equal(rows[0].status,"unmarked");
});
