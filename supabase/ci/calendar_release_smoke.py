"""Post-deploy public endpoint smoke checks. Never use credentials or fetch a real feed."""
import json
import time
import urllib.error
import urllib.request

BASE = "https://vionsmadqxigjmygqtoe.supabase.co/functions/v1/"
ORIGIN = "https://bsatroop120.github.io"
NAMES = ("google-calendar-refresh", "scoutbook-calendar-refresh", "supplemental-calendar-refresh")

def verify(name):
    request = urllib.request.Request(BASE + name, data=b"{}", method="POST",
                                     headers={"Content-Type": "application/json", "Origin": ORIGIN})
    try:
        with urllib.request.urlopen(request, timeout=15):
            return False
    except urllib.error.HTTPError as exc:
        with exc:
            if exc.code != 401 or exc.headers.get("Access-Control-Allow-Origin") != ORIGIN:
                return False
            try:
                return json.loads(exc.read(4096)) == {"error": "Sign-in required"}
            except (ValueError, UnicodeError):
                return False
    except (OSError, TimeoutError):
        return False

if __name__ == "__main__":
    for name in NAMES:
        for attempt in range(4):
            if verify(name):
                print("PASS: anonymous access rejected by " + name, flush=True)
                break
            if attempt < 3:
                time.sleep(5)
        else:
            raise SystemExit("Calendar function smoke check failed: " + name + ". Inspect deployment before release.")
