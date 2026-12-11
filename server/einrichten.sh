#!/bin/bash
# Richtet einen eigenen MOTIS-Server für Staucast ein (Routen, Live-Fahrzeuge, Adresssuche für ganz Deutschland).
# Für einen frischen Server mit Ubuntu 24.04 (x86, mind. 16 GB RAM, 60 GB Platte).
#
# Aufruf als root:   bash einrichten.sh motis.staucast.de
# Vorher beim DNS-Anbieter einen A-Eintrag  motis.staucast.de -> IP des Servers  anlegen, sonst klappt HTTPS nicht.
#
# Daten (alle auch kommerziell nutzbar, Namensnennung auf staucast.de nötig):
#   Fahrpläne DELFI (CC BY 4.0), Echtzeit DELFI über Mobilithek (CC BY-SA 4.0), Karte OpenStreetMap (ODbL)
set -euo pipefail
DOMAIN=${1:?Bitte Domain angeben, z. B.: bash einrichten.sh motis.staucast.de}
VERSION=v2.11.4

echo "== Pakete"
apt-get update -q
DEBIAN_FRONTEND=noninteractive apt-get install -yq curl bzip2 python3-yaml caddy ufw

echo "== Auslagerungsspeicher 8 GB (Reserve fürs nächtliche Einlesen)"
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 8G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo "/swapfile none swap sw 0 0" >> /etc/fstab
fi

echo "== Benutzer und Programm"
id motis >/dev/null 2>&1 || useradd --system --home /opt/motis --shell /usr/sbin/nologin motis
mkdir -p /opt/motis/bin
curl -sSL "https://github.com/motis-project/motis/releases/download/$VERSION/motis-linux-amd64.tar.bz2" | tar xj -C /opt/motis/bin
M=$(find /opt/motis/bin -name motis -type f | head -1)
ln -sf "$M" /opt/motis/motis
ln -sfn "$(dirname "$M")/ui" /opt/motis/ui

echo "== Skript fürs nächtliche Aktualisieren"
cat > /opt/motis/aktualisieren.sh <<'SKRIPT'
#!/bin/bash
# Lädt Fahrplan und Karte neu, liest sie in einen neuen Ordner ein und schaltet erst danach um.
# Geht etwas schief, läuft der Server mit den alten Daten weiter.
set -euo pipefail
cd /opt/motis
UA="staucast/1.0 (+https://staucast.de)"
DELFI="https://www.opendata-oepnv.de/ht/de/datensaetze/sharing?tx_vrrkit_view%5Bsharing%5D=eyJkYXRhc2V0IjoiZGV1dHNjaGxhbmR3ZWl0ZS1zb2xsZmFocnBsYW5kYXRlbi1ndGZzIn0"
RT="https://stc.traines.eu/mirror/german-delfi-gtfs-rt/latest.original.gtfs-rt.pbf"
SA="https://stc.traines.eu/mirror/german-delfi-gtfs-rt/latest.original.gtfs-sa.pbf"
NEU="daten-$(date +%Y%m%d-%H%M)"
mkdir "$NEU" && cd "$NEU"
curl -sSfL -A "$UA" -o delfi.zip "$DELFI"
curl -sSfL -A "$UA" -o osm.pbf https://download.geofabrik.de/europe/germany-latest.osm.pbf
/opt/motis/motis config osm.pbf delfi.zip
RT="$RT" SA="$SA" python3 - <<'PY'
import yaml, os
c = yaml.safe_load(open("config.yml"))
ds = c["timetable"]["datasets"]; name = next(iter(ds))
ds[name]["rt"] = [{"url": os.environ["RT"]}, {"url": os.environ["SA"]}]
c["timetable"].update({"railviz": True, "first_day": -1, "num_days": 365, "update_interval": 60})
c.update({"geocoding": True, "reverse_geocoding": True, "street_routing": True})
c.pop("tiles", None)
c["server"] = {"host": "127.0.0.1", "port": 8080, "web_folder": "/opt/motis/ui"}
yaml.safe_dump(c, open("config.yml", "w"), allow_unicode=True, sort_keys=False)
PY
nice -n 10 /opt/motis/motis import
rm -f delfi.zip osm.pbf   # Rohdaten werden nach dem Einlesen nicht mehr gebraucht
cd /opt/motis
ALT=$(readlink aktiv || true)
ln -sfn "$NEU" aktiv
true  # den Neustart übernimmt systemd (motis-update.service)
# den vorigen Stand als Rückfall behalten, alles Ältere löschen
for d in daten-*; do if [ "$d" != "$NEU" ] && [ "$d" != "$ALT" ]; then rm -rf "$d"; fi; done
echo "Fertig: $NEU"
SKRIPT
chmod +x /opt/motis/aktualisieren.sh
chown -R motis:motis /opt/motis

echo "== Dienste"
cat > /etc/systemd/system/motis.service <<EOF
[Unit]
Description=MOTIS Server (Staucast)
After=network-online.target
[Service]
User=motis
WorkingDirectory=/opt/motis/aktiv
ExecStart=/opt/motis/motis server
Restart=always
RestartSec=10
[Install]
WantedBy=multi-user.target
EOF
cat > /etc/systemd/system/motis-update.service <<EOF
[Unit]
Description=MOTIS Daten aktualisieren
[Service]
Type=oneshot
User=motis
ExecStart=/opt/motis/aktualisieren.sh
ExecStartPost=+/bin/systemctl restart motis
EOF
cat > /etc/systemd/system/motis-update.timer <<EOF
[Unit]
Description=MOTIS Daten jede Nacht aktualisieren
[Timer]
OnCalendar=*-*-* 03:30:00
Persistent=true
[Install]
WantedBy=timers.target
EOF

echo "== HTTPS über Caddy"
cat > /etc/caddy/Caddyfile <<EOF
$DOMAIN {
  encode gzip
  # Daten für staucast.de
  handle /api/* {
    reverse_proxy 127.0.0.1:8080
  }
  # alles andere (die eingebaute MOTIS-Oberfläche) führt zu staucast.de
  handle /daten/* {
    root * /var/lib/staucast
    header Access-Control-Allow-Origin *
    header Cache-Control "public, max-age=300"
    file_server
  }
  handle {
    redir https://staucast.de/ 302
  }
}
EOF
systemctl reload caddy || systemctl restart caddy

echo "== Firewall: nur SSH, HTTP, HTTPS"
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw --force enable

echo "== Erstes Einlesen (dauert etwa 15-30 Minuten)"
systemctl daemon-reload
sudo -u motis /opt/motis/aktualisieren.sh
# DWD-Warnflächen für die Live-Karte, alle 10 Minuten
install -m 755 "$(dirname "$0")/warnungen.py" /opt/motis/warnungen.py
cat > /etc/systemd/system/staucast-warnungen.service <<'EOF2'
[Unit]
Description=DWD-Warnungen fuer Staucast holen
After=network-online.target
[Service]
Type=oneshot
ExecStart=/usr/bin/python3 /opt/motis/warnungen.py
Nice=10
EOF2
cat > /etc/systemd/system/staucast-warnungen.timer <<'EOF2'
[Unit]
Description=DWD-Warnungen alle 10 Minuten
[Timer]
OnBootSec=1min
OnUnitActiveSec=10min
[Install]
WantedBy=timers.target
EOF2
systemctl daemon-reload
systemctl enable --now motis motis-update.timer staucast-warnungen.timer

echo
echo "Fertig. Test im Browser: https://$DOMAIN"
echo "Status:   systemctl status motis      Protokoll: journalctl -u motis -f"
