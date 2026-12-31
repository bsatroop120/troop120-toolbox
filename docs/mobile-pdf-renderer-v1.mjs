// Vendored PDF.js 4.10.38. All parser, worker and font assets are same-origin.
import * as pdfjs from "./vendor/pdfjs/legacy/build/pdf.min.mjs";
pdfjs.GlobalWorkerOptions.workerSrc=new URL("./vendor/pdfjs/legacy/build/pdf.worker.min.mjs",import.meta.url).href;

export function renderMobilePdf(host,blob,isCurrent){
 let stopped=false,task=null,rendering=null,observer=null,resize=null,pdf=null,running=false;
 const pages=[],wanted=new Set(),rendered=new Map();
 const alive=()=>!stopped&&isCurrent();
 const doc=host.ownerDocument;
 const controls=doc.createElement("div");controls.className="integrated-pdf-navigation";
 const button=(text,fn)=>{const b=doc.createElement("button");b.type="button";b.className="secondary google-doc-control";b.textContent=text;b.addEventListener("click",fn);return b};
 let selected=1,zoom="fit";
 const pageSelect=doc.createElement("select");pageSelect.setAttribute("aria-label","PDF page");
 const zoomSelect=doc.createElement("select");zoomSelect.setAttribute("aria-label","PDF zoom");
 for(const [value,label] of [["fit","Fit width"],["125","125%"],["150","150%"]]){const option=doc.createElement("option");option.value=value;option.textContent=label;zoomSelect.append(option)}
 function go(n){if(!alive()||!pages[n-1])return;selected=n;updateControls();pages[n-1].canvas.scrollIntoView({block:"start"});}
 const previous=button("Previous",()=>go(Math.max(1,selected-1))),next=button("Next",()=>go(Math.min(pages.length,selected+1)));
 function updateControls(){pageSelect.value=String(selected);previous.disabled=selected<=1;next.disabled=selected>=pages.length;}
 pageSelect.addEventListener("change",()=>go(Number(pageSelect.value)));
 zoomSelect.addEventListener("change",()=>{zoom=zoomSelect.value;host.dataset.zoom=zoom;invalidate();});
 controls.append(previous,pageSelect,next,zoomSelect);
 const cleanup=()=>{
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
  host.append(controls);
  // Intrinsic canvas dimensions reserve each page's aspect ratio. Render only
  // pages near the viewport, with bounded resolution, and release offscreen bitmaps.
  for(let n=1;n<=pdf.numPages&&alive();n++){
   const page=await pdf.getPage(n);if(!alive())return;
   const base=page.getViewport({scale:1}),canvas=makeCanvas(n,base,pdf.numPages);
   pages.push({base,canvas});host.append(canvas);
   const option=doc.createElement("option");option.value=String(n);option.textContent=n+" / "+pdf.numPages;pageSelect.append(option);page.cleanup();
  }
  if(!alive())return;
  updateControls();
  wanted.add(1);await pump(true);
  if(!alive())return;
  observer=new IntersectionObserver(entries=>{
   for(const entry of entries){
    const i=pages.findIndex(p=>p.canvas===entry.target),n=i+1;if(!n)continue;
    if(entry.isIntersecting)wanted.add(n);
    else{wanted.delete(n);if(rendered.delete(n)){entry.target.width=Math.ceil(pages[i].base.width);entry.target.height=Math.ceil(pages[i].base.height);}}
   }
   if(wanted.size){selected=[...wanted].sort((a,b)=>Math.abs(pages[a-1].canvas.getBoundingClientRect().top)-Math.abs(pages[b-1].canvas.getBoundingClientRect().top))[0];updateControls();}
   void pump();
  },{rootMargin:"600px 0px"});
  for(const entry of pages)observer.observe(entry.canvas);
  let width=host.clientWidth;
  resize=new ResizeObserver(()=>{if(host.clientWidth!==width){width=host.clientWidth;invalidate();}});resize.observe(host);
 })();
 return cleanup;
}
