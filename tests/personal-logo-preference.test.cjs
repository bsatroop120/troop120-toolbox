const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const html=fs.readFileSync("docs/index.html","utf8"),settings=fs.readFileSync("docs/my-settings-v7.js","utf8"),logo=fs.readFileSync("docs/personal-logo-v1.js","utf8"),app=fs.readFileSync("docs/app-email-auth-v196.js","utf8"),migration=fs.readFileSync("supabase/migrations/20261209000100_personal_logo_preference.sql","utf8");

test("My Settings offers both personal logo previews and uses separate shared artwork on public screens",()=>{
 assert.match(html,/data-logo-choice="base-camp"/);assert.match(html,/data-logo-choice="campfire"/);
 assert.match(html,/campfire-signin-logo-v1\.webp/);assert.match(html,/class="access-loading-artwork" src="\.\/campfire-loading-art-v1\.webp"/);assert.match(html,/class="login-artwork" src="\.\/campfire-signin-logo-v1\.webp"/);
 assert.match(html,/my-settings-v7\.js/);assert.match(html,/app-email-auth-v196\.js/);
});

test("logo preference is account-scoped, defaults to BASE C.A.M.P., and resets on sign-out",()=>{
 assert.match(settings,/createBasecampPersonalLogo\(\{client,el,message,getUnit:settingsUnit,getActor:settingsActor,getGeneration\}\)/);
 assert.match(settings,/logo\.reset\(\)/);assert.match(settings,/logo\.open\(\)/);assert.match(logo,/from\("toolbox_personal_logo_preference"\)/);
 assert.match(settings,/retryWhenContextReady/);assert.match(settings,/loadPreferences\(\)/);assert.match(settings,/MutationObserver/);assert.match(settings,/resolveContext/);assert.match(settings,/eq\("slug","troop-120"\)/);
 assert.match(app,/getUnit:\(\)=>appearanceUnit\|\|mealUnit/);
 assert.match(logo,/eq\("unit_id",unit\)\.eq\("profile_id",actor\)/);assert.match(logo,/save_toolbox_personal_logo_preference/);
 assert.match(logo,/apply\("base-camp"\)/);assert.match(migration,/profile_id uuid not null/);assert.match(migration,/logo_key text not null check \(logo_key in \('campfire'\)\)/);
 assert.match(migration,/grant execute on function public\.save_toolbox_personal_logo_preference/);
});


test("Campfire uses the transparent white and orange wordmark in signed-in headers only",()=>{
 const vm=require("node:vm"),header={src:"",alt:""},secondHeader={src:"",alt:""},loadingLogo={src:"./campfire-loading-art-v1.webp"},window={};
 const controls=new Map();const el=id=>{if(!controls.has(id))controls.set(id,{hidden:false,addEventListener(){}});return controls.get(id);};
 const document={querySelectorAll(selector){return selector===".basecamp-banner-logo"?[header,secondHeader]:selector.includes(".access-loading-logo")?[header,secondHeader,loadingLogo]:[];}};
 vm.runInNewContext(logo,{window,document});
 const preference=window.createBasecampPersonalLogo({client:{},el,message(){},getUnit:()=>null,getActor:()=>null,getGeneration:()=>0});
 preference.apply("campfire");for(const image of [header,secondHeader]){assert.equal(image.src,"./campfire-header-wordmark-v1.png");assert.equal(image.alt,"C.A.M.P.fire");}
 assert.equal(loadingLogo.src,"./campfire-loading-art-v1.webp");
 assert.match(html,/data-logo-choice="campfire"[^>]*><img src="\.\/campfire-header-wordmark-v1\.png"/);
 const png=fs.readFileSync("docs/campfire-header-wordmark-v1.png");assert.equal(png.readUInt32BE(16),384);assert.equal(png.readUInt32BE(20),97);assert.ok(png.includes(Buffer.from("tRNS")),"PNG contains palette transparency");assert.equal(require("node:crypto").createHash("sha1").update("blob "+png.length+"\0").update(png).digest("hex"),"34d54db76c14e519dcf8f4ec8aa41b09ae7529c3","verified transparent text-only wordmark");assert.match(html,/rel="icon"[^>]*href="\.\/campfire-favicon-v1\.png"/);
 preference.apply("base-camp");for(const image of [header,secondHeader])assert.equal(image.src,"./basecamp-header-logo-v1.webp");
});


test("wordmark sizing adapts to desktop and mobile, keeping installed icons unchanged",()=>{
 const css=fs.readFileSync("docs/troop-brand-v6.css","utf8"),manifest=fs.readFileSync("docs/basecamp.webmanifest","utf8");
 assert.match(css,/\.site-header \.basecamp-banner-logo\[src\$="\/campfire-header-wordmark-v1\.png"\]\{width:176px\}/);
 assert.match(css,/body\.mobile-basecamp \.site-header \.basecamp-banner-logo\[src\$="\/campfire-header-wordmark-v1\.png"\]\{width:120px\}/);
 assert.match(html,/rel="apple-touch-icon"[^>]*href="\.\/campfire-icon-180-v1\.png"/);
 for(const name of ["campfire-icon-192-v1.png","campfire-icon-512-v1.png","campfire-icon-maskable-v1.png"])assert.ok(manifest.includes(name));
 assert.ok(!manifest.includes("campfire-header-wordmark-v1.png"));
});
