const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const {activeAsset}=require("./active-assets.cjs");
const source=fs.readFileSync("docs/"+activeAsset("app-email-auth"),"utf8");
const statement=source.split("\n").find(line=>line.startsWith("const REDIRECT_URL = "));
test("Google OAuth returns only to the approved hosting origins",()=>{
  assert.ok(statement);
  for(const [origin,expected] of [
    ["https://basecamp-76q.pages.dev","https://basecamp-76q.pages.dev/"],
    ["https://troop120b.org","https://troop120b.org/"],
    ["https://bsatroop120.github.io","https://bsatroop120.github.io/troop120-toolbox/"],
    ["https://troop120b.org.evil.invalid","https://bsatroop120.github.io/troop120-toolbox/"],
    ["http://troop120b.org","https://bsatroop120.github.io/troop120-toolbox/"],
    ["null","https://bsatroop120.github.io/troop120-toolbox/"],
    [undefined,"https://bsatroop120.github.io/troop120-toolbox/"]
  ]){
    const context=origin===undefined?{}:{location:{origin}};
    assert.equal(vm.runInNewContext(statement+"\nREDIRECT_URL",context),expected);
  }
  assert.match(source,/signInWithOAuth\(\{provider:"google",options:\{redirectTo:REDIRECT_URL\}\}\)/);
});

test("mobile QR follows the exact approved hosting origin and preserves legacy QR",()=>{
  const qrSource=fs.readFileSync("docs/host-mobile-qr-v1.js","utf8");
  const html=fs.readFileSync("docs/index.html","utf8");
  assert.equal([...html.matchAll(/data-basecamp-mobile-qr/g)].length,3);
  assert.ok(html.includes('src="./host-mobile-qr-v1.js"'));
  for(const [origin,expected] of [
    ["https://basecamp-76q.pages.dev","./basecamp-mobile-qr-cloudflare-v1.svg"],
    ["https://troop120b.org","./basecamp-mobile-qr-domain-v1.svg"],
    ["https://bsatroop120.github.io",null],
    ["https://troop120b.org.invalid",null]
  ]){
    let sources=[];
    const doc={querySelectorAll:selector=>{assert.equal(selector,"img[data-basecamp-mobile-qr]");return Array.from({length:3},()=>({setAttribute:(key,value)=>{assert.equal(key,"src");sources.push(value)}}))}};
    vm.runInNewContext(qrSource,{document:doc,location:{origin}});
    assert.deepEqual(sources,expected?Array(3).fill(expected):[]);
    if(expected)assert.ok(fs.readFileSync("docs/"+expected.slice(2),"utf8").includes("<desc>"+origin+"/?mobile=1</desc>"));
  }
});
