const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
test("source priority, stable keys and independent labels",()=>{
 const ctx={window:{},Date};vm.runInNewContext(fs.readFileSync("docs/event-sources-v2.js","utf8"),ctx);
 const api=ctx.window.BasecampEventSources,base={title:"Fictional Campout",starts_at:"2027-01-01T00:00:00Z",ends_at:"2027-01-03T00:00:00Z"};
 const g=(title,key)=>({...base,title,event_key:"google:"+key.repeat(64)}),s=(title,key)=>({...base,title,event_key:"scoutbook:"+key.repeat(64)});
 const rows=api.merge([base],[g(" fictional  campout ","a"),g("Hike","b")],[s("Hike","c"),s("Another outing","d")]);
 assert.equal(rows.length,3);assert.equal(rows.find(e=>e.title==="Fictional Campout").source,"band");assert.equal(rows.find(e=>e.title==="Hike").source,"google");assert.equal(rows.find(e=>e.title==="Another outing").event_key,"scoutbook:"+"d".repeat(64));assert.equal(api.label(rows.find(e=>e.source==="scoutbook")),"Scoutbook Calendar");
});
