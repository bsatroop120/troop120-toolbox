"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const {activeAsset}=require("./active-assets.cjs");
test("Member pages no longer expose Open BAND shortcuts",()=>{
 const html=fs.readFileSync("docs/index.html","utf8");
 const js=fs.readFileSync("docs/"+activeAsset("mobile-shell","js"),"utf8");
 const css=fs.readFileSync("docs/"+activeAsset("mobile-shell","css"),"utf8");
 assert.doesNotMatch(html,/href="https:\/\/band\.us\/band\/89924015"/);
 assert.doesNotMatch(js,/mobile-band-link|Open BAND/);
 assert.doesNotMatch(css,/\.mobile-band-link\{display:block!important/);
 const quick=fs.readFileSync("docs/"+activeAsset("quick-access","js"),"utf8");
 assert.doesNotMatch(quick,/"key":"band"/);
 assert.match(quick,/retiredKeys=new Set\(\[[^\]]*"band"/);
 for(const selector of ["#next-outing-link","#event-detail-source-link","#band-home-events .band-event-open"])assert.ok(css.includes(selector));
 assert.match(css,/#next-outing-link[^{}]+\{display:none!important\}/);
 assert.ok(html.includes('id="next-outing-rsvp"')&&html.includes('id="event-detail-rsvp"')&&html.includes('id="band-home-events"'));
});
