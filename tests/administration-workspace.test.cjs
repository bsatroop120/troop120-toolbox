"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const {catalog} = require("../docs/administration-workspace-v1.js");

const button = (panel, tool, state = {}) => ({dataset: {panel, tool}, ...state});
const groups = (tabs, id) => tabs.find(tab => tab.id === id).groups.flatMap(group => group.routes);

test("Administration lists the seven approved tabs with a dedicated Integrations category", () => {
  assert.deepEqual(catalog([]).map(tab => tab.label), [
    "Unit & Members", "Navigation & Resources", "Roles & Permissions",
    "Events & Calendars", "Communications", "Google Integrations", "System Health"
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
  assert.deepEqual(data.find(tab => tab.id === "navigation").groups, [{name: "Quick Links", routes: [reports]}]);
  assert.deepEqual(groups(data, "navigation"), [reports]);
  assert.equal(data.flatMap(tab => tab.groups.flatMap(group => group.routes)).includes(meetings), false);
  assert.deepEqual(groups(data, "permissions"), []);
  assert.deepEqual(groups(data, "events"), [sources, appointments]);
  assert.deepEqual(groups(data, "integrations"), [google]);
  assert.equal(data.flatMap(tab => tab.groups.flatMap(group => group.routes)).filter(route => route === google).length, 1);
  assert.deepEqual(groups(catalog([google]), "integrations"), [google]);
  assert.deepEqual(groups(catalog([button("calendar-sources-admin-panel", null, {hidden:true}), google]), "integrations"), [google]);
  assert.deepEqual(groups(catalog([button("google-calendar-admin-panel", null, {hidden:true})]), "integrations"), []);
  assert.deepEqual(groups(catalog([button("google-calendar-admin-panel", null, {disabled:true})]), "integrations"), []);
  assert.deepEqual(groups(data, "system"), []);
});

test("Navigation & Resources shows four authorized Quick Links including the existing photo route", () => {
  const attendance = button("attendance-admin-panel");
  const quartermaster = button("quartermaster-admin-panel");
  const reports = button("leadership-reports-panel", "plc");
  const photos = button("photos-panel");
  const retired = [button("resource-admin-panel"), button("packing-admin-panel"), button("resource-admin-panel", "leadership-resources")];
  const data = catalog([photos, reports, attendance, ...retired, quartermaster]);
  assert.deepEqual(data.find(tab => tab.id === "navigation").groups, [{name: "Quick Links", routes: [attendance, quartermaster, reports, photos]}]);
  for (const route of retired) assert.equal(data.some(tab => tab.groups.some(group => group.routes.includes(route))), false);
  assert.equal(data.flatMap(tab => tab.groups.flatMap(group => group.routes)).filter(route => route === photos).length, 1);
  assert.deepEqual(groups(catalog([{...attendance, disabled:true}, quartermaster, reports, {...photos, disabled:true}]), "navigation"), [quartermaster, reports]);
  assert.deepEqual(groups(catalog([{...photos, hidden:true}]), "navigation"), []);
});

test("Administration preserves links added by existing authorized route builders", () => {
  const extension = button("unknown-authorized-panel", "settings");
  assert.deepEqual(groups(catalog([extension]), "system"), [extension]);
});

test("Google Drive is a separate authorized integration without changing Calendar", () => {
  const calendar=button("google-calendar-admin-panel");
  const drive=button("google-drive-admin-panel");
  assert.deepEqual(groups(catalog([calendar,drive]),"integrations"),[calendar,drive]);
  assert.deepEqual(groups(catalog([calendar,{...drive,hidden:true}]),"integrations"),[calendar]);
  assert.deepEqual(groups(catalog([drive]),"integrations"),[drive]);
});

test("Historian feature folders are separate and only authorized routes appear",()=>{
 const historian=button("historian-settings-panel"),calendar=button("google-calendar-admin-panel"),drive=button("google-drive-admin-panel");
 const groups=catalog([calendar,drive,historian]).find(t=>t.id==="integrations").groups;
 assert.deepEqual(groups,[{name:"Google Services",routes:[calendar,drive]},{name:"Feature Folders",routes:[historian]}]);
 assert.deepEqual(catalog([{...historian,hidden:true}]).find(t=>t.id==="integrations").groups,[]);
});

test("Color Scheme is grouped under Colors while Venmo remains once in Unit", () => {
  const appearance = button("appearance-panel");
  const colors = button("my-settings-panel", "color-scheme");
  const venmo = button("venmo-panel");
  const data = catalog([venmo, colors, appearance]);
  const unit = data.find(tab => tab.id === "unit");
  assert.deepEqual(unit.groups.find(group => group.name === "Unit"), {name: "Unit", routes: [appearance, venmo]});
  assert.deepEqual(unit.groups.find(group => group.name === "Colors"), {name: "Colors", routes: [colors]});
  assert.deepEqual(groups(data, "navigation"), []);
  assert.equal(data.flatMap(tab => tab.groups.flatMap(group => group.routes)).filter(route => route === venmo).length, 1);
  assert.equal(data.flatMap(tab => tab.groups.flatMap(group => group.routes)).filter(route => route === colors).length, 1);
  for (const state of [{hidden: true}, {disabled: true}]) {
    assert.deepEqual(groups(catalog([appearance, colors, {...venmo, ...state}]), "unit"), [appearance, colors]);
  }
});

test("Eagles Nest restores the authorized route in Unit and Members only", () => {
  const eagle = button("eagle-admin-panel");
  const data = catalog([eagle]);
  assert.deepEqual(data.find(tab => tab.id === "unit").groups, [{name: "Advancement records", routes: [eagle]}]);
  assert.equal(data.flatMap(tab => tab.groups.flatMap(group => group.routes)).filter(route => route === eagle).length, 1);
  for (const state of [{hidden:true}, {disabled:true}]) assert.deepEqual(groups(catalog([{...eagle,...state}]), "unit"), []);
});
