# Plot Study

Plot Study is a browser-based feasibility screen for one planning subzone in Bangkok, **Y.7-21 in Bang Chak**. The example is an illustrative 804 m² parcel on Sukhumvit Soi 97 with an assumed 8 m public right-of-way.

## Run locally

Requires Node 22.12 or newer.

```sh
npm ci
npm run dev
npm test
npm run build
```

The production build is static and lives in `dist/`. Serve it over HTTP or HTTPS so MapLibre can start its bundled worker and fetch the map assets.

## What the study models

| Check | Implementation |
| --- | --- |
| Zoning | Checks containment against the full BMA Y.7-21 polygon. Rejects intersecting mapped road reservations, designated recreation open space, or riverfront control overlays for separate review. |
| FAR and use | Y.7 FAR is 5:1. The office baseline is 1,000 m² and the collective residential baseline is 10,000 m². The wider-road branches are included. Station proximity and other exemptions need separate review. Model GFA includes all generated above-ground plates. |
| Open space | Checks the 6% zoning open-space ratio against gross floor area and the local open-space rule against parcel area, 30% residential and 10% office. The planting layer allocates half of the remaining uncovered area. |
| Frontage | Applies the standard BMA setback bands and verifies that the modeled road-facing facade is within 20 m of the public road boundary and longer than one eighth of the building perimeter. |
| Side clearance | Uses 2 m through level two and 3 m from level three or above 9 m under the assumption of openings on every exterior wall. |
| Height | At each floor top, clips the plate to the parcel side of the street height plane, where the floor top is at most twice the perpendicular distance to the opposite public-road boundary. |
| Building profile | Concepts stay below the 23 m high-rise trigger. The ordinary-building screen also limits GFA to 2,000 m² below 15 m and 1,000 m² at or above 15 m. These are model scope limits. Higher-capacity projects need the relevant additional controls. |

The engine projects geographic inputs into WGS 84 / UTM zone 47N. Polygon difference and intersection preserve recesses, corners and disconnected inset components. The 3D envelope stacks plate polygons sampled at floor tops. The concepts fit rectangular plates aligned to the frontage and search for two different building proportions. The envelope plate areas show geometric capacity. Concept checklists apply the area rules to the selected design.

The street model assumes a single straight public frontage aligned with the selected parcel edge, a clear site, and flat terrain. Input width is the legal public right-of-way, which a map centerline does not establish. A surveyed site and a professional review are needed to check corner lots, overlays and any applicable changes, parking, access, firesafety, drainage and permitting.

## Data and references

- [2013 Bangkok Comprehensive Plan, §14](https://webportal.bangkok.go.th/public/user_files_editor/75/basic_info/Laws/03_Yota/MinReg_Pungmueng_2556.pdf#page=28) and the [BMA planning manual](https://webportal.bangkok.go.th/user_files/354/151870971261e7d0e05ba207.70013141.pdf#page=79) for the Y.7 FAR and OSR. BMA’s fourth revision was published for objections as a [draft](https://webportal.bangkok.go.th/cpud/page/sub/18974/-/0/info/541082).
- [BMA zoning data catalog](https://new-migrate.data.go.th/en/dataset/lup_polygon) and [BMA planning GIS](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_Planing/MapServer) for the official zone boundary (layer 1, LUP_ID 201) and surveyed map layers for riverfront controls, reservations and designated open space (layers 2, 5 and 7). Snapshots retrieved 2 December 2026.
- [Bangkok Building Control Ordinance B.E. 2544](https://webportal.bangkok.go.th/upload/user/00000075/about_us/O6/Tedsakij/Legis_BKK_Building_2544.pdf) §§49–55, [Ministerial Regulation 55](https://www.padad.go.th/getimage/documents_file/documents_file_553_2024_9_6_781026.pdf) §§41, 44 and 50, and [Ministerial Regulation 33](https://www.ocs.go.th/searchlaw/law-index/item/13926) for the high-rise threshold.
- [Overture Maps Foundation](https://docs.overturemaps.org/attribution/) and © OpenStreetMap contributors for map context, extracted from the 2026-11-18.0 [PMTiles release](https://docs.overturemaps.org/examples/overture-tiles/). Map extrusions use source heights where available, then levels × 3.2 m, then an explicit 7 m fallback. The buildings, streets and water are locally bundled. Run `node scripts/fetch-context.mjs` to recreate the extract.
