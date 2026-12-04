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
  addEventListener(){}
  querySelector(q){const match=n=>q==="span"?n.tag==="span":q==="button[type=submit]"?n.tag==="button":q.startsWith(".")?n.className.split(" ").includes(q.slice(1)):q.includes("data-pc-unread")?n.dataset.pcUnread===q.split('"')[1]:q.includes("data-panel")?n.dataset.panel==="posts-chats-panel":false;for(const n of this.children){if(typeof n!=="object")continue;if(match(n))return n;const found=n.querySelector?.(q);if(found)return found;}return null}
 }
 const ids=new Map(),el=id=>{if(!ids.has(id))ids.set(id,new Node());return ids.get(id)};
 for(const name of ["navigation","account-navigation"]){const b=new Node("button");b.dataset.panel="posts-chats-panel";b.append(new Node("span"));el(name).append(b)}
 for(const kind of ["post","chat","comment"])el("pc-"+kind+"-form").append(new Node("button"));
 const events={},document={hidden:false,createElement:t=>new Node(t),createTextNode:t=>t,addEventListener:(n,fn)=>events[n]=fn};
 const calls=[],counts={post:2,chat:5};
 const client={rpc:async(name,args)=>{calls.push({name,args});if(args.p_kind==="room")counts.chat=2;return {data:{...counts}}}};
 const window={};
 new Function("window","document","setTimeout","clearTimeout",posts)(window,document,()=>0,()=>{});
 const ctrl=window.createBasecampPostsChats({client,el,getUnit:()=>"unit",getGeneration:()=>1});
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 const badge=(root,kind)=>el(root).querySelector('[data-pc-unread="'+kind+'"]');
 ctrl.startUnread();await flush();
 assert.equal(calls[0].name,"get_toolbox_communication_unread");
 for(const root of ["navigation","account-navigation"]){assert.equal(badge(root,"post").textContent,"2");assert.equal(badge(root,"chat").textContent,"5");assert.equal(badge(root,"chat").hidden,false)}
 events["basecamp:managed-chat-viewed"]({detail:{roomId:"room-a",through:12}});await flush();
 assert.deepEqual(calls.at(-1).args,{p_unit_id:"unit",p_kind:"room",p_through:12,p_room_id:"room-a"});
 assert.equal(badge("navigation","chat").textContent,"2");assert.equal(badge("navigation","post").textContent,"2");
 const n=calls.length;
 events["basecamp:managed-chat-viewed"]({detail:{roomId:"room-a",through:12}});await flush();assert.equal(calls.length,n);
 document.hidden=true;events["basecamp:managed-chat-viewed"]({detail:{roomId:"room-b",through:14}});await flush();assert.equal(calls.length,n);
 ctrl.reset();assert.equal(badge("navigation","chat").hidden,true);assert.equal(badge("account-navigation","post").hidden,true);
});
test("Managed chat acknowledges only the newest returned message from its active foreground room",()=>{
 assert.match(rooms,/if\(!older&&!document\.hidden&&valid\(s,e,id\)&&data\.messages\.length\)/);
 assert.match(rooms,/const through=data\.messages\[0\]\.id/);
 assert.match(rooms,/detail:\{roomId:id,through\}/);
 assert.equal((rooms.match(/basecamp:managed-chat-viewed/g)||[]).length,1);
});
