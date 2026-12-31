"use strict";
// Actual active CSS over synthetic content in the production page; no account or network data.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright"),{linkedAssets}=require("./active-assets.cjs");
const html=fs.readFileSync("docs/index.html","utf8");
const fixture=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi,"");
const styles=linkedAssets(html).filter(file=>file.endsWith(".css")).map(file=>({file,content:fs.readFileSync(path.join("docs",file),"utf8")}));
const schemes=["forest","blue-ridge","riverstone","mountain-slate","olive-trail","cedar","burgundy","heather","denim-linen"];
const samples=[
 "#qa-panel-prose",
 "#qa-post .pc-post-identity strong","#qa-post time","#qa-post .pc-body","#qa-post .pc-post-mine","#qa-post .pc-comment-label","#qa-post .pc-comment-count",
 "#qa-chat-other .pc-entry-head strong","#qa-chat-other time","#qa-chat-other .pc-body","#qa-chat-own .pc-body","#cr-members",".cr-safety",".cr-safety a",
 "#event-detail-title","#event-detail-description-text","#event-detail-document","#qa-event-div","#qa-event-paragraph","#qa-event-list","#qa-event-link","#event-detail-location-map","#event-detail-trip-plan","#event-detail-refresh",
 "#trip-planner-panel .trip-toolbar p","#trip-upcoming-count","#trip-planner-panel .trip-metrics small","#qa-trip-state","#qa-trip-section h3","#qa-trip-label","#qa-trip-input","#trip-event","#qa-trip-calculation strong","#qa-trip-calculation p","#qa-trip-calculation small","#qa-trip-warning p","#trip-save-status",
 "#directory-table-region th","#qa-directory-cell",'[data-theme-choice="heather"] .theme-option-name','[data-theme-choice="heather"] small',
 "#account-email","#role-status","#qa-account-navigation","#qa-entry-dialog h2","#qa-entry-dialog p","#qa-entry-dialog textarea","#qa-entry-dialog .pc-entry-action-status"
].map(selector=>({selector}));
samples.push({selector:"#qa-trip-input",pseudo:"::placeholder"});
const printSamples=samples.filter(({selector})=>selector.startsWith("#qa-event-")||["#event-detail-document","#qa-trip-label","#qa-trip-input","#qa-trip-calculation p"].includes(selector));
const buttonSamples=["#qa-navigation-card","#qa-navigation-card .resource-center-name"].map(selector=>({selector}));
const failures=[];

async function mount(browser,mobile){
 const page=await browser.newPage({viewport:{width:mobile?390:1280,height:900},isMobile:mobile,hasTouch:mobile,colorScheme:"light"});
 await page.route("**/*",route=>route.abort());
 await page.route("https://basecamp-appearance-test.invalid/",route=>route.fulfill({status:200,contentType:"text/html",body:fixture}));
 await page.goto("https://basecamp-appearance-test.invalid/");
 for(const {file,content} of styles){const tag=await page.addStyleTag({content});if(/^personal-appearance-v\d+\.css$/.test(file))await tag.evaluate(el=>el.id="qa-appearance-sheet");}
 await page.evaluate(mobile=>{
  const el=id=>document.getElementById(id),show=node=>{for(let n=node;n&&n!==document.body;n=n.parentElement)n.hidden=false;};
  for(const node of document.querySelectorAll("#main > section"))node.hidden=true;
  document.body.classList.toggle("mobile-basecamp",mobile);document.documentElement.dataset.mobilePreview=String(mobile);
  for(const id of ["pc-feed","cr-managed-conversation","event-details-panel","event-detail-description","event-detail-description-text","event-detail-document","event-detail-trip-plan","event-detail-location-map","trip-archive","trip-editor","my-settings-color-scheme","directory-table-region","account-menu","resource-center-panel"])show(el(id));
  el("access-loading").hidden=true;
  document.querySelector("#workspace>.panel").insertAdjacentHTML("afterbegin",'<p id="qa-panel-prose">Ordinary panel instructions remain readable.</p>');
  el("pc-post-list").innerHTML='<article id="qa-post" class="pc-post" data-mine="true"><div class="pc-entry-head"><div class="pc-post-identity"><div class="pc-post-name"><strong>Fictional author</strong><span class="pc-post-mine">You</span></div><time>December 6, 2026</time></div></div><p class="pc-body">Post text with practical trip details.</p><footer class="pc-post-actions"><button class="secondary pc-comment-toggle" type="button"><span class="pc-comment-label">Comment</span><span class="pc-comment-count">2</span></button></footer></article>';
  el("cr-messages").innerHTML=[false,true].map(mine=>'<article id="qa-chat-'+(mine?'own':'other')+'" class="pc-bubble" data-mine="'+mine+'"><div class="pc-entry-head"><strong>Fictional member</strong><time>Today at 5:00 PM</time></div><p class="pc-body">A readable group message.</p></article>').join("");
  el("cr-members").textContent="Fictional adult supervisors";el("cr-current-title").textContent="Fictional group";
  el("event-detail-title").textContent="Fictional overnight";
  el("event-detail-description-text").textContent="Plain imported event description with no paragraph wrapper.";
  el("event-detail-location-map").textContent="Location Map";el("event-detail-location-map").href="#fixture";
  el("event-detail-document").innerHTML='Plain document text.<div id="qa-event-div">Direct div text</div><p id="qa-event-paragraph">A formatted paragraph.</p><ul><li id="qa-event-list">An event instruction</li></ul><a id="qa-event-link" href="#fixture">Event resource</a>';
  el("trip-event").innerHTML='<option>Fictional overnight</option>';
  el("trip-upcoming-count").textContent="3";el("trip-save-status").textContent="Changes were not saved.";el("trip-save-status").dataset.error="true";
  el("trip-list").innerHTML='<div class="trip-list-row"><strong>Fictional trip</strong><span id="qa-trip-state" class="trip-state" data-state="ready">Ready</span></div>';
  el("trip-form").innerHTML='<section id="qa-trip-section" class="trip-section"><h3>Event Information</h3><div class="trip-fields"><label id="qa-trip-label" class="trip-field">Event Title<input id="qa-trip-input" placeholder="Trip title"></label><div id="qa-trip-calculation" class="trip-calculation"><strong>16 participants</strong><p>Estimated trip costs</p><small>Verify actual costs</small></div><div id="qa-trip-warning" class="trip-calculation" data-warning="true"><p>More passenger seats needed</p></div></div></section>';
  el("directory-body").innerHTML='<tr><td id="qa-directory-cell">Fictional member</td></tr>';
  el("account-email").textContent="member@example.invalid";el("role-status").textContent="Troop member";
  el("account-navigation").innerHTML='<button id="qa-account-navigation" type="button">My Settings</button>';
  const card=document.querySelector("#resource-center-panel .resource-center-card");card.id="qa-navigation-card";show(card);
  document.body.insertAdjacentHTML("beforeend",'<dialog id="qa-entry-dialog" class="pc-entry-dialog" open><form><h2>Edit message</h2><p>Review the message before saving.</p><textarea>Fictional message text</textarea><p class="pc-entry-action-status" data-error="true">The message changed. Refresh and try again.</p></form></dialog>');
  // The dialog is non-modal; place it after the fixture content to avoid obstructing hover targets.
  el("qa-entry-dialog").style.position="relative";
  for(const node of document.querySelectorAll("button:disabled,input:disabled,select:disabled,textarea:disabled"))node.disabled=false;
 },mobile);
 return page;
}

// Resolve transparent foregrounds/backgrounds through their real ancestor surfaces.
async function colors(page,targets,{visible=true}={}){
 return page.evaluate(({targets,visible})=>{
  const canvas=document.createElement("canvas");canvas.width=canvas.height=1;const ctx=canvas.getContext("2d",{willReadFrequently:true});
  function rgba(value){ctx.clearRect(0,0,1,1);ctx.fillStyle=value;ctx.fillRect(0,0,1,1);const c=Array.from(ctx.getImageData(0,0,1,1).data);c[3]/=255;return c;}
  const blend=(fg,bg)=>[0,1,2].map(i=>fg[i]*fg[3]+bg[i]*(1-fg[3]));
  const luminance=rgb=>rgb.map(c=>{const s=c/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4;}).reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0);
  return targets.map(({selector,pseudo})=>{
   const el=document.querySelector(selector);if(!el)throw Error("Missing fixture selector: "+selector);
   if(visible&&(!el.getClientRects().length||getComputedStyle(el).visibility!=="visible"))throw Error("Hidden fixture selector: "+selector);
   const chain=[];for(let n=el;n;n=n.parentElement)chain.unshift(n);
   let bg=[255,255,255];for(const n of chain)bg=blend(rgba(getComputedStyle(n).backgroundColor),bg);
   const style=getComputedStyle(el,pseudo||null),ink=rgba(style.color);ink[3]*=Number(style.opacity);
   const fg=blend(ink,bg),a=luminance(fg),b=luminance(bg);
   return {selector,pseudo:pseudo||null,color:style.color,background:bg.map(c=>Math.round(c)),ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
  });
 },{targets,visible});
}
const assertContrast=(rows,label)=>{
 for(const row of rows)if(row.ratio<4.5)failures.push(label+" | "+row.selector+(row.pseudo||"")+": "+row.ratio.toFixed(2)+":1 ("+row.color+" on "+row.background.join(",")+")");
};
const withoutRatio=rows=>rows.map(({ratio,...row})=>row);
const sameColors=(actual,expected,label)=>{
 for(let i=0;i<expected.length;i++)if(JSON.stringify(actual[i])!==JSON.stringify(expected[i]))failures.push(label+" | "+expected[i].selector+(expected[i].pseudo||"")+": expected "+expected[i].color+" on "+expected[i].background.join(",")+"; got "+actual[i].color+" on "+actual[i].background.join(","));
};
async function theme(page,scheme,dark){await page.evaluate(({scheme,dark})=>{const root=document.documentElement;if(scheme==="forest")root.removeAttribute("data-basecamp-theme");else root.dataset.basecampTheme=scheme;if(dark)root.dataset.basecampAppearance="dark";else root.removeAttribute("data-basecamp-appearance");},{scheme,dark});}

async function platformPreferences(browser){
 const appearanceFile=linkedAssets(html).find(file=>/^personal-appearance-v\d+\.js$/.test(file));
 const mobileFile=linkedAssets(html).find(file=>/^mobile-preview-start-v\d+\.js$/.test(file));
 assert.ok(appearanceFile&&mobileFile);
 assert.ok(html.indexOf("./"+mobileFile)<html.indexOf("./"+appearanceFile),"Mobile bootstrap must precede appearance");
 const shared={mode:"dark",mobile_mode:"light"};
 const calls=[];
 let failNext=false,legacyOnly=false;
 async function open(mobile){
  const page=await browser.newPage({viewport:{width:mobile?390:1280,height:900},colorScheme:"light"});
  await page.route("**/*",route=>route.abort());
  await page.route("https://basecamp-platform-test.invalid/**",route=>route.fulfill({status:200,contentType:"text/html",body:fixture}));
  await page.goto("https://basecamp-platform-test.invalid/?mobile="+(mobile?"1":"0"));
  await page.addScriptTag({content:fs.readFileSync(path.join("docs",mobileFile),"utf8")});
  await page.addScriptTag({content:fs.readFileSync(path.join("docs",appearanceFile),"utf8")});
  await page.exposeFunction("qaRead",columns=>{
   if(legacyOnly&&columns==="mode,mobile_mode")return {data:null,error:{message:"missing column"}};
   return {data:columns==="mode"?{mode:shared.mode}:{...shared},error:null};
  });
  await page.exposeFunction("qaSave",(rpc,args)=>{
   calls.push([rpc,args]);
   if(failNext){failNext=false;return {data:null,error:{message:"save failed"}};}
   shared[args.p_platform==="mobile"?"mobile_mode":"mode"]=args.p_mode;
   return {data:{...shared},error:null};
  });
  await page.evaluate(async()=>{
   const el=id=>document.getElementById(id);
   for(let n=el("my-settings-appearance");n&&n!==document.body;n=n.parentElement)n.hidden=false;
   window.qaActor="fictional-actor";window.qaGeneration=1;
   const client={from:()=>({select:columns=>({eq:()=>({maybeSingle:()=>window.qaRead(columns)})})}),rpc:(name,args)=>window.qaSave(name,args)};
   window.qaAppearance=window.createBasecampPersonalAppearance({client,el,
    message:(id,value,error)=>{el(id).textContent=value;el(id).dataset.error=String(!!error);},
    getActor:()=>window.qaActor,getGeneration:()=>window.qaGeneration});
   window.qaAppearance.reset();
   await window.qaAppearance.load();
  });
  return page;
 }
 const mode=page=>page.evaluate(()=>document.documentElement.dataset.basecampAppearance);
 const choose=async(page,id,value)=>{
  await page.selectOption("#"+id,value);
  await page.waitForFunction(()=>!document.getElementById("appearance-mode").disabled);
 };
 const desktop=await open(false),mobile=await open(true);
 try{
  assert.equal(await mode(desktop),"dark");
  assert.equal(await mode(mobile),"light");
  await choose(desktop,"appearance-mode","light");
  assert.equal(await mode(desktop),"light");
  assert.equal(await mode(mobile),"light");
  assert.deepEqual(shared,{mode:"light",mobile_mode:"light"});
  await choose(desktop,"appearance-mode","dark");
  assert.equal(await mode(desktop),"dark");
  assert.equal(await mode(mobile),"light");
  calls.length=0;
  await choose(desktop,"appearance-mobile-mode","dark");
  assert.equal(await mode(desktop),"dark","Editing mobile from desktop must not change desktop");
  await choose(mobile,"appearance-mode","light");
  assert.deepEqual(shared,{mode:"light",mobile_mode:"dark"},"Cross-device writes must update only the selected field");
  assert.equal(await mode(mobile),"dark");
  assert.equal(calls[0][0],"save_toolbox_personal_platform_appearance");
  assert.equal(calls[0][1].p_platform,"mobile");
  assert.equal(calls[1][1].p_platform,"desktop");
  await choose(mobile,"appearance-mobile-mode","system");
  assert.equal(await mode(mobile),"light");
  await mobile.emulateMedia({colorScheme:"dark"});
  await mobile.waitForFunction(()=>document.documentElement.dataset.basecampAppearance==="dark");
  await desktop.emulateMedia({colorScheme:"light"});
  assert.equal(await mode(desktop),"dark","Explicit mode ignores OS preference");
  failNext=true;
  await choose(mobile,"appearance-mobile-mode","light");
  assert.equal(await mobile.inputValue("#appearance-mobile-mode"),"system","Failed save restores confirmed selection");
  assert.equal(await mode(mobile),"dark");
  await mobile.evaluate(()=>{window.qaActor=null;window.qaGeneration++;window.qaAppearance.reset();});
  assert.equal(await mobile.inputValue("#appearance-mode"),"system");
  assert.equal(await mobile.inputValue("#appearance-mobile-mode"),"system");
  assert.equal(await mobile.locator("#appearance-mode").isDisabled(),true);
  const reopenedMobile=await open(true);
  try{
   assert.equal(await mode(reopenedMobile),"light","A new mobile session uses its own saved System Default");
   assert.equal(await reopenedMobile.inputValue("#appearance-mode"),"light");
  }finally{await reopenedMobile.close();}
  const reopened=await open(false);
  try{
   assert.equal(await mode(reopened),"light");
   assert.equal(await reopened.inputValue("#appearance-mobile-mode"),"system");
  }finally{await reopened.close();}
  legacyOnly=true;
  const legacy=await open(true);
  try{
   assert.equal(await mode(legacy),"light","Keep legacy appearance during migration rollout");
   assert.equal(await legacy.locator("#appearance-mode").isDisabled(),true);
   assert.equal(await legacy.locator("#appearance-mobile-mode").isDisabled(),true);
   assert.equal(await legacy.locator("#appearance-retry").isVisible(),true);
   legacyOnly=false;
   await legacy.locator("#appearance-retry").click();
   await legacy.waitForFunction(()=>!document.getElementById("appearance-mobile-mode").disabled);
   assert.equal(await legacy.inputValue("#appearance-mobile-mode"),"system");
  }finally{await legacy.close();}
 }finally{await desktop.close();await mobile.close();}
 console.log("Desktop and mobile appearance: independent writes, system mode, reload, reset, retry and migration fallback checked.");
}


(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  await platformPreferences(browser);
  for(const mobile of [false,true]){
   const page=await mount(browser,mobile),label=mobile?"390px mobile":"1280px desktop";
   for(const scheme of schemes){
    await theme(page,scheme,false);
    await page.evaluate(()=>document.getElementById("qa-appearance-sheet").sheet.disabled=true);
    const light=withoutRatio(await colors(page,samples));
    await page.evaluate(()=>document.getElementById("qa-appearance-sheet").sheet.disabled=false);
    sameColors(withoutRatio(await colors(page,samples)),light,label+" "+scheme+" preserves light colors");
    await theme(page,scheme,true);
    assertContrast(await colors(page,samples),label+" "+scheme+" dark");
    // Real hover and selected states must remain readable after scheme overrides.
    await page.evaluate(()=>document.getElementById("account-menu").hidden=true);
    for(const selector of ["#event-detail-refresh","#qa-post .pc-comment-toggle"]){
     await page.locator(selector).hover({force:true});
     if(!await page.locator(selector).evaluate(el=>el.matches(":hover")))failures.push(label+" "+scheme+" | Hover did not reach "+selector);
     assertContrast(await colors(page,[{selector}]),label+" "+scheme+" hover");
    }
    await page.mouse.move(0,0);
    await page.evaluate(()=>document.getElementById("account-menu").hidden=false);
    await page.evaluate(()=>document.getElementById("event-detail-trip-plan").setAttribute("aria-pressed","true"));
    assertContrast(await colors(page,[{selector:"#event-detail-trip-plan"}]),label+" "+scheme+" selected secondary");
    await page.evaluate(()=>document.getElementById("event-detail-trip-plan").removeAttribute("aria-pressed"));
    await theme(page,scheme,false);
    sameColors(withoutRatio(await colors(page,samples)),light,label+" "+scheme+" restores light colors");
   }
   for(const palette of ["denim-linen"]){
    await page.evaluate(palette=>document.documentElement.dataset.basecampButtonColors=palette,palette);
    await theme(page,"heather",false);const expected=withoutRatio(await colors(page,buttonSamples));
    await theme(page,"heather",true);const dark=await colors(page,buttonSamples);assertContrast(dark,label+" resource cards in dark mode");
    assert.notDeepEqual(withoutRatio(dark),expected,"Resource cards use a distinct dark appearance");
    await theme(page,"heather",false);sameColors(withoutRatio(await colors(page,buttonSamples)),expected,label+" restores resource card colors");
   }
   await page.emulateMedia({media:"print"});await theme(page,"heather",false);
   const print=withoutRatio(await colors(page,printSamples,{visible:false}));await theme(page,"heather",true);
   sameColors(withoutRatio(await colors(page,printSamples,{visible:false})),print,label+" prints event/trip content with light colors");
   await page.close();console.log(label+": checked dark text, 9 schemes, hover/selection, light restoration, navigation palettes and print.");
  }
  assert.equal(failures.length,0,"Appearance regression failures (all samples reported above)");
 }finally{
  // Preserve earlier contrast diagnostics even if a later fixture/interaction fails.
  for(const failure of failures)console.error(failure);
  await browser.close();
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
