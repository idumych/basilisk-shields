#!/usr/bin/env python3
# SPDX-License-Identifier: MPL-2.0
# Copyright 2026, Ian Dumych, idumych@gmail.com.
#
# Test pages for Shields, for a browser in a VM (reach the host as 10.0.2.2).
#   python3 -I test/fixture/serve.py PORT LOG
# Every request is appended to LOG as "GET <path>", so a blocked request is one that
# never shows up there.
#
#   /                 index: links to the pages below
#   /ads.html         loads /ads/banner.png, /track/pixel.gif, /ok/logo.png and
#                     /ads/script.js (sets the title if it runs), and has <div class="ad-box">
#                     and <div id="sponsor"> for cosmetic rules; plus the real
#                     pagead2.googlesyndication.com/pagead/js/adsbygoogle.js (EasyList)
#   /amp.html         an AMP page whose canonical is /article.html
#   /article.html     the publisher's page
#   /redirect?url=... a "tracking redirect": 302 to url (the debounce test rule matches it)
import http.server
import sys
import urllib.parse

PORT = int(sys.argv[1])
LOG = sys.argv[2]

PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d494844520000001400000014080200000002eb8a5a0000001d49444154789c"
    "633068b840366218d53c1a60a3896434635c18d0c200000e7f581ff8735c720000000049454e44ae426082")

PAGES = {
    "/": """<!doctype html><title>Shields test index</title>
<h1>Shields test index</h1>
<ul><li><a href="/ads.html">ads.html</a><li><a href="/amp.html">amp.html</a>
<li><a href="/redirect?url=http%3A%2F%2F{host}%2Farticle.html%3Ffrom%3Dredirect">tracking redirect</a></ul>""",
    "/ads.html": """<!doctype html><title>Shields ads page</title>
<h1>Shields ads page</h1>
<p>Images: <img src="/ads/banner.png" width="20" height="20" alt="ad">
<img src="/track/pixel.gif" width="1" height="1" alt="">
<img src="/ok/logo.png" width="20" height="20" alt="logo"></p>
<div class="ad-box" style="background:#fc0;padding:1em">AD BOX (should be hidden)</div>
<div id="sponsor" style="background:#0cf;padding:1em">SPONSOR (should be hidden on this site)</div>
<p id="content">Page content stays visible.</p>
<script src="/ads/script.js"></script>
<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"></script>""",
    "/amp.html": """<!doctype html><html amp><head><meta charset="utf-8">
<link rel="canonical" href="http://{host}/article.html?from=amp">
<title>Shields AMP page</title></head><body><h1>AMP version</h1></body></html>""",
    "/article.html": """<!doctype html><title>Shields publisher article</title>
<h1>Publisher article</h1><p>The real page.</p>""",
}


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        with open(LOG, "a") as f:
            f.write("GET %s\n" % self.path)
        url = urllib.parse.urlsplit(self.path)
        if url.path == "/redirect":
            target = urllib.parse.parse_qs(url.query).get("url", ["/"])[0]
            self.send_response(302)
            self.send_header("Location", target)
            self.end_headers()
            return
        if url.path in PAGES:
            body = PAGES[url.path].replace("{host}", self.headers.get("Host", "localhost")).encode()
            ctype = "text/html; charset=utf-8"
        elif url.path.endswith(".js"):
            body = b"document.title = 'SCRIPT RAN: ' + document.title;"
            ctype = "application/javascript"
        elif url.path.endswith((".png", ".gif")):
            body = PNG
            ctype = "image/png"
        else:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)


http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
