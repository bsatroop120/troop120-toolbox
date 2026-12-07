"use strict";
const assert = require("node:assert/strict");
const { chromium, webkit } = require("playwright");
const { activeAsset } = require("./active-assets.cjs");

async function run(engine, mobile) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({
      viewport: {width: mobile ? 390 : 1000, height: 900},
      isMobile: mobile, hasTouch: mobile
    });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
      <main id="workspace"><section id="advancement-panel"><div id="advancement-workbooks">
      <div class="advancement-requirement"><textarea id="rank" rows="3" maxlength="6000"></textarea></div>
      </div></section><textarea id="unrelated" rows="3"></textarea></main>`);
    await page.addStyleTag({path: "docs/" + activeAsset("styles", "css")});
    await page.addStyleTag({path: "docs/" + activeAsset("mobile-shell", "css")});
    await page.evaluate(mobile => {
      document.body.classList.toggle("mobile-basecamp", mobile);
      document.querySelector("#workspace").style.width = "min(100% - 24px, 700px)";
    }, mobile);
    const rank = page.locator("#rank"), outside = page.locator("#unrelated");
    const height = field => field.evaluate(node => node.offsetHeight);
    const base = await height(rank), other = await height(outside);
    const long = Array.from({length: 40}, (_, index) => "Fictional note " + index).join("\n");
    const medium = Array.from({length: 7}, () => "Practice note").join("\n");
    await page.addScriptTag({path: "docs/" + activeAsset("advancement-note-sizing")});
    await page.waitForFunction(() => document.querySelector("#rank").style.resize === "none");
    assert.equal(await height(rank), base, "Empty field retains its original height");
    await rank.fill(medium);
    assert.ok(await height(rank) > base && await height(rank) < base * 3);
    await rank.fill(long);
    assert.equal(await height(rank), base * 3);
    assert.equal(await rank.inputValue(), long, "Resizing must not truncate notes");
    assert.equal(await rank.evaluate(node => getComputedStyle(node).overflowY), "auto");
    await rank.fill("");
    assert.equal(await height(rank), base, "Deleting text shrinks the field");
    assert.equal(await rank.getAttribute("maxlength"), "6000");

    // A saved merit note and a locked completed note are added after initial load.
    await page.evaluate(({long, medium}) => {
      const holder = document.querySelector("#advancement-workbooks");
      for (const [id, value, locked] of [["badge", medium, false], ["locked", long, true]]) {
        const row = document.createElement("div");
        row.className = "advancement-requirement mb-requirement";
        const note = document.createElement("textarea");
        note.id = id; note.rows = 3; note.value = value; note.readOnly = locked;
        row.append(note); holder.append(row);
      }
    }, {long, medium});
    await page.waitForFunction(() => document.querySelector("#locked").style.overflowY === "auto");
    const badge = page.locator("#badge"), locked = page.locator("#locked");
    assert.ok(await height(badge) > base);
    assert.equal(await height(locked), base * 3);
    assert.equal(await locked.evaluate(node => node.readOnly), true);
    assert.equal(await locked.inputValue(), long);
    await badge.fill(long);
    assert.equal(await height(badge), base * 3);
    await badge.fill("");
    assert.equal(await height(badge), base);

    // Text wrapping and reopening a hidden panel also resize without input.
    await page.evaluate(() => {
      document.querySelector("#advancement-panel").hidden = true;
      const row = document.createElement("div"); row.className = "advancement-requirement";
      const note = document.createElement("textarea"); note.id = "hidden-note";
      note.rows = 3; note.value = "Practice ".repeat(250);
      row.append(note); document.querySelector("#advancement-workbooks").append(row);
    });
    await page.evaluate(() => { document.querySelector("#advancement-panel").hidden = false; });
    await page.waitForFunction(() => document.querySelector("#hidden-note").style.resize === "none");
    const wrapped = page.locator("#hidden-note");
    assert.ok(await height(wrapped) > base && await height(wrapped) <= base * 3);
    await page.setViewportSize({width: mobile ? 320 : 390, height: 900});
    await page.waitForFunction(() => document.querySelector("#hidden-note").style.overflowY === "auto");
    assert.equal(await height(wrapped), base * 3);
    assert.equal(await height(outside), other, "Unrelated fields remain unchanged");
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

(async () => {
  await run(chromium, false);
  await run(chromium, true);
  await run(webkit, true);
  console.log("Advancement note sizing: desktop Chromium, mobile Chromium and mobile WebKit passed.");
})().catch(error => { console.error(error); process.exitCode = 1; });
