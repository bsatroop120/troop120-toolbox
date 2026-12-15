"use strict";
const assert=require("node:assert/strict");
const test=require("node:test");
const fs=require("node:fs");
const vm=require("node:vm");
const context={window:{}};
vm.runInNewContext(fs.readFileSync(require.resolve("../docs/administration-layout-v1.js"),"utf8"),context);
const {locationOf,onSurface,fits,visibleGroups}=context.window.BasecampNavigationPlacement;
const plain=value=>JSON.parse(JSON.stringify(value));
test("legacy placements remain page only and every combination has predictable effective surfaces",()=>{
  assert.equal(locationOf({}),"page");
  for(const section of ["page","nav","both"])for(const button of ["page","nav","both"]){
    const s={display:section},b={display:button};
    assert.equal(fits(s,b),section==="both"||section===button);
    for(const surface of ["page","nav"]){
      const item={sections:[{...s,id:"s",buttons:[{...b,id:"b"}]}]};
      assert.equal(visibleGroups(item,surface).length,Number(onSurface(s,surface)&&onSurface(b,surface)));
    }
  }
});
test("hidden, unavailable, and role-limited destinations cannot leave empty navigation groups",()=>{
  const item={roles:["everyone"],sections:[
    {display:"both",id:"one",buttons:[{display:"both",id:"a",roles:["scout"]},{display:"nav",id:"b",roles:["everyone"],hidden:true},{display:"nav",id:"c",roles:["everyone"]}]},
    {display:"nav",id:"two",hidden:true,buttons:[{display:"nav",id:"d"}]}
  ]};
  assert.deepEqual(plain(visibleGroups(item,"nav","scout",b=>b.id!=="c").map(g=>g.buttons.map(b=>b.id))),[["a"]]);
  assert.equal(visibleGroups(item,"nav","parent",b=>b.id!=="c").length,0);
  assert.equal(visibleGroups({...item,hidden:true},"nav").length,0);
});
