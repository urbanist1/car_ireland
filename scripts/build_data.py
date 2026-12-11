"""Build the tidy tables for the car ownership dashboard.

Reads CSO PxStat tables in JSON-stat 2.0. If a local bulk download folder is given
(--cso-dir, or the CSO_PXSTAT_DIR environment variable) tables are read from there;
otherwise each table is fetched from the CSO PxStat API. Output: data/processed/*.csv
"""
from __future__ import annotations

import argparse, csv, itertools, json, os, re, sys, time
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "processed"
API = "https://ws.cso.ie/public/api.restful/PxStat.Data.Cube_API.ReadDataset/{code}/JSON-stat/2.0/en"

CSO_DIR: Path | None = None
_INDEX: dict[str, str] = {}
SOURCES: list[dict] = []


# --------------------------------------------------------------------------- reading
def _load_json(code: str) -> dict:
    if CSO_DIR is not None:
        if not _INDEX:
            with open(CSO_DIR / "_index.csv", encoding="utf-8-sig") as f:
                for r in csv.DictReader(f):
                    _INDEX[r["code"]] = r["path"].replace("\\", "/")
        if code in _INDEX and (CSO_DIR / _INDEX[code]).exists():
            return json.loads((CSO_DIR / _INDEX[code]).read_text(encoding="utf-8"))
    import requests
    for attempt in range(3):
        try:
            r = requests.get(API.format(code=code), timeout=120)
            r.raise_for_status()
            return r.json()
        except Exception:
            if attempt == 2:
                raise
            time.sleep(5)


def table(code: str) -> pd.DataFrame:
    """JSON-stat 2.0 -> long DataFrame with one column per dimension label + value."""
    j = _load_json(code)
    ids, lists, names = j["id"], [], []
    for d in ids:
        dim = j["dimension"][d]
        cat = dim["category"]
        idx = cat["index"]
        keys = idx if isinstance(idx, list) else sorted(idx, key=idx.get)
        lab = cat.get("label", {})
        lists.append([lab.get(k, k).strip() for k in keys])
        names.append(dim.get("label", d).strip())
    n = int(np.prod([len(l) for l in lists]))
    v = j["value"]
    if isinstance(v, dict):
        vv = [None] * n
        for k, x in v.items():
            vv[int(k)] = x
        v = vv
    df = pd.DataFrame(list(itertools.product(*lists)), columns=names)
    df["value"] = pd.to_numeric(pd.Series(v), errors="coerce")
    SOURCES.append({"code": code, "title": j.get("label", ""), "updated": j.get("updated", "")})
    return df


def col(df: pd.DataFrame, *words: str) -> str:
    """Find the column whose label contains all the words (case-insensitive)."""
    for c in df.columns:
        if all(w.lower() in c.lower() for w in words):
            return c
    raise KeyError(f"No column with {words} in {list(df.columns)}")


# --------------------------------------------------------------------------- geography
COUNTIES26 = ["Carlow", "Cavan", "Clare", "Cork", "Donegal", "Dublin", "Galway", "Kerry", "Kildare",
              "Kilkenny", "Laois", "Leitrim", "Limerick", "Longford", "Louth", "Mayo", "Meath", "Monaghan",
              "Offaly", "Roscommon", "Sligo", "Tipperary", "Waterford", "Westmeath", "Wexford", "Wicklow"]
DUBLIN_PARTS = ("dublin city", "dún laoghaire", "dun laoghaire", "fingal", "south dublin")


def county26(name: str) -> str | None:
    n = name.lower().replace("co. ", "").strip()
    if any(p in n for p in DUBLIN_PARTS) or n == "dublin":
        return "Dublin"
    for c in COUNTIES26:
        if re.search(rf"\b{c.lower()}\b", n):
            return c
    return None


CARS_BAND = [  # label pattern -> band
    (r"no motor car|not having a motor car|without a car", "0"),
    (r"\bone motor car|^1 motor car|exclusive use of one", "1"),
    (r"\btwo motor cars|^2 motor cars|exclusive use of two", "2"),
    (r"three|four|five|^3 motor|^4 or more", "3+"),
]


def car_band(label: str) -> str | None:
    l = label.lower()
    if "not having a motor car" in l or "no motor car" in l:
        return "0"
    if "at least one" in l or "percentage" in l or l.startswith("total") or l.startswith("all households") and "not" not in l:
        return None
    for pat, band in CARS_BAND:
        if re.search(pat, l):
            return band
    return None


def shares(df: pd.DataFrame, by: list[str]) -> pd.DataFrame:
    g = df.groupby(by + ["cars"], as_index=False)["households"].sum()
    g["share_pct"] = 100 * g["households"] / g.groupby(by)["households"].transform("sum")
    return g


# --------------------------------------------------------------------------- households by number of cars
def households_by_cars() -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Returns (state 2002-2022, county26 2002-2022, settlement 2002-2022)."""
    state, county, settle = [], [], []

    # 2002 and 2006: county x aggregate town / rural
    for code, year in (("B0922", 2002), ("C1222", 2006)):
        t = table(code)
        area, cty, stat = col(t, "town or rural"), col(t, "county"), col(t, "statistic")
        t["cars"] = t[stat].map(car_band)
        t = t.dropna(subset=["cars"]).rename(columns={"value": "households"})
        t["year"] = year
        s = t[(t[cty] == "State") & (t[area] == "State")]
        state.append(s[["year", "cars", "households"]])
        c = t[(t[cty] != "State") & (t[area] == "State")].copy()
        c["county"] = c[cty].map(county26)
        county.append(c[["year", "county", "cars", "households"]])
        u = t[(t[cty] == "State") & (t[area] != "State")].copy()
        u["settlement"] = u[area].map({"Aggregate Town Area": "Towns (1,500+)", "Aggregate Rural Area": "Rural & small towns"})
        settle.append(u[["year", "settlement", "cars", "households"]])

    # 2011, 2016: town size (State) ; 2022 likewise
    for code in ("EZ046", "F1053"):
        t = table(code)
        size, yr, avail = col(t, "town size"), col(t, "year"), col(t, "car availability")
        t["cars"] = t[avail].map(car_band)
        t = t.dropna(subset=["cars"]).rename(columns={"value": "households"})
        t["year"] = t[yr].astype(int)
        s = t[t[size].isin(["State", "Ireland"])]
        state.append(s[["year", "cars", "households"]])
        u = t[~t[size].isin(["State", "Ireland"])].copy()
        u["town_size"] = u[size]
        settle.append(u[["year", "town_size", "cars", "households"]])

    # 2011, 2016, 2022: county (Small Area Population Statistics)
    for code, year in (("SAP2011T15T1CTY", 2011), ("SAP2016T15T1CTY", 2016), ("SAP2022T15T1CTY", 2022)):
        t = table(code)
        geo = [c for c in t.columns if "count" in c.lower()][0]
        ncars = col(t, "number of cars")
        t["cars"] = t[ncars].map(car_band)
        t = t.dropna(subset=["cars"]).rename(columns={"value": "households"})
        t["year"] = year
        t["county"] = t[geo].map(county26)
        county.append(t[["year", "county", "cars", "households"]])

    st = shares(pd.concat(state), ["year"])
    ct = pd.concat(county).dropna(subset=["county"])
    ct = shares(ct, ["year", "county"])

    se = pd.concat(settle, ignore_index=True)
    # Scheme A (2002-2022): aggregate town areas (settlements of 1,500+) vs the rest of the country.
    # Scheme B (2011-2022): five settlement groups from the Census town-size classes.
    def two_way(r):
        if isinstance(r.get("settlement"), str):
            return r["settlement"]
        ts = r["town_size"].lower()
        small = ("1,000 - 1,499" in ts or "500 - 999" in ts or "under 500" in ts or "remainder" in ts)
        return "Rural & small towns" if small else "Towns (1,500+)"
    def five_way(r):
        if isinstance(r.get("settlement"), str):
            return None
        ts = r["town_size"].lower()
        if "dublin" in ts:
            return "Dublin city & suburbs"
        if "city" in ts:
            return "Other cities"
        if "remainder" in ts:
            return "Rural (outside towns)"
        if "10,000" in ts or "5,000" in ts:
            return "Large towns (5,000+)"
        return "Small towns (under 5,000)"
    a = se.assign(group=se.apply(two_way, axis=1))
    b = se.assign(group=se.apply(five_way, axis=1)).dropna(subset=["group"])
    se = pd.concat([shares(a, ["year", "group"]).assign(scheme="town_rural"),
                    shares(b, ["year", "group"]).assign(scheme="settlement")])
    return st, ct, se


# --------------------------------------------------------------------------- fleet and population
def fleet() -> pd.DataFrame:
    v = table("EIIEEA25")
    v = v[(v[col(v, "type of vehicle")] == "Private cars") & (v[col(v, "statistic")] == "Vehicles under current licence")]
    v = pd.DataFrame({"year": v[col(v, "year")].astype(int), "private_cars": v["value"] * 1000})
    # Extend with TTA02 (private taxation class under licence, Ireland), which matches EIIEEA25 and is updated sooner
    t = table("TTA02")
    t = t[(t[col(t, "taxation class")] == "Private") & (t[col(t, "type of fuel")] == "All fuel types")
          & (t[col(t, "licencing authority")] == "Ireland")]
    t = pd.DataFrame({"year": t[col(t, "year")].astype(int), "private_cars": t["value"]}).dropna()
    v = pd.concat([v.dropna(), t[~t["year"].isin(v.dropna()["year"])]]).sort_values("year")

    p = table("PEA01")
    sex, age = col(p, "sex"), col(p, "age")
    p = p[p[sex] == "Both sexes"]
    yr = col(p, "year")
    p = p.assign(_y=p[yr].astype(int))
    pop = p[p[age] == "All ages"].set_index("_y")["value"] * 1000
    adults = p[p[age] == "15 years and over"].set_index("_y")["value"] * 1000

    f = v.set_index("year")
    f["population"] = pop
    f["population_15plus"] = adults
    f["cars_per_1000"] = 1000 * f["private_cars"] / f["population"]
    f["cars_per_1000_adults"] = 1000 * f["private_cars"] / f["population_15plus"]

    # Households (Census years) for cars per household
    h = table("CNA33")
    h = h[(h[col(h, "province")] == "State") & (h[col(h, "accommodation")] == "Permanent private")]
    h = h.assign(_y=h[col(h, "year")].astype(int))
    hh = h[h[col(h, "statistic")] == "Number of Households"].set_index("_y")["value"]
    pr = h[h[col(h, "statistic")] == "Number of Persons Resident"].set_index("_y")["value"]
    f["households_census"] = hh
    f["avg_household_size"] = pr / hh

    # First registrations: new vs used imports
    r = table("TEA02")
    r = r[r[col(r, "type of vehicle")].isin(["New Private Cars", "Secondhand Private Cars"])]
    r = r.pivot_table(index=r[col(r, "year")].astype(int), columns=col(r, "type of vehicle"), values="value")
    f["new_cars_registered"] = r.get("New Private Cars")
    f["used_imports_registered"] = r.get("Secondhand Private Cars")

    # Driving licences
    d = table("ROA04")
    d = d[(d[col(d, "age")] == "All ages") & (d[col(d, "sex")] == "Both sexes")]
    d = d.pivot_table(index=d[col(d, "year")].astype(int), columns=col(d, "statistic"), values="value")
    f["full_licences"] = d.get("Full Driving Licences")
    f["learner_permits"] = d.get("Learner Permit Driving Licences")
    f["full_licences_per_car"] = f["full_licences"] / f["private_cars"]
    return f.reset_index().rename(columns={"index": "year"})


# --------------------------------------------------------------------------- licence holding by age
LICENCE_AGES = {  # ROA04 age group -> PEA01 five-year groups that make it up
    "25 - 29 years": ["25 - 29 years"],
    "30 - 39 years": ["30 - 34 years", "35 - 39 years"],
    "40 - 49 years": ["40 - 44 years", "45 - 49 years"],
    "50 - 59 years": ["50 - 54 years", "55 - 59 years"],
    "60 - 69 years": ["60 - 64 years", "65 - 69 years"],
    "70 - 79 years": ["70 - 74 years", "75 - 79 years"],
}


def licence_rates() -> pd.DataFrame:
    d = table("ROA04")
    d = d[(d[col(d, "sex")] == "Both sexes") & (d[col(d, "statistic")] == "Full Driving Licences")]
    d = d.assign(year=d[col(d, "year")].astype(int), age=d[col(d, "age")])
    p = table("PEA01")
    p = p[p[col(p, "sex")] == "Both sexes"].assign(year=lambda x: x[col(x, "year")].astype(int), age=lambda x: x[col(x, "age")])
    rows = []
    for lic_age, parts in LICENCE_AGES.items():
        pop = p[p["age"].isin(parts)].groupby("year")["value"].sum() * 1000
        lic = d[d["age"] == lic_age].set_index("year")["value"]
        for y in lic.index:
            if y in pop.index:
                rows.append({"year": y, "age_group": lic_age, "full_licences": lic[y], "population": pop[y],
                             "pct_with_licence": 100 * lic[y] / pop[y]})
    return pd.DataFrame(rows)


# --------------------------------------------------------------------------- drivers: national time series
def drivers_national(fl: pd.DataFrame) -> pd.DataFrame:
    inc = table("RAA02")
    inc = inc[inc[col(inc, "county")] == "Ireland"]
    inc = inc.pivot_table(index=inc[col(inc, "year")].astype(int), columns=col(inc, "statistic"), values="value")

    cpi = table("CPA07")
    cpi = cpi[cpi[col(cpi, "statistic")] == "Consumer Price Index (Base Month December 2023 = 100)"]
    cpi = cpi.pivot_table(index=cpi[col(cpi, "year")].astype(int), columns=col(cpi, "commodity"), values="value")

    en = table("EIIEEA04")
    en = en.pivot_table(index=en[col(en, "year")].astype(int), columns=col(en, "energy"), values="value")

    d = pd.DataFrame(index=range(2000, 2026))
    d["cars_per_1000_adults"] = fl.set_index("year")["cars_per_1000_adults"]
    d["real_disposable_income_per_person"] = inc["Disposable Income per Person"] / cpi["All Items"] * 100
    d["persons_at_work_000"] = inc["Persons at Work"]
    d["cpi_transport"] = cpi["Transport"]
    d["cpi_all_items"] = cpi["All Items"]
    d["cpi_petrol"] = en.get("Petrol")
    d["cpi_diesel"] = en.get("Autodiesel")
    d.index.name = "year"
    d = d.dropna(how="all", subset=["cars_per_1000_adults", "real_disposable_income_per_person"])
    for c in ["cars_per_1000_adults", "real_disposable_income_per_person", "persons_at_work_000"]:
        base = d.loc[2000, c]
        d[c + "_idx2000"] = 100 * d[c] / base
    # Real (relative to all items) transport and fuel prices, 2000 = 100
    for c in ["cpi_transport", "cpi_petrol", "cpi_diesel"]:
        rel = d[c] / d["cpi_all_items"]
        d[c + "_real_idx2000"] = 100 * rel / rel.loc[2000]
    return d.reset_index()


# --------------------------------------------------------------------------- drivers: county cross-section 2022
def drivers_county(ct: pd.DataFrame) -> pd.DataFrame:
    c22 = ct[ct["year"] == 2022].pivot_table(index="county", columns="cars", values="share_pct")
    out = pd.DataFrame({"pct_no_car": c22["0"], "pct_two_plus": c22["2"] + c22["3+"]})

    inc = table("RAA02")
    inc = inc[(inc[col(inc, "statistic")] == "Disposable Income per Person") & (inc[col(inc, "year")] == "2022")]
    inc["county"] = inc[col(inc, "county")].map(county26)
    out["disposable_income_per_person_2022"] = inc.dropna(subset=["county"]).set_index("county")["value"]

    ru = table("CD112")
    ru = ru[ru[col(ru, "sex")] == "Both sexes"]
    ru = ru.pivot_table(index=col(ru, "province"), columns=col(ru, "statistic"), values="value")
    ru = ru[[county26(i) is not None and i not in ("Cork", "Limerick", "Waterford", "Galway", "Dublin", "Tipperary")
             or i in ("Cork", "Limerick", "Waterford", "Galway", "Dublin", "Tipperary") for i in ru.index]]
    keep = {}
    for name, row in ru.iterrows():
        c = county26(name)
        # Use whole-county rows where they exist, else the component rows summed
        keep.setdefault(c, []).append((name, row))
    rural = {}
    for c, rows in keep.items():
        whole = [r for n, r in rows if n == c]
        rs = whole if whole else [r for n, r in rows]
        town = sum(r["Aggregate Town Area"] for r in rs); rur = sum(r["Aggregate Rural Area"] for r in rs)
        rural[c] = 100 * rur / (town + rur)
    out["pct_population_rural_2011"] = pd.Series(rural)

    m = table("SAP2022T11T1CTY")
    m = m[m[col(m, "statistic")] == "Usually resident by means of travel to work"]
    m["county"] = m[[c for c in m.columns if "count" in c.lower()][0]].map(county26)
    m = m.pivot_table(index="county", columns=col(m, "means of travel"), values="value", aggfunc="sum")
    base = m["Total"] - m["Work mainly at or from home"] - m["Not stated"]
    out["pct_commute_by_car_2022"] = 100 * (m["Car Driver"] + m["Car passenger"]) / base
    out["pct_commute_pt_2022"] = 100 * (m["Bus, minibus or coach"] + m["Train, DART or LUAS"]) / base

    gp = table("MDSI84")
    gp = gp[(gp[col(gp, "statistic")] == "Mean Distance of Persons in Residential Dwellings to Services")
            & (gp[col(gp, "type of service")] == "General Practitioner (GP)") & (gp[col(gp, "use of car")] == "Yes")]
    gp["county"] = gp[col(gp, "county")].map(county26)
    out["km_to_nearest_gp"] = gp.dropna(subset=["county"]).groupby("county")["value"].mean()

    c02 = ct[ct["year"] == 2002].pivot_table(index="county", columns="cars", values="share_pct")
    out["pct_two_plus_2002"] = c02["2"] + c02["3+"]
    out.index.name = "county"
    return out.reset_index()


# --------------------------------------------------------------------------- SILC: households without a car
def silc_no_car() -> pd.DataFrame:
    t = table("HAS04")
    t = t.rename(columns={col(t, "year"): "year", col(t, "possession"): "status", col(t, "urban"): "area", "value": "pct"})
    t["year"] = t["year"].astype(int)
    return t[["year", "area", "status", "pct"]]


# --------------------------------------------------------------------------- modal choice
MODE_GROUPS = {
    "on foot": "Walk", "bicycle": "Cycle", "bus": "Bus", "train": "Rail / Luas", "rail": "Rail / Luas",
    "dart": "Rail / Luas", "luas": "Rail / Luas", "motor car: driver": "Car driver", "car driver": "Car driver",
    "private car - driver": "Car driver", "motor car: passenger": "Car passenger", "car passenger": "Car passenger",
    "private car - passenger": "Car passenger", "motorcycle": "Other", "van": "Other", "other": "Other",
    "lorry": "Other", "walk": "Walk", "cycle": "Cycle", "work mainly at or from home": "Work from home",
}


def mode_group(label: str) -> str | None:
    l = label.lower()
    if l.startswith(("all", "total", "not stated", "none")) or "driver / passenger" in l or "rail / dart / luas" == l or l == "dart / luas":
        return None
    for k, g in MODE_GROUPS.items():
        if l.startswith(k) or k in l:
            return g
    return None


COMMUTE_MODES = {  # Census labels (CNA01 1981-2016, SAP 2022) -> dashboard mode; unmapped labels are dropped
    "On Foot": "Walk", "Bicycle": "Cycle", "Bus": "Bus", "Bus, minibus or coach": "Bus", "Train": "Rail / Luas",
    "Train, DART or LUAS": "Rail / Luas", "Motor Cycle": "Other", "Motorcycle or scooter": "Other",
    "Car Driver": "Car driver", "Car Passenger": "Car passenger", "Car passenger": "Car passenger",
    "Van": "Other", "Other": "Other", "Other (incl. lorry)": "Other",
    "None": "Work from home", "Work mainly at or from home": "Work from home",
}


def modal_commute() -> pd.DataFrame:
    """People aged 15+ at work by means of travel (counts), Census 1981-2022. 'Not stated' is excluded."""
    a = table("CNA01")
    a = a[a[col(a, "sex")] == "Both sexes"]
    a = pd.DataFrame({"year": a[col(a, "year")].astype(int), "label": a[col(a, "means of travel")], "value": a["value"]})
    b = table("SAP2022T11T1CTY")
    b = b[b[col(b, "statistic")] == "Usually resident by means of travel to work"]
    geo = [c for c in b.columns if "count" in c.lower()][0]
    b = b[b[geo] == "Ireland"]                       # the State row (counties would double count)
    assert len(b) > 0, "SAP2022T11T1CTY: no Ireland row"
    b = b.groupby(col(b, "means of travel"), as_index=False)["value"].sum()
    b = pd.DataFrame({"year": 2022, "label": b.iloc[:, 0], "value": b["value"]})
    t = pd.concat([a, b])
    t["mode"] = t["label"].map(COMMUTE_MODES)
    t = t.dropna(subset=["mode"]).groupby(["year", "mode"], as_index=False)["value"].sum()
    t = t.rename(columns={"value": "workers"})
    t["share_all_pct"] = 100 * t["workers"] / t.groupby("year")["workers"].transform("sum")
    trav = t[t["mode"] != "Work from home"]
    t["share_travelling_pct"] = 100 * t["workers"] / t["year"].map(trav.groupby("year")["workers"].sum())
    t.loc[t["mode"] == "Work from home", "share_travelling_pct"] = np.nan
    return t


NTS_MODES = {  # only the categories published in every survey year
    "Private car - driver": "Car driver", "Private car - passenger": "Car passenger", "Walk": "Walk",
    "Cycle": "Cycle", "Bus": "Bus", "Rail / DART / Luas": "Rail / Luas",
    "Lorry / motorcycle / van / other mode of transport n.e.c.": "Other", "Taxi / hackney": "Other",
}


def modal_nts() -> pd.DataFrame:
    out = []
    t = table("NTA07")
    t = t[t[col(t, "sex")] == "Both sexes"]
    t["area"] = "All areas"
    out.append(t.rename(columns={col(t, "mode"): "mode_label"}))
    u = table("NTA08")
    u["area"] = u[col(u, "urbanisation")].replace({"All degrees of urbanisation": "All areas",
        "Densely populated": "Cities (densely populated)", "Intermediate populated": "Towns & suburbs",
        "Thinly populated": "Rural (thinly populated)"})
    u = u[u["area"] != "All areas"]
    out.append(u.rename(columns={col(u, "mode"): "mode_label"}))
    t = pd.concat(out)
    t["mode"] = t["mode_label"].map(NTS_MODES)
    t = t.dropna(subset=["mode"])
    t["year"] = t["Year"].astype(int)
    t = t.groupby(["year", "area", "mode"], as_index=False)["value"].sum()
    return t.rename(columns={"value": "share_pct"})


def modal_by_car_access() -> pd.DataFrame:
    """Census 2006: people aged 15+ at work, by means of travel and whether the household has a car."""
    t = table("C1225")
    t = t[t[col(t, "county")] == "State"]
    t["mode"] = t[col(t, "means of travel")].map(lambda l: "Other" if l in ("Lorry or van", "Other means of travel") else mode_group(l))
    t = t.dropna(subset=["mode"])
    t = t[t["mode"] != "Work from home"]
    t["household"] = t[col(t, "car availability")].map({"Persons in households not having a motor car": "No car in household",
                                                       "Persons in households having at least one car": "Car(s) in household"})
    t = t.groupby(["household", "mode"], as_index=False)["value"].sum().rename(columns={"value": "workers"})
    t["share_pct"] = 100 * t["workers"] / t.groupby("household")["workers"].transform("sum")
    t["year"] = 2006
    return t


# --------------------------------------------------------------------------- validation and main
def validate(name: str, df: pd.DataFrame, required: list[str], min_rows: int) -> None:
    assert len(df) >= min_rows, f"{name}: only {len(df)} rows"
    for c in required:
        assert c in df.columns, f"{name}: missing column {c}"
        assert df[c].notna().any(), f"{name}: column {c} is empty"


def write_site_data(tables: dict[str, pd.DataFrame], updated: str) -> None:
    """Pack every table, the sources list and the county map into site/data.js for the page."""
    payload = {name: json.loads(df.round(3).to_json(orient="records")) for name, df in tables.items()}
    payload["sources"] = pd.DataFrame(SOURCES).drop_duplicates("code").to_dict(orient="records")
    payload["updated"] = updated
    geo = json.loads((ROOT / "data" / "static" / "ireland_counties.geojson").read_text(encoding="utf-8"))
    payload["geo"] = geo
    js = "window.CAR_DATA = " + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n"
    (ROOT / "site" / "data.js").write_text(js, encoding="utf-8")


def main() -> None:
    global CSO_DIR
    ap = argparse.ArgumentParser()
    ap.add_argument("--cso-dir", default=os.environ.get("CSO_PXSTAT_DIR"))
    a = ap.parse_args()
    if a.cso_dir and Path(a.cso_dir).exists():
        CSO_DIR = Path(a.cso_dir)
    OUT.mkdir(parents=True, exist_ok=True)

    st, ct, se = households_by_cars()
    fl = fleet()
    tables = {
        "households_cars_state": st, "households_cars_county": ct, "households_cars_settlement": se,
        "fleet": fl, "drivers_national": drivers_national(fl), "drivers_county": drivers_county(ct),
        "silc_no_car": silc_no_car(), "modal_commute": modal_commute(), "modal_nts": modal_nts(),
        "modal_by_car_access": modal_by_car_access(), "licence_rates": licence_rates(),
    }
    validate("households_cars_state", st, ["year", "cars", "share_pct"], 20)
    assert set(st["year"]) == {2002, 2006, 2011, 2016, 2022}, sorted(set(st["year"]))
    assert abs(st.groupby("year")["share_pct"].sum() - 100).max() < 0.01
    validate("households_cars_county", ct, ["county", "share_pct"], 26 * 4 * 5)
    assert ct["county"].nunique() == 26, ct["county"].unique()
    validate("fleet", fl, ["private_cars", "cars_per_1000"], 35)
    validate("drivers_county", tables["drivers_county"], ["disposable_income_per_person_2022",
             "pct_population_rural_2011", "pct_commute_by_car_2022"], 26)
    assert tables["drivers_county"].notna().all().all(), tables["drivers_county"][tables["drivers_county"].isna().any(axis=1)]
    acc = tables["modal_by_car_access"]
    assert 1_500_000 < acc["workers"].sum() < 2_200_000, acc.groupby("household")["workers"].sum()
    validate("modal_commute", tables["modal_commute"], ["share_all_pct"], 9 * 7)
    mc = tables["modal_commute"]
    assert set(mc["year"]) >= {1986, 1991, 1996, 2002, 2006, 2011, 2016, 2022}, sorted(set(mc["year"]))
    w = mc.groupby("year")["workers"].sum()
    assert w.min() > 1_000_000 and w.max() < 3_000_000, w
    nts_tot = tables["modal_nts"].groupby(["year", "area"])["share_pct"].sum()
    assert nts_tot.between(99.0, 101.0).all(), nts_tot

    for name, df in tables.items():
        df.round(4).to_csv(OUT / f"{name}.csv", index=False)
    pd.DataFrame(SOURCES).drop_duplicates("code").to_csv(OUT / "sources.csv", index=False)
    updated = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    (OUT / "last_updated.txt").write_text(updated)
    write_site_data(tables, updated)
    print("Saved:", ", ".join(f"{k} ({len(v)})" for k, v in tables.items()))


if __name__ == "__main__":
    main()
