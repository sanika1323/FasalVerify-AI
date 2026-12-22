# FasalVerify AI: Agricultural Intelligence Platform

Satellite-assisted crop-survey verification. AI flags **potential discrepancies**, and authorised officers make every decision.

The product is being built step by step, following `Docs/FasalVerify_AI_Master_Build_Prompt.md` and the geospatial master prompt.

| Step | Status |
|---|---|
| **1. Sign-up/sign-in, 3D Earth Explorer, workspaces (M1 + core of M2/M3)** | **This release** |
| 2. MapLibre 2D GIS Command Centre (M4) | Next |
| 3. Zone management: administrative, drawn, uploaded (M5) | Planned |
| 4. Data manager, uploads, metadata, validation, processing (M6–M8) | Planned |

The app ships with **no pre-loaded data**. There are no sample parcels, villages, seasons, demo accounts or pre-assigned roles. Everything is created by the people who use it.

---

## Run it locally (Windows)

Requirements: **Python 3.11+** and **Node.js 20+**, plus an **internet connection**. The 3D globe engine (CesiumJS) is downloaded on the first run, and satellite imagery and place search are online services.

```powershell
cd C:\FasalVerify-AI\app
powershell -ExecutionPolicy Bypass -File scripts\run-dev.ps1
```

Then open <http://localhost:8000>.

- Click **Create account**. The **first account** on a new installation becomes **Platform Administrator**, so that someone can manage users. Later sign-ups get **no role and no area**: people choose their geography, season and team inside the workspaces they create.
- To start completely fresh, stop the app and delete `backend\data\fasalverify.db`.

macOS/Linux: `sh scripts/run-dev.sh`.

---

## Platform overview (Workspaces → Projects)

FasalVerify AI is now a generic geospatial and AI platform. The hierarchy is **Platform → Workspace → Project → Datasets → Pipelines → Models → Results**. FasalVerify crop verification is the first **project template**; other templates are generic geospatial analysis and land-use/land-cover classification.

**Two independent ways to navigate**, sharing the same workspace and project state:
- **Sidebar** (collapsible, navy): Overview, Workspaces, Projects, Data Management, Geospatial Map, Processing Pipeline, AI Model Studio, Intelligence (with sub-items from the active project's configuration), Agentic AI, Reports, Settings, and platform administration.
- **Workflow widget** (floating, draggable, collapsible): renders the active project's configured stages. Each stage's completion is checked by the server against stored data, for example "a confirmed AOI exists" or "an approved crop-type model exists". The widget shows the next action and the pending requirements, and lets you go back to any stage without losing work.

**Projects keep their data separate.** Every dataset, AOI, job, model, verification run, agent run, approval and report belongs to one project. The browser sends the active project with each request (`X-Project-Id`), and the server checks that the project belongs to the workspace. Data created before projects existed was moved into a "General analysis" project.

**Templates** are in `backend/app/services/templates.py`. Each one declares:
- dataset roles (required or optional, with rules for recognising matching files);
- stages, with their dependencies and completion checks;
- model tasks;
- intelligence modules;
- whether the project uses agents.

A new project gets a copy of its template, so later template changes never alter an existing project. Yield estimation is marked **Planned (Phase 2)** and computes nothing.

### Walkthrough with the Amravati pilot data (`C:\FasalVerify-AI\Data\Amravati`)

1. **Projects → New project**: choose *Agriculture*, which uses the "FasalVerify AI — crop verification" template.
2. **Data Management**: drop these files:
   - the Sentinel-2 band files (B02–B12, SCL) and the Sentinel-1 `vv.tif` and `vh.tif`;
   - `Derived/parcels_…geojson`, `Derived/dcs_records_…csv` and `Derived/field_observations_…csv`;
   - the NASA POWER CSV.

   Each file is inspected on the server. The DCS records and field observations say they are synthetic, so they carry a **Synthetic** label everywhere they are used.
3. **Readiness & quality**:
   - **Stack into one scene**: first the Sentinel-2 bands (they are pre-selected), then the VV/VH pair. Band names and the 0.0001 reflectance scale are kept.
   - **Apply suggestions**: assigns parcels, DCS, field observations and weather to their roles.
4. **Geospatial Map → Area → Whole raster**: pick the Sentinel-2 scene, then **Confirm area**. You can also draw the area as a polygon, rectangle, circle or freehand shape, or use an uploaded boundary.
   - The map shows the raster at its real position, the 845 parcels, and later the estimated crop and verification outcome layers with a legend.
   - Map tools: identify (click a parcel), measure distance or area, and export the view as PNG.
5. **Processing Pipeline → Parcel feature engineering**: computes 34 features per parcel (described below).
6. **AI Model Studio**:
   - Train a *crop type* model (Random Forest). You can also train *sown status*.
   - Review the cross-validation, confusion matrix and feature importance.
   - **Approve** the version, with a note.
7. **Intelligence → Crop intelligence → Run predictions**, then **Crop verification → Run verification**.
8. **Agentic AI → Start agent run**:
   - The Supervisor routes the work through the Orchestrator, Crop Intelligence, DCS Reconciliation and Field Investigation agents.
   - The field worklist waits for **District Officer approval**.
   - After approval, the Reporting Agent prepares the report.
9. **Reports**: the detailed HTML report (open it and print or save as PDF), the CSV files, and exports of datasets, models and the workflow.

The **Soil** TIFFs in the pilot folder have no pixel data: they declare a world-wide grid, but every data strip is empty. The app reports this clearly and does not use them. Re-export them clipped to 77.615–77.661 E, 20.896–20.936 N.

### The AI model (FasalFusion): what is used and how it is trained

- **Algorithm**: Random Forest (scikit-learn).
  - 300 trees, square root of the number of features at each split, minimum 2 samples per leaf, balanced class weights.
  - This is what the Agentic AI architecture specifies ("Random Forest / XGBoost").
  - Histogram gradient boosting is offered as the XGBoost-style comparison, without adding the `xgboost` dependency.
- **Separate models per task**: crop type, sown status and growth stage.
- **Features per parcel** (zonal means and spreads inside each parcel polygon):
  - Sentinel-2 L2A reflectance, B02–B12, using the scale read from the file.
  - Pixels that SCL classes as cloud, shadow, cirrus or snow are excluded.
  - Optical indices: NDVI, NDRE, NDMI, NDWI, BSI and EVI.
  - Sentinel-1 VV and VH in dB, the VH−VV ratio and RVI.
  - The weather is a single point, so it is kept as context and not used as a model feature.
- **Labels**: geotagged field observations, joined by `parcel_id`.
  - DCS declarations are never used as training labels, because they are what the model is checked against.
  - Parcels with less than 60 % valid pixels are excluded.
- **Validation**: spatial block cross-validation. Parcels are grouped into ~1 km blocks, and whole blocks are held out together.
  - The app reports accuracy, balanced accuracy, macro-F1, Cohen's κ, per-class precision and recall, the confusion matrix, and accuracy by confidence band.
  - On the synthetic pilot labels the crop model reaches about 0.73 accuracy. That shows the pipeline works. It is **not** a real-world accuracy.
- **Registry and release**:
  - Each version is stored with its SHA-256, parameters, features and lineage.
  - Only a version **approved by a person** (Owner, Administrator or Agriculture Officer, with a note) can produce estimates.
  - Approving a version retires the previous one. The checksum is verified again before every prediction.
- **Recommended for production**:
  - A season time series: monthly Sentinel-2 and Sentinel-1 composites from sowing to harvest.
  - At least 50–100 field observations per crop, spread across villages.
  - Retraining every season, with the previous season held out.
  - A crop calendar for the district.

### Agentic AI: implementation of the architecture document

| Document | Implementation |
|---|---|
| Supervisor (FasalAgent) routes work, manages retries, escalates failures | `services/agents.py::_execute`. It plans and routes, makes up to 3 attempts per tool with back-off, and escalates to a person with a clear message. |
| Orchestrator: checks that required outputs exist; retries; time limits | Tools `project.status` and `pipeline.latest`. It runs approved predictions and verification only when they are missing or stale. Each tool has a 600 s limit. |
| Crop Intelligence: evidence-based summaries in English and Marathi | Reads stored FasalFusion and FasalHealth outputs plus the weather indicators, and fills English and Marathi templates. There is no LLM, so the agent writes no numbers itself. |
| DCS Reconciliation: discrepancy evidence; never declares a record incorrect | Summarises cases and collects evidence. The FasalTrust gateway blocks wording such as "fraud". |
| Field Investigation: prioritised worklists routed for District Officer approval | Builds a worklist with inspection instructions and a nearest-neighbour visiting route. The run **waits** until the approval decision. Talathis record observations; officers record outcomes. |
| Reporting: detailed village/district reports, PDF/CSV drafts | Produces an HTML report (print it to PDF) and three CSV files. The report is a draft until it is approved. |
| FasalTrust: permissions, approved tools, approvals, tamper-evident audit | Each agent has its own list of allowed tools, and calls run with the signed-in user's role. Every output is stored with its SHA-256, and every tool call is written to the hash-chained audit log. |

Agents never classify imagery, compute indices, create scores or edit DCS records. Optical indicators are shown as unavailable when cloud cover or the data does not allow them. Mixed cropping, low confidence and unmapped crops give an *Inconclusive* outcome. Small parcels and parcels with too few valid pixels give *Not assessable*.

## Map tools (inside the Geospatial Map)

The map page has its own floating **map-tools** panel for data, the area of interest, raster processing and results. It is separate from the project workflow widget.

**Workflow:** WORKSPACE → DATA → AREA → CONFIGURE → PROCESS → RESULTS.
- **Progress indicator.** The bar at the top of the widget shows where you are. A step becomes clickable once what it needs exists.
- **Moving and resizing.** Drag the widget by its header. Use the corner button to switch between compact and expanded.

**1. Workspace**
- **Create new:** enter a name, description and study region. Choose Single or Multi-region, then the country, state and districts (from the geography service). Coordinates are optional.
- **Open existing:** pick a workspace from your list.
- The map then flies to the region and draws its boundary.

**2. Data**
- **Accepted files:** GeoTIFF/TIFF, GeoJSON, GeoPackage, zipped Shapefile, CSV and XLSX (detects lat/lon columns), and JPG/PNG photos (reads EXIF GPS).
- **How to upload:** drop files on the widget or anywhere on the map. Several files can upload at once, with progress shown for each.
- **What the server reads from each file:**
  - from rasters: CRS, extent, dimensions, resolution, bands, NoData and data type;
  - from vectors: feature counts and attributes.
- **Nothing is assumed from the file name or extension.** A TIFF without georeferencing is labelled as such and is not placed on the map.
- **On the map:** rasters appear at their true position as a preview reprojected to Web Mercator. Finer-resolution rasters are drawn above coarser ones.

**3. Area of interest**
- **How to define it:** draw a polygon or a rectangle, or use a polygon from an uploaded boundary file.
- **Editing:** drag the vertices, drag a midpoint to add a vertex, or Alt-click a vertex to delete it.
- **Shown for the area:** its size, bounding coordinates, and how much of each raster it covers.
- **Confirming:** processing is refused until the area is confirmed (HTTP 422 `aoi_not_confirmed`). Changing the geometry clears the confirmation.

**4. Configure**
- **Choose:** which datasets to process, the reference grid, the output resolution and the resampling method.
- **Optional index:** a normalised-difference index, (A − B)/(A + B), for example NDVI from NIR and Red. Band meanings are only suggested from band names that are stored in the file.
- **Checks:** CRS, alignment and NoData compatibility are checked before the run.
- **Presets:** the configuration can be saved as a preset.

**5. Process**

A real background job runs seven stages:
1. Validation
2. AOI clipping
3. Spatial alignment
4. Quality checks
5. Raster processing
6. Feature extraction
7. Preparation

How the job runs:
- **Progress:** the percentage, the stage durations and the log are written by the server and polled. No progress is simulated.
- **Cancelling:** you can cancel a running job.
- **After a restart:** a job interrupted by a server restart is marked as failed.

**6. Results**
- **Run summary:** duration, valid-pixel share per dataset, index statistics, and the share of pixels in each value range. These are measurements, not crop or health labels.
- **Output files:** a clipped GeoTIFF per dataset, aligned GeoTIFFs, the index GeoTIFF, the AOI as GeoJSON, and a manifest with SHA-256 checksums.
- **Viewing and downloading:** switch between the original and processed data, show any single output on the map, or download it.
- **Source files:** your uploaded files are never modified.

**How the processing engine works**

The engine is in `backend/app/geo/` and is written in pure Python with numpy and tifffile.
- **Supported CRSs:** WGS 84, Web Mercator and UTM (WGS 84) zones.
- **Rasters in any other CRS** are rejected with a clear message asking you to reproject them.
- **Compression:** LZW- and JPEG-compressed TIFFs need `imagecodecs`. It is listed in `requirements.txt` and is installed by `run-dev.ps1`.
- **Where files are stored:** `backend/data/files/workspaces/<id>/` (set with `FV_STORAGE_DIR`).
- **Size limits:** uploads are limited by `FV_MAX_UPLOAD_MB` (default 4096). The clip window is limited by `FV_MAX_CLIP_MB` (default 1536).

**Basemaps**
- Satellite: Sentinel-2 cloudless by EOX.
- Streets: OpenStreetMap.
- Terrain: OpenTopoMap.
- An optional Esri place-labels layer.
- Use your own or keyed tile providers in production.

**Not built yet:** satellite provider connectors (Pixxel, Sentinel-1/2) and crop-verification analysis. "Continue to analysis" says so.

## What Phase 1 · Workspace Hub adds

**Application shell (light theme by default)**
- Light design system: background `#F4F7FB`, white surfaces, navy sidebar `#142B50`, primary blue `#2864DC`, cyan `#24B9D0`, AI indigo `#7167D9`. Dark theme still available.
- **Collapsible navy sidebar** in four groups: Workspace, Data Intelligence, Verification, Governance, plus Administration for admins. Collapsed, it shows icons with tooltips. The footer shows your name, role and organisation, with Profile and Logout.
- **Header:** breadcrumb (Home / page), search (Ctrl/⌘ K), organisation, notifications, a **theme-settings gear** and the profile menu.
  - The gear opens light/dark/system previews, ambient background effects, reduce motion and language.
- **Effects:** animated aurora in the sidebar, flowing header line, drifting background glow, page transitions, count-up statistics, card spotlight and lift, boundary outlines that draw themselves.
  - All effects switch off with *Reduce motion* or the operating-system setting.
- Modules that aren't built yet (GIS Command Centre, Data Uploads, Dataset Registry, Satellite Observations, Crop Intelligence, DCS Verification, Investigation Cases, Reports, FasalAgent, FasalTrust) open a **"Coming soon" page** that says what they will do. They show no sample or simulated data.

**After sign-in** you land on the **Earth Explorer**, now inside the shell.

**Workspace Hub** (`/#/workspace-hub`)
- Welcome header with **Create Workspace**.
- Counts from the server: total, active, draft, archived.
- Workspace cards showing:
  - real boundary outline, status, country/state and districts, season and year, type;
  - zones, datasets and members, last updated;
  - **Open Workspace** (or **Continue setup** for drafts).
- Card menu: **Edit**, **Duplicate**, **Archive/Restore**, **Delete**. Delete is for the owner, only for drafts or archived workspaces, and asks for confirmation.
- Search, status tabs, state and season filters, and sort by recently modified or A–Z.
- **Recent activity** from the audit trail ("You created …", with the time).
- When you have no workspaces: *"Your intelligence journey starts here."* No workspace is ever created automatically.

**My Workspaces** (`/#/workspaces`): the same cards, filters and sorting for all your workspaces.

**Create Workspace in two steps**
1. **Basic information:** name (required), description, season (Kharif / Rabi / Zaid / All Seasons), year, and type (single or multi region).
   - **Save as draft** stores it without a geography.
   - **Continue** opens step 2.
2. **Geography on the globe:** pick real OpenStreetMap boundaries, then **Finish workspace** (it becomes active) or **Save draft**.

Duplicate clicks are blocked, and errors appear next to the field they concern.

**Old databases:** migration `0003` deactivates the old `@fasalverify.demo` sample accounts automatically. For a completely clean start, stop the app and delete `backend\data\fasalverify.db`.

## What Step 1 delivers

**After sign-in: the Earth Explorer** (`/#/earth`)
- **Opening sequence.** Fade from black, letterbox bars, the "FasalVerify AI · Earth Explorer" title, and a camera flight from deep space down to your workspace (or, on first use, to your own longitude, worked out from your browser's time zone).
- **CesiumJS 3D Earth:**
  - realistic **Sentinel-2 cloudless** imagery;
  - **real-time day/night lighting** from the actual sun position, with **NASA Black Marble city lights** on the night side;
  - atmosphere and stars.
- **Rotation.** Earth turns slowly when you're not interacting and pauses while you explore. There is a toggle.
- **Satellites.** Two satellites on sun-synchronous orbits trail glowing tracks, with a sensor beam and a scanning footprint on the ground. These are *illustrative animations, not live satellite tracking*.
- **Controls:** home, zoom in/out, my location, rotation on/off, day-night lighting on/off, full screen.
- **Place search.** Search countries, states, districts, talukas, villages or `lat, lon` coordinates, with suggestions, keyboard navigation and recent places.
- **Selecting a place:**
  - the camera flies to its real boundary, which is highlighted, and its label fades in;
  - an information panel shows the level, parents, centre, extent and source;
  - you can go **up a level**, **show the areas inside**, **create a workspace here** or **add it to the current workspace**.
- **Breadcrumb** (Earth › India › Maharashtra › Nagpur …) and a live coordinate and altitude readout.

**Workspaces**
- **5-step creation wizard:**
  1. Basics: name, description, purpose, icon.
  2. Geography: single or multi-region. Drill down country → state → district → taluka → village, or search; the globe follows as you choose.
  3. Your role and team.
  4. Season and monitoring period.
  5. Review.
- **Creator becomes Workspace Owner.** This is decided by the server. Members get one of: Administrator, GIS Analyst, Agriculture Officer, Field Verification Officer, AI/Data Analyst, Auditor. All permissions are checked on the server.
- **Switcher.** Change workspace from the top bar, sorted by most recently opened. Each workspace **remembers its own camera view** and flies back to it.
- **Manage panel:**
  - rename, edit the description, purpose and season;
  - add or remove areas, and switch between single and multi-region;
  - add members, change their roles, remove them;
  - activity history;
  - duplicate the configuration; archive and restore;
  - delete (owner only, after archiving).
- Every change is written to the hash-chained audit trail.

**Geography service** (`/api/v1/geo/*`)
- Places are resolved on demand from **OpenStreetMap**:
  - Photon for search;
  - Nominatim for boundaries (rate-limited to 1 request/second);
  - Overpass for the areas inside a region.
- Places are cached locally under **stable IDs** such as `osm:R1950884`. Nothing is hard-coded.
- Level names per country (e.g. India's "Taluka / Tehsil") are in `backend/app/geo_levels.json`, which you can edit to add countries.

**Kept from earlier:** secure sign-in with MFA, sessions, lockout and CSRF protection; the cinematic sign-in page; user, role, data-source, audit and system-health administration; settings. Modules that need real crop, parcel and case data are **hidden** until their data pipelines exist.

### Attribution and licences
- Map data © OpenStreetMap contributors (ODbL).
- Sentinel-2 cloudless 2020 by EOX IT Services GmbH (contains modified Copernicus Sentinel data). **CC BY-NC-SA 4.0, non-commercial use.** A commercial deployment needs a different imagery licence or provider; change `IMAGERY` in `frontend/src/earth/globe.ts`.
- Night lights: NASA Black Marble via NASA GIBS.
- CesiumJS (Apache 2.0). Fonts: Inter and Montserrat (SIL OFL).

---

## Tests

```sh
cd backend && pytest -q
```

There are 37 API tests. They cover:
- sign-up assigning no role or area;
- first-account-becomes-administrator on an empty installation;
- geography search, hierarchy and boundaries;
- workspace creation and validation;
- roles and permission enforcement;
- map-state saving, geography scope and members;
- duplicate, archive, restore and delete;
- isolation from non-members;
- plus the earlier authentication and administration tests.

The tests never use the internet. They use a small local place file (`tests/fixtures/geo.json`, simple squares, **test-only**). The older parcel, case and dashboard modules are tested against generated records in `tests/sample_data.py`, which **only ever loads into throw-away test databases**.

---

## Stack notes (read this)

| Specified | In this build |
|---|---|
| React, TypeScript, Tailwind | ✓ |
| Vite | esbuild (`frontend/build.mjs`) |
| CesiumJS | ✓ installed by `npm install` on first run, loaded at runtime from `/cesium` |
| MapLibre GL JS | Step 2 |
| FastAPI | Starlette with a typed route layer (`backend/app/http.py`) |
| PostgreSQL/PostGIS, SQLAlchemy, Alembic | SQLite by default (PostgreSQL adapter included, not yet exercised); boundaries are stored as GeoJSON |
| shadcn/ui, Framer Motion, TanStack Query, Zustand, React Hook Form | Equivalent in-house components, CSS animation, a small query cache and store |
| GDAL, Rasterio, GeoPandas, Redis, Celery, S3 | Step 4 (uploads and processing) |

The development environment used to build this had no package-registry access. That is why some libraries were substituted, and why **CesiumJS, satellite imagery and live place search have not been run end to end there**. The globe integration was exercised against a stand-in that checks every API call. Your PC downloads the real CesiumJS on first run.

---

## Deploy (Docker)

```sh
cp .env.example .env     # set FV_SECRET_KEY, POSTGRES_PASSWORD, FV_DATABASE_URL, FV_GEO_CONTACT
docker compose up -d --build
```

Put TLS in front of the app. Production cookies are `Secure`. The Docker files have not yet been built and tested.

## Project layout

```
backend/app/
  api/projects.py        geography + workspace endpoints
  services/geo.py        OpenStreetMap provider, caching, boundary simplification
  geo_levels.json        administrative level names per country
  migrations/            0001 core schema, 0002 geography cache + workspaces
frontend/src/
  earth/                 Earth Explorer: globe.ts (Cesium), EarthExplorer, Wizard, Manager, data, parts
  pages/                 sign-in, administration, settings
```
