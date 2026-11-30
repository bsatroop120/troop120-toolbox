# Email sign-in rollout

## Current status — November 30, 2026

The troop administrator confirmed successful Brevo email delivery, completed code-verified registration using the passwordless option, and approved the test account as a parent. The administrator explicitly approved making the new login screen the default. The regular Basecamp URL now uses email-auth-config-v3.js with BASECAMP_EMAIL_AUTH_ENABLED=true. No query parameter is necessary; the former pilot URL still works. Google remains available. No changes to SMTP, rate limits, database permissions, identity linkage, guardian consent, or approval rules were made in the rollout.

Outstanding checks: returning email-code login, password creation and password sign-in, existing Google-account UID continuity, recovery, expired/incorrect codes and signed-in authorization scope have not been independently verified here. Bot protection remains deferred; monitor the existing email-rate limits and Brevo quota. If necessary, restore the prior versioned config reference in index.html to return to opt-in mode. The remaining instructions and pilot notes below are historical setup and test guidance, not a restriction on the administrator-approved default rollout.

## Original pilot checklist

Existing Google sign-in remains available. Initial testing was opt-in through the pilot URL below.

1. Confirm the hosted Supabase Email provider is enabled and **Confirm email** is on. Keep the existing Google configuration and existing redirect URLs. Do not change user IDs, membership links, roles, guardian consent, or the access-request workflow. Set server password minimum to at least 12 characters; enable secure password change and use rate limits and bot protection appropriate for this public sign-in page. Do not disable email verification.
2. Configure a transactional SMTP sender on a free plan using an existing domain that the troop controls (verify sender domain and DNS with the provider). Built-in Supabase SMTP sends only to project-team addresses and is restricted to two messages/hour. Configure SMTP directly in the Supabase Dashboard; never commit or share SMTP credentials. Keep SMTP keys out of the public repo and browser. No paid plan or domain purchase is authorized.
3. In Authentication > Email Templates > Magic Link, use the `{{ .Token }}` variable, not a confirmation URL, and configure a 6-digit OTP with an appropriate short expiry (e.g. 10 minutes). Review the signup confirmation template too; for first-time OTP signups it must contain the token as required by the hosted Auth behavior. Ensure existing Google login remains unaffected. Do not ask users to share a code.
4. Test in a non-production or approved pilot environment with fictional accounts and non-team email recipients. Confirm existing Google account signs in with email OTP using exactly the same account UID and member link. In My Profile, set a password; sign out and sign in using that password, then Google again; verify the UID and authorized data scope are unchanged. Confirm a new verified email account enters Request Troop Access without roles, youth consent and family access rules remain enforced, expired/incorrect OTPs fail, sign-out clears login and profile inputs, and unknown/inactive users cannot gain access. Confirm password recovery by OTP sign-in then Set or change password in My Profile. Test wrong password, mismatched passwords, repeated requests and SMTP failures.
5. Only after successful review and tests set `window.BASECAMP_EMAIL_AUTH_ENABLED=true` in a new version of the config file and update index.html. Frontend flag is a rollout switch, not a security boundary. Supabase Auth, RLS and admin approval remain authoritative. If needed, revert the frontend flag and leave Google unchanged.

References:
- https://supabase.com/docs/guides/auth/auth-smtp
- https://supabase.com/docs/guides/auth/auth-email-templates
- https://supabase.com/docs/guides/auth/auth-identity-linking
- https://supabase.com/docs/guides/auth/passwords

No SQL changes or live provider configuration changes in this stage.

## Pilot status (November 30, 2026)

The administrator reported authenticating bsatroop120.net in Brevo, saving custom SMTP and both OTP templates in Supabase, enabling secure password change, setting 12-character minimum, 600-second OTP expiry and 6-digit codes, with existing signup and email-confirmation settings and rate limits retained. Actual SMTP delivery and authentication are not yet tested. Cloudflare Turnstile is deferred by request. No secrets stored here.

Pilot URL: https://bsatroop120.github.io/troop120-toolbox/?email-auth=pilot

Start in a separate private browser window with an existing adult account, compare the account and member UID to the approved Google identity, verify code delivery, then set and test a password and Google login. For a new account, use a controlled test email and do not approve membership merely to test login. The query parameter is an opt-in UI switch, not access control; existing Supabase authorization remains authoritative. Remove the parameter to return to the normal Google-only screen. Reopen the pilot link if needed after a Google OAuth redirect.

Pilot UI: choose **Sign in with an email code**, enter your existing verified Google email, then **Send verification code**. The password input appears only when choosing password login. Verification has a separate six-digit code step with resend/back options. Use password login's **Forgot password? Use an email code** for recovery.

Registration: choose Create an account, enter name and email, verify the emailed code, then set a password or continue without one. The existing access-request form is prefilled for deliberate submission only. Existing accounts use sign-in or password recovery; those OTP requests cannot create an account. Supabase may create an unconfirmed Auth user when the registration code is requested; no troop access is granted by that action. Existing Google identities should retain their original UID. Test all paths before general release.
