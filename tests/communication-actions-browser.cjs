"use strict";
// Synthetic browser fixture: no sign-in, production data or network writes.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright"),{linkedAssets,activeAsset}=require("./active-assets.cjs");
const html=fs.readFileSync("docs/index.html","utf8");
const fixture=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi,"");
const styles=linkedAssets(html).filter(p=>p.endsWith(".css")).map(p=>fs.readFileSync(path.join("docs",p),"utf8"));
const source=family=>fs.readFileSync(path.join("docs",activeAsset(family)),"utf8");

async function mount(browser,{width=1440,mobile=false,admin=false}={}){
 const page=await browser.newPage({viewport:{width,height:900},isMobile:mobile,hasTouch:mobile});
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/*",route=>route.abort());
 await page.route("https://basecamp-test.invalid/",route=>route.fulfill({status:200,contentType:"text/html",body:fixture}));
 await page.goto("https://basecamp-test.invalid/");for(const content of styles)await page.addStyleTag({content});
 await page.evaluate(({mobile,admin})=>{
  const el=id=>document.getElementById(id);
  for(const element of document.querySelectorAll("#main > section"))element.hidden=true;
  el("workspace").hidden=false;el("posts-chats-panel").hidden=false;el("pc-feed").hidden=false;
  el("access-loading").hidden=true;el("chat-rooms-panel").hidden=true;
  document.body.classList.toggle("mobile-basecamp",mobile);document.documentElement.dataset.mobilePreview=String(mobile);
  const base={created_at:"2026-12-05T17:00:00Z",edited_at:null,version:1,comments:0};
  const row=(id,body,mine)=>({...base,id,body,mine,name:mine?"Fictional Author":"Fictional Member",can_manage:mine||admin});
  const state=window.__fixture={unit:"fictional-unit",generation:1,calls:[],writes:[],rejectNext:null,
   posts:[row(103,"Owner post body",true),row(102,"Other post body",false)],
   comments:[{...row(101,"Owner comment body",true),parent_id:103}],
   messages:[row(203,"Owner chat body",true),row(202,"Other chat body",false)],
   room:{id:"fictional-room",name:"Fictional Group",available:true},
   members:[{name:"Fictional Leader",supervisor:true}]};
  state.posts.push({...row(100,"Entry without management permission",true),can_manage:false});
  const clone=value=>JSON.parse(JSON.stringify(value));
  function paged(rows,args){return rows.filter(r=>(args.p_before==null||r.id<args.p_before)&&(args.p_after==null||r.id>args.p_after)).slice(0,50);}
  window.__client={rpc:async(name,args)=>{
   state.calls.push({name,args:clone(args)});
   if(name==="list_toolbox_troop_posts")return {data:clone(paged(args.p_kind==="comment"?state.comments.filter(r=>r.parent_id===args.p_parent_id):state.posts,args))};
   if(name==="get_toolbox_troop_removed_posts")return {data:args.p_ids.filter(id=>!state.posts.some(r=>r.id===id))};
   if(name==="sync_toolbox_troop_posts")return {data:clone([...state.posts,...state.comments].filter(r=>args.p_ids.includes(r.id)))};
   if(name==="list_toolbox_chat_rooms")return {data:[clone(state.room)]};
   if(name==="get_toolbox_chat_admin")return {data:{accounts:[],rooms:[{...clone(state.room),active:true,version:1,members:[],female_required:false}]}};
   if(name==="list_toolbox_post_moderation")return {data:clone(state.posts)};
   if(name==="read_toolbox_chat_room")return {data:{messages:clone(paged(state.messages,args)),members:clone(state.members)}};
   if(name==="sync_toolbox_chat_messages")return {data:clone(state.messages.filter(r=>args.p_ids.includes(r.id)))};
   if(name==="get_toolbox_communication_unread_details_v2"){
    if(args.p_kind==="post"||args.p_kind==="post_activity"){
     const entry=[...state.posts,...state.comments].find(r=>r.id===args.p_through);
     if(entry){const root=entry.parent_id??entry.id;state.readPosts=(state.readPosts||[]).concat(root);state.receipts??={};state.receipts[root]=Math.max(state.receipts[root]||0,entry.id);}
    }
    const unread=[...state.posts,...state.comments].filter(r=>!r.mine&&r.id>(state.receipts?.[r.parent_id??r.id]||0));
    const ids=[...new Set(unread.map(r=>r.parent_id??r.id))];
    return {data:{post:unread.length,post_ids:ids,chat:0,rooms:{}}};
   }
   if(name.startsWith("get_toolbox_communication_unread"))return {data:{post:0,chat:0,rooms:{}}};
   if(["edit_toolbox_post","delete_toolbox_post","edit_toolbox_chat_message","delete_toolbox_chat_message"].includes(name)){
    state.writes.push({name,args:clone(args)});
    if(state.rejectNext){const message=state.rejectNext;state.rejectNext=null;return {error:{message}};}
    const isChat=name.includes("chat_message"),id=isChat?args.p_message_id:args.p_post_id;
    if(isChat&&args.p_room_id!==state.room.id)return {error:{message:"Wrong room"}};
    const rows=isChat?state.messages:state.posts.some(r=>r.id===id)?state.posts:state.comments;
    const entry=rows.find(r=>r.id===id);
    if(!entry?.can_manage)return {error:{message:"Only the author or an administrator can change this entry"}};
    if(args.p_expected_version!==entry.version)return {error:{message:"This entry changed. Refresh and try again."}};
    if(name.startsWith("delete_")){
     rows.splice(rows.indexOf(entry),1);
     if(!isChat)state.comments=state.comments.filter(r=>r.parent_id!==id);
     return {data:true};
    }
    entry.body=args.p_body;entry.version++;entry.edited_at="2026-12-05T18:00:00Z";return {data:clone(entry)};
   }
   throw Error("Unexpected fixture RPC: "+name);
  }};
 },{mobile,admin});
 for(const family of ["communication-actions","posts-chats","managed-chat"])await page.addScriptTag({content:source(family)});
 if(mobile)await page.addScriptTag({content:source("mobile-chat-feed")});
 await page.evaluate(()=>{
  const settings={client:window.__client,el:id=>document.getElementById(id),getUnit:()=>window.__fixture.unit,getGeneration:()=>window.__fixture.generation};
  window.__posts=window.createBasecampPostsChats(settings);
  window.__chat=window.createBasecampManagedChat({...settings,onAvailability:()=>{},onRoomSelection:id=>window.__chat.selectRoom(id)});
  window.__posts.open();
 });
 await page.locator('#pc-post-list article').first().waitFor({state:"visible"});
 return {page,errors};
}
const post=(page,id)=>page.locator('#pc-post-list article[data-post-id="'+id+'"]');
const chat=(page,text)=>page.locator("#cr-messages article").filter({has:page.locator(".pc-body",{hasText:text})});
const menu=page=>page.locator(".pc-entry-menu:visible");
const dialog=page=>page.locator(".pc-entry-dialog[open]");
const writes=page=>page.evaluate(()=>window.__fixture.writes);
async function choose(page,card,action){await card.locator(".pc-entry-options").click();await menu(page).getByRole("menuitem",{name:action,exact:true}).click();await dialog(page).waitFor({state:"visible"});}
async function confirmDelete(page,card){await choose(page,card,"Delete");await dialog(page).getByRole("button",{name:"Delete",exact:true}).click();await dialog(page).waitFor({state:"hidden"});}
async function showChat(page){
 await page.evaluate(()=>{window.__posts.close();document.getElementById("pc-feed").hidden=true;document.getElementById("chat-rooms-panel").hidden=false;window.__chat.start();});
 await page.locator("#pc-room-list .pc-room-link").waitFor({state:"attached"});
 await page.evaluate(()=>window.__chat.open("fictional-room"));
 await page.locator("#cr-messages article").first().waitFor({state:"visible"});
}
async function checkPlacement(card,label){
 const box=await card.boundingBox(),button=await card.locator(".pc-entry-options").boundingBox(),dots=await card.locator(".pc-entry-dots").boundingBox();
 assert.ok(box&&button&&dots,label+": card and menu button are visible");
 const commentBar=card.locator(":scope > .pc-post-actions"),footer=await commentBar.count()?await commentBar.boundingBox():null;
 const contentBottom=footer?footer.y:box.y+box.height;
 assert.ok(button.x+button.width/2>box.x+box.width/2,label+": lower-right horizontal placement");
 assert.ok(dots.y+dots.height/2>(box.y+contentBottom)/2,label+": lower-right content placement");
 assert.ok(button.x>=box.x-1&&button.x+button.width<=box.x+box.width+1,label+": button stays inside the card");
 assert.ok(button.width<=48&&button.height<=48,label+": compact control");
 if(footer){
  assert.equal(await card.locator(":scope > .pc-entry-options").count(),1,label+": post menu is outside the Comment bar");
  assert.ok(button.y+button.height<=footer.y+1,label+": post menu stays above the Comment bar");
 }
}

(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  // Exercise actual rendering and responsive styles at desktop and narrow phone widths.
  for(const [width,mobile] of [[1440,false],[390,true],[320,true]]){
   const {page,errors}=await mount(browser,{width,mobile});
   // The real active styles must use the member's scheme, not a fixed gold,
   // on the navigation, room and both header counters in light and dark mode.
   await page.evaluate(()=>{
    const panel=document.getElementById("posts-chats-panel");
    const badge=document.createElement("span");badge.className="pc-unread-badge pc-room-unread";badge.id="qa-room-unread";badge.textContent="3";panel.append(badge);
    const tab=document.getElementById("pc-tab-post"),tabBadge=tab.querySelector(".pc-unread-badge")||document.createElement("span");
    tabBadge.className="pc-unread-badge";tabBadge.hidden=false;tabBadge.textContent="2";tabBadge.id="qa-tab-unread";tab.append(tabBadge);
    for(const id of ["mobile-posts-chats","desktop-posts-chats"]){
     const button=document.getElementById(id)||document.createElement("button");button.id=id;
     if(!button.isConnected)document.getElementById("account-control").append(button);
     for(const kind of ["post","chat"]){const count=document.createElement("span");count.className="mobile-communication-badge";count.dataset.kind=kind;count.textContent="4";button.append(count);}
    }
   });
   for(const scheme of ["forest","blue-ridge","riverstone","mountain-slate","olive-trail","cedar","burgundy","heather","denim-linen"]){
    for(const dark of [false,true]){
     const result=await page.evaluate(({scheme,dark})=>{
      const root=document.documentElement;root.dataset.basecampTheme=scheme;
      if(dark)root.dataset.basecampAppearance="dark";else delete root.dataset.basecampAppearance;
      const probe=document.createElement("span");probe.style.backgroundColor="var(--theme-primary,#245b45)";document.body.append(probe);
      const accent=getComputedStyle(probe).backgroundColor;probe.remove();
      const header=document.body.classList.contains("mobile-basecamp")?"#mobile-posts-chats":"#desktop-posts-chats";
      return {accent,badges:Array.from(document.querySelectorAll("#qa-room-unread,#qa-tab-unread,"+header+" .mobile-communication-badge")).map(b=>({bg:getComputedStyle(b).backgroundColor,fg:getComputedStyle(b).color}))};
     },{scheme,dark});
     assert.equal(result.badges.length,4,"Room, tab and both counters of the active header");
     for(const badge of result.badges){
      assert.equal(badge.bg,result.accent,scheme+" unread badge matches the selected scheme");
      assert.equal(badge.fg,"rgb(255, 255, 255)",scheme+" unread badge has white text");
      const rgb=result.accent.match(/[\d.]+/g).slice(0,3).map(Number);
      const lum=rgb.map(c=>{const v=c/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((a,b,i)=>a+b*[.2126,.7152,.0722][i],0);
      assert.ok(1.05/(lum+.05)>=4.5,scheme+" unread count contrast");
     }
    }
   }
   await page.evaluate(()=>{
    const root=document.documentElement;root.dataset.basecampTheme="denim-linen";delete root.dataset.basecampAppearance;
    for(const id of ["qa-room-unread","qa-tab-unread","mobile-posts-chats","desktop-posts-chats"])document.getElementById(id)?.remove();
   });
   assert.equal(await post(page,103).locator(".pc-entry-options").count(),1);
   assert.equal(await post(page,102).locator(".pc-entry-options").count(),0,"Another member has no menu");
   assert.equal(await post(page,100).locator(".pc-entry-options").count(),0,"Do not infer permission from mine when server denied it");
   await checkPlacement(post(page,103),width+"px post");
   if(mobile){
    const frame=await page.locator("#pc-feed").boundingBox(),tabs=await page.locator("#pc-tabs").boundingBox(),card=await post(page,103).boundingBox();
    assert.equal(await page.locator("body").evaluate(n=>n.classList.contains("pc-fullscreen-communications")),true,"Posts use the full screen");
    assert.ok(frame.x<=1&&frame.width>=width-2&&frame.y>=tabs.y+tabs.height-1&&frame.y+frame.height>=898,JSON.stringify({width,frame,tabs}));
    assert.ok(card.x>=8&&card.width<=width-16&&card.width>=width-26,"Separated post card fits within the viewport");
    assert.equal(await post(page,103).evaluate(n=>getComputedStyle(n).borderRadius),"11px","Separated rounded post card");
    assert.equal(await page.locator("#pc-feed").evaluate(n=>getComputedStyle(n).overflowY),"auto");
    // A long feed scrolls within its own area, without moving the Posts/Chats tabs.
    const top=await page.locator("#pc-tabs").boundingBox();
    await page.evaluate(()=>{const feed=document.getElementById("pc-feed");const extra=document.createElement("div");extra.id="qa-tall-feed";extra.style.height="1800px";feed.append(extra);feed.scrollTop=600;});
    assert.ok(await page.locator("#pc-feed").evaluate(n=>n.scrollTop)>300);
    assert.ok(Math.abs((await page.locator("#pc-tabs").boundingBox()).y-top.y)<1,"Tabs remain in place");
    await page.evaluate(()=>{document.getElementById("qa-tall-feed").remove();document.getElementById("pc-feed").scrollTop=0;});
    await page.evaluate(()=>document.documentElement.dataset.basecampAppearance="dark");
    assert.equal(await post(page,103).evaluate(n=>getComputedStyle(n).borderRadius),"11px","Dark mode preserves separated cards");
    await page.evaluate(()=>delete document.documentElement.dataset.basecampAppearance);
   }
   const trigger=post(page,103).locator(".pc-entry-options");
   await trigger.focus();await page.keyboard.press("Enter");await menu(page).waitFor({state:"visible"});
   const rect=await menu(page).boundingBox();assert.ok(rect.x>=0&&rect.x+rect.width<=width+1,"Menu fits screen");
   await page.keyboard.press("End");assert.equal(await menu(page).getByRole("menuitem",{name:"Delete",exact:true}).evaluate(e=>e===document.activeElement),true);
   await page.keyboard.press("Home");assert.equal(await menu(page).getByRole("menuitem",{name:"Edit",exact:true}).evaluate(e=>e===document.activeElement),true);
   await page.keyboard.press("Escape");assert.equal(await menu(page).count(),0,"Escape closes menu");
   assert.equal(await trigger.evaluate(e=>e===document.activeElement),true,"Escape restores trigger focus");
   await trigger.click();await post(page,103).locator(".pc-body").click();assert.equal(await menu(page).count(),0,"Outside click closes menu");
   if(await page.locator("#pc-post-back").isVisible())await page.locator("#pc-post-back").click();
   await choose(page,post(page,103),"Edit");assert.equal(await dialog(page).locator("textarea").inputValue(),"Owner post body");
   await dialog(page).locator("textarea").fill("An unsaved draft");
   await page.evaluate(()=>window.__posts.reconcile());
   assert.equal(await dialog(page).locator("textarea").inputValue(),"An unsaved draft","Refresh preserves edit draft");
   await dialog(page).getByRole("button",{name:"Cancel",exact:true}).click();assert.equal((await writes(page)).length,0,"Cancel makes no mutation");
   await showChat(page);
   if(mobile){
    const history=await page.locator("#cr-messages").boundingBox(),form=await page.locator("#cr-form").boundingBox(),tabs=await page.locator("#pc-tabs").boundingBox();
    assert.ok(history.x<=1&&history.width>=width-2&&history.y>=tabs.y+tabs.height-1&&history.height>350,JSON.stringify({history,form,tabs}));
    assert.ok(form.x<=1&&form.width>=width-2&&form.y+form.height>=898,"Composer remains at the bottom");
    assert.equal(await page.locator("body").evaluate(n=>n.classList.contains("pc-fullscreen-communications")),true);
   }
   const own=chat(page,"Owner chat body"),other=chat(page,"Other chat body");
   assert.equal(await own.locator(".pc-entry-options").count(),1);assert.equal(await other.locator(".pc-entry-options").count(),0);
   await own.scrollIntoViewIfNeeded();await checkPlacement(own,width+"px chat");
   await own.locator(".pc-entry-options").click();await menu(page).waitFor({state:"visible"});
   const menuBox=await menu(page).boundingBox();assert.ok(menuBox.x>=0&&menuBox.x+menuBox.width<=width+1&&menuBox.y>=0&&menuBox.y+menuBox.height<=900,"Chat menu is not clipped by scrolling history");
   await page.keyboard.press("Escape");
   if(mobile){
    await page.evaluate(()=>{document.getElementById("posts-chats-panel").hidden=true;});
    await page.waitForFunction(()=>!document.body.classList.contains("pc-fullscreen-communications"));
    assert.equal(await page.locator("body").evaluate(n=>n.style.getPropertyValue("--pc-chat-viewport-height")),"");
   }
   assert.deepEqual(errors,[],"No browser errors");await page.close();
  }
  // Opening the feed or going back never acknowledges other posts.
  for(const [width,mobile] of [[1440,false],[390,true]]){
   const {page,errors}=await mount(browser,{width,mobile});
   await page.evaluate(()=>{const s=window.__fixture;s.posts.push({...s.posts[1],id:99,body:"Another unread post"});window.__posts.startUnread();window.__posts.reconcile();});
   await post(page,102).locator(".pc-post-unread-dot").waitFor({state:"visible"});
   await post(page,99).locator(".pc-post-unread-dot").waitFor({state:"visible"});
   assert.equal(await post(page,103).getAttribute("data-unread"),"false");
   assert.deepEqual(await page.evaluate(()=>window.__fixture.readPosts||[]),[]);
   await post(page,102).locator(".pc-post-preview").click();
   await page.waitForFunction(()=>document.querySelector('[data-post-id="102"]')?.dataset.unread==="false");
   await page.locator("#pc-post-back").click();
   await post(page,99).locator(".pc-post-unread-dot").waitFor({state:"visible"});
   assert.equal(await post(page,102).getAttribute("data-unread"),"false");
   assert.deepEqual(await page.evaluate(()=>window.__fixture.readPosts),[102]);
   await page.evaluate(()=>{const s=window.__fixture;s.comments.push({...s.posts[1],id:104,parent_id:103,body:"New reply on my post"});window.__posts.reconcile();});
   await post(page,103).locator(".pc-post-unread-dot").waitFor({state:"visible"});
   await post(page,103).locator(".pc-post-preview").click();
   await page.waitForFunction(()=>document.querySelector('[data-post-id="103"]')?.dataset.unread==="false");
   assert.equal(await page.evaluate(()=>window.__fixture.receipts[103]),104);
   await page.locator("#pc-post-back").click();
   await post(page,99).locator(".pc-post-unread-dot").waitFor({state:"visible"});
   assert.deepEqual(errors,[]);await page.close();
  }
  // The preview uses the existing body as plain text, exactly three visual
  // lines at both viewport widths; detail and back do not mutate the post.
  for(const [width,mobile] of [[1440,false],[390,true],[320,true]]){
   const {page,errors}=await mount(browser,{width,mobile});
   const fullText="First line of post\nSecond line preview\nThird line preview\nFourth line hidden\nFifth line <img src=x>";
   await page.evaluate(text=>{window.__fixture.posts[0].body=text;window.__posts.reconcile();},fullText);
   const card=post(page,103),preview=card.locator(".pc-post-preview"),body=preview.locator(".pc-post-text");
   await page.waitForFunction(text=>document.querySelector('[data-post-id="103"] .pc-post-text')?.textContent===text,fullText);
   const metrics=await body.evaluate(n=>({height:n.clientHeight,scroll:n.scrollHeight,line:parseFloat(getComputedStyle(n).lineHeight),weight:Number(getComputedStyle(n,"::first-line").fontWeight)}));
   assert.ok(metrics.height<=metrics.line*3+1&&metrics.scroll>metrics.height,"Preview clips after three lines");
   assert.ok(metrics.weight>=700,"First visual line is bold");
   await preview.click();
   await page.locator("#pc-post-back").waitFor({state:"visible"});
   assert.equal(await page.locator("#pc-post-list>.pc-post").count(),1,"Only opened post is rendered in detail");
   const detail=card.locator(".pc-post-full .pc-post-text");
   assert.equal(await detail.textContent(),fullText,"Full text remains intact");
   assert.equal(await detail.locator("img").count(),0,"Full post is still plain text");
   await card.locator("#pc-comments").waitFor({state:"visible"});
   await page.locator("#pc-post-back").click();
   assert.equal(await page.locator("#pc-post-list>.pc-post").count(),3,"Back restores the feed");
   assert.equal(await page.locator("#pc-post-form input").count(),0,"No subject field is introduced");
   assert.equal((await writes(page)).length,0,"Preview navigation makes no post mutation");
   assert.deepEqual(errors,[]);await page.close();
  }
  const {page,errors}=await mount(browser);
  await choose(page,post(page,103),"Edit");
  await dialog(page).locator("textarea").fill("Edited post <img src=x onerror=alert(1)>");
  await dialog(page).getByRole("button",{name:"Save changes",exact:true}).click();await dialog(page).waitFor({state:"hidden"});
  await post(page,103).getByText("Edited post <img src=x onerror=alert(1)>",{exact:true}).waitFor();
  assert.equal(await post(page,103).locator("img").count(),0,"Saved content is plain text");
  let history=await writes(page);assert.equal(history.length,1);assert.equal(history[0].name,"edit_toolbox_post");
  assert.equal(history[0].args.p_post_id,103);assert.equal(history[0].args.p_expected_version,1);assert.equal(history[0].args.p_unit_id,"fictional-unit");
  // Concurrent edits produce a visible error and retain the user's draft.
  await choose(page,post(page,103),"Edit");await dialog(page).locator("textarea").fill("Keep this draft after conflict");
  await page.evaluate(()=>window.__fixture.posts.find(r=>r.id===103).version++);
  await dialog(page).getByRole("button",{name:"Save changes",exact:true}).click();
  await dialog(page).getByText(/changed since you opened/).waitFor();assert.equal(await dialog(page).locator("textarea").inputValue(),"Keep this draft after conflict");
  await dialog(page).getByRole("button",{name:"Cancel",exact:true}).click();
  await page.evaluate(()=>window.__posts.reconcile());
  // Confirmation is mandatory and only the selected entry is removed.
  await choose(page,post(page,103),"Delete");const before=(await writes(page)).length;
  await dialog(page).getByRole("button",{name:"Cancel",exact:true}).click();assert.equal((await writes(page)).length,before);
  await confirmDelete(page,post(page,103));await post(page,103).waitFor({state:"detached"});assert.equal(await post(page,102).count(),1);
  await showChat(page);await choose(page,chat(page,"Owner chat body"),"Edit");
  await dialog(page).locator("textarea").fill("Updated chat message");await page.evaluate(()=>window.__chat.reconcile());
  assert.equal(await dialog(page).locator("textarea").inputValue(),"Updated chat message");
  await dialog(page).getByRole("button",{name:"Save changes",exact:true}).click();await dialog(page).waitFor({state:"hidden"});
  await chat(page,"Updated chat message").waitFor();history=await writes(page);
  const edit=history.find(r=>r.name==="edit_toolbox_chat_message");assert.equal(edit.args.p_room_id,"fictional-room");assert.equal(edit.args.p_message_id,203);assert.equal(edit.args.p_expected_version,1);
  await confirmDelete(page,chat(page,"Updated chat message"));await chat(page,"Updated chat message").waitFor({state:"detached"});assert.equal(await chat(page,"Other chat body").count(),1);
  assert.deepEqual(errors,[]);await page.close();

  // Admin permissions are supplied by the server even for entries authored by someone else.
  const admin=await mount(browser,{admin:true}),ap=admin.page;
  assert.equal(await post(ap,102).locator(".pc-entry-options").count(),1);
  await choose(ap,post(ap,102),"Edit");await dialog(ap).locator("textarea").fill("Admin revised post");
  await dialog(ap).getByRole("button",{name:"Save changes",exact:true}).click();await dialog(ap).waitFor({state:"hidden"});
  await confirmDelete(ap,post(ap,102));assert.equal(await post(ap,103).count(),1);
  await showChat(ap);assert.equal(await chat(ap,"Other chat body").locator(".pc-entry-options").count(),1);
  await confirmDelete(ap,chat(ap,"Other chat body"));assert.equal(await chat(ap,"Owner chat body").count(),1);
  assert.deepEqual(admin.errors,[]);await ap.close();

  // An administrator can manage a message from the review view without joining the room.
  const review=await mount(browser,{admin:true}),rp=review.page;
  await rp.evaluate(async()=>{
   window.__posts.close();document.getElementById("posts-chats-panel").hidden=true;document.getElementById("chat-admin-panel").hidden=false;
   window.__admin=window.createBasecampChatAdmin({client:window.__client,el:id=>document.getElementById(id),getUnit:()=>window.__fixture.unit,getGeneration:()=>window.__fixture.generation,onSaved:()=>{}});
   await window.__admin.open();
  });
  await rp.locator("#ca-room-list").getByRole("button",{name:"Review",exact:true}).click();
  const reviewed=rp.locator('#ca-review-list article[data-message-id="202"]');
  await reviewed.locator(".pc-entry-options").waitFor({state:"visible"});
  await choose(rp,reviewed,"Edit");await dialog(rp).locator("textarea").fill("Admin review edit");
  await dialog(rp).getByRole("button",{name:"Save changes",exact:true}).click();await dialog(rp).waitFor({state:"hidden"});
  await reviewed.getByText("Admin review edit",{exact:true}).waitFor();
  await confirmDelete(rp,reviewed);await reviewed.waitFor({state:"detached"});
  assert.equal(await rp.locator('#ca-review-list article[data-message-id="203"]').count(),1);
  const reviewCalls=await rp.evaluate(()=>window.__fixture.calls);
  assert.ok(reviewCalls.some(r=>r.name==="read_toolbox_chat_room"&&r.args.p_review===true));
  assert.ok(reviewCalls.some(r=>r.name==="sync_toolbox_chat_messages"&&r.args.p_review===true));
  assert.equal(reviewCalls.filter(r=>r.name.startsWith("get_toolbox_communication_unread")).length,0,"Admin review never acknowledges unread messages");
  assert.deepEqual(review.errors,[]);await rp.close();

  // Reconcile edits and removals of already loaded entries beyond the newest page.
  const old=await mount(browser),op=old.page;
  await op.evaluate(()=>{
   const base=window.__fixture.posts[0];
   window.__fixture.posts=Array.from({length:55},(_,i)=>({...base,id:55-i,body:"History post "+(55-i)}));
   window.__fixture.messages=Array.from({length:55},(_,i)=>({...base,id:55-i,body:"History message "+(55-i)}));
   window.__posts.close();window.__posts.open();
  });
  await op.waitForFunction(()=>document.querySelectorAll("#pc-post-list article").length===50);
  await op.getByRole("button",{name:"Load older posts",exact:true}).click();
  await op.waitForFunction(()=>document.querySelectorAll("#pc-post-list article").length===55);
  await op.evaluate(()=>{
   const entry=window.__fixture.posts.find(r=>r.id===1);entry.body="Older post changed remotely";entry.version++;
   window.__fixture.posts=window.__fixture.posts.filter(r=>r.id!==2);window.__posts.reconcile();
  });
  await post(op,1).getByText("Older post changed remotely",{exact:true}).waitFor();await post(op,2).waitFor({state:"detached"});
  assert.equal(await post(op,55).count(),1,"Other posts remain");
  await showChat(op);await op.locator("#cr-older").click();
  await op.waitForFunction(()=>document.querySelectorAll("#cr-messages article").length===55);
  await op.evaluate(()=>{
   const entry=window.__fixture.messages.find(r=>r.id===1);entry.body="Older message changed remotely";entry.version++;
   window.__fixture.messages=window.__fixture.messages.filter(r=>r.id!==2);window.__chat.reconcile();
  });
  await chat(op,"Older message changed remotely").waitFor();
  await op.locator('#cr-messages article[data-message-id="2"]').waitFor({state:"detached"});
  assert.equal(await chat(op,"History message 55").count(),1,"Other messages remain");
  await choose(op,chat(op,"Older message changed remotely"),"Edit");await dialog(op).locator("textarea").fill("Draft from previous account");
  await op.evaluate(()=>{window.__fixture.generation++;window.__chat.reset();});
  assert.equal(await dialog(op).count(),0,"Session reset removes private editing UI");assert.equal(await op.locator("#cr-messages article").count(),0);
  assert.equal((await writes(op)).length,0,"Reconciliation and session reset do not write entries");
  assert.deepEqual(old.errors,[]);await op.close();
  console.log("PASS: author/admin menus and admin room review; edit, cancel, delete and stale conflicts; plain text; draft preservation; old-page reconciliation; session cleanup; keyboard and outside dismissal; desktop and mobile placement.");
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
