"use strict";
// Layout only: do not change note values, save handlers or edit permissions.
(() => {
  const holder = document.getElementById("advancement-workbooks");
  if (!holder) return;
  const selector = ".advancement-requirement textarea";
  const multiplier = 3;

  function fit(field, typing = false) {
    // Hidden workbooks cannot be measured; the width observer refits on reveal.
    if (!field.getClientRects().length || !field.offsetWidth) return;
    const previousScroll = field.scrollTop;
    field.style.resize = "none";
    field.style.overflowY = "hidden";
    // Auto restores the original rows/min-height, including responsive fonts.
    field.style.height = "auto";
    const base = field.offsetHeight;
    const borders = base - field.clientHeight;
    const needed = field.scrollHeight + borders;
    const limit = base * multiplier;
    field.style.height = Math.max(base, Math.min(needed, limit)) + "px";
    const capped = needed > limit;
    field.style.overflowY = capped ? "auto" : "hidden";
    if (capped) {
      // Keep the caret visible at the end during typing; otherwise retain scroll.
      field.scrollTop = typing && field.selectionEnd === field.value.length
        ? field.scrollHeight : previousScroll;
    }
  }

  let scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      holder.querySelectorAll(selector).forEach(field => fit(field));
    });
  }
  holder.addEventListener("input", event => {
    if (event.target.matches(selector)) fit(event.target, true);
  });

  // Existing notes are inserted asynchronously, including locked badge notes.
  // Ignore status-only mutations so autosave does not repeatedly resize fields.
  new MutationObserver(records => {
    if (records.some(record => [...record.addedNodes].some(node =>
      node.nodeType === 1 && (node.matches(selector) || node.querySelector(selector))
    ))) schedule();
  }).observe(holder, {childList: true, subtree: true});

  // Observe width rather than height to avoid resizing in response to ourselves.
  if (typeof ResizeObserver === "function") {
    let width = -1;
    new ResizeObserver(([entry]) => {
      const next = entry.contentRect.width;
      if (next === width) return;
      width = next;
      if (width > 0) schedule();
    }).observe(holder);
  }
  window.addEventListener("resize", schedule);
  schedule();
})();
