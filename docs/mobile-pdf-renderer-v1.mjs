import * as pdfjs from "./vendor/pdfjs/legacy/build/pdf.min.mjs";
pdfjs.GlobalWorkerOptions.workerSrc=new URL("./vendor/pdfjs/legacy/build/pdf.worker.min.mjs",import.meta.url).href;

export function renderMobilePdf(host,blob,isCurrent){
 let stopped=false,task=null,rendering=null;
 const cleanup=()=>{
  stopped=true;
  rendering?.cancel();
  if(task)void task.destroy().catch(()=>{});
  host.replaceChildren();
 };
 cleanup.ready=(async()=>{
  const data=await blob.arrayBuffer();
  if(stopped||!isCurrent())return;
  task=pdfjs.getDocument({data,isEvalSupported:false,cMapUrl:new URL("./vendor/pdfjs/cmaps/",import.meta.url).href,cMapPacked:true,standardFontDataUrl:new URL("./vendor/pdfjs/standard_fonts/",import.meta.url).href});
  const pdf=await task.promise;
  for(let number=1;number<=pdf.numPages&&!stopped&&isCurrent();number++){
   const page=await pdf.getPage(number);
   if(stopped||!isCurrent())return;
   const base=page.getViewport({scale:1});
   const pixelRatio=Math.min(2,globalThis.devicePixelRatio||1);
   const scale=Math.min(2.5,Math.max(1,host.clientWidth/base.width)*pixelRatio,Math.sqrt(3000000/(base.width*base.height)));
   const viewport=page.getViewport({scale});
   const canvas=host.ownerDocument.createElement("canvas");
   canvas.width=Math.ceil(viewport.width);
   canvas.height=Math.ceil(viewport.height);
   canvas.setAttribute("aria-label","Page "+number+" of "+pdf.numPages);
   rendering=page.render({canvasContext:canvas.getContext("2d"),viewport});
   await rendering.promise;
   if(stopped||!isCurrent())return;
   host.append(canvas);
   rendering=null;
   page.cleanup();
  }
 })().catch(error=>{
  if(!stopped&&isCurrent()) { host.replaceChildren(); const note=host.ownerDocument.createElement("p"); note.textContent="Unable to render the PDF on this device. Use View Original or Print."; host.append(note); }
 });
 return cleanup;
}
