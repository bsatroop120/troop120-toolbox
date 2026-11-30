# Account approval notifications (Brevo)
The existing approval transaction now queues one private notification on a pending-to-approved transition. No prior approvals are backfilled, no external service is called during approval, and no user can nominate an arbitrary recipient. The worker checks verified email, active membership, assigned role and youth consent before claiming. The email contains only a generic approval and the existing Basecamp URL. It does not include family names, passwords, codes or roster information.

## One-time activation
1. Verify migration 080 completed in GitHub Actions (Supabase database migrations).
2. In Brevo, open SMTP & API > API Keys and generate a separate API key named Basecamp approval notifications. Use the verified sender already configured for sign-in: basecamp@bsatroop120.net. Do not replace the SMTP key or share the API key in chat.
3. In this GitHub repository Settings > Secrets and variables > Actions > Secrets, add repository secret BREVO_API_KEY. Paste the API key privately. The existing SUPABASE_DB_URL secret is reused by the trusted workflow; it is not sent to Brevo.
4. In Actions > Account approval notifications, Run workflow on main to check the worker. Under Settings > Secrets and variables > Actions > Variables, create APPROVAL_MAIL_ENABLED with value true to enable scheduled delivery.
5. Approve one controlled new test account; check Actions and Accounts & Members > Manage > request history. Confirm the recipient receives the email. Do not use actual youth data for tests.

The workflow checks every ten minutes, at minutes 3, 13, 23, 33, 43 and 53. GitHub schedules may be delayed or disabled after 60 days of repository inactivity; monitor the workflow and re-enable if necessary. Manual dispatch is available for testing or clearing a backlog. Standard public-repository GitHub runners are free. Brevo email uses the existing account quota shared with authentication mail. No additional paid services are needed. A missing key does not claim jobs; queued approvals remain pending until activation. Set APPROVAL_MAIL_ENABLED=false to pause automatic runs.

## Delivery semantics
The private queue holds request ID, state, attempt and lease timestamps, never an email address. One record per request; no duplicate when approval transaction retries. Each claim resolves the current verified email. Explicit rate-limit rejections retry after 30 minutes (maximum five attempts); known permanent rejections fail. Ambiguous provider response, interrupted sending or an expired lease is marked uncertain and not automatically retried, to minimize duplicates. A provider-accepted email is not proof of inbox delivery. Review failed/uncertain jobs in Brevo logs; no bulk resend or backfill. The workflow logs aggregate outcomes only, not addresses, names, provider bodies, tokens or database output. No browser credential or public worker endpoint. Account approval continues independently of the mailer.

References: https://developers.brevo.com/reference/send-transac-email ; https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows
