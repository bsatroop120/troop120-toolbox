"use strict";
// Static, unit-portable setup guide. Uses the existing structured-document renderer.
(function(root){
  const guide = String.raw`## Before you begin

AnyTroop can read documents and browse folders you explicitly share from Google Drive. Your files can remain wherever they already are; there is no required folder layout.

You need:
- A Google account that can create or manage a Google Cloud project.
- Sharing access to the Google Drive documents or folders your unit wants to use.
- An administrator account in AnyTroop.

A personal Gmail or Google Workspace account can work, subject to any organization policy. Typical unit use does not require a paid Google Cloud subscription. **Troop 123** is a fictional example throughout this guide; replace the number with your own unit.

## Step 1 — Create or select a Google Cloud project

A project keeps your unit's Google API and service-account configuration together.

1. Open [Google Cloud Console](https://console.cloud.google.com/), then sign in.
2. Use the project selector near the top of the page and choose **New Project**.
3. Enter **Troop 123 AnyTroop** as the example project name.
4. Google may generate the project ID **troop-123-anytroop**. The actual ID must be unique, so yours may differ.
5. Choose the appropriate organization/location if prompted, then click **Create**.
6. Select the new project in the project selector.

If your unit already has a suitable Google Cloud project, you may use it instead. Google Workspace administrators might require a particular organization or folder.

## Step 2 — Enable the Google Drive API

1. Open [Google Drive API in Google Cloud](https://console.cloud.google.com/apis/library/drive.googleapis.com).
2. Check the project selector: it must show your unit's project.
3. Click **Enable**. If you see **Manage** or an enabled status instead, the API is already enabled.

This enables AnyTroop to request Google Drive files within the permissions you give its service account. Enabling the API alone does not give access to your private Drive.

## Step 3 — Create a dedicated service account

A service account is the Google identity AnyTroop uses to access shared files. It is not your personal Google login.

1. Open [Service Accounts](https://console.cloud.google.com/iam-admin/serviceaccounts) and select your project.
2. Click **Create Service Account**.
3. Example name: **AnyTroop Google Drive**.
4. Example service account ID: **anytroop-google-drive**. Google fills this in automatically; check and change it before creating if needed.
5. Example description: **Read-only access to shared unit documents and resource folders for AnyTroop.**
6. Finish with **Done**, or **Create and continue** and then **Done**, depending on the Google interface.

**Optional permissions:** Leave project-level IAM roles blank. Leave **Service account users** and **Service account admins** blank. AnyTroop does not need Owner or Editor permissions on the Google Cloud project for folder browsing.

The resulting email might look like:

**anytroop-google-drive@troop-123-anytroop.iam.gserviceaccount.com**

Your email will depend on the actual service account ID and project ID. **Copy the exact address from Google Cloud; never guess or reconstruct it.**

## Step 4 — Generate and download the JSON key

1. In [Service Accounts](https://console.cloud.google.com/iam-admin/serviceaccounts), click the new service account's email address.
2. Choose **Keys** → **Add Key** → **Create new key**.
3. Select **JSON** (not P12), and click **Create**.
4. Google downloads a file to your computer, often into Downloads.

Example filename: **troop-123-anytroop-a1b2c3d4.json**. The actual filename will differ.

The JSON file contains a **private authentication key**. Never email it, paste it into chat, put it in a shared Drive folder or commit it to GitHub. Google does not let you download the same private key again.

If key creation is blocked by an organization policy, contact your Google Cloud administrator. Do not bypass organization security restrictions.

## Step 5 — Share the Google Drive resources you choose

Creating a service account does **not** automatically make your Google Drive accessible.

**Your unit's files and folders can be wherever you already keep them.** You do not need to move, reorganize or consolidate them. Share individual files, folders or any combination.

For example, a unit might share:
- A **Troop Bylaws** document inside a **Troop Administration** folder.
- A **PLC Meeting Minutes** folder stored separately.
- A **Parent Orientation Guide** in another location.
- A **Troop History** document elsewhere in Drive.

**Sharing the parent folder will generally provide access to its files and subfolders, subject to restricted-access settings. This reduces the need to share every document individually.**

To share a file or folder:

1. Copy the exact service account email from Google Cloud.
2. Open [Google Drive](https://drive.google.com/).
3. Find the **file or folder** you want AnyTroop to access.
4. Right-click it and select **Share**.
5. Paste the service account email into **Add people, groups, or calendar events**.
6. Set the permission to **Viewer**, not Editor.
7. Uncheck **Notify people**, if offered. Service accounts do not receive invitation email.
8. Click **Share** or **Send**, then confirm access if prompted.

Example: share **Troop 123 Bylaws** with **anytroop-google-drive@troop-123-anytroop.iam.gserviceaccount.com** as **Viewer**. Keep **General access: Restricted**; you do not need to make your resources public.

If Google says the account does not exist, recopy the address from Google Cloud and check each hyphen. A Google Workspace administrator may also restrict external sharing. Folders with limited-access subfolders, shortcuts pointing elsewhere, and individually restricted resources may need additional permissions.

## Step 6 — Upload credentials into AnyTroop

In your unit's AnyTroop website:

1. Sign in as an administrator.
2. Open **Administration → Integrations → Google Drive**.
3. Under **Service account**, choose the downloaded JSON file.
4. Click **Upload Credentials**.
5. Look for the upload confirmation and **Awaiting verification** status.

AnyTroop encrypts and stores the credentials for your unit. The private key is not displayed or returned after upload. The email shown under **Folder sharing email** should match the email you shared with in Step 5.

**Example after upload:**
- Connection: **Awaiting verification**
- Service account: **anytroop-google-drive@troop-123-anytroop.iam.gserviceaccount.com**
- Action feedback: **JSON credentials uploaded successfully. Click Verify Pending Credentials.**

Uploading credentials does not yet activate the pending account.

## Step 7 — Verify the service account

1. Click **Verify Pending Credentials**.
2. AnyTroop asks Google to authenticate the uploaded service account.
3. If successful, the connection shows **Connected and verified**, and the Verify Pending Credentials button becomes disabled.

**Important:** Verification establishes that Google accepted the credentials. It does **not** establish permission to every folder or file. Complete Step 8.

If verification fails, confirm the service account is still enabled, the private key still exists in Google Cloud, and the uploaded JSON belongs to the intended account.

## Step 8 — Test actual folder and document access

1. Click **Check Connection** in the Google Drive integration.
2. Confirm the connection status is **Connected and verified**.
3. Open **Administration → Navigation & Resources**.
4. Add or edit a resource button that uses Google Drive.
5. Browse the authorized folders and select a document.
6. Open that document through AnyTroop and confirm it loads.

Try at least one representative resource from each location you shared. Authentication can succeed even when no files are shared.

If some folders are missing, verify permissions using the exact email shown in AnyTroop. Shared files can be anywhere in Drive; there is no special AnyTroop folder requirement.

## Step 9 — Protect your downloaded key

Once uploaded, verified and tested:

1. Find the downloaded JSON file in Downloads and any other saved location.
2. Delete unnecessary local copies and empty Recycle Bin or Trash as appropriate.
3. Do **not** delete or disable the **active key in Google Cloud**; AnyTroop still uses it to authenticate.

If you accidentally deleted your local copy **after** completing setup, the live integration does not need you to restore it.

## Adding more resources later

Share another Google Drive file or folder as **Viewer** with the same service account email displayed in the AnyTroop Google Drive integration.

You do **not** need to create another Cloud project, generate a new key or upload credentials again simply to add a folder. New files in a shared folder generally inherit that folder's access.

## Replacing an existing service account

For credential replacement or migration:

1. Create the replacement service account and download a new JSON key.
2. Share the current resource files and folders with its **exact email** as **Viewer**.
3. Upload and verify the replacement JSON in AnyTroop.
4. Test real folder browsing and document retrieval.
5. **Disable** the old service account in Google Cloud first and retest.
6. Delete the old service account only after confirming no other application needs it.

A missing resource can be shared with the replacement account later. Deleting an old service account does not delete Google Drive documents that were merely shared with it. **However, verify ownership before deletion:** do not assume files owned by a service account are ordinary shared files.

The legacy service account should not be permanently removed until the new credentials and the required resources are functional.

## Connection statuses

- **Not configured:** No Google Drive account is set up for this unit.
- **Awaiting verification:** JSON was uploaded; use **Verify Pending Credentials**.
- **Connected and verified:** Google accepted the credentials. Check actual file access separately.
- **Connection error:** An authentication or connection check failed. Review the action feedback and try again.

The connection indicator describes the last confirmed state; a separate message describes the outcome of the latest action.

## Troubleshooting

**Google Drive API is not enabled.** Open the [Google Drive API page](https://console.cloud.google.com/apis/library/drive.googleapis.com), select the same project as your service account and enable it.

**Google cannot find the email address.** Use the copyable service account email directly from Google Cloud. Even a missing hyphen changes the address.

**JSON cannot be uploaded.** Use the unmodified JSON service-account key downloaded from Google Cloud, not a P12 key, OAuth client JSON or ordinary document.

**Credentials cannot be verified.** Make sure the service account and its key remain active, and that you uploaded the key for the correct account. If Google just created a key, a short propagation delay is possible; retry.

**Connected, but no folders appear.** Confirm that you shared the correct files or folders with the exact service account email as **Viewer**. Check Google Workspace external-sharing restrictions.

**Some documents are missing.** Check limited-access subfolders, file permissions and shortcut targets. You can grant access to an individual file without reorganizing your Drive.

**Key creation is unavailable.** Your organization may have disabled service-account keys. Ask its Google Cloud administrator for an approved approach.

**I deleted the downloaded JSON file.** If AnyTroop was already verified and is working, there is nothing to restore. Otherwise create a new key and upload it, then retire any unused key.

**The connection suddenly stopped working.** Check whether the service account or key was deleted or disabled, the Drive API was disabled, or sharing permissions changed. Use **Check Connection** and test a saved document.

## Frequently asked questions

**Do I need to pay Google?** Typical low-volume Google Drive API use does not require paid Google Cloud services. Google's quotas and policies still apply.

**Do I need a separate Google user account?** No. An existing Google account can manage the Cloud project and the Drive resources, subject to organization policy.

**Can AnyTroop edit or delete files?** This integration is intended for read-only retrieval. Share resources as **Viewer**, not Editor.

**Does AnyTroop see my entire personal Drive?** No. The service account gets access only to files and folders available to that identity.

**Must I make my Drive documents public?** No. Keep general access restricted and share with the service account.

**Do I have to place all files under one folder?** No. Share files and folders in their current locations. Sharing a parent folder may be convenient when you want to include its contents.

**What if a document changes?** Keep editing in Google Drive; AnyTroop's document viewers reflect changes according to their refresh and caching behavior.

**Can another unit see my Drive?** Each unit maintains its own integration and access controls. Do not reuse or distribute private credentials between units.

**Do Scouts and parents need Google accounts?** Not to read a document delivered through AnyTroop itself; opening the original file on Google Drive may require their own Google permissions.

**What if the unit administrator changes?** Transfer appropriate management access to the new administrator, ideally using unit-controlled accounts and an agreed handover process.

**What happens if I delete the service account?** AnyTroop loses access through that identity. Shared Google Drive files remain, subject to the ownership caveat noted in the replacement section.`;

  function init(){
    const dialog=document.getElementById("google-drive-setup-dialog");
    const launch=document.getElementById("google-drive-setup-open");
    if(!dialog||!launch)return;
    const search=document.getElementById("google-drive-setup-search");
    const toc=document.getElementById("google-drive-setup-toc");
    const content=document.getElementById("google-drive-setup-content");
    const count=document.getElementById("google-drive-setup-count");
    const close=document.getElementById("google-drive-setup-close");
    const draw=()=>root.BasecampStructuredDocumentViewer.render({
      document,toc,content,search,count,text:guide,format:"markdown",
      prefix:"google-drive-setup"
    });
    launch.addEventListener("click",()=>{
      // This button lives inside the existing administrator-only integration panel.
      if(launch.closest("#google-drive-admin-panel")?.hidden)return;
      search.value="";draw();dialog.showModal();search.focus();
    });
    search.addEventListener("input",draw);
    close.addEventListener("click",()=>dialog.close());
    dialog.addEventListener("close",()=>launch.focus({preventScroll:true}));
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});
  else init();
  if(typeof module==="object"&&module.exports)module.exports={guide};
})(typeof window==="object"?window:globalThis);
