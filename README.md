# College Timetable Generator

A full-stack algorithmic scheduling platform for academic institutions built with **React 19 + Vite + Tailwind**, **Express 5 + Mongoose**, and a **Python Google OR-Tools CP-SAT** constraint solver.

## Architecture

```text
React Frontend (Vite SPA / Nginx)
      │  HTTPS / REST + JWT + Optimistic Locking
      ▼
Express 5 API Server (Node.js 20)
  ├── Auth (bcryptjs + 15m JWT + rotated refresh tokens + ADMIN/FACULTY RBAC)
  ├── Validation & Security (Zod, Express 5 NoSQL sanitizer, Pino + Request IDs, Rate Limits)
  ├── Master Data Hub (`GET /api/setup/status`), Wizard Sessions (`WizardSession`) & Notifications
  ├── Bounded Solver Queue (async jobs: POST /jobs, GET /jobs/:id, POST /jobs/:id/cancel)
  └── Hardened Node Validator, Pre-check, Impact Report & Export Services (CSV / PDF)
      │  Child Process (`PYTHON_EXECUTABLE`, stdin/stdout JSON)
      ▼
Python OR-Tools CP-SAT Solver (`scheduler/main.py`)
  └── Weekly lectures/labs (fixed/locked/min-change constraints)
      │
      ▼
MongoDB (Indexed collections + Timetable configuration snapshots + Audit logs)
```

## Roles & Permissions

| **ADMIN** | Full system access: Master Data Hub setup, user management (`/users`, `/api/auth/register`), CSV/OCR/Manual fixed timetable import, Weekly / Update wizards, grid/AI editing, session locking, final validation, impact report confirm/apply, rollback, publishing, and exports. |
| **FACULTY** | Read-only access to own published weekly grid (`/my-timetable`) with PDF export, in-app notifications, and viewing/updating own availability & leave. |

For detailed workflow diagrams, lifecycle state transitions, and the complete role permission matrix, see [`docs/WORKFLOW.md`](./docs/WORKFLOW.md).

## Local Development Setup

### Prerequisites
- **Node.js** v20+
- **Python** 3.10+ (for the CP-SAT solver)
- **MongoDB** 7.0+ running locally or remotely
- Optional (for OCR/AI features): **Gemini API Key** (`GEMINI_API_KEY`), **Google Cloud Vision** credentials (`GOOGLE_APPLICATION_CREDENTIALS`), **`GCS_BUCKET_NAME`** or local **`pdftoppm`** (`poppler-utils`) for PDF OCR

### 1. Clone & Configure Environment Variables
Copy `.env.example` to `.env` in the repository root and configure values:

```env
NODE_ENV=development
PORT=5000
MONGODB_URI=mongodb://localhost:27017/timetable
JWT_SECRET=replace_with_a_strong_random_secret_at_least_32_chars
JWT_EXPIRES_IN=15m
JWT_REFRESH_DAYS=7
CLIENT_URL=http://localhost:5173
MAX_CONCURRENT_SOLVES=2
LOG_LEVEL=info

# Optional: Explicit Python binary path (defaults to scheduler/venv)
# PYTHON_EXECUTABLE=/path/to/scheduler/venv/bin/python

# Optional: College timezone for date-to-weekday mapping
COLLEGE_TIMEZONE=Asia/Kolkata

# Optional: Legacy Timetable OCR + AI Assistant
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-3.5-flash-lite
GEMINI_IMPORT_MODEL=gemini-3.5-flash
GEMINI_IMPORT_FALLBACK_MODEL=gemini-3.5-flash-lite
# GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json
# GCS_BUCKET_NAME=your-gcs-bucket-for-pdf-ocr

# Docker Compose MongoDB Credentials
MONGO_INITDB_ROOT_USERNAME=timetable_app
MONGO_INITDB_ROOT_PASSWORD=replace_with_strong_mongo_password
```

> Note: In production (`NODE_ENV=production`), startup fails immediately if `JWT_SECRET` is missing, weak, or a placeholder.

### 2. Install Backend & Python Solver Dependencies
```bash
# Node API
cd server
npm install

# Python OR-Tools solver
cd ../scheduler
python -m venv venv
# Windows: venv\Scripts\activate
source venv/bin/activate
pip install -r requirements.txt
```

### 3. Seed Initial Data
Use the included CLI scripts in `server/`:

- **First ADMIN account (CLI-only, required before first login; no public signup):**
  ```bash
  cd server
  SEED_ADMIN_EMAIL=admin@college.edu SEED_ADMIN_PASSWORD="StrongPassword1!" npm run seed:admin
  ```
  `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` are mandatory (min 8 chars, mixed case, digit/symbol) with no hard-coded defaults. In Docker Compose production:
  ```bash
  docker compose exec -e SEED_ADMIN_EMAIL=admin@college.edu -e SEED_ADMIN_PASSWORD="StrongPassword1!" api npm run seed:admin
  ```
- **Complete working Demo College** (development/testing only — refused when `NODE_ENV=production` unless `ALLOW_DEMO_SEED=true`):
  ```bash
  cd server
  npm run seed:demo
  ```
- **Upgrading from a pre-simplify database** (`--dry-run` first to review legacy `HOD` accounts and demote anyone who should only be `FACULTY`):
  ```bash
  cd server
  npm run migrate:simplify -- --dry-run
  npm run migrate:simplify
  ```

### 4. Start Development Servers
```bash
# Terminal 1: Backend API (default http://localhost:5000)
cd server
npm run dev

# Terminal 2: Frontend Vite dev server (default http://localhost:5173)
cd client
npm install
npm run dev
```

Vite runs on `http://localhost:5173`, so keep `CLIENT_URL=http://localhost:5173` (or a comma-separated list of allowed origins) in `.env` during local development.

## Production Deployment (Docker Compose)

Docker Compose starts authenticated MongoDB (not exposed on a public host port), the Express API + Python OR-Tools container (`server/Dockerfile`), and the Nginx-served Vite frontend (`client/Dockerfile` + `client/nginx.conf`):

```bash
# Ensure .env sets strong JWT_SECRET, MONGO_INITDB_ROOT_USERNAME, MONGO_INITDB_ROOT_PASSWORD
docker compose up --build -d
```

- **Frontend**: `http://localhost` (port `80`, proxies `/api` to the backend with gzip compression, cache control, and security headers).
- **Backend Health Check**: `GET /api/health` checks both MongoDB connectivity (`database: "connected"`) and Python OR-Tools solver readiness (`solver: "available"`), returning `503` if either dependency is degraded.
- **Persistent Volumes**: `mongo_data` (database storage) and `api_logs` (Pino logs).

## Testing & Linting

```bash
# Server unit, integration, and scripted E2E acceptance tests (Jest + Supertest + mongodb-memory-server)
cd server
npm test

# Client unit & UI tests (Vitest + Testing Library + MSW)
cd client
npm test

# Client build and linter
cd client
npm run build
npx oxlint

# Python CP-SAT solver tests (Pytest)
cd ..
# Using your venv Python executable:
scheduler/venv/Scripts/python.exe -m pytest scheduler/   # Windows
# scheduler/venv/bin/python -m pytest scheduler/          # Linux/macOS
```

## Security Notes & Trade-offs

- **Token Storage (`localStorage` + Refresh Token Rotation)**: Access tokens (15m JWT) and refresh tokens (7d TTL index in MongoDB) are stored in `localStorage` so SPA reloads and cross-origin dev proxying work without cookie CSRF complexity. Trade-off: tokens in `localStorage` are readable by any same-origin XSS script, so Content-Security-Policy and strict sanitization must be maintained. Refresh tokens use SHA-256 hashing at rest, automatic MongoDB TTL expiry (`expiresAt`), and reuse detection (`TOKEN_REUSE_DETECTED` revokes all active tokens for that user if a rotated token is replayed).

## Troubleshooting

- **Solver unavailable / `/api/health` returns 503**: Ensure `scheduler/venv` exists and has `ortools` + `pydantic` installed, or set `PYTHON_EXECUTABLE` in `.env` to your Python binary.
- **401 Unauthorized loops**: Check that `JWT_SECRET` is configured and stable across server restarts, and verify your system clock matches token expiry.
- **409 Conflict (`TIMETABLE_CHANGED`) when dragging sessions or publishing**: Another user or tab updated the timetable version; click **Reload** in the conflict banner to fetch the latest version before re-applying changes.
- **429 Too Many Requests**: Auth routes allow 50 requests/15 min per IP across emails and 20 requests/15 min per IP+email; solver endpoints default to 30 runs/15 min per user (`EXPENSIVE_RATE_LIMIT_MAX`); global API limit is 1000 requests/15 min per IP.
- **PDF OCR fails without Cloud Storage**: Google Vision async PDF OCR uses `GCS_BUCKET_NAME` when configured; otherwise it automatically falls back to local `pdftoppm` rendering if `poppler-utils` is installed on the host/container.
- **Solver returns `INFEASIBLE`**: Review the structured conflict diagnostics surfaced below the scheduler grid (e.g., excessive faculty consecutive limits, insufficient lab workstations, or conflicting active rules).
