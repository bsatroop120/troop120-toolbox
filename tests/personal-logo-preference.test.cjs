const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const html=fs.readFileSync("docs/index.html","utf8"),settings=fs.readFileSync("docs/my-settings-v7.js","utf8"),logo=fs.readFileSync("docs/personal-logo-v1.js","utf8"),app=fs.readFileSync("docs/app-email-auth-v197.js","utf8"),migration=fs.readFileSync("supabase/migrations/20261209000100_personal_logo_preference.sql","utf8");

test("The shared original brand is used at login, loading and signed-in views",()=>{
 assert.doesNotMatch(html,/campfire/i);
 assert.doesNotMatch(html,/data-logo-choice=|logo-preference-save/);
 assert.match(html,/class="login-brand-wordmark" aria-label="BASE C\.A\.M\.P\."/);
 assert.match(html,/class="access-loading-logo" src="\.\/base-camp-simple\.png"/);
 assert.match(html,/class="basecamp-banner-logo" src="\.\/basecamp-header-logo-v1\.webp"/);
 assert.ok(fs.statSync("docs/base-camp-simple.png").size>0);
 assert.ok(fs.statSync("docs/basecamp-header-logo-v1.webp").size>0);
});

test("Legacy account logo choices cannot override the shared logo and settings remain initialized",()=>{
 assert.match(settings,/createBasecampPersonalLogo\(\{client,el,message,getUnit:settingsUnit,getActor:settingsActor,getGeneration\}\)/);
 assert.match(settings,/logo\.reset\(\)/);assert.match(settings,/logo\.open\(\)/);
 assert.match(settings,/retryWhenContextReady/);assert.match(settings,/loadPreferences\(\)/);assert.match(settings,/MutationObserver/);assert.match(settings,/resolveContext/);assert.match(settings,/eq\("slug","troop-120"\)/);
 assert.match(app,/getUnit:\(\)=>appearanceUnit\|\|mealUnit/);
 const window={},header={src:"",alt:""},mobile={src:"",alt:""},loadingLogo={src:"./base-camp-simple.png"};
 const document={querySelectorAll(selector){return selector===".basecamp-banner-logo"?[header,mobile]:[];}};
 vm.runInNewContext(logo,{window,document});
 const controller=window.createBasecampPersonalLogo();
 for(const action of [()=>controller.apply("campfire"),()=>controller.load(),()=>controller.open(),()=>controller.reset()]){
  action();for(const image of [header,mobile]){assert.equal(image.src,"./basecamp-header-logo-v1.webp");assert.equal(image.alt,"BASE C.A.M.P.");}
 }
 assert.equal(loadingLogo.src,"./base-camp-simple.png");assert.equal(controller.canLeave(),true);
 assert.doesNotMatch(logo,/client\.|\.rpc\(/);
 // Keep existing database migration and account data intact; retired values are ignored.
 assert.match(migration,/profile_id uuid not null/);
 assert.match(migration,/grant execute on function public\.save_toolbox_personal_logo_preference/);
});

test("Retired color scheme is not offered and existing selections fall back without deleting data",async()=>{
 const script=fs.readFileSync("docs/personal-themes-v1.js","utf8"),css=fs.readFileSync("docs/personal-themes-v2.css","utf8");
 assert.doesNotMatch(html,/data-theme-choice="campfire"/);
 assert.doesNotMatch(css,/data-basecamp-theme="campfire"/);
 const window={},attrs=new Map(),controls=new Map();
 const document={documentElement:{removeAttribute(k){attrs.delete(k)},setAttribute(k,v){attrs.set(k,v)}}};
 const el=id=>{if(!controls.has(id))controls.set(id,{hidden:false,querySelectorAll(){return []},addEventListener(){}});return controls.get(id)};
 const query={select(){return this},eq(){return this},async maybeSingle(){return {data:{theme:"campfire"},error:null}}};
 const client={from(){return query},rpc(){throw Error("Unexpected database write")}};
 vm.runInNewContext(script,{window,document});
 const controller=window.createBasecampPersonalTheme({client,el,message(){},getUnit:()=>"unit",getActor:()=>"actor",getGeneration:()=>1,canManage:()=>false});
 await controller.load();
 assert.equal(attrs.get("data-basecamp-theme"),"denim-linen");
 assert.equal(el("theme-save").disabled,true);
});
