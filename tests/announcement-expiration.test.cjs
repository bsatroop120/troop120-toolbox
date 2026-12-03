const {activeAsset}=require("./active-assets.cjs");
const assert=require("node:assert/strict"),test=require("node:test"),fs=require("node:fs"),vm=require("node:vm");
const code=fs.readFileSync("docs/"+activeAsset("announcement-expiration","js"),"utf8");const ctx={Intl,Date};vm.runInNewContext(code,ctx);const r=ctx.BasecampAnnouncementRules;
test("optional expiration, exact boundary and next deadline",()=>{const now=Date.parse("2026-12-03T01:00:00Z");const rows=[{id:1,expires_at:null},{id:2,expires_at:"2026-12-03T00:00:00Z"},{id:3,expires_at:"2026-12-03T01:00:00Z"},{id:4,expires_at:"2026-12-03T02:00:00Z"}];assert.equal(r.active(rows,now).map(x=>x.id).join(","),"1,4");assert.equal(r.nextExpiry(rows,now),Date.parse(rows[3].expires_at));assert.equal(r.nextExpiry(rows,Date.parse(rows[3].expires_at)),null);});
test("expiration edit fields use Eastern Time, with daylight saving",()=>{assert.equal(r.localValue("2026-12-03T01:45:00Z"),"2026-12-02T20:45");assert.equal(r.localValue("2027-07-01T14:30:00Z"),"2027-07-01T10:30");assert.equal(r.localValue(null),"");assert.equal(r.localValue("2027-01-01T05:00:00Z"),"2027-01-01T00:00");});
test("UI includes optional field, guarded save and expiry timer",()=>{const h=fs.readFileSync("docs/index.html","utf8"),a=fs.readFileSync("docs/"+activeAsset("app-email-auth","js"),"utf8");assert.ok(h.includes('id="announcement-expiration" type="datetime-local"'));assert.ok(h.includes(activeAsset("app-email-auth","js")));assert.ok(a.includes("save_toolbox_announcement"));assert.ok(a.includes("p_expected_expires_at"));assert.ok(a.includes("dashboard.announcements(announcementRules.active"));assert.ok(a.includes("clearAnnouncementExpiryTimer"));});

test("Active and expired announcements render into distinct sections, active first",()=>{
 const h=fs.readFileSync("docs/index.html","utf8"),a=fs.readFileSync("docs/"+activeAsset("app-email-auth","js"),"utf8");
 const active=h.indexOf('id="announcement-admin-list"'),expired=h.indexOf('id="announcement-expired-list"');assert.ok(active>=0&&expired>active);assert.ok(h.slice(active,expired).includes("</section>"));
 assert.ok(a.includes('["Active",activeRows,activeList,"announcement-list-heading"'));assert.ok(a.includes('["Expired",expiredRows,expiredList,"announcement-expired-heading"'));
 assert.ok(a.includes("activeList.replaceChildren();expiredList.replaceChildren()"));assert.ok(a.includes('["announcement-admin-list","announcement-expired-list"]'));
 const rows=[{id:1,expires_at:null},{id:2,expires_at:"2026-12-03T12:00:00Z"}];const now=Date.parse(rows[1].expires_at);assert.equal(r.active(rows,now).map(x=>x.id).join(","),"1");assert.equal(rows.filter(x=>!r.isActive(x,now)).map(x=>x.id).join(","),"2");
});
