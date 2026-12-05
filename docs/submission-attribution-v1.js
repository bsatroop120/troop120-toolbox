"use strict";
window.BasecampSubmissionAttribution = {
  // Pages and Supabase can deploy independently. Keep the original read
  // working until the new optional column is present in the API schema.
  async select(makeQuery, columns) {
    const result = await makeQuery(columns + ",submitted_by_name");
    const error = result.error;
    if (["42703", "PGRST204"].includes(error?.code) && error.message?.includes("submitted_by_name")) {
      return makeQuery(columns);
    }
    return result;
  },
  paint(element, row) {
    const name = typeof row?.submitted_by_name === "string" ? row.submitted_by_name.trim() : "";
    element.textContent = name ? "Submitted by: " + name : "";
    element.hidden = !name;
  }
};
