"use strict";
const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const script=fs.readFileSync("docs/"+activeAsset("mobile-communications","js"),"utf8");
test("Mobile Posts & Chats shortcut is permission-gated and mirrors separate unread counts",()=>{
 class N{
  constructor(){this.hidden=false;this.textContent="";this.dataset={};this.attributes={};this.children=[];this.events={};}
  setAttribute(k,v){this.attributes[k]=v}
  getAttribute(k){return this.attributes[k]||null}
  removeAttribute(k){delete this.attributes[k]}
  append(n){this.children.push(n)}
  before(n){this.previous=n}
  addEventListener(k,f){this.events[k]=f}
  click(){this.events.click?.()}
 }
 const nodes=Object.fromEntries(["account-control","account-toggle","navigation","workspace","posts-chats-panel"].map(k=>[k,new N()]));
 const nav=nodes.navigation,cog=nodes["account-toggle"],workspace=nodes.workspace,account=nodes["account-control"],panel=nodes["posts-chats-panel"];
 panel.hidden=true;
 let source=null,clicked=0,update;
 nav.querySelector=()=>source;
 const document={documentElement:{dataset:{mobilePreview:"true"}},getElementById:k=>nodes[k],createElement:()=>new N()};
 class Observer{constructor(fn){update=fn}observe(){}}
 new Function("document","MutationObserver",script)(document,Observer);
 const button=cog.previous,[post,chat]=button.children;
 assert.equal(button.hidden,true);
 button.click();assert.equal(clicked,0);
 source=new N();source.textContent="Posts & Chats";source.setAttribute("aria-label","Posts & Chats, 2 unread posts, 5 unread chats");
 const counts={post:new N(),chat:new N()};counts.post.textContent="2";counts.chat.textContent="5";
 source.querySelector=q=>q.includes('"post"')?counts.post:counts.chat;
 source.addEventListener("click",()=>clicked++);
 update();assert.equal(button.hidden,false);assert.equal(post.textContent,"2");assert.equal(chat.textContent,"5");assert.equal(post.hidden,false);assert.equal(chat.hidden,false);
 button.click();assert.equal(clicked,1);
 counts.post.hidden=true;update();assert.equal(post.hidden,true);assert.equal(chat.hidden,false);
 panel.hidden=false;update();assert.equal(button.getAttribute("aria-current"),"page");
 counts.chat.textContent="99+";update();assert.equal(chat.textContent,"99+");
 source=null;update();assert.equal(button.hidden,true);assert.equal(post.textContent,"");assert.equal(chat.textContent,"");
 source=new N();source.querySelector=()=>null;source.textContent="Chats";update();
 assert.equal(button.hidden,false);assert.equal(button.getAttribute("aria-label"),"Chats");assert.equal(post.hidden,true);assert.equal(chat.hidden,true);
 account.hidden=true;update();assert.equal(button.hidden,true);
 account.hidden=false;workspace.hidden=true;update();assert.equal(button.hidden,true);
 const qr=new N();nodes["header-mobile-app"]=qr;workspace.hidden=false;account.hidden=false;source=null;
 const desktop={...document,documentElement:{dataset:{mobilePreview:"false"}}};
 new Function("document","MutationObserver",script)(desktop,Observer);
 const desk=qr.previous;assert.equal(desk.id,"desktop-posts-chats");assert.equal(desk.hidden,true);assert.equal(desk.innerHTML,button.innerHTML);
 source=new N();source.querySelector=()=>null;source.textContent="Chats";source.addEventListener("click",()=>clicked++);update();assert.equal(desk.hidden,false);desk.click();assert.equal(clicked,2);
 source=null;update();assert.equal(desk.hidden,true);
});
test("Shared icon keeps the mobile position and adds the desktop QR-adjacent position",()=>{
 const html=fs.readFileSync("docs/index.html","utf8"),css=fs.readFileSync("docs/"+activeAsset("mobile-communications","css"),"utf8");
 assert.ok(html.includes("./"+activeAsset("mobile-communications","js"))&&html.includes("./"+activeAsset("mobile-communications","css")));
 assert.ok(script.includes("cog.before(button)"));assert.ok(script.includes('$("header-mobile-app").before(button)'));assert.ok(css.includes("#desktop-posts-chats .mobile-communication-badge"));
 assert.ok(css.includes("#mobile-posts-chats{display:none!important}"));
 assert.ok(css.includes("width:44px;height:44px"));
 assert.ok(css.includes("margin:0 22px 0 0"));
 assert.ok(css.includes('[data-kind="post"]{left:-5px}')&&css.includes('[data-kind="chat"]{right:-5px}'));
 assert.ok(!script.includes("client.rpc("));
});
