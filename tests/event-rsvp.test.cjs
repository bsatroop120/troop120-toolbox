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

test("RSVP group counts follow the rendered response groups and refresh after a response changes",async()=>{
 const makeNode=tag=>({
  tag,className:"",textContent:"",dataset:{},children:[],handlers:{},
  append(...children){this.children.push(...children);},
  replaceChildren(){this.children=[];},
  addEventListener(type,handler){this.handlers[type]=handler;},
  setAttribute(){},showModal(){this.open=true;}
 });
 const nodes=new Map(),el=id=>{if(!nodes.has(id))nodes.set(id,makeNode(id));return nodes.get(id);};
 const document={createElement:makeNode,querySelectorAll:()=>[]};
 const sandbox={window:{},document};
 vm.runInNewContext(fs.readFileSync("docs/"+activeAsset("event-rsvp","js"),"utf8"),sandbox);
 const adult={name:"Adult A",kind:"Adult Leader",status:"going",personal:true,editable:true,member_id:"adult",version:1};
 const roster=[adult,{name:"Scout A",kind:"Scout",status:"going"},{name:"Scout B",kind:"Scout",status:"not-going"},{name:"Scout C",kind:"Scout",status:null}];
 const guests=[{name:"Guest A",status:"going"}];
 const state={enabled:true,accepting:true,roster,external_members:guests};
 const client={rpc:async(name,args)=>{
  if(name==="get_toolbox_rsvp")return {data:state};
  if(name==="save_toolbox_rsvp"){adult.status=args.p_status;return {data:state};}
  if(name==="list_toolbox_rsvp_events")return {data:{events:[]}};
  throw Error("Unexpected RPC: "+name);
 }};
 const controller=sandbox.window.createBasecampRSVP({client,el,getUnit:()=>"fixture-unit",getGeneration:()=>1,eventWhen:()=>""});
 const find=(parent,predicate)=>parent.children.flatMap(child=>[...(predicate(child)?[child]:[]),...find(child,predicate)]);
 const headings=type=>{
  const card=find(el("rsvp-body"),n=>n.dataset.group===type)[0];
  return find(card,n=>n.className==="rsvp-roster-subheading").map(n=>n.children.map(c=>c.textContent).join(""));
 };
 const summary=()=>find(el("rsvp-body"),n=>n.className==="rsvp-counts")[0].textContent;
 controller.button({source:"band",title:"Fixture trip",starts_at:"2027-01-01"}).handlers.click();
 await new Promise(setImmediate);
 assert.deepEqual(headings("going"),["Adults (1)","Scouts (1)","External Members (1)"]);
 assert.deepEqual(headings("not-going"),["Adults (0)","Scouts (1)"]);
 assert.equal(summary(),"Attending: 1 Scouts · 1 Adult Leaders · 0 Parents / Adults · 1 External Members");
 find(el("rsvp-body"),n=>n.className==="rsvp-choice secondary"&&n.dataset.choice==="not-going")[0].handlers.click();
 await new Promise(setImmediate);
 assert.deepEqual(headings("going"),["Adults (0)","Scouts (1)","External Members (1)"]);
 assert.deepEqual(headings("not-going"),["Adults (1)","Scouts (1)"]);
 assert.equal(summary(),"Attending: 1 Scouts · 0 Adult Leaders · 0 Parents / Adults · 1 External Members");
});
