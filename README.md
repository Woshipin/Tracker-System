# Tracker System App

Full-stack multi-role SaaS financial ledger, AI receipt OCR, multi-currency expense/income tracking, DuitNow QR split billing, and executive analytics platform built with **Next.js 15 (React 19, TypeScript, Tailwind CSS v4)**, **Node.js + Express 5 + PostgreSQL 17 (`tracker_system_db`)**, and a guarded **Python FastAPI (`ai-fine-tuning`)** microservice.

## Architecture & Folder Structure

```text
Tracker-System/
├── ai-fine-tuning/             # Python 3.12 + FastAPI RBAC-guarded AI microservice (:8001)
│   ├── app/                    # main.py, guardrails.py, intent_engine.py, providers.py
│   ├── dataset/                # tracker_assistant_sft.jsonl
│   ├── scripts/                # validate_dataset.py, fine_tune_lora.py
│   └── tests/                  # pytest suite (7 tests)
├── backend/                    # Node.js + Express 5 + PostgreSQL 17 REST & SSE API (:5000)
│   └── src/
│       ├── server.js           # Security headers, CORS, tiered rate limiters, graceful shutdown
│       ├── config/             # db.js, cache.js (Redis / bounded LRU + single-flight), setupDb.js, migrateAll.js, rls.js
│       ├── middleware/         # protect.js (JWT + 1h idle + RBAC/Plan), security.js, upload.js (magic-byte check), validate.js (Zod)
│       ├── services/           # gemini.service.js, aiFineTuning.service.js, aiTools.service.js, entitlements.service.js, queue.service.js
│       ├── auth/               # JWT access + refresh rotation, OTP reset lockout, profile & password security
│       ├── users/              # Admin user CRUD, active plan assignment, monthly AI usage
│       ├── roles/              # Dynamic 5-role x 22-page RBAC permission matrix
│       ├── plans/              # Option B decoupled unlimited subscription plans & workspace page entitlements
│       ├── subscriptions/      # Checkout, saved payment cards CRUD, printable receipts, SaaS executive overview
│       ├── expenses/           # Itemized expenses, AI receipt OCR, voice/WhatsApp quick log, LHDN tax tags
│       ├── income/             # Multi-item sales/income ledger, AI slip OCR, quick log
│       ├── budgets/            # Monthly category budgets & predictive burn-rate pace alerts
│       ├── recurring/          # Recurring bills automation & historical subscription detector
│       ├── splits/             # Full or line-item friend splits, 7-day overdue alerts, DuitNow QR & public /pay/:token
│       ├── groups/             # Multi-currency group trips & min-cash-flow smart debt simplification
│       ├── friends/            # Personal friend directory CRUD with record date & time tracking
│       ├── notifications/      # Real-time split tags, payment alerts & 7-day overdue red-border banner
│       ├── reports/            # Malaysia LHDN YA tax relief calculator, Excel (.xlsx) & PDF statement export
│       ├── fx/                 # Live multi-currency exchange rates (open.er-api + Frankfurter + DB cache)
│       ├── dashboard/          # Live PostgreSQL KPIs, 6-month trends, category mix & persistent AI chat (REST + SSE)
│       ├── chat/               # Persistent PostgreSQL AI chat sessions & message history
│       ├── audit/              # Declarative monthly-partitioned system audit logs (1M+ scale)
│       └── qa/                 # unit, integration, e2e, features_production & security_edge_regression test suites (31 tests)
├── frontend/                   # Next.js 15 App Router (:3000) — Dark/Light themes, EN/中文/BM i18n, Desktop/iPad/Mobile
├── audit-reports/              # Complete 20-document engineering, security, DB, performance & QA audit dossier
├── docker-compose.infra.yml    # Optional local Redis 7 + PgBouncer transaction pooler
└── dev.js                      # One-command launcher for Python AI (:8001), Backend (:5000) & Frontend (:3000)
```

## Quick Start

### 1. Environment Configuration
Copy the example environment templates and fill in your local PostgreSQL password, strong JWT secrets (minimum 32 characters), and optional free AI provider keys (Groq / Google Gemini AI Studio / OpenRouter):

```powershell
Copy-Item backend/.env.example backend/.env
Copy-Item frontend/.env.example frontend/.env.local
```

### 2. Initialize Database & Run All Migrations
```powershell
cd backend
npm install
npm run db:create
npm run migrate:all
```

### 3. One-Command Full-Stack Development Start
From the repository root (`Tracker-System/`):

```powershell
node dev.js
```

`node dev.js` launches:
- **Python AI Microservice**: `http://127.0.0.1:8001`
- **Backend API**: `http://localhost:5000`
- **Frontend Web Studio**: `http://localhost:3000`

### 4. Automated Test Suites & Production Build
```powershell
# Python AI Guardrails & SSE Tests (7 tests)
cd ai-fine-tuning
.\.venv\Scripts\python.exe -m pytest -v

# Backend Unit, Integration, E2E, Features & Security Regression Suite (31 tests)
cd ../backend
npm run test:all

# Frontend Type-Check & Optimized Production Build
cd ../frontend
npm run lint
npm run build
```

## Default Core Verification Accounts

All 5 core role accounts are provisioned in lowercase (`pin1`–`pin5`) during E2E initialization (configure credentials securely in non-public environments):

| Account | Email | System Role | Default Tier |
|---|---|---|---|
| `pin1` | `pin1@gmail.com` | `superadmin` | Luxury Plan (Unlimited AI) |
| `pin2` | `pin2@gmail.com` | `admin` | Operations Admin |
| `pin3` | `pin3@gmail.com` | `luxury_user` | Luxury Plan (Unlimited AI) |
| `pin4` | `pin4@gmail.com` | `premium_user` | Premium Plan (100 AI / mo) |
| `pin5` | `pin5@gmail.com` | `normal_user` | Free Plan (5 AI / mo) |
