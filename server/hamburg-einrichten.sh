#!/bin/bash
# Richtet auf dem eigenen Server (motis.staucast.de) den Spiegel der Hamburger Verkehrsdaten ein.
# Holt alle 5 Minuten Verkehrslage, Parkhäuser, Polizei-Meldungen und Baustellen von api.hamburg.de
# und legt sie unter https://motis.staucast.de/daten/hamburg/ ab (siehe hamburg.py).
#
# Aufruf als root, REF = Commit oder Zweig im Repository hh9273664/staucast:
#   curl -fsSL https://raw.githubusercontent.com/hh9273664/staucast/REF/server/hamburg-einrichten.sh | sudo bash -s REF
set -euo pipefail
REF=${1:-main}
[ "$(id -u)" = 0 ] || { echo "Bitte als root starten (sudo)."; exit 1; }

echo "== Skript laden ($REF)"
mkdir -p /opt/staucast
curl -fsSL "https://raw.githubusercontent.com/hh9273664/staucast/$REF/server/hamburg.py" -o /opt/staucast/hamburg.py.neu
python3 -m py_compile /opt/staucast/hamburg.py.neu
install -m 755 /opt/staucast/hamburg.py.neu /opt/staucast/hamburg.py && rm -f /opt/staucast/hamburg.py.neu

# eigener Benutzer ohne Anmeldung, darf nur in den Hamburg-Ordner schreiben
id staucast-hh >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin staucast-hh
mkdir -p /var/lib/staucast/daten/hamburg
chown staucast-hh: /var/lib/staucast/daten/hamburg
chmod 755 /var/lib/staucast/daten/hamburg

echo "== Zeitplan (alle 5 Minuten)"
cat > /etc/systemd/system/staucast-hamburg.service <<'EOF'
[Unit]
Description=Hamburger Verkehrsdaten fuer Staucast spiegeln
After=network-online.target
Wants=network-online.target
[Service]
Type=oneshot
User=staucast-hh
ExecStart=/usr/bin/python3 /opt/staucast/hamburg.py
TimeoutStartSec=240
Nice=10
NoNewPrivileges=yes
ProtectSystem=strict
ReadWritePaths=/var/lib/staucast/daten/hamburg
ProtectHome=yes
PrivateTmp=yes
EOF
cat > /etc/systemd/system/staucast-hamburg.timer <<'EOF'
[Unit]
Description=Hamburger Verkehrsdaten alle 5 Minuten
[Timer]
OnBootSec=1min
OnUnitActiveSec=5min
[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable staucast-hamburg.timer >/dev/null

echo "== Erster Abruf"
if sudo -u staucast-hh /usr/bin/python3 /opt/staucast/hamburg.py; then
  echo
  echo "FERTIG: Die Stadt Hamburg antwortet diesem Server. Die Daten liegen unter https://motis.staucast.de/daten/hamburg/"
else
  echo
  echo "ACHTUNG: Mindestens eine Quelle hat nicht geantwortet (siehe oben). Der Zeitplan versucht es alle 5 Minuten weiter."
fi
systemctl start staucast-hamburg.timer
