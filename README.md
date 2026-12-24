# EVAKUATOR — 108 Golden-Hour Emergency Response Platform

> **Non-Clinical Simulation Prototype Disclaimer:** EVAKUATOR is a research and engineering simulation prototype built for demonstration and architectural evaluation. While geospatial routing uses real OpenStreetMap South India infrastructure and real Project OSRM road corridors, triage classification models use synthetic clinical training cohorts and archived public benchmarks (with synthetic traffic/weather defaults). This platform is **not clinically validated**, **not a certified medical device**, and **not certified for real-world emergency dispatch, triage, or medical diagnosis**. Every automated output is strictly decision-support only; final clinical decisions remain with qualified medical professionals. **For real emergencies in India, always dial `108` or `112`.**

## Live Cloud Deployment

| Service | Production URL / Infrastructure |
| --- | --- |
| **Live Web App (Vercel)** | [https://emergencyevacuator.vercel.app/](https://emergencyevacuator.vercel.app/) |
| **Live REST + WebSocket API (Render)** | [https://evakuator-backend.onrender.com](https://evakuator-backend.onrender.com) |
| **Live Clinical/CV/Voice ML Service (Render)** | [https://evakuator-ml.onrender.com](https://evakuator-ml.onrender.com) |
| **Cloud Spatial Database** | Supabase PostgreSQL + PostGIS (`eu-west-1` Ireland, seeded with `20,481` South India hospitals & `626` `108` units) |

> **Cold-Start Note:** Render Free Tier services spin down after 15 minutes of inactivity and may take ~30–50 seconds to wake up on the first request.

---

## Engineering Vision: Reclaiming India's Golden Hour

In acute trauma, cardiac arrest (`STEMI`), and stroke, survival drops sharply when minutes are lost between silos along India's emergency response chain:

```text
Citizen SOS  →  108 Dispatch  →  Ambulance Driver  →  Paramedic  →  Hospital ER
```

Traditional workflows lose critical time to duplicate bystander calls, wrong ambulance-tier assignment, hospital gate refusals (*"No ICU bed available"*), red-signal junction delays, 4G highway dropouts, post-arrival billing checks, and verbal handoffs.

**EVAKUATOR eliminates these 5 ground-level bottlenecks 100% deterministically** using internal clinical rules, statistical prediction sets, computer vision, regex NLP, and PostGIS spatial algorithms—with **zero dependency on paid external cloud AI APIs**:

| # | Ground-Level Bottleneck | EVAKUATOR Deterministic Solution |
| --- | --- | --- |
| **1** | **Duplicate bystander panic calls & weak-network drops** | `200m / 10-min` Haversine spatio-temporal clustering (`SOSAnchor`) increments witness count **before** dispatch fires, paired with `EN / TE / HI` voice & quick-symptom SOS. |
| **2** | **Wrong ambulance tier (`BLS` vs `ALS`) & hospital gate refusals** | PostGIS `GIST` `KNN (<->)` capability & surge routing across **20,481 real South India hospitals** and **626 staged `108` units** with atomic **20-minute ICU Bed-Hold locks** and `< 2s` diversion auto-reroute. |
| **3** | **Red-signal junction delays & highway 4G dead zones** | Real **OSRM street-level routing** (deterministic Haversine fallback), **800m traffic-signal Green-Corridor lookahead pre-alerts**, and an **IndexedDB idempotent offline outbox**. |
| **4** | **Clinical under-triage risk** | Deterministic **Royal College `NEWS2` + `Shock Index` safety floor** (**`0 / 260`** critical under-triage), **Split-Conformal ESI prediction sets** (`95.75%` coverage), and **local OpenCV scene hazard analysis**. |
| **5** | **ER billing gate delays & verbal handoff loss** | En-route **`PM RAHAT (₹1.5L)` / `Aarogyasri` / `ABHA` pre-clearance**, automated ER prep checklists (`Cath Lab`, `Stroke CT`, `O-Neg Blood`), and **SHA-256 hash-chained `SBAR` digital handoffs**. |

---

## Real-World References, Clinical Standards & Original Data Sources

### Indian EMS & Public Health Schemes
- **`108 EMRI` (Emergency Management and Research Institute):** ALS/BLS fleet tiering, equipment matching (ventilator/defibrillator), and pre-hospital ambulance staging architecture.
- **`112 ERSS` (Emergency Response Support System):** Unified multi-channel citizen emergency intake workflow and rapid incident tracking concepts.
- **`PM RAHAT` (Government of India):** Cashless road-accident victim Golden-Hour treatment scheme reference (up to ₹1,50,000 / 7 days) modeled in en-route pre-clearance (`POST /api/preauth`).
- **Telangana `Rajiv Aarogyasri` / `AB-PMJAY`:** State & national tertiary trauma/cardiac empanelment pre-check framework.
- **`ABDM` (`ABHA` Health ID):** Ayushman Bharat Digital Mission health identifier support inside private citizen profiles and optional SOS details.

### Clinical & Handoff Standards
- **Royal College of Physicians `NEWS2` (2017):** National Early Warning Score 2 physiological scoring chart (`RR`, `SpO2`, supplemental O₂, `SBP`, `HR`, `AVPU`, temperature).
- **Emergency Severity Index (`ESI` Levels 1–5):** Acute care triage stratification framework.
- **Shock Index (`HR / SBP`) & Modified Shock Index (`HR / MAP`):** Hemodynamic trauma instability escalation thresholds (`SI >= 1.0`).
- **Split Conformal Prediction (`Angelopoulos & Bates`):** Distribution-free adaptive prediction sets (`APS`, `α = 0.05`) providing calibrated coverage guarantees over triage and ETA predictions.
- **Joint Commission / WHO `SBAR`:** Structured *Situation–Background–Assessment–Recommendation* clinical handoff protocol secured via canonical JSON `SHA-256` hash chaining.

### Original Geospatial, Routing & Clinical Datasets Ingested
- **OpenStreetMap / Geofabrik Southern Zone India Extract (`southern-zone-latest.osm.pbf`, 536.3 MB):** Directly ingested into PostgreSQL 16 + PostGIS 3.6 (`GIST`-indexed) providing **`20,481` real named hospitals** (`TN`: 5,944 · `KL`: 4,560 · `AP`: 4,073 · `KA`: 3,190 · `TS`: 2,684 · `PY`: 58), **`3,284` real traffic signal junctions** (`traffic_signals`), and **`12,249` named places** (`south_india_places`) for autocomplete.
- **Project OSRM (Open Source Routing Machine):** Real street-network polylines and road travel-time matrices used for live dispatch map routes and `eta-v1` model calibration (`60` real South India road corridors).
- **Archived UCI Heart / Public Clinical Vital-Sign Cohort:** `303` archived clinical records stored alongside synthetic calibration data in `F:\EVAKUATOR_SOUTH_INDIA_DATA\` for research evaluation.

---

## Full Lifecycle Visual Tour (All 11 Live Screenshots)

Every screenshot below was captured live at `1440×900 @ 2x` against running FastAPI ML (`:8000`), Express + Socket.IO + PostgreSQL/PostGIS (`:4000`), and React/Vite (`:5173`) services using the restrained dark CAD/ER workstation aesthetic (`#0B0E14` / `#12161F`, `1px solid #1E2633`, `tabular-nums`, zero emojis).

### 1. Gateway & Real Authentication (Zero Demo Buttons)
| Operations Gateway (`/`) | Sign In — No Demo Buttons (`/login`) |
| --- | --- |
| ![Operations Gateway](docs/screenshots/01_gateway.png) | ![Sign In](docs/screenshots/02_login.png) |

| Citizen Account Registration (`/register`) | EMS Staff Registration + PostGIS Unit Search (`/register`) |
| --- | --- |
| ![Citizen Account Registration](docs/screenshots/10_register_citizen.png) | ![EMS Staff Registration](docs/screenshots/11_register_staff.png) |

### 2. Public SOS Intake & Real OSRM Dispatch Receipt
| Public SOS Portal (`/sos`) | Live OSRM Dispatch & Bed-Hold Confirmation |
| --- | --- |
| ![Public SOS Emergency Portal](docs/screenshots/03_public_sos.png) | ![Real South India OSRM SOS Confirmation](docs/screenshots/09_sos_confirmation.png) |

### 3. Operational CAD, Fleet, Clinical & ER Workstations
| 108 Dispatch Command Console (`/dispatch`) | Ambulance Driver Mobile Console (`/ambulance`) |
| --- | --- |
| ![108 Dispatch Command Console](docs/screenshots/04_dispatch_center.png) | ![Ambulance Driver Mobile Console](docs/screenshots/05_ambulance_driver.png) |

| Paramedic Clinical Workspace (`/paramedic`) | Hospital ER Receiving Dashboard (`/hospital`) |
| --- | --- |
| ![Paramedic Clinical Workspace](docs/screenshots/06_paramedic_team.png) | ![Hospital ER Receiving Dashboard](docs/screenshots/07_hospital_er.png) |

| Admin Command Center Monitoring (`/admin`) |
| --- |
| ![Admin Command Center Monitoring](docs/screenshots/08_admin_command.png) |

---

## End-to-End Architecture

```mermaid
flowchart LR
    SOS["Citizen / Bystander SOS\n(EN / TE / HI + Scene Photo)"] -->|"POST /api/sos\n/api/triage/voice\n/api/predict/vision"| API["Express + Socket.IO API\n(Port 4000)"]
    UI["7 Role Workstations & Auth\nReact + Vite + Leaflet\n(Port 5173)"] -->|"JWT REST + WSS"| API

    subgraph ML["Python FastAPI ML Service (Port 8000)"]
        NEWS2["NEWS2 + Shock Index\n+ Split-Conformal ESI"]
        CV["OpenCV Scene Hazard\n(Blood / Fire / Debris)"]
        NLP["Multilingual Voice NLP\n(EN / TE / HI + Negation)"]
        ETA["eta-v1 Conformal ETA\n(60 OSRM Corridors)"]
    end

    API -->|"HTTP JSON"| ML
    API --> DB[("PostgreSQL 16 + PostGIS 3.6\n20,481 Hospitals · 626 Units\n3,284 Signals · 12,249 Places")]

    subgraph GH["Deterministic Golden-Hour Services"]
        DEDUP["200m / 10-min\nHaversine Dedup"]
        ROUTE["PostGIS KNN Routing +\n20-min BedHold Lock +\n800m Green Corridor"]
        PREAUTH["PM RAHAT / Aarogyasri /\nABHA Pre-Clearance"]
        SBAR["SHA-256 Hash-Chained\nSBAR Digital Handoff"]
        SYNC["IndexedDB Idempotent\nOffline Outbox Replay"]
    end

    API --> GH
    API -->|"Isolated Role Rooms"| UI
```

---

## Verified Benchmarks, Live Routing & Automated Tests

### Automated Test & Production Build Totals

| Service | Verification Command | Verified Result |
| --- | --- | --- |
| **Backend (`backend/`)** | `npm run type-check && npx jest --runInBand --silent` | **`39 / 39` suites — `167 / 167` tests passed · `0` TypeScript errors** *(includes `citizenAuthAndPrivacy.test.ts` 6/6, `authRegistrationAndAdminUsers.test.ts`, `contractAudit.test.ts`, `routingCapability.test.ts`)* |
| **ML Service (`ml/`)** | `python -m pytest -q` | **`81 / 81` tests passed** *(includes FastAPI `TestClient` voice NLP regression test)* |
| **Frontend (`frontend/`)** | `tsc -b --noEmit && vite build` | **`0` TypeScript errors · Exit 0** *(production bundle built cleanly)* |

### ML Benchmark Metrics (`ml/benchmark_report.json`)

| Metric | Verified Result | Target / Gate |
| --- | --- | --- |
| Triage Holdout Accuracy / Macro-F1 | `68.25%` / `0.699` | Stratified 20% holdout |
| Split-Conformal Overall Coverage (APS, `α = 0.05`) | **`95.75%`** (`q = 0.97`) | `>= 95%` (PASS) |
| Split-Conformal Critical Coverage | **`96.10%`** | `>= 90%` (PASS) |
| Critical Under-Triage (Full Pipeline + Safety Floor) | **`0 / 260`** | `0` under-triage (PASS) |
| OpenCV Hazard Critical Precision / Recall / F1 | `84.5%` / `83.4%` / `84.0%` | 5-fold CV |
| ETA Regressor (`eta-v1`, 60 Real South India OSRM Routes) | **`MAE 6.53 min` · `R² 0.957`** (`q = 22.23 min`) | Real road calibration |
| EN / TE / HI Voice NLP Parity | **PASS** | Exact match across critical & stable |

### 3-Region South India Live Dispatch Verification

| Region Tested | Nearest `108` Unit | Nearest Real OSM Hospital | Bed-Hold Lock | Route Polyline |
| --- | --- | --- | --- | --- |
| **Quthbullapur, Hyderabad (`TS`)** | `TS-09-EM-1010` (`108-TS-010 · ALS`, `2.82 km`, `~4 min`) | `Sanjeevani Children and General Hospital` (`0.95 km`) | `BHOLD-...-1` | **OSRM** (`128 pts`) |
| **Coimbatore (`TN`)** | `TN-69-EM-1009` (`108-TN-009 · ALS`, `3.76 km`, `~6 min`) | `Kongunad Hospital, Coimbatore` (`0.94 km`) | `BHOLD-...-2` | **OSRM** (`134 pts`) |
| **Visakhapatnam (`AP`)** | `AP-27-EM-1048` (`108-AP-048 · ALS`, `12.3 km`, `~18 min`) | `KIMS ICON Hospitals` (`6.05 km`) | `BHOLD-...-3` | **OSRM** (`429 pts`) |
| **New Delhi (Out-of-Zone)** | Rejected (`HTTP 400`, `OUT_OF_GEOFENCE`) | — | — | — |
| **Public Privacy Check** | `reporterContact` stripped & `driverPhone = REDACTED` | — | — | — |

### Live Golden-Hour E2E Pipeline Snapshot

| Stage | Endpoint | Verified Output |
| --- | --- | --- |
| Multilingual Voice NLP (`TE`) | `POST /api/triage/voice` | 5 symptoms, BP `82/52`, SpO₂ `86%`, HR `134`, `als_recommended: true`, `scene_urgency: 4` |
| OpenCV Scene Vision | `POST /api/predict/vision` | `blood_detected: true`, `fire_detected: true`, `scene_urgency_boost: 3`, `quality_ok: true` |
| 200m SOS Dedup | `POST /api/sos` (×2, 40m apart) | 1st `NEW`, 2nd `DUPLICATE` (`witness_count: 2`, single ambulance dispatched) |
| Clinical Safety (Live ML) | `POST /api/clinical/score` | `mlReachable: true`, `NEWS2 = 18`, `Shock Index = 1.634`, `CRITICAL` |
| Cashless Pre-Auth | `POST /api/preauth` | `PM_RAHAT` `PRE_CLEARED`, checklist: `["Cath Lab", "O-Neg Blood"]` |
| SHA-256 SBAR Handoff | `POST /api/sbar` → `/verify` | `chainValid: true`, `hashMatch: true`, `erSignedAt` stamped |
| Offline Sync Replay | `POST /api/offline-sync` (×2) | 1st `accepted: true, duplicate: false`; 2nd `accepted: true, duplicate: true` |

---

## Security, Authentication & Privacy Controls

- **Real Citizen & EMS Staff Auth (`/login`, `/register`, `GET /api/auth/me`, `POST /api/auth/refresh`, `POST /api/auth/logout`):**
  - Zero demo credential buttons or hardcoded shortcuts exist anywhere in the UI.
  - Strong password hashing (`bcrypt`, minimum 8 characters with letters and numbers) and duplicate username/email checks (`HTTP 409`).
  - **Citizen accounts (`CITIZEN`):** activated immediately on sign-up with optional private `bloodGroup`, `emergencyContact`, and `abhaId` fields; signed-in citizens auto-pre-fill `/sos` and view only their own history via `GET /api/citizen/sos`.
  - **EMS Staff accounts (`DISPATCHER`, `AMBULANCE_DRIVER`, `PARAMEDIC`, `HOSPITAL`):** self-register with live PostGIS Hospital / `108` unit search (`GET /api/auth/units?q=&type=hospital|ambulance`) and strictly start in **pending admin approval (`isActive: false`)**. `ADMIN` self-registration returns **`HTTP 403`**.
- **JWT Access + Refresh Session Hardening:**
  - `12h` access tokens (`typ: 'access'`) and `7d` rotating refresh tokens (`typ: 'refresh'`).
  - Refresh tokens are explicitly rejected on protected REST routes and Socket.IO handshakes.
  - `JWT_SECRET` is required at startup outside tests (`backend/src/config/index.ts`).
- **Strict RBAC & Cross-User Privacy Isolation:**
  - Every operational endpoint enforces JWT auth, role checks, and resource ownership (`ambulanceId`, `hospitalId`, `assignedParamedicId`).
  - `POST /api/sos` uses `optionalAuthenticate` so bystander 1-tap emergency SOS works without login while signed-in citizens link `citizenUserId`. Requesting another citizen's full incident via `GET /api/citizen/sos/:id` returns **`HTTP 403 Forbidden`**.
  - Unauthenticated tracking (`GET /api/public/incident/:id`) strips `reporterContact` and sets `driverPhone` to `REDACTED`.
- **Isolated Socket.IO Rooms:** Handshakes verify token type and resource ownership before joining `ambulance-room:<id>`, `hospital-room:<id>`, or `paramedic-room:<incidentId>`.
- **Rate Limiting:** `publicSOSLimiter` (5/15m/IP), `publicAssistLimiter` (20/15m/IP), `loginLimiter` (10/15m/IP), and `registerLimiter` (10/15m/IP).

---

## Key Audit Fixes Completed

- Mounted all Golden-Hour endpoints in [goldenHourRoutes.ts](backend/src/routes/goldenHourRoutes.ts) & [goldenHourController.ts](backend/src/controllers/goldenHourController.ts) with JWT auth, role checks, Zod validation, and ownership isolation.
- Aligned backend ↔ ML `/clinical/score` snake_case contract in [ClinicalSafetyService.ts](backend/src/services/ClinicalSafetyService.ts) (`mlReachable: true`).
- Fixed ML `/triage/voice` Pydantic schema ([schemas.py](ml/src/schemas.py)) to accept string BP values like `"82/52"` with FastAPI `TestClient` regression coverage.
- Aligned frontend API/WebSocket/offlineQueue defaults to port `4000` (matching `backend/.env.example` and `frontend/.env.example`).
- Fixed paramedic RBAC deadlock in `TransactionManager` by assigning `assignedParamedicId`, enforced hospital ownership on `generateHospitalPreArrivalSummaryAI`, and added `200m / 10-min` dedup-before-dispatch.
- Replaced all synthetic hospitals with `20,481` real South India OSM hospitals, added single-specialty clinic exclusion filters in `RoutingService.ts`, and enabled live OSRM road polylines with Haversine fallback.
- Removed all demo credential quick-fill buttons from [LoginApp.tsx](frontend/src/apps/LoginApp.tsx), built the unified Citizen + EMS Staff [RegisterApp.tsx](frontend/src/apps/RegisterApp.tsx) (including PostGIS unit search & grid-overflow fixes), fixed `availableEmergencyBeds` display in [AdminCommandCenterApp.tsx](frontend/src/apps/AdminCommandCenterApp.tsx), and unified the dark CAD aesthetic across all 7 views.

---

## Quick Start & Setup

### Prerequisites
- Node.js `v18+`
- Python `3.10+`
- PostgreSQL 16+ with the **PostGIS** extension

### 1. Environment Files
```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
cp ml/.env.example ml/.env
```
Set a strong local `JWT_SECRET`, valid `DATABASE_URL`, and `ML_SERVICE_URL=http://127.0.0.1:8000` in `backend/.env`.

### 2. Install Dependencies & Initialize Database
```bash
# Backend
cd backend && npm install && npx prisma generate && npx prisma migrate deploy && npm run seed:demo

# Frontend
cd ../frontend && npm install

# ML Service
cd ../ml && pip install -r requirements.txt
```
> **Note:** When using the ingested South India PostGIS tables (`traffic_signals`, `south_india_places`), apply incremental SQL `ALTER` migrations instead of `prisma db push --force-reset` so those tables remain intact.

### 3. Start All 3 Live Services
```bash
# Terminal 1 — ML Service (Port 8000)
cd ml && python -m uvicorn src.main:app --host 127.0.0.1 --port 8000

# Terminal 2 — Backend API + Socket.IO (Port 4000)
cd backend && npm run dev

# Terminal 3 — Frontend Vite Dev Server (Port 5173)
cd frontend && npm run dev -- --host --port 5173
```

### 4. Run Automated Verification Suites
```bash
cd ml && python -m pytest -q
cd backend && npm run type-check && npx jest --runInBand --silent
cd frontend && npm run build
```

---

## Seeded Local-Dev Workstations (Docs Only — Not Exposed in UI)

| Workstation | URL | Account / Access | Password | Role |
| --- | --- | --- | --- | --- |
| Gateway | `http://localhost:5173/` | *(public)* | — | Overview |
| Public SOS & My SOS | `http://localhost:5173/sos` | *(no login for SOS; Citizen login for history)* | — | Citizen / Bystander |
| Sign In / Create Account | `http://localhost:5173/login` · `/register` | *(self-register Citizen or EMS Staff)* | — | Auth Portal |
| 108 Dispatch Center | `http://localhost:5173/dispatch` | `DISP-001` | `dispatch123` | `DISPATCHER` |
| Ambulance Driver | `http://localhost:5173/ambulance` | `AMB-001` | `amb123` | `AMBULANCE_DRIVER` (`AMB-01`) |
| Paramedic Team | `http://localhost:5173/paramedic` | `PARA-001` | `para123` | `PARAMEDIC` (`PARAMEDIC_UNIT_1`) |
| Hospital ER | `http://localhost:5173/hospital` | `HOSP-001` | `hosp123` | `HOSPITAL` (`HOSP-01`) |
| Admin Command Center | `http://localhost:5173/admin` | `ADMIN-001` | `admin123` | `ADMIN` |

---

## Disclaimer & License

EVAKUATOR is strictly a **non-clinical research and engineering simulation prototype** — not certified for real-world emergency dispatch, triage, or medical diagnosis. Always dial `108` / `112` for real emergencies.

Licensed under the MIT License — see [LICENSE](LICENSE).
