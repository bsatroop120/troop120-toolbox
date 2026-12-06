"use strict";
// Notification-only worker. No fetch handler, caches, account data or offline access.
const labels=Object.freeze({
 new_post:["New troop post","Open Base C.A.M.P. to view the update.","post"],
 chat_message:["New chat message","Open Base C.A.M.P. to read your messages.","chat"],
 test:["Test notification","Phone notifications are reaching this device.",""]
});
self.addEventListener("push",event=>{
 event.waitUntil((async()=>{
  let kind;
  try{kind=event.data?.json()?.category;}catch{return;}
  if(typeof kind!=="string"||!Object.hasOwn(labels,kind))return;
  const [title,body,route]=labels[kind];
  await self.registration.showNotification("Base C.A.M.P. — "+title,{body,tag:"basecamp-"+kind,renotify:false,data:{route}});
 })());
});
self.addEventListener("notificationclick",event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const route=event.notification.data?.route;
  const url=new URL(self.registration.scope);
  url.searchParams.set("mobile","1");
  if(route==="post"||route==="chat")url.searchParams.set("push",route);
  // Do not navigate an existing tab that could contain unsaved work.
  const existing=(await self.clients.matchAll({type:"window",includeUncontrolled:true})).find(c=>c.url===url.href);
  if(existing&&existing.focus)await existing.focus();
  else await self.clients.openWindow(url.href);
 })());
});
