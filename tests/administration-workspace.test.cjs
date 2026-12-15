"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const {catalog} = require("../docs/administration-workspace-v1.js");

const button = (panel, tool, state = {}) => ({dataset: {panel, tool}, ...state});
const groups = (tabs, id) => tabs.find(tab => tab.id === id).groups.flatMap(group => group.routes);

test("Administration lists the six tabs with calendar integrations consolidated", () => {
  assert.deepEqual(catalog([]).map(tab => tab.label), [
    "Unit & Members", "Navigation & Resources", "Roles & Permissions",
    "Events & Calendars", "Communications", "System Health"
  ]);
});

test("Administration reuses only available routes, including independently gated tools", () => {
  const reports = button("leadership-reports-panel", "plc");
  const meetings = button("leadership-reports-panel", "meetings");
  const attendance = button("attendance-admin-panel", null, {hidden: true});
  const health = button("system-health-panel", null, {disabled: true});
  const admin = button("admin-panel");
  const appointments = button("calendar-sources-admin-panel");
  const sources = button("calendar-sources-admin-panel","sources");
  const google = button("google-calendar-admin-panel");
  const data = catalog([reports, meetings, attendance, health, admin, appointments, google, sources]);
  assert.deepEqual(groups(data, "unit"), [admin]);
  assert.deepEqual(groups(data, "navigation"), [reports, meetings]);
  assert.deepEqual(groups(data, "permissions"), []);
  assert.deepEqual(groups(data, "events"), [sources, appointments]);
  assert.ok(!data.some(tab => tab.id === "integrations"));
  assert.ok(!data.flatMap(tab => tab.groups.flatMap(group => group.routes)).includes(google));
  assert.deepEqual(groups(catalog([google]), "events"), [google]);
  assert.deepEqual(groups(catalog([button("calendar-sources-admin-panel", null, {hidden:true}), google]), "events"), [google]);
  assert.deepEqual(groups(catalog([button("google-calendar-admin-panel", null, {hidden:true})]), "events"), []);
  assert.deepEqual(groups(data, "system"), []);
});

test("Administration preserves links added by existing authorized route builders", () => {
  const extension = button("unknown-authorized-panel", "settings");
  assert.deepEqual(groups(catalog([extension]), "system"), [extension]);
});

test("Google Drive is a unit-level integration without adding a new tab",()=>{
 const drive=button("google-drive-admin-panel");
 assert.deepEqual(groups(catalog([drive]),"unit"),[drive]);
 assert.deepEqual(groups(catalog([button("google-drive-admin-panel",null,{hidden:true})]),"unit"),[]);
});
