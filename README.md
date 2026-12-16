# College Timetable Generator

A full-stack algorithmic scheduling system for academic institutions. Uses React, Node.js, MongoDB, and Python (Google OR-Tools) to resolve hard and soft constraints and generate conflict-free academic timetables.

## Architecture

```text
React Frontend (SPA) 
      ↓
Node.js Express API (Auth, Lifecycle, Validation)
      ↓
Python OR-Tools CP-SAT (Constraint Solver)
      ↓
MongoDB (Data Persistence)
```

## Features

- **Entity Management**: CRUD for Faculties, Subjects, Resources, and Sessions.
- **Rule Engine**: Define Hard & Soft constraints dynamically.
- **Timetable Lifecycle**: Generates drafts, validates moves, and provides approval workflows.
- **AI OCR Import**: Google Vision OCR + Gemini Pro structured entity extraction to import existing timetables.
- **Analytics & Exports**: Exact period duration workload tracking, CSV, and PDF exports.
- **Role-Based Auth**: ADMIN, HOD, and FACULTY roles.

## Local Development Setup

### Prerequisites
- Node.js v18+
- Python 3.10+
- MongoDB 6.0+ running locally or remotely
- Google Cloud credentials for Vision OCR (Optional for OCR)
- Gemini API Key (Optional for OCR parsing)

### 1. Database
Ensure MongoDB is running locally on port 27017, or configure `MONGODB_URI` in `.env`.

### 2. Backend & Solver
```bash
# Install node dependencies
cd server
npm install

# Setup python environment
cd ../scheduler
python -m venv venv
source venv/bin/activate # Windows: venv\Scripts\activate
pip install -r requirements.txt
```

### 3. Environment Variables
Create a `.env` in the root directory (refer to `.env.example`).
```env
NODE_ENV=development
PORT=5000
MONGODB_URI=mongodb://localhost:27017/timetable
JWT_SECRET=your_super_secret_jwt
CLIENT_URL=http://localhost:3000
GEMINI_API_KEY=your_gemini_key
```

### 4. Frontend
```bash
cd client
npm install
npm start
```

### 5. Start Backend Services
```bash
cd server
npm run dev
```

## Production Deployment (Docker)

The provided `docker-compose.yml` fully orchestrates the Frontend, Backend API, Scheduler, and MongoDB.

```bash
docker-compose up --build -d
```

- **Frontend**: Runs on port `80` (served via Nginx).
- **Backend API**: Runs on port `5000` (Node server handling Python sub-processes).
- **MongoDB**: Runs on port `27017` with persisted volume.

## Testing

Backend unit and integration tests (including solver pipeline):
```bash
cd server
npm test
```

## Security

- Protected via JSON Web Tokens (JWT).
- Input sanitized against NoSQL injection via `express-mongo-sanitize`.
- DoS protection applied via `express-rate-limit`.
- Security headers set via `helmet`.
- Graceful shutdown handles `SIGTERM/SIGINT` terminating child python processes safely.
