export type AgendaFile = { id: string; name: string };
export function agendaYearMonth(name: string): {year:string;month:number}|null {
 const m=name.trim().match(/^(0?[1-9]|1[0-2])\s+PLC\s+Agenda\s+(20\d{2})$/i);
 return m ? {year:m[2],month:Number(m[1])} : null;
}
export function archiveYears(folderYears: string[], direct: AgendaFile[]): string[] {
 return [...new Set([...folderYears,...direct.flatMap(f=>{
  const parsed=agendaYearMonth(f.name); return parsed?[parsed.year]:[];
 })])].sort((a,b)=>b.localeCompare(a));
}
