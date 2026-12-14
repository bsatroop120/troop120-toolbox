# Administration Prototype V6

- [x] Reviewed the approved V6 prototype and identified the existing route, resource, checklist and document tools.
- [x] Implemented the seven-tab Administration catalog using existing authorized routes.
- [x] Added custom Nav Items, Sections and Buttons with Preview, Save and Discard, plus links to existing unit resources.
- [x] Added optional protected visibility switches and version checks. Local PostgreSQL fixtures passed for access, cross-unit isolation and stale revisions.
- [x] Added a generic Welcome, Orientation Slideshow and First Campout Gear guide.
- [ ] Finish matching the built-in Nav Item editor, protected expansion and clean-unit resource defaults to the prototype.
- [ ] Verify registered migrations against the guarded release pipeline.
- [ ] Verify desktop and mobile, both appearance modes, delegated access and two-unit isolation.
- [ ] Update What's New and administrator documentation, then run the guarded release and verify production.

## Administrator workflow

Open **Administration → Navigation & Resources** to add a Nav Item. Add Sections and Buttons, choose a Destination and set its Visibility. Use the move controls to order items or select a different Section when editing a Button. Preview the draft or save it to publish the layout to members. Discard changes restores the last saved version.

Create documents, written resources and checklists in **Sections & Buttons** before selecting them as Destinations. Their original audiences and document permissions still apply. Removing a Button leaves its source resource in place.

Use **Visibility** to hide optional protected Buttons or the Pictures & Albums and New Scouts & Parents links. These choices control display while existing functional permissions still apply.
