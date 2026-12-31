"use strict";

window.createBasecampTripDetails = function ({ client, el, isCurrent, getReferences }) {
 const button = el("event-detail-trip-details");
 const dialog = el("trip-details-dialog");
 const fields = el("trip-details-fields");
 const status = el("trip-details-status");
 const remove = el("trip-details-delete");
 const retry = el("trip-details-retry");
 const layoutPanel = document.createElement("div");
 fields.before(layoutPanel);
 const model = window.BasecampTripDetailsModel;
 const print = document.createElement("button");
 print.type = "button";
 print.className = "secondary";
 print.textContent = "Print";
 print.className+=" output-print-icon";print.title="Print";print.setAttribute("aria-label","Print");
 const closeButton = el("trip-details-close");
 const actions = document.createElement("div");
 actions.className = "trip-details-actions";
 const editButton = document.createElement("button");
 editButton.type = "button";
 editButton.className = "secondary";
 const heading = dialog.querySelector("h2");
 const header = document.createElement("div");
 header.className = "trip-details-header";
 heading.before(header);
 header.append(heading, actions);
 const visibilityLabel = document.createElement("label");
 visibilityLabel.className = "trip-details-visibility";
 const visibility = document.createElement("input");
 visibility.type = "checkbox";
 visibility.id = "trip-details-show";
 visibilityLabel.append(visibility, document.createTextNode("Show Trip Details"));
 visibilityLabel.hidden = true;
 header.insertBefore(visibilityLabel, actions);
 actions.append(editButton, print, closeButton);
 visibility.addEventListener("change", () => {
  if (autosave && state?.can_edit && Object.hasOwn(state,"show_trip_details")) {
   autosave.set("show_trip_details", visibility.checked);
  }
 });
 const dateFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric",
  hour: "numeric", minute: "2-digit", timeZoneName: "short"
 });
 let context = null, state = null, autosave = null, editing = false, busy = false;
 let request = 0;
 let editingTrip = false;

 function controls() {
  button.hidden = !state || (editing
   ? (state.id ? !state.can_edit : !state.can_create)
   : !state.id || state.show_trip_details === false);
  button.textContent = editing ? (state?.id ? "Edit Trip Details" : "+ Create Trip Details") : "Trip Details";
  button.disabled = busy;
 }
 async function read(current) {
  const {data,error} = await client.rpc("get_toolbox_trip_details", {
   p_unit_id: current.unit, p_event_key: current.key
  });
  if (error) throw error;
  return data;
 }
 async function write(current, operation, version = null, changes = null) {
  const {data,error} = await client.rpc("write_toolbox_trip_details", {
   p_unit_id: current.unit, p_event_key: current.key, p_operation: operation,
   p_expected_version: version, p_changes: changes
  });
  if (error) throw error;
  return data;
 }
 async function load(current) {
  const ticket = ++request;
  context = current;
  state = null;
  controls();
  if (!current || current.summaryOnly) return;
  try {
   const data = await read(current);
   if (ticket === request && isCurrent(current)) state = data;
  } catch (error) {
   if (!["PGRST202", "42883"].includes(error?.code)) console.error("Trip Details unavailable", error?.code);
  } finally {
   if (ticket === request) controls();
  }
 }
 function personText(person) {
  const certifications = person.certifications?.map(record => record.name).join(", ");
  const capacity = person.passenger_capacity;
  return [person.name, person.phone, capacity == null ? "" : capacity + " passenger seats", certifications].filter(Boolean).join(" · ");
 }
 function displayValue(value, field) {
  if (field?.type === "datetime" && typeof value === "string" &&
      /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value) && Number.isFinite(Date.parse(value))) {
   return dateFormat.format(new Date(value));
  }
  if (Array.isArray(value)) return value.map(displayValue).join(", ") || "None";
  if (value && typeof value === "object") return personText(value);
  return value ?? "";
 }
 function selectionEditor(item, field, data) {
  const stored = data.selections?.[field.id];
  const select = document.createElement("select");
  select.id = "trip-details-field-" + field.id;
  item.querySelector("label").htmlFor = select.id;
  const drivers = field.id === "drivers";
  select.multiple = drivers;
  const manual = document.createElement("div");
  const reset = document.createElement("button");
  reset.type = "button";
  reset.className = "secondary";
  reset.textContent = "Reset to Automatic";
  reset.hidden = !Object.hasOwn(data.overrides, field.id);
  if (!drivers) select.append(new Option("No contact",""), new Option("Enter manually","manual"));
  for (const adult of data.directory || []) {
   if (drivers && adult.passenger_capacity == null) continue;
   const label = drivers ? adult.name + " · " + adult.passenger_capacity + " passenger seats" : adult.name;
   select.append(new Option(label, adult.id));
  }
  if (!drivers && stored?.id && ![...select.options].some(option => option.value === stored.id)) {
   const unavailable = new Option("Previously selected adult is unavailable", stored.id);
   unavailable.disabled = true;
   select.append(unavailable);
  }
  if (drivers) {
   for (const option of select.options) option.selected = stored?.includes(option.value) ?? false;
  } else select.value = stored?.id ?? (stored?.name ? "manual" : "");
  const addManualControl = (label, type, value, size) => {
   const wrapper = document.createElement("label");
   const input = document.createElement("input");
   input.type = type;
   if (type === "checkbox") input.checked = value;
   else { input.value = value; input.maxLength = size; }
   wrapper.append(label,input);
   manual.append(wrapper);
   return input;
  };
  const name = addManualControl("Contact name", "text", stored?.name ?? "",120);
  const phone = addManualControl("Contact phone", "tel", stored?.phone ?? "",80);
  const consent = addManualControl("Contact has approved sharing this phone with the troop", "checkbox", !!stored?.phone);
  function saveSelection() {
   manual.hidden = drivers || select.value !== "manual";
   let value;
   if (drivers) value = [...select.selectedOptions].map(option => option.value);
   else if (!select.value) value = null;
   else if (select.value !== "manual") value = {id: select.value};
   else value = name.value.trim() ? {name: name.value, phone: phone.value, share_phone: consent.checked} : null;
   autosave.set(field.id,value);
   reset.hidden = false;
  }
  phone.addEventListener("input",()=>{consent.checked=false;});
  select.addEventListener("change",saveSelection);
  manual.addEventListener("input",saveSelection);
  manual.hidden = drivers || select.value !== "manual";
  reset.addEventListener("click",() => {
   autosave.reset(field.id);
   select.value = "";
   name.value = phone.value = "";
   consent.checked = false;
   manual.hidden = reset.hidden = true;
  });
  item.append(select,manual,reset);
 }

 function render(data, current, draft = null) {
  status.textContent = data.archive_pending ? "This event has ended. Its archive record is pending." :
   data.archived ? "Archived Trip Details" : "";
  retry.hidden = true;
  const canEdit = data.can_edit && editingTrip && !draft;
  visibilityLabel.hidden = !canEdit || !Object.hasOwn(data,"show_trip_details");
  visibility.checked = data.show_trip_details !== false;
  editButton.hidden = !data.can_edit || !!draft;
  editButton.textContent = editingTrip ? "Done editing" : "Edit trip";
  remove.hidden = !data.can_delete || !canEdit;
  if (!draft) autosave = canEdit ? window.createBasecampTripDetailsAutosave({
   version: data.version,
   save: async (version, changes) => {
    const updated = await write(current, "save", version, changes);
    if (context === current && state?.id === updated.id) { state = updated; controls(); }
    return updated.version;
   },
   onStatus: (phase) => {
    status.textContent = ({
     pending: "Unsaved changes", saving: "Saving…", saved: "All changes saved",
     conflict: "Trip Details changed elsewhere. Copy any unsaved edits before closing, then reopen to view the latest version.",
     error: "Changes could not be saved."
    })[phase];
    retry.hidden = phase !== "error";
   }
  }) : null;
  const editable = new Set(["text","datetime","link","textarea"]);
  fields.replaceChildren();
  const selections = new Set(["coordinator","emergency_contact","drivers"]);
  const references = data.archived || editing ? {} : getReferences?.(current) ?? {};
  const automatic = {...data.automatic};
  if(draft) {
   for(const key of Object.keys(data.settings.travel_defaults)) delete automatic[key];
   Object.assign(automatic,draft.defaults);
  }
  if (!Object.hasOwn(automatic,"location_url")) automatic.location_url = window.BasecampEventInformationRules.resolveLocationMap(null, model.resolveField("location",automatic,data.overrides).value);
  const layout = draft?.layout ?? data.settings?.layout ?? model.defaultLayout();
  if(!draft) {
   layoutPanel.replaceChildren();
   if(canEdit && data.settings?.can_publish) layoutPanel.append(window.createBasecampTripDetailsLayout({
    client, unit: current.unit, settings: data.settings,
    preview: async (layout,defaults)=>{if(autosave&&!await autosave.flush())return false;render(state,current,{layout,defaults});return true;},
    endPreview: ()=>render(state,current),
    beforePublish: ()=>autosave?.flush()??true,
    onPublish: async ()=>{if(!autosave||await autosave.flush()){state=await read(current);render(state,current);status.textContent="Layout and travel defaults published.";}}
   }));
  }
  for (const section of layout.sections) {
   const visible = section.fields.filter(field => {
    if (field.type === "resource") return references[field.id]?.length || (data.archived && automatic[field.id]?.length);
    if (canEdit && (editable.has(field.type) || selections.has(field.id))) return true;
    const value = model.resolveField(field.id,automatic,data.overrides).value;
    return Array.isArray(value) ? value.length > 0 : value != null && value !== "";
   });
   if (!visible.length) continue;
   const group = document.createElement("section");
   group.className = "trip-details-section";
   const label = document.createElement("h3");
   label.textContent = section.label;
   group.append(label);
   const grid = document.createElement("div");
   grid.className = "trip-details-grid";
   group.append(grid);
   fields.append(group);
   for (const field of visible) {
    const item = document.createElement("div");
    item.dataset.field = field.id;
    item.style.gridColumn = "span " + field.width;
    if(field.rows)item.style.minHeight=field.rows+"lh";
    const title = document.createElement("label");
    title.className = "trip-details-field-label";
    title.textContent = field.label;
    item.append(title);
    grid.append(item);
    const resolved = model.resolveField(field.id,automatic,data.overrides);
    if (field.type === "resource" && !data.archived) {
     for (const reference of references[field.id]) {
      const link = document.createElement("button");
      link.type = "button";
      link.className = "secondary";
      link.textContent = reference.title;
      link.addEventListener("click", async () => {
       if (await close() && isCurrent(current)) reference.open();
      });
      item.append(link);
     }
     continue;
    }
    if (!draft && autosave && selections.has(field.id)) {
     selectionEditor(item,field,data);
     continue;
    }
    if (!draft && autosave && editable.has(field.type)) {
     const input = document.createElement(field.type === "textarea" ? "textarea" : "input");
     input.id = "trip-details-field-" + field.id;
     title.htmlFor = input.id;
     input.maxLength = 6000;
     if(field.rows&&input.tagName==="TEXTAREA")input.rows=field.rows;

     input.value = resolved.value ?? "";
     const reset = document.createElement("button");
     reset.type = "button";
     reset.className = "secondary";
     reset.textContent = "Reset to Automatic";
     reset.hidden = resolved.source !== "manual";
     input.addEventListener("input", () => { autosave.set(field.id,input.value); reset.hidden = false; });
     reset.addEventListener("click", () => {
      autosave.reset(field.id); input.value = automatic[field.id] ?? ""; reset.hidden = true;
     });
     item.append(input,reset);
     if (["medical_facility","weather"].includes(field.id)) {
      const location = model.resolveField("location",automatic,data.overrides).value;
      if (window.BasecampEventInformationRules.resolveLocationMap(null,location)) {
       const medical = field.id==="medical_facility";
       const url = new URL(medical ? "https://www.google.com/maps/search/" : "https://www.google.com/search");
       url.searchParams.set(medical ? "query" : "q",(medical ? "Emergency department near " : "Weather forecast for ")+location);
       if(medical)url.searchParams.set("api","1");
       const lookup = document.createElement("a");
       lookup.href=url.href;
       lookup.target="_blank";
       lookup.rel="noopener noreferrer";
       lookup.textContent=medical ? "Find and verify an emergency department" : "Check the local forecast";
       lookup.dataset.lookup="true";
       item.append(lookup);
      }
     }
     continue;
    }
    const value = document.createElement("div");
    value.className = "trip-details-value";
    const href = field.type === "link" && window.BasecampEventInformationRules.locationMapURL(resolved.value);
    if (href) {
     const anchor = document.createElement("a");
     anchor.href = href;
     anchor.textContent = field.id === "location_url" ? "Open map" : "Open directions";
     anchor.target = "_blank";
     anchor.rel = "noopener noreferrer";
     value.append(anchor);
    } else {
     value.textContent = displayValue(resolved.value,field);
    }
    item.append(value);
   }
  }
 }
 button.addEventListener("click", async () => {
  const current = context;
  if (!current || busy || !isCurrent(current)) return;
  busy = true;
  controls();
  try {
   const data = editing && !state?.id ? await write(current,"create") : await read(current);
   if (context !== current || !isCurrent(current)) return;
   state = data;
   if (!data?.id) return;
   editingTrip = editing && !!data.can_edit;
   render(data,current);
   dialog.showModal();
  } catch {
   if (isCurrent(current)) window.alert("Trip Details could not be opened. Refresh the event and try again.");
  } finally { busy = false; controls(); }
 });
 editButton.addEventListener("click", async () => {
  if (!dialog.open || !state?.can_edit || editButton.disabled) return;
  editButton.disabled = true;
  try {
   if (autosave && !await autosave.flush()) return;
   if (!dialog.open) return;
   editingTrip = !editingTrip;
   render(state,context);
  } finally { editButton.disabled = false; }
 });
 function clearPrint() {
  document.body.classList.remove("printing-trip-details");
  document.getElementById("trip-details-print-sheet")?.remove();
 }
 window.addEventListener("afterprint", clearPrint);
 print.addEventListener("click", async () => {
  if (print.disabled || !state?.id) return;
  print.disabled = true;
  try {
   if (autosave && !await autosave.flush()) return;
   if (!dialog.open) return;
   const fresh = await read(context);
   if (!dialog.open || !fresh?.id || fresh.id !== state?.id) return;
   state = fresh;
   const wasEditing = editingTrip;
   editingTrip = false;
   render(fresh,context);
   const sheet = document.createElement("article");
   sheet.id = "trip-details-print-sheet";
   sheet.setAttribute("aria-hidden","true");
   const heading = document.createElement("h1");
   heading.textContent = "Trip Details";
   sheet.append(heading);
   const sections = fields.cloneNode(true);
   sections.removeAttribute("id");
   for (const id of ["packing_list","meal_plan"]) {
    const item = sections.querySelector('[data-field="' + id + '"]');
    if (!item) continue;
    for (const button of item.querySelectorAll("button")) {
     const label = document.createElement("div");
     label.textContent = button.textContent;
     button.replaceWith(label);
    }
   }
   sections.querySelectorAll("button,[data-lookup]").forEach(element => element.remove());
   sheet.append(sections);
   if (wasEditing) { editingTrip = true; render(fresh,context); }
   clearPrint();
   document.body.append(sheet);
   document.body.classList.add("printing-trip-details");
   window.print();
  } catch {
   clearPrint();
   status.textContent = "Unable to open the print dialog.";
  } finally { print.disabled = false; }
 });
 async function close() {
  if (autosave?.hasUnsavedChanges() && !await autosave.flush() &&
      !window.confirm("Close Trip Details and discard unsaved edits?")) return false;
  dialog.close();
  autosave = null;
  return true;
 }
 dialog.addEventListener("cancel", event => { event.preventDefault(); void close(); });
 el("trip-details-close").addEventListener("click", close);
 retry.addEventListener("click", () => autosave?.retry());
 remove.addEventListener("click", async () => {
  const current = context;
  if (!state?.can_delete || busy || autosave?.hasUnsavedChanges() ||
      !window.confirm("Delete this event’s Trip Details?")) return;
  busy = true;
  remove.disabled = true;
  try {
   state = await write(current,"delete",state.version);
   await close();
  } catch { status.textContent = "Trip Details could not be deleted. Reopen it and try again."; }
  finally { busy = false; remove.disabled = false; controls(); }
 });
 return {load,setEditing(value) { editing = value; controls(); }};
};
