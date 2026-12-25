"use strict";
// Derive study prompts from the private source and the exact numbered source tree.
// Output contains only action cues, concepts and numeric constraints.
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
function prompt(input,choose){
 const t=input.replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim();
 const verbs={explain:"Explain",describe:"Describe",discuss:"Discuss",demonstrate:"Demonstrate",show:"Show",identify:"Identify",list:"List",earn:"Earn",make:"Make",prepare:"Prepare",plan:"Plan",create:"Create",visit:"Visit",write:"Write",give:"Give",draw:"Draw",participate:"Participate",compare:"Compare",tell:"Outline",find:"Find",research:"Research",practice:"Practice",build:"Build",perform:"Perform",complete:"Complete",choose:"Choose",select:"Select",record:"Record",keep:"Track",name:"Name",do:"Do",read:"Read",attend:"Attend",take:"Take",learn:"Learn",report:"Report",design:"Design",teach:"Teach",talk:"Discuss",interview:"Interview",collect:"Collect",use:"Use",meet:"Meet",present:"Present",cook:"Cook",swim:"Swim",hike:"Hike",obtain:"Obtain",develop:"Develop",bring:"Bring",test:"Test",observe:"Observe",label:"Label",construct:"Build",locate:"Locate",measure:"Measure",define:"Define",review:"Review",organize:"Organize",try:"Try",work:"Work",carry:"Carry",serve:"Serve"};
 const actions=Array.from(t.matchAll(/\b[a-z]+\b/gi),m=>Object.hasOwn(verbs,m[0].toLowerCase())?verbs[m[0].toLowerCase()]:null).filter(Boolean);
 const limits=[...t.matchAll(/\b(?:(?:at least|at most|no more than|no less than|any|each of|up to|minimum of|maximum of|one of|for|within|over|every)\s+)?(?:\d+(?:[.,:/–-]\d+)*|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|ninety|hundred|both|all)(?:\s+(?:of the following|consecutive|calendar|continuous|total|additional|different|separate|more|days?|hours?|minutes?|seconds?|weeks?|months?|years?|miles?|yards?|feet|meters?|kilometers?|nights?|times?|meals?|examples?|options?|activities|people|trips?|locations?|outings?|percent|pounds?|points?|items?|ways?|types?|kinds?|requirements?)){0,3}\b/gi)].map(m=>m[0]).filter(s=>!/^all$/i.test(s));
 const skip=new Set(("a an and as at are be been before by can could during each either for from have has if in into is it its of on or other that the their them then there these this those through to using was what when where which who why will with you your yourself about after also any both all following how include including should must may would they some such important two three four five six seven eight nine ten one more least than different counselor counselors requirement requirements merit badge discuss example examples approved following under does out used following permission following most while same following following").split(" "));

 const acts=[...new Set(actions)].filter(a=>a!=="Do"&&a!=="Use").slice(0,4);
 const qualifiers=[/\b(?:all of the following|do all|complete all)\b/i.test(t)?"all steps":null,choose>0?"choose "+choose:null,/\bwith (?:your |the )?counselor\b/i.test(t)?"with counselor":null,/\b(?:permission|approval|approved)\b/i.test(t)?"approval required":null,...new Set(limits)].filter(Boolean);
 // Keep adjacent nouns together. Separate independent tasks and preserve constraints.
 const chunks=[],seen=new Set();let phrase=[];
 function flush(){
  const value=phrase.join(" ");phrase=[];
  if(value&&!seen.has(value)){chunks.push(value);seen.add(value);}
 }
 for(const word of t.toLowerCase().match(/[a-z][a-z'-]*|[,.:;!?]/g)||[]){
  if(skip.has(word)||Object.hasOwn(verbs,word)||word.length<2){flush();continue;}
  if(!seen.has(word))phrase.push(word);
  if(phrase.length===3)flush();
 }
 flush();
 const topics=chunks.filter(x=>!["know","need","able","way","based","might","likely","encounter","participating","understand","ask","about","following","involve","relate","discussion","questions","yourself","see"].includes(x)).slice(0,6).join(" • ");
 const label=acts.join(" / ")||(choose?"Select":/do the following/i.test(t)?"Complete the steps below":"Study");
 return [label+(topics?" — "+topics:""),...qualifiers.filter(x=>!choose||!/of the following/i.test(x))].join(" | ");
}
module.exports={prompt};
if(require.main===module){
 const dir=process.argv[2],source=JSON.parse(fs.readFileSync(path.join(dir,"requirements-review-source-verified.json"),"utf8"));
 assert.equal(require("crypto").createHash("sha256").update(fs.readFileSync(path.join(dir,"MB Req list edited.txt"))).digest("hex"),source.source_sha256);
 const normalize=s=>s.toLowerCase().replace(/[^a-z0-9]/g,"");
 const txt=new Map(source.badges.map(b=>[normalize(b.catalog_title),b]));
 const editions={};let matched=0,total=0;
 for(const name of ["catalog","history"])for(const b of require("../docs/merit-badge-"+name+"-v1.json").badges){
 const nodes=[],walk=rows=>rows.forEach(r=>{nodes.push(r);walk(r.children||[]);});
 walk(JSON.parse(fs.readFileSync(path.join(dir,"pinned-structure/data/requirement-sets",b.edition+".json"),"utf8")).requirements);
 assert.equal(nodes.length,b.requirements.length);
 const supplied=txt.get(normalize(b.title)),rows={};
 b.requirements.forEach((q,i)=>{
 const n=nodes[i],sourceRows=supplied?.requirements.filter(r=>r.number===q.number)||[];
 assert.equal((n.number||q.id).trim(),q.number);
 let t=String(n.text||"");
 if(sourceRows.length===1&&normalize(sourceRows[0].text)===normalize(t)&&t.trim()){t=sourceRows[0].text;matched++;}
 let cue=prompt(t,n.choose);if(cue.length<10&&n.children?.length)cue+=" the items below";if(!t.trim()||cue==="Study")cue=q.hint;assert(cue&&cue!==t);
 rows[q.id]=[q.number,cue];total++;
 });
 editions[b.edition]={badge:b.id,date:b.effective_from,url:b.source_url,rows};
 }
 fs.writeFileSync("docs/merit-badge-study-v1.json",JSON.stringify({schema:1,editions})+"\n");
 console.log({total,matched,editions:Object.keys(editions).length},Object.values(editions["cooking-2025"].rows).slice(7,9));
}