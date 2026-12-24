// Stage a user-supplied requirements document for edition review; never publish it.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const normalize = value => value.trim().replace(/\s+/g, " ").replace(/[\u00ad\u0007]/g, "");
const aliases = new Map([
  ["Fly-Fishing", "Fly Fishing"], ["Signs, Signals, and Codes", "Signs, Signals and Codes"]
]);
function stage(source, current, history) {
  const all = [...current.badges, ...history.badges];
  const titles = new Set(all.map(b => b.title));
  for (const t of ["Indian Lore", "Citizenship in Society", ...aliases.keys()]) titles.add(t);
  const rows = source.replace(/\f/g, "\n").split(/\r?\n/);
  const blocks = [];
  let block = null;
  for (let i = 0; i < rows.length; i++) {
    let line = normalize(rows[i]);
    if (line === "Fish and Wildlife" && normalize(rows[i+1] || "") === "Management") {
      line = "Fish and Wildlife Management"; i++;
    }
    if (titles.has(line)) {
      block = {title:line, lines:[]}; blocks.push(block); continue;
    }
    if (block && !/^[A-Z]$/.test(line)) block.lines.push(rows[i]);
  }
  const seen = new Set();
  const badges = blocks.map(({title,lines}) => {
    if (seen.has(title)) throw Error("Duplicate badge heading: " + title);
    seen.add(title);
    const body = lines.join("\n").trim();
    const requirements = [];
    let top = "", letter = "", last = null, preamble = [];
    let ambiguous = false;
    for (const row of lines) {
      const l = normalize(row);
      const n = l.match(/^(\d+)\.\s*(.*)$/);
      const a = l.match(/^\(([a-z])\)\s*(.*)$/);
      const sub = l.match(/^\((\d+)\)\s*(.*)$/);
      let code, wording;
      if (n) { top=n[1]; letter=""; code=top; wording=n[2]; }
      else if (a && top) { letter=a[1]; code=top+letter; wording=a[2]; }
      else if (sub && top && letter) { code=top+letter+"("+sub[1]+")"; wording=sub[2]; }
      else if (last) { last.lines.push(row); continue; }
      else { preamble.push(row); continue; }
      if (requirements.some(q=>q.number===code)) ambiguous=true;
      last={number:code,lines:[wording]}; requirements.push(last);
    }
    if (!requirements.length) throw Error("No numbered requirements: "+title);
    const name=aliases.get(title)||title;
    const matching=all.filter(b=>b.title===name);
    const codes=requirements.map(q=>q.number);
    const candidates=ambiguous?[]:matching.filter(b=>JSON.stringify(b.requirements.map(q=>q.number))===JSON.stringify(codes));
    return {title, catalog_title:name, version_status:"unverified", effective_from:null, cutoff:null,
      body, preamble:preamble.join("\n").trim(), requirements:requirements.map(q=>({number:q.number,text:q.lines.join("\n").trim()})),
      duplicate_numbering:ambiguous,
      edition_candidates:candidates.map(b=>({edition:b.edition, current:current.badges.some(c=>c.edition===b.edition), requirement_ids:b.requirements.map(q=>q.id)})),
      review_status: candidates.length===1?"verify-wording-and-edition":candidates.length>1?"ambiguous-edition":"manual-structure-review"};
  });
  const missing=current.badges.filter(b=>!badges.some(s=>s.catalog_title===b.title)).map(b=>b.title);
  return {schema:1, status:"pending-review", source_sha256:crypto.createHash("sha256").update(source).digest("hex"),
    badges, missing_current_badges:missing,
    summary:{badges:badges.length, requirements:badges.reduce((n,b)=>n+b.requirements.length,0),
      unique_structure_candidates:badges.filter(b=>b.edition_candidates.length===1).length,
      ambiguous_editions:badges.filter(b=>b.edition_candidates.length>1).length,
      unmatched_structures:badges.filter(b=>!b.edition_candidates.length).length}};
}
module.exports = {stage};
if(require.main===module){
  const [input,output]=process.argv.slice(2);
  if(!input||!output)throw Error("Usage: node scripts/stage_merit_badge_requirements.cjs INPUT.txt PRIVATE-OUTPUT.json");
  // The staged text must stay outside the web root and repository until edition and rights review.
  const repo=path.resolve(__dirname,"..");
  const destination=path.resolve(output);
  const relative=path.relative(repo,destination);
  if(relative===""||(!relative.startsWith(".."+path.sep)&&relative!==".."&&!path.isAbsolute(relative)))throw Error("Stage output outside the repository.");
  const result=stage(fs.readFileSync(input,"utf8"),require("../docs/merit-badge-catalog-v1.json"),require("../docs/merit-badge-history-v1.json"));
  fs.mkdirSync(path.dirname(destination),{recursive:true});
  fs.writeFileSync(destination,JSON.stringify(result,null,2)+"\n");
  console.log(JSON.stringify({summary:result.summary,missing_current_badges:result.missing_current_badges},null,2));
}
