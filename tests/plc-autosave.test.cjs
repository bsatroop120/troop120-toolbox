"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {create}=require("../docs/plc-autosave-v1.js");
test("edits made during a save are sent after the first version is confirmed",async()=>{
 let release;const calls=[],states=[];
 const writer=create({delay:10000,onStatus:(s,state)=>states.push(state),save:async(value,version)=>{
  calls.push({value,version});if(calls.length===1)await new Promise(resolve=>{release=resolve;});return {version:version+1};
 }});
 writer.initialize({text:""},0);writer.edit({text:"first"});const pending=writer.flush();
 writer.edit({text:"second"});const concurrent=writer.flush();release();assert.equal(await pending,true);assert.equal(await concurrent,true);
 assert.deepEqual(calls,[{value:{text:"first"},version:0},{value:{text:"second"},version:1}]);
 assert.equal(writer.isDirty(),false);assert.equal(states.at(-1),"saved");writer.close();
});
test("failed writes remain dirty until retry confirms a save",async()=>{
 let offline=true;const states=[];
 const writer=create({delay:10000,onStatus:(s,state)=>states.push(state),save:async(_value,version)=>{if(offline)throw Error("offline");return {version:version+1};}});
 writer.initialize({text:"old"},4);writer.edit({text:"new"});assert.equal(await writer.flush(),false);
 assert.equal(writer.isDirty(),true);assert.equal(states.at(-1),"error");offline=false;
 assert.equal(await writer.retry(),true);assert.equal(writer.getVersion(),5);assert.equal(writer.isDirty(),false);writer.close();
});
