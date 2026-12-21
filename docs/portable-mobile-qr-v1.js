"use strict";
// Use the current deployment and path; never send another unit to a hard-coded host.
(function(doc,win){
 const url=new URL("./",win.location.href);url.searchParams.set("mobile","1");
 const link=url.href;
 for(const img of doc.querySelectorAll("img[data-basecamp-mobile-qr]")){
   try {const qr=win.qrcode(0,"M");qr.addData(link);qr.make();img.src=qr.createDataURL(5,20);}
   catch {img.hidden=true;}
 }
 for(const button of doc.querySelectorAll("[data-copy-mobile-link]")){
   button.addEventListener("click",async()=>{
     try {await win.navigator.clipboard.writeText(link);button.textContent="Link copied";}
     catch {button.textContent="Copy unavailable — open the mobile link";}
   });
 }
})(document,window);
