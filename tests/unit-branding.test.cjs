const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const html=fs.readFileSync("docs/index.html","utf8"),js=fs.readFileSync("docs/"+activeAsset("troop-branding","js"),"utf8");
test("Unit display name has a separate administrator form and versioned save",()=>{
 assert.ok(html.includes("./"+activeAsset("troop-branding","js"))&&html.includes('id="unit-display-name-form"')&&html.includes('id="unit-display-name-save"')&&html.includes('maxlength="60"'));
 assert.ok(js.includes('client.rpc("get_toolbox_unit_display_name")')&&js.includes('client.rpc("save_toolbox_unit_display_name"'));
 assert.ok(js.includes("p_expected_version:version,p_display_name:value")&&js.includes("nameDirty()")&&js.includes("nameBusy"));
 assert.ok(js.includes("nameEditable=()=>authorized()")&&js.includes('target.textContent=target.dataset.unitBrandText.replace("{unit}",()=>publicName)'));
 assert.ok(!js.includes('target.innerHTML'));
});
test("Unit display name validation permits normal labels and rejects empty, control and oversized values",()=>{
 const start=js.indexOf("  const validName="),end=js.indexOf("  let publicName=",start);
 assert.ok(start>=0&&end>start);
 const scope={};vm.runInNewContext(js.slice(start,end)+"\nthis.valid=validName;this.row=validNameRow;",scope);
 for(const value of ["Troop 120","Pack 162","Troop 456 – Keowee","  Troop 120  "])assert.equal(scope.valid(value),true);
 for(const value of ["","  ",null,"Bad\nName","X".repeat(61)])assert.equal(scope.valid(value),false);
 assert.ok(scope.row({display_name:"Troop 120",version:0}));assert.equal(scope.row({display_name:" Troop 120 ",version:1}),false);
});

