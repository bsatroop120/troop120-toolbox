const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const html=fs.readFileSync("docs/index.html","utf8"),js=fs.readFileSync("docs/"+activeAsset("troop-branding","js"),"utf8");
test("Unit display name has a separate administrator form and versioned save",()=>{
 assert.ok(html.includes("./"+activeAsset("troop-branding","js"))&&html.includes('id="unit-display-name-form"')&&html.includes('id="unit-display-name-save"')&&html.includes('maxlength="4"')&&!html.includes('id="unit-type"')&&html.includes('class="troop-number-input"')&&html.includes("Save Troop Number")&&html.includes('inputmode="numeric"'));
 assert.ok(js.includes('client.rpc("get_toolbox_unit_display_name")')&&js.includes('client.rpc("save_toolbox_unit_display_name"'));
 assert.ok(js.includes("p_expected_version:version,p_display_name:value")&&js.includes("nameDirty()")&&js.includes("nameBusy"));
 assert.ok(js.includes("nameEditable=()=>authorized()"));
 assert.ok(!js.includes('target.innerHTML'));
});
test("Unit display name validation permits normal labels and rejects empty, control and oversized values",()=>{
 const start=js.indexOf("  const validName="),end=js.indexOf("  let publicName=",start);
 assert.ok(start>=0&&end>start);
 const scope={};vm.runInNewContext(js.slice(start,end)+"\nthis.valid=validName;this.row=validNameRow;this.compose=composeUnitName;this.split=splitUnitName;",scope);
 for(const value of ["Troop 120","Pack 162","Troop 456 – Keowee","  Troop 120  "])assert.equal(scope.valid(value),true);
 for(const value of ["","  ",null,"Bad\nName","X".repeat(61)])assert.equal(scope.valid(value),false);
 assert.ok(scope.row({display_name:"Troop 120",version:0}));assert.equal(scope.row({display_name:" Troop 120 ",version:1}),false);
});


test("Structured name is troop-only and requires a positive 1–4 digit number",()=>{
 const start=js.indexOf("  const validName="),end=js.indexOf("  let publicName=",start);
 const scope={};vm.runInNewContext(js.slice(start,end)+"\nthis.compose=composeUnitName;this.split=splitUnitName;",scope);
 for(const num of ["120","0123","9999","1"]){
  assert.equal(scope.compose(num),"Troop "+num);
  assert.equal(scope.split("Troop "+num).type,"Troop");assert.equal(scope.split("Troop "+num).number,num);
 }
 for(const num of ["","0000","12345","12a","-12","1e3","12.5","Ship 120",null])assert.equal(scope.compose(num),null);
 for(const name of ["Pack 162","Crew 0123","Ship 9999","Troop 456 – Keowee","Troop 0000"])assert.equal(scope.split(name),null);
});
function harness(initial,admin=true){
 const elements=new Map(),calls=[],brand={dataset:{unitBrandText:"{unit} Basecamp"}},login={dataset:{unitBrandText:"{unit}"}},loading={dataset:{unitBrandText:"{unit}"}},dashboard={dataset:{unitBrandText:"{unit} BASE C.A.M.P."}},eagles={dataset:{unitBrandText:"{unit} Eagle Scouts"}},footer={dataset:{unitBrandText:"{unit} BASE C.A.M.P. · Beta"}},doc={title:"",querySelectorAll:q=>q==="[data-unit-brand-text]"?[brand,login,loading,dashboard,eagles,footer]:[]};
 const el=id=>{if(!elements.has(id))elements.set(id,{value:"",hidden:false,disabled:false,textContent:"",events:{},addEventListener(n,f){this.events[n]=f;},setAttribute(){}});return elements.get(id)};
 let row=initial,allowed=admin;
 const client={async rpc(name,args){calls.push({name,args});if(name==="get_toolbox_unit_display_name")return {data:row};row={display_name:args.p_display_name,version:row.version+1};return {data:row};}};
 const window={confirm:()=>true};vm.runInNewContext(js,{window,document:doc});
 const api=window.createBasecampBranding({client,el,message:(id,value)=>{el(id).textContent=value},getUnit:()=>"unit",getAdminUnit:()=>allowed?"unit":null,getGeneration:()=>1});
 return {api,el,calls,doc,brand,login,loading,dashboard,eagles,footer,revoke:()=>{allowed=false}};
}
test("Troop 120 preloads; admin saves another troop number and reloads; public branding follows",async()=>{
 const h=harness({display_name:"Troop 120",version:2});await h.api.open();
 assert.equal(h.el("unit-display-name").value,"120");
 assert.equal(h.el("unit-display-name-save").disabled,true);
 h.el("unit-display-name").value="01a2";h.el("unit-display-name").events.input();
 assert.equal(h.el("unit-display-name").value,"012");assert.equal(h.el("unit-display-name-save").disabled,false);
 await h.el("unit-display-name-form").events.submit({preventDefault(){}});
 assert.equal(h.calls.at(-1).args.p_display_name,"Troop 012");assert.equal(h.calls.at(-1).args.p_expected_version,2);
 assert.equal(h.doc.title,"Troop 012 Basecamp");assert.equal(h.brand.textContent,"Troop 012 Basecamp");assert.equal(h.login.textContent,"Troop 012");assert.equal(h.loading.textContent,"Troop 012");assert.equal(h.dashboard.textContent,"Troop 012 BASE C.A.M.P.");assert.equal(h.eagles.textContent,"Troop 012 Eagle Scouts");assert.equal(h.footer.textContent,"Troop 012 BASE C.A.M.P. · Beta");assert.equal(h.el("banner-unit-type").textContent,"Troop");assert.equal(h.el("banner-unit-number").textContent,"012");
 await h.api.open(true);assert.equal(h.el("unit-display-name").value,"012");assert.equal(h.el("unit-display-name-save").disabled,true);
});
test("Legacy public names display only Troop and number; nonadmins cannot save",async()=>{
 const legacy="Troop 456 – Keowee",h=harness({display_name:legacy,version:1});await h.api.open();
 assert.equal(h.doc.title,"Troop 456 Basecamp");assert.equal(h.login.textContent,"Troop 456");assert.equal(h.loading.textContent,"Troop 456");assert.equal(h.el("unit-display-name").value,"456");assert.equal(h.el("unit-display-name-save").disabled,false);
 h.el("unit-display-name").value="162";h.el("unit-display-name").events.input();h.revoke();
 await h.el("unit-display-name-form").events.submit({preventDefault(){}});assert.equal(h.calls.length,1);
 const guest=harness({display_name:"Crew 101",version:1},false);await guest.api.refreshPublic();await guest.api.open();
 assert.equal(guest.doc.title,"Troop 101 Basecamp");assert.equal(guest.el("unit-display-name").disabled,true);assert.equal(guest.calls.length,1);
 const other=harness({display_name:"Unrecognized label",version:1},false);await other.api.refreshPublic();assert.equal(other.doc.title,"Troop 120 Basecamp");assert.equal(other.calls.length,1);
});

test("Beta footer uses the current BASE C.A.M.P. brand and configurable unit name",()=>{
 const markup=require("node:fs").readFileSync("docs/index.html","utf8");
 assert.ok(markup.includes('<footer data-unit-brand-text="{unit} BASE C.A.M.P. · Beta">Troop 120 BASE C.A.M.P. &middot; Beta</footer>'));
 assert.ok(markup.includes('BASE C.A.M.P. is available to individually approved troop members during Beta.'));
});


test("The active site uses the restored BASE C.A.M.P. brand",()=>{
 const markup=require("node:fs").readFileSync("docs/index.html","utf8");
 assert.match(markup,/<h2 id="dashboard-title"[^>]*>Troop 120 BASE C\.A\.M\.P\.<\/h2>/);
 assert.match(markup,/aria-label="Loading BASE C\.A\.M\.P\."/);
 assert.doesNotMatch(markup,/campfire/i);
 assert.doesNotMatch(markup,/data-logo-choice=/);
 assert.match(markup,/class="basecamp-banner-logo" src="\.\/basecamp-header-logo-v1\.webp" alt="BASE C\.A\.M\.P\."/);
});


test("Member-facing current troop labels and generated print titles follow branding",()=>{
 for(const line of html.split("\n").filter(line=>line.includes("Troop 120"))){
  if(line.includes('<title>')||line.includes('id="brand-home"'))continue;
  assert.ok(line.includes("data-unit-brand-text"),"Hardcoded troop label: "+line.slice(0,180));
 }
 for(const family of ["packing-lists","meal-planning","annual-calendar"]){
  const source=fs.readFileSync("docs/"+activeAsset(family),"utf8");
  assert.ok(source.includes('document.title||"Troop 120 Basecamp"'),family+" must use the current public branding");
 }
});


test("Retired troop emblem and its upload UI are absent from active application assets",()=>{
 assert.doesNotMatch(html,/welcome-troop-logo|troop-logo-v1\.png|branding-upload/);
 assert.equal(fs.existsSync("docs/troop-logo-v1.png"),false);
 for(const family of ["welcome","troop-brand"]){
  const css=fs.readFileSync("docs/"+activeAsset(family,"css"),"utf8");
  assert.doesNotMatch(css,/welcome-troop-logo|branding-upload/);
 }
 assert.doesNotMatch(js,/welcome-troop-logo|get_toolbox_troop_logo|save_toolbox_troop_logo/);
 assert.match(html,/class="basecamp-banner-logo" src="\.\/basecamp-header-logo-v1\.webp"/);
});

test("The updated CAMP tagline is consistent across the live brand and release history",()=>{
 const tagline="Connect • Advancement • Manage • Plan";
 assert.ok(html.includes('class="basecamp-logo-wrap" tabindex="0" aria-label="'+tagline+'"'));
 assert.ok(html.includes('class="basecamp-logo-tooltip" aria-hidden="true">'+tagline+'</span>'));
 assert.ok(html.includes('<p class="login-brand-acronym">Connect <span>·</span> Advancement <span>·</span> Manage <span>·</span> Plan</p>'));
 const news=fs.readFileSync("docs/"+activeAsset("whats-new"),"utf8");
 assert.ok(news.includes(tagline));
 const old=/\bConnect\s*(?:[•·,|]|\s|<[^>]*>)+Advancement\s*(?:[•·,|]|\s|<[^>]*>)+(?:Management\s*(?:[•·,|]|\s|<[^>]*>)+Plan|Manage\s*(?:[•·,|]|\s|<[^>]*>)+Plane)\b/i;
 assert.doesNotMatch(html,old,"The active page still contains the old tagline");
 for(const asset of new Set(require("./active-assets.cjs").linkedAssets(html))){
  if(!/\.(?:js|css|svg|webmanifest)$/i.test(asset))continue;
  assert.doesNotMatch(fs.readFileSync("docs/"+asset,"utf8"),old,"Old tagline in "+asset);
 }
});
