# Architecture

This document tracks how MissionWatch is built. The requirements live in [SRS.md](SRS.md).

## System overview (target)

```text
                    External Data Providers
                ┌────────────┼─────────────┐
          Launch Library    NASA      Weather / News
                └────────────┼─────────────┘
                             ▼
                    Spring Boot Backend
             REST API · Data Cache · Scheduled Jobs
                             ▼
                        MySQL
                 ┌───────────┴───────────┐
                 ▼                       ▼
           Angular Frontend       Python ML Service
```

Principles (SRS §3.2): separate the presentation, business-logic and data-processing layers. Keep credentials on the server. Normalise third-party data into internal models, and cache it. Keep model outputs traceable to a model version. Keep the core experience working when optional integrations fail.

## Current state: Phase 6 statistics, and the browser part of Phase 7

The Angular frontend and the Spring Boot API both exist. Every launch source sits behind the `LAUNCH_DATA` injection token, and a build-time environment picks one:

| Environment | Command | Launch data from |
|---|---|---|
| `environment.ts` (default, production) | `npm start`, `npm run build` | Launch Library 2, directly from the browser |
| `environment.backend.ts` | `npm run start:backend` | The MissionWatch API at `http://localhost:8080` |

The public site stays on direct LL2 unless the API is hosted. Feature code is identical in both modes.

## Frontend

```text
Browser
├── Launch Library 2 ──► RequestCache (localStorage + memory) ──► LL2 mapper ──► Launch models
│     upcoming / previous lists (mode=normal), mission detail (mode=detailed)
├── NASA Image and Video Library ──► RequestCache ──► keyword-matched imagery
├── raw.githubusercontent.com, schedule-data branch ──► RequestCache ──► schedule history
└── data/launch-history.json (GCAT snapshot, built at deploy time) ──► analytics records
```

```text
frontend/missionwatch-web/
├── scripts/build-history.mjs   Downloads GCAT and writes public/data/launch-history.json
├── scripts/collect-schedule.mjs   Records schedule changes (run by GitHub Actions)
└── src/app/
    ├── core/
    │   ├── models/            Normalised domain models (mirror SRS §9 entities)
    │   ├── data/
    │   │   ├── backend/       BackendLaunchDataService (MissionWatch API adapter)
    │   │   ├── ll2/           LL2 types, validating mapper, LiveLaunchDataService
    │   │   ├── history/       GCAT snapshot decoder and repository
    │   │   ├── media/         NASA imagery search
    │   │   ├── schedule/      Recorded schedule changes (schedule-data branch)
    │   │   ├── cache/         RequestCache: TTL, stale fallback, in-flight sharing
    │   │   ├── mock/          Demo dataset (tests and offline work)
    │   │   └── errors.ts      DataSourceError and user-facing messages
    │   ├── state/             ThemeService
    │   └── util/              Time, precision, status and schedule helpers
    ├── shared/ui/             Reusable presentational components
    ├── layout/                App shell
    └── features/              One lazy-loaded route per primary page (SRS §10.2)
        └── globe/             Mission Globe: page, site grouping (globe-util),
                               renderer interface, and the only MapLibre GL import
```

### Key decisions

| Decision | Rationale |
|---|---|
| Angular 22, standalone, zoneless, signals, `rxResource` | Current Angular defaults. Resources give loading, error and reload states for free, and cancel stale requests. |
| `LAUNCH_DATA` injection token | The demo, live and (later) backend adapters are interchangeable. Features depend only on the interface. |
| Browser cache in front of LL2: 15 min for lists, 30 min for details, stale copies kept up to 7 days | LL2 allows about 15 anonymous requests per hour per visitor. One visit typically makes 2 to 4 requests. When a refresh fails, the page shows the saved copy and labels it (NFR-02). |
| Search and filters run locally over the cached upcoming and previous windows | Required by FR-02, and costs no extra requests. |
| Mission pages show the cached summary first, then upgrade to the detailed record | The page appears instantly. If the detailed request is rate limited, the summary stays on screen with a warning. |
| Analytics read a build-time GCAT snapshot, not LL2 | Full history (about 7,400 launches) would need around 75 rate-limited requests. GCAT is complete and CC BY 4.0, and the snapshot is about 60 KB gzipped and loaded only on demand. |
| The mapper validates and skips bad records, and the skipped count becomes a warning | One malformed record never breaks a page (SRS §5.7). |
| Date precision is preserved, and countdowns show only for exact times | LL2 often knows only the day or month. Inventing an hour and minute would misinform. |
| `DataResponse<T>` wraps every payload with `DataMeta` (source, refresh time, stale flag, warnings) | Freshness and provenance are visible wherever data is shown (SRS §5.7, §8.2). |
| Every feature route is lazy-loaded, and ECharts loads only in the analytics chunk | NFR-01 performance. |
| MapLibre GL JS sits behind a `GlobeRenderer` interface (`features/globe/globe-renderer.ts`); only `maplibre-globe-renderer.ts` imports it, through a dynamic import | MapLibre (~240 kB gzipped) loads only when the globe is shown; its worker and CSS are copied/emitted by `angular.json` and loaded at runtime. The page and its tests work against the interface, using a fake renderer in jsdom. If WebGL is unavailable, the launch cards still work. |
| The globe uses OpenFreeMap's `dark` vector style, recoloured at load (`transformStyle`) to a night palette with 3D buildings | Clean, Mapbox-quality vector maps with no account, token or usage limits, and nothing secret in the frontend. Replaced CesiumJS + raster tiles (Dec 2026), which looked dated and cost a 4 MB chunk. OpenStreetMap/OpenMapTiles attribution is shown on the map and on the data sources page. |
| Mission Story Mode (FR-05) and flight paths are not shown | An earlier version drew illustrative ascent paths from the orbit label; they were misleading (e.g. Vandenberg launches drawn heading north-east over land), so Story Mode was removed. Paths return only if a source publishes real trajectories. |

### Schedule history without a server (Phase 5)

```text
collect-schedule.yml (scheduled) ──► collect-schedule.mjs ──► Launch Library 2 (one request, nearest 100 launches)
        └── commits only changes ──► schedule-data branch: launches/<id>.json, dataset.json (all launches), README.md (data quality report)
```

- An observation is added only when the time, status or **date precision** changed. Existing observations are never edited, and the branch's commits are the dataset's versions.
- Precision matters: "March" becoming "14 March, 10:00" is not a delay. `describeShift` (`core/util/schedule.ts`) shows a shift only when both dates are known at least to the day.
- A rate limit or outage records nothing and the next run tries again. An unexpected response fails the run, so it is noticed.
- Only the `ll2` build reads the branch (`ScheduleHistoryService`). The backend serves its own `launch_snapshot` history.
- The job is scheduled twice an hour, but GitHub delays or skips many runs (at first about one every five hours), and pauses them after 60 days without repository activity. Re-enable them on the workflow's page.
- **To do before hosting the backend:** `launch_snapshot` does not store date precision. Add it in a new migration and compare it in `SnapshotService`.

### Launch Intelligence (Phase 6)

- `/intelligence` computes everything in the browser from `dataset.json` and the GCAT snapshot. The rules are plain functions in `core/util/schedule-analysis.ts`, `reliability.ts` and `statistics.ts`.
- Results are measured up to the last recorded observation, not the current time, so a stopped collector cannot make launches look punctual.
- Shares are withheld for fewer than 10 cases and otherwise shown with a 95% Wilson interval.
- There is no prediction model. The definition of "postponed", the minimum data and the evaluation rules are in [prediction-plan.md](prediction-plan.md).

### Live settings and the admin dashboard

```text
/<hidden address> (features/admin) ──► GitHub API ──► live-data branch: live.json
/live ◄── GitHub API (else raw file, else shipped live-missions.json), every 90 s while visible
```

- The GitHub token is the only protection. It is kept in `sessionStorage` because `/live` runs YouTube and X scripts on the same origin; `EmbedScripts` deletes it from a tab before loading them.
- A publish names the file version it replaces, so a concurrent change causes a conflict instead of being overwritten.
- Timeline corrections (`TimelineOverride`, rules in `features/live/live-util.ts`) belong to one launch and expire after 12 hours. The page states that MissionWatch set them.
- Guide: [live-streams.md](live-streams.md).

### Watchlist and notifications without accounts

- `WatchlistService` keeps up to 50 launches in `localStorage`, with a small copy of each. Nothing leaves the browser, so lists are not shared between devices.
- `AlertsService` compares the recorded schedule history with the time a launch was followed. Each observation has one stable alert ID, so alerts are not repeated. It never calls Launch Library 2.
- Reminders appear during the last 24 hours before an exact time. Everything appears only while the site is open.

### Known limits of the browser-only mode

- Schedule history starts when the collector was first merged and covers the nearest 100 upcoming launches.
- Explorer search covers the next 40 and the last 40 launches.
- GCAT and LL2 name providers differently, so the two datasets are not joined record by record.

## Backend (`backend/missionwatch-api`)

Java 25, Spring Boot 4.1, MySQL 9.7 (LTS), Flyway, Caffeine, springdoc-openapi. Run and configuration instructions are in the [module README](../backend/missionwatch-api/README.md).

```text
Launch Library 2 ──► Ll2Client (rate budget) ──► Ll2Mapper ──► LaunchStore ──► MySQL
     ▲ every 15 min (upcoming) / 1 h (previous)        │            ├─ launch (+ document json, source_payload json)
     └── Ll2RefreshJob                                 │            ├─ provider, rocket, launch_site
                                                       │            ├─ launch_snapshot   (FR-07)
                                                       └─ invalid → skipped, counted     └─ data_refresh      (freshness)

HTTP GET /api/** ──► Controller ──► Service (Caffeine cache) ──► Repository ──► { data, meta }
```

```text
com.jaghan.missionwatch
├── common/       ApiResponse {data, meta}, DataMeta, ApiError, GlobalExceptionHandler
├── config/       Typed settings (missionwatch.*), security and CORS, caching, scheduling
├── launch/       LaunchController, LaunchService (read), LaunchStore (write), LaunchSearch
│   ├── model/        LaunchView (= frontend Launch), LaunchStatus
│   └── persistence/  JPA entities, repositories, search specifications
├── provider/     Providers: entity, upsert, GET /api/providers
├── snapshot/     Schedule snapshots: change detection and history
├── freshness/    Refresh log and the freshness metadata built from it
└── ingest/ll2/   The only code that knows LL2: client, records, mapper, refresh job
```

### Key decisions

| Decision | Rationale |
|---|---|
| Package by feature, with rules enforced by ArchUnit (`ArchitectureTest`) | No cycles between features, controllers never touch repositories, and LL2 types never leave `ingest.ll2`. A future source (NASA, news) is a sibling adapter. |
| The API serves the frontend's `Launch` shape as-is | The Angular backend adapter is a thin HTTP wrapper. The Java mapper is a port of `ll2-mapper.ts`, with the same test cases. |
| `launch.document` (JSON column) holds the normalised view; relational columns hold what is filtered, sorted or joined | Rich, mostly-optional mission data without dozens of tables, while search stays in SQL. `source_payload` keeps the raw record for traceability and re-mapping. |
| Snapshots are written only when time or status changes | Repeated refreshes are idempotent (NFR-02), and the table becomes the FR-07 dataset for Phases 5–7. |
| One shared, sliding hourly budget for every LL2 call | The scheduled jobs use about 5 of LL2's ~15 anonymous requests per hour. On-demand lookups cannot exhaust the rest. |
| A failed refresh keeps stored data, records the failure and marks responses `stale` | The site keeps working when LL2 is down, and says so (NFR-02). |
| Flyway owns the schema; Hibernate only validates it | Migrations are versioned and repeatable. A mismatch fails at start-up, not in production queries. |
| MySQL 9.7 LTS, times as `DATETIME(6)` in UTC (`connectionTimeZone=UTC`, `hibernate.jdbc.time_zone=UTC`) | MySQL has no time-zone-aware timestamp type, so UTC is pinned at the connection and in Hibernate rather than left to server settings. |
| Testcontainers MySQL in tests, not H2 | JSON-column and UTC timestamp behaviour are tested on the real database. |

## Roadmap

| Phase | Area | Status |
|---|---|---|
| 1 | Frontend foundation | Done |
| 2 | Real data integration (Launch Library 2, NASA media, GCAT history) | Done |
| 3 | Interactive globe (MapLibre GL; was CesiumJS) | Done (Story Mode removed) |
| 4 | Spring Boot backend, MySQL, Flyway | Done (runs locally, not hosted) |
| 5 | Schedule-change history via GitHub Actions | Done (Python analysis moved to Phase 6; analytics API waits for hosting) |
| 6 | Data science and ML (gated on data sufficiency) | Statistics done; model waits for data ([plan](prediction-plan.md)) |
| 7 | Launch Intelligence, watchlists, notifications | Done in the browser; accounts and email need the hosted backend |
| 8 | Deployment and portfolio polish | Done for the frontend; the backend is not hosted, to keep the project free |

## Deployment

- **Frontend:** GitHub Pages, built by `.github/workflows/deploy-pages.yml`, which first runs `npm run data:history` and then builds with `--base-href /`, since the site is served from the root of `missionwatch.jaghan.com`. It runs on every push to `main` and weekly, so the GCAT snapshot stays current. `scripts/static-pages.mjs` then writes one HTML file per fixed page, so each answers with status 200 and has its own title, description and link preview, plus `sitemap.xml`, `robots.txt` and `404.html`. Mission pages are served through `404.html`: they work in the browser, but with status 404 and a general link preview. A new fixed route must be added to `PAGES` in that script (a test checks it).
- **Backend and database:** built and tested by `.github/workflows/backend-ci.yml` (including the container image), but not hosted yet. If it is hosted later, it needs a Java-capable host and managed MySQL; the `Dockerfile` and `deployment/docker/compose.yaml` are the starting point. GitHub Pages can only serve static files.
