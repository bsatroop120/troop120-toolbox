const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
test("Managed communication uses separate supervised endpoints, plain text, and verified roster",()=>{
 const js=fs.readFileSync("docs/managed-chat-v2.js","utf8"),app=fs.readFileSync("docs/app-email-auth-v47.js","utf8"),h=fs.readFileSync("docs/index.html","utf8");
 for(const rpc of ["list_toolbox_chat_rooms","read_toolbox_chat_room","send_toolbox_chat_room","get_toolbox_chat_admin","save_toolbox_chat_room","pause_toolbox_chat_room","remove_toolbox_post"])assert.ok(js.includes(rpc));
 assert.ok(!js.includes("innerHTML"));assert.ok(js.includes("p_review:true"));assert.ok(js.includes("p_review:false"));assert.ok(js.includes("verified.length<2"));
 assert.ok(app.includes('addNav("chat-admin-panel","Posts & Chats","admin-navigation"'));assert.ok(app.includes("setManagedChatNavigation"));assert.ok(h.includes('id="ca-attest"'));assert.ok(h.includes('id="cr-room"'));assert.ok(h.includes("./managed-chat-v2.js"));
 assert.ok(fs.readFileSync("docs/posts-chats-v4.js","utf8").includes("get_toolbox_removed_posts"));
});

test("Posts and assigned chat rooms share one user navigation and selector",()=>{
 const app=fs.readFileSync("docs/app-email-auth-v47.js","utf8"),h=fs.readFileSync("docs/index.html","utf8"),js=fs.readFileSync("docs/managed-chat-v2.js","utf8");
 assert.ok(!app.includes('addNav("chat-rooms-panel"'));
 assert.ok(app.includes('if(id==="posts-chats-panel"&&!postsChatsPreview&&!managedChatAvailable)return;'));
 assert.ok(app.includes('postsChatsPreview?"Posts & Chats":"Chats"'));
 assert.ok(app.includes('if(!postsChatsPreview)kind="chat";'));
 assert.ok(h.indexOf('id="posts-chats-panel"')<h.indexOf('id="chat-rooms-panel"'));
 assert.ok(h.indexOf('id="chat-rooms-panel"')<h.indexOf('id="pc-chat"'));
 assert.ok(h.indexOf('id="pc-chat"')<h.indexOf('id="cr-managed-conversation"'));
 assert.ok(js.includes('if(hasPilot())picker.append(new Option("Basecamp Testing Group",PILOT));'));
 assert.ok(js.includes('const pilot=active&&selected===PILOT&&hasPilot();'));
});
