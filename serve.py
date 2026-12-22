"""Local dev server for the helix hero.

Usage:  python3 serve.py [port]      (default port 5188)
Then open http://localhost:5188 in Chrome.

Why not open index.html directly? Browsers block ES modules on file://
URLs, so the 3D scene would never start. This server also sends
no-cache headers, so Chrome always loads the latest files after edits.
"""
import http.server
import os
import sys
from functools import partial


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, must-revalidate")
        self.send_header("Expires", "0")
        super().end_headers()


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 5188
    root = os.path.dirname(os.path.abspath(__file__))
    handler = partial(NoCacheHandler, directory=root)
    with http.server.ThreadingHTTPServer(("127.0.0.1", port), handler) as httpd:
        print(f"Serving on http://localhost:{port}  (Ctrl+C to stop)")
        httpd.serve_forever()


if __name__ == "__main__":
    main()
