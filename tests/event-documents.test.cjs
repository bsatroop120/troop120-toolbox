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
test("Event screen uses safe text rendering and all active scripts are referenced",()=>{
 const app=fs.readFileSync("docs/app-email-auth-v44.js","utf8"),html=fs.readFileSync("docs/index.html","utf8"),js=fs.readFileSync("docs/event-documents-v1.js","utf8");
 assert.ok(app.includes('allowedPanels.add("event-details-panel")'));assert.ok(app.includes('allowedPanels.add("event-doc-admin-panel")'));
 assert.ok(html.includes('id="event-details-panel"'));assert.ok(html.includes('id="event-doc-admin-panel"'));
 assert.ok(html.includes('./event-documents-v1.js'));assert.ok(js.includes('document.textContent=data.body_text'));
 assert.ok(!js.includes("innerHTML"));
});
