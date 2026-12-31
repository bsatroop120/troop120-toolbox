// Vendored PDF.js 4.10.38. All parser, worker and font assets are same-origin.
import * as pdfjs from "./vendor/pdfjs/legacy/build/pdf.min.mjs";
pdfjs.GlobalWorkerOptions.workerSrc=new URL("./vendor/pdfjs/legacy/build/pdf.worker.min.mjs",import.meta.url).href;

export function renderMobilePdf(host,blob,isCurrent){
 let stopped=false,task=null,rendering=null,observer=null,resize=null,pdf=null,running=false;
 const pages=[],wanted=new Set(),rendered=new Map();
 const alive=()=>!stopped&&isCurrent();
 const doc=host.ownerDocument;
 const controls=doc.createElement("div");controls.className="integrated-pdf-navigation";
 controls.setAttribute("role","group");controls.setAttribute("aria-label","PDF navigation");
 const stack=doc.createElement("div");stack.className="pdf-sheet-stack";
 const group=()=>{const span=doc.createElement("span");controls.append(span);return span};
 const nav=group(),scaleGroup=group();
 const button=(parent,label,path,fn)=>{
  const b=doc.createElement("button");b.type="button";b.className="secondary";
  b.title=label;b.setAttribute("aria-label",label);
  const svg=doc.createElementNS("http://www.w3.org/2000/svg","svg");
  svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");
  const line=doc.createElementNS(svg.namespaceURI,"path");line.setAttribute("d",path);svg.append(line);
  b.append(svg);b.addEventListener("click",fn);parent.append(b);return b;
 };
 let selected=1,mode="width",zoom=100,scrollFrame=0;
 const first=button(nav,"First page","M5 5v14 M18 5l-7 7 7 7",()=>go(1));
 const previous=button(nav,"Previous page","M15 5l-7 7 7 7",()=>go(selected-1));
 const pageSelect=doc.createElement("select");pageSelect.setAttribute("aria-label","PDF page");
 pageSelect.title="Go to page";nav.append(pageSelect);
 const next=button(nav,"Next page","M9 5l7 7-7 7",()=>go(selected+1));
 const last=button(nav,"Last page","M19 5v14 M6 5l7 7-7 7",()=>go(pages.length));
 const minus=button(scaleGroup,"Zoom out","M4 12h16",()=>setZoom("manual",zoom-25));
 const percent=doc.createElement("output");percent.setAttribute("aria-label","PDF zoom");scaleGroup.append(percent);
 const plus=button(scaleGroup,"Zoom in","M4 12h16 M12 4v16",()=>setZoom("manual",zoom+25));
 const widthButton=button(scaleGroup,"Fit width","M2 4v16 M22 4v16 M5 12h14 M9 8l-4 4 4 4 M15 8l4 4-4 4",()=>setZoom("width"));
 const pageButton=button(scaleGroup,"Fit page","M5 8V3h5 M14 3h5v5 M19 16v5h-5 M10 21H5v-5 M9 8h6v8H9z",()=>setZoom("page"));
 function go(n){
  if(!alive()||!pages[n-1])return;
  selected=n;updateControls();pages[n-1].canvas.scrollIntoView({block:"start",inline:"nearest"});
 }
 function updateControls(){
  pageSelect.value=String(selected);
  first.disabled=previous.disabled=selected<=1;
  next.disabled=last.disabled=selected>=pages.length;
  zoom=mode==="page"?Math.round(100*pages[selected-1].canvas.clientWidth/Math.max(1,host.clientWidth)):mode==="width"?100:zoom;
  percent.value=zoom+"%";minus.disabled=zoom<=25;plus.disabled=zoom>=300;
  widthButton.setAttribute("aria-pressed",String(mode==="width"));
  pageButton.setAttribute("aria-pressed",String(mode==="page"));
 }
 function scrollParent(){
  for(let node=host.parentElement;node;node=node.parentElement){
   if(/auto|scroll/.test(getComputedStyle(node).overflowY))return node;
  }
  return doc.documentElement;
 }
 function layout(){
  const offset=controls.offsetHeight+8;
  host.style.setProperty("--pdf-offset",offset+"px");
  const height=Math.max(1,Math.min(innerHeight,scrollParent().clientHeight)-offset-12);
  stack.style.width=mode==="manual"?zoom+"%":"100%";
  for(const {canvas,base} of pages)canvas.style.maxWidth=mode==="page"?height*base.width/base.height+"px":"100%";
  updateControls();
 }
 function setZoom(value,amount){
  mode=value;if(value==="manual")zoom=Math.max(25,Math.min(300,amount));
  layout();invalidate();go(selected);
 }
 function trackPage(){
  if(scrollFrame||!controls.offsetHeight)return;
  scrollFrame=requestAnimationFrame(()=>{
   scrollFrame=0;if(!alive())return;
   const top=controls.getBoundingClientRect().bottom+9;
   let index=selected-1;
   while(index>0&&pages[index].canvas.getBoundingClientRect().top>top)index--;
   while(index+1<pages.length&&pages[index].canvas.getBoundingClientRect().bottom<=top)index++;
   if(index+1!==selected){selected=index+1;updateControls();}
  });
 }
 pageSelect.addEventListener("change",()=>go(Number(pageSelect.value)));
 const cleanup=()=>{
  doc.removeEventListener("scroll",trackPage,true);cancelAnimationFrame(scrollFrame);
  stopped=true;observer?.disconnect();resize?.disconnect();rendering?.cancel();
  if(task)void task.destroy().catch(()=>{});
  wanted.clear();rendered.clear();host.replaceChildren();
 };
 function makeCanvas(number,base,count){
  const canvas=doc.createElement("canvas");canvas.width=Math.ceil(base.width);canvas.height=Math.ceil(base.height);
  canvas.setAttribute("aria-label","Page "+number+" of "+count);canvas.setAttribute("role","img");
  return canvas;
 }
 function invalidate(){rendered.clear();rendering?.cancel();void pump();}
 async function pump(initial=false){
  if(running||!alive())return;
  running=true;
  try{
   while(alive()){
    const n=[...wanted].find(n=>!rendered.has(n));
    if(!n)break;
    const entry=pages[n-1],page=await pdf.getPage(n);
    if(!alive())return;
    if(!wanted.has(n))continue;
    const scale=Math.min(2.5,Math.max(.5,entry.canvas.clientWidth/entry.base.width)*Math.min(2,globalThis.devicePixelRatio||1),Math.sqrt(3000000/(entry.base.width*entry.base.height)));
    const viewport=page.getViewport({scale});
    entry.canvas.width=Math.ceil(viewport.width);entry.canvas.height=Math.ceil(viewport.height);
    const current=entry.canvas;
    rendering=page.render({canvasContext:current.getContext("2d"),viewport});
    try{await rendering.promise;if(alive()&&wanted.has(n))rendered.set(n,true);}
    catch(e){if(e?.name!=="RenderingCancelledException")throw e;}
    finally{rendering=null;page.cleanup();}
   }
  }catch(e){if(initial)throw e;if(alive()){cleanup();const p=doc.createElement("p");p.textContent="Unable to render the PDF. Use Print or Download to open the original.";host.append(p);}}
  finally{running=false;}
 }
 cleanup.ready=(async()=>{
  const data=await blob.arrayBuffer();
  if(!alive())return;
  task=pdfjs.getDocument({data,isEvalSupported:false,cMapUrl:new URL("./vendor/pdfjs/cmaps/",import.meta.url).href,cMapPacked:true,standardFontDataUrl:new URL("./vendor/pdfjs/standard_fonts/",import.meta.url).href});
  pdf=await task.promise;
  if(!alive())return;
  if(pdf.numPages>1000)throw Error("PDF page limit");
  const pan=doc.createElement("div");pan.className="pdf-pan";pan.append(stack);host.append(controls,pan);
  // Intrinsic canvas dimensions reserve each page's aspect ratio. Render only
  // pages near the viewport, with bounded resolution, and release offscreen bitmaps.
  for(let n=1;n<=pdf.numPages&&alive();n++){
   const page=await pdf.getPage(n);if(!alive())return;
   const base=page.getViewport({scale:1}),canvas=makeCanvas(n,base,pdf.numPages);
   pages.push({base,canvas});stack.append(canvas);
   const option=doc.createElement("option");option.value=String(n);option.textContent=n+" / "+pdf.numPages;pageSelect.append(option);page.cleanup();
  }
  if(!alive())return;
  layout();
  wanted.add(1);await pump(true);
  if(!alive())return;
  observer=new IntersectionObserver(entries=>{
   for(const entry of entries){
    const i=pages.findIndex(p=>p.canvas===entry.target),n=i+1;if(!n)continue;
    if(entry.isIntersecting)wanted.add(n);
    else{wanted.delete(n);if(rendered.delete(n)){entry.target.width=Math.ceil(pages[i].base.width);entry.target.height=Math.ceil(pages[i].base.height);}}
   }
   void pump();
  },{rootMargin:"600px 0px"});
  for(const entry of pages)observer.observe(entry.canvas);
  doc.addEventListener("scroll",trackPage,true);
  let lastSize="";
  resize=new ResizeObserver(()=>{
   if(!alive())return;
   const size=[host.clientWidth,controls.offsetHeight,scrollParent().clientHeight,innerHeight].join("/");
   if(size===lastSize)return;
   if(!controls.offsetHeight)mode="width";
   layout();if(lastSize)invalidate();lastSize=size;
  });
  resize.observe(host);resize.observe(controls);resize.observe(doc.documentElement);
 })();
 return cleanup;
}
