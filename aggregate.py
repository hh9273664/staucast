"""Wertet ./data/ aus und schreibt data/heatmap.json für heatmap.html.

  python aggregate.py

Zellen: Wetter (trocken/nass/schnee/hitze) x Tageszeit (früh/tag/abend/nacht) x Tagtyp (werktag/ferien/wochenende).
"ferien" = Werktag in den Hamburger Schulferien; Feiertage zählen wie Wochenende.
Rad-Teil: Dauerzählstelle Gurlittinsel (stündlich seit 2014) + DWD-Wetter, wird einmal geladen und gecacht.
"""
import csv, glob, gzip, io, json, math, os, urllib.request, datetime as dt
from collections import defaultdict
from zoneinfo import ZoneInfo

# Halt-Kennungen vom eigenen MOTIS-Server ("delfi_…") wie früher bei Transitous schreiben ("de-DELFI_…")
import re as _re
einheitlich = lambda k: _re.sub(r"(^|>)delfi_", r"\1de-DELFI_", k)

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "data")
TZ = ZoneInfo("Europe/Berlin")
UA = {"User-Agent": "staucast/1.0 (+https://staucast.de; non-commercial)"}
WET = {"rain", "sleet", "snow", "hail", "thunderstorm"}
SNOW = {"snow", "sleet"}
HOT = 28.0  # ab 28 °C zählt es als Hitze
TB = ["frueh", "tag", "abend", "nacht"]
DT = ["werktag", "ferien", "wochenende"]
WX = ["trocken", "nass", "schnee", "hitze"]
CELLS = [(w, t, d) for w in WX for t in TB for d in DT]
CI = {c: i for i, c in enumerate(CELLS)}


def get(url, timeout=120):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
        return r.read()


def jl(pattern):
    """Liest Zeilen aus allen passenden Dateien, auch gepackten (.gz, siehe pflege.py)."""
    files = glob.glob(os.path.join(DATA, pattern)) + glob.glob(os.path.join(DATA, pattern + ".gz"))
    for p in sorted(files):
        with (gzip.open(p, "rt", encoding="utf-8") if p.endswith(".gz") else open(p, encoding="utf-8")) as f:
            for line in f:
                line = line.strip()
                if line:
                    try:
                        yield json.loads(line)
                    except json.JSONDecodeError:
                        pass  # halb geschriebene letzte Zeile


def ts(s):
    return dt.datetime.fromisoformat(s.replace("Z", "+00:00"))


def classify(precip, cond, temp):
    """Schnee/Glätte: Schnee, Schneeregen oder Niederschlag bei höchstens 1 °C. Nass: sonstiger Niederschlag.
    Hitze: trocken und ab 28 °C. Sonst trocken."""
    wet = (precip or 0) >= 0.1 or cond in WET
    if cond in SNOW or (wet and temp is not None and temp <= 1):
        return "schnee"
    if wet:
        return "nass"
    if temp is not None and temp >= HOT:
        return "hitze"
    return "trocken"


def wxclass(w):
    return classify(w.get("precipitation_60"), w.get("condition"), w.get("temperature"))


def is_wet(w):
    return wxclass(w) in ("nass", "schnee")


def tbucket(t):
    h = t.astimezone(TZ).hour
    return "frueh" if 6 <= h < 9 else "tag" if 9 <= h < 15 else "abend" if 15 <= h < 19 else "nacht"


# ---------- Feiertage und Schulferien (InfraNode, gemeinfrei). Die Quelle liefert nur das laufende Jahr,
# daher wird jedes Jahr in data/ferien.json aufgehoben.
def load_ferien():
    p = os.path.join(DATA, "ferien.json")
    fe = {}
    if os.path.exists(p):
        with open(p, encoding="utf-8") as f:
            fe = json.load(f)
    if fe.get("checked") != str(dt.date.today()):
        try:
            d = json.loads(get("https://infranode.dev/api/v1/cities/hamburg/holidays", 60))["data"]["payload"]
            fe.setdefault("years", {})[str(d["year"])] = {"holidays": d["holidays"], "school": d["school_holidays"]}
            fe["checked"] = str(dt.date.today())
            with open(p, "w", encoding="utf-8") as f:
                json.dump(fe, f, ensure_ascii=False)
        except Exception as e:
            print("Ferien nicht abrufbar:", e)
    hol, school = set(), set()
    for y in fe.get("years", {}).values():
        hol |= {h["date"] for h in y["holidays"]}
        for s in y["school"]:
            a, b = dt.date.fromisoformat(s["start"]), dt.date.fromisoformat(s["end"])
            while a <= b:
                school.add(str(a))
                a += dt.timedelta(days=1)
    return hol, school, sorted(fe.get("years", {}))


HOL, SCHOOL, FERIEN_YEARS = load_ferien()


def dtype(t):
    d = t.astimezone(TZ)
    if d.weekday() >= 5 or str(d.date()) in HOL:
        return "wochenende"
    return "ferien" if str(d.date()) in SCHOOL else "werktag"


# ---------- Wetter-Zeitreihe aus dem Sammler
weather = sorted(((ts(w["t"]), w) for w in jl("weather*.jsonl")), key=lambda x: x[0])


def wx_at(t):
    """Wetter der nächstgelegenen Messung (max. 20 min Abstand)."""
    lo, hi = 0, len(weather) - 1
    if hi < 0:
        return None
    while lo < hi:
        mid = (lo + hi) // 2
        if weather[mid][0] < t:
            lo = mid + 1
        else:
            hi = mid
    best = min((weather[i] for i in (lo - 1, lo) if 0 <= i < len(weather)), key=lambda x: abs((x[0] - t).total_seconds()))
    return best[1] if abs((best[0] - t).total_seconds()) <= 1200 else None


def cell(t):
    w = wx_at(t)
    if w is None:
        return None
    return CI[(wxclass(w), tbucket(t), dtype(t))]


# ---------- Wetterumschwung: Phasen rund um den Wechsel von trocken zu Regen oder Schnee und zurück
# trocken = seit mindestens 3 Stunden kein Niederschlag; r0/s0 = erste Stunde Regen/Schnee nach trockenem Wetter;
# r1/s1 = danach, solange es anhält; r2/s2 = bis 2 Stunden nach dem Ende (Straßen noch nass oder glatt).
# Messlücken über 30 Minuten mit Wetterwechsel (oder über 90 Minuten): Beginn und Ende sind dann unbekannt,
# solche Zeiten zählen nicht als Wechsel. Getrennt nach Werktag und Wochenende/Feiertag.
PH = ["trocken", "r0", "r1", "r2", "s0", "s1", "s2"]
DG = ["werktag", "wochenende"]  # Schulferien zählen hier als Werktag, Feiertage wie Wochenende
PCELLS = [(p_, t_, g_) for p_ in PH for t_ in TB for g_ in DG]
PCI = {c: i for i, c in enumerate(PCELLS)}
ONSETS = {"r": 0, "s": 0}
P_HOURS = {p_: 0.0 for p_ in PH}  # gemessene Stunden je Phase (Abstand zur nächsten Wettermessung, höchstens 15 min)


def _phases():
    H = dt.timedelta(hours=1)
    prev_t = None
    kind = None          # "d" trocken, "r" Regen, "s" Schnee/Glätte
    since = None         # Beginn der laufenden Phase (None = unbekannt)
    onset = False        # laufender Niederschlag kam direkt aus trockenem Wetter
    last_wet = None      # (Ende, Art) des letzten Niederschlags
    for t, w in weather:
        c = wxclass(w)
        k = "r" if c == "nass" else "s" if c == "schnee" else "d"
        gap = (t - prev_t).total_seconds() if prev_t is not None else None
        # Messlücke: bis 90 min ohne Wetterwechsel überbrücken (nachts fehlen regelmäßig ~40 min),
        # sonst sind Beginn und Ende unbekannt
        if gap is None or gap > 5400 or (gap > 1800 and k != kind):
            # trocken zählt ab der ersten Messung nach der Lücke (vorsichtig), Regen/Schnee ohne bekannten Beginn
            kind, since, onset, last_wet = k, (t if k == "d" else None), False, None
        elif k != kind:
            if kind in ("r", "s") and k == "d":
                last_wet = (t, kind)
            onset = kind == "d" and k in ("r", "s") and since is not None and t - since >= 3 * H
            if onset:
                ONSETS[k] += 1
            kind, since = k, t
        prev_t = t
        if k in ("r", "s"):
            w["_ph"] = (k + "0") if onset and t - since < H else (k + "1") if since is not None else None
        elif last_wet and t - last_wet[0] < 2 * H:
            w["_ph"] = last_wet[1] + "2"
        elif since is not None and t - since >= 3 * H:
            w["_ph"] = "trocken"
        else:
            w["_ph"] = None
    for (t, w), (t2, _) in zip(weather, weather[1:] + [(None, None)]):
        if w.get("_ph"):
            P_HOURS[w["_ph"]] += min(900, (t2 - t).total_seconds() if t2 else 600) / 3600


_phases()

CELL_HOURS = [0.0] * len(CELLS)
for (t, w), (t2, _) in zip(weather, weather[1:] + [(None, None)]):
    CELL_HOURS[CI[(wxclass(w), tbucket(t), dtype(t))]] += min(900, (t2 - t).total_seconds() if t2 else 600) / 3600


def pcell(t):
    w = wx_at(t)
    if w is None or not w.get("_ph"):
        return None
    return PCI[(w["_ph"], tbucket(t), "wochenende" if dtype(t) == "wochenende" else "werktag")]


# ---------- Stau
snaps = [0] * len(CELLS)
jamsum = [0] * len(CELLS)        # Summe der gestauten Abschnitte (für Netz-Anteil)
share_sum = [0.0] * len(CELLS)   # Summe der Anteile dicht bis gestaut je Abfrage
share_n = [0] * len(CELLS)
seg_jam = defaultdict(lambda: [0] * len(CELLS))
seg_heavy = defaultdict(lambda: [0] * len(CELLS))  # zäh/gestaut
netsize = [0] * len(CELLS)
NP = len(PCELLS)
p_snaps = [0] * NP
p_share = [0.0] * NP
p_share_n = [0] * NP
p_seg = defaultdict(lambda: [0] * NP)
traffic_last = None  # letzte Stau-Abfrage (fehlt sie länger, ist die Quelle der Stadt gestört)
for s in jl("traffic-*.jsonl"):
    t_ = ts(s["t"])
    traffic_last = t_ if traffic_last is None or t_ > traffic_last else traffic_last
    c = cell(t_)
    if c is None:
        continue
    pc = pcell(t_)
    if pc is not None:
        p_snaps[pc] += 1
        if "c" in s and s.get("n"):
            p_share[pc] += sum(s["c"]) / s["n"]
            p_share_n[pc] += 1
        for sid in s["jam"]:
            p_seg[sid][pc] += 1
    snaps[c] += 1
    netsize[c] += s.get("n", 0)
    if "c" in s and s.get("n"):  # Anteil dicht bis gestaut, vergleichbar mit der Live-Zählung
        share_sum[c] += sum(s["c"]) / s["n"]
        share_n[c] += 1
    jamsum[c] += len(s["jam"])
    for sid, k in s["jam"].items():
        seg_jam[sid][c] += 1
        if k >= 3:
            seg_heavy[sid][c] += 1

segments = {}
p = os.path.join(DATA, "segments.json")
if os.path.exists(p):
    with open(p, encoding="utf-8") as f:
        segments = json.load(f)

def relevant(v):
    """Nur Abschnitte, die in irgendeiner Zelle mindestens 2 % der Zeit dicht sind (die Karte zeigt weniger ohnehin nicht)."""
    return any(snaps[i] and v[i] / snaps[i] >= 0.02 for i in range(len(CELLS)))


traffic_out = [{"id": sid, "g": segments[sid]["g"], "k": segments[sid].get("k"), "j": v, "h": seg_heavy.get(sid, [0] * len(CELLS))}
               for sid, v in seg_jam.items() if sid in segments and relevant(v)]

# ---------- Bus
pair_sum = defaultdict(lambda: [0] * len(CELLS))
pair_cnt = defaultdict(lambda: [0] * len(CELLS))
pair_lines = defaultdict(lambda: defaultdict(int))
bus_tot = [[0, 0] for _ in CELLS]
# Pünktlichkeit je Linie: Messungen, Summe Verspätung (s), davon ≥ 3 min verspätet, Summe Zeitverlust (s)
LATE = 180
line_n = defaultdict(lambda: [0] * len(CELLS))
line_d = defaultdict(lambda: [0] * len(CELLS))
line_late = defaultdict(lambda: [0] * len(CELLS))
line_loss = defaultdict(lambda: [0] * len(CELLS))
line_cat = {}
p_line_n = defaultdict(lambda: [0] * NP)
p_line_x = defaultdict(lambda: [0] * NP)
p_pair_s = defaultdict(lambda: [0] * NP)
p_pair_c = defaultdict(lambda: [0] * NP)
p_bus = [[0, 0] for _ in range(NP)]  # wird unten aus den verwendeten Abschnitten summiert
pair_sus = defaultdict(int)  # Zeilen, die nach Wendezeit an der Endhaltestelle aussehen
pair_mode = defaultdict(lambda: defaultdict(int))  # Häufigkeit je Verlustwert: immer derselbe große Wert = Fahrplan-/Prognosefehler
for b in jl("bus-*.jsonl"):
    t_ = ts(b["t"])
    c = cell(t_)
    if c is None:
        continue
    pc = pcell(t_)
    trips_seen = set()
    for r_ in b["r"]:
        key, line, cat, loss, delay, plan = r_[:6]
        trip = r_[6] if len(r_) > 6 else None  # ab 12/2026: je Fahrt die Pünktlichkeit nur einmal pro Abfrage zählen
        key = einheitlich(key)
        first = trip is None or trip not in trips_seen
        if trip is not None:
            trips_seen.add(trip)
        if first and line and -600 <= delay <= 3600:  # Verspätung an der Abfahrt; Ausreißer (Datenfehler) weg
            if pc is not None:
                p_line_n[line][pc] += 1
                p_line_x[line][pc] += delay >= LATE
            line_n[line][c] += 1
            line_d[line][c] += delay
            line_late[line][c] += delay >= LATE
            line_loss[line][c] += max(-300, min(600, loss))
            line_cat[line] = cat
        # Ausreißer, Überlandabschnitte und mehr als 2 min zu frühe Abfahrten (meist Wendezeit, kein Verkehr)
        if plan <= 0 or plan > 900 or abs(loss) > 900 or delay < -120:
            continue
        pair_sum[key][c] += loss
        pair_cnt[key][c] += 1
        if pc is not None:
            p_pair_s[key][pc] += loss
            p_pair_c[key][pc] += 1
        pair_lines[key][line] += 1
        # pünktlich losgefahren, kurzer Abschnitt, aber 5+ min später angekommen: so sieht eine Wendezeit aus
        if loss >= 300 and abs(delay) <= 60 and plan <= 180:
            pair_sus[key] += 1
        if loss >= 120:
            pair_mode[key][loss] += 1

# Bahnen und Fähren: nur Pünktlichkeit je Linie (keine Abschnitte); Geisterfahrten (über 60 min) weg
for b in jl("rail-*.jsonl"):
    t_ = ts(b["t"])
    c = cell(t_)
    if c is None:
        continue
    pc = pcell(t_)
    for line, cat, delay in b["r"]:
        line = line.split(" (")[0]  # Zugnummer weg: "RE7 (11262)" -> "RE7"
        if line and -600 <= delay <= 3600:
            if pc is not None:
                p_line_n[line][pc] += 1
                p_line_x[line][pc] += delay >= LATE
            line_n[line][c] += 1
            line_d[line][c] += delay
            line_late[line][c] += delay >= LATE
            line_cat[line] = cat

pairs = {}
p = os.path.join(DATA, "pairs.json")
if os.path.exists(p):
    with open(p, encoding="utf-8") as f:
        pairs = {einheitlich(k): v for k, v in json.load(f).items()}


# Manche Linien (vor allem XpressBusse) haben im Fahrplan keine Streckenform: dann wäre der Abschnitt eine gerade
# Linie quer über Häuser und Autobahnen. Für solche Abschnitte einmalig den Straßenweg beim eigenen Server erfragen
# und in pairs.json merken ("r": 1 = Straßenweg, 0 = nicht gefunden, dann bleibt die Gerade).
def _dm(a, b):
    k = math.cos(math.radians(a[0]))
    return math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * k)


def _poly(s, prec):
    out, i, lat, lng, f = [], 0, 0, 0, 10 ** prec
    while i < len(s):
        vals = []
        for _ in (0, 1):
            sh = r = 0
            while True:
                c = ord(s[i]) - 63; i += 1; r |= (c & 31) << sh; sh += 5
                if c < 32:
                    break
            vals.append(~(r >> 1) if r & 1 else r >> 1)
        lat += vals[0]; lng += vals[1]
        out.append([round(lat / f, 5), round(lng / f, 5)])
    return out


def strassenweg(a, b):
    url = (f"https://motis.staucast.de/api/v1/plan?fromPlace={a[0]},{a[1]}&toPlace={b[0]},{b[1]}"
           "&directModes=CAR&transitModes=&maxDirectTime=1800")
    req = urllib.request.Request(url, headers={"User-Agent": "staucast-aggregate/1.0"})
    d = json.load(urllib.request.urlopen(req, timeout=60))
    for it in d.get("direct") or []:
        g = []
        for leg in it.get("legs", []):
            lg = leg.get("legGeometry") or {}
            if lg.get("points"):
                g += _poly(lg["points"], lg.get("precision", 7))
        if len(g) >= 2:
            return g
    return None


geaendert = 0
for key, pr in pairs.items():
    g = pr.get("g") or []
    if len(g) != 2 or "r" in pr or _dm(g[0], g[1]) < 400 or geaendert >= 2500:
        continue
    try:
        w = strassenweg(g[0], g[1])
    except Exception as e:
        print("Straßenweg nicht abrufbar:", e)
        break
    lang = sum(_dm(w[i], w[i + 1]) for i in range(len(w) - 1)) if w else 0
    # nur übernehmen, wenn der Weg plausibel ist (kein großer Umweg, Anfang und Ende nah an den Halten)
    if w and lang < 2.5 * _dm(g[0], g[1]) + 300 and _dm(w[0], g[0]) < 250 and _dm(w[-1], g[1]) < 250:
        pr["g"] = [g[0]] + w + [g[1]]
        pr["r"] = 1
    else:
        pr["r"] = 0
    geaendert += 1
if geaendert:
    with open(p, "w", encoding="utf-8") as f:
        json.dump(pairs, f, ensure_ascii=False, separators=(",", ":"))
    print("Straßenweg für", geaendert, "gerade Bus-Abschnitte gesucht")
bus_out = []
_pair_key = []  # Schlüssel je Eintrag in bus_out, für die Umschwung-Auswertung
for key, cnt in pair_cnt.items():
    n_ = sum(cnt)
    if key not in pairs or n_ < 1 or pair_sus[key] > 0.3 * n_:
        continue
    # echter Stau streut; fast immer exakt derselbe Verlust (z. B. stets +4 min) ist ein fester Versatz in den Daten
    if n_ >= 10 and pair_mode[key] and max(pair_mode[key].values()) >= 0.6 * n_:
        continue
    pr = pairs[key]
    top = sorted(pair_lines[key].items(), key=lambda x: -x[1])[:4]
    bus_out.append({"a": pr["a"], "b": pr["b"], "g": pr["g"], "l": [l for l, _ in top], "s": pair_sum[key], "c": cnt})
    _pair_key.append(key)
    for i_ in range(len(CELLS)):
        bus_tot[i_][0] += pair_sum[key][i_]
        bus_tot[i_][1] += cnt[i_]
    for i_ in range(NP):
        p_bus[i_][0] += p_pair_s[key][i_]
        p_bus[i_][1] += p_pair_c[key][i_]

# ---------- Parkhäuser: Auslastung in % je Parkhaus und Zelle
park_s = defaultdict(lambda: [0.0] * len(CELLS))
park_c = defaultdict(lambda: [0] * len(CELLS))
park_tot = [[0.0, 0] for _ in CELLS]
for r in jl("parking-*.jsonl"):
    c = cell(ts(r["t"]))
    if c is None:
        continue
    for pid, (free, total) in r["p"].items():
        if not total:
            continue
        occ = max(0.0, min(100.0, (1 - free / total) * 100))
        park_s[pid][c] += occ
        park_c[pid][c] += 1
        park_tot[c][0] += occ
        park_tot[c][1] += 1
parks = {}
p = os.path.join(DATA, "parking.json")
if os.path.exists(p):
    with open(p, encoding="utf-8") as f:
        parks = json.load(f)
park_out = [{"id": pid, "name": parks[pid]["name"], "ll": parks[pid]["ll"], "total": parks[pid].get("total"),
             "s": [round(x, 1) for x in park_s[pid]], "c": park_c[pid]} for pid in park_c if pid in parks]

# ---------- Rad + DWD-Wetter (Historie, gecacht)
def bikes():
    cache = os.path.join(DATA, "bikes_cache.json")
    today = dt.date.today()
    old = None
    if os.path.exists(cache):
        with open(cache, encoding="utf-8") as f:
            old = json.load(f)
        if old.get("built") == str(today) and old.get("v") == 2:
            return old
    try:
        raw = get("https://www.daten-hamburg.de/transport_verkehr/dauerzaehlstellen_rad/export_radverkehr_100031011.csv").decode("utf-8-sig", "replace")
    except Exception as e:
        if old and old.get("v") == 2:  # Quelle gerade nicht erreichbar: letzter Stand statt gar keiner Rad-Ansicht
            print("Rad-Zählstelle nicht erreichbar, nehme Stand vom", old.get("built"))
            return old
        raise
    counts = {}
    start = today - dt.timedelta(days=730)
    for row in csv.reader(io.StringIO(raw), delimiter=";"):
        if len(row) < 3 or not row[0][:2].isdigit():
            continue
        try:
            d = dt.datetime.strptime(row[0] + " " + row[1].replace(" Uhr", ""), "%d.%m.%Y %H:%M")
            n = int(row[2])
        except ValueError:
            continue
        if d.date() >= start:
            counts[d.strftime("%Y-%m-%dT%H")] = n
    # DWD-Stundenwerte über Bright Sky, in Monatsstücken
    wx = {}
    m = dt.date(start.year, start.month, 1)
    while m <= today:
        nxt = dt.date(m.year + (m.month == 12), m.month % 12 + 1, 1)
        try:
            d = json.loads(get(f"https://api.brightsky.dev/weather?lat=53.55&lon=9.99&date={m}&last_date={nxt}&tz=Europe/Berlin"))
            for w in d.get("weather", []):
                # Stundenwerte gelten für die Stunde davor (Wert um 10 Uhr = Regen von 9 bis 10 Uhr)
                k_ = (dt.datetime.fromisoformat(w["timestamp"]) - dt.timedelta(hours=1)).strftime("%Y-%m-%dT%H")
                wx[k_] = [w.get("precipitation") or 0, w.get("temperature"), w.get("condition")]
        except Exception as e:
            print("Wetter-Historie", m, "fehlt:", e)
        m = nxt
    c = {"built": str(today), "v": 2, "counts": counts, "wx": wx}
    with open(cache, "w", encoding="utf-8") as f:
        json.dump(c, f)
    return c


def bike_stats():
    c = bikes()
    acc = {f"{d}_{w}": [[0, 0] for _ in range(24)] for d in ("werktag", "wochenende") for w in WX}
    temp = defaultdict(lambda: [0, 0])
    days = {w: set() for w in WX}
    # fairer Vergleich: Schnee gegen trockene kalte Stunden (bis 3 °C), Hitze gegen trockene warme (20 bis 28 °C),
    # jeweils werktags 7–19 Uhr; sonst vergleicht man Winter mit Sommer
    ref = {k: [0, 0] for k in ("schnee", "kalt", "hitze", "warm")}
    for k, n in c["counts"].items():
        w = c["wx"].get(k)
        if not w:
            continue
        t = dt.datetime.strptime(k, "%Y-%m-%dT%H")
        cls = classify(w[0], w[2], w[1])
        dty = "wochenende" if t.weekday() >= 5 else "werktag"
        a = acc[f"{dty}_{cls}"][t.hour]
        a[0] += n
        a[1] += 1
        days[cls].add(k[:10])
        if dty == "werktag" and 7 <= t.hour < 19 and w[1] is not None:
            r = "schnee" if cls == "schnee" else "hitze" if cls == "hitze" else "kalt" if cls == "trocken" and w[1] <= 3 else "warm" if cls == "trocken" and w[1] >= 20 else None
            if r:
                ref[r][0] += n
                ref[r][1] += 1
        if dty == "werktag" and 7 <= t.hour < 19 and w[1] is not None and cls in ("trocken", "hitze"):
            b = temp[int((w[1] + 10) // 5) * 5 - 10]
            b[0] += n
            b[1] += 1
    out = {k: [round(s / c_, 1) if c_ else None for s, c_ in v] for k, v in acc.items()}
    out["temp"] = sorted([[t, round(s / n, 1), n] for t, (s, n) in temp.items() if n >= 20])
    out["hours"] = {k: sum(c_ for _, c_ in v) for k, v in acc.items()}
    out["days"] = {k: len(v) for k, v in days.items()}
    out["ref"] = {k: [round(s_ / c_, 1) if c_ else None, c_] for k, (s_, c_) in ref.items()}
    out["from"] = min(c["counts"]) [:10] if c["counts"] else None
    out["to"] = max(c["counts"])[:10] if c["counts"] else None
    out["station"] = "Gurlittinsel (Alster, St. Georg)"
    return out


# Unfallatlas: einmal im Monat nachsehen, ob ein neues Jahr dazugekommen ist (erscheint meist im Juli)
_u = os.path.join(DATA, "unfaelle.json")
if not os.path.exists(_u) or (dt.datetime.now().timestamp() - os.path.getmtime(_u)) > 30 * 86400:
    try:
        import unfaelle
        unfaelle.main()
    except Exception as e:
        print("Unfalldaten fehlen:", e)

try:
    bike = bike_stats()
except Exception as e:
    print("Rad-Daten fehlen:", e)
    bike = None

# ---------- Baustellen: Zeitverlust der Busabschnitte in der Nähe (bis 150 m) gegenüber allen anderen
# Grobe Schätzung aus dem Querschnitt. Genauer wird es später mit Vorher/Nachher, wenn eine Baustelle
# beginnt oder endet; dafür sichert der Sammler die Baustellen täglich (data/baustellen/).
def roadworks_effect():
    import math, re as _re
    files = sorted(glob.glob(os.path.join(DATA, "baustellen", "*.json")))
    if not files:
        return None
    with open(files[-1], encoding="utf-8") as f:
        snap = json.load(f)
    today = dt.datetime.now(TZ).date()

    def day(s):
        m = _re.search(r"(\d{1,2})\.(\d{1,2})\.(\d{4})", s or "")
        return dt.date(int(m[3]), int(m[2]), int(m[1])) if m else None
    act = [r for r in snap["items"] if (day(r.get("start")) or today) <= today <= (day(r.get("end")) or today)]
    G = 0.002  # Raster ~200 m, damit nicht jede Baustelle gegen jeden Abschnitt gerechnet wird
    grid = defaultdict(list)
    for i, r in enumerate(act):
        grid[(round(r["lat"] / G), round(r["lon"] / G))].append(i)

    def dist(a, b):
        k = math.cos(math.radians(a[0]))
        return math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * k)
    near_s, near_n, far_s, far_n = defaultdict(float), defaultdict(int), 0.0, 0
    near_l = defaultdict(lambda: defaultdict(int))
    for p in bus_out:
        s, n = sum(p["s"]), sum(p["c"])
        if n < 5:
            continue
        hit = set()
        for q in p["g"][::3] + [p["g"][-1]]:
            gy, gx = round(q[0] / G), round(q[1] / G)
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    for i in grid.get((gy + dy, gx + dx), ()):
                        if i not in hit and dist(q, (act[i]["lat"], act[i]["lon"])) < 150:
                            hit.add(i)
        if not hit:
            far_s += s; far_n += n
        for i in hit:
            near_s[i] += s; near_n[i] += n
            for l in p["l"]:
                near_l[i][l] += n
    far = far_s / far_n if far_n else 0
    items = []
    for i, n in near_n.items():
        r = act[i]
        items.append({"t": r.get("title"), "ll": [r["lat"], r["lon"]], "end": r.get("end"), "o": r.get("oepnv"),
                      "loss": round(near_s[i] / n, 1), "n": n, "lines": [l for l, _ in sorted(near_l[i].items(), key=lambda x: -x[1])[:8]]})
    allnear = sum(near_n.values())
    return {"day": snap["day"], "source": snap["source"], "active": len(act), "far": round(far, 1),
            "near": round(sum(near_s.values()) / allnear, 1) if allnear else None, "items": items}


try:
    roadworks = roadworks_effect()
except Exception as e:
    print("Baustellen-Auswertung fehlgeschlagen:", e)
    roadworks = None

def trim(a):
    a = list(a)
    while a and not a[-1]:
        a.pop()
    return a


for x in traffic_out:
    x["j"], x["h"] = trim(x["j"]), trim(x["h"])
for x in bus_out:
    x["s"], x["c"] = trim(x["s"]), trim(x["c"])
for x in park_out:
    x["s"], x["c"] = trim(x["s"]), trim(x["c"])

first = weather[0][0].isoformat() if weather else None
last = weather[-1][0].isoformat() if weather else None
out = {
    "built": dt.datetime.now(TZ).isoformat(timespec="minutes"),
    "cells": [list(c) for c in CELLS],
    "range": [first, last],
    "traffic_last": traffic_last.isoformat() if traffic_last else None,
    "snaps": snaps, "netsize": netsize, "jamsum": jamsum, "jamshare": [round(a / n, 4) if n else None for a, n in zip(share_sum, share_n)], "jamshare_n": share_n, "bus": bus_tot,
    "traffic": traffic_out, "pairs": bus_out, "bike": bike,
    "lines": [{"l": l, "k": line_cat.get(l), "n": trim(line_n[l]), "d": trim(line_d[l]), "x": trim(line_late[l]), "v": trim(line_loss[l])} for l in line_n],
    "roadworks": roadworks,
    "parking": park_out, "parktot": [[round(a, 1), n] for a, n in park_tot], "ferien_years": FERIEN_YEARS, "holidays": sorted(HOL), "school": sorted(SCHOOL),
    "wxcount": {k: sum(1 for _, w in weather if wxclass(w) == k) for k in WX},
    "cellhours": [round(h, 2) for h in CELL_HOURS],
    "wxhours": {k: round(sum(h for c_, h in zip(CELLS, CELL_HOURS) if c_[0] == k), 1) for k in WX},
}
# erst in eine Zwischendatei, dann austauschen: die Seite liest nie eine halb geschriebene Datei
_p = os.path.join(DATA, "heatmap.json")
with open(_p + ".tmp", "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
os.replace(_p + ".tmp", _p)
# Kleiner Auszug für den Jetzt-Kasten der Live-Karte (statt der ganzen Auswertung, einige MB)
_nc = len(CELLS)
_sum = lambda key: [sum((l[key][i] if i < len(l[key]) else 0) or 0 for l in out["lines"]) for i in range(_nc)]
jetzt = {"built": out["built"], "cells": out["cells"], "late_n": _sum("n"), "late_x": _sum("x"),
         "jamshare": out["jamshare"], "jamshare_n": out["jamshare_n"], "holidays": out["holidays"], "school": out["school"],
         "traffic_last": out["traffic_last"]}
_p = os.path.join(DATA, "jetzt.json")
with open(_p + ".tmp", "w", encoding="utf-8") as f:
    json.dump(jetzt, f, ensure_ascii=False, separators=(",", ":"))
os.replace(_p + ".tmp", _p)

# Typische Verkehrslage je Tageszeit und Tagtyp (alle Wetter zusammen). Die Live-Karte zeigt sie, wenn die
# Stadt Hamburg gerade keine Live-Daten liefert. Nur Abschnitte, die zu einer Zeit mindestens 30 % dicht sind.
def _simpl(g, tol=6e-5):
    """Douglas-Peucker in Grad (6e-5 entspricht etwa 5 m), damit die Datei klein bleibt."""
    if len(g) < 3:
        return g
    keep = [False] * len(g)
    keep[0] = keep[-1] = True
    st = [(0, len(g) - 1)]
    k = math.cos(math.radians(g[0][0]))
    while st:
        i, j = st.pop()
        (y1, x1), (y2, x2) = g[i], g[j]
        dx, dy = (x2 - x1) * k, y2 - y1
        L2 = dx * dx + dy * dy
        best, bi = 0.0, None
        for m in range(i + 1, j):
            px, py = (g[m][1] - x1) * k, g[m][0] - y1
            t = max(0.0, min(1.0, (px * dx + py * dy) / L2)) if L2 else 0.0
            d = (px - t * dx) ** 2 + (py - t * dy) ** 2
            if d > best:
                best, bi = d, m
        if bi is not None and best > tol * tol:
            keep[bi] = True
            st += [(i, bi), (bi, j)]
    return [p_ for p_, k_ in zip(g, keep) if k_]


_tc = [(t_, d_) for t_ in TB for d_ in DT]
_tsn = [sum(snaps[CI[(w_, t_, d_)]] for w_ in WX) for t_, d_ in _tc]
_typ = []
for x in traffic_out:
    j_ = [sum((x["j"][CI[(w_, t_, d_)]] if CI[(w_, t_, d_)] < len(x["j"]) else 0) or 0 for w_ in WX) for t_, d_ in _tc]
    h_ = [sum((x["h"][CI[(w_, t_, d_)]] if CI[(w_, t_, d_)] < len(x["h"]) else 0) or 0 for w_ in WX) for t_, d_ in _tc]
    sj = [round(100 * a / n) if n >= 12 else None for a, n in zip(j_, _tsn)]
    if not any(v is not None and v >= 30 for v in sj):
        continue
    gg = [g_ for g_ in (x["g"] if x["g"] and isinstance(x["g"][0][0], list) else [x["g"]])]
    _typ.append({"g": [[[round(p_[0], 5), round(p_[1], 5)] for p_ in _simpl(g_)] for g_ in gg], "j": sj,
                 "h": [round(100 * a / n) if n >= 12 else None for a, n in zip(h_, _tsn)]})
_p = os.path.join(DATA, "strasse-typisch.json")
with open(_p + ".tmp", "w", encoding="utf-8") as f:
    json.dump({"built": out["built"], "traffic_last": out["traffic_last"], "zellen": [list(c) for c in _tc], "snaps": _tsn,
               "holidays": out["holidays"], "school": out["school"], "abschnitte": _typ}, f, ensure_ascii=False, separators=(",", ":"))
os.replace(_p + ".tmp", _p)

print(f"heatmap.json: {sum(snaps)} Stau-Abfragen, {len(traffic_out)} Stau-Abschnitte, {len(bus_out)} Bus-Abschnitte, "
      f"{sum(n for _, n in bus_tot)} Bus-Messungen, {len(park_out)} Parkhäuser, Wetter: {out['wxcount']}, Rad: {'ja' if bike else 'nein'}")

# ---------- Wetterumschwung: eigene Datei, die Heatmap lädt sie erst, wenn jemand die Ansicht öffnet.
# Abschnitte und Straßen verweisen per Nummer auf die Einträge in heatmap.json (pairs bzw. traffic).
_t = lambda a: trim([round(x, 1) if isinstance(x, float) else x for x in a])
umschwung = {
    "built": out["built"], "phases": PH, "tb": TB, "dg": DG, "onsets": ONSETS, "hours": {k: round(v, 1) for k, v in P_HOURS.items()},
    "snaps": p_snaps, "jamshare": [round(a / n, 4) if n else None for a, n in zip(p_share, p_share_n)],
    "bus": p_bus,
    "lines": [{"l": l, "k": line_cat.get(l), "n": _t(p_line_n[l]), "x": _t(p_line_x[l])} for l in p_line_n if sum(p_line_n[l]) >= 20],
    "pairs": {i: [_t(p_pair_s[k]), _t(p_pair_c[k])] for i, k in enumerate(_pair_key) if sum(p_pair_c[k]) >= 10},
    "traffic": {i: _t(p_seg.get(x["id"], [])) for i, x in enumerate(traffic_out) if sum(p_seg.get(x["id"], [])) >= 3},
}
_p = os.path.join(DATA, "umschwung.json")
with open(_p + ".tmp", "w", encoding="utf-8") as f:
    json.dump(umschwung, f, ensure_ascii=False, separators=(",", ":"))
os.replace(_p + ".tmp", _p)
print(f"umschwung.json: {ONSETS['r']} Regenbeginne, {ONSETS['s']} Schneebeginne, Messungen je Phase:",
      {ph: sum(p_snaps[PCI[(ph, t_, g_)]] for t_ in TB for g_ in DG) for ph in PH})
