(() => {
  const logo = document.getElementById("brand-home");
  if (!logo) return;
  const word = "scoutmaster";
  let taps = 0, timer, replay = false, matched = 0, active;
  function launch(kind) {
    if (active || logo.disabled) return;
    const controller = active = new AbortController();
    matched = 0;
    import("./trail-scene-v1.js").then(module => {
      if (!controller.signal.aborted) return module[kind](controller.signal);
    }).catch(() => controller.abort()).finally(() => {
      if (active === controller) active = null;
    });
  }
  // Wait briefly so a multi-tap never navigates away from an unfinished form.
  logo.addEventListener("click", event => {
    if (logo.disabled || replay) return;
    event.stopImmediatePropagation();
    clearTimeout(timer);
    if (++taps === 5) {
      taps = 0;
      launch("camp");
      return;
    }
    timer = setTimeout(() => {
      taps = 0;
      replay = true;
      try { logo.click(); } finally { replay = false; }
    }, 380);
  }, true);
  const editable = node => node instanceof Element && (node.isContentEditable ||
    node.closest('input,textarea,select,[role="textbox"],[role="searchbox"],[role="combobox"],[role="spinbutton"],[contenteditable]:not([contenteditable="false"])'));
  const reset = () => { matched = 0; };
  document.addEventListener("focusin", e => { if (e.composedPath().some(editable)) reset(); }, true);
  window.addEventListener("blur", reset);
  document.addEventListener("keydown", e => {
    if (active || logo.disabled || e.isComposing || e.ctrlKey || e.altKey || e.metaKey ||
        document.designMode === "on" || editable(document.activeElement) || e.composedPath().some(editable)) return reset();
    if (e.key === "Shift" || e.repeat) return;
    const key = e.key.toLowerCase();
    matched = key === word[matched] ? matched + 1 : Number(key === "s");
    if (matched === word.length) launch("walk");
  }, true);
  new MutationObserver(() => {
    if (!logo.disabled) return;
    clearTimeout(timer);
    taps = matched = 0;
    active?.abort();
    active = null;
  }).observe(logo, {attributes:true, attributeFilter:["disabled"]});
})();