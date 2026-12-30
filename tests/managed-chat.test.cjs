const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
test("Managed communication uses separate supervised endpoints, plain text, and verified roster",()=>{
 const js=fs.readFileSync("docs/"+activeAsset("managed-chat","js"),"utf8"),app=fs.readFileSync("docs/"+activeAsset("app-email-auth","js"),"utf8"),h=fs.readFileSync("docs/index.html","utf8");
 for(const rpc of ["list_toolbox_chat_rooms","read_toolbox_chat_room","send_toolbox_chat_room","get_toolbox_chat_admin","save_toolbox_chat_room","pause_toolbox_chat_room","remove_toolbox_post"])assert.ok(js.includes(rpc));
 assert.ok(!js.includes("innerHTML"));assert.ok(js.includes("p_review:true"));assert.ok(js.includes("p_review:false"));assert.ok(js.includes("verified.length<2"));
 assert.ok(app.includes('addNav("chat-admin-panel","Posts & Chats","admin-navigation"'));assert.ok(app.includes("setManagedChatNavigation"));assert.ok(h.includes('id="ca-attest"'));assert.ok(h.includes('id="pc-room-list"'));assert.ok(h.includes("./"+activeAsset("managed-chat","js")));
 assert.ok(fs.readFileSync("docs/"+activeAsset("posts-chats","js"),"utf8").includes("get_toolbox_troop_removed_posts"));
});

test("Posts and assigned chat rooms share one user navigation and submenu",()=>{
 const app=fs.readFileSync("docs/"+activeAsset("app-email-auth","js"),"utf8"),h=fs.readFileSync("docs/index.html","utf8"),js=fs.readFileSync("docs/"+activeAsset("managed-chat","js"),"utf8");
 assert.ok(!app.includes('addNav("chat-rooms-panel"'));
 assert.ok(app.includes('if(id==="posts-chats-panel"&&!postsChatsAvailable&&!managedChatAvailable)return;'));
 assert.ok(app.includes('postsChatsAvailable?"Posts & Chats":"Chats"'));
 assert.ok(app.includes('if(!postsChatsAvailable)kind="chat";'));
 assert.ok(h.indexOf('id="posts-chats-panel"')<h.indexOf('id="chat-rooms-panel"'));
 assert.ok(h.indexOf('id="chat-rooms-panel"')<h.indexOf('id="pc-chat"'));
 assert.ok(h.indexOf('id="pc-chat"')<h.indexOf('id="cr-managed-conversation"'));
 assert.ok(js.includes("const choices=rooms;"));assert.doesNotMatch(js,/Basecamp Testing Group|pilot-testing-group|hasPilot/);
 assert.ok(js.includes('b.addEventListener("click",()=>onRoomSelection(r.id))'));
 assert.ok(!h.includes('id="cr-room"'));
 assert.ok(h.includes('class="pc-layout"')&&h.includes('class="pc-submenu"')&&h.includes('class="pc-content"'));
 // Explicit destinations take precedence over remembered rooms; both still
 // go through the managed-chat controller's current membership checks.
 assert.ok(app.includes('managedChat.open(roomId??pageState.get("chat-room")??null)')&&app.includes('managedChat.selectRoom(roomId)'));
 assert.ok(js.includes('if(rooms.some(r=>r.id===roomId&&r.available))selected=roomId;'));
 assert.ok(js.includes('rooms.find(r=>r.id===saved&&r.available)'));
 assert.ok(app.includes('el("pc-tab-post").hidden=!postsChatsAvailable;'));
 assert.ok(js.includes("if(!rooms.some(r=>r.id===id))return;"));
 assert.ok(js.includes('el("cr-managed-conversation").hidden=!active||!room;'));
});

test("Communication refreshes automatically without a header refresh button",()=>{
 const h=fs.readFileSync("docs/index.html","utf8"),app=fs.readFileSync("docs/"+activeAsset("app-email-auth","js"),"utf8"),p=fs.readFileSync("docs/"+activeAsset("posts-chats","js"),"utf8"),m=fs.readFileSync("docs/"+activeAsset("managed-chat","js"),"utf8");
 assert.ok(!h.includes('id="pc-refresh"')&&!app.includes('el("pc-refresh")'));
 assert.ok(p.includes("setTimeout(()=>void refresh()")&&m.includes("setTimeout(()=>void refresh()"));
});

test("Approved-member posts are independent of the private pilot and supervised rooms",()=>{
 const app=fs.readFileSync("docs/"+activeAsset("app-email-auth","js"),"utf8"),p=fs.readFileSync("docs/"+activeAsset("posts-chats","js"),"utf8");
 assert.ok(app.includes('capability("get_toolbox_communication_access")'));
 assert.doesNotMatch(app,/pilotChatAvailable|showPilotChatRoom|hasPilot:/);
 assert.ok(app.includes("postsChatsAvailable=communicationData?.posts===true;"));
 assert.doesNotMatch(fs.readFileSync("docs/index.html","utf8"),/Basecamp Testing Group/);
 assert.ok(!app.includes("canPreviewPostsChats"));
 assert.ok(p.includes('kind==="chat"?"list_toolbox_posts_chat":"list_toolbox_troop_posts"'));
 assert.ok(p.includes('kind==="chat"?"send_toolbox_posts_chat":"send_toolbox_troop_posts"'));
 assert.ok(p.includes("get_toolbox_troop_post_unread"));
});

test("Permanent Delete confirms exact room and version, preserves Pause, and removes only the deleted room",async()=>{
 const js=fs.readFileSync("docs/"+activeAsset("managed-chat","js"),"utf8");
 assert.ok(js.includes('button("Delete",()=>void deleteRoom(room)'));
 assert.ok(js.includes('button("Pause",()=>void pause(room)'));
 const start=js.indexOf(" async function deleteRoom(room){"),end=js.indexOf(" async function reviewRoom",start);
 assert.ok(start>=0&&end>start);
 const vm=require("node:vm"),calls=[],status=[],target={id:"target",name:"Target room",version:3},other={id:"other",name:"Other room",version:1};
 const scope={busy:false,form:{hidden:true},window:{confirm:()=>false},getUnit:()=>"unit",getGeneration:()=>1,seq:0,controls(){},say:(...args)=>status.push(args),valid:()=>true,client:{rpc:async(...args)=>{calls.push(args);return {data:true}}},model:{rooms:[target,other]},reviewId:"target",reviewRows:[{}],reviewList:{replaceChildren(){}},review:{hidden:false},editing:null,draft:new Map(),paintRooms(){},onSaved(){calls.push("refresh")}};
 vm.createContext(scope);vm.runInContext(js.slice(start,end)+"\nthis.remove=deleteRoom;",scope);
 await scope.remove(target);assert.equal(calls.length,0);
 scope.window.confirm=()=>true;await scope.remove(target);
 assert.equal(calls[0][0],"delete_toolbox_chat_room");assert.equal(calls[0][1].p_room_id,"target");assert.equal(calls[0][1].p_expected_version,3);assert.equal(scope.model.rooms.length,1);assert.equal(scope.model.rooms[0].id,"other");assert.equal(scope.review.hidden,true);assert.equal(calls[1],"refresh");
});


test("Chat supervisor verification is persistent, preserves valid attestations, and clears ineligible or revoked leaders",()=>{
 const js=fs.readFileSync("docs/"+activeAsset("managed-chat","js"),"utf8"),html=fs.readFileSync("docs/index.html","utf8");
 assert.ok(js.includes('verify.checked?"infinity":null'));
 assert.ok(!js.includes('expiry.type="date"'));
 assert.ok(js.includes('members.filter(m=>m.verified_until==="infinity")'));
 assert.ok(html.includes("Verification does not automatically expire."));
 const start=js.indexOf(" function accountDraft("),end=js.indexOf(" function original(",start);
 const scope={today:()=>"2026-12-06"};
 const vm=require("node:vm");vm.createContext(scope);vm.runInContext(js.slice(start,end)+"\nthis.draft=accountDraft;",scope);
 const staff={staff:true,member_id:"m",profile_id:"p"};
 assert.equal(scope.draft(staff,{verified_until:"infinity",female_supervisor:true}).verified_until,"infinity");
 assert.equal(scope.draft(staff,{verified_until:"2026-12-06"}).verified_until,"infinity");
 assert.equal(scope.draft(staff,{verified_until:"2026-12-05",female_supervisor:true}).verified_until,null);
 assert.equal(scope.draft({...staff,staff:false},{verified_until:"infinity",female_supervisor:true}).female_supervisor,false);
 assert.equal(scope.draft(staff,null).verified_until,null);
});
