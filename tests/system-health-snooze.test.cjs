const test=require('node:test');
const assert=require('node:assert/strict');
const {eligible,activeSnooze,maxDuration}=require('../docs/system-health-snooze-v1.js');
const now='2026-12-14T22:15:00Z',unit='unit-120';
const advisory={kind:'provider-advisory',provider:'cloudflare',incident_id:'incident-1',episode_id:'episode-1',impact:'minor',affects_monitored_service:false,active:true,fresh:true};
const record={unit_id:unit,provider:advisory.provider,incident_id:advisory.incident_id,episode_id:advisory.episode_id,impact:advisory.impact,snoozed_by:'admin-1',snoozed_at:now,expires_at:'2026-12-21T22:15:00Z',revoked_at:null};
const match=(a=advisory,r=[record],u=unit,t=now)=>activeSnooze(a,r,u,t);
test('only a current unrelated minor or maintenance advisory is eligible',()=>{
 for(const provider of ['github','cloudflare','supabase','brevo'])assert.equal(eligible({...advisory,provider}),true);
 assert.equal(eligible({...advisory,impact:'maintenance'}),true);
 for(const change of [{kind:'outage'},{kind:'security'},{kind:'quota'},{kind:'deployment'},{impact:'critical'},{impact:'major'},{affects_monitored_service:true},{affects_monitored_service:null},{active:false},{fresh:false},{incident_id:null},{episode_id:null},{provider:'unknown'}])assert.equal(eligible({...advisory,...change}),false);
});
test('matching unit, incident, episode and impact share an active snooze',()=>{
 assert.equal(match(),record);
 assert.equal(match(advisory,[record],'unit-121'),null);
 assert.equal(match({...advisory,provider:'github'}),null);
 assert.equal(match({...advisory,incident_id:'incident-2'}),null);
 assert.equal(match({...advisory,episode_id:'episode-2'}),null);
 assert.equal(match({...advisory,impact:'maintenance'}),null);
});
test('expiration, unsnooze, worsening, stale or resolved incidents show again',()=>{
 assert.equal(match(advisory,[record],unit,record.expires_at),null);
 assert.equal(match(advisory,[{...record,revoked_at:now}]),null);
 for(const change of [{impact:'major'},{impact:'critical'},{affects_monitored_service:true},{fresh:false},{active:false}])assert.equal(match({...advisory,...change}),null);
});
test('malformed or ambiguous data never hides an advisory',()=>{
 assert.equal(match(advisory,[record,record]),null);
 assert.equal(match(advisory,null),null);
 assert.equal(match(advisory,[record],unit,'bad-time'),null);
 for(const change of [{snoozed_at:'2026-12-15T22:15:00Z'},{expires_at:'2027-01-14T22:15:00Z'},{expires_at:'bad-time'},{expires_at:now},{revoked_at:undefined},{snoozed_by:null}])assert.equal(match(advisory,[{...record,...change}]),null);
 const limit=new Date(Date.parse(now)+maxDuration).toISOString();
 assert.ok(match(advisory,[{...record,expires_at:limit}]));
});
