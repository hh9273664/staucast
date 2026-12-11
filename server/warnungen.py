#!/usr/bin/env python3
# Holt die amtlichen Warnungen des DWD (Landkreise) und legt eine kleine GeoJSON-Datei für die Live-Karte ab.
# Quelle: Deutscher Wetterdienst, https://www.dwd.de/copyright
import json, os, tempfile, urllib.request
URL = ("https://maps.dwd.de/geoserver/dwd/ows?service=WFS&version=2.0.0&request=GetFeature"
       "&typeName=dwd:Warnungen_Landkreise&outputFormat=application/json")
ZIEL = "/var/lib/staucast/daten/warnungen.json"
FELDER = ("EVENT", "SEVERITY", "EC_AREA_COLOR", "ONSET", "EXPIRES", "AREADESC", "HEADLINE")

def rund(c):
    return [rund(x) for x in c] if isinstance(c[0], list) else [round(c[0], 3), round(c[1], 3)]

def main():
    req = urllib.request.Request(URL, headers={"User-Agent": "staucast-warnungen/1.0"})
    d = json.load(urllib.request.urlopen(req, timeout=240))
    out = []
    for f in d.get("features", []):
        p = f.get("properties") or {}
        g = f.get("geometry")
        if not g:
            continue
        out.append({"type": "Feature", "geometry": {"type": g["type"], "coordinates": rund(g["coordinates"])},
                    "properties": {k.lower(): p.get(k) for k in FELDER}})
    os.makedirs(os.path.dirname(ZIEL), exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(ZIEL))
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        json.dump({"type": "FeatureCollection", "quelle": "Deutscher Wetterdienst", "features": out}, fh, ensure_ascii=False, separators=(",", ":"))
    os.chmod(tmp, 0o644)
    os.replace(tmp, ZIEL)
    print(len(out), "Warnungen")

if __name__ == "__main__":
    main()
