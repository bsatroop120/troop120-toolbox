"use strict";
(function (root) {
  const groups = [
    {
      page: "pictures",
      title: "Pictures & Albums",
      items: [["pictures", "Hide from Left Nav", '#navigation [data-panel="photos-panel"], #account-navigation [data-panel="photos-panel"]']]
    },
    {
      page: "new",
      title: "New Scouts & Parents",
      items: [["new-scouts-parents", "Hide from Left Nav", '#navigation [data-panel="welcome-panel"], #account-navigation [data-panel="welcome-panel"]']]
    },
    {
      page: "leadership",
      title: "PLC & Leadership",
      items: [
        ["reports", "Hide Reports", '#leadership-navigation [data-section="reports"], [data-leadership-card="reports"]'],
        ["attendance", "Hide Attendance", '#leadership-navigation [data-section="attendance"], [data-leadership-card="attendance"]'],
        ["quartermaster", "Hide Quartermaster", '#leadership-navigation [data-section="quartermaster"], [data-leadership-card="quartermaster"]']
      ]
    },
    {
      page: "desk",
      title: "Troop Desk",
      items: [
        ["annual-calendar", "Hide Annual Calendar", '#resources-annual-calendar-nav, #resource-center-panel [data-resource-target="resources-annual-calendar-nav"]'],
        ["eagles-nest", "Hide Eagles Nest", '#resources-eagles-nav, #resource-center-panel [data-resource-target="resources-eagles-nav"]']
      ]
    }
  ];
  const items = groups.flatMap(group => group.items);
  const allowed = new Set(items.map(([key]) => key));

  function parse(value) {
    if (!value || !Number.isSafeInteger(value.revision) || value.revision < 0
        || !Array.isArray(value.hidden) || value.hidden.some(key => !allowed.has(key))
        || new Set(value.hidden).size !== value.hidden.length) return null;
    return {revision: value.revision, hidden: new Set(value.hidden)};
  }

  function create({client, getUnit, getAdminUnit, getGeneration, editor, nav}) {
    const doc = editor.ownerDocument;
    const make = (tag, label) => {
      const node = doc.createElement(tag);
      if (label) node.textContent = label;
      return node;
    };
    const form = make("form");
    const title = make("h3", "Visibility");
    const status = make("p");
    status.setAttribute("role", "status");
    const inputs = new Map();
    const panels = new Map();
    form.append(title);
    for (const group of groups) {
      const row = make("fieldset");
      row.setAttribute("aria-label", group.title);
      panels.set(group.page, row);
      for (const [key, text] of group.items) {
        const label = make("label");
        const input = make("input");
        input.type = "checkbox";
        input.addEventListener("change", sync);
        label.append(make("span", text), input);
        row.append(label);
        inputs.set(key, input);
      }
      form.append(row);
    }
    const actions = make("div");
    const discard = make("button", "Discard visibility changes");
    discard.type = "button";
    discard.className = "secondary";
    const save = make("button", "Save visibility");
    save.type = "submit";
    actions.append(discard, save);
    form.append(actions, status);
    editor.append(form);
    let saved = null;
    let busy = false;
    let serial = 0;

    let page = null;
    const pageKeys = () => (groups.find(group => group.page === page)?.items || []).map(([key])=>key);
    function sync() {
      const active = Boolean(saved && getAdminUnit() === getUnit() && panels.has(page));
      const changes = active && pageKeys().some(key => inputs.get(key).checked !== saved.hidden.has(key));
      editor.hidden = !active;
      for (const [key, panel] of panels) panel.hidden = key !== page;
      save.disabled = discard.disabled = busy || !changes;
      for (const input of inputs.values()) input.disabled = !active || busy;
    }
    function apply() {
      for (const [key, , selector] of items) {
        for (const element of doc.querySelectorAll(selector)) {
          element.toggleAttribute("data-administration-hidden", Boolean(saved?.hidden.has(key)));
        }
      }
    }
    function restore(keys = inputs.keys()) {
      for (const key of keys) inputs.get(key).checked = Boolean(saved?.hidden.has(key));
      sync();
    }
    function reset() {
      serial++;
      saved = null;
      busy = false;
      status.textContent = "";
      restore();
      apply();
    }
    async function load() {
      reset();
      const unit = getUnit(), generation = getGeneration(), request = serial;
      if (!unit) return;
      try {
        const response = await client.rpc("get_toolbox_admin_navigation_visibility", {p_unit_id: unit});
        if (serial !== request || getUnit() !== unit || getGeneration() !== generation || response.error) return;
        saved = parse(response.data);
        restore();
        apply();
      } catch {
        // Older database revisions keep their existing navigation.
      }
    }
    editor.addEventListener("administration-nav-item", event => {
      if (page !== event.detail) status.textContent = "";
      page = event.detail;
      sync();
    });
    discard.addEventListener("click", () => { restore(pageKeys()); status.textContent = ""; });
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const unit = getAdminUnit(), generation = getGeneration(), request = serial;
      if (!unit || unit !== getUnit() || !saved || save.disabled) return;
      const current = () => request === serial && unit === getAdminUnit() && generation === getGeneration();
      const savingPage = page;
      const keys = pageKeys();
      const next = new Set(saved.hidden);
      for (const key of keys) {
        if (inputs.get(key).checked) next.add(key);
        else next.delete(key);
      }
      const clean = [...inputs.keys()].filter(key => keys.includes(key) || inputs.get(key).checked === saved.hidden.has(key));
      const showStatus = message => { if (page === savingPage) status.textContent = message; };
      busy = true;
      sync();
      showStatus("Saving visibility…");
      try {
        const response = await client.rpc("save_toolbox_admin_navigation_visibility", {
          p_unit_id: unit, p_expected_revision: saved.revision, p_hidden: [...next]
        });
        if (!current()) return;
        const result = !response.error && parse(response.data);
        if (!result) throw response.error || Error();
        saved = result;
        restore(clean);
        apply();
        showStatus("Visibility saved.");
      } catch (error) {
        if (current()) showStatus(error?.code === "40001"
          ? "Another administrator updated visibility. Refresh before saving again."
          : "Could not save visibility. Try again.");
      } finally {
        if (current()) { busy = false; sync(); }
      }
    });
    const observer = new MutationObserver(apply);
    observer.observe(nav, {subtree: true, childList: true});
    observer.observe(doc.getElementById("account-navigation"), {subtree: true, childList: true});
    reset();
    return {load, reset};
  }

  if (typeof module !== "undefined" && module.exports) module.exports = {groups, parse};
  else root.createBasecampAdministrationVisibility = create;
})(typeof window === "undefined" ? globalThis : window);
