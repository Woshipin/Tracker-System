# PROJECT DISCOVERY REPORT

**Project:** Tracker System App (`Tracker-System`)  
**Repository Path:** `C:\Users\user\Documents\1_My_Portfolio\Tracker-System`  
**Remote Repository:** `https://github.com/Woshipin/Tracker-System.git`  
**Baseline Commit:** `20d711e` (`main`)  
**Audit Branch:** `audit/full-system-improvement`  
**Audit Timestamp:** `2026-12-26T18:08:00+08:00`

---

## 1. Executive Summary

`Tracker-System` is a multi-tier SaaS personal & small-business financial ledger, receipt OCR, shared-bill splitting, LHDN tax relief reporting, and executive analytics platform composed of **three runtime services** backed by **PostgreSQL 17.6**:

1. **Frontend (`frontend/`)** — Next.js `15.5.31` (App Router) + React `19.3.1` + TypeScript `5.8.3` + Tailwind CSS `4.1.8` + Recharts `2.15.3` + Lucide Icons (`port 3000`).
2. **Backend API (`backend/`)** — Node.js `v26.13.0` + Express `5.3.0` + `pg` `8.20.0` + `zod` `4.6.7` + `jsonwebtoken` `9.0.3` + `bcryptjs` `3.0.3` (`port 5000`).
3. **AI Fine-Tuning & Guardrail Microservice (`ai-fine-tuning/`)** — Python `3.12.10` + FastAPI `0.115.6` + Uvicorn `0.34.0` + Pydantic `2.10.6` (`port 8001`).

---

## 2. Verified Technology Stack & Runtimes

| Layer | Technology | Declared Version | Installed / Runtime Version | Evidence Source |
|---|---|---|---|---|
| Operating System | Windows x64 | — | Windows 10/11 x64 (PowerShell 5.1) | Host probe |
| JS Runtime | Node.js / npm | CommonJS (`backend`), ESM (`frontend`) | Node `v26.13.0`, npm `11.20.0` | `node -v`, `npm -v` |
| Python Runtime | CPython + `.venv` | Python 3.12 | Python `3.12.10` | `ai-fine-tuning/.venv` |
| Database Engine | PostgreSQL | PG 15+ | `PostgreSQL 17.6` (MSVC 64-bit, `localhost:5432`, DB `tracker_system_db`) | `SELECT version()` |
| DB Extensions | `pgcrypto`, `pg_trgm` | Built-in | Active (`gen_random_uuid()`, GIN trigram indexes) | `migration.js` |
| DB Driver / Access | Raw parameterized SQL via `pg.Pool` | `^8.20.0` | `8.20.0` (`max: 50`, `statement_timeout: 15000ms`) | `backend/src/config/db.js` |
| Connection Pooler | PgBouncer (optional infra) | `edoburu/pgbouncer:v1.23.1-p0` | Configured (`pgbouncer.ini`, `docker-compose.infra.yml`), inactive locally | `PGBOUNCER_MODE=false` |
| Frontend Framework | Next.js (App Router) | `^15.3.3` | `15.5.31` | `frontend/node_modules/next` |
| UI Library | React / React DOM | `^19.1.0` | `19.3.1` | `frontend/package.json` |
| Styling & Theme | Tailwind CSS v4 + CSS custom overrides | `^4.1.8` | `4.1.8` (Dark mode default + Light mode) | `frontend/src/app/globals.css` |
| Internationalization | DOM WeakMap + MutationObserver dictionary/regex translator | Custom | 3 languages: English (`en`, default), 简体中文 (`zh`), Bahasa Melayu (`ms`) | `LanguageProvider.tsx`, `translations.ts` |
| Authentication | JWT Access Token (`30m`) + SHA-256 hashed Refresh Token (`7d`, `httpOnly` cookie + JSON) + 1h idle auto-logout | `jsonwebtoken ^9.0.3`, `bcryptjs ^3.0.3` | Active across `verifyAccessToken` & `AuthProvider` | `protect.js`, `auth.controller.js` |
| Authorization | Dual-layer RBAC (`role_page_permissions`) + Option B Decoupled Plan Entitlements (`plans.allowed_pages` JSONB) + PostgreSQL RLS | Custom + PG RLS | 5 roles × 22 pages (15 workspace + 7 admin) + 11 RLS tables | `entitlements.service.js`, `rls.js` |
| Validation | Zod v4 + custom UUID/text normalizers | `^4.6.7` | `4.6.7` | `backend/src/middleware/validate.js` |
| Cache & Rate Limit | `ioredis` (`^6.2.0`) with bounded in-memory LRU fallback (`5,000` keys) | `^6.2.0` | Running in `memory_lru_fallback` locally (`REDIS_URL` empty) | `backend/src/config/cache.js` |
| Queue & Workers | `bullmq` (`^6.9.2`) with `setImmediate` in-process async fallback + `setInterval` scheduler (`6h`) | `^6.9.2` | Running in `in_process_async` locally | `queue.service.js`, `server.js` |
| File Upload & Export | `multer` (`memoryStorage`, 8MB), `exceljs` (`4.4.0`), `pdfkit` (`0.21.0`), `qrcode` (`1.5.4`) | Installed | In-memory buffer OCR, `.xlsx`, `.pdf`, EMVCo DuitNow QR PNG | `upload.js`, `reports.controller.js`, `duitnowQr.service.js` |
| AI Providers | Multi-provider free tier router: Gemini 2.5 Flash -> Groq -> OpenRouter -> Pollinations / Local SFT Intent Engine + SSE streaming | `@google/genai ^1.28.0`, FastAPI `0.115.6` | Local fine-tuned deterministic engine active when external API keys are empty | `gemini.service.js`, `ai-fine-tuning/app/` |
| Testing Frameworks | `node:test` + `node:assert/strict` (Backend), `pytest 8.3.4` (Python AI) | Built-in / `8.3.4` | 21 Node tests + 7 Pytest tests | `backend/src/qa/`, `ai-fine-tuning/tests/` |

---

## 3. Environment & Configuration Discovery (Secrets Redacted)

- **`backend/.env`**: Present (gitignored via `.gitignore`), 25 keys configured:
  - `PORT=5000`, `FRONTEND_URL=http://localhost:3000`
  - `DB_HOST=localhost`, `DB_PORT=5432`, `DB_NAME=tracker_system_db`, `DB_USER=postgres`, `DB_PASSWORD=<REDACTED>`, `DB_POOL_MAX=50`
  - `JWT_ACCESS_SECRET=<REDACTED 42 chars>`, `JWT_REFRESH_SECRET=<REDACTED 43 chars>`, `JWT_ACCESS_EXPIRES_IN=30m`, `JWT_REFRESH_EXPIRES_IN=7d`, `SESSION_IDLE_TIMEOUT_MS=3600000`
  - `GEMINI_API_KEY=<EMPTY>`, `GROQ_API_KEY=<EMPTY>`, `OPENROUTER_API_KEY=<EMPTY>`, `AI_FINE_TUNING_URL=http://127.0.0.1:8001`
  - `REDIS_URL=<EMPTY>`, `PGBOUNCER_MODE=false`, `PGBOUNCER_URL=<EMPTY>`, `AUTO_RENEW_INTERVAL_MS=21600000`
- **`frontend/.env.local`**: Present (gitignored), `NEXT_PUBLIC_API_URL=http://localhost:5000/api`.
- **Available Host CLI Tools**:
  - `node`, `npm`, `python`, `git`, `docker`: **Available**
  - `psql`, `k6`, `redis-cli`: **Not installed as standalone host binaries** (PostgreSQL queries & `EXPLAIN ANALYZE` are executed directly via Node `pg`; load testing uses Node multi-worker HTTP load harness).

---

## 4. Business Domain, Roles & Data Ownership Model

### 4.1 Fixed System Roles (5 Accounts in Baseline DB)
| Account | Email | Role | Default / Active Plan | Scope |
|---|---|---|---|---|
| `pin1` | `pin1@gmail.com` | `superadmin` | `Luxury Plan` (Annual, RM 790) | Full platform + Role & Access matrix + Audit deletion + User deletion |
| `pin2` | `pin2@gmail.com` | `admin` | Admin Staff (Unlimited AI) | SaaS Overview, Users (non-superadmin), Plans, Subscriptions, Transactions, Audit |
| `pin3` | `pin3@gmail.com` | `luxury_user` | `Luxury Plan` (Unlimited AI) | Customer workspace (isolated by `user_id`) |
| `pin4` | `pin4@gmail.com` | `premium_user` | `Premium Plan` (Monthly, RM 29, 100 AI/mo) | Customer workspace (isolated by `user_id`) |
| `pin5` | `pin5@gmail.com` | `normal_user` | `Free Plan` (RM 0, 5 AI/mo) | Customer workspace (isolated by `user_id` & active plan `allowed_pages`) |

### 4.2 Option B Entitlements Model
- **Staff roles (`superadmin`, `admin`)**: Controlled strictly by `role_page_permissions`.
- **Customer accounts (`normal_user`, `premium_user`, `luxury_user`)**: Can subscribe to or be assigned unlimited custom plans (`mapped_role = 'custom'`) without creating new system roles. Effective access to the 15 Workspace modules is `role_page_permissions[role][page] AND plan.allowed_pages.includes(page)`, while monthly AI quota comes from `effectivePlan.aiMonthlyLimit` (`-1` = unlimited).

### 4.3 Core Business Workflows
1. **Itemized Expense & Multi-Product Sales Income Ledger**: Lowercase normalized database storage (`items_name`, `category`, `payment_method`, `source`) with transactional child line items (`expense_items`, `income_items`), live multi-currency conversion to `base_amount_myr`, AI receipt/slip OCR (`multer` memory upload), and Voice/WhatsApp quick text parser.
2. **Friend Records & Itemized Friend Splits**: Full-bill or checked line-item splitting (`split_mode = 'full' | 'items'`), instant `split_tagged` / `split_paid` / `split_reminder` notifications, 7-day overdue red-border alert section (`created_at <= NOW() - INTERVAL '7 days'`), and public DuitNow EMVCo QR payment page (`/pay/[token]`).
3. **Budgets, Recurring Bills, Group Trips & Tax Reports**: Monthly category budgets with linear burn-rate pace alerts, recurring expense/income rules with subscription auto-detection, group trips with min-cash-flow debt simplification (`<= N-1` transfers), and Malaysia LHDN tax relief tracking with `.xlsx` and `.pdf` export.
4. **Guarded AI Financial Assistant (`小追 / Aria`)**: Opening persona greeting in selected language (`en`/`zh`/`ms`), 3-layer security/off-topic/redaction guardrails, 20 allowlisted RBAC-checked Function Calling tools writing directly to PostgreSQL, SSE token streaming, and full conversation persistence (`ai_chat_sessions`, `ai_chat_messages`).
5. **SaaS Billing & Executive Governance**: Saved card vault (masked last4 only, never storing PAN/CVV), subscription checkout & official receipt generation, auto-renewal scheduler, Boss SaaS Overview with 6-month MRR/ARR/conversion charts & Executive AI Advisor, and monthly partitioned `audit_logs`.

---

## 5. Uninspected / Inaccessible Areas
- **None** inside the repository: all 191 non-generated project files (including all 164 `.js/.ts/.tsx/.py` source files) were inventoried and accessible.
- **External Live LLM APIs (Gemini / Groq / OpenRouter)**: Keys are intentionally `<EMPTY>` in local `backend/.env`; external HTTP calls fall back deterministically to the local fine-tuned Python engine and Node local OCR/analysis fallback.
