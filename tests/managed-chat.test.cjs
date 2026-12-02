const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
test("Managed communication uses separate supervised endpoints, plain text, and verified roster",()=>{
 const js=fs.readFileSync("docs/managed-chat-v1.js","utf8"),app=fs.readFileSync("docs/app-email-auth-v46.js","utf8"),h=fs.readFileSync("docs/index.html","utf8");
 for(const rpc of ["list_toolbox_chat_rooms","read_toolbox_chat_room","send_toolbox_chat_room","get_toolbox_chat_admin","save_toolbox_chat_room","pause_toolbox_chat_room","remove_toolbox_post"])assert.ok(js.includes(rpc));
 assert.ok(!js.includes("innerHTML"));assert.ok(js.includes("p_review:true"));assert.ok(js.includes("p_review:false"));assert.ok(js.includes("verified.length<2"));
 assert.ok(app.includes('addNav("chat-admin-panel","Posts & Chats","admin-navigation"'));assert.ok(app.includes("setManagedChatNavigation"));assert.ok(h.includes('id="ca-attest"'));assert.ok(h.includes('id="cr-room"'));assert.ok(h.includes("./managed-chat-v1.js"));
 assert.ok(fs.readFileSync("docs/posts-chats-v3.js","utf8").includes("get_toolbox_removed_posts"));
});
