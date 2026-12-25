# MissionWatch

**Space mission intelligence platform.** Explore upcoming and historical rocket launches, follow how launch schedules change over time and investigate evidence-based launch analytics.

**[missionwatch.jaghan.com](https://missionwatch.jaghan.com)**

![Mission Globe: a launch pad in 3D with the selected launch, its countdown and the launch window](docs/images/globe.png)

| Mission pages | Launch Intelligence | Analytics |
|---|---|---|
| ![A mission page with countdown, follow and calendar buttons](docs/images/mission.png) | ![Rocket success shares with 95% intervals](docs/images/intelligence.png) | ![Launches per year](docs/images/analytics.png) |

> **Status: complete as a free, serverless site.** A delay prediction model [waits for enough recorded data](docs/prediction-plan.md). Launches come live from [Launch Library 2](https://thespacedevs.com/llapi), mission imagery from the [NASA Image and Video Library](https://images.nasa.gov), and historical statistics from Jonathan McDowell's [GCAT](https://planet4589.org/space/gcat) (CC BY 4.0). The Spring Boot API stores launches and their schedule history in MySQL. A free GitHub Actions job records schedule changes for the public site, which also drive notifications for the launches you follow in your browser. The API is built and tested but not hosted, so the public site reads LL2 directly.

## Highlights

- **Dashboard:** the next launch with a live countdown, upcoming and recent launches, featured missions, and real launch statistics for this year and all time.
- **Launch Explorer:** search, status, provider and date filters, sorting, and grid or list views. Filter state lives in the URL, so views are shareable.
- **Mission detail:** the published mission timeline, sourced launch updates, vehicle specifications, webcasts, credited launch imagery and related NASA photos. Dates are shown only to the precision the source knows, and missing data is labelled *Unavailable*, never invented.
- **Mission Globe (`/globe`):** a full-screen MapLibre GL vector globe (OpenFreeMap tiles, recoloured to a night palette) laid out like a race calendar: a rail of launch cards, a panel for the selected launch (status, countdown, pad, rocket, orbit, and the launch window in your time or the pad's local time), and a camera that flies down to a tilted close-up of the pad with 3D buildings. Mission pages link to their pad. Loaded only on this page, with no map tokens.
- **Live Mission Control (`/live`):** Spaceflight Now, NASASpaceflight and SpaceX broadcasts side by side, an audio selector, YouTube Live Chat and the SpaceX discussion on X in a large 2×2 grid, plus a mission countdown and timeline from Launch Library 2. Third-party players load only after the viewer allows them, and a stream is marked *Live* only when the platform reports it.
- **Launch Intelligence:** postponements, how certain launch dates are, and rocket reliability with 95% intervals. No delay probability is shown until a model has been evaluated.
- **Schedule history:** mission pages list how a launch's date and status changed. A scheduled GitHub Actions job records the changes on the [`schedule-data`](https://github.com/JaghanVishwanathan/Mission-Watch/tree/schedule-data) branch, with no server. A date that only becomes more precise is never reported as a delay.
- **Analytics:** every orbital launch attempt since 1957: launches per year and month, provider volume and outcome distribution in Apache ECharts. Every chart has a table view, and success rates are withheld for small samples.
- **Rate-limit aware:** Launch Library 2 allows about 15 requests per hour per visitor, so responses are cached in the browser. When a refresh fails, the page shows the saved copy and labels it.
- **Transparency:** source and freshness on every block of data, licence credits, a data sources page that documents how source data is interpreted, and a clear split between measured, derived and estimated values.
- **Accessible and responsive:** keyboard navigation, a skip link, visible focus, status shown by icon and text (not colour alone), reduced-motion support, dark and light themes, and mobile layouts.

## How it works

```mermaid
flowchart LR
  LL2[Launch Library 2] --> Site
  NASA[NASA images] --> Site
  LL2 --> Collector[Schedule collector<br/>GitHub Actions]
  Collector --> SD[(schedule-data branch)]
  SD --> Site
  GCAT[GCAT launch history] --> Build[Weekly build<br/>GitHub Actions]
  Build --> Site[Angular site<br/>GitHub Pages]
  Admin[Admin dashboard] --> LD[(live-data branch)]
  LD --> Site
  API[Spring Boot API + MySQL<br/>built, not hosted] -.optional source.-> Site
```

Everything public runs on GitHub Pages and GitHub Actions, at no cost. Details: [docs/architecture.md](docs/architecture.md).

## Tech stack

| Area | Stack |
|---|---|
| Frontend | Angular 22 (standalone, zoneless, signals, `rxResource`), TypeScript, RxJS, SCSS design tokens, Apache ECharts, MapLibre GL JS, Vitest |
| Data sources | Launch Library 2 (live), NASA Image and Video Library (live), GCAT (build-time snapshot) |
| Backend | Java 25, Spring Boot 4.1 (Web MVC, Data JPA, Security, Validation, Actuator), Flyway, MySQL 9.7 (LTS), Caffeine, OpenAPI, Testcontainers, ArchUnit |
| Statistics | TypeScript in the browser: Wilson intervals, postponement analysis. Python modelling is [planned](docs/prediction-plan.md) |
| CI/CD | GitHub Actions (frontend CI, backend CI, Pages deploy, scheduled schedule collection), Docker |

## Repository layout

```text
frontend/missionwatch-web/   Angular application
backend/missionwatch-api/    Spring Boot API
data-science/                Pipeline, notebooks and models (planned)
docs/                        SRS, architecture, API, guides
deployment/docker/           Docker Compose for MySQL and the API
.github/workflows/           CI, Pages deployment and schedule collection
```

## Getting started

Prerequisites: Node.js 24 LTS. For the backend also JDK 25 and Docker.

```bash
cd frontend/missionwatch-web
npm ci
npm run data:history    # download GCAT and build public/data/launch-history.json (needed for Analytics)
npm start               # http://localhost:4200, reads Launch Library 2 directly
npm test -- --watch=false
npm run build
```

With the backend ([details](backend/missionwatch-api/README.md)):

```bash
docker compose -f deployment/docker/compose.yaml up -d mysql
cd backend/missionwatch-api && ./mvnw spring-boot:run      # http://localhost:8080/swagger-ui.html
cd frontend/missionwatch-web && npm run start:backend       # the app, reading from the API
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for conventions, checks and the branch workflow.

## Updating Live Mission Control for a launch

Streams, the mission and timeline corrections are edited in an admin dashboard, which saves to the `live-data` branch through GitHub's API. Nothing is redeployed, and visitors see a change within about 3 minutes. Until something is published, the page uses [`live-missions.json`](frontend/missionwatch-web/public/config/live-missions.json).

Setup, launch-day steps and security notes: [docs/live-streams.md](docs/live-streams.md).

## Documentation

- [Software Requirements Specification](docs/SRS.md)
- [Live Mission Control SRS](docs/live-mission-control-srs.md)
- [Architecture and roadmap](docs/architecture.md)
- [API](docs/api.md)
- [Delay prediction: data collection plan](docs/prediction-plan.md)
- [Running Live Mission Control (admin guide)](docs/live-streams.md)
- [Backend module](backend/missionwatch-api/README.md)

## Roadmap

| Phase | Scope | Status |
|---|---|---|
| 1 | Frontend foundation | ✅ |
| 2 | Launch Library 2, NASA media and GCAT history | ✅ |
| 3 | Interactive globe, now MapLibre GL (Story Mode removed; see architecture notes) | ✅ |
| 4 | Spring Boot backend, MySQL | ✅ Runs locally, not hosted |
| 5 | Schedule-change history, collected by GitHub Actions | ✅ (Python analysis moved to Phase 6) |
| 6 | Data science and ML (gated on data sufficiency) | 🔶 Statistics done; the model waits for data ([plan](docs/prediction-plan.md)) |
| 7 | Launch Intelligence, watchlists, notifications | 🔶 Done in the browser; accounts and email need a hosted backend |
| 8 | Deployment and portfolio polish | ✅ Frontend; the backend stays unhosted to keep the project free |

## Disclaimer

MissionWatch is an independent project. It does not replace official launch-provider announcements and does not provide safety advice.

## License

[MIT](LICENSE)
