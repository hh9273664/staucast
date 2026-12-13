"""Bahn und Wetter in ganz Deutschland: Verspätungen und Ausfälle aller DB-Halte, verbunden mit dem Wetter vor Ort.

  python bahn.py              # bis zu 2 noch fehlende Monate auswerten, dann data/bahn.json bauen
  python bahn.py --monate 6   # bis zu 6 Monate auf einmal (Erstbefüllung)
  python bahn.py --nur-json   # nur data/bahn.json aus den vorhandenen Monaten bauen
  python bahn.py --offen      # gibt es neue Monate? (Exit 0 ja, 1 nein)

Quellen (alle auch kommerziell nutzbar, Namensnennung):
  Zugdaten  Deutsche Bahn, Timetables-API, als Monatsarchiv von piebro/deutsche-bahn-data (CC BY 4.0)
  Wetter    Deutscher Wetterdienst über Bright Sky, stündlich (CC BY 4.0)
  Bahnhöfe  Wikidata, Lage und EVA-Nummer (CC0)

Je Halt zählt eine Ankunft oder Abfahrt einmal. Verspätet heißt wie bei der DB: ab 6 Minuten.
Jeder Bahnhof bekommt das Wetter des nächstgelegenen von rund 40 Orten, Stunde für Stunde.
Schreibt nach ./data/bahn/ (monat-JJJJ-MM.json.gz, wetter2-JJJJ-MM.json, bahnhoefe.json) und ./data/bahn.json.
"""
import gzip, json, math, os, sys, tempfile, time, urllib.parse, urllib.request, datetime as dt
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
DIR = os.path.join(HERE, "data", "bahn")
os.makedirs(DIR, exist_ok=True)
UA = {"User-Agent": "staucast/1.0 (+https://staucast.de)"}
HF = "https://huggingface.co/datasets/piebro/deutsche-bahn-data/resolve/main/monthly_processed_data/data-{}.parquet"
HF_LIST = "https://huggingface.co/api/datasets/piebro/deutsche-bahn-data/tree/main/monthly_processed_data"
BX = "https://api.brightsky.dev/weather"
WD = "https://query.wikidata.org/sparql"

# Wetter-Orte: jeder Bahnhof liegt höchstens etwa 80 km vom nächsten entfernt
ORTE = {
    "Flensburg": (54.78, 9.44), "Kiel": (54.32, 10.13), "Hamburg": (53.55, 10.0), "Schwerin": (53.63, 11.41),
    "Rostock": (54.09, 12.1), "Greifswald": (54.09, 13.38), "Bremen": (53.08, 8.8), "Oldenburg": (53.14, 8.21),
    "Osnabrück": (52.28, 8.05), "Hannover": (52.37, 9.74), "Magdeburg": (52.13, 11.63), "Berlin": (52.52, 13.4),
    "Cottbus": (51.76, 14.33), "Münster": (51.96, 7.63), "Dortmund": (51.51, 7.47), "Düsseldorf": (51.23, 6.78),
    "Köln": (50.94, 6.96), "Kassel": (51.31, 9.48), "Göttingen": (51.54, 9.93), "Halle (Saale)": (51.48, 11.97),
    "Leipzig": (51.34, 12.37), "Dresden": (51.05, 13.74), "Erfurt": (50.98, 11.03), "Koblenz": (50.36, 7.59),
    "Frankfurt": (50.11, 8.68), "Fulda": (50.55, 9.68), "Würzburg": (49.79, 9.95), "Nürnberg": (49.45, 11.08),
    "Regensburg": (49.01, 12.1), "Saarbrücken": (49.24, 6.99), "Mannheim": (49.49, 8.47), "Stuttgart": (48.78, 9.18),
    "Ulm": (48.4, 9.99), "Augsburg": (48.37, 10.9), "München": (48.14, 11.58), "Freiburg": (47.99, 7.85),
    "Kempten": (47.73, 10.31), "Passau": (48.57, 13.43), "Hof": (50.31, 11.92), "Trier": (49.75, 6.64),
}
ORT_NAMES = list(ORTE)
LATE = 6     # min, wie bei der DB
STURM = 62   # km/h Böen, ab Windstärke 8
HITZE = 28   # °C
# Wetterklassen als ein Buchstabe: t trocken, n Regen, s Schnee/Glätte, w Sturm, h Hitze, - unbekannt
WX = {"t": "trocken", "n": "nass", "s": "schnee", "w": "sturm", "h": "hitze"}
FERN = {"ICE", "IC", "EC", "ECE", "EN", "NJ", "RJ", "RJX", "TGV", "FLX", "EST", "D", "ES", "WB", "IR"}
OHNE = {"Bus", "BUS", "SEV", "STR", "U", "Tram"}  # Ersatzbusse, Straßen- und U-Bahnen zählen nicht


def get(url, timeout=120, tries=4):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
                return r.read()
        except Exception as e:
            if i == tries - 1:
                raise
            print("  nochmal:", e)
            time.sleep(5 * (i + 1))


def jload(name, default=None):
    p = os.path.join(DIR, name)
    if not os.path.exists(p):
        return default
    with (gzip.open(p, "rt", encoding="utf-8") if p.endswith(".gz") else open(p, encoding="utf-8")) as f:
        return json.load(f)


def jsave(name, obj):
    p = os.path.join(DIR, name)
    with (gzip.open(p + ".tmp", "wt", encoding="utf-8") if p.endswith(".gz") else open(p + ".tmp", "w", encoding="utf-8")) as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(p + ".tmp", p)


def nearest(lat, lon):
    k = math.cos(math.radians(lat))
    return min(range(len(ORT_NAMES)), key=lambda i: (ORTE[ORT_NAMES[i]][0] - lat) ** 2 + ((ORTE[ORT_NAMES[i]][1] - lon) * k) ** 2)


# ---------------------------------------------------------------- Bahnhöfe (Wikidata, CC0)
def bahnhoefe():
    b = jload("bahnhoefe.json")
    if b and b.get("stand", "") >= (dt.date.today() - dt.timedelta(days=30)).isoformat():
        return b["h"]
    q = ("SELECT ?ibnr ?coord ?itemLabel WHERE { ?item wdt:P954 ?ibnr; wdt:P625 ?coord. "
         "SERVICE wikibase:label { bd:serviceParam wikibase:language \"de\". } }")
    src = os.environ.get("BAHN_WIKIDATA_DATEI")  # zum Testen: vorher geladene Antwort
    raw = open(src, "rb").read() if src else get(f"{WD}?format=json&query={urllib.parse.quote(q)}", 180)
    rows = json.loads(raw)["results"]["bindings"]
    h = {}
    for r in rows:
        try:
            lon, lat = map(float, r["coord"]["value"].replace("Point(", "").rstrip(")").split())
        except ValueError:
            continue
        eva = r["ibnr"]["value"].lstrip("0")
        if 47 <= lat <= 55.2 and 5.5 <= lon <= 15.5:
            h.setdefault(eva, [r["itemLabel"]["value"], round(lat, 4), round(lon, 4)])
    jsave("bahnhoefe.json", {"stand": dt.date.today().isoformat(), "h": h})
    print(f"Bahnhöfe: {len(h)} mit Lage")
    return h


# ---------------------------------------------------------------- Wetter je Ort und Stunde (DWD über Bright Sky)
def wxchar(w):
    cond, pr, temp, gust = w.get("condition"), w.get("precipitation"), w.get("temperature"), w.get("wind_gust_speed")
    if cond is None and pr is None and temp is None:
        return "-"
    if gust is not None and gust >= STURM:
        return "w"
    wet = (pr or 0) >= 0.1 or cond in ("rain", "sleet", "snow", "hail", "thunderstorm")
    if cond in ("snow", "sleet") or (wet and temp is not None and temp <= 1):
        return "s"
    if wet:
        return "n"
    if temp is not None and temp >= HITZE:
        return "h"
    return "t"


def wetter(ym):
    """Je Ort eine Zeichenkette: ein Buchstabe je Stunde des Monats (Ortszeit), ab dem 1. um 0 Uhr."""
    name = f"wetter2-{ym}.json"  # 2: Stundenwerte richtig zugeordnet (vorher eine Stunde zu spät)
    have = jload(name)
    if have:
        return have
    y, m = map(int, ym.split("-"))
    a = dt.date(y, m, 1)
    b = dt.date(y + (m == 12), m % 12 + 1, 1)
    hours = (b - a).days * 24 + 2  # Zeitumstellung: eine Stunde Reserve
    out = {}
    for n in ORT_NAMES:
        lat, lon = ORTE[n]
        d = json.loads(get(f"{BX}?lat={lat}&lon={lon}&date={a}&last_date={b}&tz=Europe/Berlin", 120))
        s = ["-"] * hours
        start = dt.datetime(y, m, 1)
        for w in d.get("weather", []):
            t = dt.datetime.fromisoformat(w["timestamp"]).replace(tzinfo=None)
            # Bright Sky: Niederschlag und Böen eines Stundenwerts gelten für die Stunde davor
            i = int((t - start).total_seconds() // 3600) - 1
            if 0 <= i < hours and s[i] == "-":
                s[i] = wxchar(w)
        out[n] = "".join(s)
    jsave(name, out)
    return out


# ---------------------------------------------------------------- ein Monat Zugdaten
def art(tt):
    if tt in FERN:
        return "F"
    if tt == "S":
        return "S"
    if tt in OHNE:
        return None
    return "R"


def tb(h):
    return "frueh" if 6 <= h < 9 else "tag" if 9 <= h < 15 else "abend" if 15 <= h < 19 else "nacht"


def monat(ym, halte):
    import numpy as np
    import pandas as pd
    import pyarrow.parquet as pq
    wx = wetter(ym)
    tmp = os.path.join(tempfile.gettempdir(), f"db-{ym}.parquet")
    if not os.path.exists(tmp):
        print(f"  lade {ym} …", flush=True)
        t0 = time.time()
        with urllib.request.urlopen(urllib.request.Request(HF.format(ym), headers=UA), timeout=900) as r, open(tmp + ".part", "wb") as f:
            while True:
                chunk = r.read(1 << 20)
                if not chunk:
                    break
                f.write(chunk)
        os.replace(tmp + ".part", tmp)
        print(f"  {os.path.getsize(tmp) / 1e6:.0f} MB in {time.time() - t0:.0f} s", flush=True)
    df = pq.read_table(tmp, columns=["eva", "station_name", "train_type", "delay_in_min", "time", "arrival_is_canceled", "departure_is_canceled"],
                       read_dictionary=["eva", "station_name", "train_type"]).to_pandas()
    n0 = len(df)
    # Art der Bahn
    cats = df["train_type"].cat.categories
    amap = np.array([{"F": 0, "R": 1, "S": 2}.get(art(c), -1) for c in cats] + [-1])
    a = amap[df["train_type"].cat.codes.to_numpy()]
    # Bahnhof -> Wetter-Ort
    evas = df["eva"].cat.categories
    ev_ort = np.array([nearest(halte[e.lstrip("0")][1], halte[e.lstrip("0")][2]) if e.lstrip("0") in halte else -1 for e in evas] + [-1])
    eci = df["eva"].cat.codes.to_numpy()
    o = ev_ort[eci]
    # Stunde im Monat (Ortszeit) -> Wetterbuchstabe des Orts
    y, m = map(int, ym.split("-"))
    t = df["time"].to_numpy()
    hidx = ((t - np.datetime64(f"{y:04d}-{m:02d}-01T00:00")) // np.timedelta64(1, "h")).astype(np.int64)
    letters = "tnswh-"
    grid = np.full((len(ORT_NAMES), max(len(s) for s in wx.values()) + 1), 5, dtype=np.int8)
    for i, n in enumerate(ORT_NAMES):
        s = wx.get(n, "")
        grid[i, :len(s)] = [letters.index(c) for c in s]
    ok = (a >= 0) & (o >= 0) & (hidx >= 0) & (hidx < grid.shape[1] - 1)
    w = np.full(len(df), 5, dtype=np.int8)
    w[ok] = grid[o[ok], hidx[ok]]
    ok &= w < 5
    d = df["delay_in_min"].to_numpy()
    canc = (df["arrival_is_canceled"].to_numpy() | df["departure_is_canceled"].to_numpy())
    late = (~canc) & (d >= LATE)
    dpos = np.where(canc, 0, np.clip(d, 0, 600))
    hour = pd.DatetimeIndex(t).hour.to_numpy()
    wd = pd.DatetimeIndex(t).weekday.to_numpy()
    day = pd.DatetimeIndex(t).day.to_numpy()
    sel = lambda x: x[ok]
    g = pd.DataFrame({"e": sel(eci), "a": sel(a), "w": sel(w), "l": sel(late), "c": sel(canc), "d": sel(dpos),
                      "z": np.array([tb(h) for h in range(24)])[sel(hour)], "we": sel(wd) >= 5, "o": sel(o), "day": sel(day)})
    agg = lambda by: g.groupby(by, observed=True).agg(n=("l", "size"), l=("l", "sum"), c=("c", "sum"), d=("d", "sum")).reset_index()
    nm = df[["eva", "station_name"]].drop_duplicates("eva")
    out = {"namen": {str(e).lstrip("0"): str(s) for e, s in zip(nm["eva"], nm["station_name"]) if s is not None}}
    out |= {"monat": ym, "zeilen": n0, "gezaehlt": int(ok.sum()), "ohne_ort": int(((a >= 0) & (o < 0)).sum())}
    s = agg(["e", "a", "w"])
    out["bahnhof"] = [[evas[r.e].lstrip("0"), "FRS"[r.a], letters[r.w], int(r.n), int(r.l), int(r.c), int(r.d)] for r in s.itertuples()]
    s = agg(["a", "w", "we", "z"])
    out["zeit"] = [["FRS"[r.a], letters[r.w], "wochenende" if r.we else "werktag", r.z, int(r.n), int(r.l), int(r.c), int(r.d)] for r in s.itertuples()]
    s = agg(["o", "a", "w"])
    out["ort"] = [[ORT_NAMES[r.o], "FRS"[r.a], letters[r.w], int(r.n), int(r.l), int(r.c), int(r.d)] for r in s.itertuples()]
    s = agg(["day", "a"])
    out["tag"] = [[f"{ym}-{int(r.day):02d}", "FRS"[r.a], int(r.n), int(r.l), int(r.c), int(r.d)] for r in s.itertuples()]
    # Wetter des Tages in ganz Deutschland: Anteil der Ort-Stunden je Klasse (6 bis 22 Uhr)
    tw = {}
    for dd in range(1, (len(next(iter(wx.values()))) - 2) // 24 + 1):
        cnt = defaultdict(int)
        for s_ in wx.values():
            for c in s_[(dd - 1) * 24 + 6:(dd - 1) * 24 + 22]:
                cnt[c] += 1
        tot = sum(v for k, v in cnt.items() if k != "-") or 1
        tw[f"{ym}-{dd:02d}"] = {k: round(v / tot, 3) for k, v in cnt.items() if k != "-" and v}
    out["tagwetter"] = tw
    jsave(f"monat-{ym}.json.gz", out)
    os.remove(tmp)
    print(f"  {ym}: {out['gezaehlt']:,} von {n0:,} Halten gezählt, {out['ohne_ort']:,} ohne Bahnhofslage", flush=True)


def verfuegbar():
    d = json.loads(get(HF_LIST, 60))
    return sorted(x["path"].split("data-")[1][:7] for x in d if x["path"].endswith(".parquet"))


# ---------------------------------------------------------------- Zusammenfassen für die Seite
def json_bauen(halte):
    months = sorted(f[6:13] for f in os.listdir(DIR) if f.startswith("monat-") and f.endswith(".json.gz"))
    if not months:
        print("noch keine Monate ausgewertet")
        return
    add = lambda a, n, l, c, d: (a.__setitem__(0, a[0] + n), a.__setitem__(1, a[1] + l), a.__setitem__(2, a[2] + c), a.__setitem__(3, a[3] + d))
    z = lambda: [0, 0, 0, 0]
    gesamt, zeit, orte, bh, tage, namen = {}, {}, {}, {}, [], {}
    for ym in months:
        mo = jload(f"monat-{ym}.json.gz")
        namen.update(mo.get("namen", {}))  # Name wie bei der DB, der neueste gilt
        for e, a, w, n, l, c, d in mo["bahnhof"]:
            for k in (w, "alle"):
                add(bh.setdefault(e, {}).setdefault(a, {}).setdefault(k, z()), n, l, c, d)
        for a, w, we, zb, n, l, c, d in mo["zeit"]:
            for k in (w, "alle"):
                add(gesamt.setdefault(a, {}).setdefault(k, z()), n, l, c, d)
                add(zeit.setdefault(a, {}).setdefault(f"{we}-{zb}", {}).setdefault(k, z()), n, l, c, d)
        for o, a, w, n, l, c, d in mo["ort"]:
            for k in (w, "alle"):
                add(orte.setdefault(o, {}).setdefault(a, {}).setdefault(k, z()), n, l, c, d)
        byday = defaultdict(dict)
        for day, a, n, l, c, d in mo["tag"]:
            byday[day][a] = [n, l, c, d]
        for day in sorted(byday):
            tage.append([day, byday[day], mo["tagwetter"].get(day, {})])
    stations = []
    for e, v in bh.items():
        if e not in halte:
            continue
        tot = sum(x["alle"][0] for x in v.values())
        if tot < 1500:  # zu wenige Halte für belastbare Anteile
            continue
        stations.append([namen.get(e) or halte[e][0], halte[e][1], halte[e][2], {a: {k: x[:3] for k, x in s.items()} for a, s in v.items()}])
    out = {
        "stand": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "monate": months,
        "spaet_ab": LATE, "sturm_ab": STURM, "hitze_ab": HITZE, "wx": WX,
        "gesamt": gesamt, "zeit": zeit,
        "orte": {o: {"ll": ORTE[o], "s": s} for o, s in orte.items()},
        "bahnhoefe": stations, "tage": tage,
    }
    with open(os.path.join(HERE, "data", "bahn.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"bahn.json: {len(months)} Monate ({months[0]} bis {months[-1]}), {len(stations)} Bahnhöfe")


def offen(n):
    fertig = {f[6:13] for f in os.listdir(DIR) if f.startswith("monat-")}
    return [m for m in reversed(verfuegbar()) if m not in fertig][:n]  # neueste zuerst


if __name__ == "__main__":
    if "--offen" in sys.argv:  # für GitHub: Exit 0, wenn es neue Monate gibt (dann pandas und pyarrow installieren)
        o = offen(99)
        print("offen:", ", ".join(o) or "nichts")
        sys.exit(0 if o else 1)
    halte = bahnhoefe()
    if "--nur-json" not in sys.argv:
        if "--monat" in sys.argv:
            todo = [sys.argv[sys.argv.index("--monat") + 1]]
        else:
            todo = offen(int(sys.argv[sys.argv.index("--monate") + 1]) if "--monate" in sys.argv else 2)
        for ym in todo:
            monat(ym, halte)
    json_bauen(halte)
