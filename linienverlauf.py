"""Linienverläufe für die Heatmaps der 39 Städte außerhalb Hamburgs.

Der eigene Server liefert je Stadt die Abschnitte von Halt zu Halt nur mit den beiden Haltestellen
(daten/heatmap/<stadt>.json), auf der Karte wären das gerade Striche. Dieses Skript fragt beim eigenen
MOTIS-Server, welchen Weg Busse und Bahnen zwischen den Halten fahren (map/trips, Fahrplan mit Linienverlauf),
und speichert je Stadt den Verlauf jedes Abschnitts:

  data/verlauf/<stadt>.json   {"stand", "n", "treffer", "v": {"Halt A|Halt B|Art": [[lat, lon, polyline], ...]},
                               "offen": {...}, "versucht": {...}}

lat/lon ist die erste Haltestelle (falls es dieselben Namen mehrmals gibt), polyline im Google-Format (5 Stellen).
Viele Züge (und manche Busse) haben im Fahrplan keinen Linienverlauf, MOTIS liefert dann eine gerade Linie von
Halt zu Halt. Solche Abschnitte ("offen") formt nachformen() über die Wegsuche des eigenen Servers nach:
Bahnen entlang der Gleise, Busse entlang der Straßen (OpenStreetMap). Ein solcher Verlauf trägt als viertes Feld "w".
Je Lauf werden nur wenige Städte geholt (die ältesten zuerst), jede etwa einmal am Tag. Ein Verlauf, der
einmal gefunden wurde, bleibt, auch wenn die Linie bei der nächsten Abfrage gerade nicht fährt.

  python linienverlauf.py              # bis zu 90 Sekunden, älteste Städte zuerst
  python linienverlauf.py stuttgart    # nur diese Stadt
"""
import datetime as dt, json, math, os, re, sys, time, urllib.error, urllib.parse, urllib.request
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "data", "verlauf")
HM = "https://motis.staucast.de/daten/heatmap/"
TR = "https://motis.staucast.de/api/v1/map/trips"
PLAN = "https://motis.staucast.de/api/v2/plan"
STOPS = "https://motis.staucast.de/api/v1/map/stops"
# Wegsuche auf OpenStreetMap je Art (dieselben Profile nutzt MOTIS für berechnete Linienverläufe)
PROFIL = {"Bus": "DEBUG_BUS_ROUTE", "Fähre": "DEBUG_FERRY_ROUTE", "Regionalzug": "DEBUG_RAILWAY_ROUTE",
          "S-Bahn": "DEBUG_RAILWAY_ROUTE", "U-Bahn": "DEBUG_RAILWAY_ROUTE", "Straßenbahn": "DEBUG_RAILWAY_ROUTE"}
NACH = 75            # Sekunden je Lauf für das Nachformen
NEU_VERSUCH = 7      # Tage, bis ein Abschnitt ohne gefundenen Weg wieder versucht wird
MIN_GERADE = 300     # kürzere gerade Abschnitte fallen auf der Karte nicht auf
WEG_VERSION = 4      # bei Änderungen an der Wegsuche erhöhen: alle Fehlversuche werden dann neu versucht
UA = {"User-Agent": "staucast-verlauf/1.0 (+https://staucast.de)"}
TZ = ZoneInfo("Europe/Berlin")
BUDGET = 90          # Sekunden je Lauf
ALT = 20 * 3600      # eine Stadt höchstens etwa einmal am Tag neu holen
# Zeitfenster (Ortszeit): an geraden Tagen Werktag, an ungeraden andere Uhrzeiten und ein Samstag.
# Gefundene Verläufe bleiben, so kommen nach und nach auch Linien dazu, die selten fahren.
FENSTER = [[(0, 7, 40), (0, 12, 30), (0, 16, 45), (0, 20, 30)],
           [(0, 6, 10), (0, 9, 30), (0, 14, 0), (0, 18, 15), (0, 22, 40), (5, 11, 0)]]
DAUER = 12           # Minuten je Fenster
ART = {"Bus": {"BUS", "COACH"}, "U-Bahn": {"SUBWAY", "METRO"}, "S-Bahn": {"SUBURBAN"}, "Straßenbahn": {"TRAM"},
       "Regionalzug": {"REGIONAL_RAIL", "REGIONAL_FAST_RAIL", "RAIL"}, "Fähre": {"FERRY"}}


def get(url, timeout=120):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
        return json.load(r)


def decode(s, prec=5):
    f = 10 ** prec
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
        out.append((lat / f, lng / f))
    return out


def encode(pts):
    out, pl, pg = [], 0, 0
    for la, lo in pts:
        a, b = round(la * 1e5), round(lo * 1e5)
        for v in (a - pl, b - pg):
            v = ~(v << 1) if v < 0 else v << 1
            while v >= 0x20:
                out.append(chr((0x20 | (v & 0x1f)) + 63))
                v >>= 5
            out.append(chr(v + 63))
        pl, pg = a, b
    return "".join(out)


def simpl(g, tol=3.5e-5):
    """Douglas-Peucker in Grad (3,5e-5 entspricht etwa 3 m)."""
    if len(g) < 3:
        return g
    keep = [False] * len(g)
    keep[0] = keep[-1] = True
    k = math.cos(math.radians(g[0][0]))
    st = [(0, len(g) - 1)]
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
    return [p for p, kk in zip(g, keep) if kk]


def m(a, b):
    """Abstand in Metern."""
    return math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * math.cos(math.radians(a[0])))


def laenge(g):
    return sum(m(g[i], g[i + 1]) for i in range(len(g) - 1))


def gerade(g, tol=30):
    """Nur von Halt zu Halt gezogen (kein echter Verlauf)? Kein Punkt weicht mehr als tol Meter von der Geraden ab,
    oder nur wenige Punkte, im Schnitt über 800 m auseinander (Fahrplan ohne echten Verlauf)."""
    if len(g) <= 2 or (len(g) - 1) * 800 < laenge(g):
        return True
    k = 111320 * math.cos(math.radians(g[0][0]))
    (y1, x1), (y2, x2) = g[0], g[-1]
    dx, dy = (x2 - x1) * k, (y2 - y1) * 111320
    L2 = dx * dx + dy * dy
    for la, lo in g[1:-1]:
        px, py = (lo - x1) * k, (la - y1) * 111320
        t = max(0.0, min(1.0, (px * dx + py * dy) / L2)) if L2 else 0.0
        if math.hypot(px - t * dx, py - t * dy) > tol:
            return False
    return True


def passt(g, art):
    """Nachgeformter Weg nicht viel länger als die Luftlinie? Sonst ist es wohl ein Umweg, den die Linie nicht fährt."""
    luft, L = m(g[0], g[-1]), laenge(g)
    if art == "Bus":
        return luft * 0.97 <= L <= 2.0 * luft + min(500, luft)
    return luft * 0.97 <= L <= 1.7 * luft + 800


def weg1(p0, p1, art):
    """Ein Weg von p0 nach p1 (ohne die beiden Punkte selbst), None wenn der Server keinen findet.
    Die Wegsuche auf Gleisen zählt 1 Sekunde je Meter: mit der Höchstzeit des Servers (meist 6 Stunden,
    der Server kürzt größere Werte) reicht sie etwa 21 km weit."""
    q = urllib.parse.urlencode({"fromPlace": f"{p0[0]},{p0[1]}", "toPlace": f"{p1[0]},{p1[1]}",
                                "directModes": PROFIL[art], "transitModes": "", "maxDirectTime": 60000})
    d = get(f"{PLAN}?{q}", 60)
    for it in d.get("direct") or []:
        g = []
        for leg in it.get("legs") or []:
            lg = leg.get("legGeometry") or {}
            if lg.get("points"):
                g += decode(lg["points"], lg.get("precision", 6))
        if len(g) >= 2 and m(g[0], p0) <= 500 and m(g[-1], p1) <= 500:
            return g
    return None


def bahnhoefe(p0, p1):
    """Bahnhöfe im Gebiet zwischen p0 und p1 (für lange Abschnitte, die in Etappen gesucht werden)."""
    pad = .03
    q = urllib.parse.urlencode({"min": f"{min(p0[0], p1[0]) - pad},{min(p0[1], p1[1]) - pad * 1.5}",
                                "max": f"{max(p0[0], p1[0]) + pad},{max(p0[1], p1[1]) + pad * 1.5}", "modes": "RAIL"})
    return [(x["lat"], x["lon"]) for x in get(f"{STOPS}?{q}", 60) if x.get("lat") is not None]


ETAPPE = 17000       # Meter Luftlinie je Etappe, damit die Wegsuche auf Gleisen sicher ankommt


def ueber_mitte(p0, p1, art, n=30):
    """Langer Abschnitt ohne Bahnhof dazwischen (z. B. Neubaustrecke): einen Gleispunkt nahe der Mitte suchen.
    Punkte auf der Mittelsenkrechten im Abstand von 250 m; die Wegsuche fängt nur Punkte bis 200 m neben einem Gleis.
    Jede Strecke von p0 nach p1 kreuzt die Mittelsenkrechte irgendwo."""
    k = 111320 * math.cos(math.radians(p0[0]))
    mx, my = (p0[1] + p1[1]) / 2 * k, (p0[0] + p1[0]) / 2 * 111320
    dx, dy = (p1[1] - p0[1]) * k, (p1[0] - p0[0]) * 111320
    L = math.hypot(dx, dy)
    nx, ny = -dy / L, dx / L
    anfragen = 0
    for off in sorted(range(-3000, 3001, 250), key=abs):
        if anfragen >= n:
            break
        x = ((my + ny * off) / 111320, (mx + nx * off) / k)
        try:
            anfragen += 1
            h1 = weg1(p0, x, art)
            if not h1 or m(h1[-1], x) > 250:
                continue
            anfragen += 1
            h2 = weg1(h1[-1], p1, art)
        except Exception:
            continue
        if h2 and passt([p0] + h1 + h2 + [p1], art):
            return h1 + h2
    return None


def rueckweg(d, key, p0, p1):
    """Gegenrichtung schon nachgeformt? Auf demselben Gleis umgedreht übernehmen."""
    a, b, art = key.split("|")
    for c in d.get("v", {}).get(f"{b}|{a}|{art}", []):
        if len(c) > 3:
            g = decode(c[2])
            if m(g[0], p1) < 300 and m(g[-1], p0) < 300:
                g = [tuple(p0)] + g[::-1] + [tuple(p1)]
                if passt(g, art):
                    return g
    return None


def weg(p0, p1, art):
    """Weg von Halt zu Halt über die Wegsuche des eigenen Servers, None wenn keiner passt.
    Lange Bahnabschnitte (Express-Züge ohne Halt dazwischen) werden über Bahnhöfe dazwischen in Etappen gesucht."""
    p0, p1 = tuple(p0), tuple(p1)
    luft = m(p0, p1)
    g = weg1(p0, p1, art) if art == "Bus" or luft <= ETAPPE * 1.15 else None
    if g is None and art != "Bus" and luft > ETAPPE:
        k = 111320 * math.cos(math.radians(p0[0]))
        dx, dy = (p1[1] - p0[1]) * k, (p1[0] - p0[0]) * 111320
        def t(s):  # Fortschritt von p0 (0) nach p1 (1)
            return ((s[1] - p0[1]) * k * dx + (s[0] - p0[0]) * 111320 * dy) / (dx * dx + dy * dy)
        try:
            st = [s for s in bahnhoefe(p0, p1) if m(p0, s) + m(s, p1) <= 1.25 * luft and 0.02 < t(s) < 0.98]
        except Exception:
            st = []
        g, cur, anfragen = [], p0, 0
        while g is not None:
            if m(cur, p1) <= ETAPPE:
                ziel = [p1]
            else:  # die Bahnhöfe, die am weitesten voran liegen und noch in einer Etappe erreichbar sind
                ziel = sorted((s for s in st if t(s) > t(cur) + 0.02 and m(cur, s) <= ETAPPE), key=t, reverse=True)[:3]
            for z in ziel:
                anfragen += 1
                h = weg1(cur, z, art) if anfragen <= 10 else None
                if h:
                    g += h
                    cur = z
                    break
            else:
                g = None
            if cur == p1:
                break
        if not g and luft <= 2.4 * ETAPPE:
            g = ueber_mitte(p0, p1, art)
    if not g:
        return None
    g = [p0] + g + [p1]
    return g if passt(g, art) else None


def staedte():
    t = open(os.path.join(HERE, "stadtwahl.js"), encoding="utf-8").read()
    return [s[1] for s in json.loads(re.search(r"const STAEDTE = (\[.*?\]);", t, re.S)[1]) if s[1] != "hamburg"]


def fenster():
    """Startzeiten in UTC: am nächsten Werktag (Mo-Fr, nicht heute), bei Tag 5 am nächsten Samstag."""
    heute = dt.datetime.now(TZ).date()
    out = []
    for tag, h, mi in FENSTER[heute.toordinal() % 2]:
        d = heute + dt.timedelta(days=1)
        while (d.weekday() >= 5) if tag == 0 else (d.weekday() != tag):
            d += dt.timedelta(days=1)
        out.append(dt.datetime(d.year, d.month, d.day, h, mi, tzinfo=TZ).astimezone(dt.timezone.utc))
    return out


def fahrten(box, t0, tiefe=0):
    """map/trips; ist das Gebiet für den Server zu groß (HTTP 422), in vier Teile teilen."""
    q = urllib.parse.urlencode({"zoom": 16, "min": f"{box[0]},{box[1]}", "max": f"{box[2]},{box[3]}",
                                "startTime": t0.strftime("%Y-%m-%dT%H:%M:%SZ"),
                                "endTime": (t0 + dt.timedelta(minutes=DAUER)).strftime("%Y-%m-%dT%H:%M:%SZ")})
    try:
        return get(f"{TR}?{q}")
    except urllib.error.HTTPError as x:
        if x.code != 422 or tiefe >= 2:
            raise
    mla, mlo = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    out = []
    for b in ((box[0], box[1], mla, mlo), (box[0], mlo, mla, box[3]), (mla, box[1], box[2], mlo), (mla, mlo, box[2], box[3])):
        out += fahrten(b, t0, tiefe + 1)
    return out


def stadt(slug):
    try:
        hm = get(HM + slug + ".json", 60)
    except urllib.error.HTTPError as x:  # Stadt wird (noch) nicht gemessen: morgen wieder nachsehen
        print(slug, "keine Heatmap:", x)
        return {"stand": dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes"), "n": 0, "treffer": 0, "v": {}}
    except Exception as x:
        print(slug, "keine Heatmap:", x)
        return None
    ab = [x for i, x in enumerate(hm.get("abschnitte") or []) if len(x.get("g") or []) >= 2 and (x.get("m", 0) >= 10 or i < 20)]
    if not ab:
        print(slug, "noch keine Abschnitte")
        return {"stand": dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes"), "n": 0, "treffer": 0, "v": {}}
    la = [p[0] for x in ab for p in (x["g"][0], x["g"][-1])]
    lo = [p[1] for x in ab for p in (x["g"][0], x["g"][-1])]
    box = (min(la) - .01, min(lo) - .015, max(la) + .01, max(lo) + .015)
    # alle Fahrten-Abschnitte zwischen zwei Halten, je Namenspaar
    kand = {}
    for t0 in fenster():
        try:
            segs = fahrten(box, t0)
        except Exception as x:
            print(slug, "Fahrten nicht geladen:", x)
            continue
        for s in segs:
            fr, to, pl = s.get("from") or {}, s.get("to") or {}, s.get("polyline")
            if not pl or not fr.get("name") or not to.get("name"):
                continue
            kand.setdefault((fr["name"], to["name"]), {})[pl] = (s.get("mode"), (fr.get("lat"), fr.get("lon")), (to.get("lat"), to.get("lon")))
    try:
        altd = json.load(open(os.path.join(OUT, slug + ".json"), encoding="utf-8"))
    except Exception:
        altd = {}
    alt = altd.get("v", {})
    v, treffer, offen = {}, 0, {}
    def nachgeformt(key, p0):
        return next((c for c in alt.get(key, []) if len(c) > 3 and m(p0, (c[0], c[1])) < 30
                     and passt(decode(c[2]), key.rsplit("|", 1)[1])), None)
    def merke(key, p0, p1, art):
        if art in PROFIL and m(p0, p1) >= MIN_GERADE:
            offen.setdefault(key, []).append([round(p0[0], 5), round(p0[1], 5), round(p1[0], 5), round(p1[1], 5)])
    for x in ab:
        a, b, art = x.get("a"), x.get("b"), x.get("art") or ""
        p0, p1 = x["g"][0], x["g"][-1]
        key = f"{a}|{b}|{art}"
        best = None
        for pl, (mode, f0, f1) in (kand.get((a, b)) or {}).items():
            if None in f0 or None in f1:
                continue
            d0, d1 = m(p0, f0), m(p1, f1)
            if d0 > 300 or d1 > 300:
                continue
            g = decode(pl)
            if len(g) < 2:
                continue
            luft = m(g[0], g[-1])
            if laenge(g) > 4 * luft + 600:  # Umweg, der nicht zu diesem Abschnitt passt
                continue
            score = d0 + d1 + (0 if mode in ART.get(art, ()) else 400)
            if best is None or score < best[0]:
                best = (score, g)
        if best and gerade(best[1]):  # nur die gerade Linie aus dem Fahrplan: nachgeformten Verlauf behalten
            c = nachgeformt(key, p0)
            if c:
                v.setdefault(key, []).append(c)
                treffer += 1
                continue
            merke(key, p0, p1, art)
        if best:
            treffer += 1
            e = [round(p0[0], 5), round(p0[1], 5), encode(simpl(best[1]))]
            liste = v.setdefault(key, [])
            if not any(m(p0, (c[0], c[1])) < 30 for c in liste):
                liste.append(e)
        else:  # früher gefundenen Verlauf behalten
            for c in alt.get(key, []):
                if m(p0, (c[0], c[1])) < 30:
                    liste = v.setdefault(key, [])
                    if c not in liste:
                        liste.append(c)
                    treffer += 1
                    if len(c) <= 3 and gerade(decode(c[2])):
                        merke(key, p0, p1, art)
                    break
            else:
                merke(key, p0, p1, art)
    print(f"{slug}: {treffer} von {len(ab)} Abschnitten mit Verlauf, {sum(len(x) for x in kand.values())} Fahrten-Abschnitte geladen, "
          f"{len(offen)} gerade zum Nachformen")
    return {"stand": dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes"), "n": len(ab), "treffer": treffer, "v": v,
            "offen": offen, "wegversion": WEG_VERSION,
            "versucht": {k: t for k, t in (altd.get("versucht") or {}).items()
                         if k in offen and altd.get("wegversion") == WEG_VERSION}}


def nachformen(budget=NACH):
    """Gerade Abschnitte aller Städte nachformen, bis das Zeitbudget aufgebraucht ist."""
    from concurrent.futures import ThreadPoolExecutor
    t0, heute = time.time(), dt.date.today()
    gesamt = ok = fehler = 0
    def zuletzt(s):  # reihum: die Stadt, die am längsten nicht dran war, zuerst
        try:
            return json.load(open(os.path.join(OUT, s + ".json"), encoding="utf-8")).get("nf", "")
        except Exception:
            return "~"
    for s in sorted(staedte(), key=zuletzt):
        if time.time() - t0 > budget:
            break
        p = os.path.join(OUT, s + ".json")
        try:
            d = json.load(open(p, encoding="utf-8"))
        except Exception:
            continue
        if d.get("wegversion") != WEG_VERSION:
            d["versucht"], d["wegversion"] = {}, WEG_VERSION
        vers = d.setdefault("versucht", {})
        def faellig(k):
            try:
                return (heute - dt.date.fromisoformat(vers[k])).days >= NEU_VERSUCH
            except Exception:
                return True
        # die längsten zuerst: lange gerade Striche fallen am meisten auf
        todo = sorted(((k, q) for k, qs in (d.get("offen") or {}).items() if faellig(k) for q in qs),
                      key=lambda kq: -m((kq[1][0], kq[1][1]), (kq[1][2], kq[1][3])))
        if not todo:
            continue
        d["nf"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
        fertig, n = set(), 0
        def uebernimm(k, q, g):
            nonlocal ok, n
            ok += 1
            n += 1
            e = [q[0], q[1], encode(simpl(g)), "w"]
            liste = [c for c in d["v"].get(k, []) if m((q[0], q[1]), (c[0], c[1])) >= 30]
            if k not in d["v"]:
                d["treffer"] = d.get("treffer", 0) + 1
            d["v"][k] = liste + [e]
            fertig.add((k, tuple(q)))
        def eins(kq):
            k, q = kq
            if time.time() - t0 > budget:
                return kq, "zeit"
            try:
                return kq, weg((q[0], q[1]), (q[2], q[3]), k.rsplit("|", 1)[1])
            except urllib.error.HTTPError as x:
                return kq, RuntimeError(f"HTTP {x.code} {x.read()[:200]!r}")
            except Exception as x:
                return kq, x
        with ThreadPoolExecutor(3) as ex:
            for (k, q), g in ex.map(eins, todo):
                if g == "zeit":
                    continue
                gesamt += 1
                if isinstance(g, Exception):  # beim nächsten Lauf wieder versuchen
                    fehler += 1
                    if fehler <= 3:
                        print(s, k, "Wegsuche:", g)
                    continue
                vers[k] = heute.isoformat()
                if g is not None:
                    uebernimm(k, q, g)
        # Bahnen ohne gefundenen Weg: ist die Gegenrichtung nachgeformt, dasselbe Gleis umgedreht
        # (nicht bei Bussen, die fahren in Gegenrichtung oft andere Straßen)
        for k, qs in (d.get("offen") or {}).items():
            for q in qs:
                if not k.endswith("|Bus") and (k, tuple(q)) not in fertig:
                    g = rueckweg(d, k, (q[0], q[1]), (q[2], q[3]))
                    if g:
                        uebernimm(k, q, g)
        for k in list(d.get("offen") or {}):
            d["offen"][k] = [q for q in d["offen"][k] if (k, tuple(q)) not in fertig]
            if not d["offen"][k]:
                del d["offen"][k]
                vers.pop(k, None)
        with open(p + ".tmp", "w", encoding="utf-8") as f:
            json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
        os.replace(p + ".tmp", p)
        print(f"{s}: {n} gerade Abschnitte nachgeformt, {sum(len(x) for x in d.get('offen', {}).values())} noch offen")
    print(f"Nachformen: {ok} von {gesamt} Abschnitten in {round(time.time() - t0)} s, {fehler} Fehler")


def main():
    os.makedirs(OUT, exist_ok=True)
    nur = [a for a in sys.argv[1:] if not a.startswith("--")]
    alle = staedte()
    def stand(s):
        try:
            d = json.load(open(os.path.join(OUT, s + ".json"), encoding="utf-8"))
            if d.get("wegversion") != WEG_VERSION and d.get("n"):  # mit älterer Wegsuche geholt: gleich neu holen
                return 0
            return dt.datetime.fromisoformat(d["stand"]).timestamp()
        except Exception:
            return 0
    todo = nur or [s for s in sorted(alle, key=stand) if time.time() - stand(s) > ALT]
    t0 = time.time()
    for s in todo:
        if not nur and time.time() - t0 > BUDGET:
            break
        d = stadt(s)
        if d is None:
            continue
        p = os.path.join(OUT, s + ".json")
        with open(p + ".tmp", "w", encoding="utf-8") as f:
            json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
        os.replace(p + ".tmp", p)
    if not todo:
        print("Linienverläufe: alle Städte aktuell")
    if not nur or "--nachformen" in sys.argv:
        nachformen()


if __name__ == "__main__":
    main()
