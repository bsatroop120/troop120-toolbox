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
  const builtins = [
    ["dashboard","Dashboard","home","fixed"],["upcoming","Upcoming Events","calendar","fixed"],
    ["pictures","Pictures & Albums","image","photos"],["patrols","Patrols","people","extendable","patrol-center-panel"],
    ["packing","Packing Lists","pack","editable","packing-panel"],["leadership","PLC & Leadership","list","extendable","leadership-reports-panel"],
    ["advancement","My Advancement","award","extendable","advancement-panel"],["desk","Troop Desk","book","editable","resource-center-panel"],
    ["new","New Scouts & Parents","people","extendable","welcome-panel"],["admin","Admin","settings","fixed"],
    ["settings","My Settings","settings","fixed"]
  ];
  const defaultSelection = "dashboard";
  const defaultFor = anchor => builtins.find(([key]) => key === anchor);
  const protectedSections = {
    patrols:[["Patrol Tools",["Menu Planning"],["Patrol Roster"]]],
    // Leadership and Troop Desk rows are managed by the visibility editor.
    advancement:[
      ["Rank",["Rank advancement"]],["Merit Badges",["Merit badge workbooks"]],["Playbook"]
    ],
    new:[
      ["Welcome",["Welcome"]],["Orientation Slideshow",["Orientation Slideshow"]],["First Campout Gear",["First Campout Gear"]]
    ]
  };
  const sidebarLinks = {
    packing:'#navigation [data-nav-key="packing"], #account-navigation [data-panel="packing-panel"]',
    desk:'#navigation [data-nav-key="resources"], #account-navigation [data-panel="resource-center-panel"]'
  };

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
    const picker = make("section", "", "administration-layout-picker");
    const pickerHeader = make("header", "", "administration-picker-header");
    const pickerTitle = make("div");
    pickerTitle.append(make("h3", "Nav Items"), make("p", "Choose an item to edit."));
    const addSlot = make("div");
    pickerHeader.append(pickerTitle, addSlot);
    const list = make("div", "", "administration-layout-list");
    const detail = make("section", "", "administration-layout-detail");
    const photoSlot = make("div", "", "administration-inline-photos");
    photoSlot.setAttribute("aria-label", "Album management");
    const closeInlinePhotos = () => editor.dispatchEvent(new CustomEvent("administration-inline-photos-close", {bubbles:true}));
    const controls = make("div", "", "administration-layout-actions");
    const topActions = doc.querySelector("#administration-workspace .administration-heading-actions");
    const visibility = doc.getElementById("administration-visibility");
    if (topActions) topActions.append(controls);
    const status = make("p");
    status.setAttribute("role", "status");
    const changes = make("span");
    const footer = make("div", "", "administration-editor-footer");
    const dialog = make("dialog");
    const dialogTitle = make("h3");
    dialogTitle.id = "administration-layout-dialog-title";
    dialog.setAttribute("aria-labelledby", dialogTitle.id);
    const form = make("form");
    dialog.append(dialogTitle, form);
    const workspace = make("div", "", "administration-layout-workspace");
    picker.append(pickerHeader, list);
    workspace.append(picker, detail);
    if (!topActions) editor.append(controls);
    editor.append(workspace, footer, status, dialog);
    let revision = 0, serial = 0, loaded = false, busy = false;
    let selected = defaultSelection, baseline = [], draft = [], members = [], resourceOptions = [], suppressed = [];
    const originalLinks = new WeakMap();

    const dirty = () => JSON.stringify(baseline) !== JSON.stringify(draft);
    const fresh = (label, defaults = {}) => ({id: root.crypto.randomUUID(), label, hidden: false, ...defaults});
    const current = () => draft.find(item => item.id === selected || item.anchor === selected);
    const editableCustom = () => draft.filter(item=>!item.anchor);
    function withBuiltins(items) {
      return [...items,...builtins.filter(([anchor,,,mode]) => ["editable","extendable"].includes(mode)
        && !items.some(item=>item.anchor===anchor)).map(([anchor,label,glyph])=>
        fresh(label,{anchor,icon:glyph,roles:["everyone"],sections:[]}))];
    }
    const option = ([value, caption]) => {
      const node = make("option", caption);
      node.value = value;
      return node;
    };
    function field(label, input) {
      const node = make("label");
      if (input.type === "checkbox") {
        node.className = "administration-dialog-checkbox";
        node.append(input, make("span", label));
      } else node.append(make("span", label), input);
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
      for(const [anchor, selector] of Object.entries(sidebarLinks)){
        const override=members.find(item=>item.anchor===anchor);
        for(const link of doc.querySelectorAll(selector)){
          link.toggleAttribute("data-administration-layout-hidden",suppressed.includes(anchor));
          const label=link.querySelector("span");
          if(!label)continue;
          if(!originalLinks.has(link))originalLinks.set(link,{label:label.textContent,glyph:link.querySelector("svg")?.cloneNode(true)});
          const original=originalLinks.get(link);
          label.textContent=override?.label||original.label;
          if(override)link.querySelector("svg")?.replaceWith(icon(override.icon));
          else if(original.glyph)link.querySelector("svg")?.replaceWith(original.glyph.cloneNode(true));
        }
      }
      for (const item of members.filter(entry=>!entry.anchor)) {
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
      for (const block of doc.querySelectorAll("[data-administration-extension]")) block.remove();
    }
    function renderExtension(panelId,tool) {
      const builtin=builtins.find(([, , , ,target])=>target===panelId);
      if(!builtin||builtin[0]==="leadership"&&typeof tool==="string"&&tool!=="home")return;
      const item=members.find(entry=>entry.anchor===builtin[0]);
      if(!item?.sections.length)return;
      const addition=memberPage(item);
      addition.firstElementChild.remove();
      if(!addition.children.length)return;
      addition.dataset.administrationExtension=builtin[0];
      doc.getElementById(panelId).append(addition);
    }
    function move(items, index, direction) {
      const target = index + direction;
      if (target < 0 || target >= items.length) return;
      const first=draft.indexOf(items[index]), second=draft.indexOf(items[target]);
      if(first>=0&&second>=0){
        [draft[first],draft[second]]=[draft[second],draft[first]];
      }else{
        [items[index],items[target]]=[items[target],items[index]];
      }
      render();
    }
    function row(items, entry, index, edit) {
      const element = make("div", "", "administration-layout-row");
      element.append(action(entry.label + (entry.hidden ? " (Hidden)" : ""), edit));
      const handle=make("span","↕","administration-drag-handle");
      handle.setAttribute("aria-hidden","true");
      handle.draggable=!busy;
      handle.addEventListener("dragstart",event=>{
        event.dataTransfer.setData("text/plain",entry.id);
        event.dataTransfer.effectAllowed="move";
      });
      element.addEventListener("dragover",event=>event.preventDefault());
      element.addEventListener("drop",event=>{
        event.preventDefault();
        const from=items.findIndex(source=>source.id===event.dataTransfer.getData("text/plain"));
        if(!busy&&from>=0&&from!==index)move(items,from,index-from);
      });
      element.append(handle);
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
      controls.hidden = editor.hidden;
      if (editor.hidden || selected !== "pictures") closeInlinePhotos();
      if (editor.hidden) return;
      const item = current();
      const add = action("Add Nav Item", () => editEntry("Nav Item", draft, null));
      const preview = action("Preview", () => showPreview(item));
      const discard = action("Discard layout changes", () => { draft = structuredClone(baseline); render(); });
      const save = action("Save layout", () => void saveLayout());
      add.disabled = busy;
      preview.disabled = !item || busy;
      discard.disabled = save.disabled = busy || !dirty();
      save.classList.remove("secondary");
      addSlot.replaceChildren(add);
      controls.replaceChildren(preview, save);
      changes.textContent = dirty() ? "Unsaved layout changes" : "Layout saved";
      footer.replaceChildren(changes, discard);
      const navLabel = (label, glyph, description) => {
        const text = make("span", "", "administration-nav-label");
        text.append(make("strong", label));
        if (description) text.append(make("small", description));
        return [icon(glyph), text];
      };
      const builtinRows = builtins.map(([anchor,label,glyph,mode]) => {
        const entry = draft.find(item => item.anchor === anchor);
        const link=action("",()=>{selected=anchor;render();});
        link.append(...navLabel(entry?.label || label, entry?.icon || glyph, entry?.hidden ? "Hidden from Left Nav" :
          {fixed:"Protected",extendable:"Protected · expandable",photos:"Albums & visibility"}[mode]));
        link.setAttribute("aria-pressed",String(selected===anchor));
        return link;
      });
      const custom = editableCustom();
      list.replaceChildren(...builtinRows,...custom.map((entry, i) => {
        const line = row(custom, entry, i, () => { selected = entry.id; render(); });
        const link = line.firstElementChild;
        link.setAttribute("aria-pressed",String(selected===entry.id));
        link.replaceChildren(...navLabel(entry.label, entry.icon, entry.hidden ? "Hidden from Left Nav" : "Custom"));
        return line;
      }));
      const builtin=defaultFor(selected);
      const header = make("header", "", "administration-detail-header");
      const title = make("div");
      const name = make("h3");
      if (item || builtin) name.append(icon(item?.icon || builtin[2]), doc.createTextNode(item?.label || builtin[1]));
      title.append(name);
      header.append(title);
      const body = make("div", "", "administration-detail-body");
      detail.dataset.navItem = selected;
      detail.replaceChildren(header, body);
      if (visibility) {
        if (selected === "pictures" || selected === "new") header.append(visibility);
        else body.before(visibility);
        visibility.dispatchEvent(new CustomEvent("administration-nav-item", {detail:selected}));
      }
      if (!item) {
        if(selected==="pictures"){
          body.append(make("h4","Album management","administration-detail-caption"),photoSlot);
          editor.dispatchEvent(new CustomEvent("administration-inline-photos-open", {bubbles:true,detail:photoSlot}));
        }else if(builtin)body.append(make("p","The existing Nav Item and tool are protected."));
        return;
      }
      if(!builtin||builtin[3]==="editable")header.append(action("Edit Nav Item", () => editEntry("Nav Item", draft, item)));
      const sections = protectedSections[item.anchor] || [];
      if(sections.length)body.append(make("h4","Built-in tools","administration-content-heading"));
      for(const [name,...tools] of sections){
        const box=make("section","","administration-group");
        box.append(make("h4",name,"administration-section-heading"));
        for(const [label,panelId,tool] of tools){
          const row=make("div","","administration-layout-row");
          row.append(make("span",label));
          const settings=panelId&&authorizedSettings(panelId,tool);
          if(settings)row.append(settings);
          box.append(row);
        }
        body.append(box);
      }
      const customHeader = make("div","","administration-custom-header");
      const customTitle = make("div");
      customTitle.append(make("h4",builtin?"Custom sections & buttons":"Sections & buttons","administration-content-heading"));
      const addSection = action("Add Section", () => editEntry("Section", item.sections, null));
      addSection.disabled = busy;
      customHeader.append(customTitle,addSection);
      body.append(customHeader);
      if(!item.sections.length)body.append(make("p","No custom sections yet.","administration-custom-empty"));
      for (const [i, section] of item.sections.entries()) {
        const box = make("section", "", "administration-group administration-custom-section");
        box.append(row(item.sections, section, i, () => editEntry("Section", item.sections, section)));
        for (const [j, button] of section.buttons.entries()) {
          box.append(row(section.buttons, button, j, () => editEntry("Button", section.buttons, button, item)));
        }
        box.append(action("Add Button", () => editEntry("Button", section.buttons, null, item)));
        body.append(box);
      }
    }
    function authorizedSettings(panelId,tool="") {
      const source=[...doc.querySelectorAll('#admin-navigation button[data-panel]')].find(button=>
        button.dataset.panel===panelId&&(button.dataset.tool||"")===tool&&!button.hidden&&!button.disabled);
      if(!source)return null;
      return action("Settings",()=>{
        if(source.isConnected&&!source.hidden&&!source.disabled)source.click();
      });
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
      const dialogActions = make("div", "", "administration-dialog-actions");
      if (entry && !entry.anchor) dialogActions.append(action("Remove "+type, () => {
        if (!root.confirm("Remove this "+type+" from the layout?")) return;
        entries.splice(entries.indexOf(entry),1);
        dialog.close();
        render();
      }));
      dialogActions.append(action("Cancel",()=>dialog.close()), submit);
      form.append(dialogActions);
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
        if (type === "Nav Item") selected = rowEntry.anchor||rowEntry.id;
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
          suppressed = result.data.suppressed || [];
          renderMembers();
        }
        if (!edit) return;
        const [manager, resources] = edit;
        if (!matches() || manager.error || !Array.isArray(manager.data?.items)) return;
        baseline=withBuiltins(manager.data.items);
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
          suppressed=member.data.suppressed||[];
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
      selected=defaultSelection;
      draft=baseline=members=resourceOptions=suppressed=[];
      status.textContent="";
      if (dialog.open) dialog.close();
      closeMember();
      renderMembers();
      render();
    }
    return {load, reset, closeMember, renderExtension};
  }

  root.createBasecampAdministrationLayout = create;
})(window);
