# BASELINE TEST REPORT

**Project:** Tracker System App (`Tracker-System`)  
**Baseline Commit:** `20d711e` (unmodified working tree)  
**Executed At:** `2026-12-26T18:05:00+08:00`  
**Environment:** Windows x64, Node.js `v26.13.0`, Python `3.12.10`, PostgreSQL `17.6` (`tracker_system_db`)

---

## 1. Baseline Verification Summary

| Check / Suite | Command | Exit Code | Result | Duration | Notes |
|---|---|---:|---|---:|---|
| Git Working Tree Cleanliness | `git status` | `0` | **PASS** | <0.1s | Clean on `main` (`20d711e`), up to date with `origin/main` |
| Python AI Microservice Startup | `python -m uvicorn app.main:app --host 127.0.0.1 --port 8001` | `0` | **PASS** | 1.2s | Healthy on `http://127.0.0.1:8001/health` |
| Python AI Unit & Integration Suite | `pytest -v` (`ai-fine-tuning/`) | `0` | **PASS (7/7)** | 0.76s | 1 Starlette/AnyIO deprecation warning |
| Backend Full Test Suite (`unit` + `integration` + `e2e` + `features`) | `npm run test:all` (`backend/`) | `0` | **PASS (21/21)** | 8.83s | Migrations, RLS, Partitioning, Option B, E2E persistence all green |
| Frontend TypeScript Type Check | `npx tsc --noEmit` (`frontend/`) | `0` | **PASS** | 3.1s | Zero TypeScript errors |
| Frontend Production Build | `npm run build` (`frontend/`) | `0` | **PASS (30/30 static + 1 dynamic)** | 11.9s | Shared First Load JS = `103 kB` |
| Frontend ESLint (`next lint`) | `npm run lint` (`frontend/`) | `1` | **FAIL** | 1.8s | ESLint not configured; `next lint` prompts interactively & exits `1` |
| Backend Dependency Security Scan | `npm audit` (`backend/`) | `1` | **WARN / FAIL (5 advisories)** | 2.1s | 2 High (`unzipper`), 3 Moderate (`uuid`, `minimatch`) |
| Frontend Dependency Security Scan | `npm audit` (`frontend/`) | `1` | **WARN / FAIL (2 advisories)** | 1.9s | 1 High, 1 Moderate (`postcss` inside `next@15.5.31`) |

---

## 2. Detailed Baseline Test Execution Logs

### 2.1 Python AI Microservice (`7 / 7 PASSED`)
- `test_health_and_dataset_stats` — **PASSED** (`allowedToolsCount == 20`, SFT examples >= 15)
- `test_opening_greeting` — **PASSED** (warm Chinese opening greeting with `小追`)
- `test_security_guardrail_blocks_sensitive_data` — **PASSED** (`status == "blocked_security"`)
- `test_off_topic_guardrail_blocks_unrelated_questions` — **PASSED** (`status == "blocked_off_topic"`)
- `test_batch_expense_extraction_from_chat_history` — **PASSED** (3 line items extracted into `expense_add`)
- `test_rbac_permission_denial_blocks_unauthorized_tool` — **PASSED** (`status == "permission_denied"`)
- `test_sse_stream_finalize_emits_tokens_and_done` — **PASSED** (`text/event-stream`, `event: token` + `event: done`)

### 2.2 Backend Node.js Test Suite (`21 / 21 PASSED` in `8,832.97 ms`)
- **Unit Tests (`6/6`)**:
  - `Unit 1` UUID validator rejects SQLi payloads — **PASSED** (`0.79 ms`)
  - `Unit 2` Lowercase text & `toMoney` sanitizer — **PASSED** (`0.18 ms`)
  - `Unit 3` Expense payload normalization & `items_line` summation — **PASSED** (`1.15 ms`)
  - `Unit 4` Income multi-product `items_line` normalization — **PASSED** (`0.38 ms`)
  - `Unit 5` Friend split 7-day overdue flag (`is_overdue`) — **PASSED** (`0.38 ms`)
  - `Unit 6` Card brand detection, receipt generator, `sanitizeUser`, audit DTO — **PASSED** (`0.39 ms`)
- **Integration Tests (`4/4`)**:
  - `Integration 1` `/api/health` & deprecated `/api/invoices` `404` — **PASSED** (`384.83 ms`)
  - `Integration 2` Unauthenticated `401`, invalid UUID `400`, `normal_user` RBAC `403` — **PASSED** (`281.11 ms`)
  - `Integration 3` JWT Access + Refresh rotation & 1-hour inactivity auto-logout (`SESSION_IDLE_TIMEOUT`) — **PASSED** (`116.02 ms`)
  - `Integration 4` PostgreSQL B-tree & GIN trigram index verification — **PASSED** (`5.44 ms`)
- **End-to-End Persistence Test (`1/1`)**:
  - `E2E Full System Flow` (`pin1`–`pin5` registration & role assignment, profile update, friend records, expenses + OCR, income + OCR, friend splits + 10-day overdue alert, payment cards CRUD, plan subscriptions, Python AI guardrails + batch Function Calling + RBAC block, dashboard KPIs, audit trail) — **PASSED** (`3,139.14 ms`)
- **Production Features & Option B Tests (`10/10`)**:
  - `Test 1` Min-cash-flow debt simplification & DuitNow EMVCo CRC16 QR — **PASSED** (`507.24 ms`)
  - `Test 2` Multi-currency FX, Voice/WhatsApp quick log & LHDN tax tags — **PASSED** (`44.78 ms`)
  - `Test 3` Monthly Budgets pace alerts & Zod validation — **PASSED** (`17.25 ms`)
  - `Test 4` Recurring Bills CRUD, subscription detection & run-now — **PASSED** (`27.68 ms`)
  - `Test 5` Group Trips CRUD, shared expenses & settlements — **PASSED** (`32.38 ms`)
  - `Test 6` DuitNow QR share kit & public `/api/splits/public/:token` — **PASSED** (`87.73 ms`)
  - `Test 7` LHDN Tax Summary + real `.xlsx` (`PK`) & `.pdf` (`%PDF-`) binary export — **PASSED** (`135.64 ms`)
  - `Test 8` Declarative partitioning (`relkind = 'p'`), Keyset cursor pagination, Dashboard cache, PostgreSQL RLS (`SET LOCAL ROLE tracker_rls_app`), AI SSE streaming — **PASSED** (`138.25 ms`)
  - `Test 9` Boss SaaS Overview 6-month metrics & Executive AI Advisor — **PASSED** (`211.05 ms`)
  - `Test 10` Option B decoupled custom plans, per-plan workspace access, live page toggle, AI RBAC & SaaS Overview sync — **PASSED** (`223.29 ms`)

---

## 3. Baseline Database Snapshot (`tracker_system_db`)

- **Tables**: 26 base tables (`25` regular `relkind='r'` + `1` declarative range-partitioned parent `audit_logs` `relkind='p'` with 8 partitions).
- **RLS Enabled**: 11 user-owned tables (`expenses`, `income_records`, `friend_records`, `expense_splits`, `notifications`, `payment_cards`, `ai_chat_sessions`, `ai_chat_messages`, `budgets`, `recurring_rules`, `trip_groups`).
- **Accounts**: 5 seed accounts (`pin1`..`pin5`, emails `pin1@gmail.com`..`pin5@gmail.com`, all `Active`).
- **Plans**: 3 active plans (`Free Plan`, `Premium Plan`, `Luxury Plan`, each `15/15` workspace pages).
- **Baseline Anomaly Detected**: `role_page_permissions` has `115` rows (`23` `page_key`s × `5` roles) instead of `110` (`22 × 5`) due to orphaned legacy `admin_billing` entries not cleaned up by `roles/db/migration.js`.
