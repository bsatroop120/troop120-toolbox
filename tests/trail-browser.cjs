const assert = require("node:assert/strict");
const fs = require("node:fs");
const {chromium} = require("playwright");

(async () => {
  const browser = await chromium.launch();
  try {
    const html = fs.readFileSync("docs/index.html","utf8");
    const fixture = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,
      script => script.includes("trail-v1.js") ? script : "");
    const errors = [];
    for (const mobile of [true,false]) {
      const page = await browser.newPage({viewport: mobile ? {width:390,height:844} :
        {width:1280,height:800}, isMobile:mobile, hasTouch:mobile,
        reducedMotion:mobile ? "reduce" : "no-preference"});
      page.on("pageerror",error=>errors.push(error.message));
      const requests = [];
      await page.route("**/*", route => {
        const name = new URL(route.request().url()).pathname.slice(1);
        requests.push(name);
        if (!name) return route.fulfill({contentType:"text/html",body:fixture});
        if (/^[\w.-]+$/.test(name) && fs.existsSync("docs/"+name))
          return route.fulfill({path:"docs/"+name});
        return route.abort();
      });
      await page.goto("https://fixture.test/");
      await page.evaluate(()=>{
        const logo=document.querySelector("#brand-home");
        const header=logo.closest("header") || logo.parentElement;
        document.body.replaceChildren(header);
        logo.style.maxWidth="100%";
        document.body.insertAdjacentHTML("beforeend",'<input value="draft"><textarea></textarea><div contenteditable="true">Chat</div><div role="textbox" tabindex="0"></div>');
        window.homes=0;
        logo.addEventListener("click",()=>window.homes++);
      });
      const type = word=>page.keyboard.type(word);
      await type("scoutmaster");
      await page.evaluate(()=>document.querySelector("#brand-home").disabled=false);
      for(const field of ["input","textarea","[contenteditable]","[role=textbox]"]){
        await page.focus(field);
        await type("scoutmaster");
        await page.evaluate(()=>document.activeElement.blur());
      }
      await type("scout");
      await page.focus("textarea");
      await page.evaluate(()=>document.activeElement.blur());
      await type("master");
      assert(!requests.includes("trail-scene-v1.js"));
      const logo=page.locator("#brand-home");
      const tap=()=>mobile ? logo.tap() : logo.click();
      await tap();
      await page.waitForFunction(()=>window.homes===1);
      const draft=await page.inputValue("input");
      const camp=page.locator("#night-trail");
      for(const escape of [true,false]){
        for(let i=0;i<5;i++) await tap();
        await camp.waitFor({timeout:3000});
        const rect=await camp.boundingBox();
        console.log(rect,await page.evaluate(()=>[innerWidth,innerHeight,visualViewport.width,document.body.scrollWidth]));
        assert.equal(Math.round(rect.width),await page.evaluate(()=>innerWidth));
        assert.equal(Math.round(rect.height),await page.evaluate(()=>innerHeight));
        await camp.locator(".embers").click();
        assert(await camp.locator("output").textContent());
        if(escape) await page.keyboard.press("Escape");
        else await camp.locator(".leave").click();
        await camp.waitFor({state:"detached",timeout:2000});
        assert.equal(await page.inputValue("input"),draft);
        assert.equal(await page.evaluate(()=>window.homes),1);
      }
      assert(!requests.includes("trail-walk.webp"));
      const walker=page.locator("#trail-walker");
      await type("ScOuTmAsTeR");
      await walker.waitFor({timeout:3000});
      await type("scoutmaster");
      assert.equal(await walker.count(),1);
      assert.equal(await walker.evaluate(e=>getComputedStyle(e).pointerEvents),"none");
      assert.equal(Math.round((await walker.boundingBox()).height),mobile?94:146);
      await walker.waitFor({state:"detached",timeout:16000});
      await type("scoutmaster");
      await walker.waitFor({timeout:2500});
      await logo.evaluate(e=>e.disabled=true);
      await walker.waitFor({state:"detached",timeout:500});
      await page.close();
      console.log(mobile?"Mobile reduced motion passed":"Desktop passed");
    }
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
})().catch(error=>{ console.error(error); process.exitCode=1; });