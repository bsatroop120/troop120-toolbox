"use strict";
const {activeAsset}=require("./active-assets.cjs");
const fs=require("node:fs");
const path=require("node:path");
const test=require("node:test");
function harness(init,{mobile=true,ua="Android Chrome",platform="",touch=1,standalone=false,displayMode=false,loading=false}={}){
  const listeners={},docListeners={},displayListeners={},nodes={};
  const node=()=>({hidden:true,disabled:false,attrs:{},events:{},textContent:"",setAttribute(k,v){this.attrs[k]=v},addEventListener(k,v){this.events[k]=v}});
  for(const id of ["mobile-install-panel","mobile-install-button","mobile-install-guide"])nodes[id]=node();
  const media={matches:displayMode,addEventListener(k,v){displayListeners[k]=v}};
  const win={navigator:{userAgent:ua,platform,maxTouchPoints:touch,standalone},matchMedia:()=>media,addEventListener(k,v){listeners[k]=v}};
  const doc={documentElement:{dataset:{mobilePreview:String(mobile)}},readyState:loading?"loading":"complete",getElementById:k=>nodes[k],addEventListener(k,v){docListeners[k]=v}};
  init(win,doc);
  return {listeners,docListeners,displayListeners,media,panel:nodes["mobile-install-panel"],button:nodes["mobile-install-button"],guide:nodes["mobile-install-guide"]};
}
async function regression(init,make){
  let count=0;
  function check(value,label){if(!value)throw Error(label);count++;}
  let h=make(init,{mobile:false});
  check(h.panel.hidden&&!h.listeners.beforeinstallprompt,"Desktop unchanged");
  h=make(init,{standalone:true,ua:"iPhone"});
  check(h.panel.hidden,"iOS standalone hidden");
  h=make(init,{displayMode:true});
  check(h.panel.hidden,"Standalone display hidden");
  h=make(init,{ua:"iPhone"});
  check(!h.panel.hidden&&h.guide.hidden,"Initial iPhone button visible");
  await h.button.events.click();
  check(!h.guide.hidden&&h.guide.textContent.includes("Safari")&&h.guide.textContent.includes("Open as Web App")&&h.button.attrs["aria-expanded"]==="true","iOS instructions shown");
  await h.button.events.click();
  check(h.guide.hidden&&h.button.attrs["aria-expanded"]==="false","Instructions toggle");
  h=make(init,{ua:"Macintosh",platform:"MacIntel",touch:5});
  check(h.guide.textContent.includes("Safari"),"iPad desktop user agent");
  h=make(init);
  await h.button.events.click();
  check(!h.guide.hidden&&h.guide.textContent.includes("Install app"),"Android manual fallback");
  let prevented=0,calls=0;
  h=make(init,{loading:true});
  h.listeners.beforeinstallprompt({preventDefault(){prevented++},async prompt(){calls++},userChoice:Promise.resolve({outcome:"accepted"})});
  check(prevented===1&&h.panel.hidden,"Capture native event before DOM ready");
  h.docListeners.DOMContentLoaded();
  await h.button.events.click();
  check(calls===1&&h.panel.hidden&&!h.button.disabled,"Native accepted prompt");
  await h.button.events.click();
  check(calls===1,"Prompt cannot be reused");
  h=make(init);
  h.listeners.beforeinstallprompt({preventDefault(){},async prompt(){calls++},userChoice:Promise.resolve({outcome:"dismissed"})});
  await h.button.events.click();
  check(!h.panel.hidden&&!h.button.disabled&&h.guide.hidden,"Cancellation leaves sign-in and install available");
  await h.button.events.click();
  check(!h.guide.hidden,"Fallback after cancellation");
  h=make(init);
  h.listeners.beforeinstallprompt({preventDefault(){},async prompt(){throw Error("Unavailable")}});
  await h.button.events.click();
  check(!h.guide.hidden&&!h.button.disabled,"Fallback after prompt failure");
  h.listeners.appinstalled();
  check(h.panel.hidden&&h.guide.hidden,"Browser-installed event hides button");
  h=make(init);
  h.media.matches=true;h.displayListeners.change();
  check(h.panel.hidden,"Display mode change hides button");
  h.media.matches=false;h.displayListeners.change();
  check(!h.panel.hidden,"Browser mode returns button");
  return count;
}
test("Mobile install prompt, fallback, and desktop isolation",async()=>{
  const source=fs.readFileSync(path.join(__dirname,"../docs/"+activeAsset("mobile-install","js")),"utf8");
  const init=new Function("window","document",source);
  await regression(init,harness);
});
