const {test}=require("node:test"),assert=require("node:assert/strict"),{spawn}=require("node:child_process"),{once}=require("node:events"),vm=require("node:vm");
test("loopback review gates app assets, isolates SDK, closes session",async t=>{
 const child=spawn(process.execPath,[require.resolve("./docs-review-server.cjs")],{env:{...process.env,REVIEW_TEST:"1"}});
 t.after(()=>child.kill());
 const [line]=await once(child.stdout,"data");
 const [,url,code]=line.toString().match(/(http:\/\/127\.0\.0\.1:\d+)\s+Review code (\w+)/);
 const post=(path,origin,body,cookie="")=>fetch(url+path,{method:"POST",headers:{origin,cookie},body,redirect:"manual"});
 assert.match(await(await fetch(url)).text(),/Review code/);
 assert.equal((await fetch(url+"/review-sdk.js")).status,401);
 assert.equal((await post("/login",url,"code=wrong")).status,403);
 assert.equal((await post("/login","https://example.invalid","code="+code)).status,403);
 const login=await post("/login",url,"code="+code);
 assert.equal(login.status,303);
 const cookie=login.headers.get("set-cookie").split(";")[0];
 const get=path=>fetch(url+path,{headers:{cookie}});
 const page=await get("/"),html=await page.text();
 assert.ok(!html.includes(".supabase.co/")&&!html.includes(".supabase.co ")&&!html.includes("cdn.jsdelivr.net/npm/@supabase"));
 assert.match(page.headers.get("content-security-policy"),/connect-src 'self';/);
 assert.ok(html.includes("review-open"));
 for(const path of ["/review-sdk.js","/app-email-auth-v199.js","/google-docs-html-v1.js","/google-destination-viewer-v1.js"]){
  const response=await get(path);assert.equal(response.status,200);
  const source=await response.text();new vm.Script(source);
  if(path.includes("app-email"))assert.ok(source.includes("review-sample")&&!source.includes("SAMPLEZIP"));
 }
 assert.equal((await get("/../tests/docs-review-server.cjs")).status,404);
 assert.equal((await post("/logout",url,"",cookie)).status,303);
 assert.equal((await get("/review-sdk.js")).status,401);
});
