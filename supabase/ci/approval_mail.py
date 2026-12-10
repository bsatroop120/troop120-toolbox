"""Send queued approval notifications without exposing addresses or secrets in CI logs."""
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request
import uuid
from migrations import connection, fail

ENDPOINT = "https://api.brevo.com/v3/smtp/email"
SENDER = "basecamp@bsatroop120.net"
APP = "https://bsatroop120.github.io/troop120-toolbox/"
BODY = (
    "Welcome to Troop 120 CAMPfire!\n\n"
    "Your request for access has been approved. You can now sign in using "
    "your existing account to access the troop tools available to you.\n\n"
    "Open CAMPfire: " + APP + "\n\n"
    "If you have questions, contact a troop administrator.\n\n"
    "Troop 120 CAMPfire"
)

PENDING_BODY = (
    "A new account access request is waiting for administrator review.\n\n"
    "Sign in to Troop 120 CAMPfire and open Administration > Accounts & Members "
    "to review pending requests.\n\n"
    "Open CAMPfire: " + APP + "\n\n"
    "Troop 120 CAMPfire"
)

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def db(sql, env):
    try:
        result = subprocess.run(["psql", "-X", "-w", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", sql],
                                env=env, capture_output=True, text=True, timeout=35)
    except (OSError, subprocess.TimeoutExpired):
        fail("Approval mail database request failed; no private diagnostic output.")
    if result.returncode:
        fail("Approval mail database request failed. Confirm migration and connection.")
    return result.stdout.strip()

def send(job, key, kind="approval"):
    pending = kind == "pending"
    payload = {"sender": {"name": "Troop 120 CAMPfire", "email": SENDER},
               "to": [{"email": job["recipient"]}],
               "subject": "Troop 120 CAMPfire: new access request" if pending else "Your Troop 120 CAMPfire access is approved",
               "textContent": PENDING_BODY if pending else BODY,
               "headers": {"IdempotencyKey": job["job_id"] if pending else job["request_id"]}}
    request = urllib.request.Request(ENDPOINT, data=json.dumps(payload).encode(),
                                     headers={"api-key": key, "Content-Type": "application/json",
                                              "Accept": "application/json"}, method="POST")
    try:
        with urllib.request.build_opener(NoRedirect()).open(request, timeout=20) as response:
            return "accepted" if response.status in (200, 201, 202) else "uncertain"
    except urllib.error.HTTPError as e:
        # Rate limit is a definitive rejection. Never blindly retry a timeout,
        # 5xx or unrecognized response that might already have accepted mail.
        if e.code == 429:
            return "retry"
        if e.code in (400, 401, 403, 404, 422):
            return "failed"
        return "uncertain"
    except (OSError, urllib.error.URLError):
        return "uncertain"

def main():
    key = os.environ.get("BREVO_API_KEY", "").strip()
    if not key:
        fail("Account notifications require the BREVO_API_KEY repository secret; no jobs claimed.")
    _, env = connection()
    env.pop("BREVO_API_KEY", None)
    env.pop("SUPABASE_DB_URL", None)
    env["PGOPTIONS"] = "-c statement_timeout=15000 -c lock_timeout=5000"
    counts = {kind: {"accepted": 0, "retry": 0, "failed": 0, "uncertain": 0} for kind in ("approval", "pending")}
    # Process both queues fairly. Keep the existing conservative retry behavior.
    exhausted = set()
    for i in range(5):
        order = ("approval", "pending") if i % 2 == 0 else ("pending", "approval")
        job = None
        for kind in order:
            if kind in exhausted:
                continue
            claim = "claim_approval_mail" if kind == "approval" else "claim_pending_access_mail"
            raw = db("select coalesce(toolbox_private." + claim + "()::text,'null');", env)
            try:
                job = json.loads(raw)
            except (ValueError, TypeError):
                fail("Invalid mail job; no recipient data logged.")
            if job is not None:
                break
            exhausted.add(kind)
        if job is None:
            break
        try:
            rid = str(uuid.UUID(job["request_id"]))
            jid = str(uuid.UUID(job["job_id"])) if kind == "pending" else rid
            lease = str(uuid.UUID(job["lease_id"]))
            if not isinstance(job["recipient"], str) or len(job["recipient"]) > 254 or not re.fullmatch(r"[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+", job["recipient"]):
                raise ValueError()
        except (ValueError, TypeError, KeyError):
            fail("Invalid mail job; no recipient data logged.")
        result = send(job, key, kind)
        finish = "finish_pending_access_mail" if kind == "pending" else "finish_approval_mail"
        receipt = db("select toolbox_private." + finish + "('" + jid + "'::uuid,'" + lease + "'::uuid,'" + result + "');", env)
        if receipt != "t":
            fail("Mail outcome could not be recorded. Inspect notification status before retrying.")
        counts[kind][result] += 1
        if result != "accepted":
            break
    print("Account notification outcomes: " + json.dumps(counts, sort_keys=True))
    if any(c["failed"] or c["uncertain"] for c in counts.values()):
        sys.exit(1)

if __name__ == "__main__":
    try:
        main()
    except Exception:
        fail("Approval mail worker failed; diagnostic details withheld.")
