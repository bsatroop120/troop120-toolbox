"use strict";
const assert=require("node:assert/strict"),{execFileSync}=require("node:child_process");
// Poppler measures text in physical PDF points, after browser shrink-to-fit.
function assertPdfText(pdf,token,minHeight,pageWidth=612,pageHeight=792){
 const xml=execFileSync("pdftotext",["-bbox","-","-"],{input:pdf,encoding:"utf8",maxBuffer:16*1024*1024});
 const pages=[...xml.matchAll(/<page width="([\d.]+)" height="([\d.]+)">/g)];
 assert.ok(pages.length,"PDF must have a page");
 for(const [,w,h] of pages){assert.ok(Math.abs(+w-pageWidth)<1&&Math.abs(+h-pageHeight)<1,"Unexpected physical paper size");}
 const words=[...xml.matchAll(/<word xMin="([\d.-]+)" yMin="([\d.-]+)" xMax="([\d.-]+)" yMax="([\d.-]+)">([^<]*)<\/word>/g)].map(([,x,y,r,b,text])=>({x:+x,y:+y,right:+r,bottom:+b,text}));
 const found=words.filter(w=>w.text===token);
 assert.ok(found.length,"Missing printed text: "+token);
 for(const w of found){assert.ok(w.bottom-w.y>=minHeight,"Text was scaled down: "+token+" "+JSON.stringify(w));assert.ok(w.x>=0&&w.right<=pageWidth+1&&w.y>=0&&w.bottom<=pageHeight+1,"Text falls outside the paper: "+JSON.stringify(w));}
 return found;
}
module.exports={assertPdfText};
