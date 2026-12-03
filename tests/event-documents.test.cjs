const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const ctx={window:{},URL};vm.runInNewContext(fs.readFileSync("docs/event-documents-v1.js","utf8"),ctx);
const rules=ctx.window.BasecampEventDocumentRules;
test("Accept only Drive folder IDs or official folder links",()=>{
 assert.equal(rules.folderId("folder_123456"),"folder_123456");
 assert.equal(rules.folderId("https://drive.google.com/drive/u/0/folders/folder_123456?usp=sharing"),"folder_123456");
 assert.equal(rules.folderId(""),null);
 assert.throws(()=>rules.folderId("https://example.com/drive/folders/folder_123456"));
 assert.throws(()=>rules.folderId("https://docs.google.com/document/d/folder_123456/edit"));
});
const worker=vm.createContext({});vm.runInContext(fs.readFileSync("integrations/event-documents/Code.gs","utf8"),worker);
test("Google Docs text includes paragraphs, table text, and document tabs",()=>{
 const p=text=>({paragraph:{elements:[{textRun:{content:text}}]}});
 const d={tabs:[{documentTab:{body:{content:[p("Event information\n"),{table:{tableRows:[{tableCells:[{content:[p("Cost")]},{content:[p("$25")]}]}]}}]}},childTabs:[{documentTab:{body:{content:[p("Packing list")]}}}]}]};
 assert.match(worker.eventDocumentText(d),/Event information\nCost \| \$25/);
 assert.match(worker.eventDocumentText(d),/Packing list/);
 assert.match(worker.eventStarter({title:"Sample campout"}),/Sample campout\n\nEvent Information/);
});
test("Current Event Information uses the authorized native editor and sanitized rendering",()=>{
 const app=fs.readFileSync("docs/"+activeAsset("app-email-auth","js"),"utf8"),html=fs.readFileSync("docs/index.html","utf8"),js=fs.readFileSync("docs/"+activeAsset("event-information","js"),"utf8");
 assert.ok(app.includes('allowedPanels.add("event-details-panel")'));
 assert.ok(app.includes('!allowedPanels.has("event-details-panel")'));
 assert.ok(html.includes('id="event-details-panel"')&&html.includes('id="event-info-toolbar"'));
 assert.ok(!html.includes('id="event-doc-admin-panel"')&&!html.includes('./event-documents-v1.js'));
 assert.ok(html.includes("./"+activeAsset("event-information","js")));
 assert.ok(js.includes("inert.innerHTML=String(html||")&&js.includes("parent.append(doc.createTextNode("));
 assert.ok(js.includes("discard.has(node.tagName)")&&js.includes("allowed.has(tag)"));
 assert.ok(js.includes('body.replaceChildren(...sanitized.childNodes)')&&!js.includes('body.innerHTML='));
 assert.ok(js.includes('p_expected_version:record.version')&&js.includes("save_toolbox_event_information"));
});
