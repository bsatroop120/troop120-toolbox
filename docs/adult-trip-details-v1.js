"use strict";

window.createBasecampAdultTripDetails = function ({client, unit, member, isCurrent}) {
 const form = document.createElement("form");
 form.className = "manage-card member-tools adult-trip-details";
 const status = document.createElement("p");
 status.setAttribute("role", "status");
 const records = document.createElement("div");
 const fields = document.createElement("fieldset");
 fields.disabled = true;
 const args = {p_unit_id: unit, p_member_id: member.id};
 let version = null;

 function control(container, label, type, value, max) {
  const wrapper = document.createElement("label");
  const input = document.createElement("input");
  input.type = type;
  if (type === "checkbox") {
   wrapper.className = "adult-trip-details-check";
   input.checked = value;
  } else input.value = value;
  if (max && type === "text") input.maxLength = max;
  if (type === "checkbox") wrapper.append(input, document.createTextNode(label));
  else wrapper.append(document.createTextNode(label), input);
  container.append(wrapper);
  return input;
 }
 function button(container, label, type = "button") {
  const element = document.createElement("button");
  element.type = type;
  element.textContent = label;
  container.append(element);
  return element;
 }
 const email = control(fields, "Contact email", "email", "");
 email.maxLength = 254;
 const phone = control(fields, "Contact phone", "tel", "");
 phone.maxLength = 80;
 const share = control(fields, "Adult has consented to share this phone in Trip Details", "checkbox", false);
 phone.addEventListener("input",()=>{share.checked=false;});
 const driver = control(fields, "Eligible to drive", "checkbox", false);
 const capacity = control(fields, "Passenger seats, excluding the driver", "number", "0");
 capacity.min = 0;
 capacity.max = 99;
 capacity.required = true;
 const title = document.createElement("h3");
 title.textContent = "Training and certifications";
 fields.append(title, records);
 const certifications = new Map();
 function addRecord(value = {}) {
  if (certifications.size >= 40) return;
  const row = document.createElement("fieldset");
  const legend = document.createElement("legend");
  legend.textContent = "Training or certification";
  row.append(legend);
  const name = control(row, "Name", "text", value.name ?? "", 120);
  const issuer = control(row, "Issuer", "text", value.issuer ?? "", 120);
  const completed = control(row, "Completion date", "date", value.completed_on ?? "");
  const expires = control(row, "Expiration date (optional)", "date", value.expires_on ?? "");
  const approved = control(row, "Adult has consented to share this certification in Trip Details", "checkbox", value.share_with_troop === true);
  name.required = issuer.required = completed.required = true;
  button(row, "Remove record").addEventListener("click", () => {
   certifications.delete(row);
   row.remove();
  });
  certifications.set(row, () => ({
   name: name.value.trim(), issuer: issuer.value.trim(), completed_on: completed.value,
   expires_on: expires.value, share_with_troop: approved.checked
  }));
  records.append(row);
 }
 const actions = document.createElement("div");
 actions.className = "adult-trip-details-actions";
 const addCertification = button(actions, "Add training or certification");
 addCertification.className = "secondary";
 addCertification.addEventListener("click", () => addRecord());
 button(actions, "Save details", "submit");
 fields.append(actions);
 form.append(fields, status);

 function render(data) {
  version = data.version;
  email.value = data.contact_email ?? "";
  phone.value = data.phone;
  share.checked = data.share_phone;
  driver.checked = data.driver_eligible;
  capacity.value = data.passenger_capacity;
  certifications.clear();
  records.replaceChildren();
  data.certifications.forEach(addRecord);
 }
 async function load() {
  status.textContent = "Loading adult details.";
  const {data,error} = await client.rpc("get_toolbox_adult_trip_details", args);
  if (!isCurrent() || !form.isConnected) return;
  if (error) {
   status.textContent = "Adult details are unavailable.";
   return;
  }
  render(data);
  fields.disabled = false;
  status.textContent = "";
 }
 form.addEventListener("submit", async event => {
  event.preventDefault();
  if (!isCurrent() || version === null || fields.disabled) return;
  fields.disabled = true;
  status.textContent = "Saving adult details.";
  try {
   const {data,error} = await client.rpc("save_toolbox_adult_trip_details", {
    ...args, p_expected_version: version, p_contact_email: email.value, p_phone: phone.value, p_share_phone: share.checked,
    p_driver_eligible: driver.checked, p_passenger_capacity: Number(capacity.value),
    p_certifications: [...certifications.values()].map(value => value())
   });
   if (!isCurrent() || !form.isConnected) return;
   if (error) throw error;
   render(data);
   status.textContent = "Adult details saved.";
  } catch (error) {
   status.textContent = error?.code === "40001" ? "Adult details changed. Reopen this member before saving again." : "Adult details could not be saved. Check the entries and dates.";
  } finally {
   fields.disabled = false;
  }
 });
 return {form, load};
};
