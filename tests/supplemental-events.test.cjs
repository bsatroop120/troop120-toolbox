"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),S=require("../docs/supplemental-events-v1.js");
const source="supplemental:11111111-1111-4111-8111-111111111111",now=Date.parse("2026-12-04T12:00:00Z");
const event={source,event_key:source+":"+"a".repeat(64),title:"Same outing",source_name:"Private test calendar",visibility:"only_me",default_type:"other",starts_at:"2026-12-05T10:00:00Z",ends_at:"2026-12-05T11:00:00Z",all_day:false,categories:[]};
const response={events:[event],source_count:1,truncated:false,needs_sync:false,refreshed_at:"2026-12-04T10:00:00Z"};
test("supplemental data stays distinct from identical troop events and strips non-summary properties",()=>{
 const row=S.parse({...response,events:[{...event,feed_url:"sensitive",description:"sensitive",location:"sensitive"}]});
 const troop={...event,source:"scoutbook",event_key:"scoutbook:"+"b".repeat(64)};
 assert.equal(S.merge([troop],row,now).length,2);
 assert.equal(S.merge([troop,event],null,now).length,1);
 assert.equal(row.events[0].feed_url,undefined);assert.equal(row.events[0].description,undefined);assert.equal(row.events[0].location,undefined);
 assert.equal(S.label(event),"Private test calendar (Only Me)");
});
test("invalid or missing authorization responses fail closed",async()=>{
 assert.throws(()=>S.parse({...response,events:[{...event,source:"scoutbook"}]}));
 assert.throws(()=>S.parse({...response,events:[event,event]}));
 assert.throws(()=>S.parse({...response,events:[{...event,visibility:"unknown"}]}));
 assert.equal(await S.read({rpc:async()=>({error:{message:"denied"},data:response})},"unit"),null);
 assert.equal(await S.read({rpc:async()=>({data:{...response,events:[{...event,event_key:"bad"}]}})},"unit"),null);
 assert.equal(S.merge([],S.parse(response),Date.parse("2026-12-06")).length,0);
});

test("automatic refresh sends no source identifier and throttles repeat browser requests",async()=>{
 let calls=0,body;
 const client={functions:{invoke:async(name,args)=>{calls++;body=args.body;return {data:{status:"updated"}};}}};
 assert.equal(await S.refreshDue(client,"unit",1000000),"updated");
 assert.deepEqual(body,{unit_id:"unit",mode:"auto"});
 assert.equal(await S.refreshDue(client,"unit",1001000),"cached");
 assert.equal(calls,1);
 assert.equal(await S.refreshDue(client,"unit",1400000),"updated");
 assert.equal(calls,2);
});

test("Additional events accept stable custom type identifiers",()=>{
 const key="custom_"+"a".repeat(32);
 assert.equal(S.parse({...response,events:[{...event,default_type:key}]}).events[0].default_type,key);
});
