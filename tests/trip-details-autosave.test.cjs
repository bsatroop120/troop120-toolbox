"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const createAutosave = require("../docs/trip-details-autosave-v1.js");

test("Trip Details sends edits in order with the version returned by the previous save", async () => {
 const calls = [];
 let resolveFirst;
 const autosave = createAutosave({
  version: 3,
  save(version, changes) {
   calls.push({ version, changes });
   if (version === 3) return new Promise(resolve => { resolveFirst = resolve; });
   return version + 1;
  }
 });
 autosave.set("notes", "");
 const completion = autosave.flush();
 await Promise.resolve();
 autosave.reset("notes");
 assert.equal(autosave.hasUnsavedChanges(), true);
 resolveFirst(4);
 assert.equal(await completion, true);
 assert.equal(autosave.hasUnsavedChanges(), false);
 assert.deepEqual(calls, [
  { version: 3, changes: [{ field: "notes", value: "", reset: false }] },
  { version: 4, changes: [{ field: "notes", reset: true }] }
 ]);
});

test("Trip Details retains the newest unsaved edits after a version conflict", async () => {
 const calls = [];
 const statuses = [];
 const autosave = createAutosave({
  version: 7,
  onStatus: status => statuses.push(status),
  save(version, changes) {
   calls.push({ version, changes });
   if (calls.length === 1) throw Object.assign(new Error("Version conflict"), { code: "40001" });
   return 8;
  }
 });
 autosave.set("notes", "First edit");
 assert.equal(await autosave.flush(), false);
 assert.equal(statuses.at(-1), "conflict");
 autosave.set("notes", "Latest edit");
 assert.equal(autosave.hasUnsavedChanges(), true);
 assert.equal(await autosave.flush(), false);
 assert.equal(await autosave.retry(), false);
 assert.equal(calls.length, 1);
 assert.deepEqual(autosave.getPendingChanges(), [
  { field: "notes", reset: false, value: "Latest edit" }
 ]);
});
