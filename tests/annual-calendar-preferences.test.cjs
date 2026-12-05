"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),P=require("../docs/annual-calendar-preferences-v1.js");
const a={unit:"unit",actor:"actor-a",generation:1},b={unit:"unit",actor:"actor-b",generation:2};
test("strict preference keys and response shape",()=>{
 const source="supplemental:11111111-1111-4111-8111-111111111111";
 assert.deepEqual(P.parse({hidden_sources:[source,"band"],hidden_types:["school"]}),{hidden_sources:[source,"band"],hidden_types:["school"]});
 assert.throws(()=>P.parse({hidden_sources:["__proto__"],hidden_types:[]}));
 assert.throws(()=>P.parse({hidden_sources:["band","band"],hidden_types:[]}));
 assert.throws(()=>P.parse({hidden_sources:[],hidden_types:["not-a-type"]}));
});
test("rapid changes save in order, read waits, and every write is actor-bound",async()=>{
 const calls=[];let release;const gate=new Promise(r=>release=r);
 const client={rpc:async(name,args)=>{calls.push({name,args});if(calls.length===1)await gate;return {data:name.startsWith("get_")?{hidden_sources:[],hidden_types:[]}:true};}};
 const p=P.create(client,()=>a);
 const first=p.save(a,"source","band",false),second=p.save(a,"source","band",true),read=p.read(a);
 await Promise.resolve();
 assert.equal(calls.length,1);
 release();assert.equal(await first,true);assert.equal(await second,true);
 assert.deepEqual(await read,{hidden_sources:[],hidden_types:[]});
 assert.deepEqual(calls.slice(0,2).map(c=>c.args.p_visible),[false,true]);
 assert.ok(calls.every(c=>c.args.p_expected_actor==="actor-a"));
});
test("account switch blocks queued writes and reads for the old account",async()=>{
 let context=a,release;const gate=new Promise(r=>release=r),calls=[];
 const p=P.create({rpc:async(name,args)=>{calls.push({name,args});await gate;return {data:true};}},()=>context);
 const first=p.save(a,"source","band",false),second=p.save(a,"type","school",false);
 await Promise.resolve();context=b;release();
 assert.equal(await first,false);assert.equal(await second,false);
 assert.equal(await p.read(a),null);assert.equal(calls.length,1);
 assert.equal(calls[0].args.p_expected_actor,"actor-a");
});
test("failed saves are reported; reset sends only the account-bound reset command",async()=>{
 const calls=[],p=P.create({rpc:async(name,args)=>{calls.push(args);return args.p_group==="reset"?{data:true}:{error:{message:"unavailable"}};}},()=>a);
 assert.equal(await p.save(a,"source","band",false),false);
 assert.equal(await p.save(a,"source","bad",false),false);
 assert.equal(await p.save(a,"reset",null,null),true);
 assert.deepEqual(calls[1],{p_unit_id:"unit",p_expected_actor:"actor-a",p_group:"reset",p_key:null,p_visible:null});
});

test("only five event-type filter groups; core troop types cannot be hidden by old preferences",()=>{
 assert.deepEqual(P.filterGroups.map(g=>[g.label,...g.keys]),[
  ["Holiday","holiday"],["School Event","school"],["PLC & Committee","leadership"],
  ["Council & District","council","district"],["Uncategorized","other"]
 ]);
 const old=["meeting","noMeeting","outing","fundraising","school","other","district"];
 assert.deepEqual({...P.typeVisibility(old)},{school:false,other:false});
 assert.deepEqual({...P.typeVisibility(["council","district","holiday","leadership"])},{holiday:false,leadership:false,council:false,district:false});
 assert.deepEqual({...P.typeVisibility([])},{});
});

test("Configured availability controls which stable types can be hidden",()=>{
 const key="custom_"+"a".repeat(32),catalog={version:1,types:[{key:"holiday",label:"Holiday",filter:false},{key,label:"Service",filter:true},{key:"meeting",label:"Meeting",filter:true}]};
 assert.deepEqual(P.groupsFor(catalog).map(g=>g.label),["Service","Meeting"]);
 assert.deepEqual({...P.typeVisibility(["holiday",key,"meeting"],catalog)},{[key]:false,meeting:false});
 assert.deepEqual(P.parse({hidden_sources:[],hidden_types:[key]}).hidden_types,[key]);
});
