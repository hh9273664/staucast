"""Schulferien und Feiertage aller Bundesländer von der OpenHolidays API (openholidaysapi.org, offene Daten).

  python ferien.py      # schreibt ferien.json (wird mit eingecheckt, einmal im Jahr neu laden)
"""
import json, os, urllib.request
from datetime import date

HERE = os.path.dirname(os.path.abspath(__file__))
API = "https://openholidaysapi.org/"
VON, BIS = "2024-01-01", f"{date.today().year + 1}-12-31"


def hole(art):
    out = []
    for a, b in ((VON, f"{date.today().year - 1}-12-31"), (f"{date.today().year}-01-01", BIS)):  # höchstens 3 Jahre je Abfrage
        url = f"{API}{art}?countryIsoCode=DE&languageIsoCode=DE&validFrom={a}&validTo={b}"
        req = urllib.request.Request(url, headers={"accept": "application/json", "User-Agent": "staucast/1.0 (+https://staucast.de)"})
        out += json.load(urllib.request.urlopen(req, timeout=60))
    return out


def laender(x):
    return "alle" if x.get("nationwide") else sorted({s["code"].replace("DE-", "")[:2] for s in x.get("subdivisions", [])})


def main():
    schul = [[x["startDate"], x["endDate"], x["name"][0]["text"], laender(x)] for x in hole("SchoolHolidays")]
    feier = [[x["startDate"], x["name"][0]["text"], laender(x)] for x in hole("PublicHolidays")]
    json.dump({"quelle": "OpenHolidays API (openholidaysapi.org)", "von": VON, "bis": BIS, "schulferien": sorted(schul), "feiertage": sorted(feier)},
              open(os.path.join(HERE, "ferien.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(len(schul), "Ferienabschnitte,", len(feier), "Feiertage")


if __name__ == "__main__":
    main()
