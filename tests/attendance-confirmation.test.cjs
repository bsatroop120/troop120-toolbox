const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const ctx={window:{}};vm.runInNewContext(fs.readFileSync("docs/"+activeAsset("attendance","js"),"utf8"),ctx);
const state=ctx.window.BasecampAttendanceRules.saveState;
test("New attendance can be saved, even before changing any roster values",()=>{
 const result=state({busy:false,editing:true,recorded:false,dirty:false});assert.equal(result.label,"Save Attendance");assert.equal(result.disabled,false);assert.equal(result.recorded,false);
});
test("Saving is disabled until acknowledged; a confirmed unchanged record displays success",()=>{
 const saving=state({busy:true,editing:true,recorded:false,dirty:true});assert.equal(saving.label,"Saving Attendance…");assert.equal(saving.disabled,true);assert.equal(saving.recorded,false);
 const saved=state({busy:false,editing:true,recorded:true,dirty:false});assert.equal(saved.label,"Attendance Recorded");assert.equal(saved.disabled,true);assert.equal(saved.recorded,true);
});
test("Edits to an existing sheet restore the save button; reverting restores confirmation",()=>{
 const edited=state({busy:false,editing:true,recorded:true,dirty:true});assert.equal(edited.label,"Save Attendance");assert.equal(edited.disabled,false);assert.equal(edited.recorded,false);
 assert.equal(state({busy:false,editing:true,recorded:true,dirty:false}).recorded,true);
});
test("Attendance confirmation is wired to the existing save and edit lifecycle",()=>{
 const js=fs.readFileSync("docs/"+activeAsset("attendance","js"),"utf8"),h=fs.readFileSync("docs/index.html","utf8"),css=fs.readFileSync("docs/"+activeAsset("attendance","css"),"utf8");
 assert.ok(js.includes('showEditor(data,data.roster);status("Attendance recorded successfully.")'));assert.ok(js.includes("record?.id&&!dirty()"));assert.ok(js.includes('form.addEventListener("input",syncSaveButton)'));assert.ok(js.includes('form.addEventListener("change",syncSaveButton)'));assert.ok(h.includes("./"+activeAsset("attendance","js")));assert.ok(css.includes('data-recorded="true"'));
});
