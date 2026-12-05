"""Serve Deep Heat on http://localhost:8766 (no caching, so edits show up on reload)."""
import http.server, os, sys

os.chdir(os.path.dirname(os.path.abspath(__file__)))

class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()
    def log_message(self, *args):
        pass

try:
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 8766), Handler)
except OSError:
    print('Port 8766 is already in use - the game is probably already being served.')
    sys.exit(0)
print('Deep Heat is running at http://localhost:8766  (close this window to stop it)')
server.serve_forever()
