"use strict";
window.createScoutbookSubscription = function ({client, getUnit, getGeneration}) {
  const root=document.getElementById('scoutbook-subscription'), toggle=document.getElementById('scoutbook-subscription-toggle');
  const menu=document.getElementById('scoutbook-subscription-menu'), info=document.getElementById('scoutbook-subscription-info');
  let feed=null, serial=0;
  function reset(){ serial++; feed=null; root.hidden=true; menu.hidden=true; toggle.setAttribute('aria-expanded','false'); info.textContent=''; const input=document.getElementById('scoutbook-subscription-url');input.value='';input.hidden=true; }
  async function open(){
    reset(); const unit=getUnit(), generation=getGeneration(), ticket=serial;
    if(!unit)return;
    try {
      const {data,error}=await client.rpc('get_toolbox_scoutbook_subscription',{p_unit_id:unit});
      if(error||ticket!==serial||unit!==getUnit()||generation!==getGeneration())return;
      if(typeof data==='string' && /^https:\/\/api\.scouting\.org\/advancements\/events\/calendar\/[0-9]{1,20}$/.test(data)) {feed=data;root.hidden=false;}
    } catch (_) { /* Hide the control if subscription access is unavailable. */ }
  }
  toggle.addEventListener('click',()=>{menu.hidden=!menu.hidden;toggle.setAttribute('aria-expanded',String(!menu.hidden));});
  document.addEventListener('click',e=>{if(!root.contains(e.target)){menu.hidden=true;toggle.setAttribute('aria-expanded','false');}});
  root.addEventListener('keydown',e=>{if(e.key==='Escape'){menu.hidden=true;toggle.setAttribute('aria-expanded','false');toggle.focus();}});
  async function copy(){
    if(!feed)return;
    try {await navigator.clipboard.writeText(feed);info.textContent='Subscription link copied.';}
    catch (_) {info.textContent='Copy failed. Select the link below and copy it.';const input=document.getElementById('scoutbook-subscription-url');input.value=feed;input.hidden=false;input.select();}
  }
  document.getElementById('scoutbook-subscription-copy').addEventListener('click',copy);
  document.getElementById('scoutbook-subscription-google').addEventListener('click',()=>{info.textContent='Copy the link, then on a computer open Google Calendar → Other calendars → From URL and paste it. The mobile app cannot add a subscription.';});
  document.getElementById('scoutbook-subscription-outlook').addEventListener('click',()=>{info.textContent='Copy the link, then open Outlook on the web → Add calendar → Subscribe from web and paste it.';});
  document.getElementById('scoutbook-subscription-apple').addEventListener('click',()=>{
    if(!feed)return;
    info.textContent='If Calendar does not open, copy the link and add a subscription in Apple Calendar.';
    window.location.href=feed.replace(/^https:/,'webcal:');
  });
  return {open,reset};
};
