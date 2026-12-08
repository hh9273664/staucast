"""Lädt den Unfallatlas (Statistische Ämter des Bundes und der Länder) und behält Hamburger Unfälle mit Rad.

  python unfaelle.py          # lädt fehlende Jahre, schreibt data/unfaelle.json
  python unfaelle.py --neu    # alle Jahre neu laden

Pro Jahr wird ein gefilterter Auszug in data/unfall/ gecacht, das Original-ZIP (ca. 12 MB) nicht.
Zeilen in unfaelle.json: [lat, lon, jahr, monat, stunde, wochentag(1=So..7=Sa), kategorie(1 tot,2 schwer,3 leicht),
                          strasse(0 trocken,1 nass,2 glatt), licht(0 hell,1 Dämmerung,2 dunkel)]
"""
import csv, io, json, os, sys, urllib.request, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "data")
CACHE = os.path.join(DATA, "unfall")
BASE = "https://www.opengeodata.nrw.de/produkte/transport_verkehr/unfallatlas/"
UA = {"User-Agent": "staucast/1.0 (+https://staucast.de; non-commercial)"}
os.makedirs(CACHE, exist_ok=True)

# Spaltennamen haben sich über die Jahre geändert
ALT = {
    "land": ["ULAND"], "jahr": ["UJAHR"], "monat": ["UMONAT"], "stunde": ["USTUNDE"], "tag": ["UWOCHENTAG"],
    "kat": ["UKATEGORIE"], "rad": ["IstRad"], "licht": ["ULICHTVERH", "LICHT"],
    "strasse": ["IstStrassenzustand", "STRZUSTAND", "IstStrasse", "USTRZUSTAND"],
    "x": ["XGCSWGS84"], "y": ["YGCSWGS84"],
}


def get(url, timeout=300):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
        return r.read()


def num(s):
    return float(str(s).replace(",", "."))


def year_rows(zbytes):
    z = zipfile.ZipFile(io.BytesIO(zbytes))
    name = next(n for n in z.namelist() if n.lower().endswith((".csv", ".txt")) and "schema" not in n.lower())
    text = z.read(name).decode("utf-8-sig", "replace")
    rd = csv.reader(io.StringIO(text), delimiter=";")
    head = [h.strip() for h in next(rd)]
    col = {}
    for k, names in ALT.items():
        col[k] = next((head.index(n) for n in names if n in head), None)
    out = []
    for r in rd:
        try:
            if int(r[col["land"]]) != 2 or col["rad"] is None or r[col["rad"]].strip() != "1":
                continue
            g = lambda k, d=None: int(r[col[k]]) if col[k] is not None and r[col[k]].strip() != "" else d
            out.append([round(num(r[col["y"]]), 5), round(num(r[col["x"]]), 5), g("jahr"), g("monat"), g("stunde"),
                        g("tag"), g("kat"), g("strasse"), g("licht")])
        except (ValueError, IndexError):
            continue
    return out


def main():
    fresh = "--neu" in sys.argv
    idx = json.loads(get(BASE + "index.json", 60))
    rows = []
    for ds in idx.get("datasets", []):
        year = ds["name"].replace("Unfallorte", "")
        cache = os.path.join(CACHE, f"rad-{year}.json")
        if os.path.exists(cache) and not fresh:
            with open(cache, encoding="utf-8") as f:
                rows += json.load(f)
            continue
        files = [f["name"] for f in ds.get("files", [])]
        pick = next((n for n in files if "csv" in n.lower()), None) or next((n for n in files if "linref" in n.lower()), None)
        if not pick:
            print(year, "keine CSV-Datei")
            continue
        try:
            yr = year_rows(get(BASE + pick))
        except Exception as e:
            print(year, "Fehler:", e)
            continue
        with open(cache, "w", encoding="utf-8") as f:
            json.dump(yr, f, separators=(",", ":"))
        print(year, len(yr), "Rad-Unfälle in Hamburg")
        rows += yr
    rows.sort(key=lambda r: (r[2] or 0, r[3] or 0))
    with open(os.path.join(DATA, "unfaelle.json"), "w", encoding="utf-8") as f:
        json.dump({"quelle": "Unfallatlas, Statistische Ämter des Bundes und der Länder (dl-de/by-2-0)", "rows": rows}, f, separators=(",", ":"))
    print("unfaelle.json:", len(rows), "Rad-Unfälle")


if __name__ == "__main__":
    main()
