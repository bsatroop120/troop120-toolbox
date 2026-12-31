"use strict";
// Local visual review only. No remote SDK, account, secret, upload or database.
const http=require("node:http"),fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const docs=path.resolve(__dirname,"../docs");
const read=file=>fs.readFileSync(path.join(docs,file),"utf8");
const code=crypto.randomBytes(8).toString("hex");
const cookie="review"+crypto.randomBytes(8).toString("hex");
const policy="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data: blob:; frame-src 'self' blob:; worker-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
let session="",expires=0,origin;
const login=`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>BASE C.A.M.P. · Local review</title>
<style>body{margin:12vh auto;padding:20px;max-width:26rem;font:16px/1.5 system-ui;color:#203e34}button,input{font:inherit;padding:8px 12px}button{border:0;border-radius:2rem;background:#20563f;color:white}input{display:block;margin:8px 0 16px}</style>
<h1>BASE C.A.M.P.</h1><h2>Local document review</h2><p>This session uses fictional members. Use the code in the terminal. Never enter your troop password.</p>
<form action="/login" method="post"><label>Review code<input name="code" required maxlength="16" autocomplete="off"></label><button>Sign in</button></form>`;
const html=read("index.html").replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/i,"")
 .replace(/<script defer src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase[^"]+"><\/script>/,'<script defer src="/review-sdk.js"></script>')
 .replace('<header class="dashboard-heading">',`<section id="local-review" style="padding:12px;border:1px solid currentColor;border-radius:10px;margin:12px 0">
 <strong>Document review · Local test account</strong>
 <p>Select an exported Google HTML ZIP and its matching PDF. Files stay in this browser.</p>
 <label>HTML ZIP <input id="review-zip" type="file" accept=".zip"></label>
 <label>PDF <input id="review-pdf" type="file" accept=".pdf"></label>
 <button id="review-open" type="button">Open document</button>
 <button id="review-sample" type="button">Try sample</button>
 <button id="review-end" type="button">End review</button><p role="status" id="review-error"></p></section><header class="dashboard-heading">`);
if(!html.includes('id="review-open"')||!html.includes('/review-sdk.js')||html.includes('cdn.jsdelivr.net/npm/@supabase'))throw Error("Review fixture does not match app");
const sdk=read("../stabilization/view-as-outer-fixture.cjs")
 .replace('const kind=params.get("fixture")||"signed-out";','const kind="admin";')
 .replace("async signOut(){",'async signOut(){await fetch("/logout",{method:"POST"});location.replace("/");');
const main=read("app-email-auth-v199.js").replace(/const SUPABASE_URL = .*?;/,'const SUPABASE_URL = location.origin;').replace(/const PUBLISHABLE_KEY = .*?;/,'const PUBLISHABLE_KEY = "fixture";')
 .replace('    dialog:el("administration-resource-dialog"),container:el("administration-resource-content"),client,getUnit:()=>mealUnit,getGeneration:()=>generation\n  });',m=>m+'\n'+read("../tests/docs-review-browser.js"));
if(!main.includes('review-sample')||!sdk.includes('const kind="admin";'))throw Error("Review hook missing");
const types={".html":"text/html",".js":"text/javascript",".css":"text/css",".json":"application/json",".svg":"image/svg+xml",".png":"image/png",".webp":"image/webp",".webmanifest":"application/manifest+json",".mjs":"text/javascript",".md":"text/plain",".woff2":"font/woff2"};
const server=http.createServer(async(req,res)=>{
 const send=(status,data="",type="text/plain")=>{res.writeHead(status,{"Content-Type":type+"; charset=utf-8"});res.end(data)};
 res.setHeader("Content-Security-Policy",policy);
 res.setHeader("Cache-Control","private, no-store");
 res.setHeader("X-Content-Type-Options","nosniff");
 res.setHeader("Referrer-Policy","no-referrer");
 if(req.headers.host!==origin.slice(7)||req.headers.origin&&req.headers.origin!==origin)return send(403);
 const authorized=session&&Date.now()<expires&&(req.headers.cookie||"").split("; ").includes(cookie+"="+session);
 const url=new URL(req.url,origin);
 if(req.method==="POST"){
  if(req.headers.origin!==origin)return send(403);
  if(url.pathname==="/login"){
   let body="";
   try{for await(const chunk of req){body+=chunk;if(body.length>100)return send(413)}}catch{return send(400)}
   if(new URLSearchParams(body).get("code")!==code)return send(403,"Invalid review code. Go back to retry.");
   session=crypto.randomBytes(32).toString("hex");expires=Date.now()+3600000;
   res.setHeader("Set-Cookie",cookie+"="+session+"; HttpOnly; SameSite=Strict; Path=/; Max-Age=3600");
  }else if(url.pathname==="/logout"&&authorized){session="";res.setHeader("Clear-Site-Data",'"storage", "cache"')}
  else return send(403);
  res.setHeader("Location","/");return send(303);
 }
 if(req.method!=="GET")return send(405);
 if(!authorized)return url.pathname==="/"?send(200,login,"text/html"):send(401);
 if(url.pathname==="/")return send(200,html,"text/html");
 if(url.pathname==="/review-sdk.js")return send(200,sdk,"text/javascript");
 if(url.pathname==="/app-email-auth-v199.js")return send(200,main,"text/javascript");
 const name=url.pathname.slice(1),type=types[path.extname(name)];
 if(!type||!/^[-a-zA-Z0-9_./]+$/.test(name)||name.includes("..")||name.endsWith(".html"))return send(404);
 try{const file=fs.realpathSync(path.resolve(docs,name));if(!file.startsWith(docs+path.sep))return send(403);return send(200,fs.readFileSync(file),type)}catch{return send(404)}
});
server.listen(0,"127.0.0.1",()=>{
 origin="http://127.0.0.1:"+server.address().port;
 console.log("Local BASE C.A.M.P. review",origin,"\nReview code",code,"\nKeep this window open. Ctrl+C stops the server.");
 if(process.platform==="win32"&&!process.env.REVIEW_TEST)require("node:child_process").execFile("explorer.exe",[origin],()=>{});
});
