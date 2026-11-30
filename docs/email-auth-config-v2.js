"use strict";
// Pilot only: explicit opt-in via URL; not an authorization boundary.
// Leave the regular login page unchanged until the pilot passes.
window.BASECAMP_EMAIL_AUTH_ENABLED=new URLSearchParams(window.location.search).get("email-auth")==="pilot";
