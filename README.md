# Schedula: Build Your Daily Blocks

[![Build Status](https://img.shields.io/badge/Status-v1.17.0%20Public%20Release-violet.svg)](#sprint-planning--agile-scrum)
[![Stack](https://img.shields.io/badge/Stack-Node.js%20%7C%20FastAPI%20%7C%20PostgreSQL%20%7C%20Vanilla%20JS-blue.svg)](#technology-stack)
[![ML Engine](https://img.shields.io/badge/SchedulaML-v1.1.0-green.svg)](#technology-stack)

![Schedula Banner](docs/Schedula.png)

**Schedula** is a student-first, collaborative academic and professional scheduling platform that combines smart availability detection, preference-aware conflict resolution, visual timetable customization, and intelligent recommendation modeling. Designed to eliminate spreadsheet friction and solve complex course and meeting coordination problems, Schedula empowers individual students and collaborative teams to plan their semesters and projects seamlessly.

---

## 📌 Executive Summary & Project Context

Time management significantly influences academic and professional performance ([Patzak et al., 2025](docs/scrum/SchedulaProposal.md#L46)). While single-user calendar applications assist with personal scheduling, they lack mechanisms for groups to share availability, negotiate meeting times, or account for individual preferences without administrative overhead ([Roels & Corbett, 2024](docs/scrum/SchedulaProposal.md#L47); [Tran et al., 2023](docs/scrum/SchedulaProposal.md#L49)).

### Core Problem Statements
1. **Automatic Conflict & Preference Detection:** How to automatically identify time overlaps and align schedules with user-defined availability, preferred time windows, commute times, and break durations.
2. **Multi-Schedule Management:** How individuals and teams can create, combine, and organize multiple personal and group schedules cleanly.
3. **Smart Scheduling with Machine Learning:** How to intelligently score and recommend optimal meeting slots based on current weekly commitments, workload density, and personal habits.
4. **Seamless Visualization & Customization:** How to provide intuitive visual schedules with interactive block editing, color palettes, and instant high-resolution PNG export.

---

## 🎯 Agile SCRUM & Sprint Planning

### Sprint 11+
Maintenance

### Team Roles & Responsibilities
- **Product Owner:** Jimenez, Jian Jowel *(Manages backlog prioritization and user alignment)*
- **Scrum Master:** Devega, Adrian Nate *(Tracks milestones, removes blockers, and manages time)*
- **Development Team:** Carmona, Devega, Jimenez *(Design, architecture, machine learning integration, and full-stack implementation)*

---

## 📋 Product Backlog & Feature Breakdown

### Schedula Version 1 Core Features
| Feature | Description & User Story | Status |
| :--- | :--- | :---: |
| **1: Smart Scheduling** | *Preference & Availability Detection:* Detects unavailable time ranges (`availability_blocks`), manages conflict detection via GiST ranges, and generates ML-powered slot recommendations via SchedulaML. | **Done** |
| **2: Multi-Schedule & Team Management** | *Team & User Based:* Manage personal and team schedules (`teams.html`, `teams-settings.html`), propose meeting slots, review proposals, duplicate templates, and avoid double-booking. | **Done** |
| **3: Schedule Visualization & Export** | Clean calendar grid, interactive block builder, customizable color palettes, Excel import/export (`scheduleExcel.js`), and high-resolution PNG/PDF export capabilities. | **Done** |
| **4: Authentication** | Secure user registration with email verification, encrypted passwords via Blowfish `crypt()`, JWT session handling with idle timeout, and email PIN password resets. | **Done** |
| **5: Authorization & Admin Console** | Role-based access control (`user`, `developer`, `super_admin`), step-up auth, audit logging, error diagnostics, and the dedicated Admin Console (`admin/`). | **Done** |
| **6: Enhanced UI/UX** | Responsive layouts, accessible forms, tactile skeuomorphic & glassmorphic design system, and smooth CSS transitions. | **Done** |

### Schedula Version 2 Product Backlog
<table>
  <thead>
    <tr><th>Feature</th><th>Backlog item</th><th>Status</th></tr>
  </thead>
  <tbody>
    <tr><th rowspan="2">SchedulaML / Smart Scheduling</th><td> Optimized model</td><td>Planned</td></tr>
    <tr><td> Learn from user decisions to improve optimal schedule predictions</td><td>Planned</td></tr>
    <tr><th rowspan="3">Smart Deadlines</th><td> Personal deadlines users can set ahead of actual deadlines</td><td>Planned</td></tr>
    <tr><td> Reminders before set deadlines</td><td>Planned</td></tr>
    <tr><td> Meeting reminders</td><td>Planned</td></tr>
    <tr><th rowspan="2">Streak System</th><td> Show consistency streaks for meeting deadlines</td><td>Planned</td></tr>
    <tr><td> Consistency leaderboards for performance monitoring</td><td>Planned</td></tr>
    <tr><th rowspan="3">Schedule Management</th><td> Create and manage reusable schedule templates</td><td>Planned</td></tr>
    <tr><td> Import schedules from images</td><td>Planned</td></tr>
    <tr><td> Add user ID to Teams</td><td>Planned</td></tr>
    <tr><th rowspan="3">Schedule Visualization</th><td> Copy schedule links to share within the system</td><td>Planned</td></tr>
    <tr><td> Wallpaper exports</td><td>Planned</td></tr>
    <tr><td> Canva API export</td><td>Planned</td></tr>
    <tr><th rowspan="3">UI/UX</th><td> Improve icons</td><td>Planned</td></tr>
    <tr><td> Figma MCP integration</td><td>Planned</td></tr>
    <tr><td> Migrate frontend to React + Vite</td><td>Planned</td></tr>
    <tr><th>Backend</th><td> Rust</td><td>Planned</td></tr>
    <tr><th>Progressive Web App Deployment</th><td> Deploy Schedula as a progressive web app</td><td>Planned</td></tr>
  </tbody>
</table>

## User Reviews

Signed-in users can submit feedback through the **Leave a Review** control in the site footer. The authenticated `POST /api/reviews` endpoint accepts a trimmed `content` string of 1–600 Unicode characters and returns `201` with the review ID and creation time. Requests are limited to three submissions per user per hour. Reviews are stored as pending in the `reviews` table; there is currently no public review display or moderation page.

## 📝 Quick Add Natural-Language Scheduling

Quick Add is available in the builder and setup dialogs. It turns a short
English or Taglish request into a weekly block, a cancellation request, a
Smart Schedule request, or a guided error. It recognizes command verbs and
meeting/project/event/class/study context; weekdays in English and Filipino;
relative days and day parts; time ranges such as `8 to 10`, `13:00-14:30`,
`12nn`, and `8am for 2 hours`; plus modality, room, and instructor details.

The parser consumes matched slots before cleaning the title. Wink NLP provides
token and part-of-speech hints when available, with a built-in lexicon fallback
when the optional import is unavailable. Meeting requests without a complete
weekday/time slot route to Smart Schedule. A request such as “project meeting”
can carry project context into the recommendation type. The current schedule
model stores weekly blocks; Quick Add does not create a separate one-off event
record.

The warm parser uses `O(L + T^2)` time in the worst case, where `L` is the
request length (capped at 240 characters) and `T` is its token count. The
quadratic term comes from repeated edge-function-word cleanup; space use is
`O(L + T)`. First-load Wink import/model initialization is a separate
cold-start cost. The algorithms reference includes the new flow and three
parameterized workload scenarios for each scheduling algorithm:
[Core algorithm reference](docs/schemas/algorithms.md).

The shared 27-example catalog drives dialog chips, placeholders, parser
regressions, suggestions, and the demo input. Run the demo from the repository
root with:

```powershell
node docs/demo/quickAdd.js
```

The demo source at `docs/demo/quickAdd.js` reads
`docs/demo/quickAddInput.txt`, then prints each structured result and its
`L + T^2` warm-parse scale proxy. Pass another input file path as the first
argument to try a custom set of requests.

To regenerate `docs/demo/quickAddInput.txt` from the catalog:

```powershell
npm --prefix backend run generate:quick-add-demo
```

The parser and examples live in `frontend/scripts/quickAddParser.js` and
`frontend/scripts/quickAddExamples.js`; integration points are
`frontend/scripts/schedules.js` and `frontend/scripts/setup.js`.

---

## 💻 Technology Stack

### Current Implementation
- **Frontend:** HTML5, Modular CSS3, Vanilla JavaScript (Builder, Plotter, Profile, Preferences, Authentication)
- **Backend API:** Node.js, Express.js (RESTful API, JWT authentication, rate limiting, parameterized queries)
- **Database:** PostgreSQL 15+ (UUID primary keys, UTC `timestamptz`, GiST range indexing for overlap checks, cascading deletes)
- **Machine Learning Inference:** Python 3.15, FastAPI, Uvicorn, scikit-learn 1.9.1, LightGBM 4.7.0, pandas, NumPy, joblib (SchedulaML MindLab Smart Scheduling engine)

---
## ☰ Production Deployment Stack

| Layer | Service | Role |
| --- | --- | --- |
| Frontend | Vercel | Hosts the static Schedula app and admin console; rewrites `/api/*` requests to the Render API. |
| API | Render Docker service (`schedula-api`) | Runs the Express API and serves its static routes. Connects to Neon using the pooled database URL. |
| Scheduling inference | Render Docker service (`schedula-ml`) | Runs the FastAPI SchedulaML service; the API calls it using `SCHEDULAML_URL` and the shared `SCHEDULAML_API_KEY`. |
| Database | Neon PostgreSQL | Stores application data. Use the pooled URL for API traffic and the direct URL for setup and migrations. |

**Production topology:** [open the Schedula system architecture](docs/schemas/diagrams/schedula-system.html).

![Schedula system architecture](docs/schemas/diagrams/schedula-system.svg)

**Mermaid chart:**

```mermaid
flowchart LR
  browser["Browser<br/>HTML · JS"] -->|HTTPS| vercel["Vercel<br/>Pages · API rewrite"]
  vercel -->|/api/*| api["Express API<br/>Render service"]
  api -->|SQL / PG| neon["Neon PostgreSQL"]
  api -.->|private /rank| ml["SchedulaML<br/>FastAPI · /rank"]
```

---

## 📂 Project Structure

**High-level map:** [open the standalone diagram](docs/schemas/diagrams/schedula-project-structure.html).

![Schedula project structure](docs/schemas/diagrams/schedula-project-structure.svg)

**Mermaid chart:**

```mermaid
flowchart TB
  root["schedula/"]
  root --> client["Client apps<br/>admin/ · frontend/ · pages/"]
  root --> api["Express API<br/>backend/"]
  root --> ml["SchedulaML<br/>schedulaml/"]
  root --> docs["Documentation<br/>docs/ · schemas · plans"]
  root --> delivery["Build & deploy<br/>scripts/ · assets/ · config"]
```

<details>
<summary>Full file listing</summary>

```text
schedula/
├── admin/                        # Admin Operations Console (dashboard, users, audit, errors, health)
│   ├── admin.css                 # Admin console styling
│   ├── admin.js                  # Admin dashboard views & interactions
│   ├── api.js                    # Admin API client
│   ├── index.html                # Admin console entry point
│   └── session.js                # Admin session & token state
├── backend/                      # Node.js Express API server & PostgreSQL services
│   ├── config/                   # DB pool, env validation, retention & health thresholds
│   ├── middleware/               # JWT auth, RBAC, step-up, network guard, metrics, validation
│   ├── routes/                   # API routers (admin, auth, schedules, teams, user)
│   ├── scripts/                  # DB setup, migrations, resets, Neon verification, seeders & demo input generator
│   ├── services/                 # Business logic (auth, schedules, teams, recommendations, admin, audit)
│   ├── sql/
│   │   ├── 1setup.sql            # Initial database setup script
│   │   └── migrations/           # Reversible SQL migrations (001_schedula_schema through 017)
│   ├── test/                     # Backend tests, including Quick Add golden cases using Wink NLP
│   ├── utils/                    # Async handler, email, helpers, logger, password policy
│   ├── db-server.js              # Express application bootstrap & route mounting
│   └── package.json
├── schedulaml/                   # Python FastAPI machine learning inference service
│   ├── app/                      # Microservice application
│   │   ├── adapter.py            # Feature transformation & occupancy grid adapter
│   │   ├── main.py               # FastAPI application endpoints (/health, /version, /rank)
│   │   ├── model_loader.py       # Checksum-verified model loading & manifest validation
│   │   ├── schemas.py            # Pydantic request & response validation schemas
│   │   └── scoring.py            # Model scoring & ranking logic
│   ├── artifacts/
│   │   └── 1.1.0/                # Versioned LightGBM & GradientBoosting model bundles & manifest
│   ├── tests/                    # Pytest suite (adapter, regression, feature contract, scoring)
│   ├── Dockerfile                # Container build for Render SchedulaML service
│   ├── MODEL_CARD.md             # Model documentation & evaluation metrics
│   ├── README.md                 # SchedulaML service guide
│   ├── requirements.txt
│   ├── start.ps1                 # Python 3.15 launcher script
│   └── start.bat                 # Windows launcher script
├── frontend/                     # Client stylesheets and interactive logic
│   ├── css/                      # Modular stylesheets (auth, builder, chrome, plotter, profile, teams, theme, etc.)
│   └── scripts/                  # Interactive logic, including quickAddParser.js and quickAddExamples.js
├── pages/                        # Application views
│   ├── builder.html              # Timetable builder & Smart Schedule recommendation dialog
│   ├── forgot-password.html      # Password reset request page
│   ├── home.html                 # User dashboard
│   ├── login.html                # User login page
│   ├── plotter.html              # Timetable visualization & PNG/PDF export page
│   ├── profile.html              # Profile editing, account settings & availability management
│   ├── setup.html                # Initial onboarding & preferences setup page
│   ├── signup.html               # New user registration page
│   ├── teams.html                # Team schedules, member availability & meeting proposals
│   └── teams-settings.html       # Team management, invites & role administration
├── docs/                         # Comprehensive project documentation
│   ├── demo/                     # Quick Add demo source and generated quickAddInput.txt
│   ├── ARCHITECTURE.md           # Frontend, backend, and SchedulaML flow
│   ├── CONTRIBUTING.md           # Development and migration workflow
│   ├── admin/                    # Admin API and operations guide
│   ├── archive/                  # Archived historical audits (REFACTOR_AUDIT.md)
│   ├── plans/                    # Deployment, DB, SchedulaML & UI plans (incl. ui/)
│   ├── schemas/                  # Backend, DB, security & SchedulaML contract specifications
│   ├── scrum/                    # Agile SCRUM logs, requirements & proposals
│   └── TODO.md                   # Development backlog and task tracking
├── assets/                       # Static branding images, icons, and diagrams
├── scripts/                      # Repository build & verification scripts
│   └── build.js                  # JavaScript syntax & Neon config check
├── Dockerfile                    # Container build for Render API service
├── docker-compose.yml            # Local full-stack Docker orchestration
├── index.html                    # Public landing page
├── neon.ts                       # Neon project configuration
├── package.json                  # Root build scripts
├── README.md                     # Project overview and reference guide
├── render.yaml                   # Render service definitions
└── vercel.json                   # Vercel static hosting & API rewrite config
```

</details>

---

## 🛡️ Responsible AI & Ethical Compliance

- **AI Assistance:** AI tools were utilized strictly for syntax explanations, boilerplate scaffolding, and logic debugging. 
- **Human Verification:** All generated code and architecture designs underwent rigorous review, refactoring, and local runtime verification by the development team.
- **Data Privacy:** User schedules, preferences, and availability data are kept private, scoped to authorized users, and stored securely.

## Privacy and Tracking
Do not add analytics, session replay, heatmaps, or third-party error-reporting services (including Sentry, Hotjar, Clarity, LogRocket, FullStory, PostHog, or GA) without first reviewing the Privacy Policy and getting team approval. All browser fonts, scripts, and models must be served from this site.

---

## 🚀 Getting Started

For a local Docker setup, create a root `.env` with local Postgres credentials, app secrets, and the shared SchedulaML key, then run:

```powershell
docker compose config
docker compose up -d --build
docker compose --profile tools run --rm db-setup
```

- The API is available at `http://localhost:3001` by default. Compose maps Postgres to `localhost:5433` and keeps SchedulaML private on its internal network. After schema changes, run `docker compose --profile tools run --rm db-migrate`.
- Set `LOCAL_DEV_MODE=true` in the root `.env` before starting the API to enable a local signup test flow. On the login page, leave both fields blank and click **Log in** to open signup with a generated normal-user account. Complete the standard signup, enter the locally displayed verification PIN, and continue through onboarding; the account keeps the default `user` role and does not receive admin access. SMTP is disabled and verification PINs are shown in the signup UI. The setting is forcibly disabled when `NODE_ENV=production`.

---

*© 2026 CDJ Builders (De La Salle University - Dasmarinas)*

