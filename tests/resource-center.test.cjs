"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const read=p=>fs.readFileSync(path.join(__dirname,"../docs",p),"utf8");
test("Resource Center routes all remaining resource entries and retires Uniform Guide",()=>{
 const html=read("index.html"),app=read("app-email-auth-v28.js"),resources=read("resources-v13.js"),quick=read("quick-access-v13.js");
 for(const js of [app,resources,quick,read("whats-new-v53.js")])new vm.Script(js);
 const nav=html.match(/<aside id="resources-navigation"[\s\S]*?<\/aside>/)[0];
 assert.match(nav,/<nav><button type="button" id="resources-center-nav"/);
 const panel=html.match(/<section id="resource-center-panel"[\s\S]*?<\/section>/)[0];
 assert.equal((panel.match(/class="resource-center-card"/g)||[]).length,6);
 for(const target of ["resources-camping-nav","resources-policy-nav","resources-road-eagle-nav","resources-bylaws-nav","resources-venmo-nav"]){assert.ok(nav.includes('id="'+target+'"'));assert.ok(panel.includes('data-resource-target="'+target+'"'));}
 assert.match(panel,/https:\/\/bsatroop120\.github\.io\/scout-certificate\//);
 for(const source of [nav,panel,resources,quick])assert.doesNotMatch(source,/Uniform Guide|uniform-guide/);
 assert.match(app,/allowedPanels\.add\("resource-center-panel"\)/);
 assert.match(app,/openPanel\("resource-center-panel",null,"troop"\)/);
 assert.match(quick,/"key":"resources","title":"The Troop Desk","icon":"book","panel":"resource-center-panel"/);
 assert.match(quick,/retiredKeys=new Set\(\["uniform"/);
});

test("The Troop Desk retains stable resource keys and routes on desktop and mobile",()=>{
 const html=read("index.html"),app=read("app-email-auth-v28.js"),quick=read("quick-access-v13.js");
 assert.ok(html.includes('id="resource-center-title">The Troop Desk</h2>'));
 assert.ok(app.includes('["resources","The Troop Desk",'));
 assert.ok(quick.includes('|Dashboard|The Troop Desk|My Scouts|'));
 assert.equal((html.match(/Back to The Troop Desk/g)||[]).length,5);
 assert.doesNotMatch(html,/Back to Resources/);
 for(const file of ["app-email-auth-v28.js","quick-access-v13.js","resources-v13.js"])assert.ok(html.includes("./"+file));
});
