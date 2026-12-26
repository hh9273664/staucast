#!/usr/bin/env python3
"""Spiegel der Hamburger Verkehrsdaten auf dem eigenen Server (alle 5 Minuten).

Die Server der Stadt Hamburg (api.hamburg.de) sind seit Dezember 2026 von GitHub und anderen Rechnern außerhalb
Deutschlands nicht erreichbar. Dieses Skript holt die Daten auf dem eigenen Server ab und legt sie unter
https://motis.staucast.de/daten/hamburg/ ab, dort holen sie die Auswertung auf GitHub und die Live-Karte.

  verkehrslage.json         kompakt: {"stand", "zeit", "n", "c": {Zustand: Anzahl}, "a": [[id, Zustand, Straßenklasse, Linien], ...]}
                            Linien als [[[lat, lon], ...], ...], 5 Nachkommastellen
  verkehrslage-zahlen.json  nur die Anzahl je Zustand (für den Kasten "jetzt", klein)
  parkhaeuser.json          Antwort der Stadt unverändert
  polizei.json              Verkehrsmeldungen der Polizei, Antwort unverändert
  baustellen.json           Baustellen, Antwort unverändert, höchstens einmal je Stunde
  status.json               wann zuletzt geholt, Fehler je Quelle

Quelle: Freie und Hansestadt Hamburg, Behörde für Verkehr und Mobilitätswende, Datenlizenz Deutschland Namensnennung 2.0
"""
import datetime as dt, json, os, sys, tempfile, time, urllib.request

ZIEL = "/var/lib/staucast/daten/hamburg"
UA = {"User-Agent": "staucast/1.0 (+https://staucast.de)"}
API = "https://api.hamburg.de/datasets/v1/"
VL = API + "verkehrslage/collections/verkehrslage/items"
QUELLEN = {
    "parkhaeuser.json": (API + "parkhaeuser/collections/parkhaeuser/items?f=json&limit=1000", 0),
    "polizei.json": (API + "verkehrsinformation/collections/hauptmeldungen_aktuell/items?f=json&limit=1000", 0),
    "baustellen.json": (API + "baustellen/collections/baustelle/items?f=json&limit=1000", 3600),
}


def get(url, timeout=90):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
        return json.load(r)


def schreibe(name, d):
    os.makedirs(ZIEL, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=ZIEL, suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
    os.chmod(tmp, 0o644)
    os.replace(tmp, os.path.join(ZIEL, name))


def jetzt():
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def verkehrslage():
    feats, off = [], 0
    while True:
        d = get(f"{VL}?f=json&limit=10000&offset={off}")
        fs = d.get("features", [])
        feats += fs
        off += len(fs)
        if not fs or off >= d.get("numberMatched", 0):
            break
    if not feats:
        raise RuntimeError("leere Antwort")
    a, c, zeit = [], {}, None
    for f in feats:
        p = f.get("properties") or {}
        z = p.get("zustandsklasse")
        c[z] = c.get(z, 0) + 1
        zeit = zeit or p.get("zeitstempel")
        g = f.get("geometry") or {}
        lines = [g["coordinates"]] if g.get("type") == "LineString" else g.get("coordinates", []) if g.get("type") == "MultiLineString" else []
        a.append([str(f.get("id")), z, p.get("strassenklasse"), [[[round(q[1], 5), round(q[0], 5)] for q in ln] for ln in lines]])
    st = jetzt()
    schreibe("verkehrslage.json", {"stand": st, "zeit": zeit, "n": len(feats), "c": c, "a": a})
    schreibe("verkehrslage-zahlen.json", {"stand": st, "zeit": zeit, "n": len(feats), "c": c})
    return f"{len(feats)} Abschnitte"


def main():
    try:
        with open(os.path.join(ZIEL, "status.json"), encoding="utf-8") as f:
            status = json.load(f)
    except Exception:
        status = {}
    status["lauf"] = jetzt()
    zeilen, ok = [], True
    for name, fn in [("verkehrslage.json", verkehrslage)] + [(n, None) for n in QUELLEN]:
        try:
            if fn:
                msg = fn()
            else:
                url, alle = QUELLEN[name]
                p = os.path.join(ZIEL, name)
                if alle and os.path.exists(p) and time.time() - os.path.getmtime(p) < alle:
                    zeilen.append(f"{name}: noch aktuell")
                    continue
                d = get(url)
                schreibe(name, d)
                msg = f"{len(d.get('features', []))} Einträge"
            status[name] = {"ok": jetzt()}
            zeilen.append(f"{name}: {msg}")
        except Exception as x:
            ok = False
            status.setdefault(name, {})["fehler"] = f"{jetzt()} {x}"[:300]
            zeilen.append(f"{name}: FEHLER {x}")
    schreibe("status.json", status)
    print(" | ".join(zeilen), flush=True)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
