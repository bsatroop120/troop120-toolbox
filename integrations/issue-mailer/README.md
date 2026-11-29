# Basecamp issue email notifications (free Google MailApp)
The report is saved immediately; a Google-owned mail-only worker checks the
queue approximately every five minutes. No paid service, SMTP password, service
role key, or custom sending domain is required. Email contains a generic
notification, portal link, and report reference. Subject/description remain
private in Administration > Issue Reports. Each active adult administrator at
submission is queued separately; administrators who lose access before delivery
are skipped. MailApp quotas apply (consumer Gmail: generally 100 recipients/day).
Provider acceptance is not proof of inbox delivery. Failed jobs retry, then are
marked failed; a rare crash between sending and receipt recording can duplicate
a notification. Reports remain available if the mailer is not connected.

## One-time setup (owner of the troop sending Google account)
1. Sign in to Basecamp as an administrator. Open Administration > Issue Reports.
   Expand Email notification setup. Generate connection token and copy token.
2. Go to https://script.google.com/ and create a new standalone project named
   Troop 120 Issue Mailer. Copy the contents of Code.gs in this directory into
   its Code.gs file and save.
3. Open Project Settings > Script Properties. Add a property named
   TOOLBOX_ISSUE_MAIL_TOKEN with the copied token as its value. Save. Never
   share this token in chat, logs, screenshots or GitHub.
4. In the script editor select installIssueMailer and Run. Approve the Google
   MailApp send-email and external request permissions under the troop account.
   This runs the worker once and installs a five-minute time trigger.
5. Refresh Administration > Issue Reports; confirm the mailer last checked time.
   Submit a fictional report from the account menu and verify the notification
   arrives at the active admin account(s). Do not enter actual youth data into
   the development preview.

To disconnect, click Disconnect mailer in Basecamp and run stopIssueMailer in
the Apps Script project. To rotate credentials, generate another token in the
admin inbox and replace the Script Property. Keep the project private and
do not grant editor access to people who should not have mailer credentials.
Only the scoped worker token hash is stored by Basecamp. The worker cannot
retrieve report contents or other troop records.
