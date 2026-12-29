"use strict";
const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const posts=fs.readFileSync("docs/"+activeAsset("posts-chats","js"),"utf8");
const rooms=fs.readFileSync("docs/"+activeAsset("managed-chat","js"),"utf8");

test("Unread navigation badges share a member-scoped count and acknowledge only the displayed room",async()=>{
 class Node{
  constructor(tag="div"){this.tag=tag;this.hidden=false;this.dataset={};this.children=[];this.attrs={};this.className="";this.textContent="";this.value="";this.classList={add:c=>this.className+=" "+c};}
  append(...items){this.children.push(...items)}
  replaceChildren(...items){this.children=items}
  setAttribute(k,v){this.attrs[k]=v}
  removeAttribute(k){delete this.attrs[k]}
  querySelectorAll(q){return this.children.filter(n=>typeof n==="object"&&n.tag===q)}
  addEventListener(){}
  querySelector(q){const match=n=>q==="span"?n.tag==="span":q==="button[type=submit]"?n.tag==="button":q.startsWith(".")?n.className.split(" ").includes(q.slice(1)):q.includes("data-pc-unread")?n.dataset.pcUnread===q.split('"')[1]:q.includes("data-panel")?n.dataset.panel==="posts-chats-panel":false;for(const n of this.children){if(typeof n!=="object")continue;if(match(n))return n;const found=n.querySelector?.(q);if(found)return found;}return null}
 }
 const ids=new Map(),el=id=>{if(!ids.has(id))ids.set(id,new Node());return ids.get(id)};
 for(const name of ["navigation","account-navigation"]){const b=new Node("button");b.dataset.panel="posts-chats-panel";b.append(new Node("span"));el(name).append(b)}
 for(const kind of ["post","chat","comment"])el("pc-"+kind+"-form").append(new Node("button"));
 const events={},document={hidden:false,createElement:t=>new Node(t),createTextNode:t=>t,addEventListener:(n,fn)=>(events[n]??=[]).push(fn),dispatchEvent:e=>{for(const fn of events[e.type]||[])fn(e)}};
 class CustomEvent{constructor(type,{detail}){this.type=type;this.detail=detail}}
 const calls=[],counts={post:2,post_ids:[101,102],chat:5,rooms:{"room-a":3,"room-b":2}};
 const assigned=[{id:"room-a",name:"Room A",available:true},{id:"room-b",name:"Room B",available:true},{id:"room-locked",name:"Locked room",available:false}];
 const client={rpc:async(name,args)=>{
  if(name==="list_toolbox_chat_rooms")return {data:assigned};calls.push({name,args});
  if(args.p_kind==="room"&&args.p_room_id==="room-a"){counts.chat=2;counts.rooms={"room-b":2};}
  // Message 14 disappeared before acknowledgment; the server leaves that cursor unchanged.
  if(args.p_kind==="room"&&args.p_room_id==="room-b"&&args.p_through===13){counts.chat=0;counts.rooms={};}
  return {data:{...counts}};
 }};
 // Entry editing has its own browser coverage; this fixture exercises unread state only.
 const window={createBasecampCommunicationActions:()=>({attach(){},reset(){},isActive:()=>false,canSwitch:()=>true})};
 for(const source of [posts,rooms])new Function("window","document","CustomEvent","setTimeout","clearTimeout",source)(window,document,CustomEvent,()=>0,()=>{});
 const ctrl=window.createBasecampPostsChats({client,el,getUnit:()=>"unit",getGeneration:()=>1});
 const roomCtrl=window.createBasecampManagedChat({client,el,getUnit:()=>"unit",getGeneration:()=>1,onAvailability:()=>{},hasPilot:()=>true});
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 const badge=(root,kind)=>el(root).querySelector('[data-pc-unread="'+kind+'"]');
 roomCtrl.start();ctrl.startUnread();await flush();
 assert.deepEqual(el("pc-room-list").children.filter(n=>n.dataset.roomId).map(n=>n.dataset.roomId),assigned.map(r=>r.id),"Retired testing room cannot reappear even with a legacy capability callback");
 const roomBadge=id=>el("pc-room-list").children.find(n=>n.dataset.roomId===id).querySelector(".pc-room-unread");
 assert.equal(calls[0].name,"get_toolbox_communication_unread_details_v2");
 assert.equal(roomBadge("room-a").textContent,"3");assert.equal(roomBadge("room-b").textContent,"2");assert.equal(roomBadge("room-locked").hidden,true);
 for(const root of ["navigation","account-navigation"]){assert.equal(badge(root,"post").textContent,"2");assert.equal(badge(root,"chat").textContent,"5");assert.equal(badge(root,"chat").hidden,false)}
 document.dispatchEvent(new CustomEvent("basecamp:managed-chat-viewed",{detail:{roomId:"room-a",through:12}}));await flush();
 assert.deepEqual(calls.at(-1).args,{p_unit_id:"unit",p_kind:"room",p_through:12,p_room_id:"room-a"});
 assert.equal(badge("navigation","chat").textContent,"2");assert.equal(badge("navigation","post").textContent,"2");
 assert.equal(roomBadge("room-a").hidden,true);assert.equal(roomBadge("room-b").textContent,"2");
 counts.post=7;counts.post_ids=[101,102];ctrl.reconcile();await flush();
 assert.equal(badge("navigation","post").textContent,"7","Post unread badge counts comments individually while IDs still identify affected posts");
 const n=calls.length;
 document.dispatchEvent(new CustomEvent("basecamp:managed-chat-viewed",{detail:{roomId:"room-a",through:12}}));await flush();assert.equal(calls.length,n);
 document.hidden=true;document.dispatchEvent(new CustomEvent("basecamp:managed-chat-viewed",{detail:{roomId:"room-b",through:14}}));await flush();assert.equal(calls.length,n);
 document.hidden=false;
 document.dispatchEvent(new CustomEvent("basecamp:managed-chat-viewed",{detail:{roomId:"room-b",through:14}}));await flush();
 assert.equal(badge("navigation","chat").textContent,"2","A deleted cursor does not falsely clear remaining unread messages");
 document.dispatchEvent(new CustomEvent("basecamp:managed-chat-viewed",{detail:{roomId:"room-b",through:13}}));await flush();
 assert.equal(calls.at(-1).args.p_through,13,"A lower reconciled cursor can retry after a deletion race");
 assert.equal(badge("navigation","chat").hidden,true,"The next visible cursor clears the remaining room count");
 ctrl.reset();assert.equal(badge("navigation","chat").hidden,true);assert.equal(badge("account-navigation","post").hidden,true);assert.equal(roomBadge("room-b").hidden,true);
});
test("Managed chat acknowledges only the newest returned message from its active foreground room",()=>{
 assert.match(rooms,/if\(!older&&!document\.hidden&&valid\(s,e,id\)&&rows\.length\)/);
 assert.match(rooms,/const through=rows\[0\]\.id/);
 assert.match(rooms,/detail:\{roomId:id,through\}/);
 assert.equal((rooms.match(/basecamp:managed-chat-viewed/g)||[]).length,1);
});

test("Post detail acknowledges only loaded activity, including replies to an author's own post",()=>{
 const fn=posts.match(/function markPostOpened\(id,through\)\{[\s\S]*?\n \}/)[0];
 const run=new Function("data","pendingPosts","syncUnread","document","panel","postFeedCovered","unreadPostIds", "let unreadEnabled=true,active=true,tab='post',selected=101;"+fn+";return markPostOpened;");
 const pending=new Map();let sent=0;
 const ack=run({post:[{id:101,mine:true}]},pending,()=>sent++,{hidden:false},{hidden:false},()=>false,new Set([101]));
 ack(101,110);assert.equal(pending.get(101),110);assert.equal(sent,1);
 ack(101,109);assert.equal(pending.get(101),110,"Older snapshots cannot overwrite a newer pending cursor");
 ack(102,120);assert.equal(pending.has(102),false,"No other post may be cleared");
 assert.match(posts,/postId!==null\?"post_activity":null/);
 assert.match(posts,/if\(postId!==null&&pendingPosts\.get\(postId\)<=through\)pendingPosts\.delete\(postId\)/);
 assert.match(posts,/if\(kind==="comment"&&before===null\)markPostOpened\(parent,Math\.max\(parent,data\.comment\[0\]\?\.id\?\?parent\)\)/);
 assert.doesNotMatch(posts,/paint\("post"\);markPostOpened/);
 assert.doesNotMatch(posts,/function markViewed\(kind,through\)\{[\s\S]{0,200}pendingRead\.post/);
});
