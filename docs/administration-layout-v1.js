"use strict";
(function (root) {
  const icons = ["home","calendar","image","people","pack","list","award","book","settings","file","video","link","checklist","star"];
  const audiences = [["everyone","Everyone"],["scout","Scouts"],["parent","Parents / Guardians"],["leader","Adult Leaders"],["admin","Administrators"]];
  const kinds = [
    ["tool","Existing BASE C.A.M.P. Tool"],["resource","Resource page"],["uploaded-documents","Uploaded documents"],
    ["google-document","Google Document"],["google-folder","Google Drive Folder"],["website","External website"],
    ["written","Written content"],["checklist","Interactive checklist"],["video","Video link"]
  ];
  const referenceKinds = new Set(["resource","uploaded-documents","written","checklist"]);

  function create({client, getUnit, getAdminUnit, getGeneration, tools, icon, editor, nav, panel,
                   enter, listResources, openResource}) {
    const doc = editor.ownerDocument;
    const make = (tag, label, className) => {
      const node = doc.createElement(tag);
      if (label) node.textContent = label;
      if (className) node.className = className;
      return node;
    };
    const action = (label, act) => {
      const button = make("button", label, "secondary");
      button.type = "button";
      button.addEventListener("click", act);
      return button;
    };
    const heading = make("h3", "Nav Items");
    const list = make("div", "", "administration-layout-list");
    const detail = make("div", "", "administration-layout-detail");
    const controls = make("div", "", "administration-layout-actions");
    const status = make("p");
    status.setAttribute("role", "status");
    const dialog = make("dialog");
    const dialogTitle = make("h3");
    const form = make("form");
    dialog.append(dialogTitle, form);
    const workspace = make("div", "", "administration-layout-workspace");
    workspace.append(list, detail);
    editor.append(heading, controls, status, workspace, dialog);
    let revision = 0, serial = 0, loaded = false, busy = false;
    let selected = null, baseline = [], draft = [], members = [], resourceOptions = [];

    const dirty = () => JSON.stringify(baseline) !== JSON.stringify(draft);
    const fresh = (label, defaults = {}) => ({id: root.crypto.randomUUID(), label, hidden: false, ...defaults});
    const current = () => draft.find(item => item.id === selected) || draft[0];
    const option = ([value, caption]) => {
      const node = make("option", caption);
      node.value = value;
      return node;
    };
    function field(label, input) {
      const node = make("label", label);
      node.append(input);
      return node;
    }
    function choose(options, value) {
      const select = make("select");
      select.append(...options.map(option));
      select.value = value;
      return select;
    }
    function memberPage(item, preview = false, audience = "everyone") {
      const content = make("div", "", "administration-navigation-page");
      content.append(make("h2", item.label));
      const allowed = entry => !entry.hidden && (!entry.roles || audience === "everyone" || entry.roles.includes("everyone") || entry.roles.includes(audience));
      for (const section of item.sections.filter(allowed)) {
        const box = make("section", "", "administration-group");
        box.append(make("h3", section.label));
        for (const button of section.buttons.filter(allowed)) {
          let control;
          if (preview) {
            control = action(button.label, () => {});
            control.disabled = true;
          } else if (button.kind === "tool") {
            const tool = tools[button.target];
            if (!tool?.allowed()) continue;
            control = action(button.label, tool.open);
          } else if (referenceKinds.has(button.kind)) {
            control = action(button.label, () => openResource(button.target));
          } else {
            let url;
            try { url = new URL(button.target); } catch { continue; }
            if (url.protocol !== "https:" || url.username || url.password) continue;
            control = make("a", button.label, "secondary administration-module");
            control.href = url.href;
            control.target = "_blank";
            control.rel = "noopener noreferrer";
          }
          if (control.tagName === "BUTTON") control.classList.add("administration-module");
          control.prepend(icon(button.icon));
          box.append(control);
        }
        if (box.children.length>1) content.append(box);
      }
      return content;
    }
    function renderMembers() {
      const roots = [nav, doc.getElementById("account-navigation")];
      for (const rootNode of roots) {
        for (const button of rootNode.querySelectorAll("[data-administration-nav-item]")) button.remove();
      }
      for (const item of members) {
        for (const rootNode of roots) {
          const control = action(item.label, () => {
            if (!enter()) return;
            panel.replaceChildren(memberPage(item));
            panel.hidden = false;
            for (const link of doc.querySelectorAll('[data-administration-nav-item="'+item.id+'"]')) link.setAttribute("aria-current", "page");
            panel.querySelector("h2").tabIndex = -1;
            panel.querySelector("h2").focus();
          });
          control.prepend(icon(item.icon));
          control.dataset.administrationNavItem = item.id;
          rootNode.append(control);
        }
      }
    }
    function closeMember() {
      panel.hidden = true;
      panel.replaceChildren();
      for (const button of doc.querySelectorAll("[data-administration-nav-item]")) button.removeAttribute("aria-current");
    }
    function move(items, index, direction) {
      const target = index + direction;
      if (target < 0 || target >= items.length) return;
      [items[index],items[target]] = [items[target],items[index]];
      render();
    }
    function row(items, entry, index, edit) {
      const element = make("div", "", "administration-layout-row");
      element.append(action(entry.label + (entry.hidden ? " (Hidden)" : ""), edit));
      for (const [direction, label] of [[-1,"Move up"],[1,"Move down"]]) {
        const button = action(direction === -1 ? "↑" : "↓", () => move(items,index,direction));
        button.disabled = busy || !items[index+direction];
        button.setAttribute("aria-label", label + " " + entry.label);
        element.append(button);
      }
      return element;
    }
    function render() {
      editor.hidden = !loaded || getUnit() !== getAdminUnit();
      if (editor.hidden) return;
      const item = current();
      const add = action("Add Nav Item", () => editEntry("Nav Item", draft, null));
      const preview = action("Preview", () => showPreview(item));
      const discard = action("Discard changes", () => { draft = structuredClone(baseline); render(); });
      const save = action("Save changes", () => void saveLayout());
      add.disabled = busy;
      preview.disabled = !item || busy;
      discard.disabled = save.disabled = busy || !dirty();
      controls.replaceChildren(add, preview, discard, save);
      list.replaceChildren(...draft.map((entry, i) => row(draft, entry, i, () => {
        selected = entry.id;
        render();
      })));
      detail.replaceChildren();
      if (!item) return;
      detail.append(make("h3", item.label), action("Edit Nav Item", () => editEntry("Nav Item", draft, item)));
      for (const [i, section] of item.sections.entries()) {
        const box = make("section", "", "administration-group");
        box.append(row(item.sections, section, i, () => editEntry("Section", item.sections, section)));
        for (const [j, button] of section.buttons.entries()) {
          box.append(row(section.buttons, button, j, () => editEntry("Button", section.buttons, button, item)));
        }
        box.append(action("Add Button", () => editEntry("Button", section.buttons, null, item)));
        detail.append(box);
      }
      detail.append(action("Add Section", () => editEntry("Section", item.sections, null)));
    }
    function showPreview(item) {
      if (!item) return;
      dialogTitle.textContent = "Member preview";
      const role = choose(audiences, "everyone");
      const area = make("div");
      const draw = () => {
        if (item.hidden || role.value !== "everyone" && !item.roles.includes("everyone") && !item.roles.includes(role.value)) {
          area.replaceChildren(make("p", "This Nav Item is hidden for this audience."));
        } else area.replaceChildren(memberPage(item, true, role.value));
      };
      role.addEventListener("change", draw);
      form.replaceChildren(field("View as",role), area, action("Back to Admin", () => dialog.close()));
      form.onsubmit = event => event.preventDefault();
      draw();
      dialog.showModal();
    }
    function editEntry(type, entries, entry, item) {
      if (busy) return;
      dialogTitle.textContent = (entry ? "Edit " : "Add ") + type;
      const label = make("input");
      label.required = true;
      label.maxLength = 80;
      label.value = entry?.label || "";
      const hidden = make("input");
      hidden.type = "checkbox";
      hidden.checked = entry?.hidden || false;
      const glyph = choose(icons.map(name => [name,name]), entry?.icon || "book");
      const roles = choose(audiences, entry?.roles?.[0] || "everyone");
      const kind = choose(kinds, entry?.kind || "resource");
      const destination = make("div");
      const placement = type === "Button"
        ? choose(item.sections.map(section => [section.id,section.label]), item.sections.find(section => section.buttons === entries).id)
        : null;
      let target;
      function drawTarget() {
        const value = kind.value === entry?.kind ? entry.target : "";
        if (kind.value === "tool") {
          target = choose(Object.entries(tools).map(([key, tool]) => [key, tool.label]), value);
        } else if (referenceKinds.has(kind.value)) {
          const valid = resource => kind.value === "resource" || resource.card_type === ({written:"written",checklist:"checklist","uploaded-documents":"native-upload"})[kind.value];
          target = choose([["","Select a saved resource"],...resourceOptions.filter(valid).map(resource => [resource.id,resource.title])], value);
        } else {
          target = make("input");
          target.type = "url";
          target.maxLength = 2048;
          target.value = value;
        }
        target.required = true;
        destination.replaceChildren(field("Destination", target));
      }
      form.replaceChildren(field(type === "Button" ? "Button label" : type+" name",label));
      if (type !== "Section") form.append(field("Icon",glyph), field("Visibility",roles));
      if (type === "Button") {
        form.append(field("Destination type",kind), destination, field("Section",placement));
        kind.addEventListener("change",drawTarget);
        drawTarget();
      }
      form.append(field(type === "Nav Item" ? "Hide from Left Nav" : "Hide "+type,hidden));
      const submit = make("button", "Apply");
      submit.type = "submit";
      form.append(action("Cancel",()=>dialog.close()), submit);
      if (entry) form.append(action("Remove "+type, () => {
        if (!root.confirm("Remove this "+type+" from the layout?")) return;
        entries.splice(entries.indexOf(entry),1);
        dialog.close();
        render();
      }));
      form.onsubmit = event => {
        event.preventDefault();
        if (!label.value.trim()) return;
        const attributes = {label:label.value.trim(),hidden:hidden.checked};
        if (type !== "Section") Object.assign(attributes,{icon:glyph.value,roles:[roles.value]});
        if (type === "Button") Object.assign(attributes,{kind:kind.value,target:target.value.trim()});
        const rowEntry = entry || fresh(attributes.label,type === "Nav Item" ? {sections:[]} : type === "Section" ? {buttons:[]} : {});
        Object.assign(rowEntry,attributes);
        const destinationEntries = placement ? item.sections.find(section => section.id === placement.value).buttons : entries;
        if (entry && entries !== destinationEntries) entries.splice(entries.indexOf(entry),1);
        if (!entry || entries !== destinationEntries) destinationEntries.push(rowEntry);
        if (type === "Nav Item") selected = rowEntry.id;
        dialog.close();
        render();
      };
      dialog.showModal();
    }
    async function load() {
      reset();
      const unit = getUnit(), generation = getGeneration(), request = serial;
      if (!unit) return;
      const matches = () => request === serial && unit === getUnit() && generation === getGeneration();
      const read = edit => client.rpc("get_toolbox_admin_navigation_layout",{p_unit_id:unit,p_edit:edit});
      try {
        const [result, edit] = await Promise.all([
          read(false),
          getAdminUnit()===unit ? Promise.all([read(true),listResources()]) : null
        ]);
        if (matches() && !result.error && Array.isArray(result.data?.items)) {
          members = result.data.items;
          renderMembers();
        }
        if (!edit) return;
        const [manager, resources] = edit;
        if (!matches() || manager.error || !Array.isArray(manager.data?.items)) return;
        baseline=manager.data.items;
        draft=structuredClone(baseline);
        revision=manager.data.revision;
        resourceOptions=resources;
        loaded=true;
        render();
      } catch {}
    }
    async function saveLayout() {
      const unit = getAdminUnit(), generation = getGeneration(), request = serial;
      if (!unit || !loaded || busy || !dirty()) return;
      const matches = () => request === serial && unit === getAdminUnit() && generation === getGeneration();
      busy=true;
      render();
      status.textContent="Saving navigation layout…";
      try {
        const result = await client.rpc("save_toolbox_admin_navigation_layout",{
          p_unit_id:unit,p_expected_revision:revision,p_items:draft
        });
        if (!matches()) return;
        if (result.error || !Array.isArray(result.data?.items)) throw result.error || Error();
        baseline=result.data.items;
        draft=structuredClone(baseline);
        revision=result.data.revision;
        const member=await client.rpc("get_toolbox_admin_navigation_layout",{p_unit_id:unit,p_edit:false});
        if (!matches()) return;
        if (!member.error && Array.isArray(member.data?.items)) {
          members=member.data.items;
          renderMembers();
        }
        status.textContent="Navigation layout saved.";
      } catch (error) {
        if (matches()) status.textContent=error?.code==="40001"
          ? "The layout changed. Refresh before saving again." : "Could not save. Check the Destinations and try again.";
      } finally {
        if (matches()) { busy=false; render(); }
      }
    }
    function reset() {
      serial++;
      loaded=busy=false;
      selected=null;
      draft=baseline=members=resourceOptions=[];
      status.textContent="";
      if (dialog.open) dialog.close();
      closeMember();
      renderMembers();
      render();
    }
    return {load, reset, closeMember};
  }

  root.createBasecampAdministrationLayout = create;
})(window);
