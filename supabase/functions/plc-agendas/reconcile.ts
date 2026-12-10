// Match exact content across reordering. Ambiguous duplicates are never silently
// paired: the caller must resolve those and confirm removals before saving.
export type AgendaItem = { id: string; text: string; notes: string; source: "agenda" | "manual" };
export type IncomingItem = { text: string };
export type AgendaReconciliation = {
  items: AgendaItem[];
  removed: AgendaItem[];
  ambiguous: string[];
};
export function reconcileAgenda(existing: AgendaItem[], incoming: IncomingItem[], newId: () => string): AgendaReconciliation {
  const agenda=existing.filter(item=>item.source==="agenda");
  const manual=existing.filter(item=>item.source==="manual");
  const oldByText=new Map<string,AgendaItem[]>();
  const counts=new Map<string,number>();
  for(const item of agenda) oldByText.set(item.text,[...(oldByText.get(item.text)||[]),item]);
  for(const item of incoming) counts.set(item.text,(counts.get(item.text)||0)+1);
  const ambiguous=[...counts].filter(([text,n])=>n>1 || (oldByText.get(text)?.length||0)>1).map(([text])=>text);
  const ambiguousSet=new Set(ambiguous), used=new Set<string>();
  const items=incoming.map(({text})=>{
    const match=ambiguousSet.has(text)?undefined:oldByText.get(text)?.[0];
    if(match){used.add(match.id);return {...match};}
    return {id:newId(),text,notes:"",source:"agenda" as const};
  });
  return {items:[...items,...manual],removed:agenda.filter(item=>!used.has(item.id)),ambiguous};
}
