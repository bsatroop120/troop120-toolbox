"use strict";
// Resolve live assets from index.html, including cache-busted links.
const path=require("node:path"),{execFileSync}=require("node:child_process"),{activeAsset}=require("../tests/active-assets.cjs");
const root=path.join(__dirname,"..");
const families=["event-sources","app-email-auth","meal-planning","dashboard","personal-dashboard","next-outing","whats-new","annual-calendar-release","annual-calendar-model","annual-calendar-preferences","annual-calendar","calendar-sources-admin","supplemental-events","quick-access"];
for(const family of families)execFileSync(process.execPath,["--check",path.join("docs",activeAsset(family))],{cwd:root,stdio:"inherit"});
execFileSync(process.execPath,["--test","tests/event-sources.test.cjs","tests/annual-calendar.test.cjs","tests/annual-calendar-preferences.test.cjs","tests/annual-calendar-release.test.cjs","tests/supplemental-events.test.cjs","tests/personal-dashboard.test.cjs","tests/resource-center.test.cjs","tests/mobile-quick-access.test.cjs"],{cwd:root,stdio:"inherit"});
console.log("PASS: active calendar assets and existing event/dashboard regression tests");
