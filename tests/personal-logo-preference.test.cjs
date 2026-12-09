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
