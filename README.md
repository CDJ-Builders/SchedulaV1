# Schedula: Build Your Daily Blocks

[![Build Status](https://img.shields.io/badge/Status-v1.14%20UI%20UX-violet.svg)](#sprint-planning--agile-scrum)
[![Stack](https://img.shields.io/badge/Stack-Node.js%20%7C%20FastAPI%20%7C%20PostgreSQL%20%7C%20Vanilla%20JS-blue.svg)](#technology-stack)
[![ML Engine](https://img.shields.io/badge/SchedulaML-v1.1.0-green.svg)](#technology-stack)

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

### Sprint 9 Goal
Deployment

### Team Roles & Responsibilities
- **Product Owner:** Jimenez, Jian Jowel *(Manages backlog prioritization and user alignment)*
- **Scrum Master:** Devega, Adrian Nate *(Tracks milestones, removes blockers, and manages time)*
- **Development Team:** Carmona, Devega, Jimenez *(Design, architecture, machine learning integration, and full-stack implementation)*

---

## 📋 Product Backlog & Feature Breakdown

### Core Features
| Feature | Description & User Story | Status |
| :--- | :--- | :---: |
| **1: Smart Scheduling** | *Preference & Availability Detection:* Detects unavailable time ranges (`availability_blocks`), manages conflict detection via GiST ranges, and generates ML-powered slot recommendations via SchedulaML. | **Done** |
| **2: Multi-Schedule & Team Management** | *Team & User Based:* Manage personal and team schedules (`teams.html`, `teams-settings.html`), propose meeting slots, review proposals, duplicate templates, and avoid double-booking. | **Done** |
| **3: Schedule Visualization & Export** | Clean calendar grid, interactive block builder, customizable color palettes, Excel import/export (`scheduleExcel.js`), and high-resolution PNG/PDF export capabilities. | **Done** |
| **4: Authentication** | Secure user registration with email verification, encrypted passwords via Blowfish `crypt()`, JWT session handling with idle timeout, and email PIN password resets. | **Done** |
| **5: Authorization & Admin Console** | Role-based access control (`user`, `developer`, `super_admin`), step-up auth, audit logging, error diagnostics, and the dedicated Admin Console (`admin/`). | **Done** |

### Secondary Features
| Feature | Description | Status |
| :--- | :--- | :---: |
| **6: Enhanced UI/UX** | Responsive layouts, accessible forms, tactile skeuomorphic & glassmorphic design system, and smooth CSS transitions. | **Done** |

---

## 💻 Technology Stack

### Current Implementation
- **Frontend:** HTML5, Modular CSS3, Vanilla JavaScript (Builder, Plotter, Profile, Preferences, Authentication)
- **Backend API:** Node.js, Express.js (RESTful API, JWT authentication, rate limiting, parameterized queries)
- **Database:** PostgreSQL 15+ (UUID primary keys, UTC `timestamptz`, GiST range indexing for overlap checks, cascading deletes)
- **Machine Learning Inference:** Python 3.13, FastAPI, Uvicorn, scikit-learn 1.6.1, LightGBM 4.6.0, pandas, NumPy, joblib (SchedulaML MindLab Smart Scheduling engine)

---

## 📂 Project Structure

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
│   ├── scripts/                  # DB setup, migrations, resets, super-admin & demo seeders
│   ├── services/                 # Business logic (auth, schedules, teams, recommendations, admin, audit)
│   ├── sql/
│   │   ├── 1setup.sql            # Initial database setup script
│   │   └── migrations/           # Reversible SQL migrations (001_schedula_schema through 015)
│   ├── test/                     # Backend test suite (admin, plotterModel, recommendation, teams)
│   ├── utils/                    # Async handler, email, helpers, logger, password policy
│   ├── .env.example              # Backend environment variable names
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
│   ├── requirements.txt
│   ├── start.ps1                 # Python 3.13 launcher script
│   └── start.bat                 # Windows launcher script
├── frontend/                     # Client stylesheets and interactive logic
│   ├── css/                      # Modular stylesheets (auth, builder, chrome, plotter, profile, teams, theme, etc.)
│   └── scripts/                  # Interactive logic (auth, plotter, preferences, schedules, teams, timePicker, etc.)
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
│   ├── ARCHITECTURE.md           # Frontend, backend, and SchedulaML flow
│   ├── CONTRIBUTING.md           # Development and migration workflow
│   ├── admin/                    # Admin API and operations guide
│   ├── plans/                    # Migration guides, audits & UI/UX plans (incl. UIUX_AUDIT/)
│   ├── schemas/                  # Backend, DB, security & SchedulaML contract specifications
│   ├── scrum/                    # Agile SCRUM logs, requirements & proposals
│   └── TODO.md                   # Development backlog and task tracking
├── assets/                       # Static branding images, icons, and diagrams
├── scripts/                      # Repository maintenance scripts
│   └── check-html-assets.js      # Check local HTML scripts and stylesheets
├── index.html                    # Public landing page
└── README.md                     # Project overview and reference guide
```

---

## 🛡️ Responsible AI & Ethical Compliance

- **AI Assistance:** AI tools were utilized strictly for syntax explanations, boilerplate scaffolding, and logic debugging. 
- **Human Verification:** All generated code and architecture designs underwent rigorous review, refactoring, and local runtime verification by the development team.
- **Data Privacy:** User schedules, preferences, and availability data are kept private, scoped to authorized users, and stored securely.

---

## 🚀 Getting Started

### Local (Docker)

Prerequisites: Docker Desktop with Compose. Copy `.env.example` to `.env` and set unique local values for `POSTGRES_PASSWORD`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_KEY`, and `SCHEDULAML_API_KEY`.

```powershell
Copy-Item .env.example .env
docker compose config
docker compose up -d --build
docker compose --profile tools run --rm db-setup
```

Open `http://localhost:3000`. The API liveness check is `http://localhost:3000/api/healthz`; SchedulaML has no published host port. After a schema change, run `docker compose --profile tools run --rm db-migrate`.

### Local (manual)

Prerequisites: Node.js 22+, PostgreSQL 15+, and Python 3.13. Configure `backend/.env` with local `DB_*` values and development secrets. The backend also loads Neon variables from the root `.env.local` generated by `neon init`. Use the same `SCHEDULAML_API_KEY` for both services. Database setup, migration, and reset commands in this workflow are for a local database only.

```powershell
cd backend
npm ci
npm run db:setup
npm run db:migrate
npm start
```

In another PowerShell window, run `cd schedulaml; .\start.ps1`. Serve the frontend from the repository root in a third window with `python -m http.server 8080`, then open `http://localhost:8080`. Create the initial super admin with `cd backend; npm run admin:create -- admin@example.com`.

### Deployment (Neon → Render → Vercel)

The frontend is served by Vercel, the API and SchedulaML run as separate Render Docker services, and PostgreSQL runs on Neon. Use Singapore for Neon and Render. Set `SCHEDULAML_API_KEY` on both Render services and deploy SchedulaML before the API. Set the API's `SCHEDULAML_URL` to the SchedulaML service URL and `DATABASE_URL` to Neon’s pooled connection string.

For a new Neon project, create the database and keep both connection strings private. From `backend/`, use the direct connection string for initial setup and admin creation:

```powershell
$env:DATABASE_URL = '<Neon direct connection string>'
npm run db:setup
npm run admin:create -- admin@example.com
```

Use Neon’s direct connection string for setup and migrations, and its pooled string for the running API. Setup installs the current baseline without demo users. Verify the expected tables, the `btree_gist`, `citext`, and `pgcrypto` extensions, and the absence of demo users. Never run `db:reset` against a remote database.

Create the Render Blueprint from `render.yaml`, enter its `sync: false` values in the dashboard, and configure SMTP before expecting verification and password reset email to work. Generate secrets with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Run `db:migrate` from your machine against Neon’s direct URL before a schema-changing deployment. In Vercel, import the repository with Framework Preset `Other`, no build command, and the repository root as output directory. Replace the API host placeholder in `vercel.json`, set Render's `ADMIN_ORIGIN` to the Vercel origin, and redeploy the API. Verify `TRUST_PROXY` against the live client IP before relying on IP-based rate limits.

For Render Object Storage, copy `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_ENDPOINT_URL_S3`, and `AWS_REGION` from Neon’s environment into the matching Render variables. Keep the bucket private; profile image downloads use short-lived signed URLs. Locally, `neon env pull` writes these values to the ignored root `.env.local`.

### Environment variables

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | Runtime mode; use `production` on Render. |
| `PORT` | HTTP port used by the API. |
| `TRUST_PROXY` | Trusted proxy setting: boolean, hop count, or IP/CIDR list. |
| `API_RATE_LIMIT` | API request limit per client IP. |
| `CORS_ORIGINS` | Comma-separated allowed browser origins; empty disables CORS in production. |
| `DATABASE_URL` | PostgreSQL URL; pooled for the API and direct for setup/migrations. |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Legacy PostgreSQL connection fields when `DATABASE_URL` is unset. |
| `DB_SSL` | Explicitly enables or disables database TLS. |
| `DB_SSL_REJECT_UNAUTHORIZED` | Controls TLS certificate verification. |
| `DB_POOL_MAX` | Maximum API database pool size. |
| `DB_CONNECT_TIMEOUT_MS` | Database connection timeout. |
| `DB_IDLE_TIMEOUT_MS` | Idle database connection timeout. |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Local Compose PostgreSQL credentials and database name. |
| `JWT_SECRET` | Required production access-token signing secret. |
| `JWT_REFRESH_SECRET` | Required production refresh-token signing secret. |
| `ENCRYPTION_KEY` | Required production encryption key. |
| `SMART_SCHEDULE_ENABLED` | Enables Smart Schedule recommendations. |
| `SCHEDULAML_URL` | SchedulaML service URL. |
| `SCHEDULAML_API_KEY` | Shared authentication key for the API and SchedulaML. |
| `SCHEDULAML_TIMEOUT_MS` | Maximum wait for ML recommendations. |
| `SCHEDULAML_SCORER` | SchedulaML scoring model selection. |
| `SCHEDULAML_ARTIFACT_VERSION` | SchedulaML model artifact version to load. |
| `AWS_ACCESS_KEY_ID` | Neon branch-scoped Object Storage access key. |
| `AWS_SECRET_ACCESS_KEY` | Neon branch-scoped Object Storage secret key. |
| `AWS_ENDPOINT_URL_S3` | S3-compatible endpoint for the linked Neon branch. |
| `AWS_REGION` | AWS region of the Neon project and Object Storage service. |
| `NEON_OBJECT_STORAGE_BUCKET` | Private Neon bucket used for profile images; defaults to `uploads`. |
| `ADMIN_ORIGIN` | Browser origin allowed for the hosted admin console. |
| `ADMIN_API_ORIGIN` | Admin API origin used in the console security policy. |
| `ADMIN_IP_ALLOWLIST` | Comma-separated client addresses permitted for admin routes. |
| `ADMIN_BOOTSTRAP_PASSWORD` | Temporary unattended admin creation password; do not store in hosting config. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | SMTP connection and authentication settings. |
| `SMTP_SECURE` | Enables secure SMTP transport mode. |
| `FROM_EMAIL` | Application email sender address. |
| `SERVE_STATIC` | Optional static serving switch; leave disabled in production. |
| `ALLOW_ADMIN_DEMO_SEED` | Optional admin demo seed switch for development. |

*© 2026 CDJ Builders (De La Salle University - Dasmarinas)*
