"use strict";
// The QR stays on the approved hosting origin. GitHub Pages retains its original QR.
(function(doc,loc){
  const source = {
    "https://basecamp-76q.pages.dev":"./basecamp-mobile-qr-cloudflare-v1.svg",
    "https://troop120b.org":"./basecamp-mobile-qr-domain-v1.svg"
  }[loc.origin];
  if(!source)return;
  for(const img of doc.querySelectorAll("img[data-basecamp-mobile-qr]"))img.setAttribute("src",source);
})(document,location);
