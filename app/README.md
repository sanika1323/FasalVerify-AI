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
