"use strict";
(function (root) {
  // Entries describe existing routes. The app creates those routes only after
  // evaluating role, delegation and position permissions for the current unit.
  const tabs = [
    ["unit", "Unit & Members", [
      ["Unit", ["appearance-panel", "my-settings-panel:color-scheme"]],
      ["Members & Patrols", ["admin-panel", "patrol-admin-panel"]],
      ["Advancement records", ["scoutbook-admin-panel", "merit-badge-library-panel"]]
    ]],
    ["navigation", "Navigation & Resources", [
      ["Nav Items", ["resource-admin-panel", "photos-panel"]],
      ["PLC & Leadership", ["leadership-reports-panel:plc", "attendance-admin-panel", "quartermaster-admin-panel", "resource-admin-panel:leadership-resources"]],
      ["Troop Desk", ["eagle-admin-panel", "eagle-resources-admin-panel", "bylaws-panel", "electronic-policy-panel", "resource-admin-panel:camping-gear", "venmo-panel"]],
      ["New Scouts & Parents", ["parent-handbook-panel"]],
      ["Sections & Buttons", ["packing-admin-panel", "leadership-reports-panel:meetings"]]
    ]],
    ["permissions", "Roles & Permissions", [
      ["Access", ["roles-permissions-panel", "leadership-permissions-panel", "system-accounts-panel"]]
    ]],
    ["events", "Events & Calendars", [
      ["Calendars & planning", ["calendar-sources-admin-panel", "scoutbook-calendar-admin-panel", "band-admin-panel", "trip-drive-admin-panel"]]
    ]],
    ["communications", "Communications", [
      ["Communication tools", ["announcements-admin-panel", "chat-admin-panel"]]
    ]],
    ["integrations", "Integrations", [
      ["Connected services", ["google-calendar-admin-panel"]]
    ]],
    ["system", "System Health", [
      ["System", ["system-health-panel", "backups-panel", "issue-admin-panel"]]
    ]]
  ];
  const labels = {
    "resource-admin-panel": "Sections & Buttons",
    "leadership-reports-panel:plc": "Reports & PLC Settings",
    "attendance-admin-panel": "Attendance Settings",
    "quartermaster-admin-panel": "Quartermaster Settings",
    "eagle-admin-panel": "Eagles Nest",
    "packing-admin-panel": "Packing Lists Manager",
    "google-calendar-admin-panel": "Google Integrations"
  };
  const routeKey = button => [button.dataset.panel, button.dataset.tool].filter(Boolean).join(":");

  function catalog(buttons) {
    const byKey = new Map(buttons.filter(button => !button.hidden && !button.disabled).map(button => [routeKey(button), button]));
    const assigned = new Set(tabs.flatMap(([, , groups]) => groups.flatMap(([, keys]) => keys)));
    const entries = tabs.map(([id, label, groups]) => ({
      id,
      label,
      groups: groups.map(([name, keys]) => ({
        name,
        routes: keys.filter(key => byKey.has(key)).map(key => byKey.get(key))
      })).filter(group => group.routes.length)
    }));
    const extra = [...byKey].filter(([key]) => !assigned.has(key)).map(([, button]) => button);
    if (extra.length) entries.at(-1).groups.push({name: "Additional tools", routes: extra});
    return entries;
  }

  function create(nav, host) {
    const doc = host.ownerDocument;
    const make = (tag, className, label) => {
      const node = doc.createElement(tag);
      if (className) node.className = className;
      if (label) node.textContent = label;
      return node;
    };
    const heading = make("h1", "", "Administration");
    nav.dataset.administrationWorkspace = "true";
    const menu = make("nav", "administration-tabs");
    menu.setAttribute("aria-label", "Administration sections");
    const directory = make("section", "administration-directory");
    const title = make("h2");
    const groups = make("div", "administration-groups");
    const visibility = make("div", "administration-visibility-slot");
    for (const id of ["administration-layout","administration-visibility"]) {
      const editor = doc.getElementById(id);
      if (editor) visibility.append(editor);
    }
    directory.append(title, visibility, groups);
    host.append(heading, menu, directory);
    let selected = "unit";
    let browsing = false;
    let lastActive = null;

    function render() {
      const visible = !nav.hidden && nav.querySelector("button[data-panel]") !== null;
      host.hidden = !visible;
      host.parentElement.classList.toggle("administration-browsing", visible && browsing);
      if (!visible) {
        browsing = false;
        lastActive = null;
        return;
      }
      const sources = [...nav.querySelectorAll("button[data-panel]")];
      const data = catalog(sources);
      const active = sources.find(button => button.getAttribute("aria-current") === "page");
      if (active && active !== lastActive) {
        selected = data.find(entry => entry.groups.some(group => group.routes.includes(active)))?.id || selected;
        lastActive = active;
        browsing = false;
      }
      const focused = menu.contains(doc.activeElement) ? doc.activeElement.dataset.adminTab : null;
      menu.replaceChildren(...data.map(entry => {
        const button = make("button", "secondary", entry.label);
        button.type = "button";
        button.dataset.adminTab = entry.id;
        button.setAttribute("aria-pressed", String(entry.id === selected));
        button.addEventListener("click", () => {
          selected = entry.id;
          browsing = true;
          render();
        });
        return button;
      }));
      if (focused) [...menu.children].find(button => button.dataset.adminTab === focused)?.focus();
      directory.hidden = !browsing;
      if (!browsing) return;
      const entry = data.find(item => item.id === selected);
      title.textContent = entry.label;
      visibility.hidden = entry.id !== "navigation";
      groups.replaceChildren(...entry.groups.map(group => {
        const box = make("section", "administration-group");
        box.append(make("h3", "", group.name));
        for (const source of group.routes) {
          const button = make("button", "secondary administration-module");
          button.type = "button";
          const icon = source.querySelector("svg");
          if (icon) button.append(icon.cloneNode(true));
          button.append(make("span", "", labels[routeKey(source)] || source.textContent.trim()));
          button.addEventListener("click", () => {
            if (!source.isConnected || source.hidden || source.disabled || nav.hidden) return;
            source.click();
            if (source.getAttribute("aria-current") === "page") {
              browsing = false;
              render();
              heading.tabIndex = -1;
              heading.focus();
            }
          });
          box.append(button);
        }
        return box;
      }));
      if (!entry.groups.length) groups.append(make("p", "small", "No tools are available in this tab for your account."));
    }

    render();
    new MutationObserver(render).observe(nav, {
      subtree: true, childList: true, attributes: true,
      attributeFilter: ["hidden", "disabled", "aria-current"]
    });
  }

  function mount() {
    const nav = root.document.getElementById("admin-navigation");
    const host = root.document.getElementById("administration-workspace");
    if (nav && host) create(nav, host);
  }

  if (typeof module !== "undefined" && module.exports) module.exports = {catalog, routeKey, tabs};
  else if (root.document.readyState === "loading") root.addEventListener("DOMContentLoaded", mount, {once:true});
  else mount();
})(typeof window === "undefined" ? globalThis : window);
