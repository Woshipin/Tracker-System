# AUTOMATED TEST AUDIT REPORT (BASELINE)

**Project:** Tracker System App (`Tracker-System`)  
**Phase:** Phase 8 — Existing Automated Test Coverage & Gap Analysis  
**Baseline Commit:** `20d711e`

---

## 1. Existing Automated Test Infrastructure

| Suite File | Runner | Tests | Baseline Status | Coverage Scope |
|---|---|---:|---|---|
| `backend/src/qa/unit.test.js` | `node:test` | 6 | **6 / 6 PASS** | UUID validator, lowercase/money normalizers, Expense/Income line-item calculators, 7-day split overdue DTO, card brand/receipt helpers, `sanitizeUser`, audit DTO |
| `backend/src/qa/integration.test.js` | `node:test` | 4 | **4 / 4 PASS** | `/api/health`, `/api/invoices` 404 removal, 401/400-UUID/403-RBAC guards, JWT refresh + 1h idle auto-logout (`SESSION_IDLE_TIMEOUT`), PostgreSQL B-tree & GIN index presence |
| `backend/src/qa/e2e.test.js` | `node:test` | 1 (multi-stage) | **1 / 1 PASS** | Full DB reset + registration of `pin1`–`pin5` across all 5 roles, profile update, friend records, expenses + OCR, income + OCR, friend splits + 10-day overdue alert, payment cards CRUD, plan checkout, Python AI guardrails + batch Function Calling + RBAC block, dashboard KPIs, audit trail |
| `backend/src/qa/features_production.test.js` | `node:test` | 10 | **10 / 10 PASS** | Min-cash-flow debt simplification, DuitNow EMVCo CRC16 QR, FX conversion, Voice/WhatsApp quick parse, Budgets + Zod, Recurring bills + detection, Group trips + settlements, Public `/splits/public/:token`, LHDN `.xlsx` & `.pdf` export, Partitioning + Keyset cursor + Cache + PG RLS (`tracker_rls_app`) + AI SSE stream, Boss SaaS Overview + Executive AI, Option B custom decoupled plans |
| `ai-fine-tuning/tests/test_ai_service.py` | `pytest 8.3.4` | 7 | **7 / 7 PASS** | `/health`, opening greeting, sensitive security block, off-topic block, batch expense history extraction, RBAC permission denial, SSE token streaming |
| **Baseline Total** | — | **28** | **28 / 28 PASS** | — |

---

## 2. Identified Automated Test Gaps (To Be Extended in Phase 12 & 13)

Despite 28 passing tests, our Phases 3–6 audit uncovered specific security, concurrency, and edge-case scenarios **not yet covered** by automated regression assertions:

1. **Admin RBAC Matrix Direct-HTTP Enforcement**: Testing that disabling `admin_users`, `admin_plans`, `admin_audit`, `admin_overview`, or `admin_roles` in `role_page_permissions` actually blocks `admin` (`pin2`) with HTTP `403` on direct API calls (`SEC-01`).
2. **Magic-Byte File Upload Spoofing Rejection**: Testing that HTML/executable buffers disguised with `Content-Type: image/png` or `application/pdf` are rejected with HTTP `400` without consuming AI credits (`SEC-04`).
3. **Password Reset Hardening & Brute-Force Lockout**: Testing uniform non-enumerating `forgot-password` responses, OTP lockout after 5 wrong guesses (`SEC-02`), and session revocation on `changePassword` (`SEC-07`).
4. **Malformed Query Date / Filter Negative Tests**: Testing `?startDate=not-a-date`, `?month=bad-month`, and blank `/api/users/friends/search?q=` (`EDGE-DATE-01`, `SEC-06`).
5. **Multi-Currency Dashboard Consistency**: Testing that foreign-currency expenses (`SGD` / `USD`) reflect their MYR-converted `base_amount_myr` identically across Dashboard KPIs, Monthly Trends, Budgets, and LHDN Tax Reports (`EDGE-FX-01`).
6. **Atomic AI Quota & Group Member Referential Protection**: Testing concurrent AI quota enforcement at the monthly limit ceiling (`EDGE-CONC-01`) and preventing silent cascade deletion of group expenses when attempting to delete an active payer member (`DB-INT-01`).
7. **Cleanup Leak in `features_production.test.js`**: `test.after` closed `http.Server` without `await pool.end()`.

All 7 test gaps will be added in a dedicated `backend/src/qa/security_edge_regression.test.js` suite wired into `npm run test:all` without introducing duplicate testing frameworks.

---

## 3. Final Post-Remediation Automated Test Execution (Phase 12 & 13)

Executed via `pytest -v` (in `ai-fine-tuning/`) and `npm run test:all` (in `backend/`):

| Suite File | Runner | Total | Passed | Failed | Duration | Verified Scope |
|---|---|---:|---:|---:|---:|---|
| `ai-fine-tuning/tests/test_ai_service.py` | `pytest 8.3.4` | 7 | **7** | 0 | `0.49s` | Greeting i18n, sensitive security guardrail, off-topic guardrail, batch expense extraction, RBAC tool denial, SSE token stream |
| `backend/src/qa/unit.test.js` | `node:test` | 6 | **6** | 0 | `2.85ms` | UUID validator, text/money normalizers, Expense/Income line-item sums, 7-day overdue split flag, card/receipt/audit DTOs |
| `backend/src/qa/integration.test.js` | `node:test` | 4 | **4** | 0 | `626.5ms` | Health check, `/api/invoices` 404 removal, 401/400/403 guards, JWT refresh + 1h idle auto-logout, B-tree & GIN trigram index presence |
| `backend/src/qa/e2e.test.js` | `node:test` | 1 | **1** | 0 | `2,514.2ms` | Full lifecycle across `pin1`–`pin5` (5 roles), CRUD + OCR + splits + payment cards + subscriptions + Python AI Function Calling + DB persistence |
| `backend/src/qa/features_production.test.js` | `node:test` | 10 | **10** | 0 | `1,248.5ms` | Debt simplification, DuitNow EMVCo QR, live FX, quick parse, Budgets + Zod, Recurring bills, Group trips, Public `/pay/:token`, LHDN `.xlsx`/`.pdf`, Partitioning + Keyset cursor + Cache + PG RLS + AI SSE, Boss SaaS Overview, Option B custom plans (+ clean `pool.end()`) |
| `backend/src/qa/security_edge_regression.test.js` *(NEW)* | `node:test` | 10 | **10** | 0 | `2,152.7ms` | CSP/CORP/production health minimization, Admin RBAC matrix direct-HTTP `403` + 110 clean rows, magic-byte upload spoofing `400` (`0` AI quota), forgot-password anti-enumeration + 5-try OTP lockout + `changePassword` session revocation, `<2`-char friend search guard, 10 malformed date `400` probes, built-in Free Plan delete guard + strong admin user password, multi-currency `SGD -> MYR` Dashboard consistency, 5-way concurrent AI quota `FOR UPDATE` lock, group member foreign-UUID & active-expense delete protection |
| **Combined Automated Total** | — | **38** | **38** | **0** | **`9.96s` total** | **100% Pass Rate (`0` unresolved failures)** |

