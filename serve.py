"""
Local server for the EDI Claim Reader.

Serves the app on http://127.0.0.1:8765 and relays provider lookups to public
CMS sources (none of them allow direct calls from a browser page):

  /nppes?number=NPI   NPPES NPI registry record
  /cms?number=NPI     Medicare "Order and Referring" file (who may order or refer)
  /pecos?number=NPI   Medicare enrollment records for an NPI (PECOS public extract)
  /reassign?number=NPI
                      Groups an individual provider has reassigned Medicare billing to

Only the 10-digit NPI is ever sent out; EDI files never leave the browser.
The server has no upload route, writes nothing to disk, keeps no log, and tells
the browser not to cache anything.

Run:  py serve.py            (add --no-browser to skip opening a tab)
"""
import json
import os
import re
import sys
import urllib.error
import urllib.request
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

HOST, PORT = "127.0.0.1", 8765
ROOT = os.path.dirname(os.path.abspath(__file__))

# Outside lookups, keyed by local path. The NPI is appended to the URL.
LOOKUPS = {
    "/nppes": "https://npiregistry.cms.hhs.gov/api/?version=2.1&number=",
    "/cms": "https://data.cms.gov/data-api/v1/dataset/c99b5865-1119-4436-bb80-c5af2773ea1f/data?filter%5BNPI%5D=",
    "/pecos": "https://data.cms.gov/data-api/v1/dataset/2457ea29-fc82-48b0-86ec-3b0755de7515/data?filter%5BNPI%5D=",
    "/reassign": "https://data.cms.gov/data-api/v1/dataset/20f51cff-4137-4f3a-b6b7-bfc9ad57983b/data?filter%5BIndividual%20NPI%5D=",
}

# The only files this server will hand out. Anything else in the folder (for example a
# real 835 someone saved next to the app) is never served.
APP_FILES = {"/", "/index.html", "/app.js", "/parser.js", "/samples.js"}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def do_GET(self):
        url = urlparse(self.path)
        if url.path in LOOKUPS:
            self.lookup(LOOKUPS[url.path], parse_qs(url.query).get("number", [""])[0])
        elif url.path in APP_FILES:
            super().do_GET()
        else:
            self.send_json(404, {"error": "not found"})

    def lookup(self, upstream, number):
        # Strict check so this can only ever look up an NPI, nothing else.
        if not re.fullmatch(r"\d{10}", number):
            return self.send_json(400, {"error": "number must be a 10-digit NPI"})
        try:
            req = urllib.request.Request(upstream + number, headers={"User-Agent": "edi-claim-reader"})
            with urllib.request.urlopen(req, timeout=15) as resp:
                body = resp.read()
            json.loads(body)  # make sure the source really answered with JSON
        except (urllib.error.URLError, TimeoutError, ValueError) as exc:
            return self.send_json(502, {"error": "lookup failed: %s" % exc})
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):
        pass  # keep request paths out of the console


if __name__ == "__main__":
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    address = "http://%s:%d/" % (HOST, PORT)
    print("EDI Claim Reader running at %s  (Ctrl+C to stop)" % address)
    if "--no-browser" not in sys.argv:
        webbrowser.open(address)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
