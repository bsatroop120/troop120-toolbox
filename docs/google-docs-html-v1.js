"use strict";
// Inert Google export renderer. No external resources.
window.renderGoogleExport = async function (file, frame) {
 const limit=10*1024*1024, expanded=20*1024*1024;
 if(!file)throw Error("Choose an HTML export");
 if(file.size>limit)throw Error("Archive too large");
 const b=new Uint8Array(await file.arrayBuffer()),v=new DataView(b.buffer);
 const check=(o,n)=>{if(o<0||n<0||o+n>b.length)throw Error("Invalid archive")};
 const u16=o=>{check(o,2);return v.getUint16(o,true)},u32=o=>{check(o,4);return v.getUint32(o,true)};
 const decode=b=>new TextDecoder("utf-8",{fatal:true}).decode(b);
 async function unpack(entry){
  const bytes=b.subarray(entry.offset,entry.offset+entry.compressed);
  if(entry.method===0){if(bytes.length!==entry.size)throw Error("Invalid size");return bytes}
  const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const result=new Uint8Array(entry.size);let pos=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;if(pos+value.length>result.length){await reader.cancel();throw Error("Expansion limit")}result.set(value,pos);pos+=value.length}}finally{reader.releaseLock()}
  if(pos!==result.length)throw Error("Invalid size");return result;
 }
 const entries=new Map();let markup,directory="";
 if(/\.html?$/i.test(file.name)){
  if(b.length>2*1024*1024)throw Error("HTML too large");
  markup=decode(b);
 }else{
 let end=-1;
 for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--)if(u32(i)===0x06054b50&&i+22+u16(i+20)===b.length){end=i;break}
 if(end<0||u16(end+4)||u16(end+6)||u16(end+8)!==u16(end+10))throw Error("Unsupported archive");
 const count=u16(end+10),start=u32(end+16);
 if(count>256||start+u32(end+12)!==end)throw Error("Invalid directory");
 let at=start,total=0;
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
 const html=[...entries.keys()].filter(n=>/\.html?$/i.test(n));
 if(html.length!==1||entries.get(html[0]).size>2*1024*1024)throw Error("Expected one HTML document");
 markup=decode(await unpack(entries.get(html[0])));
 directory=html[0].slice(0,html[0].lastIndexOf("/")+1);
 }
 // Parse only into an inert template. Preserve the exported body attributes in
 // an inert div; HTML fragment parsing otherwise discards the body tag.
 const source=document.createElement("template");
 source.innerHTML=markup.replace(/<body(?=[\s>])/i,'<div data-doc-page-source=""').replace(/<\/body\s*>/i,"</div>");
 const images=new Map();
 for(const [name,entry] of entries){
  if(!/\.(png|jpe?g|gif|webp)$/i.test(name)||entry.size>5*1024*1024)continue;
  const data=await unpack(entry);
  const ascii=(i,n)=>String.fromCharCode(...data.subarray(i,i+n));
  const mime=data[0]===137&&ascii(1,3)==="PNG"?"image/png":data[0]===255&&data[1]===216?"image/jpeg":ascii(0,3)==="GIF"?"image/gif":ascii(0,4)==="RIFF"&&ascii(8,4)==="WEBP"?"image/webp":null;
  if(!mime)continue;
  let encoded="";for(let i=0;i<data.length;i+=8192)encoded+=String.fromCharCode(...data.subarray(i,i+8192));
  images.set(name,"data:"+mime+";base64,"+btoa(encoded));
 }
 // Only reserialize parsed, allowlisted declarations and selectors. Never
 // copy original CSS text, URLs, at-rules, custom properties, or active markup.
 const props=new Set("color background-color font-family font-size font-weight font-style text-decoration text-align vertical-align line-height padding-top padding-bottom padding-left padding-right margin-top margin-bottom margin-left margin-right border-top-width border-bottom-width border-left-width border-right-width border-top-style border-bottom-style border-left-style border-right-style border-top-color border-bottom-color border-left-color border-right-color border-collapse list-style-type list-style-position text-indent white-space max-width width height min-width".split(" "));
 const markerProps=new Set(["content","display","min-width","margin-left","margin-right","white-space","color","font-size","font-weight","font-family","vertical-align"]);
 const lengthProps=/^(?:margin-|padding-|border-.*-width|(?:min-|max-)?width$|height$|text-indent$|font-size$)/;
 function safeValue(prop,val,marker){
  if(!val||val.length>160||/[<>;{}]/.test(val))return "";
  if(prop==="content"){
   // A single quoted text marker, including CSS hex escapes used by Google.
   if(!marker||!/^"(?:[^"\\\x00-\x1f<>]|\\[0-9a-fA-F]{1,6}[ \t]?){1,40}"$/.test(val))return "";
   return val;
  }
  if(prop==="display")return marker&&val==="inline-block"?val:"";
  if(/[\\()]/.test(val)&&!/^rgba?\([\d., %]+\)$/.test(val))return "";
  if(/(?:url|expression|var|import)/i.test(val))return "";
  if(lengthProps.test(prop)){
   const match=val.match(/^(-?(?:\d+(?:\.\d+)?|\.\d+))(px|pt|in|cm|mm|em|rem|%)?$/);
   if(!match)return /^(?:auto|none|thin|medium|thick|normal)$/.test(val)?val:"";
   const n=Number(match[1]),unit=match[2]||"";
   const pixels=n*({pt:4/3,in:96,cm:96/2.54,mm:96/25.4,em:16,rem:16,"%":8,px:1,"":1}[unit]);
   if(Math.abs(pixels)>1600||prop==="font-size"&&(pixels<6||pixels>96))return "";
   // Retain desktop indents while allowing narrow screens to wrap naturally.
   if(!marker&&["margin-left","margin-right","text-indent"].includes(prop)&&pixels>24)return "min("+val+", 12vw)";
   if(!marker&&prop==="width"&&pixels>0)return "min("+val+", 100%)";
  }
  return val;
 }
 function cleanStyle(style,marker=false){
  const result=[];
  for(const prop of marker?markerProps:props){
   const val=safeValue(prop,style.getPropertyValue(prop),marker);
   if(val)result.push(prop+":"+val+(style.getPropertyPriority(prop)==="important"?"!important":""));
  }
  return result.join(";");
 }
 // Limited tag/class selectors, optional descendant/child relationships, and
 // only list-item :before/::before pseudo-elements. No arbitrary selectors.
 const simple="(?:[a-z][a-z0-9-]*(?:\\.[a-zA-Z0-9_-]+)*|(?:\\.[a-zA-Z0-9_-]+)+)";
 const selectorPattern=new RegExp("^"+simple+"(?: *(?:> | )"+simple+"){0,3}$");
 const rules=[];let ruleCount=0;
 for(const style of source.content.querySelectorAll("style")){
  const sheet=new CSSStyleSheet();sheet.replaceSync(style.textContent);
  for(const rule of sheet.cssRules){
   if(++ruleCount>4000)throw Error("CSS rule limit");
   if(rule.type!==CSSRule.STYLE_RULE)continue;
   for(const selector of rule.selectorText.split(",").map(x=>x.trim())){
    const marker=/:{1,2}before$/.test(selector);
    const base=selector.replace(/:{1,2}before$/,"");
    if(!selectorPattern.test(base)||marker&&!/(?:^|[ >])li(?:\.[a-zA-Z0-9_-]+)*$/.test(base))continue;
    const css=cleanStyle(rule.style,marker);
    if(css)rules.push(base.replace(/(^|[ >])body(?=\.|[ >]|$)/g,"$1article[data-doc-page]")+(marker?"::before":"")+"{"+css+"}");
   }
  }
 }
 const tags=new Set("p div span h1 h2 h3 h4 h5 h6 strong b em i u s strike sub sup ul ol li table thead tbody tfoot tr td th caption blockquote pre code hr br img a".split(" "));
 const skip=new Set("script style iframe object embed svg math form input button link meta base template noscript video audio source".split(" "));
 const out=document.createElement("article");out.setAttribute("data-doc-page","");
 const originalPage=source.content.querySelector("[data-doc-page-source]");
 function applySource(node,target){
  const classes=(node.getAttribute("class")||"").split(/\s+/).filter(c=>/^[a-zA-Z0-9_-]{1,100}$/.test(c)).slice(0,32);
  if(classes.length)target.className=classes.join(" ");
  const css=cleanStyle(node.style);if(css)target.setAttribute("style",css);
 }
 if(originalPage)applySource(originalPage,out);
 let nodes=0,imageBytes=0;
 async function walk(node,parent,depth=0){
  if(++nodes>40000||depth>80)throw Error("Document complexity limit");
  if(node.nodeType===3){parent.append(document.createTextNode(node.textContent));return}
  if(node.nodeType!==1||node.namespaceURI!=="http://www.w3.org/1999/xhtml"||skip.has(node.localName))return;
  if(!tags.has(node.localName)){for(const child of node.childNodes)await walk(child,parent,depth+1);return}
  const el=document.createElement(node.localName==="a"?"span":node.localName);
  applySource(node,el);
  if(node.localName==="ol"){
   const start=node.getAttribute("start");
   if(start&&/^-?\d{1,6}$/.test(start))el.start=Number(start);
   // Google counter rules are intentionally excluded. Restore browser numbering.
   el.style.setProperty("list-style-type","decimal","important");
  }
  if(node.localName==="img"){
   let name;try{name=decodeURIComponent(node.getAttribute("src")||"").replace(/^\.\//,"")}catch{return}
   const img=images.get(directory+name);if(!img){if(entries.has(directory+name))throw Error("Unsupported image");return}
   imageBytes+=img.length;
   if(imageBytes>expanded*4/3)throw Error("Repeated image limit");
   el.src=img;el.alt=node.getAttribute("alt")||"Document image";
   const width=Number(node.getAttribute("width"));if(width>0&&width<=2000)el.width=width;
  }
  for(const key of ["colspan","rowspan"])if(["td","th"].includes(node.localName)){const n=Number(node.getAttribute(key));if(Number.isInteger(n)&&n>0&&n<=50)el.setAttribute(key,String(n))}
  parent.append(el);for(const child of node.childNodes)await walk(child,el,depth+1);
 }
 for(const child of (originalPage||source.content).childNodes)await walk(child,out);
 if(!out.textContent.trim()&&!out.querySelector("img"))throw Error("Empty document");
 frame.setAttribute("sandbox","");
 frame.setAttribute("referrerpolicy","no-referrer");
 // srcdoc inherits the app CSP. Keep inline styles disabled and serialize only
 // allowlisted declarations into a local stylesheet, including element styles.
 let index=0;
 for(const el of [out,...out.querySelectorAll("[style]")]){
  const declarations=el.getAttribute("style");
  if(!declarations)continue;
  el.removeAttribute("style");
  el.id="doc-format-"+(++index);
  rules.push("#"+el.id+"{"+declarations+"}");
 }
 const css=' *{box-sizing:border-box;overflow-wrap:anywhere}body{margin:0;padding:16px;color:#222;background:white;font:16px/1.5 Arial,sans-serif}:where(article[data-doc-page]){box-sizing:content-box;max-width:850px;margin:auto}img{max-width:100%;height:auto}table{max-width:100%;width:100%;table-layout:fixed;border-collapse:collapse}td,th{padding:4px;border:1px solid #bbb}pre{white-space:pre-wrap}'+rules.join("")+'@media(max-width:900px){body{padding:8px}article[data-doc-page]{box-sizing:border-box!important;max-width:100%!important;padding-left:12px!important;padding-right:12px!important}img{max-width:100%!important;height:auto!important}table{max-width:100%!important}td,th{min-width:0!important}} ';
 frame.srcdoc='<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src data:; base-uri \'none\'; form-action \'none\'"><link rel="stylesheet" href="data:text/css;charset=utf-8,'+encodeURIComponent(css)+'">'+out.outerHTML;
};

// One controller per open document. Never cache bytes across viewer lifetimes.
window.mountGoogleDocument=function({frame,actions,status,title,valid,request,loadRenderer=()=>import("./mobile-pdf-renderer-v1.mjs?v=integrated-2")}){
 const controller=new AbortController(),pending=new Map(),buttons=[];
 let closed=false,revision=0,url,cleanup,host;
 const current=()=>!closed&&valid();
 function button(label,fn){
  const b=document.createElement("button");b.type="button";b.className="secondary google-doc-control";
  b.textContent=label;if(label==="Print"||label==="Download"){b.className+=" output-"+label.toLowerCase()+"-icon";b.title=label;b.setAttribute("aria-label",label);}b.addEventListener("click",fn);actions.append(b);buttons.push(b);return b;
 }
 function read(format){
  if(!current())throw Error();
  if(!pending.has(format)){
   const start=performance.now();
   const task=request(format,controller.signal).then(async blob=>{
    if(!current()||!(blob instanceof Blob)||!blob.size||blob.size>10485760)throw Error();
    const prefix=String.fromCharCode(...new Uint8Array(await blob.slice(0,5).arrayBuffer()));
    if(format==="pdf"?!prefix.startsWith("%PDF-"):!prefix.startsWith("PK\x03\x04"))throw Error();
    performance.measure("document-"+format+"-retrieval",{start});
    return blob;
   }).catch(e=>{pending.delete(format);throw e});
   pending.set(format,task);
  }
  return pending.get(format);
 }
 async function pdf(){
  const blob=await read("pdf");
  if(!current())throw Error();
  url??=URL.createObjectURL(blob);
  return blob;
 }
 function clear(){
  cleanup?.();cleanup=null;host?.remove();host=null;
  frame.hidden=true;frame.removeAttribute("srcdoc");frame.removeAttribute("src");frame.removeAttribute("sandbox");
 }
 async function show(format,fallback=false){
  if(!current())return;
  const ticket=++revision,live=()=>current()&&ticket===revision;
  clear();
  htmlButton.setAttribute("aria-pressed",String(format==="html"));
  pdfButton.setAttribute("aria-pressed",String(format==="pdf"));
  status.textContent=fallback?"Document view unavailable. Opening PDF…":"Loading document…";
  try{
   const blob=await (format==="html"?read(format):pdf());
   if(!live())return;
   const start=performance.now();
   if(format==="html"){
    const staging=document.createElement("iframe");
    await window.renderGoogleExport(blob,staging);
    if(!live())return;
    if(!staging.srcdoc)throw Error("Empty preview");
    frame.setAttribute("sandbox","");frame.referrerPolicy="no-referrer";
    frame.srcdoc=staging.srcdoc;frame.hidden=false;
   }else{
    try{
    const renderer=await loadRenderer();
    if(!live())return;
    host=document.createElement("div");host.className="integrated-pdf-pages";
    host.setAttribute("role","document");host.setAttribute("aria-label",title+" PDF pages");frame.after(host);
    cleanup=renderer.renderMobilePdf(host,blob,live);await cleanup.ready;
    }catch(error){
     if(!live())return;
     cleanup?.();cleanup=null;host?.remove();host=null;
     // Keep the original PDF available when the integrated renderer cannot load it.
     const showControls=document.documentElement?.getAttribute("data-basecamp-pdf-controls")==="true";
     frame.src=url+"#toolbar="+(showControls?"1":"0")+"&navpanes=0&view=FitH";frame.hidden=false;
     status.textContent="Integrated PDF preview unavailable. Showing original PDF.";
     return;
    }
   }
   if(live()){
    performance.measure("document-"+format+"-prepare",{start});
    status.textContent=fallback?"Document view unavailable. Showing PDF.":"Read-only preview.";
   }
  }catch(e){
   if(!live())return;
   if(format==="html"&&!e.denied)return show("pdf",true);
   clear();status.textContent="Document unavailable. Check access or try again.";
  }
 }
 async function output(print){
  if(!current())return;
  const tab=print?window.open("about:blank","_blank"):null;
  if(tab)tab.opener=null;
  try{
   await pdf();
   if(!current())throw Error();
   if(tab){tab.location.replace(url);return}
   if(print){status.textContent="Allow pop-ups to open the printable PDF.";return}
   const a=document.createElement("a");a.href=url;a.download=title+".pdf";a.click();
  }catch{tab?.close();if(current())status.textContent="Unable to retrieve the PDF."}
 }
 const htmlButton=button("Document View",()=>show("html")),pdfButton=button("PDF View",()=>show("pdf"));
 button("Print",()=>output(true));button("Download",()=>output(false));
 status.setAttribute("role","status");void show("pdf");
 return ()=>{closed=true;controller.abort();pending.clear();clear();buttons.forEach(b=>b.remove());if(url)URL.revokeObjectURL(url)};
};
window.requestGoogleExport=async function(client,endpoint,body,signal){
 const {data,error}=await client.auth.getSession();
 if(error||!data?.session?.access_token||signal.aborted)throw Object.assign(Error(),{denied:true});
 const response=await fetch(client.functions.url.replace(/\/$/,"")+"/"+endpoint,{
  method:"POST",signal,cache:"no-store",redirect:"error",
  headers:{apikey:client.supabaseKey,Authorization:"Bearer "+data.session.access_token,"Content-Type":"application/json"},
  body:JSON.stringify(body)
 });
 if(!response.ok)throw Object.assign(Error(),{denied:[401,403,404,409].includes(response.status)});
 if(Number(response.headers.get("content-length"))>10485760)throw Error();
 return response.blob();
};
