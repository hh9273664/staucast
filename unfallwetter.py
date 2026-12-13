"""Unfälle und Wetter: Wie viel gefährlicher ist es auf nassen oder glatten Straßen?

  python unfallwetter.py        # lädt Fehlendes, schreibt unfall-wetter.json (wird mit eingecheckt)

Quellen:
  * Unfallatlas der Statistischen Ämter des Bundes und der Länder (dl-de/by-2-0): alle Unfälle mit Verletzten
    seit 2016, mit Straßenzustand (0 trocken, 1 nass/feucht, 2 winterglatt), Jahr, Monat, Stunde, Schwere.
  * Bright Sky (Deutscher Wetterdienst, CC BY 4.0): stündliches Wetter je Stadt für dieselben Jahre.

Je Stadt (Umkreis etwa 12 km um den Hauptbahnhof): Unfälle nach Straßenzustand, wie die Polizei ihn eingetragen hat,
Schwere und Monate. Dazu, nur beschreibend, wie viele Stunden im Jahr es dort nass oder glatt war (Schätzung):
  nass  = Niederschlag in dieser oder den 2 Stunden davor, über 1 °C
  glatt = Schnee/Schneeregen, oder Niederschlag in den letzten 6 Stunden bei höchstens 1 °C
  sonst trocken.
Jahre, in denen ein Land noch nicht im Unfallatlas ist (keine Unfälle in der Stadt), fallen für die Stadt weg.
Zwischenstände liegen in data/uw-cache/ (nicht eingecheckt).
"""
import csv, io, json, os, sys, time, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, "data", "uw-cache")
OUT = os.path.join(HERE, "unfall-wetter.json")
BASE = "https://www.opengeodata.nrw.de/produkte/transport_verkehr/unfallatlas/"
UA = {"User-Agent": "staucast/1.0 (+https://staucast.de; non-commercial)"}
BOX = (0.11, 0.18)  # etwa 12 km
os.makedirs(CACHE, exist_ok=True)
sys.path.insert(0, HERE)
from stadt import slug  # noqa: E402

STAEDTE = {slug(n): (n, tuple(v["ll"])) for n, v in json.load(open(os.path.join(HERE, "stadt-bahnhoefe.json"), encoding="utf-8")).items()}
ALT = {
    "land": ["ULAND"], "jahr": ["UJAHR"], "monat": ["UMONAT"], "stunde": ["USTUNDE"], "kat": ["UKATEGORIE"],
    "strasse": ["IstStrassenzustand", "STRZUSTAND", "IstStrasse", "USTRZUSTAND"], "x": ["XGCSWGS84"], "y": ["YGCSWGS84"],
}


def get(url, timeout=300, tries=3):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
                return r.read()
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(5 * (i + 1))


def num(s):
    return float(str(s).replace(",", "."))


def leer():
    return [0, 0, 0]


def unfall_jahr(year, files):
    """Zählt je Stadt und für Deutschland: Unfälle nach Straßenzustand, schwere/tödliche, je Monat."""
    cf = os.path.join(CACHE, f"unfall-{year}.json")
    if os.path.exists(cf):
        return json.load(open(cf, encoding="utf-8"))
    pick = next((n for n in files if "csv" in n.lower()), None)
    z = zipfile.ZipFile(io.BytesIO(get(BASE + pick)))
    name = next(n for n in z.namelist() if n.lower().endswith((".csv", ".txt")) and "schema" not in n.lower())
    rd = csv.reader(io.StringIO(z.read(name).decode("utf-8-sig", "replace")), delimiter=";")
    head = [h.strip() for h in next(rd)]
    col = {k: next((head.index(n) for n in names if n in head), None) for k, names in ALT.items()}
    de = {"n": leer(), "schwer": leer(), "tot": leer(), "laender": []}
    laender = set()
    st = {}
    for r in rd:
        try:
            s = int(r[col["strasse"]])
            if s not in (0, 1, 2):
                continue
            kat = int(r[col["kat"]])
            laender.add(int(r[col["land"]]))
            de["n"][s] += 1
            if kat <= 2:
                de["schwer"][s] += 1
            if kat == 1:
                de["tot"][s] += 1
            lat, lon = num(r[col["y"]]), num(r[col["x"]])
            for k, (_, (la, lo)) in STAEDTE.items():
                if abs(lat - la) < BOX[0] and abs(lon - lo) < BOX[1]:
                    c = st.setdefault(k, {"n": leer(), "schwer": leer(), "monat": [leer() for _ in range(12)]})
                    c["n"][s] += 1
                    if kat <= 2:
                        c["schwer"][s] += 1
                    c["monat"][int(r[col["monat"]]) - 1][s] += 1
                    break
        except (ValueError, IndexError, TypeError):
            continue
    de["laender"] = sorted(laender)
    res = {"de": de, "staedte": st}
    json.dump(res, open(cf, "w", encoding="utf-8"), separators=(",", ":"))
    print(year, sum(de["n"]), "Unfälle,", len(laender), "Länder,", len(st), "Städte", flush=True)
    return res


def wetter_jahr(k, year):
    """Stunden je Monat: [trocken, nass, glatt] für eine Stadt und ein Jahr."""
    cf = os.path.join(CACHE, f"wx-{k}-{year}.json")
    if os.path.exists(cf):
        return json.load(open(cf, encoding="utf-8"))
    la, lo = STAEDTE[k][1]
    url = f"https://api.brightsky.dev/weather?lat={la}&lon={lo}&date={year}-01-01T00:00&last_date={year}-12-31T23:00&tz=Europe/Berlin"
    w = json.loads(get(url, 180)).get("weather", [])
    mon = [leer() for _ in range(12)]
    nass_bis, glatt_bis = -1, -1
    for i, h in enumerate(w):
        p = h.get("precipitation") or 0
        t = h.get("temperature")
        cond = h.get("condition") or ""
        if t is None:
            continue
        if p >= 0.1 or cond in ("rain", "sleet", "snow", "hail", "thunderstorm"):
            if t <= 1 or cond in ("snow", "sleet"):
                glatt_bis = i + 6
            else:
                nass_bis = i + 2
        if i <= glatt_bis and t <= 1:
            c = 2
        elif i <= nass_bis:
            c = 1
        else:
            c = 0
        m = int(h["timestamp"][5:7]) - 1
        mon[m][c] += 1
    json.dump(mon, open(cf, "w", encoding="utf-8"))
    return mon


def main():
    idx = json.loads(get(BASE + "index.json", 60))
    jahre = sorted((d["name"].replace("Unfallorte", ""), [f["name"] for f in d.get("files", [])]) for d in idx["datasets"])
    jahre = [(int(y), f) for y, f in jahre if y.isdigit()]
    with ThreadPoolExecutor(3) as ex:
        unf = dict(zip([y for y, _ in jahre], ex.map(lambda a: unfall_jahr(*a), jahre)))
    # Wetter nur für Stadt-Jahre mit Unfalldaten
    paare = [(k, y) for y in unf for k in STAEDTE if unf[y]["staedte"].get(k) and sum(unf[y]["staedte"][k]["n"]) > 50]
    with ThreadPoolExecutor(4) as ex:
        wx = dict(zip(paare, ex.map(lambda a: wetter_jahr(*a), paare)))

    out = {"stand": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
           "quelle": "Unfallatlas der Statistischen Ämter des Bundes und der Länder (dl-de/by-2-0); Wetter: Deutscher Wetterdienst über Bright Sky (CC BY 4.0)",
           "zustand": ["trocken", "nass", "glatt"], "jahre": sorted(unf), "de": {}, "staedte": {}}
    de = {"n": leer(), "schwer": leer(), "tot": leer(), "jahr": {}}
    for y, u in sorted(unf.items()):
        for f in ("n", "schwer", "tot"):
            for i in range(3):
                de[f][i] += u["de"][f][i]
        de["jahr"][y] = {"n": u["de"]["n"], "laender": len(u["de"]["laender"])}
    for k, (name, _) in STAEDTE.items():
        n, schwer, h, monat, js = leer(), leer(), leer(), [leer() for _ in range(12)], []
        for y in sorted(unf):
            if (k, y) not in wx:
                continue
            c = unf[y]["staedte"][k]
            js.append(y)
            for i in range(3):
                n[i] += c["n"][i]
                schwer[i] += c["schwer"][i]
            for m in range(12):
                for i in range(3):
                    monat[m][i] += c["monat"][m][i]
                    h[i] += wx[(k, y)][m][i]
        if not js or not sum(n):
            continue
        winter = [sum(monat[m][i] for m in (11, 0, 1)) for i in range(3)]
        out["staedte"][k] = {"name": name, "jahre": [js[0], js[-1]], "n": n, "schwer": schwer, "monat": monat, "winter": winter,
                             "glatt_stunden_jahr": round(h[2] / len(js)), "nass_stunden_jahr": round(h[1] / len(js))}
    out["de"] = de
    json.dump(out, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print("unfall-wetter.json:", len(out["staedte"]), "Städte")


if __name__ == "__main__":
    main()
