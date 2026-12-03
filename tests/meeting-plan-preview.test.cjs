const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test");
const assert=require("node:assert/strict");
const vm=require("node:vm");
const fs=require("node:fs");
const {deflateRawSync}=require("node:zlib");
const env={window:{},Blob,DataView,Uint8Array,TextDecoder,DecompressionStream};
vm.runInNewContext(fs.readFileSync("docs/"+activeAsset("meeting-plan-preview","js"),"utf8"),env);
const read=env.window.basecampReadWordXml;
function zip(xml,method=8,filename="word/document.xml",declaredSize){
 const name=Buffer.from(filename),raw=Buffer.from(xml),payload=method===8?deflateRawSync(raw):raw;
 const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);local.writeUInt16LE(method,8);local.writeUInt32LE(payload.length,18);local.writeUInt32LE(raw.length,22);local.writeUInt16LE(name.length,26);
 const directory=Buffer.alloc(46);directory.writeUInt32LE(0x02014b50);directory.writeUInt16LE(20,6);directory.writeUInt16LE(method,10);directory.writeUInt32LE(payload.length,20);directory.writeUInt32LE(declaredSize??raw.length,24);directory.writeUInt16LE(name.length,28);
 const start=local.length+name.length+payload.length,end=Buffer.alloc(22);
 end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(directory.length+name.length,12);end.writeUInt32LE(start,16);
 return new Blob([local,name,payload,directory,name,end]);
}
test("reads ordinary stored and deflated Word XML",async()=>{const xml="<w:document>fictional meeting plan</w:document>";assert.equal(await read(zip(xml)),xml);assert.equal(await read(zip(xml,0)),xml);});
test("rejects missing document and corrupt archives",async()=>{await assert.rejects(read(zip("x",0,"other.xml")));await assert.rejects(read(new Blob(["not an archive"])));});
test("rejects entity declarations and oversized output",async()=>{await assert.rejects(read(zip("<!DOCTYPE foo><foo/>")));await assert.rejects(read(zip("x",8,"word/document.xml",9*1024*1024)));await assert.rejects(read(zip("some content",8,"word/document.xml",1)));});
