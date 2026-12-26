"""Sammelt alle 5 Minuten Hamburger Verkehrsdaten für die Heatmap.

  python collector.py          # läuft dauerhaft, Strg+C beendet
  python collector.py --once   # genau eine Runde (zum Testen)

Schreibt nach ./data/:
  traffic-YYYY-MM-DD.jsonl   Stau-Lage: pro Abfrage die Abschnitte, die nicht "fließend" sind
  segments.json              Geometrie der Stau-Abschnitte (einmalig)
  bus-YYYY-MM-DD.jsonl       Bus-Abschnitte (Halt zu Halt) mit Zeitverlust in Sekunden
  rail-YYYY-MM-DD.jsonl      U-/S-Bahn, Regionalbahn, Fähre: Verspätung je Fahrt (Linie, Art, Sekunden)
  pairs.json                 Geometrie der Bus-Abschnitte (Halt-Paare)
  weather-YYYY-MM-DD.jsonl   Wetter (DWD über Bright Sky) pro Abfrage (früher eine Datei weather.jsonl)
  parking-YYYY-MM-DD.jsonl   Parkhaus-Belegung (nur frische Meldungen, höchstens 20 min alt)
  parking.json               Stammdaten der Parkhäuser (Name, Ort, Plätze)
"""
import json, os, re, sys, time, zlib, urllib.error, urllib.request, urllib.parse, datetime as dt

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "data")
os.makedirs(DATA, exist_ok=True)
UA = {"User-Agent": "staucast/1.0 (+https://staucast.de)"}
VL = "https://api.hamburg.de/datasets/v1/verkehrslage/collections/verkehrslage/items"
TR = "https://motis.staucast.de/api/v1/map/trips"
WX = "https://api.brightsky.dev/current_weather?lat=53.55&lon=9.99"
PK = "https://api.hamburg.de/datasets/v1/parkhaeuser/collections/parkhaeuser/items?f=json&limit=1000"
BBOX = (53.39, 9.73, 53.74, 10.33)  # Süd, West, Nord, Ost (Hamburg)
# Spiegel der Stadt-Daten auf dem eigenen Server (server/hamburg.py), falls api.hamburg.de nicht antwortet
SPIEGEL = "https://motis.staucast.de/daten/hamburg/"
CLS = {"dicht": 2, "zäh": 3, "zaeh": 3, "gestaut": 4}
INTERVAL = 300        # Sekunden zwischen Runden
BUS_WINDOW = 60       # Sekunden Zeitfenster pro Bus-Abfrage (Stichprobe, schont Transitous)


def get(url, timeout=90):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def iso(t):
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


# Auf GitHub (STAUCAST_PARTS=1) schreibt jede Runde eigene kleine Dateien "name~HHMMSS.jsonl", damit pro Runde
# nur wenig neu hochgeladen wird; pflege.py fasst sie nach Tagesende zu einer gepackten Tagesdatei zusammen.
PARTS = os.environ.get("STAUCAST_PARTS") == "1"
RUN = dt.datetime.now(dt.timezone.utc).strftime("%H%M%S")


def append(name, obj):
    if PARTS:
        stem, ext = name.rsplit(".", 1)
        name = f"{stem}~{RUN}.{ext}"
    with open(os.path.join(DATA, name), "a", encoding="utf-8") as f:
        f.write(json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + "\n")


def load_json(name, default):
    p = os.path.join(DATA, name)
    if os.path.exists(p):
        with open(p, encoding="utf-8") as f:
            return json.load(f)
    return default


def save_json(name, obj):
    p = os.path.join(DATA, name)
    with open(p + ".tmp", "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(p + ".tmp", p)


def decode(s):
    i = lat = lng = 0
    out = []
    while i < len(s):
        for w in (0, 1):
            sh = r = 0
            while True:
                b = ord(s[i]) - 63
                i += 1
                r |= (b & 31) << sh
                sh += 5
                if b < 32:
                    break
            v = ~(r >> 1) if r & 1 else r >> 1
            if w:
                lng += v
            else:
                lat += v
        out.append([round(lat / 1e5, 5), round(lng / 1e5, 5)])
    return out


RAIL = {"SUBWAY": "U", "METRO": "S", "SUBURBAN": "S", "REGIONAL_RAIL": "R", "REGIONAL_FAST_RAIL": "R", "FERRY": "F"}


def bus_cat(line):
    l = str(line).strip().upper()
    if l.startswith("X"):
        return "X"
    if l.isdigit():
        n = int(l)
        if 1 <= n <= 27:
            return "M"
        if 600 <= n <= 699:
            return "N"
    return "B"


segments = load_json("segments.json", {})
parks = load_json("parking.json", {})
pairs = load_json("pairs.json", {})


def spiegel_lage(now):
    """Verkehrslage vom eigenen Server (kompakt), in dieselbe Form wie die Antwort der Stadt gebracht."""
    try:
        d = get(SPIEGEL + "verkehrslage.json", timeout=60)
    except urllib.error.HTTPError as x:
        if x.code != 404:
            raise
        try:  # warum fehlt die Datei? Der Server schreibt seinen Zustand in status.json
            st = get(SPIEGEL + "status.json", timeout=30)
            raise RuntimeError(f"keine Verkehrslage auf dem Server, letzter Lauf {st.get('lauf')}: {st.get('verkehrslage.json')}")
        except urllib.error.HTTPError:
            raise RuntimeError("Spiegel auf dem Server noch nicht eingerichtet (404)")
    alter = (now - dt.datetime.fromisoformat(d["stand"].replace("Z", "+00:00"))).total_seconds()
    if alter > 900:
        raise RuntimeError(f"Spiegel veraltet ({round(alter / 60)} min)")
    return [{"id": i, "properties": {"zustandsklasse": z, "zeitstempel": d.get("zeit"), "strassenklasse": k},
             "geometry": {"type": "MultiLineString", "coordinates": [[[q[1], q[0]] for q in ln] for ln in g]}}
            for i, z, k, g in d["a"]]


def collect_traffic(now):
    feats, off, via = [], 0, ""
    try:
        while True:
            d = get(f"{VL}?f=json&limit=10000&offset={off}")
            fs = d.get("features", [])
            feats += fs
            off += len(fs)
            if not fs or off >= d.get("numberMatched", 0):
                break
    except Exception as x:
        try:
            feats, via = spiegel_lage(now), " über eigenen Server"
        except Exception as y:
            raise RuntimeError(f"Stadt: {x}; Spiegel: {y}")
    new_geo = False
    jam, ts = {}, None
    # Anteil je Zustand über alle gelieferten Datensätze (die Stadt liefert Abschnitte teils doppelt, mit zwei
    # Zeitständen; der Anteil ist davon kaum betroffen und lässt sich mit der Live-Zählung der Karte vergleichen)
    raw = [0, 0, 0]
    for f in feats:
        c = CLS.get((f.get("properties") or {}).get("zustandsklasse"))
        if c:
            raw[c - 2] += 1
    for f in feats:
        sid = str(f["id"])
        p = f.get("properties", {})
        ts = ts or p.get("zeitstempel")
        if sid not in segments:
            g = f.get("geometry") or {}
            lines = [g["coordinates"]] if g.get("type") == "LineString" else g.get("coordinates", []) if g.get("type") == "MultiLineString" else []
            segments[sid] = {"k": p.get("strassenklasse"), "g": [[[round(c[1], 5), round(c[0], 5)] for c in ln] for ln in lines]}
            new_geo = True
        c = CLS.get(p.get("zustandsklasse"))
        if c:
            jam[sid] = c
    if new_geo:
        save_json("segments.json", segments)
    append(f"traffic-{now:%Y-%m-%d}.jsonl", {"t": iso(now), "src": ts, "n": len(feats), "c": raw, "jam": jam})
    return f"({len(feats)}, {len(jam)}){via}"


def collect_bus(now):
    q = urllib.parse.urlencode({
        "zoom": 16, "min": f"{BBOX[0]},{BBOX[1]}", "max": f"{BBOX[2]},{BBOX[3]}",
        "startTime": iso(now - dt.timedelta(seconds=BUS_WINDOW)), "endTime": iso(now)})
    d = get(f"{TR}?{q}")
    rows, new_pairs = [], False
    rail, seen = [], set()
    for x in d:
        if x.get("realTime") and x.get("mode") in RAIL:  # Bahnen und Fähren: nur die Verspätung, je Fahrt einmal
            t = (x.get("trips") or [{}])[0]
            if t.get("tripId") in seen:
                continue
            seen.add(t.get("tripId"))
            try:
                delay = dt.datetime.fromisoformat(x["departure"].replace("Z", "+00:00")) - dt.datetime.fromisoformat(x["scheduledDeparture"].replace("Z", "+00:00"))
            except (KeyError, ValueError):
                continue
            line = re.sub(r"\s*\(\d+\)$", "", t.get("routeShortName", ""))  # "RE7 (11262)" -> "RE7"
            rail.append([line, RAIL[x["mode"]], round(delay.total_seconds())])
            continue
        if x.get("mode") != "BUS" or not x.get("realTime"):
            continue
        fr, to = x.get("from", {}), x.get("to", {})
        # gleiche Kennungen wie früher bei Transitous ("de-DELFI_…"), damit die Heatmap ihre Vergangenheit behält
        sid = lambda s: "de-DELFI_" + s[6:] if str(s).startswith("delfi_") else s
        key = f'{sid(fr.get("stopId"))}>{sid(to.get("stopId"))}'
        p = lambda k: dt.datetime.fromisoformat(x[k].replace("Z", "+00:00")).timestamp()
        try:
            run = p("arrival") - p("departure")
            plan = p("scheduledArrival") - p("scheduledDeparture")
            delay = p("departure") - p("scheduledDeparture")
        except (KeyError, ValueError):
            continue
        if key not in pairs and x.get("polyline"):
            pairs[key] = {"a": fr.get("name"), "b": to.get("name"), "g": decode(x["polyline"])}
            new_pairs = True
        t = (x.get("trips") or [{}])[0]
        line = t.get("routeShortName", "")
        # 7. Feld: Kurzkennung der Fahrt, damit ein Bus mit mehreren Abschnitten in einer Abfrage
        # bei der Pünktlichkeit nur einmal zählt
        tid = t.get("tripId")
        rows.append([key, line, bus_cat(line), round(run - plan), round(delay), round(plan)] + ([zlib.crc32(str(tid).encode())] if tid else []))
    if new_pairs:
        save_json("pairs.json", pairs)
    append(f"bus-{now:%Y-%m-%d}.jsonl", {"t": iso(now), "w": BUS_WINDOW, "r": rows})
    append(f"rail-{now:%Y-%m-%d}.jsonl", {"t": iso(now), "r": rail})
    return f"{len(rows)} Bus, {len(rail)} Bahn/Fähre"


def collect_weather(now):
    w = get(WX).get("weather", {})
    keep = {k: w.get(k) for k in ("timestamp", "condition", "icon", "temperature", "precipitation_10", "precipitation_60",
                                  "wind_speed_10", "visibility", "cloud_cover")}
    keep["t"] = iso(now)
    append(f"weather-{now:%Y-%m-%d}.jsonl", keep)
    return keep.get("condition"), keep.get("precipitation_60")


def collect_parking(now):
    from zoneinfo import ZoneInfo
    tz = ZoneInfo("Europe/Berlin")
    try:
        d = get(PK)
    except Exception as x:
        try:  # veraltete Meldungen fallen unten ohnehin heraus (Zeitstempel der Stadt)
            d = get(SPIEGEL + "parkhaeuser.json", timeout=60)
        except Exception as y:
            raise RuntimeError(f"Stadt: {x}; Spiegel: {y}")
    rec, new = {}, False
    for f in d.get("features", []):
        p, pid = f.get("properties", {}), str(f.get("id"))
        free, total = p.get("frei"), p.get("gesamt") or p.get("stellplaetze_gesamt")
        if pid not in parks and f.get("geometry"):
            c = f["geometry"]["coordinates"]
            parks[pid] = {"name": p.get("name"), "art": p.get("art"), "ll": [round(c[1], 6), round(c[0], 6)], "total": total}
            new = True
        try:  # "07.12.2026, 20:20" in Ortszeit
            age = now - dt.datetime.strptime(p.get("received", ""), "%d.%m.%Y, %H:%M").replace(tzinfo=tz)
        except ValueError:
            continue
        if free is None or not total or abs(age.total_seconds()) > 1200:
            continue  # veraltete oder unvollständige Meldung
        rec[pid] = [free, total]
    if new:
        save_json("parking.json", parks)
    append(f"parking-{now:%Y-%m-%d}.jsonl", {"t": iso(now), "p": rec})
    return len(rec)

RW_CITY = "https://api.hamburg.de/datasets/v1/baustellen/collections/baustelle/items?f=json&limit=1000"
RW_NODE = "https://infranode.dev/api/v1/cities/hamburg/road-events"
RW_JUNK = re.compile(r"test|kopie:|asdf|bromium", re.I)


def collect_roadworks(now):
    """Einmal am Tag alle Baustellen sichern (baustellen/JJJJ-MM-TT.json).
    Damit lässt sich später vergleichen, wie sich ein Busabschnitt verändert, wenn dort eine Baustelle beginnt oder endet."""
    day = now.astimezone().strftime("%Y-%m-%d")
    os.makedirs(os.path.join(DATA, "baustellen"), exist_ok=True)
    name = os.path.join("baustellen", f"{day}.json")
    if os.path.exists(os.path.join(DATA, name)):
        return "heute schon gesichert"
    items, source = [], "Stadt Hamburg"
    try:  # die Stadt-API ist zeitweise unvollständig oder hängt, dann der Spiegel auf dem eigenen Server
        try:
            fs = get(RW_CITY, timeout=30).get("features", [])
        except Exception:
            fs = get(SPIEGEL + "baustellen.json", timeout=30).get("features", [])
        for f in fs:
            g, pr = f.get("geometry") or {}, f.get("properties", {})
            if g.get("type") != "Point":
                continue
            items.append({"id": f.get("id"), "title": pr.get("titel"), "org": pr.get("organisation"), "start": pr.get("baubeginn"), "end": pr.get("bauende"),
                          "lat": g["coordinates"][1], "lon": g["coordinates"][0], "hot": pr.get("isthotspot") == "True",
                          "oepnv": pr.get("oevnveinschraenkungen") if pr.get("istoepnveingeschraenkt") == "True" else None})
    except Exception:
        items = []
    if len(items) < 20:
        source = "InfraNode"
        ev = get(RW_NODE, timeout=30).get("data", {}).get("payload", {}).get("events", [])
        items = [{"title": e.get("name"), "org": e.get("organisation"), "start": e.get("start"), "end": e.get("end"), "lat": e.get("lat"), "lon": e.get("lon")} for e in ev]
    items = [i for i in items if i.get("lat") and not RW_JUNK.search(i.get("title") or "")]
    if not items:
        raise RuntimeError("keine Baustellen erhalten")
    save_json(name, {"day": day, "source": source, "items": items})
    return len(items)


def round_once():
    now = dt.datetime.now(dt.timezone.utc).replace(microsecond=0)
    out = [f"{now.astimezone():%H:%M}"]
    for name, fn in (("Wetter", collect_weather), ("Stau", collect_traffic), ("Bus", collect_bus), ("Parken", collect_parking), ("Baustellen", collect_roadworks)):
        try:
            out.append(f"{name}: {fn(now)}")
        except Exception as e:  # eine Quelle darf ausfallen, die anderen laufen weiter
            out.append(f"{name}: FEHLER {e}")
    print(" | ".join(out), flush=True)


if __name__ == "__main__":
    if "--once" in sys.argv:
        round_once()
        sys.exit()
    print(f"Sammle alle {INTERVAL // 60} Minuten nach {DATA}. Strg+C beendet.", flush=True)
    import subprocess
    n = 0
    while True:
        start = time.time()
        round_once()
        n += 1
        if n % 12 == 1:  # etwa stündlich die Heatmap neu auswerten
            subprocess.run([sys.executable, os.path.join(HERE, "aggregate.py")], cwd=HERE)
        time.sleep(max(5, INTERVAL - (time.time() - start)))
