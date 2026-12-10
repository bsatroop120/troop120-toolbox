const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const html=fs.readFileSync("docs/index.html","utf8"),js=fs.readFileSync("docs/"+activeAsset("troop-branding","js"),"utf8");
test("Unit display name has a separate administrator form and versioned save",()=>{
 assert.ok(html.includes("./"+activeAsset("troop-branding","js"))&&html.includes('id="unit-display-name-form"')&&html.includes('id="unit-display-name-save"')&&html.includes('maxlength="4"')&&html.includes('id="unit-type"')&&html.includes('inputmode="numeric"'));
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


test("Structured name supports all four official types and numeric input",()=>{
 const start=js.indexOf("  const validName="),end=js.indexOf("  let publicName=",start);
 const scope={};vm.runInNewContext(js.slice(start,end)+"\nthis.compose=composeUnitName;this.split=splitUnitName;",scope);
 for(const [type,num] of [["Troop","120"],["Pack","162"],["Crew","0123"],["Ship","9999"]]){
  assert.ok(html.includes('value="'+type+'"'));assert.equal(scope.compose(type,num),type+" "+num);
  assert.equal(scope.split(type+" "+num).type,type);assert.equal(scope.split(type+" "+num).number,num);
 }
 for(const [type,num] of [["Venture","120"],["","120"],["Ship",""],["Ship","0000"],["Pack","12345"],["Troop","12a"],["Troop","-12"],["Troop","1e3"],["Troop","12.5"]])assert.equal(scope.compose(type,num),null);
 assert.equal(scope.split("Troop 456 – Keowee"),null);
});
function harness(initial,admin=true){
 const elements=new Map(),calls=[],brand={dataset:{unitBrandText:"{unit} Basecamp"}},login={dataset:{unitBrandText:"{unit}"}},loading={dataset:{unitBrandText:"{unit}"}},doc={title:"",querySelectorAll:q=>q==="[data-unit-brand-text]"?[brand,login,loading]:[]};
 const el=id=>{if(!elements.has(id))elements.set(id,{value:"",hidden:false,disabled:false,textContent:"",events:{},addEventListener(n,f){this.events[n]=f;},setAttribute(){}});return elements.get(id)};
 let row=initial,allowed=admin;
 const client={async rpc(name,args){calls.push({name,args});if(name==="get_toolbox_unit_display_name")return {data:row};row={display_name:args.p_display_name,version:row.version+1};return {data:row};}};
 const window={confirm:()=>true};vm.runInNewContext(js,{window,document:doc});
 const api=window.createBasecampBranding({client,el,message:(id,value)=>{el(id).textContent=value},getUnit:()=>"unit",getAdminUnit:()=>allowed?"unit":null,getGeneration:()=>1});
 return {api,el,calls,doc,brand,login,loading,revoke:()=>{allowed=false}};
}
test("Troop 120 preloads; admin saves another type and reloads; public branding follows",async()=>{
 const h=harness({display_name:"Troop 120",version:2});await h.api.open();
 assert.equal(h.el("unit-type").value,"Troop");assert.equal(h.el("unit-display-name").value,"120");
 assert.equal(h.el("unit-display-name-save").disabled,true);
 h.el("unit-type").value="Ship";h.el("unit-type").events.change();
 h.el("unit-display-name").value="01a2";h.el("unit-display-name").events.input();
 assert.equal(h.el("unit-display-name").value,"012");assert.equal(h.el("unit-display-name-save").disabled,false);
 await h.el("unit-display-name-form").events.submit({preventDefault(){}});
 assert.equal(h.calls.at(-1).args.p_display_name,"Ship 012");assert.equal(h.calls.at(-1).args.p_expected_version,2);
 assert.equal(h.doc.title,"Ship 012 Basecamp");assert.equal(h.brand.textContent,"Ship 012 Basecamp");assert.equal(h.login.textContent,"Ship 012");assert.equal(h.loading.textContent,"Ship 012");assert.equal(h.el("banner-unit-type").textContent,"Ship");assert.equal(h.el("banner-unit-number").textContent,"012");
 await h.api.open(true);assert.equal(h.el("unit-type").value,"Ship");assert.equal(h.el("unit-display-name").value,"012");assert.equal(h.el("unit-display-name-save").disabled,true);
});
test("Legacy public names are preserved and nonadmins cannot save",async()=>{
 const legacy="Troop 456 – Keowee",h=harness({display_name:legacy,version:1});await h.api.open();
 assert.equal(h.doc.title,legacy+" Basecamp");assert.equal(h.login.textContent,legacy);assert.equal(h.loading.textContent,legacy);assert.equal(h.el("unit-type").value,"");assert.equal(h.el("unit-display-name").value,"");assert.equal(h.el("unit-display-name-save").disabled,true);
 h.el("unit-type").value="Pack";h.el("unit-display-name").value="162";h.el("unit-display-name").events.input();h.revoke();
 await h.el("unit-display-name-form").events.submit({preventDefault(){}});assert.equal(h.calls.length,1);
 const guest=harness({display_name:"Crew 101",version:1},false);await guest.api.refreshPublic();await guest.api.open();
 assert.equal(guest.doc.title,"Crew 101 Basecamp");assert.equal(guest.el("unit-type").disabled,true);assert.equal(guest.el("unit-display-name").disabled,true);assert.equal(guest.calls.length,1);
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
