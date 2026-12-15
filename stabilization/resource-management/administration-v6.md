# Administration Prototype V6

- [x] Reviewed the approved V6 prototype and identified the existing route, resource, checklist and document tools.
- [x] Implemented the seven-tab Administration catalog using existing authorized routes.
- [x] Added custom Nav Items, Sections and Buttons with Preview, Save and Discard, plus links to existing unit resources.
- [x] Added optional protected visibility switches and version checks. Local PostgreSQL fixtures passed for access, cross-unit isolation and stale revisions.
- [x] Added a generic Welcome, Orientation Slideshow and First Campout Gear guide.
- [x] Added protected Nav Items, extension Sections and clean-unit defaults. Protected tool settings open the existing administrative pages.
- [ ] Verify registered migrations against the guarded release pipeline.
- [x] Verified desktop and narrow mobile layout workflows in Chromium and exercised cross-unit and delegated visibility in fictional database fixtures.
- [ ] Confirm remaining CI browser and release checks.
- [x] Added administrator instructions and a What's New entry.
- [ ] Run the guarded release and verify production.

## Administrator workflow

Open **Administration → Navigation & Resources** to add a Nav Item. Add Sections and Buttons, choose a Destination and set its Visibility. Use the move controls to order items or select a different Section when editing a Button. Preview the draft or save it to publish the layout to members. Discard changes restores the last saved version.

Create documents, written resources and checklists in **Sections & Buttons** before selecting them as Destinations. Their original audiences and document permissions still apply. Removing a Button leaves its source resource in place.

Use **Visibility** to hide optional protected Buttons or the Pictures & Albums and New Scouts & Parents links. These choices control display while existing functional permissions still apply.

## Button destinations

In Navigation & Resources, Add/Edit Button now searches original saved resources and imported packing lists. Interactive checklist creation and written content use the same resource model; Apply only stages the new content. Save layout creates referenced masters and updates navigation in one database transaction. Discard, cancellation or validation failure must not create a resource. The resource section and audience remain independent of the button's visibility.

For uploaded documents, open the existing private-file editor using Manage / upload documents, save and upload the intended resource, then Return to button and choose it from the refreshed list. These independently saved file resources remain in Resource Management even if a button is discarded. Imported Google lists retain their original reader, print and existing progress behavior. Native item grouping and required/optional flags are not supported by the existing checklist schema; resource section placement is supported without adding a parallel checklist model.

## Expandable navigation (draft)
Sections and buttons now have Display Location: Page Only, Left Navigation Only, or Both. Existing entries without a location remain Page Only. A section sets the available surfaces; a button may use any subset. Changing a section shows how many incompatible buttons will be moved to its selected location when Apply is clicked. Save layout publishes the draft; Preview shows both surfaces. Members can independently expand or collapse their menu groups on each browser. Role, unit and source resource access continue to use the existing permission checks. The member sidebar refreshes authorization while the app is open.

Release gate: register the forward migration candidate after generating a filename using the pinned Supabase CLI, verify PostgreSQL fixtures, browser checks and guarded deployment. Do not merge the draft before PR #264 is complete and its migration passes.

The draft now also checks incompatible placements in the existing server-side validator and exercises all nine combinations through the existing authenticated layout RPC. Member navigation refreshes without resetting the administrator's unsaved layout.
