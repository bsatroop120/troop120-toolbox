import type { AgendaBlock } from "./document_parser.ts";
export type SectionKey = "opening" | "attendance" | "reports" | "events" | "meetings" | "old" | "new" | "spl" | "scoutmaster" | "unclassified";
export type AgendaSection = { key: SectionKey; blocks: AgendaBlock[] };
const headings: [SectionKey,RegExp][]=[
 ["opening",/^opening\b/i],
 ["attendance",/^attendance\b/i],
 ["reports",/^leadership\s+position\s+(?:plc\s+)?reports?\b/i],
 ["events",/^(?:event\s+planning|upcoming\s+events)\b/i],
 ["meetings",/^troop\s+meeting\s+layout\b/i],
 ["old",/^old\s+business\b/i],
 ["new",/^new\s+business\b/i],
 ["spl",/^(?:senior\s+patrol\s+leader|spl)\s+report\b/i],
 ["scoutmaster",/^scoutmaster(?:'s)?\s+minute\b/i]
];
export function groupAgendaSections(blocks: AgendaBlock[]): { sections: AgendaSection[]; warnings: string[] } {
 const sections: AgendaSection[]=[];
 const warnings:string[]=[];
 let current:AgendaSection|undefined;
 const seen=new Set<SectionKey>();
 for(const block of blocks){
  // A section title is a top-level list entry. Content after a soft line break
  // remains part of the original block, including instructions below the title.
  const first=block.text.split(/[\n\u000b]/,1)[0].trim();
  const heading=block.kind==='paragraph' && block.nestingLevel===0 ? headings.find(([,pattern])=>pattern.test(first)) : undefined;
  if(heading){
   if(seen.has(heading[0])) warnings.push(`Repeated section heading at ${block.path}`);
   seen.add(heading[0]);current={key:heading[0],blocks:[]};sections.push(current);
  } else if(current && block.kind==='paragraph' && block.nestingLevel===0 && first) {
   warnings.push(`Unrecognized top-level item at ${block.path}`);
  }
  if(!current){ current={key:"unclassified",blocks:[]};sections.push(current); }
  current.blocks.push(block);
 }
 for(const [key] of headings) if(!seen.has(key)) warnings.push(`Section not recognized: ${key}`);
 return {sections,warnings};
}
