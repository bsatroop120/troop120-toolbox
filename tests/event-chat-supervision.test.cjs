"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const {activeAsset}=require("./active-assets.cjs");
test("Event Chat reuses server-provided supervision without a separate setup dialog",()=>{
 const code=fs.readFileSync("docs/"+activeAsset("event-chat"),"utf8");
 assert.doesNotMatch(code,/Configure supervision|Save supervisors|event-chat-supervisors|get_toolbox_event_chat_supervisors|save_toolbox_event_chat_supervisors/);
 assert.match(code,/model\.mode==="open"&&model\.safe/);
 assert.match(code,/get_toolbox_event_chat/);
});
