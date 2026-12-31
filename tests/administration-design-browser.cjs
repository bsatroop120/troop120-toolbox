"use strict";
// Presentation-only fixture: real linked styles, no network, credentials, or writes.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { chromium } = require("playwright");
const { linkedAssets } = require("./active-assets.cjs");
const html = fs.readFileSync("docs/index.html", "utf8");
const styles = linkedAssets(html).filter(file => file.endsWith(".css"))
  .map(file => fs.readFileSync("docs/" + file, "utf8"));
const fixture = `<main id="main" class="workspace"><div class="panel">
  <section id="administration-workspace">
    <header class="administration-heading"><div><h1>Administration</h1><p>Manage your unit.</p></div>
      <div class="administration-heading-actions"><div class="administration-layout-actions">
        <button id="action" class="secondary"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h18"/></svg>Preview</button>
        <button id="save">Save layout</button><button id="disabled" disabled>Unavailable</button>
      </div></div>
    </header>
    <nav class="administration-tabs" aria-label="Administration sections">
      <button id="inactive-tab" class="secondary" aria-pressed="false">Unit &amp; Members</button>
      <button id="active-tab" class="secondary" aria-pressed="true">Navigation &amp; Resources</button>
    </nav>
    <div class="administration-groups"><section class="administration-group"><h3>Tools</h3>
      <button id="module" class="secondary administration-module"><span class="administration-module-label"><strong>Members</strong><small>Manage accounts.</small></span></button>
    </section></div>
    <div id="administration-layout">
      <div class="administration-layout-workspace">
        <section class="administration-layout-picker"><header class="administration-picker-header"><h3>Nav Items</h3><button id="add" class="secondary">Add item</button></header>
          <div class="administration-layout-list"><button id="picker" class="secondary" aria-pressed="true"><span class="administration-nav-label"><strong>Dashboard</strong><small>Built-in</small></span></button></div>
        </section>
        <section class="administration-layout-detail" id="page-detail"><header class="administration-detail-header" id="page-header"><div><h3 id="page-title">Selected item</h3><p id="page-summary" class="administration-selected-summary"><span class="administration-page-type">Editable built-in page</span> ? Audience: Everyone</p></div><button class="secondary" id="edit-nav">Edit Nav Item</button></header><section id="administration-visibility" class="administration-combined-tools"><h3>Built-in tools</h3><form><fieldset class="administration-tool-list"><section class="administration-tool-group" id="tool-group"><h4 class="administration-tool-group-title">Troop Information</h4><div class="administration-tool-row" id="tool-first"><strong class="administration-tool-name">Annual Calendar</strong><label class="administration-tool-hide"><span>Hide</span><input type="checkbox"></label><button class="secondary administration-tool-settings" id="settings">Settings</button></div><div class="administration-tool-row" id="tool-second"><strong class="administration-tool-name">Eagles Nest</strong><label class="administration-tool-hide"><span>Hide</span><input type="checkbox"></label><button class="secondary administration-tool-settings">Settings</button></div></section></fieldset></form></section><div class="administration-detail-body" id="page-body">
          <div class="administration-layout-row"><button id="edit" class="secondary">Edit</button><button id="remove" class="danger">Delete</button></div>
          <section class="administration-group administration-custom-section" id="protected-section" data-protected-section="true">
          <div class="administration-protected-section" id="protected-header"><h4 class="administration-section-heading">Protected tools</h4><small id="protected-label">Protected</small></div>
          <div class="administration-layout-row" id="builtin-row"><span>Troop Bylaws</span></div>
          <div class="administration-section-children"><div class="administration-section-buttons"><div class="administration-layout-row administration-button-row" id="custom-button"><button class="secondary administration-entry-edit"><span class="administration-entry-text"><strong class="administration-entry-title" id="button-title">Custom document</strong><span class="administration-entry-meta"><span class="administration-entry-type" id="button-type">Structured Document</span><small class="administration-location-badge">Page Only</small></span></span><small class="administration-entry-edit-hint">Edit</small></button></div><div id="striped-button" class="administration-layout-row administration-button-row"><button class="secondary administration-entry-edit">Another button</button></div></div></div>
        </section>
        <section class="administration-group administration-custom-section" id="custom-section"><div class="administration-layout-row administration-section-row" id="custom-section-header"><button class="secondary administration-entry-edit"><strong class="administration-entry-title">Custom section</strong></button></div></section>
          <button id="hidden-action" class="secondary" hidden>Hidden</button>
        </div></section>
      </div>
      <p id="message" role="status">Navigation layout saved.</p><p id="empty-status" role="status"></p>
      <dialog id="editor" aria-labelledby="editor-title"><h3 id="editor-title">Edit item</h3><form method="dialog">
        <label>Name<input id="name" value="New item"></label>
        <label>Destination<select id="destination"><option>Existing resource</option></select></label>
        <label>Notes<textarea id="notes">Example notes</textarea></label>
        <label class="administration-dialog-checkbox" id="check-label"><input id="check" type="checkbox">Hide from members</label>
        <p id="error" class="administration-destination-error" role="alert" hidden>Choose a destination.</p>
        <div class="administration-dialog-actions"><button id="cancel" class="secondary">Cancel</button><button id="apply">Apply</button></div>
      </form></dialog>
    </div>
  </section>
  <section id="tool-panel"><button id="back" class="secondary admin-calendar-back">&#8592; Calendar Sources</button>
    <div class="directory-header"><div><h2>Calendar sources</h2></div><button id="sync" class="secondary">Sync Now</button></div>
  </section>
</div></main>`;

async function run() {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const settings of [
      { viewport: { width: 1440, height: 900 } },
      { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
      { viewport: { width: 320, height: 700 }, hasTouch: true, isMobile: true },
      { viewport: { width: 1024, height: 768 }, hasTouch: true }
    ]) {
      const page = await browser.newPage(settings);
      try {
        await page.setContent(`<html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body>${fixture}</body></html>`);
        for (const content of styles) await page.addStyleTag({ content });
        await page.locator("#picker").hover();
        const result = await page.evaluate(() => {
          const root = document.documentElement, get = id => document.getElementById(id);
          const canvas = document.createElement("canvas"); canvas.width = canvas.height = 1;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          const rgb = value => { ctx.clearRect(0,0,1,1); ctx.fillStyle=value; ctx.fillRect(0,0,1,1); return [...ctx.getImageData(0,0,1,1).data].slice(0,3); };
          const lum = color => rgb(color).map(v => { v/=255; return v<=.04045?v/12.92:((v+.055)/1.055)**2.4; }).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
          const contrast = (fg,bg) => (Math.max(lum(fg),lum(bg))+.05)/(Math.min(lum(fg),lum(bg))+.05);
          const css = id => getComputedStyle(get(id));
          const height = id => get(id).getBoundingClientRect().height;
          const size = id => [get(id).getBoundingClientRect().width,height(id)];
          const touch = matchMedia("(max-width: 700px), (pointer: coarse)").matches;
          const themes = ["forest","blue-ridge","riverstone","mountain-slate","olive-trail","cedar","burgundy","heather","denim-linen"];
          const buttonPalettes = ["green-gold","gold-green","navy-cream","sage-forest","slate-white","burgundy-cream","teal-white","sand-brown","plum-lavender","ice-navy","denim-linen"];
          const checks = [];
          for (const theme of themes) for (const mode of ["light","dark"]) {
            if (theme === "forest") delete root.dataset.basecampTheme; else root.dataset.basecampTheme = theme;
            root.dataset.basecampAppearance = mode;
            for (const palette of buttonPalettes) {
              root.dataset.basecampButtonColors = palette;
              const normal = css("inactive-tab"), active = css("active-tab");
              const header=css("protected-header"), child=css("custom-button"), builtIn=css("builtin-row"), badge=css("protected-label");
              const surface=css("protected-section").backgroundColor, pageBg=css("page-body").backgroundColor;
              const same=(a,b)=>rgb(a).join()===rgb(b).join();
              const cardGap=get("custom-section").getBoundingClientRect().top-get("protected-section").getBoundingClientRect().bottom;
              const separation=same(header.backgroundColor,surface)&&same(css("custom-section-header").backgroundColor,surface)&&same(css("tool-group").backgroundColor,surface)&&same(css("custom-section").backgroundColor,surface)&&same(css("page-detail").backgroundColor,pageBg)&&!same(surface,pageBg)&&Math.abs(lum(surface)-lum(pageBg))>=(mode==="light"?.08:.006)&&cardGap>=12&&header.borderBottomWidth==="1px"&&(mode==="dark"||same(surface,"white"));
              const hierarchy=separation&&rgb(builtIn.backgroundColor).join()!==rgb(child.backgroundColor).join()&&contrast(header.color,header.backgroundColor)>=4.5&&contrast(badge.color,badge.backgroundColor)>=4.5&&contrast(css("button-type").color,child.backgroundColor)>=4.5&&child.borderTopWidth==="1px"&&css("protected-section").borderTopWidth==="1px"&&rgb(css("striped-button").backgroundColor).join()!==rgb(child.backgroundColor).join()&&contrast(css("page-title").color,css("page-header").backgroundColor)>=4.5&&contrast(css("page-summary").color,css("page-header").backgroundColor)>=4.5&&contrast(css("edit-nav").color,css("edit-nav").backgroundColor)>=4.5&&rgb(css("tool-first").backgroundColor).join()!==rgb(css("tool-second").backgroundColor).join()&&css("tool-group").borderTopWidth==="1px"&&contrast(css("settings").color,css("settings").backgroundColor)>=4.5;
              const picker=css("picker"),pickerLabel=getComputedStyle(get("picker").querySelector("strong"));
              checks.push({ theme,mode,palette,hierarchy,picker:contrast(pickerLabel.color,picker.backgroundColor),normal:contrast(normal.color,normal.backgroundColor),active:contrast(active.color,active.backgroundColor),distinct:rgb(normal.backgroundColor).join()!==rgb(active.backgroundColor).join() });
            }
          }
          const heights = Object.fromEntries(["action","save","inactive-tab","module","add","picker","edit","back","sync"].map(id=>[id,height(id)]));
          const hidden = css("hidden-action").display === "none";
          const disabled = get("disabled").disabled;
          const status = { border:css("message").borderInlineStartWidth, wrap:css("message").overflowWrap, role:get("message").getAttribute("role"), emptyRole:get("empty-status").getAttribute("role") };
          const icon = get("action").querySelector("svg").getBoundingClientRect().width;
          const back = get("back").getBoundingClientRect(), panel = get("tool-panel").getBoundingClientRect();
          const backLeft = back.left-panel.left;
          const fits = document.documentElement.scrollWidth<=innerWidth+1;
          get("editor").showModal();
          const fields = Object.fromEntries(["name","destination","notes","check-label","cancel","apply"].map(id=>[id,height(id)]));
          const checkbox = size("check"), dialogFits = get("editor").getBoundingClientRect().width<=innerWidth;
          const alertHidden = css("error").display === "none";
          get("editor").close();
          // Same route's ordinary presentation must no longer receive the shared Admin overrides.
          const adminSyncHeight = css("sync").minHeight;
          get("administration-workspace").hidden = true;
          const memberSyncHeight = css("sync").minHeight;
          get("administration-workspace").hidden = false;
          return { touch,checks,heights,hidden,disabled,status,icon,backLeft,fits,fields,checkbox,dialogFits,alertHidden,adminSyncHeight,memberSyncHeight };
        });
        for (const c of result.checks) {
          assert.ok(c.distinct && c.hierarchy && c.normal>=4.5 && c.active>=4.5 && c.picker>=4.5, "Admin tab contrast: "+JSON.stringify(c));
        }
        assert.equal(result.checks.length,198);
        for (const [id,height] of Object.entries(result.heights)) {
          assert.ok(height>=(result.touch?44:30)-0.5, `${id} target: ${height}`);
          if (!result.touch) assert.ok(height<=45, `${id} desktop density: ${height}`);
        }
        for (const [id,height] of Object.entries(result.fields)) assert.ok(height>=(result.touch?44:30)-0.5, `${id} dialog target: ${height}`);
        assert.ok(result.checkbox.every(value=>Math.abs(value-18)<0.5),"Checkbox stays native-sized");
        assert.ok(result.hidden && result.disabled && result.alertHidden,"Hidden, disabled and error semantics preserved");
        assert.deepEqual(result.status,{border:"3px",wrap:"anywhere",role:"status",emptyRole:"status"});
        assert.ok(result.icon>=15 && result.icon<=20,"Shared action icon size");
        assert.ok(result.backLeft>=0 && result.backLeft<25,"Back action stays at the left edge");
        assert.ok(result.fits && result.dialogFits,"Workspace and dialog fit viewport");
        assert.notEqual(result.adminSyncHeight,result.memberSyncHeight,"Admin toolbar sizing does not leak to ordinary navigation");
        await page.keyboard.press("Tab");
        await page.locator("#active-tab").focus();
        assert.equal(await page.locator("#active-tab").evaluate(e=>getComputedStyle(e).outlineStyle),"solid","Keyboard focus remains visible");
        console.log(`PASS: shared Admin design ${settings.viewport.width}px${result.touch?" touch":" desktop"}; 198 theme/appearance/palette combinations`);
      } finally { await page.close(); }
    }

    const readerPage=await browser.newPage();
    try{
      await readerPage.route("https://pdf-fixture.invalid/**",route=>{
        const path=new URL(route.request().url()).pathname;
        if(path==="/")return route.fulfill({contentType:"text/html",body:'<main id="workspace"><div class="panel"><section><h2>Troop Desk</h2><button id="launch">Open</button></section></div></main><dialog id="dialog"><div id="container"></div></dialog>'});
        if(path==="/mobile-pdf-renderer-v1.mjs"||path.startsWith("/vendor/pdfjs/"))return route.fulfill({path:"docs"+path,contentType:path.endsWith(".mjs")?"text/javascript":"application/octet-stream"});
        return route.abort();
      });
      await readerPage.goto("https://pdf-fixture.invalid/");
      await readerPage.addStyleTag({path:"docs/google-docs-html-v1.css"});
      await readerPage.addStyleTag({path:"docs/print-layout-v1.css"});
      await readerPage.addScriptTag({path:"docs/markdown-it-14.3.4.min.js"});
      await readerPage.addScriptTag({path:"docs/structured-document-viewer-v1.js"});
      await readerPage.addScriptTag({path:"docs/google-docs-html-v1.js"});
      await readerPage.addScriptTag({path:"docs/google-destination-viewer-v1.js"});
      // A minimal stored ZIP containing fictional Google-export markup.
      const name=Buffer.from("fixture.html"),data=Buffer.from('<html><body><p style="color:rgb(12, 34, 56)">Fictional document</p><script>throw Error("unsafe")</script></body></html>');
      const local=Buffer.alloc(30),central=Buffer.alloc(46),end=Buffer.alloc(22);
      local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);local.writeUInt32LE(data.length,18);local.writeUInt32LE(data.length,22);local.writeUInt16LE(name.length,26);
      central.writeUInt32LE(0x02014b50);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt32LE(data.length,20);central.writeUInt32LE(data.length,24);central.writeUInt16LE(name.length,28);
      end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(central.length+name.length,12);end.writeUInt32LE(local.length+name.length+data.length,16);
      const zip=[...Buffer.concat([local,name,data,central,name,end])];
      // Two real PDF pages with a filled rectangle, no fonts or external resources.
      const stream="0 0 0 rg 0 0 200 300 re f";
      const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>",...Array(2).fill("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 300] /Resources << >> /Contents 5 0 R >>"),"<< /Length "+stream.length+" >>\nstream\n"+stream+"\nendstream"];
      let pdfText="%PDF-1.4\n",offsets=[0];
      objects.forEach((obj,i)=>{offsets.push(pdfText.length);pdfText+=(i+1)+" 0 obj\n"+obj+"\nendobj\n";});
      const xref=pdfText.length;pdfText+="xref\n0 "+offsets.length+"\n0000000000 65535 f \n"+offsets.slice(1).map(n=>String(n).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";
      const pdf=[...Buffer.from(pdfText)];
      await readerPage.route("https://docs.google.com/**",route=>route.fulfill({body:"ordinary preview"}));
      await readerPage.evaluate(({zip,pdf})=>{
        const button={id:"fixture-button",label:"Bylaws",kind:"google-document",target:"https://docs.google.com/document/d/fictional-document/edit",structured:true};
        window.calls=[];window.pdfRequests=[];
        window.fetch=async(url,options)=>{const body=JSON.parse(options.body);window.pdfRequests.push({url,body});const html=body.action==="read-navigation-html";return new Response(new Uint8Array(html?zip:pdf),{status:200,headers:{"Content-Type":html?"application/zip":"application/pdf"}});};
        const client={supabaseKey:"fictional-public-key",auth:{getSession:async()=>({data:{session:{access_token:"fictional-access-token"}}})},functions:{url:"https://fixture.supabase.test/functions/v1",invoke:async(name,{body})=>{window.calls.push(body);if(window.richMode)return {data:{text:window.richText,format:"markdown"}};return {data:{text:"1. Membership\n"+"a".repeat(42518)+"\nScouts participate.\n2. Meetings\nWeekly meetings."}};}}};
        const viewer=window.createBasecampGoogleDestinationViewer({dialog:document.querySelector("#dialog"),container:document.querySelector("#container"),getUnit:()=>"fixture-unit",getGeneration:()=>1,client});
        document.querySelector("#launch").onclick=()=>viewer.open(button,()=>true);
        window.standard=()=>viewer.open({...button,structured:false},()=>true);
      },{zip,pdf});
      await readerPage.locator("#launch").click();
      const reader=readerPage.locator(".google-destination-page");
      const search=reader.getByRole("searchbox");await search.waitFor();
      assert.equal(await reader.locator("iframe").count(),0);
      assert.equal(await reader.locator(".structured-document-toc button").count(),2);
      await reader.locator(".structured-document-toc button").last().click();
      await search.fill("participate");
      assert.equal(await reader.locator(".structured-document-content mark").textContent(),"participate");
      assert.equal(await reader.locator(".structured-document-toc button").count(),1);
      assert.equal(await reader.getByRole("link",{name:"View Original"}).getAttribute("href"),"https://docs.google.com/document/d/fictional-document/edit");
      assert.ok(await reader.getByRole("link",{name:"Print"}).isVisible());
      await reader.getByRole("button",{name:/Back to Troop Desk/}).click();
      assert.equal(await reader.count(),0);
      assert.deepEqual(await readerPage.evaluate(()=>window.calls),[{action:"read-navigation-document",unit_id:"fixture-unit",button_id:"fixture-button"}]);
      await readerPage.evaluate(()=>window.standard());
      const canvas=reader.locator(".integrated-pdf-pages canvas").first();
      await canvas.waitFor();
      await readerPage.waitForFunction(()=>{const c=document.querySelector(".integrated-pdf-pages canvas");return c?.getContext("2d").getImageData(10,10,1,1).data[3]===255;});
      assert.equal(await reader.locator(".integrated-pdf-pages canvas").count(),2);
      assert.ok(await reader.locator("iframe").isHidden());
      assert.ok(await reader.getByRole("combobox",{name:"PDF page"}).isHidden());
      await readerPage.evaluate(()=>document.documentElement.setAttribute("data-basecamp-pdf-controls","true"));
      assert.ok(await reader.getByRole("combobox",{name:"PDF page"}).isVisible());
      const toolbar=reader.locator(".integrated-pdf-navigation");
      const control=name=>toolbar.getByRole("button",{name,exact:true});
      assert.equal(await toolbar.evaluate(e=>getComputedStyle(e).position),"sticky");
      assert.equal(await reader.locator(".pdf-sheet-stack").evaluate(e=>getComputedStyle(e).rowGap),"12px");
      await control("Last page").click();
      assert.equal(await toolbar.locator("select").inputValue(),"2");
      await control("First page").click();
      assert.ok(await control("Previous page").isDisabled());
      await control("Zoom in").click();
      assert.equal(await toolbar.locator("output").textContent(),"125%");
      await control("Zoom out").click();
      await control("Fit page").click();
      assert.ok(await canvas.evaluate(e=>e.clientHeight<=innerHeight));
      await control("Fit width").click();
      assert.equal(await toolbar.locator("output").textContent(),"100%");
      await reader.getByRole("button",{name:"Document View",exact:true}).click();
      const paragraph=readerPage.frameLocator(".google-destination-page iframe").getByText("Fictional document",{exact:true});
      await paragraph.waitFor();
      assert.equal(await reader.locator("iframe").getAttribute("sandbox"),"");
      assert.equal(await paragraph.evaluate(e=>getComputedStyle(e).color),"rgb(12, 34, 56)");
      assert.equal(await readerPage.frameLocator(".google-destination-page iframe").locator("script").count(),0);
      assert.deepEqual(await readerPage.evaluate(()=>window.pdfRequests.map(r=>r.body.action)),["read-navigation-pdf","read-navigation-html"]);
      await reader.getByRole("button",{name:"PDF View",exact:true}).click();
      await canvas.waitFor();
      assert.ok(await reader.locator("iframe").isHidden());
      assert.ok(await reader.getByRole("button",{name:"Print",exact:true}).isVisible());
      assert.ok(await reader.getByRole("button",{name:"Download",exact:true}).isVisible());
      for(const name of ["Print","Download"]){
        const output=reader.getByRole("button",{name,exact:true});
        assert.equal(await output.getAttribute("title"),name);
        const style=await output.evaluate(e=>({width:e.getBoundingClientRect().width,font:getComputedStyle(e).fontSize,mask:getComputedStyle(e,"::before").maskImage}));
        assert.equal(style.width,34);
        assert.equal(style.font,"0px");
        assert.match(style.mask,/data:image\/svg\+xml/);
      }
      await readerPage.setViewportSize({width:390,height:844});
      assert.equal(await reader.getByRole("button",{name:"Print",exact:true}).evaluate(e=>e.offsetWidth),44);
      await readerPage.setViewportSize({width:1280,height:720});
      assert.equal(await reader.getByRole("link",{name:"View Original",exact:true}).getAttribute("href"),"https://docs.google.com/document/d/fictional-document/edit");
      assert.deepEqual(await readerPage.evaluate(()=>window.pdfRequests.map(r=>r.body)),["pdf","html"].map(format=>({action:"read-navigation-"+format,unit_id:"fixture-unit",button_id:"fixture-button",document_id:"fictional-document",folder_path:[]})));
      assert.equal(await readerPage.evaluate(()=>window.calls.length),1,"Explicit Structured Document Viewer retains its existing action");
      console.log("PASS: structured viewer remains unchanged; ordinary Google Docs default to integrated PDF, with optional sanitized HTML");
      await reader.getByRole("button",{name:/Back to Troop Desk/}).click();
      await readerPage.setViewportSize({width:390,height:844});
      await readerPage.addStyleTag({path:"docs/structured-document-viewer-v1.css"});
      await readerPage.evaluate(()=>{
        window.richMode=true;
        window.richText=String.raw`# Actual heading

1. Requirement one
2. Requirement two

![Creek illustration][image1]

**Bold text** and *italic text*; Signature: \_\_\_\_

[Safe link](https://example.test) [Unsafe](javascript:alert%281%29)

| Item | Value |
| --- | --- |
| Test | Searchable |

## Final heading

Closing phrase.

![External](https://example.test/tracker.png)

<svg onload="alert(1)"></svg>

[image1]: <data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP9sAAAAASUVORK5CYII=>
`;
      });
      await readerPage.locator("#launch").click();
      await search.waitFor();
      const rich=reader.locator(".structured-document-content");
      assert.deepEqual(await reader.locator(".structured-document-toc button").allTextContents(),["Actual heading","Final heading"]);
      assert.equal(await rich.locator("ol li").count(),2);
      assert.equal(await rich.locator("table td").count(),2);
      assert.equal(await rich.locator("strong").textContent(),"Bold text");
      assert.equal(await rich.locator("em").textContent(),"italic text");
      assert.ok((await rich.textContent()).includes("Signature: ____"));
      assert.ok(!(await rich.textContent()).includes("base64"));
      assert.equal(await rich.locator("img").count(),1);
      await readerPage.waitForFunction(()=>{const image=document.querySelector(".structured-document-content img");return image?.complete&&image.naturalWidth>0;});
      assert.equal(await rich.locator("a").count(),1);
      assert.equal(await rich.locator("a").getAttribute("href"),"https://example.test/");
      assert.equal(await rich.locator("svg,script").count(),0);
      await reader.locator(".structured-document-toc button").last().click();
      await search.fill("Closing phrase");
      assert.equal(await rich.locator("mark").textContent(),"Closing phrase");
      assert.equal(await reader.locator(".structured-document-toc button").count(),1);
      console.log("PASS: rich Google Markdown image, lists, actual headings, table, safe links, escapes and search");
    }finally{await readerPage.close();}
  } finally { await browser.close(); }
}
module.exports = run;
if (require.main === module) run().catch(error => { console.error(error); process.exitCode = 1; });
