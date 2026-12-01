# Trip Planner — private Google Docs sync

Basecamp is the source of truth. The script copies the supplied native Google Doc and writes the mapped fields to the same copy on subsequent changes. It never writes to the original. This is **one-way synchronization**, not a two-way editor. Direct edits to managed cells can be overwritten.

## One-time setup

1. Sign into Basecamp as an adult Administrator. Open Administration → Google Integrations → Trip Planner.
2. Set the template to **Trip Planner - Template**: https://docs.google.com/document/d/1sXRVNY0DHNWB1q4qhcWg0JLMSGfN59K3v9folkU1c-0/edit and destination to the private **!Trip Planner** folder: https://drive.google.com/drive/folders/1Jzggv4gibIqDjfT71oI6wxFjTG8a1SO2 . Both were verified owner-only. Keep the folder, year folders and generated documents private.
3. Select **Generate Connection Key**. Copy the one-time key privately. Enable automatic synchronization and Save Settings. Do not paste the key into chat, GitHub, shared documents or script source.
4. While signed into **bsatroop120@gmail.com**, create a new standalone, private Apps Script project at https://script.google.com/home/projects/create named Basecamp Trip Planner. Copy [Code.gs](Code.gs) into the editor. In Project Settings enable showing appsscript.json and replace its content with [appsscript.json](appsscript.json). This enables Drive v3 and Docs v1 advanced services; if using a standard Google Cloud project also enable the Drive and Docs APIs. Do not deploy a public web app.
5. In Project Settings → Script Properties add **TRIP_CONNECTION_KEY** with the generated value. Run **installTripPlannerTrigger** and approve the authorization prompts. This runs once, then on a time-driven trigger about every five minutes.
6. In Basecamp, refresh the admin screen to check the heartbeat. Create a non-sensitive test trip, allow it to save, then refresh after the trigger runs (or run syncTripPlans manually). Verify the generated document remains private and the same file updates. Review rendered layout on the first test.

## Behavior and safeguards

Files are named YYYY-MM-DD - Event Title in year folders. A persistent trip marker reuses the file on retries; duplicate matches fail closed. The original template and unrelated files are not modified. The five vehicle rows match the supplied template. Event-type dropdowns and checklist statuses are populated as text in generated copies. Cost and seat totals are calculated by Basecamp. The Apps Script key grants only pending-trip claim and completion RPCs, not generic database access. The private owner-authorized script needs Drive and Docs permissions to create and update the copies; it checks owner-only permissions on the destination, year folder and document before writing. Scout leadership sees only general plan data, not private adult details or document IDs. Google Docs links require Google file permissions; adult leaders without those permissions use the Basecamp view. Do not enter medical records.

## Troubleshooting

If disabled or not paired, check admin settings and Script Properties. Rotate the key if exposed and update the script property. If a trip shows sync error, check Apps Script Executions for generic diagnostic; confirm the supported template layout (legacy 31 tables or revised 30 tables) and private destination. A recent heartbeat confirms contact, not successful document generation. If no heartbeat, run syncTripPlans manually and check the trigger. Do not weaken permission checks. Basecamp saves are independent of Google; pending changes remain queued. To stop sync, disable it in Basecamp and run stopTripPlannerTrigger. Allow an already claimed job to finish before changing folder permissions. Apps Script and Drive free-tier quotas and trigger delays apply.

## Updating an existing installation

Replace the entire contents of Code.gs with the latest [Code.gs](Code.gs) and save. Existing Script Properties, manifest, authorization and five-minute trigger are unchanged. The revised template omits sunrise, sunset and sources of drinking water; historical copies retain these old fields, but the worker no longer writes to them. Run syncTripPlans to test. The old worker cannot process the revised template until its code is refreshed.
