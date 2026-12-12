"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {spawnSync}=require("node:child_process");
const {prepareMeritText}=require("../scripts/prepare-merit-text-batches.cjs");
function fixtures(){
 const badge={id:"fictional",edition:"fictional-2024",effective_from:"2024-01-01",requirements:[{id:"1",number:"1"},{id:"1.1",number:"1a"},{id:"1.2",number:"1b"}]};
 const historic={...badge,edition:"fictional-2022",effective_from:"2022-01-01"};
 const catalogs=[{schema:1,source_commit:"fixture",badges:[badge]},{schema:1,source_commit:"fixture",badges:[historic]}];
 const set={id:badge.edition,subject:"merit-badge:"+badge.id,effective_from:badge.effective_from,requirements:[{number:"1",text:"Fictional parent instruction.",children:[{number:"1a",text:"  Fictional example — preserve punctuation.\nSecond line.  "},{number:"1b",text:"Fictional alternate."}]}]};
 return {catalogs,set};
}
test("complete edition keeps exact wording and all nested IDs",()=>{
 const {catalogs,set}=fixtures();const r=prepareMeritText(catalogs,[set]);
 assert.deepEqual(r.rejected,[]);assert.deepEqual(r.missing,["fictional-2022"]);
 assert.deepEqual(r.ready,[{edition:set.id,rows:[{id:"1",number:"1",description:set.requirements[0].text},{id:"1.1",number:"1a",description:set.requirements[0].children[0].text},{id:"1.2",number:"1b",description:set.requirements[0].children[1].text}]}]);
});
test("missing children cannot be published as a complete edition",()=>{
 const {catalogs,set}=fixtures();set.requirements[0].children.pop();
 const r=prepareMeritText(catalogs,[set]);assert.equal(r.ready.length,0);assert.match(r.rejected[0].reason,/count or ID mismatch/);
});
test("requirement label mismatch is rejected",()=>{
 const {catalogs,set}=fixtures();set.requirements[0].children[0].number="2a";
 const r=prepareMeritText(catalogs,[set]);assert.equal(r.ready.length,0);assert.match(r.rejected[0].reason,/number mismatch/);
});
test("blank wording is rejected",()=>{
 const {catalogs,set}=fixtures();set.requirements[0].children[0].text=" ";
 const r=prepareMeritText(catalogs,[set]);assert.equal(r.ready.length,0);assert.match(r.rejected[0].reason,/Missing or unsupported text/);
});
test("wrong historical effective date is rejected",()=>{
 const {catalogs,set}=fixtures();set.id="fictional-2022";
 const r=prepareMeritText(catalogs,[set]);assert.equal(r.ready.length,0);assert.match(r.rejected[0].reason,/effective date mismatch/);
});
test("duplicate and path traversal edition IDs fail closed",()=>{
 const {catalogs,set}=fixtures();assert.throws(()=>prepareMeritText(catalogs,[set,set]),/Duplicate source edition/);
 assert.throws(()=>prepareMeritText(catalogs,[{...set,id:"../bad"}]),/Invalid source edition/);
});
test("CLI writes complete batches outside the repository, refuses overwrite and reports rejection",()=>{
 const {catalogs,set}=fixtures();
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),"fictional-merit-test-"));
 try{
  const repo=path.join(temp,"repo");fs.mkdirSync(path.join(repo,"scripts"),{recursive:true});fs.mkdirSync(path.join(repo,"docs"));
  const script=path.join(repo,"scripts","prepare-merit-text-batches.cjs");fs.copyFileSync(path.join(__dirname,"../scripts/prepare-merit-text-batches.cjs"),script);
  fs.writeFileSync(path.join(repo,"docs","merit-badge-catalog-v1.json"),JSON.stringify(catalogs[0]));
  fs.writeFileSync(path.join(repo,"docs","merit-badge-history-v1.json"),JSON.stringify(catalogs[1]));
  const input=path.join(temp,"source.json");fs.writeFileSync(input,JSON.stringify([set]));
  const output=path.join(temp,"output");const run=dest=>spawnSync(process.execPath,[script,input,dest],{encoding:"utf8"});
  const first=run(output);assert.equal(first.status,0,first.stderr);
  const file=path.join(output,set.id+".json");const saved=fs.readFileSync(file,"utf8");assert.equal(JSON.parse(saved)[1].description,set.requirements[0].children[0].text);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(output,"report.json"),"utf8")).ready,[set.id]);
  if(process.platform!=="win32"){assert.equal(fs.statSync(output).mode&0o777,0o700);assert.equal(fs.statSync(file).mode&0o777,0o600);}
  assert.notEqual(run(output).status,0);assert.equal(fs.readFileSync(file,"utf8"),saved);
  const internal=run(path.join(repo,"output"));assert.notEqual(internal.status,0);assert.match(internal.stderr,/outside the repository/);
  set.requirements[0].children.pop();fs.writeFileSync(input,JSON.stringify([set]));
  const rejected=path.join(temp,"rejected");assert.equal(run(rejected).status,2);assert.equal(fs.existsSync(path.join(rejected,set.id+".json")),false);
  assert.equal(JSON.parse(fs.readFileSync(path.join(rejected,"report.json"),"utf8")).rejected.length,1);
 }finally{fs.rmSync(temp,{recursive:true,force:true});}
});
