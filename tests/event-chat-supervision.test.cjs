"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const {activeAsset}=require("./active-assets.cjs");
test("Event Chat reuses server-provided supervision without a separate setup dialog",()=>{
 const code=fs.readFileSync("docs/"+activeAsset("event-chat"),"utf8");
 assert.doesNotMatch(code,/Configure supervision|Save supervisors|event-chat-supervisors|get_toolbox_event_chat_supervisors|save_toolbox_event_chat_supervisors/);
 assert.match(code,/model\.mode==="open"&&model\.safe/);
 assert.match(code,/get_toolbox_event_chat/);
});

test("Event Chat modernization preserves top composer, newest-first history and accessible actions",()=>{
 const code=fs.readFileSync("docs/"+activeAsset("event-chat"),"utf8"),css=fs.readFileSync("docs/"+activeAsset("event-chat","css"),"utf8");
 assert.match(code,/dialog\.append\(header,top,order,list,older\)/);
 assert.match(code,/All messages · Newest first/);
 assert.match(code,/event-chat-avatar/);
 assert.match(code,/post\.setAttribute\("aria-label","Post message"\)/);
 assert.match(code,/react\.setAttribute\("aria-pressed",String\(!!m\.liked\)\)/);
 assert.match(code,/p_action:action/);
 assert.match(css,/\.event-chat-messages\{overflow:auto/);
 assert.match(css,/\.event-chat-header\{[^}]*background:#E7EDF1;color:#405965/);
 assert.match(css,/data-basecamp-appearance="dark"\] \.event-chat-header/);
 assert.match(css,/\.event-chat-message\{[^}]*border-radius:10px/);
});
