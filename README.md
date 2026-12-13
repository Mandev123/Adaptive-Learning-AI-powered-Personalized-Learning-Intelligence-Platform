# AI-powered Personalized Learning Intelligence Platform (LEARNMIND AI)

Upgraded from the Expo / React Native / Firebase foundation following the **LEARNMIND AI** architecture specification:

- **Mobile App (`src/`)**: Expo Router TypeScript app with Home (Adaptive Recommendations), My Learning (Courses, Prerequisite Graph, Lessons, Quizzes), **Branch Sim (Multi-Subject Branching Topic & BKT What-If Simulator)**, Spaced Revision (SM-2 Flashcards), AI Tutor & Notes-to-Quiz (RAG), My Digital Twin & Insights, Study Planner, Profile/Privacy/Export, and Teacher Dashboard.
- **Backend (`backend/`)**: FastAPI `/api/v1` service implementing Firebase ID token verification, RBAC (`student`, `teacher`, `admin`), idempotent learning events, Bayesian Knowledge Tracing (BKT), prerequisite graph cycle detection, **multi-subject branching DAG simulation (`/simulations/*`)**, explainable recommendation engine, SM-2 spaced repetition, study planner, and authorized RAG tutor + draft quiz generator.
- **Database & Security (`database/`, `firebase/`)**:
  - `firebase/firestore.rules`, `firebase/firestore.indexes.json`, `firebase/storage.rules`, `firebase/firebase.json`
  - `database/schema.sql` (16 ER entities) & `database/seed_data.json` (clearly marked synthetic sample curriculum).

## Quick Start

### 1. Run FastAPI Backend (Local SQLite mode)
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --reload --port 8000
```
API docs (OpenAPI/Swagger): `http://localhost:8000/docs`

To run against **Firebase Firestore** (or the Firebase Emulator Suite in `firebase/firebase.json`):
```bash
export DB_BACKEND=firestore
export FIRESTORE_EMULATOR_HOST=localhost:8080
python -m uvicorn app.main:app --reload --port 8000
```

### 2. Run Backend Tests
```bash
cd backend
.venv/bin/python3 -m pytest -v
```

### 3. Run Expo Mobile App
```bash
npm install
npx expo start
```
Set `EXPO_PUBLIC_API_URL` (defaults to `http://localhost:8000` on web/iOS and `http://10.0.2.2:8000` on Android emulator) or update it inside the **Profile** screen.
