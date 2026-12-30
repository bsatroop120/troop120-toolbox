"use strict";
(() => {
  const modes = new Set(["light", "dark", "system"]);
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  const defaults = () => ({mode: "system", mobile_mode: "system"});
  const validPreferences = value => !!value && modes.has(value.mode) && modes.has(value.mobile_mode);
  let preferences = defaults();
  // Follow the actual opted-in Basecamp view, not screen size or user agent.
  // The mobile bootstrap runs before this script, including OAuth and installed launches.
  function apply(next = preferences) {
    preferences = next;
    const mode = document.documentElement.dataset.mobilePreview === "true"
      ? preferences.mobile_mode : preferences.mode;
    document.documentElement.dataset.basecampAppearance =
      mode === "system" ? (system.matches ? "dark" : "light") : mode;
  }
  apply();
  system.addEventListener("change", () => apply());

  window.createBasecampPersonalAppearance = function ({client, el, message, getActor, getGeneration, getCache = () => null}) {
    const fields = {desktop: el("appearance-mode"), mobile: el("appearance-mobile-mode")};
    const keys = {desktop: "mode", mobile: "mobile_mode"};
    const retry = el("appearance-retry"), status = "personal-appearance-status";
    const cacheKey = "settings:personal-appearance";
    let saved = defaults(), ready = false, busy = false, request = 0;
    async function fetchPreferences(actor) {
      const {data, error} = await client.from("toolbox_personal_appearance")
        .select("mode,mobile_mode").eq("profile_id", actor).maybeSingle();
      if (error) throw Object.assign(new Error("Separate appearance unavailable"),{legacyFallback:true});
      if (data && !validPreferences(data)) throw new Error("Invalid appearance preferences");
      return data ? {mode:data.mode,mobile_mode:data.mobile_mode} : defaults();
    }
    function render() {
      for (const platform of Object.keys(fields)) {
        fields[platform].value = saved[keys[platform]];
        fields[platform].disabled = !ready || busy;
      }
      retry.hidden = ready || busy || !getActor();
      retry.disabled = busy;
    }
    function reset() {
      request++;
      saved = defaults();
      ready = busy = false;
      apply(saved);
      render();
      message(status, "");
    }
    async function change(platform, desired) {
      const actor = getActor(), generation = getGeneration(), current = ++request, cache = getCache();
      const valid = () => current === request && actor === getActor() && generation === getGeneration();
      busy = true;
      render();
      if (platform) fields[platform].value = desired;
      message(status, platform ? "Saving appearance…" : "Loading appearance…");
      try {
        if (platform) {
          const {data, error} = await client.rpc("save_toolbox_personal_platform_appearance",
            {p_expected_actor: actor, p_platform: platform, p_mode: desired});
          if (!valid()) return;
          if (error || !validPreferences(data) || data[keys[platform]] !== desired)
            throw new Error("Appearance save unavailable");
          cache?.invalidate(cacheKey);
          saved = {mode: data.mode, mobile_mode: data.mobile_mode};
        } else {
          let result;
          try{
            result=cache?await cache.read(cacheKey,()=>fetchPreferences(actor)):
              {value:await fetchPreferences(actor),refresh:null};
          }catch(error){
            if(!valid()||!error.legacyFallback)throw error;
            // During a frontend/database rollout, keep the previous appearance
            // without allowing a shared-mode write to overwrite either preference.
            const legacy = await client.from("toolbox_personal_appearance")
              .select("mode").eq("profile_id", actor).maybeSingle();
            if (!valid()) return;
            if (!legacy.error && (!legacy.data || modes.has(legacy.data.mode))) {
              const mode = legacy.data?.mode || "system";
              saved = {mode, mobile_mode: mode};
              apply(saved);
            }
            throw new Error("Separate appearance unavailable");
          }
          if(!valid())return;
          saved=result.value;
          // Do not replace subsequent changes or a different signed-in account.
          result.refresh?.then(value=>{
            if(valid()){saved=value;apply(saved);render();}
          }).catch(()=>{});
        }
        ready = true;
        apply(saved);
        message(status, platform ? (platform === "desktop" ? "Desktop" : "Mobile") + " appearance saved." : "");
      } catch {
        if (valid()) {
          if (!platform) ready = false;
          message(status, platform
            ? "Unable to confirm the save. Choose the mode again to retry."
            : "Unable to load separate appearance settings. Select Retry.", true);
        }
      } finally {
        if (valid()) {
          busy = false;
          render();
        }
      }
    }
    function load() {
      if (getActor() && !busy && (!ready || (getCache() && !getCache().isFresh(cacheKey)))) return change();
    }
    for (const platform of Object.keys(fields)) {
      const field = fields[platform];
      field.addEventListener("change", () => {
        if (getActor() && ready && !busy && field.value !== saved[keys[platform]] && modes.has(field.value))
          void change(platform, field.value);
      });
    }
    retry.addEventListener("click", () => void load());
    return {reset, load};
  };
})();
