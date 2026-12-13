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
