// Calculate only from recorded roster snapshots. The caller must explicitly
// classify activity kind, completion, and the reporting interval.
export type RecordedActivity = {
  date: string;
  kind: "meeting" | "event";
  cancelled: boolean;
  recorded: boolean;
  roster: { memberId: string; patrolId: string | null; status: "present" | "absent" | "excused" | "unmarked" }[];
};
export type Participation = { present: number; eligible: number; percent: number | null };
export function participation(activities: RecordedActivity[], options: {
  start: string; end: string; memberId?: string; patrolId?: string; kind: "meeting" | "event";
}): Participation {
  let present=0,eligible=0;
  for(const activity of activities){
    if(activity.cancelled || !activity.recorded || activity.kind!==options.kind || activity.date<options.start || activity.date>options.end) continue;
    for(const row of activity.roster){
      if(options.memberId && row.memberId!==options.memberId || options.patrolId && row.patrolId!==options.patrolId || row.status==="unmarked") continue;
      eligible++;
      if(row.status==="present") present++;
    }
  }
  return {present,eligible,percent:eligible ? Math.round(1000*present/eligible)/10 : null};
}
