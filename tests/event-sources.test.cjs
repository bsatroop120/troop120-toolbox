const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
test("source priority, stable keys and independent labels",()=>{
 const ctx={window:{},Date};vm.runInNewContext(fs.readFileSync("docs/"+activeAsset("event-sources","js"),"utf8"),ctx);
 const api=ctx.window.BasecampEventSources,base={title:"Fictional Campout",starts_at:"2027-01-01T00:00:00Z",ends_at:"2027-01-03T00:00:00Z"};
 const g=(title,key)=>({...base,title,event_key:"google:"+key.repeat(64)}),s=(title,key)=>({...base,title,event_key:"scoutbook:"+key.repeat(64)});
 const rows=api.merge([base],[g(" fictional  campout ","a"),g("Hike","b")],[s("Hike","c"),s("Another outing","d")]);
 assert.equal(rows.length,3);assert.equal(rows.find(e=>e.title==="Fictional Campout").source,"band");assert.equal(rows.find(e=>e.title==="Hike").source,"google");assert.equal(rows.find(e=>e.title==="Another outing").event_key,"scoutbook:"+"d".repeat(64));assert.equal(api.label(rows.find(e=>e.source==="scoutbook")),"Scoutbook Calendar");
});

test("Hidden sources are filtered before deduplication; re-show preserves source keys",()=>{
 const ctx={window:{},Date};vm.runInNewContext(fs.readFileSync("docs/"+activeAsset("event-sources","js"),"utf8"),ctx);
 const api=ctx.window.BasecampEventSources,base={title:"Campout",starts_at:"2027-01-01T00:00:00Z",ends_at:"2027-01-03T00:00:00Z"},g={...base,event_key:"google:"+"a".repeat(64)},s={...base,title:"Hike",event_key:"scoutbook:"+"b".repeat(64)};
 let rows=api.merge([base],[g],[s],{band:false,google:true,scoutbook:false});assert.equal(rows.length,1);assert.equal(rows[0].event_key,g.event_key);
 assert.equal(api.merge([base],[g],[s],{band:false,google:false,scoutbook:false}).length,0);
 assert.equal(api.merge([base],[g],[s],null).length,0);
 rows=api.merge([base],[g],[s],{band:true,google:true,scoutbook:true});assert.equal(rows.length,2);assert.equal(rows[0].source,"band");
});

test("Matching Scoutbook descriptions follow the visible winning event without changing identity",()=>{
 const ctx={window:{},Date};vm.runInNewContext(fs.readFileSync("docs/"+activeAsset("event-sources","js"),"utf8"),ctx);
 const api=ctx.window.BasecampEventSources,b={title:"Training",starts_at:"2027-01-09T13:00:00Z",ends_at:"2027-01-09T21:00:00Z"},s={...b,event_key:"scoutbook:"+"a".repeat(64),description:"Bring lunch."};
 let rows=api.merge([b],[],[s]);assert.equal(rows.length,1);assert.equal(rows[0].source,"band");assert.equal(rows[0].scoutbook_description,"Bring lunch.");
 rows=api.merge([b],[],[s],{band:true,google:true,scoutbook:false});assert.equal(rows[0].scoutbook_description,undefined);
 rows=api.merge([b],[],[s,{...s,event_key:"scoutbook:"+"b".repeat(64),description:"Different event"}]);assert.equal(rows[0].scoutbook_description,undefined);
 rows=api.merge([],[],[s]);assert.equal(rows[0].description,"Bring lunch.");assert.equal(rows[0].event_key,s.event_key);
});

test("Visible unambiguous Scoutbook map follows the winning event",()=>{
 const ctx={window:{},Date};vm.runInNewContext(fs.readFileSync("docs/"+activeAsset("event-sources","js"),"utf8"),ctx);
 const api=ctx.window.BasecampEventSources,b={title:"Training",starts_at:"2027-01-09T13:00:00Z",ends_at:"2027-01-09T21:00:00Z",event_url:"https://example.invalid/event"},s={...b,event_key:"scoutbook:"+"a".repeat(64),location_url:"https://maps.app.goo.gl/example"};
 let rows=api.merge([b],[],[s]);assert.equal(rows[0].scoutbook_location_url,s.location_url);assert.equal(rows[0].event_url,b.event_url);
 rows=api.merge([b],[],[s],{band:true,google:true,scoutbook:false});assert.equal(rows[0].scoutbook_location_url,undefined);
 rows=api.merge([b],[],[s,{...s,event_key:"scoutbook:"+"b".repeat(64)}]);assert.equal(rows[0].scoutbook_location_url,undefined);
 rows=api.merge([],[],[s]);assert.equal(rows[0].location_url,s.location_url);assert.equal(rows[0].event_url,null);
});

test("Address fallback follows only visible, unambiguous Scoutbook events",()=>{
 const ctx={window:{},Date};vm.runInNewContext(fs.readFileSync("docs/"+activeAsset("event-sources","js"),"utf8"),ctx);
 const api=ctx.window.BasecampEventSources,b={title:"Training",starts_at:"2027-01-09T13:00:00Z",ends_at:"2027-01-09T21:00:00Z",location:"Other venue"},s={...b,event_key:"scoutbook:"+"a".repeat(64),location:"Example Church, 123 Main Street"};
 let rows=api.merge([b],[],[s]);assert.equal(rows[0].scoutbook_location,s.location);assert.equal(rows[0].location,b.location);
 rows=api.merge([b],[],[s],{band:true,google:true,scoutbook:false});assert.equal(rows[0].scoutbook_location,undefined);
 rows=api.merge([b],[],[s,{...s,event_key:"scoutbook:"+"b".repeat(64)}]);assert.equal(rows[0].scoutbook_location,undefined);
 rows=api.merge([],[],[s]);assert.equal(rows[0].location,s.location);
});
