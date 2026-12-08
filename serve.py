"""Lokaler Webserver für Live-Karte und Heatmap.

  python serve.py            # http://localhost:8765
  python serve.py 8080       # anderer Port

Wie "python -m http.server", aber mit HTTP/1.1 und sauberem Verbindungsende: Der eingebaute Server schließt
unter Windows die Verbindung manchmal, bevor das Dateiende beim Browser ist (große JSON-Dateien kamen abgeschnitten an).
Antworten werden außerdem nicht zwischengespeichert, damit neue Auswertungen sofort sichtbar sind.
"""
import functools, http.server, os, socket, sys

HERE = os.path.dirname(os.path.abspath(__file__))


class Handler(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".json": "application/json", ".js": "text/javascript", ".jsonl": "application/x-ndjson"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def finish(self):
        try:
            self.wfile.flush()
            self.connection.shutdown(socket.SHUT_WR)  # erst Senden abschließen, dann schließen
        except OSError:
            pass
        super().finish()

    def log_message(self, fmt, *args):
        pass  # ruhig bleiben


class Server(http.server.ThreadingHTTPServer):
    address_family = socket.AF_INET6

    def server_bind(self):
        try:
            self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)  # IPv4 und IPv6
        except (AttributeError, OSError):
            pass
        super().server_bind()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    with Server(("::", port), functools.partial(Handler, directory=HERE)) as s:
        print(f"http://localhost:{port}  (Strg+C beendet)", flush=True)
        s.serve_forever()
