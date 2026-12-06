"use strict";
const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const read=p=>fs.readFileSync(path.join(__dirname,"../docs",p),"utf8");
test("Regular login offers a direct mobile entry and a desktop QR without changing authentication",()=>{
 const html=read("index.html"),css=read(activeAsset("mobile-install","css")),manifest=JSON.parse(read("basecamp-preview.webmanifest"));
 const login=html.match(/<section id="login-card"[\s\S]*?<noscript>/)[0];
 assert.ok(html.includes("./"+activeAsset("mobile-install","css")));
 assert.ok(login.includes('id="login-mobile-app-link" href="./?mobile=1"'));
 assert.ok(login.includes('src="./basecamp-mobile-qr-v1.svg"'));
 assert.ok(login.indexOf('id="login-mobile-app-link"')>login.indexOf('id="email-auth-create-choice"'));
 assert.ok(login.indexOf('id="mobile-install-button"')>login.indexOf('id="email-auth-create-choice"'));
 assert.equal((login.match(/id="mobile-install-panel"/g)||[]).length,1);
 assert.ok(css.includes('html[data-mobile-preview="true"] #login-mobile-app{display:none!important}'));
 assert.equal(manifest.start_url,"./?mobile=1");
 assert.ok(html.includes("./"+activeAsset("mobile-install","js")));
});
