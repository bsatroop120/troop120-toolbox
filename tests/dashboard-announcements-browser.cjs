"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium,webkit}=require("playwright"),{activeAsset,linkedAssets}=require("./active-assets.cjs");
const html=fs.readFileSync("docs/index.html","utf8");
const fixture=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi,"");
const sheets=linkedAssets(html).filter(p=>p.endsWith(".css")).map(p=>fs.readFileSync(path.join("docs",p),"utf8"));
function luminance(color){
 const rgb=color.match(/[\d.]+/g).slice(0,3).map(Number).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
 return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
}
function contrast(fg,bg){const a=luminance(fg),b=luminance(bg);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);}
async function run(engine,width,mobile,dark,theme){
 const browser=await engine.launch();
 try{
  const page=await browser.newPage({viewport:{width,height:850},isMobile:mobile,hasTouch:mobile});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",r=>r.abort());
  await page.setContent(fixture);
  for(const content of sheets)await page.addStyleTag({content});
  await page.addScriptTag({path:"docs/"+activeAsset("announcement-rich-text")});
  await page.addScriptTag({path:"docs/"+activeAsset("dashboard")});
  await page.evaluate(({mobile,dark,theme})=>{
   const el=id=>document.getElementById(id),panel=el("dashboard-panel");
   for(let node=panel;node&&node!==document.body;node=node.parentElement)node.hidden=false;
   for(const node of panel.parentElement.children)if(node!==panel&&node.tagName==="SECTION")node.hidden=true;
   el("access-loading").hidden=true;el("main").classList.add("workspace");el("main").inert=false;
   const workspace=el("workspace");
   for(const node of workspace.parentElement.children)if(node!==workspace&&node.tagName==="SECTION")node.hidden=true;
   document.body.classList.toggle("mobile-basecamp",mobile);
   document.documentElement.dataset.mobilePreview=String(mobile);
   document.documentElement.dataset.basecampAppearance=dark?"dark":"light";
   document.documentElement.dataset.basecampTheme=theme;
   const icon=()=>{const n=document.createElementNS("http://www.w3.org/2000/svg","svg");n.setAttribute("class","nav-icon");return n;};
   const dash=window.createBasecampDashboard({client:{},el,icon,getUnit:()=>"fictional-unit",getGeneration:()=>1,canOpen:()=>false,navigate:()=>{}});
   dash.setTickerVisible(false);
   dash.announcements([
    {body:"Plain text notice",login_important:false},
    {body:"Formatted notice",rich_body:[{tag:"p",children:[{tag:"strong",children:["Formatted"]}," notice"]}]},
    {body:"Important notice",login_important:true,rich_body:[{tag:"p",children:["Important notice"]}]},
    {body:"Heading Bring water",rich_body:[{tag:"h3",children:["Heading"]},{tag:"ul",children:[{tag:"li",children:[{tag:"em",children:["Bring"]}," ",{tag:"a",href:"https://example.org",children:["water"]}]}]}]},
    {body:"Legacy malformed important flag",login_important:"true"}
   ]);
  },{mobile,dark,theme});
  const info=await page.locator("#dashboard-announcements").evaluate(list=>{
   const rows=[...list.children],b=e=>e.getBoundingClientRect(),s=e=>getComputedStyle(e);
   // Resolve colors (including color-mix) to RGB in a canvas.
   const canvas=document.createElement("canvas"),ctx=canvas.getContext("2d");canvas.width=1;canvas.height=1;
   const rgb=color=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);return "rgb("+Array.from(ctx.getImageData(0,0,1,1).data).slice(0,3).join(",")+")";};
   const surface=rgb(s(list.closest(".dashboard-card")).backgroundColor);
   return {overflow:list.scrollWidth-list.clientWidth,rows:rows.map(row=>{
    const icon=row.firstElementChild,body=row.lastElementChild,rs=s(row),bs=s(body),p=body.querySelector("p"),heading=body.querySelector("h3"),li=body.querySelector("li"),bold=body.querySelector("strong"),em=body.querySelector("em"),a=body.querySelector("a");
    const transparent=rs.backgroundColor==="rgba(0, 0, 0, 0)"||rs.backgroundColor==="transparent";
    return {important:row.dataset.important,background:transparent?surface:rgb(rs.backgroundColor),transparent,fg:rgb(bs.color),font:bs.fontSize,line:bs.lineHeight,padding:rs.padding,iconX:b(icon).left-b(row).left,iconY:b(icon).top-b(row).top,textX:b(body).left-b(row).left,p:p&&{font:s(p).fontSize,color:rgb(s(p).color),line:s(p).lineHeight},heading:heading&&{font:parseFloat(s(heading).fontSize),color:rgb(s(heading).color)},li:li&&{font:s(li).fontSize,color:rgb(s(li).color)},bold:bold&&parseInt(s(bold).fontWeight,10),italic:em&&s(em).fontStyle,link:a&&{decoration:s(a).textDecorationLine,color:rgb(s(a).color)},text:body.textContent};
   })};
  });
  assert.equal(info.rows.length,5);
  const [plain,rich,important,formatted,legacy]=info.rows;
  for(const row of info.rows){
   assert.equal(row.font,"15px");assert.equal(row.line,plain.line);assert.equal(row.fg,plain.fg);assert.equal(row.padding,plain.padding);
   assert.ok(Math.abs(row.iconX-plain.iconX)<1&&Math.abs(row.iconY-plain.iconY)<1&&Math.abs(row.textX-plain.textX)<1,JSON.stringify(info));
   assert.ok(contrast(row.fg,row.background)>=4.5,JSON.stringify(row));
   if(row.p)assert.deepEqual(row.p,{font:row.font,color:row.fg,line:row.line});
  }
  for(const row of [plain,rich,formatted,legacy]){assert.equal(row.important,undefined);assert.ok(row.transparent);assert.equal(row.background,plain.background);}
  assert.equal(important.important,"true");assert.ok(!important.transparent);assert.notEqual(important.background,plain.background);
  assert.ok(rich.bold>=600);assert.ok(formatted.heading.font>15);assert.equal(formatted.heading.color,plain.fg);
  assert.deepEqual(formatted.li,{font:plain.font,color:plain.fg});assert.equal(formatted.italic,"italic");assert.ok(formatted.link.decoration.includes("underline"));assert.equal(formatted.link.color,plain.fg);
  assert.equal(plain.text,"Plain text notice");assert.equal(rich.text,"Formatted notice");assert.equal(important.text,"Important notice");
  assert.ok(info.overflow<=1,JSON.stringify(info));assert.deepEqual(errors,[]);
  console.log("PASS: dashboard announcements",engine.name(),width,dark?"dark":"light",theme);
 }finally{await browser.close();}
}
(async()=>{for(const dark of [false,true]){await run(chromium,1440,false,dark,"forest");await run(webkit,390,true,dark,"riverstone");}})().catch(e=>{console.error(e);process.exitCode=1;});
