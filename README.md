# Cars and car ownership in Ireland

An interactive dashboard on car ownership in Ireland since 1985. It asks four questions:

1. **How has car ownership changed?** Licensed private cars, cars per 1,000 adults, new and used-import registrations, and licence holders.
2. **How have two-plus car households changed?** Census 2002 to 2022 households by number of cars, for Ireland, towns vs rural areas, each county, and five types of place.
3. **What drives car ownership?** Jobs, real incomes and fuel prices over time; a county comparison against income, rurality, commuting mode and distance to services; licence holding by age; and households that can't afford a car.
4. **How has the way people travel changed?** Census means of travel to work 1981 to 2022, National Travel Survey journeys by area type, and commuting with and without a car at home.

All figures come from Central Statistics Office (CSO) PxStat open data. The site is plain HTML and JavaScript (d3) with no server, so it runs on GitHub Pages. You can also open `site/index.html` straight from disk.

## Files

| Path | What it is |
|------|------------|
| `scripts/build_data.py` | Reads the CSO tables, builds tidy tables, validates them and writes `data/processed/*.csv` and `site/data.js` |
| `data/processed/` | Tidy tables the dashboard uses (one row per observation) |
| `data/static/ireland_counties.geojson` | County and local authority boundaries for the map |
| `site/index.html`, `site/app.js` | The page and its charts |
| `site/data.js` | All the data packed for the page. Generated, so don't edit by hand |
| `.github/workflows/update.yml` | Weekly rebuild and deploy to GitHub Pages |

## Run it locally

```bash
pip install -r requirements.txt
# From your local CSO bulk download (fast, no network):
python scripts/build_data.py --cso-dir "D:\Ireland\CSO_PxStat"
# Or straight from the CSO API:
python scripts/build_data.py
```

Then open `site/index.html` in a browser.

The script stops with an error if a check fails (missing Census years, shares that don't add to 100%, a county missing, empty columns), so a broken source never publishes a broken dashboard.

## Publish on GitHub Pages

1. Create a new public repository and push this folder to it.
2. **Settings → Pages → Source: GitHub Actions**.
3. **Actions → Update dashboard → Run workflow**. When it goes green the site is live at `https://<username>.github.io/<repo>/`.

The workflow runs every Monday, re-downloads the tables from the CSO API, commits any changed data and republishes.

## Sharing a filtered view

Filters are kept in the address bar, so `?year=2011&county=Meath&factor=pct_commute_by_car_2022` opens the page on 2011, with Meath highlighted and the county comparison set to car commuting.

## CSO tables used

| Topic | Tables |
|------|--------|
| Households by number of cars | B0922 (2002), C1222 (2006), EZ046 (2011, 2016), F1053 (2022), SAP2011/2016/2022 T15T1CTY (by county) |
| Fleet, population, households | EIIEEA25, TTA02 (latest year), PEA01, CNA33 |
| Registrations and licences | TEA02, ROA04 |
| Income, prices | RAA02, CPA07, EIIEEA04 |
| County factors | CD112 (rural share 2011), SAP2022T11T1CTY (commuting), MDSI84 (distance to GP) |
| Cars and affordability | HAS04 (SILC, 2004 to 2019) |
| Travel | CNA01 (Census 1981 to 2016), SAP2022T11T1CTY (2022), NTA07, NTA08 (National Travel Survey), C1225 (Census 2006) |

## Notes and caveats

- Households by number of cars: 2002 and 2006 count cars for the household's exclusive use; later Censuses ask how many cars are available. Households that didn't state a number are left out of the shares.
- The towns vs rural series uses the Census aggregate town area (settlements of 1,500+) for 2002 and 2006 and rebuilds the same split from town-size classes for 2011 to 2022.
- County rural share is from Census 2011, the latest year it is published by county.
- The county comparison is a cross-section of 26 counties: correlations, not causes.
- Census "Other" means of travel includes vans and lorries.
- The National Travel Survey changed its mode categories after 2016; the dashboard uses only categories published in every year.

## Changelog

- 2026-12-11: First version.
