"use strict";
// Standalone experiment. No app integration, storage, external dependencies or network fetching.
window.renderGoogleExport = async function (file, frame) {
 const limit=10*1024*1024, expanded=20*1024*1024;
 if(file.size>limit)throw Error("Archive too large");
 const b=new Uint8Array(await file.arrayBuffer()),v=new DataView(b.buffer);
 const check=(o,n)=>{if(o<0||n<0||o+n>b.length)throw Error("Invalid archive")};
 const u16=o=>{check(o,2);return v.getUint16(o,true)},u32=o=>{check(o,4);return v.getUint32(o,true)};
 const decode=b=>new TextDecoder("utf-8",{fatal:true}).decode(b);
 let end=-1;
 for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--)if(u32(i)===0x06054b50&&i+22+u16(i+20)===b.length){end=i;break}
 if(end<0||u16(end+4)||u16(end+6)||u16(end+8)!==u16(end+10))throw Error("Unsupported archive");
 const count=u16(end+10),start=u32(end+16);
 if(count>256||start+u32(end+12)!==end)throw Error("Invalid directory");
 const entries=new Map();let at=start,total=0;
 for(let i=0;i<count;i++){
  check(at,46);if(u32(at)!==0x02014b50)throw Error("Invalid entry");
  const flags=u16(at+8),method=u16(at+10),compressed=u32(at+20),size=u32(at+24),n=u16(at+28),extra=u16(at+30),comment=u16(at+32),o=u32(at+42);
  check(at+46,n+extra+comment);const name=decode(b.subarray(at+46,at+46+n));
  at+=46+n+extra+comment;total+=size;
  if(at>end||total>expanded||!name||name.startsWith("/")||/[\\:\x00-\x1f]/.test(name)||name.split("/").some(x=>x===".."||x===".")||entries.has(name)||flags&1||![0,8].includes(method))throw Error("Unsafe archive");
  check(o,30);if(u32(o)!==0x04034b50||u16(o+8)!==method||u16(o+6)&1)throw Error("Invalid local entry");
  const nn=u16(o+26),offset=o+30+nn+u16(o+28);
  check(o+30,nn);if(decode(b.subarray(o+30,o+30+nn))!==name||offset+compressed>start)throw Error("Invalid archive data");
  entries.set(name,{method,size,compressed,offset});
 }
 if(at!==end)throw Error("Invalid directory size");
 async function unpack(entry){
  const bytes=b.subarray(entry.offset,entry.offset+entry.compressed);
  if(entry.method===0){if(bytes.length!==entry.size)throw Error("Invalid size");return bytes}
  const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const result=new Uint8Array(entry.size);let pos=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;if(pos+value.length>result.length){await reader.cancel();throw Error("Expansion limit")}result.set(value,pos);pos+=value.length}}finally{reader.releaseLock()}
  if(pos!==result.length)throw Error("Invalid size");return result;
 }
 const html=[...entries.keys()].filter(n=>/\.html?$/i.test(n));
 if(html.length!==1||entries.get(html[0]).size>2*1024*1024)throw Error("Expected one HTML document");
 const source=document.createElement("template");source.innerHTML=decode(await unpack(entries.get(html[0])));
 const images=new Map();
 const directory=html[0].slice(0,html[0].lastIndexOf("/")+1);
 for(const [name,entry] of entries){
  if(!/\.(png|jpe?g|gif|webp)$/i.test(name)||entry.size>5*1024*1024)continue;
  const data=await unpack(entry);
  const ascii=(i,n)=>String.fromCharCode(...data.subarray(i,i+n));
  const mime=data[0]===137&&ascii(1,3)==="PNG"?"image/png":data[0]===255&&data[1]===216?"image/jpeg":ascii(0,3)==="GIF"?"image/gif":ascii(0,4)==="RIFF"&&ascii(8,4)==="WEBP"?"image/webp":null;
  if(!mime)continue;
  let encoded="";for(let i=0;i<data.length;i+=8192)encoded+=String.fromCharCode(...data.subarray(i,i+8192));
  images.set(name,"data:"+mime+";base64,"+btoa(encoded));
 }
 const props=new Set("color background-color font-family font-size font-weight font-style text-decoration text-align vertical-align line-height padding padding-top padding-bottom padding-left padding-right margin-top margin-bottom border border-width border-style border-color border-top border-bottom border-left border-right border-collapse list-style-type".split(" "));
 function copyStyle(style,target){
  for(const prop of props){const val=style.getPropertyValue(prop);if(val&&val.length<160&&(!/[\\()]/.test(val)||/^rgba?\([\d., %]+\)$/.test(val))&&!/(url|expression|var|import)/i.test(val))target.style.setProperty(prop,val)}
 }
 const rules=[];
 for(const style of source.content.querySelectorAll("style")){
  const sheet=new CSSStyleSheet();sheet.replaceSync(style.textContent);
  for(const rule of sheet.cssRules)if(rule.type===CSSRule.STYLE_RULE&&/^(?:[a-z]+)?(?:\.[a-zA-Z0-9_-]+)?$/.test(rule.selectorText))rules.push(rule);
 }
 const tags=new Set("p div span h1 h2 h3 h4 h5 h6 strong b em i u s strike sub sup ul ol li table thead tbody tfoot tr td th caption blockquote pre code hr br img a".split(" "));
 const skip=new Set("script style iframe object embed svg math form input button link meta base template noscript video audio source".split(" "));
 const out=document.createElement("article");let nodes=0;
 async function walk(node,parent,depth=0){
  if(++nodes>40000||depth>80)throw Error("Document complexity limit");
  if(node.nodeType===3){parent.append(document.createTextNode(node.textContent));return}
  if(node.nodeType!==1||node.namespaceURI!=="http://www.w3.org/1999/xhtml"||skip.has(node.localName))return;
  if(!tags.has(node.localName)){for(const child of node.childNodes)await walk(child,parent,depth+1);return}
  const el=document.createElement(node.localName==="a"?"span":node.localName);
  for(const rule of rules)if(node.matches(rule.selectorText))copyStyle(rule.style,el);
  copyStyle(node.style,el);
  if(node.localName==="img"){
   let name;try{name=decodeURIComponent(node.getAttribute("src")||"").replace(/^\.\//,"")}catch{return}
   const img=images.get(directory+name);if(!img)return;
   el.src=img;el.alt=node.getAttribute("alt")||"Document image";
   const width=Number(node.getAttribute("width"));if(width>0&&width<=2000)el.width=width;
  }
  for(const key of ["colspan","rowspan"])if(["td","th"].includes(node.localName)){const n=Number(node.getAttribute(key));if(Number.isInteger(n)&&n>0&&n<=50)el.setAttribute(key,String(n))}
  parent.append(el);for(const child of node.childNodes)await walk(child,el,depth+1);
 }
 for(const child of source.content.childNodes)await walk(child,out);
 frame.setAttribute("sandbox","");
 frame.setAttribute("referrerpolicy","no-referrer");
 frame.srcdoc='<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><style> *{box-sizing:border-box;overflow-wrap:anywhere}body{margin:0;padding:16px;color:#222;background:white;font:16px/1.5 Arial,sans-serif}article{max-width:850px;margin:auto}img{max-width:100%;height:auto}table{max-width:100%;width:100%;table-layout:fixed;border-collapse:collapse}td,th{padding:4px;border:1px solid #bbb}pre{white-space:pre-wrap}</style>'+out.outerHTML;
};
