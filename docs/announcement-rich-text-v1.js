"use strict";
(function(root){
 const tags=new Set(["strong","em","u","s","p","br","h3","ul","ol","li","a"]);
 const blocks=new Set(["p","br","h3","ul","ol","li"]);
 const normalize=value=>String(value??"").replace(/\s+/gu," ").trim();
 function safeLink(value){
  if(typeof value!=="string"||value.length>2048||!/^https?:\/\//i.test(value)||/[\u0000-\u0020\u007f]/.test(value))return null;
  try{const u=new URL(value);return u.username||u.password?null:u.href;}catch{return null;}
 }
 function validate(doc){
  let count=0;
  function visit(nodes,depth){
   if(!Array.isArray(nodes)||depth>24)throw Error("Invalid formatting");
   let text="";
   for(const n of nodes){
    if(++count>400)throw Error("Formatting too complex");
    if(typeof n==="string"){text+=n;continue;}
    if(!n||typeof n!=="object"||!tags.has(n.tag))throw Error("Invalid formatting");
    if(n.tag==="a"&&!safeLink(n.href))throw Error("Invalid link");
    const block=blocks.has(n.tag);text+=(block?" ":"")+visit(n.children,depth+1)+(block?" ":"");
   }return text;
  }
  if(!Array.isArray(doc)||new TextEncoder().encode(JSON.stringify(doc)).length>12000)throw Error("Formatting too complex");
  return normalize(visit(doc,0));
 }
 function nodes(doc,editing){
  return doc.map(n=>{
   if(typeof n==="string")return document.createTextNode(n);
   const e=document.createElement(n.tag);
   if(n.tag==="a"){e.href=safeLink(n.href);if(!editing){e.target="_blank";e.rel="noopener noreferrer";}}
   e.append(...nodes(n.children,editing));return e;
  });
 }
 function render(container,row,editing=false){
  const plain=String(row?.body??"");
  try{if(row?.rich_body&&validate(row.rich_body)===normalize(plain)){container.replaceChildren(...nodes(row.rich_body,editing));return;}}catch{}
  container.textContent=plain;
 }
 function collect(container){
  let count=0;
  function visit(children,depth){
   if(depth>24)throw Error("Formatting too complex");
   const doc=[];
   for(const n of children){
    if(++count>400)throw Error("Formatting too complex");
    if(n.nodeType===3){if(n.nodeValue)doc.push(n.nodeValue);continue;}
    if(n.nodeType!==1)continue;
    const name=n.localName.toLowerCase();
    if(["script","style","iframe","object","svg","math","template"].includes(name))continue;
    const tag=({b:"strong",i:"em",strike:"s",div:"p"})[name]||name;
    const children=visit(n.childNodes,depth+1);
    if(!tags.has(tag)){doc.push(...children);continue;}
    if(tag==="a"){const href=safeLink(n.getAttribute("href"));if(!href){doc.push(...children);continue;}doc.push({tag,href,children});}
    else doc.push({tag,children});
   }return doc;
  }
  const doc=visit(container.childNodes,0),body=validate(doc);
  return {body,rich_body:doc.some(n=>typeof n!=="string")?doc:null};
 }
 function createEditor(el,{maxChars=240}={}){
  const plain=el("announcement-text"),wrap=el("announcement-rich-wrap"),editor=el("announcement-rich-editor"),toolbar=el("announcement-rich-toolbar"),counter=el("announcement-length");
  let richReady=false,enabled=false,savedRange=null;
  const selection=()=>document.getSelection(),inside=r=>r&&editor.contains(r.commonAncestorContainer);
  function remember(){const s=selection();if(s?.rangeCount&&inside(s.getRangeAt(0)))savedRange=s.getRangeAt(0).cloneRange();}
  function get(){return richReady?collect(editor):{body:normalize(plain.value),rich_body:null};}
  function update(){
   try{const value=get();if(richReady)plain.value=value.body;counter.textContent=Array.from(value.body).length+" / "+maxChars+" characters";}
   catch{counter.textContent="Formatting too complex; simplify this message.";}
  }
  function set(row){plain.value=row?.body??"";render(editor,row,true);savedRange=null;update();}
  function sync(canEdit,ready){
   const next=ready===true;
   if(next!==richReady){if(next)editor.textContent=plain.value;else{try{plain.value=collect(editor).body;}catch{}}richReady=next;savedRange=null;}
   enabled=canEdit===true;wrap.hidden=!richReady;plain.hidden=richReady;plain.disabled=!enabled||richReady;
   editor.contentEditable=String(enabled&&richReady);editor.setAttribute("aria-disabled",String(!enabled));
   for(const b of toolbar.querySelectorAll("button"))b.disabled=!enabled||!richReady;update();
  }
  function focus(){(richReady?editor:plain).focus();}
  function restore(){
   editor.focus();const s=selection();if(!s)return;
   if(savedRange&&inside(savedRange)){s.removeAllRanges();s.addRange(savedRange);}
   else if(!s.rangeCount||!inside(s.getRangeAt(0))){const r=document.createRange();r.selectNodeContents(editor);r.collapse(false);s.removeAllRanges();s.addRange(r);}
  }
  toolbar.addEventListener("mousedown",e=>{if(e.target.closest("button")){remember();e.preventDefault();}});
  toolbar.addEventListener("click",e=>{
   const b=e.target.closest("button[data-command]");if(!b||!enabled||!richReady)return;
   restore();const cmd=b.dataset.command;
   if(cmd==="createLink"){
    if(selection()?.isCollapsed){counter.textContent="Select text before inserting a link.";return;}
    remember();const href=window.prompt("Enter an http:// or https:// link");if(href===null)return;
    if(!safeLink(href)){counter.textContent="Enter a valid http:// or https:// link.";return;}
    restore();document.execCommand("createLink",false,safeLink(href));
   }else{document.execCommand("styleWithCSS",false,false);document.execCommand(cmd,false,b.dataset.value||null);}
   remember();update();
  });
  document.addEventListener("selectionchange",remember);
  editor.addEventListener("input",()=>{remember();update();});
  editor.addEventListener("paste",e=>{e.preventDefault();if(enabled){document.execCommand("insertText",false,e.clipboardData?.getData("text/plain")||"");update();}});
  editor.addEventListener("drop",e=>e.preventDefault());
  plain.addEventListener("input",update);
  return {get,set,sync,focus};
 }
 root.BasecampAnnouncementRich={render,collect,validate,safeLink,createEditor};
})(typeof window==="undefined"?globalThis:window);
