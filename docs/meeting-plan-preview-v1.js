"use strict";
// Render only safe text, paragraphs and tables from the Word main document.
// No external relationships, images, macros, HTML, URLs or embedded objects are loaded.
(function(){
 const NS="http://schemas.openxmlformats.org/wordprocessingml/2006/main";
 const STRICT="http://purl.oclc.org/ooxml/wordprocessingml/main";
 const limit=8*1024*1024;
 function bounds(data,offset,length){if(!Number.isSafeInteger(offset)||!Number.isSafeInteger(length)||offset<0||length<0||offset+length>data.byteLength)throw Error("Invalid Word archive.");}
 async function mainXml(file){
  const data=new Uint8Array(await file.arrayBuffer()),view=new DataView(data.buffer);
  const u16=o=>{bounds(data,o,2);return view.getUint16(o,true);},u32=o=>{bounds(data,o,4);return view.getUint32(o,true);};
  let end=-1;
  for(let i=data.length-22;i>=Math.max(0,data.length-65557);i--)if(u32(i)===0x06054b50&&i+22+u16(i+20)===data.length){end=i;break;}
  if(end<0||u16(end+4)!==0||u16(end+6)!==0||u16(end+8)!==u16(end+10))throw Error("Unsupported Word archive.");
  const count=u16(end+10),start=u32(end+16),size=u32(end+12);
  if(count>4096||start+size>end)throw Error("Invalid Word archive.");
  let at=start,entry=null;
  for(let i=0;i<count;i++){
   bounds(data,at,46);if(u32(at)!==0x02014b50)throw Error("Invalid archive directory.");
   const n=u16(at+28),extra=u16(at+30),comment=u16(at+32);
   bounds(data,at+46,n+extra+comment);
   const name=new TextDecoder().decode(data.subarray(at+46,at+46+n));
   if(name==="word/document.xml"){
    if(entry)throw Error("Duplicate main document.");
    entry={flags:u16(at+8),method:u16(at+10),compressed:u32(at+20),uncompressed:u32(at+24),offset:u32(at+42)};
   }
   at+=46+n+extra+comment;if(at>start+size)throw Error("Invalid archive directory.");
  }
  if(!entry||entry.flags&1||entry.uncompressed>limit||entry.compressed>limit||![0,8].includes(entry.method))throw Error("Unsupported Word document.");
  const o=entry.offset;bounds(data,o,30);
  if(u32(o)!==0x04034b50||u16(o+8)!==entry.method||u16(o+6)&1)throw Error("Invalid local header.");
  const nameLength=u16(o+26),extraLength=u16(o+28);bounds(data,o+30,nameLength+extraLength);
  if(new TextDecoder().decode(data.subarray(o+30,o+30+nameLength))!=="word/document.xml")throw Error("Invalid main document.");
  const begin=o+30+nameLength+extraLength;bounds(data,begin,entry.compressed);
  if(begin+entry.compressed>start)throw Error("Invalid archive data.");
  const compressed=data.subarray(begin,begin+entry.compressed);
  let result;
  if(entry.method===0)result=compressed;
  else{
   const stream=new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
   const reader=stream.getReader(),chunks=[];let total=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;
    if(total>limit||total>entry.uncompressed){await reader.cancel();throw Error("Word preview exceeds size limit.");}chunks.push(value);}
   }finally{reader.releaseLock();}
   result=new Uint8Array(total);let offset=0;for(const part of chunks){result.set(part,offset);offset+=part.length;}
  }
  if(result.length!==entry.uncompressed)throw Error("Invalid document size.");
  const xml=new TextDecoder("utf-8",{fatal:true}).decode(result);
  if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error("Unsupported XML.");
  return xml;
 }
 function w(el,name){return el?.nodeType===1&&(el.namespaceURI===NS||el.namespaceURI===STRICT)&&el.localName===name;}
 function children(el,name){return [...el.children].filter(n=>w(n,name));}
 function child(el,name){return children(el,name)[0];}
 function val(el){return el?.getAttributeNS(NS,"val")||el?.getAttributeNS(STRICT,"val")||"";}
 function paragraph(el){
  const style=val(child(child(el,"pPr")||el,"pStyle"));
  const heading=style.match(/^Heading\s*([1-6])$/i);
  const out=document.createElement(heading?"h"+Math.min(6,Number(heading[1])+1):"p");
  if(child(child(el,"pPr")||el,"numPr"))out.classList.add("meeting-word-list-item");
  function run(node,parent,depth=0){
   if(depth>32)return;
   if(w(node,"t")){parent.append(document.createTextNode(node.textContent||""));return;}
   if(w(node,"tab")){parent.append(document.createTextNode("\t"));return;}
   if(w(node,"br")||w(node,"cr")){parent.append(document.createElement("br"));return;}
   if(w(node,"r")){
    const props=child(node,"rPr");let target=parent;
    for(const [tag,html] of [["b","strong"],["i","em"],["u","u"]]){
     const prop=props&&child(props,tag);if(prop&&!["0","false","off","none"].includes(val(prop))){const next=document.createElement(html);target.append(next);target=next;}
    }
    for(const item of node.children)if(!w(item,"rPr"))run(item,target,depth+1);return;
   }
   if(["hyperlink","sdt","sdtContent","smartTag","ins"].some(n=>w(node,n)))for(const item of node.children)run(item,parent,depth+1);
  }
  for(const item of el.children)run(item,out);
  if(!out.textContent.trim()&&!out.querySelector("br"))out.append(document.createElement("br"));
  return out;
 }
 function blocks(source,target,depth=0){
  if(depth>16)throw Error("Word document nesting limit exceeded.");
  for(const item of source.children){
   if(w(item,"p"))target.append(paragraph(item));
   else if(w(item,"tbl")){
    const wrap=document.createElement("div");wrap.className="meeting-word-table-wrap";
    const table=document.createElement("table"),body=document.createElement("tbody");table.append(body);
    for(const tr of children(item,"tr")){
     const row=document.createElement("tr");
     for(const tc of children(tr,"tc")){
      const cell=document.createElement("td"),span=Number(val(child(child(tc,"tcPr")||tc,"gridSpan")));
      if(Number.isInteger(span)&&span>1&&span<=32)cell.colSpan=span;
      blocks(tc,cell,depth+1);row.append(cell);
     }body.append(row);
    }wrap.append(table);target.append(wrap);
   }else if(w(item,"sdt")||w(item,"sdtContent")||w(item,"customXml"))blocks(item,target,depth+1);
  }
 }
 window.basecampWordPreview=async function(file){
  const xml=await mainXml(file),doc=new DOMParser().parseFromString(xml,"application/xml");
  if(doc.getElementsByTagName("parsererror").length||!w(doc.documentElement,"document"))throw Error("Invalid Word XML.");
  const body=child(doc.documentElement,"body");if(!body)throw Error("Word document body missing.");
  if(doc.getElementsByTagName("*").length>100000)throw Error("Word document too complex.");
  const fragment=document.createDocumentFragment();blocks(body,fragment);return fragment;
 };
 // Test the bounded ZIP reader without accessing real troop files.
 window.basecampReadWordXml=mainXml;
})();
