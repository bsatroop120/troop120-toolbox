"use strict";

window.createBasecampTripDetails = function ({ client, el, isCurrent }) {
 const button = el("event-detail-trip-details");
 const dialog = el("trip-details-dialog");
 const fields = el("trip-details-fields");
 const status = el("trip-details-status");
 const remove = el("trip-details-delete");
 const retry = el("trip-details-retry");
 const model = window.BasecampTripDetailsModel;
 const print = document.createElement("button");
 print.type = "button";
 print.className = "secondary";
 print.textContent = "Print";
 el("trip-details-close").before(print);
 let context = null, state = null, autosave = null, editing = false, busy = false;
 let request = 0;

 function controls() {
  button.hidden = !state || (editing ? !!state.id || !state.can_create : !state.id);
  button.textContent = editing ? "+ Create Trip Details" : "Trip Details";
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
 function render(data, current) {
  status.textContent = "";
  retry.hidden = true;
  remove.hidden = !data.can_delete;
  autosave = data.can_edit ? window.createBasecampTripDetailsAutosave({
   version: data.version,
   save: async (version, changes) => {
    const updated = await write(current, "save", version, changes);
    if (context === current && state?.id === updated.id) state = updated;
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
  const automatic = {...data.automatic};
  automatic.location_url = window.BasecampEventInformationRules.resolveLocationMap(null, automatic.location);
  for (const section of model.defaultLayout().sections) {
   const visible = section.fields.filter(field => data.can_edit ? editable.has(field.type) ||
    Object.hasOwn(automatic,field.id) : model.resolveField(field.id,automatic,data.overrides).value != null);
   if (!visible.length) continue;
   const group = document.createElement("section");
   const label = document.createElement("h3");
   label.textContent = section.label;
   group.append(label);
   const grid = document.createElement("div");
   grid.className = "trip-details-grid";
   group.append(grid);
   fields.append(group);
   for (const field of visible) {
    const item = document.createElement("div");
    item.style.gridColumn = "span " + field.width;
    const title = document.createElement("label");
    title.textContent = field.label;
    item.append(title);
    grid.append(item);
    const resolved = model.resolveField(field.id,automatic,data.overrides);
    if (autosave && editable.has(field.type)) {
     const input = document.createElement(field.type === "textarea" ? "textarea" : "input");
     input.id = "trip-details-field-" + field.id;
     title.htmlFor = input.id;
     input.maxLength = 6000;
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
     continue;
    }
    const value = document.createElement("div");
    const href = field.type === "link" && window.BasecampEventInformationRules.locationMapURL(resolved.value);
    if (href) {
     const anchor = document.createElement("a");
     anchor.href = href;
     anchor.textContent = field.label;
     anchor.target = "_blank";
     anchor.rel = "noopener noreferrer";
     value.append(anchor);
    } else {
     value.textContent = Array.isArray(resolved.value) ?
      resolved.value.map(person => person.name).join(", ") || "None" : resolved.value ?? "";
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
   const data = editing ? await write(current,"create") : await read(current);
   if (context !== current || !isCurrent(current)) return;
   state = data;
   if (!data?.id) return;
   render(data,current);
   dialog.showModal();
  } catch {
   if (isCurrent(current)) window.alert("Trip Details could not be opened. Refresh the event and try again.");
  } finally { busy = false; controls(); }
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
   const sheet = document.createElement("article");
   sheet.id = "trip-details-print-sheet";
   sheet.setAttribute("aria-hidden","true");
   const heading = document.createElement("h1");
   heading.textContent = "Trip Details";
   sheet.append(heading);
   const sections = fields.cloneNode(true);
   sections.removeAttribute("id");
   const inputs = fields.querySelectorAll("input,textarea");
   sections.querySelectorAll("input,textarea").forEach((input,index) => {
    const value = document.createElement("div");
    value.textContent = inputs[index].value;
    input.replaceWith(value);
   });
   sections.querySelectorAll("button").forEach(button => button.remove());
   sheet.append(sections);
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
      !window.confirm("Close Trip Details and discard unsaved edits?")) return;
  dialog.close();
  autosave = null;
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
