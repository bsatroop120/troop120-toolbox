const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const app = fs.readFileSync(path.join(root, "docs/advancement-v38.js"), "utf8");
const html = fs.readFileSync(path.join(root, "docs/index.html"), "utf8");

test("merit badge workbooks cannot be manually started from My Advancement", () => {
  assert.doesNotMatch(app, /promptImport|confirmImport|mb-import-/);
  assert.doesNotMatch(html, /id="mb-import-dialog"|id="mb-import-confirm"|Import for preparation/);
  assert.match(app, /const partials=targets\.filter\(s=>reportedPartial\(s\.scout_id,badgeId\)\)/);
  assert.match(app, /client\.rpc\("import_toolbox_merit_badge"/);
});

test("catalog browsing filters Scoutbook progress without creating records", () => {
  assert.match(app, /Browse Merit Badge Catalog/);
  assert.match(app, /\[\["all","All badges"\],\["eagle","Eagle Required"\],\["elective","Elective"\]\]/);
  assert.match(app, /\[\["all","All progress"\],\["completed","Completed"\],\["in-progress","In Progress"\],\["not-started","Not Started"\]\]/);
  assert.match(app, /badgeEarned\(scout\.scout_id,id\).*reportedPartial\(scout\.scout_id,id\)/);
});

test("completed workbook requirements are hidden by default and remain available on request", () => {
  assert.match(app, /Show Completed Requirements/);
  assert.match(app, /completedToggle\.checked=false/);
  assert.match(app, /row\.dataset\.completed="true";row\.hidden=!section\.querySelector/);
});

test("merit badge guidance remains accessible and states the troop procedure", () => {
  assert.match(html, /id="mb-guidelines-dialog"/);
  assert.match(html, /Discuss the merit badge with the Scoutmaster and receive approval before beginning/);
  assert.match(html, /only after it appears in an uploaded Scoutbook Merit Badge Report/);
});

test("Source catalog entries are browse-only until approved, and discrepancies stay visible",()=>{assert.match(app,/getBrowseCatalog/);assert.match(app,/pending_review:true/);assert.match(app,/Scoutbook requirement numbering needs review/);assert.match(html,/id="mb-report-discrepancy"/);assert.match(html,/Verified version deadlines/);});

test('reviewed 2026 additions have unique nested numbering and public references',()=>{const data=require('../docs/merit-badge-2026-reference-v1.json');assert.deepEqual(data.badges.map(b=>b.requirements.length),[33,42,51]);assert.equal(data.changed_badges.includes('Swimming'),true);for(const b of data.badges){assert.equal(b.effective_from,'2026');assert.equal(new Set(b.requirements.map(q=>q.id)).size,b.requirements.length);assert.match(b.reference_url,/^https:\/\/scoutmasterbucky\.com\//);}assert.equal(data.badges[1].requirements.find(q=>q.number==='2b(1)').id,'2.2.1');});
