"use strict";
(() => {
  const modes = new Set(["light", "dark", "system"]);
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  let mode = "system";
  function apply(next = mode) {
    mode = next;
    document.documentElement.dataset.basecampAppearance =
      mode === "system" ? (system.matches ? "dark" : "light") : mode;
  }
  apply();
  system.addEventListener("change", () => apply());

  window.createBasecampPersonalAppearance = function ({client, el, message, getActor, getGeneration}) {
    const field = el("appearance-mode"), retry = el("appearance-retry");
    let saved = "system", ready = false, busy = false, request = 0;
    function render() {
      field.value = saved;
      field.disabled = !ready || busy;
      retry.hidden = ready || busy || !getActor();
    }
    function reset() {
      request++;
      saved = "system";
      ready = busy = false;
      apply(saved);
      render();
      message("appearance-status", "");
    }
    async function change(desired) {
      const actor = getActor(), generation = getGeneration(), current = ++request;
      const valid = () => current === request && actor === getActor() && generation === getGeneration();
      busy = true;
      render();
      if (desired) field.value = desired;
      message("appearance-status", desired ? "Saving appearance…" : "Loading appearance…");
      try {
        const {data, error} = desired
          ? await client.rpc("save_toolbox_personal_appearance", {p_expected_actor: actor, p_mode: desired})
          : await client.from("toolbox_personal_appearance").select("mode").eq("profile_id", actor).maybeSingle();
        if (!valid()) return;
        if (error || (!desired && data && !modes.has(data.mode))) throw new Error("Appearance unavailable");
        saved = desired || data?.mode || "system";
        ready = true;
        apply(saved);
        message("appearance-status", desired ? "Appearance saved." : "");
      } catch {
        if (valid()) message("appearance-status", desired ? "Unable to confirm the save. Choose the mode again to retry." : "Unable to load appearance. Select Retry.", true);
      } finally {
        if (valid()) {
          busy = false;
          render();
        }
      }
    }
    function load() {
      if (getActor() && !ready && !busy) return change();
    }
    field.addEventListener("change", () => {
      if (getActor() && ready && !busy && field.value !== saved && modes.has(field.value)) void change(field.value);
    });
    retry.addEventListener("click", () => void load());
    return {reset, load};
  };
})();
