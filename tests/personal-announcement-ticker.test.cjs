const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const html=fs.readFileSync("docs/index.html","utf8"),settings=fs.readFileSync("docs/my-settings-v4.js","utf8"),dash=fs.readFileSync("docs/dashboard-v15.js","utf8");
test("Scrolling ticker setting saves only an authenticated user's preference and preserves the regular card",()=>{
 assert.ok(html.includes('id="ticker-preference-show" type="checkbox" role="switch" checked disabled'));
 assert.ok(settings.includes('client.from("toolbox_personal_announcement_ticker").select("show_ticker").eq("unit_id",unit).eq("profile_id",actor)'));
 assert.ok(settings.includes('client.rpc("save_toolbox_personal_announcement_ticker",{p_unit_id:unit,p_show_ticker:desired})'));
 assert.ok(settings.includes("tickerSaved=data?.show_ticker??true"));
 assert.ok(settings.includes("tickerSaved=desired;setTickerVisible(tickerSaved)"));
 assert.ok(settings.includes("tickerField.checked=tickerSaved"));
 assert.ok(dash.includes("const desktopTicker=()=>tickerAllowed&&"));
 assert.ok(dash.includes("latestAnnouncementRows=Array.isArray(rows)?rows:null;"));
 assert.ok(dash.includes('const list=el("dashboard-announcements");list.replaceChildren()'));
});
test("Disabling cancels the ticker; enabling restores current rows only on the visible dashboard",()=>{
 const start=dash.indexOf(" function setTickerVisible(show){"),end=dash.indexOf(" function reset(){",start);
 assert.ok(start>=0&&end>start);
 const calls=[],scope={tickerAllowed:true,latestAnnouncementRows:[{body:"Example"}],visible:()=>true,resetTicker:()=>calls.push("stop"),updateTicker:rows=>calls.push(rows[0].body)};
 vm.createContext(scope);vm.runInContext(dash.slice(start,end)+"\nthis.set=setTickerVisible;",scope);
 scope.set(false);assert.equal(scope.tickerAllowed,false);assert.deepEqual(calls,["stop"]);
 scope.set(false);assert.deepEqual(calls,["stop"]);
 scope.set(true);assert.equal(scope.tickerAllowed,true);assert.deepEqual(calls,["stop","Example"]);
 scope.set(false);scope.visible=()=>false;scope.set(true);assert.deepEqual(calls,["stop","Example","stop"]);
});

test("Announcement switch uses a fixed-size visual track separate from the accessible checkbox",()=>{
 const css=fs.readFileSync("docs/my-settings-v3.css","utf8");
 assert.ok(html.includes("./my-settings-v3.css"));
 assert.ok(html.includes('role="switch" checked disabled><span class="ticker-switch-track" aria-hidden="true">'));
 assert.match(css,/#ticker-preference-show\{[^}]*min-height:0[^}]*padding:0/);
 assert.match(css,/\.ticker-switch-track\{[^}]*width:42px;height:24px/);
 assert.ok(css.includes("#ticker-preference-show:checked + .ticker-switch-track::after"));
 assert.ok(css.includes("#ticker-preference-show:focus-visible + .ticker-switch-track"));
});
