"use strict";
// Full application with fictional auth/data; external browser requests are blocked.
const fs=require("node:fs"),path=require("node:path"),http=require("node:http"),assert=require("node:assert/strict");
const {chromium}=require("playwright"),docs=path.resolve("docs");
function assertAccentRows(layout,count){
 assert.equal(layout.count,count,"Every expanded patrol link has its own row");
 assert.equal(layout.containerBackground,"rgba(0, 0, 0, 0)","No shared colored panel");
 assert.equal(layout.containerBorder,"0px","No shared panel outline");
 assert.ok(layout.gap>=4,"Separate rows must have visible spacing");
 for(const row of layout.rows){
  assert.ok(row.radius>=6,"Every row has rounded corners");
  assert.equal(row.left,"4px","Every row has a narrow accent stripe");
  assert.equal(row.top,"0px","No horizontal divider");
  assert.notEqual(row.fill,"rgba(0, 0, 0, 0)","Every row has a tinted background");
 }
}
const readAccentRows=group=>group.evaluate(el=>{
 const style=getComputedStyle(el),rows=[...el.querySelectorAll(":scope>button")].map(button=>{const cs=getComputedStyle(button);return {radius:parseFloat(cs.borderTopLeftRadius),left:cs.borderLeftWidth,top:cs.borderTopWidth,fill:cs.backgroundColor};});
 return {count:rows.length,containerBackground:style.backgroundColor,containerBorder:style.borderTopWidth,gap:parseFloat(style.rowGap),rows};
});

let fixture=fs.readFileSync("stabilization/view-as-outer-fixture.cjs","utf8");
const hook=`const patchCanvas=document.createElement("canvas");patchCanvas.width=96;patchCanvas.height=72;const patchCtx=patchCanvas.getContext("2d");patchCtx.fillStyle="#da7b34";patchCtx.fillRect(0,0,72,72);data.set("toolbox_patrol_patches",[{unit_id:unit.id,patrol_id:"00000000-0000-4000-8000-000000000009",patch_data:patchCanvas.toDataURL("image/png")}]);\n window.__patrolTestState={set(roles,patrols){data.set("user_roles",roles.map(role_code=>({unit_id:unit.id,profile_id:actor,role_code})));values.get_toolbox_meal_access={patrols};},refresh(){Object.defineProperty(document,"hidden",{value:false,configurable:true});document.dispatchEvent(new Event("visibilitychange"));}};\n const fixturePosts=`;
assert.ok(fixture.includes("const fixturePosts="));fixture=fixture.replace("const fixturePosts=",hook);
const html=fs.readFileSync(path.join(docs,"index.html"),"utf8").replace(/<script\b[^>]*src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@[^"]+"[^>]*><\/script>/g,'<script defer src="./__fixture-sdk.js"></script>');
const types={".html":"text/html",".js":"text/javascript",".css":"text/css",".json":"application/json",".svg":"image/svg+xml",".png":"image/png",".webp":"image/webp",".webmanifest":"application/manifest+json"};
const server=http.createServer((req,res)=>{const name=new URL(req.url,"http://127.0.0.1").pathname.slice(1),file=path.resolve(docs,name);res.setHeader("Cache-Control","no-store");
 if(!name){res.setHeader("Content-Type","text/html");return res.end(html);}if(name==="__fixture-sdk.js"){res.setHeader("Content-Type","text/javascript");return res.end(fixture);}
 if(!file.startsWith(docs+path.sep)||!types[path.extname(file)]||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.statusCode=404;return res.end();}
 res.setHeader("Content-Type",types[path.extname(file)]);fs.createReadStream(file).pipe(res);});
const patrol={id:"00000000-0000-4000-8000-000000000009",name:"Fictional Patrol",active:true};
const contrastOf=(locator,property="color")=>locator.evaluate((el,property)=>{const cs=getComputedStyle(el),canvas=document.createElement("canvas");canvas.width=canvas.height=1;const c=canvas.getContext("2d",{willReadFrequently:true});const lum=v=>{c.clearRect(0,0,1,1);c.fillStyle=v;c.fillRect(0,0,1,1);return [...c.getImageData(0,0,1,1).data].slice(0,3).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4}).reduce((a,x,i)=>a+x*[.2126,.7152,.0722][i],0)};const a=lum(cs[property]),b=lum(cs.backgroundColor);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);},property);
(async()=>{let browser;try{
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));const base="http://127.0.0.1:"+server.address().port+"/",origin=new URL(base).origin;
 browser=await chromium.launch({headless:true,executablePath:process.env.BASECAMP_CHROME,args:["--disable-background-networking"]});
 for(const mobile of [false,true])for(const mode of ["light","dark"]){
  const ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:900},isMobile:mobile,hasTouch:mobile});
  await ctx.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const page=await ctx.newPage();await page.goto(base+"?fixture=leader&mobile="+(mobile?"1":"0"));
  await page.locator("#dashboard-panel").waitFor({state:"visible",timeout:25000});
  await page.locator("#navigation .patrol-nav-toggle").waitFor({state:"attached",timeout:15000});
  await page.evaluate(mode=>{document.documentElement.dataset.basecampAppearance=mode;},mode);
  let toggle,group,overview;
  if(mobile){await page.locator("#mobile-troop-menu-toggle").click();const menu=page.locator("#mobile-troop-menu");toggle=menu.getByRole("button",{name:/Patrols \(1\)/});group=menu.locator(".mobile-patrol-nav-items");overview=group.getByRole("button",{name:"View All Patrols"});}
  else {toggle=page.locator("#navigation .patrol-nav-toggle");group=page.locator("#navigation .patrol-nav-items");overview=group.locator('button[data-panel="all-patrols-panel"]');}
  const navContrast=await contrastOf(toggle);assert.ok(navContrast>=4.5,`${mode} patrol toggle contrast ${navContrast}`);
  await toggle.click();
  await group.waitFor({state:"visible"});
  assert.equal(await group.count(),1);
  assertAccentRows(await readAccentRows(group),2);
  const initialTheme=await page.evaluate(()=>document.documentElement.dataset.basecampTheme);
  for(const theme of ["forest","blue-ridge","riverstone","mountain-slate","olive-trail","cedar","burgundy","heather","denim-linen"]){
   await page.evaluate(theme=>{document.documentElement.dataset.basecampTheme=theme;},theme);
   await toggle.hover();
   for(const row of await group.locator(":scope>button").all()){
    const normal=await contrastOf(row),accent=await contrastOf(row,"borderLeftColor");
    assert.ok(normal>=4.5,`${mode} ${theme} row text contrast ${normal}`);
    assert.ok(accent>=3,`${mode} ${theme} accent contrast ${accent}`);
   }
   const fill=await overview.evaluate(el=>getComputedStyle(el).backgroundColor);
   await overview.hover();const hovered=await contrastOf(overview);assert.ok(hovered>=4.5,`${mode} ${theme} hover contrast ${hovered}`);
   const hoverFill=await overview.evaluate(el=>getComputedStyle(el).backgroundColor);
   assert.notEqual(hoverFill,fill,"Hover has a distinct tint");
   await overview.evaluate(el=>el.setAttribute("aria-current","page"));
   const selected=await contrastOf(overview);assert.ok(selected>=4.5,`${mode} ${theme} selected contrast ${selected}`);
   assert.notEqual(await overview.evaluate(el=>getComputedStyle(el).backgroundColor),hoverFill,"Selected row has a distinct tint");
   await overview.evaluate(el=>el.removeAttribute("aria-current"));await toggle.hover();
  }
  await page.evaluate(theme=>{if(theme)document.documentElement.dataset.basecampTheme=theme;else delete document.documentElement.dataset.basecampTheme;},initialTheme);
  await toggle.click();await group.waitFor({state:"hidden"});
  await toggle.click();await group.waitFor({state:"visible"});
  await overview.click();
  await page.locator("#all-patrols-panel").waitFor({state:"visible"});await page.locator(".all-patrol-card").first().waitFor({state:"visible"});
  const patch=page.locator(".all-patrol-card .patrol-patch-image");await patch.waitFor({state:"visible"});
  const cardLayout=await patch.evaluate(img=>{const r=img.getBoundingClientRect(),c=img.parentElement.getBoundingClientRect(),t=img.parentElement.querySelector("strong").getBoundingClientRect();return {inside:r.left>=c.left&&r.right<=c.right+1&&r.top>=c.top&&r.bottom<=c.bottom+1,right:r.left>=t.right-1};});
  assert.ok(cardLayout.inside&&cardLayout.right,"Patch fits on the right of the actual patrol card");
  const contrast=await contrastOf(page.locator(".all-patrol-card").first());
  assert.ok(contrast>=4.5,`${mobile?'mobile':'desktop'} ${mode} patrol card contrast ${contrast}`);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  // Simulate server-side role revocation and authorized patrol refresh while signed in.
  await page.evaluate(p=>{window.__patrolTestState.set(["parent"],[p]);window.__patrolTestState.refresh();},patrol);
  await page.locator("#dashboard-panel").waitFor({state:"visible",timeout:15000});
  await page.waitForFunction(()=>!document.querySelector('#navigation button[data-panel="all-patrols-panel"]'));
  assert.equal(await page.locator("#all-patrols-panel").isVisible(),false);
  // Open the linked patrol before access is revoked, then verify the page closes.
  if(mobile){await page.locator("#mobile-troop-menu-toggle").click();await page.locator("#mobile-troop-menu").getByRole("button",{name:/Fictional Patrol/}).click();}
  else await page.locator('#navigation button[data-patrol-id]').click();
  await page.locator("#patrol-center-panel").waitFor({state:"visible"});
  const centerPatch=page.locator("#patrol-center-panel .patrol-patch-image");await centerPatch.waitFor({state:"visible"});
  assert.ok(await centerPatch.evaluate(img=>{const r=img.getBoundingClientRect(),c=img.parentElement.getBoundingClientRect(),t=img.parentElement.querySelector("h2").getBoundingClientRect();return r.left>=t.right-1&&r.right<=c.right+1&&r.top>=c.top&&r.bottom<=c.bottom+1;}),"Header patch fits to the right of the title");
  // Losing the last relationship removes its link and closes the patrol page.
  await page.evaluate(()=>{window.__patrolTestState.set(["parent"],[]);window.__patrolTestState.refresh();});
  await page.waitForFunction(()=>!document.querySelector('#navigation [data-patrol-id]'));
  await page.locator("#dashboard-panel").waitFor({state:"visible"});assert.equal(await page.locator("#patrol-center-panel").isVisible(),false);assert.equal(await page.locator("#patrol-center-panel .patrol-patch-image").count(),0);
  // A combined parent/leader role restores the authorized overview without a new login.
  await page.evaluate(p=>{window.__patrolTestState.set(["parent","leader"],[p]);window.__patrolTestState.refresh();},patrol);
  await page.locator('#navigation button[data-panel="all-patrols-panel"]').waitFor({state:"attached",timeout:15000});
  console.log(`PASS ${mobile?'mobile':'desktop'} ${mode} patrol contrast, overflow and role/relationship refresh`);await ctx.close();
 }
 }finally{if(browser)await browser.close();server.close();}})().catch(e=>{console.error(e);process.exitCode=1});
