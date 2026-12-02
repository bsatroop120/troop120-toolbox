> **Retired:** Event Documents was replaced by the native Basecamp event information editor. Do not install this worker. Existing files remain in Drive; the database migration disables its connection and write permissions.

# Basecamp Event Documents

This integration creates one native, troop-owned Google Doc for each upcoming, visible calendar event, excluding regular Troop Meetings. It detects new events from the existing BAND, Google and Scoutbook snapshots, even if nobody opens the event details page. Exact, unambiguous cross-source duplicates reuse the same document; known source keys are retained when calendars are hidden or shown. BAND events without a stable ID use their title/start fallback, so moving or renaming those may require manual reconciliation.

**Important:** The generated documents are member-facing event information. Their text is automatically copied into Basecamp for every approved troop member. Do not put medical information, private contact information, private adult planning notes, or other confidential records in these documents. Use the separate private Trip Planner for that material. No documents are published to the web, and the original Google Docs remain owner-only.

## One-time setup

1. Sign into Google as the troop account (bsatroop120@gmail.com). Create a new private My Drive folder named **Event Documents** (not the Trip Planner folder). Do not share it publicly or with other accounts.
2. Open Basecamp → Administration → Google Integrations → Event Documents. Paste the folder link or ID, check Enable automatic event documents, then click Generate Connection Key. Copy the one-time pairing key privately.
3. In the same troop Google account, create a new standalone private Apps Script project at https://script.google.com/home/projects/create named Basecamp Event Documents. Paste [Code.gs](Code.gs). In Project Settings enable showing appsscript.json and replace it with [appsscript.json](appsscript.json). Enable the advanced Drive v3 and Docs v1 services if needed. If using a standard Cloud project, enable the Drive and Docs APIs there as well. Do not deploy a public web app.
4. In Project Settings → Script Properties add **EVENT_DOC_CONNECTION_KEY** with your pairing key. Run **installEventDocumentsTrigger** and authorize the script. This starts a time-driven trigger roughly every five minutes.
5. Refresh the Basecamp Event Documents admin page to verify its heartbeat. Run **syncEventDocuments** manually to test. Click an event date/name in Basecamp to see the details and its synchronized Google Doc text. Staff can open the original Google Doc with their Google permissions.

New documents are queued after the calendar snapshot refreshes, and the worker creates up to five per trigger invocation. It gives priority to uncreated documents and polls existing document text again after at least 30 minutes, subject to queue size, Google scheduling and free quotas. It does not overwrite Google Docs edits. The Basecamp preview is plain text, including table text, not a pixel-perfect Google Docs view; images, styles and embedded files are not copied. The limit is 40,000 characters per event document. Existing upcoming events are included when enabled.

To pause, disable automatic event documents and optionally run stopEventDocumentsTrigger. Existing Drive files are not deleted, and the pairing key can be rotated. Do not change or move the folder after provisioning documents. A failed Drive permission check hides the cached preview until a successful sync. Calendar visibility and RSVP records remain independent. Deleted or past events stop being queued; their Google Docs remain in the folder.

Additional recurring cost is intended to be $0 using existing Google Apps Script and Supabase free tiers; service quotas and trigger delays apply. No secrets belong in GitHub, chat or the script source.
