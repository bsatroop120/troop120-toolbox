const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const source=fs.readFileSync("docs/communication-realtime-v1.js","utf8");

test("Realtime refreshes the signed-in account, coalesces events, and discards stale subscriptions",async()=>{
 const timers=new Map(),windowEvents={},documentEvents={},channels=[],removed=[];
 const document={hidden:false,addEventListener:(name,callback)=>documentEvents[name]=callback};
 const window={addEventListener:(name,callback)=>windowEvents[name]=callback};
 let tick=0,actor="first",unit="unit-one",generation=1,refreshes=0;
 vm.runInNewContext(source,{window,document,setTimeout:f=>{timers.set(++tick,f);return tick;},clearTimeout:id=>timers.delete(id)});
 function runTimers(){const batch=[...timers.values()];timers.clear();batch.forEach(callback=>callback());}
 const client={
  channel(name){
   const channel={name,events:{},on(_,filter,callback){this.events[filter.event]={filter,callback};return this;},subscribe(callback){this.status=callback;return this;}};
   channels.push(channel);return channel;
  },
  async removeChannel(channel){removed.push(channel);}
 };
 const controller=window.createBasecampCommunicationRealtime({client,getActor:()=>actor,getUnit:()=>unit,getGeneration:()=>generation,reconcile:()=>refreshes++});
 await Promise.all([controller.start(),controller.start()]);
 assert.equal(channels.length,1);
 const first=channels[0],emit=(channel,event,unit_id)=>channel.events[event].callback({new:{unit_id}});
 assert.equal(first.events.INSERT.filter.filter,"profile_id=eq.first");
 first.status("SUBSCRIBED");
 emit(first,"INSERT",unit);
 emit(first,"UPDATE",unit);
 runTimers();
 assert.equal(refreshes,1);
 emit(first,"UPDATE","unrelated-unit");
 runTimers();
 assert.equal(refreshes,1);
 document.hidden=true;
 emit(first,"UPDATE",unit);
 runTimers();
 assert.equal(refreshes,1);
 document.hidden=false;
 documentEvents.visibilitychange();
 windowEvents.online();
 runTimers();
 assert.equal(refreshes,2);
 actor="next";generation++;
 await controller.start();
 assert.deepEqual(removed,[first]);
 emit(first,"UPDATE",unit);
 runTimers();
 assert.equal(refreshes,2);
 channels[1].status("SUBSCRIBED");
 runTimers();
 assert.equal(refreshes,3);
 controller.reset();
 assert.equal(timers.size,0);
});
