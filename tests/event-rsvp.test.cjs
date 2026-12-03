const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const ctx={window:{}};vm.runInNewContext(fs.readFileSync("docs/"+activeAsset("event-rsvp","js"),"utf8"),ctx);
const rules=ctx.window.BasecampRSVPRules;
test("RSVP preserves stable source keys and uses the BAND fallback only when needed",()=>{
 assert.equal(rules.key({source:"band",title:"Trip",starts_at:"2027-01-01",event_url:"fixture"}),"band:fixture");
 assert.equal(rules.key({source:"band",title:"Trip",starts_at:"2027-01-01"}),"band:2027-01-01|Trip");
 assert.equal(rules.key({source:"scoutbook",event_key:"scoutbook:"+"a".repeat(64)}),"scoutbook:"+"a".repeat(64));
 assert.equal(rules.key({source:"google",event_key:"google:"+"b".repeat(64)}),"google:"+"b".repeat(64));
});
test("Roster shows only Going, Not Going and unanswered responses",()=>{
 const groups=rules.groups([{status:"going"},{status:"not-going"},{status:null}]);
 assert.equal(groups.going.length,1);assert.equal(groups.notGoing.length,1);assert.equal(groups.pending.length,1);
});

test("RSVP names omit redundant role suffixes",()=>{
 assert.equal(rules.memberLabel({name:"Fictional Scout",kind:"Scout"}),"Fictional Scout");
 assert.equal(rules.memberLabel({name:"Fictional Leader",kind:"Adult Leader"}),"Fictional Leader");
 assert.equal(rules.memberLabel({name:"Fictional Parent",kind:"Parent / Adult"}),"Fictional Parent");
});

test("Each response roster groups adults (including parents) before Scouts",()=>{
 const sections=rules.roleGroups([{name:"Scout A",kind:"Scout"},{name:"Leader A",kind:"Adult Leader"},{name:"Parent A",kind:"Parent / Adult"},{name:"Scout B",kind:"Scout"}]);
 assert.equal(sections[0].label,"Adults");assert.equal(sections[1].label,"Scouts");
 assert.equal(sections[0].rows.map(r=>r.name).join(","),"Leader A,Parent A");
 assert.equal(sections[1].rows.map(r=>r.name).join(","),"Scout A,Scout B");
});

test("External members appear separately without being classified as adults or Scouts",()=>{
 const sections=rules.roleGroups([{name:"Guest",kind:"External"},{name:"Scout A",kind:"Scout"},{name:"Leader",kind:"Adult Leader"}]);
 assert.equal(sections.map(s=>s.label).join(","),"Adults,Scouts,External Members");
 assert.equal(sections[0].rows.length,1);assert.equal(sections[1].rows.length,1);assert.equal(sections[2].rows[0].name,"Guest");
 assert.equal(rules.roleGroups([]).length,2);
});
test("External RSVP controls use a separate admin capability and preserve optimistic versions",()=>{
 const js=fs.readFileSync("docs/"+activeAsset("event-rsvp","js"),"utf8");
 assert.ok(js.includes("state.can_manage_external===true"));assert.ok(js.includes("save_toolbox_external_rsvp"));assert.ok(js.includes("remove_toolbox_external_rsvp"));assert.ok(js.includes("p_expected_version:r.version"));assert.ok(js.includes('kind:"External"'));
});

test("Roster names are comma-separated without role labels or trailing commas",()=>{
 assert.equal(rules.rosterNames([{name:"Adult A",kind:"Adult Leader"},{name:"Adult B",kind:"Parent / Adult"}]),"Adult A, Adult B");
 assert.equal(rules.rosterNames([{name:"Scout A",kind:"Scout"}]),"Scout A");
 assert.equal(rules.rosterNames([]),"");
});
