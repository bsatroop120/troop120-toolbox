# PLC minutes PDF archive

The private, troop-owned Apps Script polls a narrow, revocable job queue. Each approved minutes revision and each submitted report is a separate immutable PDF. Late reports use separate jobs. The worker does not export the original Google agenda.

1. Review the sharing on the intended Google Drive PLC Minute Folder. The worker refuses destinations, child folders, or PDFs that are not owned by the troop account or that have public, domain, or unapproved sharing. The user has authorized keeping the folder's existing shared account; enter that account in the approved-email property below. The worker does not change sharing.
2. In Basecamp's PLC agenda administration, set the Google Drive PLC Minute Folder URL, generate the one-time connection key, and enable archiving. Store the key privately; it is not a Google password or a Supabase service key.
3. While signed into the troop Google account, create a private standalone Apps Script project. Copy `Code.gs` and `appsscript.json`, enable the Drive v3 advanced service, and set the Script Property `PLC_ARCHIVE_CONNECTION_KEY` to the one-time key. Set `PLC_ARCHIVE_APPROVED_SHARED_EMAILS` to the explicitly approved existing shared account, or a comma-separated list only if each account has been approved. Do not deploy a public web app.
4. Run `installPlcArchiveTrigger`, authorize the requested scopes, and verify an approved fictional test record. Check the worker contact, archive status, PDF content, and folder permissions in Drive. A heartbeat alone does not mean an upload succeeded.

Jobs use persistent Drive properties as idempotency markers. Retries reuse a matching managed PDF, and version or filename collisions are distinguished. Files go in calendar-year/month folders by meeting date, with a Reports subfolder. Failed jobs are visible to administrators for retry. To stop the worker, disable archiving in Basecamp and run `stopPlcArchiveTrigger`.
