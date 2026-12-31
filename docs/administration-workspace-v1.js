"use strict";
(function (root) {
  // Entries describe existing routes. The app creates those routes only after
  // evaluating role, delegation and position permissions for the current unit.
  const tabs = [
    ["unit", "Unit & Members", [
      ["Unit", ["appearance-panel", "venmo-panel"]],
      ["Colors", ["my-settings-panel:color-scheme", "my-settings-panel:section-background"]],
      ["Document Viewer", ["my-settings-panel:document-viewer"]],
      ["Members & Patrols", ["admin-panel", "patrol-admin-panel"]],
      ["Advancement records", ["scoutbook-admin-panel", "merit-badge-library-panel", "eagle-admin-panel"]]
    ]],
    ["navigation", "Navigation & Resources", [
      ["Quick Links", ["attendance-admin-panel", "quartermaster-admin-panel", "leadership-reports-panel:plc", "photos-panel"]]
    ]],
    ["permissions", "Roles & Permissions", [
      ["Access", ["roles-permissions-panel", "system-accounts-panel"]]
    ]],
    ["events", "Events & Calendars", [
      ["Calendars & planning", ["calendar-sources-admin-panel:sources", "calendar-sources-admin-panel", "scoutbook-calendar-admin-panel", "band-admin-panel", "trip-drive-admin-panel"]]
    ]],
    ["communications", "Communications", [
      ["Communication tools", ["announcements-admin-panel", "chat-admin-panel"]]
    ]],
    ["integrations", "Google Integrations", [
      ["Google Services", ["google-calendar-admin-panel", "google-drive-admin-panel"]],
      ["Feature Folders", ["historian-settings-panel"]]
    ]],
    ["system", "System Health", [
      ["System", ["system-health-panel", "backups-panel", "issue-admin-panel"]]
    ]]
  ];
  const labels = {
    "my-settings-panel:color-scheme": "Color Scheme",
    "my-settings-panel:section-background": "Section Background Color",
    "my-settings-panel:document-viewer": "Document Viewer",
    "resource-admin-panel": "Sections & Buttons",
    "leadership-reports-panel:plc": "Reports & PLC Settings",
    "attendance-admin-panel": "Attendance Settings",
    "quartermaster-admin-panel": "Quartermaster Settings",
    "photos-panel": "Photo & Album Settings",
    "eagle-admin-panel": "Eagles Nest",
    "packing-admin-panel": "Packing Lists Manager",
    "google-calendar-admin-panel": "Google Calendar",
    "google-drive-admin-panel": "Google Service Account",
    "historian-settings-panel": "Historian"
  };
  const descriptions = {
    "appearance-panel": "Unit name, number, type and defaults.",
    "my-settings-panel:color-scheme": "Choose the shared troop color scheme.",
    "my-settings-panel:section-background": "Choose the shared resource section background color.",
    "my-settings-panel:color-scheme": "Unit appearance and default theme.",
    "venmo-panel": "Manage Venmo payment details and QR code.",
    "admin-panel": "Manage members, pending accounts and linked families.",
    "patrol-admin-panel": "Manage patrols, assignments and membership.",
    "scoutbook-admin-panel": "Review and import advancement records.",
    "merit-badge-library-panel": "Manage the merit badge library.",
    "roles-permissions-panel": "Configure account, Scout and adult position access.",
    "leadership-permissions-panel": "Manage access by adult leadership position.",
    "system-accounts-panel": "Manage protected system accounts.",
    "calendar-sources-admin-panel:sources": "Manage calendar connections, additional calendars and historical retention.",
    "calendar-sources-admin-panel": "Manage event types, colors and filter availability.",
    "trip-drive-admin-panel": "Manage trip planning settings.",
    "announcements-admin-panel": "Create and manage unit announcements.",
    "chat-admin-panel": "Manage posts and supervised chats.",
    "google-calendar-admin-panel": "Review Google connections and calendar integration.",
    "google-drive-admin-panel": "Check the unit’s Drive connection and folder sharing.",
    "system-health-panel": "Review service availability, storage usage and warnings.",
    "backups-panel": "Review existing backups.",
    "issue-admin-panel": "Review reported issues and support requests."
  };
  // These are legacy directory shortcuts only. Their actual routes, resources,
  // left-navigation assignments and data remain intact and independently managed.
  const retiredDirectoryShortcuts = new Set([
    "resource-admin-panel", "resource-admin-panel:leadership-resources",
    "eagle-resources-admin-panel",
    "electronic-policy-panel", "resource-admin-panel:camping-gear",
    "parent-handbook-panel", "packing-admin-panel", "leadership-reports-panel:meetings"
  ]);
  const routeKey = button => [button.dataset.panel, button.dataset.tool].filter(Boolean).join(":");

  function catalog(buttons) {
    const byKey = new Map(buttons.filter(button => !button.hidden && !button.disabled).map(button => [routeKey(button), button]));
    // Integrations reuses the authorized Google route. Calendar Sources retains
    // its contextual shortcut to the same panel, not another configuration.
    const assigned = new Set(tabs.flatMap(([, , groups]) => groups.flatMap(([, keys]) => keys)));
    const entries = tabs.map(([id, label, groups]) => ({
      id,
      label,
      groups: groups.map(([name, keys]) => ({
        name,
        routes: keys.filter(key => byKey.has(key)).map(key => byKey.get(key))
      })).filter(group => group.routes.length)
    }));
    const extra = [...byKey].filter(([key]) => !assigned.has(key) && !retiredDirectoryShortcuts.has(key)).map(([, button]) => button);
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
    const header = make("header", "administration-heading");
    const headingText = make("div");
    headingText.append(heading, make("p", "", "Manage your unit’s navigation, content and settings."));
    const headingActions = make("div", "administration-heading-actions");
    headingActions.hidden = true;
    header.append(headingText, headingActions);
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
    const googleLayout=make("div","administration-google-layout");
    const googleDetail=make("section","administration-google-detail");
    googleDetail.hidden=true;
    googleLayout.append(groups,googleDetail);
    directory.append(title, visibility, googleLayout);
    host.append(header, menu, directory);
    let selected = "unit";
    let browsing = false;
    let lastActive = null;

    // Reuse the actual authorized Pictures & Albums panel, never a second set
    // of controls or database calls. Restore it before any ordinary navigation.
    const photosPanel = doc.getElementById("photos-panel");
    const photosHome = photosPanel && doc.createComment("Pictures & Albums original panel position");
    if (photosHome) photosPanel.before(photosHome);
    let inlinePhotoSource = null;
    let openingInlinePhotos = false;
    const googlePanels=new Map(tabs.find(t=>t[0]==="integrations")[2].flatMap(([,keys])=>keys).map(id=>[id,doc.getElementById(id)]).filter(([,panel])=>panel));
    const googleHomes=new Map([...googlePanels].map(([id,panel])=>{const home=doc.createComment("Original Google panel position");panel.before(home);return [id,home];}));
    let inlineGoogleSource=null,openingInlineGoogle=false;
    function closeInlineGoogle(hide=true){
      if(!inlineGoogleSource)return;
      const id=routeKey(inlineGoogleSource),panel=googlePanels.get(id);
      inlineGoogleSource=null;
      googleHomes.get(id)?.after(panel);
      if(hide)panel.hidden=true;
      googleDetail.replaceChildren();
    }
    function openInlineGoogle(source){
      if(nav.hidden||host.hidden||!browsing||selected!=="integrations"||!source.isConnected||source.hidden||source.disabled)return;
      const panel=googlePanels.get(routeKey(source));if(!panel)return;
      if(inlineGoogleSource===source&&googleDetail.contains(panel))return;
      openingInlineGoogle=true;
      try{source.click();}finally{openingInlineGoogle=false;}
      if(nav.hidden||!source.isConnected||source.hidden||source.disabled||panel.hidden)return;
      closeInlineGoogle(false);
      inlineGoogleSource=source;lastActive=[...nav.querySelectorAll("button[data-panel]")].find(button=>button.getAttribute("aria-current")==="page")||source;selected="integrations";browsing=true;
      googleDetail.replaceChildren(panel);
      render();
    }
    const authorizedPhotos = () => [...nav.querySelectorAll('button[data-panel="photos-panel"]')]
      .find(button => !button.hidden && !button.disabled && !button.dataset.tool);

    function closeInlinePhotos(hide = true) {
      if (!inlinePhotoSource) return;
      inlinePhotoSource = null;
      for (const dialog of photosPanel.querySelectorAll("dialog[open]")) dialog.close();
      photosHome.after(photosPanel);
      if (hide) photosPanel.hidden = true;
    }

    function openInlinePhotos(slot) {
      if (!photosPanel || nav.hidden || host.hidden || !browsing || selected !== "navigation"
          || !slot?.isConnected || !host.contains(slot)) return;
      const source = authorizedPhotos();
      if (!source) {
        closeInlinePhotos();
        slot.textContent = "Album management is unavailable for this account.";
        return;
      }
      if (inlinePhotoSource === source && slot.contains(photosPanel) && !photosPanel.hidden) return;
      closeInlinePhotos();
      openingInlinePhotos = true;
      try { source.click(); } finally { openingInlinePhotos = false; }
      if (nav.hidden || !source.isConnected || source.hidden || source.disabled || photosPanel.hidden
          || source.getAttribute("aria-current") !== "page") {
        slot.textContent = "Album management could not be opened.";
        return;
      }
      inlinePhotoSource = source;
      lastActive = source;
      slot.replaceChildren(photosPanel);
      render();
    }

    host.addEventListener("administration-inline-photos-open", event => openInlinePhotos(event.detail));
    host.addEventListener("administration-inline-photos-close", () => closeInlinePhotos());
    host.addEventListener("administration-route-changing", () => {
      if (openingInlinePhotos) return;
      closeInlineGoogle(false);
      closeInlinePhotos(false);
      if(openingInlineGoogle)return;
      browsing = false;
      lastActive = null;
    });
    host.addEventListener("administration-home", () => {
      if (nav.hidden || ![...nav.querySelectorAll('button[data-panel="admin-panel"]')].some(button => !button.hidden && !button.disabled)) return;
      closeInlinePhotos();
      closeInlineGoogle();
      selected = "unit";
      browsing = true;
      lastActive = null;
      render();
    });

    function render() {
      const visible = !nav.hidden && nav.querySelector("button[data-panel]") !== null;
      host.hidden = !visible;
      if (!visible) {
        closeInlineGoogle();
        closeInlinePhotos();
        host.parentElement.classList.remove("administration-browsing");
        browsing = false;
        lastActive = null;
        return;
      }
      const sources = [...nav.querySelectorAll("button[data-panel]")];
      const data = catalog(sources);
      const active = sources.find(button => button.getAttribute("aria-current") === "page");
      if (inlinePhotoSource && (authorizedPhotos() !== inlinePhotoSource || active !== inlinePhotoSource)) {
        const slot = photosPanel.parentElement;
        closeInlinePhotos();
        if (host.contains(slot) && !authorizedPhotos()) slot.textContent = "Album management is unavailable for this account.";
      }
      if(inlineGoogleSource&&(!sources.includes(inlineGoogleSource)||inlineGoogleSource.hidden||inlineGoogleSource.disabled||googlePanels.get(routeKey(inlineGoogleSource))?.hidden))closeInlineGoogle();
      if (active && active !== lastActive) {
        selected = data.find(entry => entry.groups.some(group => group.routes.includes(active)))?.id
          || selected;
        lastActive = active;
        browsing = false;
      }
      host.parentElement.classList.toggle("administration-browsing", browsing);
      const focused = menu.contains(doc.activeElement) ? doc.activeElement.dataset.adminTab : null;
      menu.replaceChildren(...data.map(entry => {
        const button = make("button", "secondary", entry.label);
        button.type = "button";
        button.dataset.adminTab = entry.id;
        if(entry.id==="system")button.dataset.healthTrailRoute="system";
        button.setAttribute("aria-pressed", String(entry.id === selected));
        button.addEventListener("click", () => {
          if(entry.id!=="integrations"&&inlineGoogleSource){
            const panel=googlePanels.get(routeKey(inlineGoogleSource));
            if(panel?.dispatchEvent(new CustomEvent("google-settings-can-leave",{cancelable:true}))===false)return;
            panel?.dispatchEvent(new CustomEvent("google-settings-discard"));
            closeInlineGoogle(false);
          }
          if (entry.id !== "navigation") closeInlinePhotos();
          else if (!browsing || selected !== "navigation") host.querySelector("#administration-layout")?.dispatchEvent(new CustomEvent("administration-selection-reset"));
          selected = entry.id;
          browsing = true;
          render();
          if (entry.id === "navigation") openInlinePhotos(host.querySelector(".administration-inline-photos"));
        });
        return button;
      }));
      if (focused) [...menu.children].find(button => button.dataset.adminTab === focused)?.focus();
      directory.hidden = !browsing;
      headingActions.hidden = !browsing || selected !== "navigation";
      if (!browsing) {root.BasecampSystemHealth?.syncNavigationTrail(doc);return;}
      const entry = data.find(item => item.id === selected);
      const google=entry.id==="integrations";
      googleLayout.classList.toggle("is-google",google);
      googleDetail.hidden=!google;
      if(google&&!inlineGoogleSource)googleDetail.replaceChildren(make("p","small","Select a Google service or feature folder."));
      title.textContent = entry.label;
      visibility.hidden = entry.id !== "navigation";
      groups.replaceChildren(...entry.groups.map(group => {
        const box = make("section", "administration-group");
        box.append(make("h3", "", group.name));
        for (const source of group.routes) {
          const button = make("button", "secondary administration-module");
          button.type = "button";
          if(google)button.setAttribute("aria-pressed",String(source===inlineGoogleSource));
          const icon = source.querySelector("svg");
          if (icon) button.append(icon.cloneNode(true));
          const key = routeKey(source);
          if(key==="system-health-panel")button.dataset.healthTrailRoute="health";
          const label = make("span", "administration-module-label");
          label.append(make("strong", "", labels[key] || source.textContent.trim()));
          if (descriptions[key]) label.append(make("small", "", descriptions[key]));
          const chevron = make("span", "administration-module-chevron", "›");
          chevron.setAttribute("aria-hidden", "true");
          button.append(label, chevron);
          button.addEventListener("click", () => {
            if (!source.isConnected || source.hidden || source.disabled || nav.hidden) return;
            if(google){openInlineGoogle(source);return;}
            if (key === "photos-panel") {
              selected = "navigation";
              browsing = true;
              host.querySelector("#administration-layout")?.dispatchEvent(new CustomEvent("administration-selection-reset"));
              render();
              const photosItem = host.querySelector('#administration-layout [data-layout-focus="edit-pictures"]');
              if (photosItem && !photosItem.disabled) photosItem.click();
              return;
            }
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
      root.BasecampSystemHealth?.syncNavigationTrail(doc);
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
