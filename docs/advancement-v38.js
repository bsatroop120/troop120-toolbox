"use strict";
window.createBasecampAdvancement=function({client,el,message,getUnit,getGeneration,getActor,getOwnScoutId}){
const catalog={"Scout":[["1a","Oath, Law, motto and slogan","What does each of the Oath, Law, motto and slogan mean to you? Practice saying them without notes."],["1b","Scout spirit","Think of everyday examples of putting Scouting values into action. What did you do?"],["1c","Sign, salute and handshake","Practice all three greetings. Which situations call for each one?"],["1d","First Class badge symbolism","Look at the badge closely. What do its symbols represent and why do they matter?"],["1e","Outdoor ethics","Practice recalling the Outdoor Code and the seven Leave No Trace principles. How do their purposes differ?"],["1f","Pledge of Allegiance","Practice the pledge from memory. What does the promise mean to you?"],["2a","Youth-led troop","After a troop meeting, identify who leads the activities and how Scouts make decisions."],["2b","Advancement process","How does a Scout learn a skill, get it checked, receive a review and earn recognition?"],["2c","Ranks","List the ranks in order and describe how you move from one rank to the next."],["2d","Merit badges","How would you choose a merit badge, find a counselor and complete the badge?"],["3a","Patrol method","How does working in a small patrol help the troop? What patrol types do we use?"],["3b","Patrol identity","Describe your patrol's name, emblem, flag and yell. How do they build teamwork?"],["4a","Three basic knots","Practice the square knot, two half-hitches and taut-line hitch. Where would each be useful?"],["4b","Rope care","Compare whipping and fusing rope ends. Which method fits the rope material?"],["5","Pocketknife responsibility","Prepare to discuss safe knife handling, storage and responsibility."],["6a","Parent safety exercises","With your parent or guardian, work through the designated youth safety guide. Note completion only, not private details."],["6b","Safety videos","With parent or guardian permission, watch the designated Personal Safety Awareness videos. Record completion only."]],"Tenderfoot":[["1a","Camping equipment","Prepare for an overnight trip. What will you bring, and how will you pack and carry it?"],["1b","Overnight camping","Record the campout date and how you helped set up the tent you slept in."],["1c","Outdoor ethics","Think back to an outing. Which actions showed respect for the outdoors?"],["2a","Meal preparation","What camp meal did you help prepare? Why should cooking and cleanup be shared?"],["2b","Dishwashing","Practice camp dishwashing. How will you keep cooking, serving and eating equipment clean?"],["2c","Patrol meals","What benefits come from sitting down and sharing meals as a patrol?"],["3a","Square knot","Choose a practical task that uses a square knot and practice demonstrating it."],["3b","Two half-hitches","Choose a practical task that uses two half-hitches and practice demonstrating it."],["3c","Taut-line hitch","Practice using a taut-line hitch on an adjustable line, such as a tent guyline."],["3d","Tool care and use","Prepare to demonstrate safe maintenance, sharpening and handling of a knife, saw and ax. When is each useful?"],["4a","Basic first aid","Review first-aid practice for cuts, blisters, minor burns, stings, ticks, snakebite, nosebleeds, cold and sun injuries, and choking."],["4b","Hazardous plants","Which hazardous plants might you encounter locally? Review identification and exposure care."],["4c","Injury prevention","Make a prevention checklist for the injuries and plant hazards in 4a and 4b."],["4d","Personal first-aid kit","List the supplies in your personal first-aid kit and what each is for."],["5a","Buddy system","When did you use the buddy system on an outing? Why is it helpful at home and outdoors?"],["5b","Lost outdoors","Imagine being separated from your group. What would you do to stay safe until help arrives?"],["5c","Hiking safety","Compare safe hiking habits on roads and trails, in daylight and after dark."],["5d","Durable surfaces","What surfaces resist damage from footsteps? Recall examples from your own outing."],["6a","Fitness starting measurements","Record baseline results: 60-second pushups, 60-second situps or curl-ups, back-saver sit-and-reach, and one-mile time."],["6b","Fitness practice plan","Plan how to improve all four fitness activities. Track your practice for 30 days."],["6c","Fitness improvement","Retest the four activities after 30 days and compare each result with your starting measurement."],["7a","Flag handling","Practice flag display, raising, lowering and folding. Which steps do you need to review?"],["7b","Service","Log one hour of approved service and reflect on its connection to the motto and slogan."],["8","Teaching EDGE","How do the EDGE teaching steps work? Practice teaching someone the square knot."],["9","Scout spirit","Prepare to discuss duty to God and examples of four Scout Law points in daily life. Keep personal details private."]],"Second Class":[["1a","Outdoor activity log","Track five qualifying activities: three outdoors, including two overnight trips. Note dates and shelter setup; regular meetings do not count."],["1b","Leave No Trace","Practice recalling all seven Leave No Trace principles. Where have you put them into practice?"],["1c","Campsite selection","What site did you recommend on a campout? Consider terrain, drainage, hazards and tent placement."],["2a","Appropriate fire use","When would a campfire be useful, and when would restrictions or conditions make it unsuitable?"],["2b","Firewood preparation","Practice identifying and preparing tinder, kindling and fuel with appropriate tools under supervision."],["2c","Building and extinguishing fires","Record supervised practice at an approved location: low-impact fire setup, safe extinguishing and cleanup. Follow fire restrictions."],["2d","Camp stove operation","Compare lightweight and propane stoves. Prepare for a supervised setup and safety demonstration."],["2e","Camp cooking and nutrition","Record a hot camp breakfast or lunch you planned and cooked. Consider nutrition, transport and safe food preparation."],["2f","Sheet bend","Practice a sheet bend. What kind of rope-joining task calls for it?"],["2g","Bowline","Practice a bowline. What practical task needs a fixed loop?"],["3a","Compass and map symbols","Practice orienting a map with a compass. Identify five symbols and what they mean."],["3b","Navigation outing","Log your approved map-and-compass outing: a five-mile hike or ten-mile bicycle ride."],["3c","Hiking hazards","What hazards could affect your navigation outing? How can you reduce the risk?"],["3d","Natural navigation","Practice finding directions using natural clues in daylight and at night, without electronic tools."],["4","Wildlife identification","Make a list of ten local wild animals you identified, with observation dates or evidence."],["5a","Swimming safety","Review the precautions for a safe, supervised swim before discussing them with a leader."],["5b","Beginner swim test","Record the date and result of your official beginner swimming test, conducted under appropriate supervision."],["5c","Reach and throw rescues","Prepare for supervised practice with reaching and throwing rescue equipment. What methods did you demonstrate?"],["5d","Rescue precautions","Why are shore-based rescues preferred? What risks come with direct contact during a rescue?"],["6a","First-aid scenarios","Review practice scenarios for eye injuries, animal bites, punctures, serious burns, temperature illness, dehydration, shock and hyperventilation."],["6b","Urgent first aid","Review emergency-response practice for breathing emergencies, stroke, major bleeding and swallowed poisons."],["6c","Outdoor injury prevention","For the situations in 6a and 6b, identify precautions you could take before and during an outing."],["6d","Emergency response","Compare emergencies at home and in remote areas. What information should you be ready to give responders?"],["6e","Road accident response","Consider scene safety and how to summon help when encountering a road accident."],["7a","Activity log","After Tenderfoot 6c, keep a four-week log: 30 minutes of activity on five days each week."],["7b","Fitness reflection","Review your activity log. What went well, what was difficult, and what is your plan to stay active?"],["7c","Substance safety education","Record the health-education program you attended. Prepare to discuss addiction risks and connections to Scouting values with family and a leader."],["8a","Flag ceremony","Record the flag ceremony you took part in, including date, occasion and role."],["8b","Flag respect","What does respectful treatment of the U.S. flag look like in everyday situations?"],["8c","Earning plan","With a parent or guardian, choose an item and savings goal. Record your earning plan, adjustments and results without private financial details."],["8d","Price comparison","Compare prices for your chosen item at three or more places. What did you decide to do with your earnings?"],["8e","Service","Log two hours of approved service. How did helping others reflect the Scout Oath?"],["9a","Personal safety principles","Review Recognize, Respond and Report. What do these safety principles mean? Keep personal disclosures out of the workbook."],["9b","Responding to bullying","Prepare to explain bullying and safe ways to respond or get help for yourself or someone else."],["10","Scout spirit","Prepare to discuss duty to God and four different Scout Law points from those used for Tenderfoot. Keep personal details private."]],"First Class":[["1a","Outdoor activity log","Track ten qualifying activities: six outdoors, including three overnight trips. Record shelter setup and dates, excluding regular meetings."],["1b","Camping impacts","How can camping affect wildlife, land and other visitors? Connect your examples to outdoor ethics."],["2a","Camp menu","Draft a camp menu covering breakfast, lunch and dinner, with at least two cooked meals. Consider nutrition and activity level."],["2b","Food budget and quantities","Prepare a shopping list and budget for that menu, feeding at least three youth. Record ingredient quantities."],["2c","Cooking equipment","List the cookware, utensils and serving equipment your planned menu needs."],["2d","Food and waste safety","Review safe handling and storage of perishables, plus disposal of rubbish and wastewater."],["2e","Patrol cook leadership","Record your camp cook assignment, meals prepared, how you guided assistants and how cleanup was managed."],["3a","Lashing uses","Which camp projects are suitable for lashings, and which would require another approach?"],["3b","Timber and clove hitches","Practice timber and clove hitches. Record what you used them for during practice."],["3c","Three lashings","Practice joining poles with square, shear and diagonal lashings. Identify which needs more practice."],["3d","Camp structure","Describe the useful camp gadget or structure you built using lashings."],["4a","Orienteering course","Record your map-and-compass orienteering course of at least one mile, including height or width measurements."],["4b","GPS navigation","On an outing, practice GPS navigation from your current location to a chosen destination. Record your route exercise without private locations."],["5a","Native plants","List ten native plants you identified locally, including where or when you observed them in general terms."],["5b","Weather forecasting","Compare two ways of getting a forecast. How could the forecast change your plans?"],["5c","Severe weather signs","Identify three or more natural warning signs of dangerous weather. What hazards and safe responses go with them?"],["5d","Extreme weather planning","Consider local extreme weather, how to assess risk ahead of time and when to change or cancel an outdoor plan."],["6a","Swimmer test","Record the date and result of the official swimmer test under appropriate supervision."],["6b","Boating safety","Review safety preparations for a supervised boating outing, including equipment and group procedures."],["6c","Boat and paddle parts","Practice identifying boat components and the parts of a paddle or oar."],["6d","Watercraft positioning","Compare appropriate body position in different boats. How does balance affect safety?"],["6e","Line rescue","Record supervised line-rescue practice in both tender and rescuer roles, with a practice victim and helper."],["7a","Bandaging","Review bandaging demonstrations for the ankle, head, upper arm and collarbone."],["7b","Moving an injured person","Practice supervised simulated casualty movement alone and with a partner, including smoke-room evacuation and a 25-yard ankle-injury transport."],["7c","Heart attack and CPR","Review five common heart attack warning signs and prepare to discuss CPR procedures with a qualified leader."],["7d","Utility hazards","Identify common utility services, their possible hazards and appropriate emergency responses. Avoid recording private home details."],["7e","Household emergency planning","Draft a general household emergency plan for fires, severe storms and loss of power or water. Keep addresses and contact details private."],["7f","Emergency drinking water","Compare emergency sources of drinking water and methods of making it safe to drink."],["8a","Activity log","After Second Class 7a, log another four weeks of activity: 30 minutes on five days each week."],["8b","Fitness goals","Reflect on your activity results and choose a realistic continuing fitness goal."],["9a","Citizenship discussion","Record your leader-approved citizenship discussion. What did you learn about constitutional rights and civic responsibilities?"],["9b","Community environmental issue","Choose a local environmental concern to investigate and share with your patrol or troop. What improvements are possible?"],["9c","Waste reduction","Compare waste from two similar outings. What changes did you make to reduce, reuse or recycle?"],["9d","Service","Log three hours of approved service separate from earlier rank service projects. Connect it to the Scout Law."],["10","Scouting invitation","Record how you invited a prospective or inactive Scout to participate and how you reported your effort to a leader. Omit names or contact details."],["11","Scout spirit","Prepare to discuss duty to God and four Scout Law points not used for the earlier ranks. Keep personal details private."]],"Star":[["1","Active participation","Track four months of participation after First Class."],["2","Scout spirit","Prepare examples of living the Oath and Law; keep personal reflections private."],["3","Merit badges","Review six earned badges, including four Eagle-required badges."],["4","Service","Log six approved service hours as a First Class Scout."],["5","Leadership","Record four months in an eligible position or approved leadership project."],["6a","Parent safety exercises","Complete the designated parent-guide exercises; note completion only."],["6b","Safety videos","Complete the designated videos with guardian permission; record completion only."],["7","Scoutmaster conference","Note your conference date."],["8","Board of review","Record your Star review date."]],"Life":[["1","Active participation","Track six months of participation after Star."],["2","Scout spirit","Prepare examples of living Scouting values; omit private details."],["3","Merit badges","Review eleven earned badges, including seven Eagle-required badges."],["4","Service and conservation","Log six approved service hours, including three conservation hours, as a Star Scout."],["5","Leadership","Record six months in an eligible role or approved leadership project."],["6","Teaching EDGE","Choose one approved skill set and record your teaching practice."],["7","Scoutmaster conference","Note your conference date."],["8","Board of review","Record your Life review date."]],"Eagle":[["1","Active participation","Track six months of participation after Life."],["2","Scout spirit and references","Prepare reflections and arrange application references outside Basecamp."],["3","Merit badges","Review the current 21-badge requirement and applicable Eagle-required categories."],["4","Leadership","Document six months of qualifying leadership as a Life Scout."],["5","Eagle service project","Track proposal approvals, project leadership and the official workbook."],["6","Scoutmaster conference","Record the conference date; prepare application attachments separately."],["7","Board of review","Record your Eagle review date."]]};
const pages={"Scout":8,"Tenderfoot":10,"Second Class":12,"First Class":15,"Star":19,"Life":21,"Eagle":23};
const holder=el("advancement-workbooks"),selector=el("advancement-scout"),retry=el("advancement-retry"),reload=el("advancement-reload");
const mobileMode=document.documentElement.dataset.mobilePreview==="true";
// Desktop only: keep the original destinations and resource loader, but move
// them into the workspace. Mobile retains the original aside and card flow.
const desktopHeader=el("advancement-desktop-header");
const desktopButtons=!mobileMode&&desktopHeader?[...desktopHeader.querySelectorAll("[data-advancement-view]")]:[];
if(desktopButtons.length){
  const panel=el("advancement-panel"),navigation=el("advancement-navigation");
  panel.setAttribute("data-desktop-advancement","");
  navigation.classList.remove("leadership-navigation");
  desktopHeader.after(navigation);
  desktopHeader.hidden=false;
}
let active=false,seq=0,rank="rank-overview",scouts=[],staff=false,selected="",fields=[],groups=[],timer=null,writing=false,loading=false,paused=false;
let badgeRows=[],badgeReady=false,badgeCatalog=null,badgeHistory=null,reviewNote="",officialRows=new Map();
const SB=window.BasecampScoutbookOverlay,editions=window.BasecampMeritBadgeEditions;
const officialFor=s=>officialRows.get(s)||null;
function officialBadge(s,w){return officialFor(s)?.badges.get(SB.key(w.badge_key))||null;}
// Earned badges remain in the official snapshot and existing personal
// workbook storage, but are omitted from every active work-in-progress view.
const badgeEarned=(scout,id)=>!!officialFor(scout)?.badges.get(SB.key(id))?.earned;
const reportedPartial=(scout,id)=>{const b=officialFor(scout)?.badges.get(SB.key(id));return b&&!b.earned?b:null;};
const activeBadgeRows=()=>badgeRows.filter(w=>!badgeEarned(w.scout_id,w.badge_key)&&(!officialFor(w.scout_id)||!!reportedPartial(w.scout_id,w.badge_key)));
function allBadgeTitles(){
  const all=new Map(activeBadgeRows().map(w=>[SB.key(w.badge_key),w.title]));
  for(const m of officialRows.values())for(const b of m.badges.values())if(!b.earned&&!all.has(b.id))all.set(b.id,b.title);
  return all;
}
const isBadge=next=>typeof next==="string"&&next.startsWith("mb:");
const isReference=next=>["Star","Life","Eagle"].includes(next);
const isRankOverview=next=>next==="rank-overview";
const isMerit=next=>next==="mb-overview"||isBadge(next);
const officialAll="https://www.scouting.org/skills/merit-badges/all/";
const scopeTargets=()=>staff?scouts.filter(s=>s.scout_id===selected):scouts;
function rankPercent(official,name){
  const {done,total}=SB.rankProgress(official,name);
  return official?.rankData.get(name)?.earned?100:total?Math.round(100*done/total):null;
}
// The cards use exactly the same published Scoutbook progress as the rank overview.
// A shared parent account with several linked Scouts has no single percentage.
function renderMobileRankProgress(ready=false){
  if(!mobileMode)return;
  const targets=scopeTargets(),show=ready&&targets.length===1;
  const official=show?officialFor(targets[0].scout_id):null;
  for(const b of el("advancement-navigation").querySelectorAll("button[data-rank]")){
    const name=b.dataset.rank;
    if(!Object.hasOwn(catalog,name))continue;
    const old=b.querySelector(".mobile-rank-percent");
    b.classList.toggle("mobile-rank-has-progress",show);
    if(!show){old?.remove();continue;}
    const percent=rankPercent(official,name);
    const label=old||textNode("span","mobile-rank-percent");
    label.textContent=percent===null?"Not reported":percent+"% complete";
    if(!old)b.append(label);
  }
}
const badgeNav=el("advancement-imported-badges"),titleAction=el("advancement-title-action"),guidelinesDialog=el("mb-guidelines-dialog");
let guideOpen=false,desktopPlaybookOpen=false;
const studyGuidePreview="https://drive.google.com/file/d/1PsMu_2r-xBRXUa-u3bgORbAse_Ptqgn_/preview";
function textNode(tag,cls,value){const e=document.createElement(tag);if(cls)e.className=cls;if(value!==undefined)e.textContent=value;return e;}
function mbButton(label,handler,secondary=true){const b=textNode("button",secondary?"secondary":"",label);b.type="button";b.dataset.mbAction="1";b.addEventListener("click",handler);return b;}
function mbTrash(scout,w){
  const b=mbButton("",()=>void removeBadge(scout,w));b.className="mb-trash";b.dataset.mbEditScout=scout.scout_id;
  const label="Remove "+w.title+" merit badge for "+scout.display_name;
  b.title=label;b.setAttribute("aria-label",label);
  const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg"),path=document.createElementNS(ns,"path");
  svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");svg.setAttribute("focusable","false");
  path.setAttribute("d","M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7");
  path.setAttribute("fill","none");path.setAttribute("stroke","currentColor");path.setAttribute("stroke-width","1.7");path.setAttribute("stroke-linejoin","round");path.setAttribute("stroke-linecap","round");
  svg.append(path);b.append(svg);return b;
}
function eagleBadgeName(node,id){
  if(SB.eagle(SB.key(id))){node.classList.add("mb-eagle-name");node.title="Eagle-required merit badge or alternative";}
  return node;
}
function overviewBadgeTitle(title,id){
  const line=textNode("div","mb-title-line mb-inline-badge-title");
  line.append(eagleBadgeName(textNode("strong","",title),id));
  if(SB.eagle(SB.key(id)))line.append(textNode("span","mb-eagle-inline-label","(Eagle-required)"));
  return line;
}
function mobileBadgeProgress(badge){
  return Number.isInteger(badge?.percent)&&badge.percent>=0&&badge.percent<=100?badge.percent+"% complete":"Not reported";
}
function renderMobileCompletedBadges(targets){
  const section=textNode("section","mobile-completed-badges");
  section.append(textNode("h3","","Completed Merit Badges"));
  for(const scout of targets){
    const official=officialFor(scout.scout_id);
    const completed=[...(official?.badges.values()||[])].filter(b=>b.earned).sort((a,b)=>a.title.localeCompare(b.title));
    if(targets.length>1)section.append(textNode("h4","",scout.display_name));
    if(!official){section.append(textNode("p","small","No published Scoutbook data."));continue;}
    if(!completed.length){section.append(textNode("p","small","No completed merit badges recorded."));continue;}
    const list=textNode("ul","mobile-completed-list");
    for(const b of completed){
      const row=textNode("li","mobile-completed-row");
      const title=textNode("div","mobile-completed-name");
      title.append(eagleBadgeName(textNode("strong","",b.title),b.id),SB.completion(b.earned));
      row.append(title,textNode("span","mobile-completed-percent","100% complete"));
      list.append(row);
    }
    section.append(textNode("p","small mobile-completed-count",completed.length+" completed"),list);
  }
  return section;
}
function renderBadgeNav(){
  const previousScroll=badgeNav.scrollTop;
  badgeNav.replaceChildren();
  const unique=allBadgeTitles();
  const targets=mobileMode?scopeTargets():[];
  const mobileDetails=mobileMode&&targets.length>0&&(badgeReady||officialRows.size>0);
  const official=mobileDetails&&targets.length===1?officialFor(targets[0].scout_id):null;
  if(mobileDetails)badgeNav.append(textNode("h3","mobile-partial-heading","Partial Merit Badges"));
  for(const [id,title] of [...unique].sort((a,b)=>a[1].localeCompare(b[1]))){
    const b=textNode("button");b.type="button";b.dataset.mbView="mb:"+id;b.title=title;b.append(eagleBadgeName(textNode("span","advancement-badge-nav-name",title),id));
    if(mobileDetails&&targets.length===1){
      b.classList.add("mobile-rank-has-progress");
      b.append(textNode("span","mobile-rank-percent",mobileBadgeProgress(official?.badges.get(id))));
    }
    if(mobileMode){
      b.disabled=loading||writing;
      if(SB.eagle(SB.key(id))){
        b.classList.add("mobile-eagle-required-card");
        b.title=title+" — Eagle-required merit badge or alternative";
      }
    }
    badgeNav.append(b);
  }
  if(mobileDetails){
    if(!unique.size)badgeNav.append(textNode("p","small mobile-partial-empty",badgeReady?"No merit badges currently in progress.":"No published partial merit badges."));
    badgeNav.append(renderMobileCompletedBadges(targets));
  }
  markNavigation();
  badgeNav.scrollTop=previousScroll;
}
function markNavigation(){
  if(desktopButtons.length){
    const view=desktopPlaybookOpen||guideOpen?"playbook":isMerit(rank)?"badges":"rank";
    const panel=el("advancement-panel");
    panel.dataset.desktopView=view;
    panel.toggleAttribute("data-desktop-guide-open",guideOpen);
    for(const button of desktopButtons)button.setAttribute("aria-pressed",String(button.dataset.advancementView===view));
  }
  for(const b of el("advancement-navigation").querySelectorAll("[data-rank],[data-mb-view]")){
    if(!guideOpen&&(b.dataset.rank||b.dataset.mbView)===rank)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");
  }
  const guide=el("scout-study-guide-nav");
  if(guideOpen)guide.setAttribute("aria-current","page");else guide.removeAttribute("aria-current");
}
function showStudyGuide(show){
  guideOpen=show;
  desktopPlaybookOpen=!!desktopButtons.length&&show;
  el("advancement-workbook-content").hidden=show;
  el("scout-study-guide-content").hidden=!show;
  const frame=el("scout-study-guide-frame");
  if(show){if(frame.getAttribute("src")!==studyGuidePreview)frame.src=studyGuidePreview;}
  else frame.removeAttribute("src");
  markNavigation();
}
function openDesktopPlaybook(){
  if(!desktopButtons.length||!active||!getUnit()||loading||!canLeave())return;
  showStudyGuide(false);
  desktopPlaybookOpen=true;
  el("advancement-workbook-content").hidden=true;
  markNavigation();
}
function openStudyGuide(){
  if(!active||!getUnit()||guideOpen||loading||!canLeave())return;
  showStudyGuide(true);
}
 // Scoutbook owns progress; reviewed GitHub files provide the requirement structures.
async function getCatalog(){return readPublishedCatalog("./merit-badge-catalog-v1.json");}
async function getBrowseCatalog(){
 const provided=editions.suppliedBrowse(await getMasterWordings());
 return provided||await getCatalog();
}
async function readPublishedCatalog(path){
  const response=await fetch(path,{credentials:"omit"});if(!response.ok)throw Error("Merit badge catalog unavailable");
  const data=await response.json();if(data.schema!==1||!Array.isArray(data.badges))throw Error("Invalid merit badge catalog");
  return data.badges.map(b=>({...b,source_commit:data.source_commit}));
}
// The master wording file is same-origin, reviewed global catalog material,
// never unit or Scout data. Keep an existing authorized unit overlay available
// until its exact edition can be migrated without loss.
let masterWordingsPromise=null;
async function getMasterWordings(){
 if(!masterWordingsPromise)masterWordingsPromise=fetch("./merit-badge-wording-v1.json",{credentials:"omit",cache:"no-cache"}).then(r=>{if(!r.ok)throw Error("Master wording unavailable");return r.json();}).catch(()=>{masterWordingsPromise=null;return null;});
 return masterWordingsPromise;
}
async function withRequirementText(unit,definition){
  if(!definition)return definition;
  const manifest=await getMasterWordings(),reference=editions.providedReference(definition,manifest);
  const master=editions.masterWording(definition,manifest);
  if(master)return {...master,provided_preamble:reference?.preamble||""};
  if(reference)definition={...definition,provided_reference:reference};
  if(definition.state==='review'||editions.isReportOnly(definition.edition))return definition;
  try{const {data,error}=await client.rpc('get_toolbox_merit_badge_requirement_text',{p_unit_id:unit,p_edition:definition.edition});if(error||data?.edition!==definition.edition||!data.descriptions||typeof data.descriptions!=='object')return definition;
    if(!definition.requirements.every(q=>typeof data.descriptions[q.id]==='string'&&data.descriptions[q.id].trim()))return definition;
    return {...definition,requirements:definition.requirements.map(q=>({...q,description:data.descriptions[q.id]})),hasAuthorizedText:true};
  }catch{return definition;}
}
async function getHistoricalCatalog(){return readPublishedCatalog("./merit-badge-history-v1.json");}
function appendEditionMeta(meta,definition){
  meta.append("Requirement edition: "+definition.effective_from);
  if(editions.isReportOnly(definition.edition))meta.append(" · Scoutbook outstanding numbers only; edition wording requires review.");
  else if(!definition.hasAuthorizedText)meta.append(definition.provided_reference?" · Supplied wording is shown separately because this edition was not verified.":" · This badge edition is not in the supplied wording file.");
}
function appendSuppliedReference(section,definition){
  if(definition?.provided_preamble)section.append(textNode("p","mb-supplied-text",definition.provided_preamble));
  if(!definition?.provided_reference||definition.hasAuthorizedText)return;
  const reference=definition.provided_reference;
  const detail=document.createElement("details");detail.className="mb-catalog-item";detail.open=true;
  detail.append(textNode("summary","","Supplied requirements — edition unverified"),textNode("p","small","Reference from the supplied TXT. Scoutbook progress and saved notes below still use the reported edition."),textNode("div","mb-supplied-text",reference.body));section.append(detail);
}
function status(text,error=false){message("advancement-status",text,error);}
const key=(scout,id)=>scout+"|"+id;
const dirty=()=>fields.some(f=>f.input.value!==f.saved);
const valid=(call,unit,ticket)=>active&&call===seq&&unit===getUnit()&&ticket===getGeneration();
// The database still authorizes every operation. The parent switch is an
// additional local, per-workbook safeguard, never a source of permission.
function mayEditScout(id){
  if(!scopeTargets().some(s=>s.scout_id===id&&s.can_edit===true))return false;
  return rank==="mb-overview"||groups.some(g=>g.scoutId===id&&g.editing);
}
function controls(){
  selector.disabled=loading||writing;
  for(const button of desktopButtons)button.disabled=loading||writing;
  el("scout-study-guide-nav").disabled=loading||writing;
  const awaitingScout=mobileMode&&staff&&!selected;
  for(const b of el("advancement-navigation").querySelectorAll("[data-rank],[data-mb-view],[data-mobile-scout-required]"))b.disabled=loading||writing||awaitingScout;
  for(const root of [holder,titleAction])for(const b of root.querySelectorAll("[data-mb-action]"))b.disabled=loading||writing||!!(b.dataset.mbEditScout&&!mayEditScout(b.dataset.mbEditScout));
  for(const g of groups)if(g.toggle)g.toggle.disabled=loading||writing;
  reload.disabled=loading||writing;
  retry.hidden=!paused;
  retry.disabled=writing||loading;
}
function clearFields(){fields=[];groups=[];holder.replaceChildren();titleAction.replaceChildren();}
function reset(){
  if(guidelinesDialog.open)guidelinesDialog.close();
  showStudyGuide(false);
  seq++;active=false;clearTimeout(timer);timer=null;writing=false;loading=false;paused=false;scouts=[];staff=false;selected="";reviewNote="";
  badgeRows=[];badgeReady=false;officialRows.clear();renderMobileRankProgress();renderBadgeNav();clearFields();selector.replaceChildren(new Option("Select Scout",""));el("advancement-review-choice").hidden=true;status("");controls();
}
function showRank(next){
  rank=next;
  const merit=isMerit(rank),overview=isRankOverview(rank);
  el("advancement-rank-note").hidden=merit||overview; const rankNote=el("advancement-rank-note"); if(!rankNote.dataset.workbookHtml)rankNote.dataset.workbookHtml=rankNote.innerHTML; rankNote.innerHTML=isReference(rank)?'Rank requirements at a glance. <a id="advancement-source" target="_blank" rel="noopener noreferrer">Read the official requirement wording</a>. Scoutbook remains the official advancement record.':rankNote.dataset.workbookHtml;el("advancement-mb-note").hidden=!merit;
  el("advancement-eagle-update").hidden=rank!=="Eagle";
  el("advancement-rank-title").textContent=overview?(desktopButtons.length?"Rank Overview":"My Advancement — Overview"):rank==="mb-overview"?"Merit Badges — Overview":isBadge(rank)?(allBadgeTitles().get(rank.slice(3))||"Merit Badge"):rank;
  if(!merit&&!overview)el("advancement-source").href="https://www.scouting.org/wp-content/uploads/2026/02/3321625-Scouts-BSA-Requirements.pdf#page="+pages[rank];
  markNavigation();
}
function counts(){
  for(const group of groups){const total=group.fields.length,n=group.fields.filter(f=>f.input.value.trim()!=="").length;group.count.textContent=n+" of "+total+" with notes";}
}
function fieldStatus(f,text,error=false){f.note.textContent=text;f.note.dataset.error=String(error);}
function createWorkbookGroup(scout,head,count){
  const authorized=scout.can_edit===true;
  // An authorized editor other than the Scout themselves is a verified
  // linked parent/guardian under the current server-side workbook scope.
  const parent=authorized&&getOwnScoutId?.()!==scout.scout_id;
  const group={scoutId:scout.scout_id,fields:[],count,authorized,parent,editing:authorized&&!parent,toggle:null};
  groups.push(group);
  if(parent){
    const mode=textNode("div","advancement-edit-mode");
    const read=textNode("span","advancement-mode-label","Read-only");
    const toggle=textNode("button","advancement-edit-switch");toggle.type="button";
    toggle.setAttribute("role","switch");toggle.setAttribute("aria-label","Edit "+scout.display_name+"'s workbook");toggle.setAttribute("aria-checked","false");
    const edit=textNode("span","advancement-mode-label","Edit");
    group.toggle=toggle;
    toggle.addEventListener("click",()=>void toggleParentEdit(group));
    mode.append(read,toggle,edit);head.append(mode);
  }
  return group;
}
function applyFieldMode(group,f){
  f.input.readOnly=!group.editing;
  f.input.placeholder=group.editing?f.editPlaceholder:"No notes entered";
  fieldStatus(f,group.editing?(f.input.value?"Saved":""):group.parent?"Read-only":"Review only");
}
function registerField(group,f,editPlaceholder){
  f.editPlaceholder=editPlaceholder;fields.push(f);group.fields.push(f);
  applyFieldMode(group,f);
  if(group.authorized)f.input.addEventListener("input",()=>{
    if(!group.editing||f.input.readOnly)return;
    fieldStatus(f,f.input.value===f.saved?"Saved":"Unsaved");updateSummary();schedule();
  });
}
async function toggleParentEdit(group){
  if(!active||loading||writing||!group.parent||!groups.includes(group))return;
  if(group.editing&&group.fields.some(f=>f.input.value!==f.saved)){
    if(paused){status("Retry Save before switching to Read-only. Your unsaved notes are still here.",true);return;}
    await flush();
    if(!active||!groups.includes(group))return;
    if(paused||group.fields.some(f=>f.input.value!==f.saved)){
      status("Could not save all changes. Retry Save before switching to Read-only.",true);return;
    }
  }
  group.editing=!group.editing;
  group.toggle.setAttribute("aria-checked",String(group.editing));
  for(const f of group.fields)applyFieldMode(group,f);
  updateSummary();
}
function updateSummary(){
  counts();
  if(writing)status("Saving changes...");
  else if(paused)status("Some changes are not saved. Retry or reload after copying your notes.",true);
  else if(dirty())status("Unsaved changes...");
  else status(isReference(rank)||isRankOverview(rank)?"":!scopeTargets().some(s=>s.can_edit===true)?(reviewNote||"Review only — answers cannot be edited."):rank==="mb-overview"||!groups.some(g=>g.editing)?"":"All changes saved.");
  controls();
}
function schedule(){
  clearTimeout(timer);timer=null;
  if(active&&!paused&&!writing&&dirty())timer=setTimeout(()=>{timer=null;void flush();},800);
}
function canLeave(){
  if(!active)return true;
  if(writing||dirty()){
    if(paused){status("Copy your unsaved notes, then Retry Save or Reload before leaving.",true);return false;}
    clearTimeout(timer);timer=null;if(!writing)void flush();
    status("Saving changes. Switch pages once saved.");return false;
  }
  return true;
}
function render(rows,targets){
  clearFields();
  const byKey=new Map(rows.map(r=>[key(r.scout_id,r.requirement_id),r]));
  for(const scout of targets){
    const section=document.createElement("section");section.className="advancement-workbook";
    const head=document.createElement("div");head.className="advancement-workbook-head";
    const title=document.createElement("h3");title.textContent=scout.display_name;
    const count=document.createElement("span");count.className="small";head.append(title);section.append(head);
    const reference=isReference(rank); if(!reference)head.append(count);
    const group=reference?null:createWorkbookGroup(scout,head,count);
    const official=officialFor(scout.scout_id);
    if(official)section.append(SB.rankSummary(official,rank));
    const recorded=official?.rankData.get(rank)?.rows;
    for(const [id,label,prompt] of catalog[rank]){
      const row=document.createElement("div");row.className="advancement-requirement";
      if(reference){const line=textNode("div","sb-requirement-head");line.append(textNode("strong","",id+". "+label+" — "+prompt));const record=recorded?.get(id);if(record?.date){const oldSafety=rank==="Star"&&id==="6b"&&/cyber chip/i.test(record.label);line.append(oldSafety?textNode("span","sb-caution","Older edition: "+record.label+" · "+record.date.label):SB.completion(record.date));}row.append(line);section.append(row);continue;}
      const title=document.createElement("label"),input=document.createElement("textarea"),note=document.createElement("span");
      input.id="advancement-answer-"+scout.scout_id+"-"+id;title.htmlFor=input.id;title.textContent=id+". "+label+" — "+prompt;
      input.rows=3;input.maxLength=6000;
      const existing=byKey.get(key(scout.scout_id,id));input.value=existing?.answer||"";
      note.className="advancement-field-status";
      const f={scout:scout.scout_id,id,input,note,version:existing?.version||0,saved:input.value};registerField(group,f,"Enter optional notes or dates here...");
      const line=textNode("div","sb-requirement-head");line.append(title);const record=recorded?.get(id);if(record?.date){const oldSafety=(rank==="Scout"||rank==="Star")&&id==="6b"&&/cyber chip/i.test(record.label);line.append(oldSafety?textNode("span","sb-caution","Older edition: "+record.label+" · "+record.date.label):SB.completion(record.date));}
      row.append(line,input,note);section.append(row);
    }
    if(recorded){
      const ids=new Set(catalog[rank].map(q=>q[0]));
      const extras=[...recorded.values()].filter(r=>!ids.has(r.id));
      if(extras.length){const box=textNode("div","sb-summary");box.append(textNode("strong","","Other requirements in Scoutbook"));
       for(const r of extras){const line=textNode("div","sb-requirement-head");line.append(textNode("span","",r.id+". "+r.label),r.date?SB.completion(r.date):textNode("span","sb-muted","No date recorded"));box.append(line);}section.append(box);}
    }
    holder.append(section);
  }
  counts();
}
async function readOfficial(targets,call,unit,ticket){
  try{
   const result=await Promise.all(targets.map(async s=>({scout:s.scout_id,...await client.rpc("get_toolbox_scoutbook_advancement",{p_unit_id:unit,p_scout_id:s.scout_id})})));
   if(!valid(call,unit,ticket))return;
   officialRows=new Map(result.filter(x=>!x.error&&x.data).map(x=>[x.scout,SB.model(x.data)]).filter(x=>x[1]));
  }catch{if(valid(call,unit,ticket))officialRows.clear();}
}
async function readBadges(targets,call,unit,ticket){
  try{
    const results=await Promise.all(targets.map(s=>client.from("toolbox_merit_badge_workbooks").select("id,scout_id,badge_key,title,edition,effective_from,source_url,version").eq("unit_id",unit).eq("scout_id",s.scout_id).eq("active",true).limit(200)));
    if(!valid(call,unit,ticket))return false;
    if(results.some(r=>r.error))throw Error("Merit badge access unavailable");
    badgeRows=results.flatMap(r=>r.data||[]);badgeReady=true;renderBadgeNav();return true;
  }catch{
    if(valid(call,unit,ticket)){badgeRows=[];badgeReady=false;renderBadgeNav();}
    return false;
  }
}
function renderRankOverview(targets){
  clearFields();
  for(const scout of targets){
    const section=textNode("section","advancement-workbook rank-overview");
    section.append(textNode("h3","",scout.display_name));
    const official=officialFor(scout.scout_id);
    if(official?.highest){
      const current=textNode("div","rank-overview-current");
      current.append(textNode("span","small","Highest rank recorded"),textNode("strong","",official.highest));
      if(official.next)current.append(textNode("span","small","Next rank: "+official.next));
      section.append(current);
    }
    if(!official)section.append(textNode("p","small","No published Scoutbook advancement data is available for this Scout."));
    else if(official.reported&&official.reported!==official.highest)section.append(textNode("p","sb-caution","Reported current rank differs from rank dates. Verify in Scoutbook."));
    for(const name of Object.keys(catalog)){
      const row=textNode("div","mb-overview-row rank-overview-row");
      const identity=textNode("div","rank-overview-identity");const patch=textNode("span","rank-overview-patch");patch.setAttribute("aria-hidden","true");patch.style.setProperty("--patch-position",(Object.keys(catalog).indexOf(name)*100/6)+"%");const title=textNode("div","mb-row-title rank-overview-title");title.append(textNode("strong","",name));identity.append(patch,title);
      const recorded=official?.rankData.get(name);
      const {done,total}=SB.rankProgress(official,name);
      const earned=recorded?.earned||null;
      const percent=rankPercent(official,name);
      if(earned)title.append(SB.completion(earned));
      else if(total){title.append(textNode("span","small",done+" of "+total+(isReference(name)?" completion items":" dated requirements")));if(isReference(name))title.append(textNode("span","small",SB.rankBadgeText(official,name)));}
      else title.append(textNode("span","small","No requirement rows reported"));
      const meter=textNode("div","rank-overview-meter");
      meter.append(textNode("strong","rank-overview-percent"+(earned?" rank-overview-complete":""),percent===null?"Not reported":percent+"%"));
      if(percent!==null){
        const bar=textNode("progress","sb-progress");bar.max=100;bar.value=percent;
        bar.setAttribute("aria-label",name+" "+percent+" percent complete");meter.append(bar);
      }
      const open=mbButton("Open",()=>void changeRank(name));open.setAttribute("aria-label","Open "+name+" requirements");
      row.append(identity,meter,open);section.append(row);
    }
    section.append(textNode("p","small rank-overview-source",official?official.source+(official.stale?" · Previous published report":"")+" · Percentages reflect recorded Scoutbook completion dates; earned ranks display 100%. Star, Life and Eagle estimates count earned merit badge slots instead of counting requirement 3 twice. Star uses 14 completion items (4 Eagle-required, 2 other badges, 8 other requirement items); Life uses 18 (7, 4, 7); Eagle uses 27 (13, 8, 6). Personal notes and unfinished merit badges do not count. These estimates are not the official Scoutbook percentage.":"Percentages will appear after the Scout's report is published. Personal notes are not counted as completed requirements."));
    holder.append(section);
  }
}
function renderCatalogBrowser(section,scout,available){
  if(!Array.isArray(available)||!available.length)return;
  const browser=document.createElement("details");browser.className="mb-catalog-browser";
  const heading=document.createElement("summary");heading.textContent="Browse Merit Badge Catalog ("+available.length+")";browser.append(heading);
  const controls=textNode("div","mb-catalog-filters");
  const search=document.createElement("input");search.type="search";search.placeholder="Search merit badges";search.setAttribute("aria-label","Search merit badges");
  const type=document.createElement("select");type.setAttribute("aria-label","Filter merit badge type");
  for(const [value,label] of [["all","All badges"],["eagle","Eagle Required"],["elective","Elective"]])type.append(new Option(label,value));
  const progress=document.createElement("select");progress.setAttribute("aria-label","Filter Scout progress");
  for(const [value,label] of [["all","All progress"],["completed","Completed"],["in-progress","In Progress"],["not-started","Not Started"]])progress.append(new Option(label,value));
  controls.append(search,type,progress);browser.append(controls);
  const list=textNode("div","mb-catalog-results");browser.append(list);
  const stateFor=id=>badgeEarned(scout.scout_id,id)?"completed":reportedPartial(scout.scout_id,id)?"in-progress":officialFor(scout.scout_id)&&!officialFor(scout.scout_id).stale?"not-started":"unknown";
  function render(){
    const query=search.value.trim().toLowerCase();list.replaceChildren();
    const matches=available.filter(b=>{
      const eagle=SB.eagle(SB.key(b.id)),state=stateFor(b.id);
      return (!query||b.title.toLowerCase().includes(query))&&(type.value==="all"||(type.value==="eagle"&&eagle)||(type.value==="elective"&&!eagle))&&(progress.value==="all"||progress.value===state);
    });
    if(!matches.length){list.append(textNode("p","small","No merit badges match these filters."));return;}
    for(const badge of matches){
      const item=document.createElement("details");item.className="mb-catalog-item";
      const summary=document.createElement("summary"),eagle=SB.eagle(SB.key(badge.id)),state=stateFor(badge.id);
      summary.textContent=badge.title+" · "+(eagle?"Eagle Required":"Elective")+" · "+({completed:"Completed","in-progress":"In Progress","not-started":"Not Started",unknown:"No current Scoutbook report"}[state]);
      const version=textNode("p","small",badge.provided_reference?"Requirement wording from the supplied TXT; confirm the applicable edition with your counselor.":"Requirement edition: "+badge.effective_from+" · Numbering outline only.");
      const numbers=textNode("div","mb-catalog-numbers");
      if(badge.provided_reference)numbers.append(textNode("div","mb-supplied-text",badge.provided_reference));
      else for(const req of badge.requirements||[]){const line=textNode("div","small","Requirement "+req.number);line.style.marginInlineStart=Math.min(4,Math.max(0,req.depth||0))+"rem";numbers.append(line);}
      item.append(summary,version,numbers);list.append(item);
    }
  }
  for(const control of [search,type,progress])control.addEventListener("input",render);
  render();section.append(browser);
}
function renderOverview(targets,available){
  clearFields();
  for(const scout of targets){
    const own=activeBadgeRows().filter(w=>w.scout_id===scout.scout_id).sort((a,b)=>a.title.localeCompare(b.title));
    const section=textNode("section","advancement-workbook");section.append(textNode("h3","",scout.display_name));
    const guidelines=mbButton("Merit Badge Guidelines",()=>{if(!guidelinesDialog.open)guidelinesDialog.showModal();});
    guidelines.classList.add("mb-guidelines-button");section.append(guidelines);
    const official=officialFor(scout.scout_id);if(official)section.append(SB.badgeSummary(official));
    renderCatalogBrowser(section,scout,available);
    if(!own.length&&![...(official?.badges.values()||[])].some(b=>!b.earned))section.append(textNode("p","small","No merit badges currently in progress."));
    for(const w of own){
      const row=textNode("div","mb-overview-row");const title=textNode("div","mb-row-title");const name=overviewBadgeTitle(w.title,w.badge_key);
      if(scout.can_edit===true&&!reportedPartial(scout.scout_id,w.badge_key))name.append(mbTrash(scout,w));
      title.append(name,textNode("span","small","Requirement edition: "+w.effective_from));const actions=textNode("div","mb-row-actions");
      const recorded=officialBadge(scout.scout_id,w);if(recorded)actions.append(SB.badgeStatus(recorded));
      actions.append(mbButton("Open",()=>void changeRank("mb:"+SB.key(w.badge_key))));
      row.append(title,actions);section.append(row);
    }
    if(official){
      const existing=new Set(own.map(w=>SB.key(w.badge_key)));
      for(const b of [...official.badges.values()].filter(b=>!b.earned&&!existing.has(b.id)).sort((a,b)=>a.title.localeCompare(b.title))){
       const row=textNode("div","mb-overview-row");const title=textNode("div","mb-row-title");title.append(overviewBadgeTitle(b.title,b.id));
       const actions=textNode("div","mb-row-actions");actions.append(SB.badgeStatus(b),mbButton("Open",()=>void changeRank("mb:"+b.id)));row.append(title,actions);section.append(row);
      }
      const completed=[...official.badges.values()].filter(b=>b.earned).sort((a,b)=>a.title.localeCompare(b.title));
      const heading=textNode("div","mb-completed-heading");
      heading.append(textNode("h4","","Completed Merit Badges"));
      const totals=textNode("div","mb-completed-totals");
      const eagleCount=official.required,electiveCount=completed.length-eagleCount;
      totals.append(textNode("span","","("+completed.length+") Total"),textNode("span","mb-eagle-total","("+eagleCount+") Eagle"),textNode("span","","("+electiveCount+") Electives"));
      totals.title="One earned badge per Eagle-required alternative group counts toward Eagle; additional earned badges count as electives.";
      heading.append(totals);section.append(heading);
      if(!completed.length)section.append(textNode("p","small","No completed merit badges recorded."));
      for(const b of completed){
        const row=textNode("div","mb-overview-row");const title=textNode("div","mb-row-title");title.append(eagleBadgeName(textNode("strong","",b.title),b.id));
        const actions=textNode("div","mb-row-actions");actions.append(SB.badgeStatus(b));if(mobileMode)actions.append(textNode("span","mobile-completed-percent","100% complete"));row.append(title,actions);section.append(row);
      }
      if(completed.filter(b=>SB.eagle(b.id)).length>eagleCount)section.append(textNode("p","small","Gold identifies Eagle-required options. Extra badges in the same alternative group count as electives."));
    }
    holder.append(section);
  }
  const foot=textNode("p","small mb-catalog-credit","Requirement structure adapted from Open Scout API (CC BY-NC-SA 4.0). Source details are in the Administration catalog.");
  holder.append(foot);
}
async function mutateBadge(scout,fn,params){
  if(!active||loading||writing||!mayEditScout(scout.scout_id)||!canLeave())return;
  const unit=getUnit(),ticket=getGeneration(),call=++seq;loading=true;controls();status("Updating merit badge workbook...");
  try{
    const {error}=await client.rpc(fn,{p_unit_id:unit,p_scout_id:scout.scout_id,...params});
    if(!valid(call,unit,ticket))return;
    if(error)throw error;
    loading=false;showRank("mb-overview");await loadRank();
  }catch(e){
    if(valid(call,unit,ticket)){status(e?.message==="Merit badge changed; reload before removing"?"Merit badge changed in another session. Reload and try again.":"Unable to update the merit badge. Reload and try again.",true);}
  }finally{if(valid(call,unit,ticket)){loading=false;controls();}}
}
async function removeBadge(scout,w){
  if(!active||loading||writing||!mayEditScout(scout.scout_id)||reportedPartial(scout.scout_id,w.badge_key))return;
  if(!window.confirm("Remove "+w.title+" from "+scout.display_name+"'s workbooks? Previously saved notes are kept and restored if the badge is imported again."))return;
  await mutateBadge(scout,"remove_toolbox_merit_badge",{p_workbook_id:w.id,p_expected_version:w.version});
}
function renderMerit(workbooks,answers,targets){
  clearFields();const byKey=new Map(answers.map(r=>[key(r.workbook_id,r.requirement_id),r]));
  const visible=workbooks.filter(w=>targets.some(s=>s.scout_id===w.scout_id));
  for(const w of visible){
    const scout=targets.find(s=>s.scout_id===w.scout_id);if(!scout)continue;
    const section=textNode("section","advancement-workbook");const head=textNode("div","advancement-workbook-head");const count=textNode("span","small");head.append(textNode("h3","",scout.display_name),count);section.append(head);
    const group=createWorkbookGroup(scout,head,count);
    const record=officialBadge(scout.scout_id,w);if(record){const box=textNode("div","sb-summary");box.append(SB.badgeStatus(record));section.append(box,SB.badgeRemaining(record,w.effective_from));const unmatched=editions.unmatchedCodes(record,w,SB.key(w.badge_key));if(unmatched.length)section.append(textNode("p","sb-caution","Scoutbook requirement numbering needs review: "+unmatched.join(", ")+". The official report and saved notes remain unchanged."));}
    const deadline=editions.deadline(SB.key(w.badge_key));if(deadline){const notice=textNode("p","sb-caution",editions.expired(SB.key(w.badge_key))?"The official completion deadline has passed. Confirm the report with your counselor.":"Official completion deadline: December 31, 2026. Prior work must meet the national eligibility rules. ");section.append(notice);}
    const meta=textNode("p","small");appendEditionMeta(meta,w);meta.append(" · Notes autosave.");section.append(meta);
    appendSuppliedReference(section,w);
    const completedToggle=document.createElement("input");completedToggle.type="checkbox";completedToggle.checked=false;
    const completedLabel=textNode("label","mb-completed-toggle");completedLabel.append(completedToggle,document.createTextNode(" Show Completed Requirements"));
    completedToggle.addEventListener("change",()=>{for(const row of section.querySelectorAll('.mb-requirement[data-completed="true"]'))row.hidden=!completedToggle.checked;});
    section.append(completedLabel);
    if(scout.can_edit===true&&!reportedPartial(scout.scout_id,w.badge_key)){
      if(visible.length===1)titleAction.append(mbTrash(scout,w));
      else{
        // Multiple linked Scouts can share a badge title; keep the remove
        // action inside the correct Scout's workbook to avoid ambiguity.
        const badgeName=textNode("div","mb-title-line");badgeName.append(textNode("strong","",w.title),mbTrash(scout,w));section.insertBefore(badgeName,meta);
      }
    }
    if(w.state==="review"){section.append(textNode("p","sb-caution",w.reason||"Library edition needs review. Existing notes are preserved."));}
    const requirementStates=SB.requirementStates(record,w.effective_from,w.requirements);
    for(const q of w.requirements){
      const row=textNode("div","advancement-requirement mb-requirement");row.dataset.depth=String(Math.min(4,Math.max(0,q.depth||0)));
      const noteId=q.note_id||q.id;
      const inferred=requirementStates.get(q.id),state=w.state==="review"&&inferred==="presumed"?undefined:inferred,existing=byKey.get(key(w.id,noteId));
      const line=textNode("div","sb-requirement-head"),caption="Requirement "+q.number+" — "+(q.description||q.hint);
      const indicator=SB.requirementIndicator(state);
      if(state==="presumed"){
        row.dataset.completed="true";row.hidden=!section.querySelector(".mb-completed-toggle input")?.checked;
        line.append(textNode("strong","",caption));if(indicator)line.append(indicator);row.append(line);
        if(existing?.answer){const previous=document.createElement("textarea");previous.value=existing.answer;previous.readOnly=true;previous.rows=3;previous.setAttribute("aria-label","Saved notes for "+q.number+" (read-only)");row.append(previous,textNode("span","advancement-field-status","Saved notes — complete, read-only"));}
        section.append(row);continue;
      }
      const label=textNode("label","",caption),input=document.createElement("textarea"),note=textNode("span","advancement-field-status");
      input.id="mb-answer-"+w.id+"-"+noteId;label.htmlFor=input.id;input.rows=3;input.maxLength=6000;input.value=existing?.answer||"";
      const f={scout:scout.scout_id,workbook:w.id,id:noteId,input,note,version:existing?.version||0,saved:input.value};registerField(group,f,"Enter optional notes, activity details or dates...");
      line.append(label);if(indicator)line.append(indicator);row.append(line,input,note);section.append(row);
    }
    if(w.state==="review"&&Array.isArray(w.preview)){
      section.append(textNode("h4","","Full library requirement list — "+w.preview_edition),textNode("p","small","Review only. Saved notes above were not moved because the mapping needs verification."));
      const previewStates=SB.requirementStates(record,w.preview_edition,w.preview);
      for(const q of w.preview){const row=textNode("div","advancement-requirement mb-requirement");row.dataset.depth=String(Math.min(4,Math.max(0,q.depth||0)));const line=textNode("div","sb-requirement-head");line.append(textNode("strong","","Requirement "+q.number+" — "+(q.description||q.hint)));const indicator=SB.requirementIndicator(previewStates.get(q.id));if(indicator)line.append(indicator);row.append(line);section.append(row);}
    }
    holder.append(section);
  }
  counts();
}
// Reported partials have already been started in Scoutbook. Use the existing
// workbook import RPC only when an authorized editor opens one. Never use an
// overall percentage to guess requirement completions or replace saved editions.
async function loadMerit(targets,call,unit,ticket){
  if(!badgeReady){status("Merit badge workbooks are not available yet. Reload after the database update.",true);return;}
  if(rank==="mb-overview"){
    let available=null;try{available=await getBrowseCatalog();}catch{}
    if(!valid(call,unit,ticket))return;
    renderOverview(targets,available);updateSummary();if(targets.some(s=>s.can_edit===true)&&!available)status("Merit badge catalog not available; saved workbooks remain available.",true);return;
  }
  const badgeId=SB.key(rank.slice(3));
  const selected=()=>activeBadgeRows().filter(w=>SB.key(w.badge_key)===badgeId);
  let selectedRows=selected();
  const partials=targets.filter(s=>reportedPartial(s.scout_id,badgeId));
  if(!selectedRows.length&&!partials.length){showRank("mb-overview");await loadMerit(targets,call,unit,ticket);return;}
  const missing=partials.filter(s=>!selectedRows.some(w=>w.scout_id===s.scout_id));
  const definitions=new Map(),failed=new Set();
  let catalogUnavailable=false,historyUnavailable=false,current=null,history=null;
  if(missing.length){
    try{current=await getCatalog();}catch{catalogUnavailable=true;}
    if(missing.some(s=>reportedPartial(s.scout_id,badgeId)?.remainingReports?.length)){
      try{history=await getHistoricalCatalog();}catch{historyUnavailable=true;}
    }
    if(!valid(call,unit,ticket))return;
    for(const scout of missing){
      const badge=reportedPartial(scout.scout_id,badgeId);
      let definition=editions.select(current,history,badge,badgeId,SB.key);
      // If the archive was successfully checked but lacks this edition, keep
      // the exact reported outstanding codes editable without guessing text.
      // Do not create a limited immutable workbook while the archive is offline.
      if(!definition&&history&&!catalogUnavailable){
        const latest=current?.find(b=>SB.key(b.id)===badgeId);
        definition=editions.reportOnly(badge,latest?.id||badgeId,latest?.source_url||officialAll);
      }
      if(definition)definitions.set(scout.scout_id,definition);
    }
  }
  let created=false;
  for(const scout of missing){
    if(!valid(call,unit,ticket))return;
    const definition=definitions.get(scout.scout_id),badge=reportedPartial(scout.scout_id,badgeId);
    if(scout.can_edit!==true||!definition||!badge||badge.remainingReports?.length!==1||badge.remainingReports[0].stale||!SB.editionMatches(badge,definition.effective_from))continue;
    try{
      const {data,error}=await client.rpc("import_toolbox_merit_badge",{
        p_unit_id:unit,p_scout_id:scout.scout_id,p_badge_key:definition.id,
        p_title:definition.title,p_edition:definition.edition,p_effective_from:definition.effective_from,
        p_source_url:definition.source_url,p_requirements:definition.requirements
      });
      if(!valid(call,unit,ticket))return;
      if(error||!data?.id)failed.add(scout.scout_id);else created=true;
    }catch{if(!valid(call,unit,ticket))return;failed.add(scout.scout_id);}
  }
  if(created){
    // Never overwrite a previously saved workbook or its notes.
    if(!await readBadges(targets,call,unit,ticket)||!valid(call,unit,ticket)){
      if(valid(call,unit,ticket))status("Unable to reload saved merit badge workbooks. Select Reload to try again.",true);
      return;
    }
    selectedRows=selected();
  }
  const results=await Promise.all(selectedRows.map(async w=>{
    const [detail,answers]=await Promise.all([
      client.rpc("get_toolbox_merit_badge_workbook_library",{p_unit_id:unit,p_scout_id:w.scout_id,p_workbook_id:w.id,p_repair:targets.some(s=>s.scout_id===w.scout_id&&s.can_edit===true)}),
      client.from("toolbox_merit_badge_answers").select("workbook_id,requirement_id,answer,version").eq("unit_id",unit).eq("scout_id",w.scout_id).eq("workbook_id",w.id).limit(400)
    ]);return {detail,answers};
  }));
  if(!valid(call,unit,ticket))return;
  if(results.some(r=>r.detail.error||r.answers.error||!r.detail.data||!Array.isArray(r.detail.data.requirements)))throw Error("Merit badge unavailable");
  const detailed=await Promise.all(results.map(r=>withRequirementText(unit,r.detail.data)));
  if(!valid(call,unit,ticket))return;
  showRank(rank);renderMerit(detailed,results.flatMap(r=>r.answers.data||[]),targets);
  for(const scout of partials){
    if(selectedRows.some(w=>w.scout_id===scout.scout_id))continue;
    const badge=reportedPartial(scout.scout_id,badgeId);if(!badge)continue;
    const definition=await withRequirementText(unit,definitions.get(scout.scout_id));
    if(!valid(call,unit,ticket))return;
    const section=textNode("section","advancement-workbook"),head=textNode("div","sb-summary-head");
    head.append(textNode("h3","",scout.display_name),SB.badgeStatus(badge));
    section.append(head,SB.badgeRemaining(badge,definition?.effective_from));
    const deadline=editions.deadline(badgeId);if(deadline){const notice=textNode("p","sb-caution",editions.expired(badgeId)?"The official completion deadline has passed. Confirm this Scoutbook discrepancy.":"Official completion deadline: December 31, 2026. Prior work must meet national eligibility rules. ");section.append(notice);}
    if(definition&&SB.editionMatches(badge,definition.effective_from)){
      const unmatched=editions.unmatchedCodes(badge,definition,badgeId);if(unmatched.length)section.append(textNode("p","sb-caution","Scoutbook requirement numbering needs review: "+unmatched.join(", ")+". The official report remains unchanged."));
      const note=textNode("p","small");
      appendEditionMeta(note,definition);
      section.append(note);appendSuppliedReference(section,definition);
      if(scout.can_edit===true){
        section.append(textNode("p","sb-caution",failed.has(scout.scout_id)?"Unable to prepare the notes workbook. Select Reload to try again. Existing notes have not been overwritten.":"The notes workbook could not be confirmed. Select Reload to verify before editing."));
      }else section.append(textNode("p","small","Review only — no active notes workbook has been saved for this badge."));
      const completedToggle=document.createElement("input");completedToggle.type="checkbox";completedToggle.checked=false;
      const completedLabel=textNode("label","mb-completed-toggle");completedLabel.append(completedToggle,document.createTextNode(" Show Completed Requirements"));section.append(completedLabel);completedToggle.addEventListener("change",()=>{for(const row of section.querySelectorAll('.mb-requirement[data-completed="true"]'))row.hidden=!completedToggle.checked;});
      const requirementStates=SB.requirementStates(badge,definition.effective_from,definition.requirements);
      for(const q of definition.requirements){
        const row=textNode("div","advancement-requirement mb-requirement");
        row.dataset.depth=String(Math.min(4,Math.max(0,q.depth||0)));if(requirementStates.get(q.id)==="presumed"){row.dataset.completed="true";row.hidden=!completedToggle.checked;}
        const line=textNode("div","sb-requirement-head");line.append(textNode("strong","","Requirement "+q.number+" — "+(q.description||q.hint)));const indicator=SB.requirementIndicator(requirementStates.get(q.id));if(indicator)line.append(indicator);row.append(line);
        section.append(row);
      }
    }else{
      const reference=editions.providedReference({id:badgeId,title:badge.title},await getMasterWordings());if(!valid(call,unit,ticket))return;if(reference)appendSuppliedReference(section,{provided_reference:reference});
      section.append(textNode("p","sb-caution",catalogUnavailable||historyUnavailable?"The current or archived requirement catalog is unavailable. Reload to try again. Scoutbook outstanding numbers are shown above.":"No unambiguous matching edition or usable outstanding requirement codes were found. Confirm the applicable edition with the counselor; no mismatched workbook was created."));
    }
    holder.append(section);
  }
  updateSummary();
}
// The server is the sole authority for editing. Group by its current per-Scout
// permissions and never grant access based on names or the client-side family check.
function applyScope(data){
  staff=data.staff===true;
  scouts=Array.isArray(data.scouts)?data.scouts:[];
  el("advancement-review-choice").hidden=!staff;
  if(staff){
    const editable=scouts.filter(s=>s.can_edit===true);
    const ordered=scouts.slice().sort((a,b)=>a.display_name.localeCompare(b.display_name));
    selector.replaceChildren(new Option("Select Scout",""),...ordered.map(s=>new Option(s.display_name,s.scout_id)));
    selected=scouts.some(s=>s.scout_id===selected)?selected:!mobileMode&&editable.length===1?editable[0].scout_id:"";
    selector.value=selected;
  }else selected="";
}
async function checkReviewReason(unit,scout){
  // Diagnostic only: a family relationship never overrides the server's can_edit.
  const fallback="Review only — editing has not been authorized by the database.";
  const actor=getActor?.();if(!actor||!scout)return fallback;
  try{
    const link=await client.from("member_accounts").select("member_id").eq("unit_id",unit).eq("profile_id",actor).maybeSingle();
    if(link.error||!link.data?.member_id)return fallback+" Your signed-in membership could not be verified.";
    const own=await client.from("members").select("display_name,member_type,active").eq("unit_id",unit).eq("id",link.data.member_id).maybeSingle();
    if(own.error||!own.data||!own.data.active||own.data.member_type!=="adult")return fallback+" Your active adult membership could not be verified.";
    const family=await client.from("family_relationships").select("relationship_type").eq("unit_id",unit).eq("adult_member_id",link.data.member_id).eq("scout_member_id",scout.scout_id).in("relationship_type",["parent","guardian"]).limit(1).maybeSingle();
    if(family.error)return fallback+" The parent/guardian link could not be checked.";
    if(family.data)return "Review only — your family link is confirmed, but the database did not grant editing. Reload to recheck permissions.";
    return "Review only — "+own.data.display_name+" is not linked as a parent or guardian of the selected Scout.";
  }catch{return fallback;}
}
async function loadRank(){
  const unit=getUnit(),ticket=getGeneration(),call=++seq;
  clearFields();officialRows.clear();renderMobileRankProgress();paused=false;loading=true;reviewNote="";
  // Remove the previous Scout's cards immediately while the new scope is verified.
  if(mobileMode){badgeRows=[];badgeReady=false;renderBadgeNav();}
  controls();status("Checking workbook access...");
  try{
    const {data,error}=await client.rpc("get_toolbox_advancement_access",{p_unit_id:unit});
    if(!valid(call,unit,ticket))return;
    if(error||!data||!Array.isArray(data.scouts))throw Error("Workbook access unavailable");
    applyScope(data);
    const targets=scopeTargets();
    if(!targets.length){badgeRows=[];badgeReady=false;renderBadgeNav();status(staff?"Select a Scout.":"No linked active Scout workbook is available.");return;}
    if(!isReference(rank)&&!isRankOverview(rank)&&staff&&targets.every(s=>s.can_edit!==true)){
      reviewNote=await checkReviewReason(unit,targets[0]);
      if(!valid(call,unit,ticket))return;
    }
    status("Loading workbook...");
    await readOfficial(targets,call,unit,ticket);if(!valid(call,unit,ticket))return;
    renderMobileRankProgress(true);
    await readBadges(targets,call,unit,ticket);if(!valid(call,unit,ticket))return;
    if(isRankOverview(rank)){renderRankOverview(targets);updateSummary();return;}
    if(isMerit(rank)){await loadMerit(targets,call,unit,ticket);return;}
    if(isReference(rank)){render([],targets);updateSummary();return;}
    const results=await Promise.all(targets.map(s=>client.from("toolbox_advancement_answers").select("scout_id,requirement_id,answer,version").eq("unit_id",unit).eq("scout_id",s.scout_id).eq("rank_name",rank).eq("requirement_edition",2025)));
    if(!valid(call,unit,ticket))return;
    const failure=results.find(r=>r.error);if(failure)throw failure.error;
    render(results.flatMap(r=>r.data||[]),targets);updateSummary();
  }catch(e){if(valid(call,unit,ticket))status("Unable to verify access or load workbook. Reload to try again.",true);}
  finally{if(valid(call,unit,ticket)){loading=false;controls();}}
}
async function open(next="rank-overview",preserve=""){
  reset();active=true;const guide=next==="study-guide";showRank(guide?"rank-overview":next);selected=preserve;
  if(!getUnit())return;if(guide){showStudyGuide(true);return;}await loadRank();
}
async function changeRank(next){
  if(!active||loading||(mobileMode&&staff&&!selected)||(!Object.hasOwn(catalog,next)&&!isRankOverview(next)&&next!=="mb-overview"&&(!isBadge(next)||!allBadgeTitles().has(next.slice(3))))||(!guideOpen&&!desktopPlaybookOpen&&next===rank)||!canLeave())return;
  if(guideOpen||desktopPlaybookOpen)showStudyGuide(false);
  showRank(next);await loadRank();
}
async function flush(){
  if(!active||writing||paused||loading||!scopeTargets().some(s=>s.can_edit===true))return;
  clearTimeout(timer);timer=null;
  const unit=getUnit(),ticket=getGeneration(),call=seq;writing=true;updateSummary();
  try{
    while(valid(call,unit,ticket)){
      const f=fields.find(f=>mayEditScout(f.scout)&&!f.input.readOnly&&f.input.value!==f.saved);
      if(!f)break;
      const value=f.input.value;fieldStatus(f,"Saving...");
      const args={p_unit_id:unit,p_scout_id:f.scout,p_requirement_id:f.id,p_answer:value,p_expected_version:f.version};
      const {data,error}=f.workbook?await client.rpc("save_toolbox_merit_badge_answer",{...args,p_workbook_id:f.workbook}):await client.rpc("save_toolbox_advancement_answer",{...args,p_rank_name:rank});
      if(!valid(call,unit,ticket))return;
      if(error||!Number.isInteger(data?.version)){
        paused=true;
        fieldStatus(f,error?.message==="Workbook answer changed; reload before saving"?"Changed by another user. Copy your notes before reloading.":"Save failed — your notes remain here.",true);
        break;
      }
      f.version=data.version;f.saved=value;fieldStatus(f,f.input.value===value?"Saved":"Unsaved");
    }
  }catch(e){if(valid(call,unit,ticket))paused=true;}
  finally{if(valid(call,unit,ticket)){writing=false;updateSummary();schedule();}}
}
for(const button of desktopButtons)button.addEventListener("click",()=>{
  if(button.disabled)return;
  const view=button.dataset.advancementView;
  if(view==="playbook")openDesktopPlaybook();
  else void changeRank(view==="rank"?"rank-overview":"mb-overview");
});
el("scout-study-guide-nav").addEventListener("click",openStudyGuide);
el("mb-guidelines-close").addEventListener("click",()=>guidelinesDialog.close());
el("mb-guidelines-close-bottom").addEventListener("click",()=>guidelinesDialog.close());
el("advancement-badge-navigation").addEventListener("click",e=>{const b=e.target.closest("button[data-mb-view]");if(b&&!b.disabled)void changeRank(b.dataset.mbView);});
selector.addEventListener("change",()=>{if(!staff||!canLeave()){selector.value=selected;return;}selected=selector.value;void loadRank();});
retry.addEventListener("click",()=>{if(active&&scopeTargets().some(s=>s.can_edit===true)){paused=false;void flush();}});
reload.addEventListener("click",()=>{if(writing)return;if(dirty()&&!window.confirm("Discard unsaved changes? Copy any notes you want to keep before reloading."))return;void open(rank,selected);});
window.addEventListener("beforeunload",e=>{if(active&&(writing||dirty())){e.preventDefault();e.returnValue="";}});
reset();return{open,changeRank,reset,canLeave};
};
