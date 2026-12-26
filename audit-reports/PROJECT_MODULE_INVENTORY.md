# PROJECT MODULE INVENTORY

**Project:** Tracker System App (`Tracker-System`)  
**Total Tracked / Source Project Files:** 191 files (`164` `.js/.ts/.tsx/.py` code files + `27` config, dataset, infra, and doc files)  
**Baseline Commit:** `20d711e`

---

## 1. Root & Infrastructure Files (6 files)

| File Path | Purpose | Status |
|---|---|---|
| `.gitignore` | Git ignore rules for `node_modules`, `.next`, `.venv`, `.env*`, keys, logs | Active (missing `*.tsbuildinfo`) |
| `README.md` | Quick-start documentation and folder structure overview | Outdated seed emails & legacy `invoices/` listing |
| `dev.js` | One-command process supervisor starting Python AI (`:8001`), Backend (`:5000`), Frontend (`:3000`) | Active |
| `docker-compose.infra.yml` | Optional Docker Compose for PgBouncer (`:6432`) and Redis 7 (`:6379`) | Active (contains hardcoded demo `DB_PASSWORD=123456`) |
| `pgbouncer.ini` | PgBouncer transaction-mode pooling config (`max_client_conn=10000`, `default_pool_size=50`) | Active |
| `frontend/tsconfig.tsbuildinfo` | TypeScript incremental build cache artifact | Tracked in Git (should be gitignored) |

---

## 2. Backend Application (`backend/` — 101 source files)

### 2.1 Entry, Configuration & Cross-Cutting Infrastructure
| Module / Path | Files | Database Tables / Scope | API Prefix |
|---|---|---|---|
| Entry (`src/server.js`) | `server.js` | Express 5 app, CORS, rate limiters, `/api/health`, 6h scheduler | `/api/health` |
| Config (`src/config/`) | `db.js`, `setupDb.js`, `migrateAll.js`, `clearData.js`, `cache.js`, `partitioning.js`, `rls.js` | PG Pool, RLS policies on 11 tables, monthly `audit_logs` partitions, Redis/LRU cache | Internal |
| Middleware (`src/middleware/`) | `protect.js`, `security.js`, `upload.js`, `validate.js`, `pagination.js` | JWT + 1h idle session check, RBAC + Plan page guard, security headers, rate limiter, Multer 8MB upload, Zod schemas, Keyset cursor codec | Internal |
| Shared Services (`src/services/`) | `entitlements.service.js`, `gemini.service.js`, `aiFineTuning.service.js`, `aiTools.service.js`, `queue.service.js` | Option B entitlement engine, multi-provider AI OCR/chat + monthly quota, Python AI client, 20 RBAC AI tools, BullMQ/in-process queue | Internal |

### 2.2 Domain Modules (16 Backend Feature Modules)
| # | Module | Files (`route`, `controller`, `db`, `model`, `migration`, `services`) | PostgreSQL Tables | Mounted Endpoints |
|---:|---|---|---|---|
| 1 | `auth` | `auth.route.js`, `auth.controller.js`, `auth.db.js`, `auth.model.js`, `migration.js` | `users`, `refresh_tokens`, `password_resets`, `ai_usage_logs` | `POST /api/auth/register`, `/login`, `/refresh`, `/forgot-password`, `/reset-password`, `/logout`, `/heartbeat`; `GET /api/auth/me`; `PATCH /api/auth/profile`, `/change-password` |
| 2 | `users` | `users.route.js`, `users.controller.js`, `users.db.js`, `users.model.js` | `users`, `subscriptions`, `ai_usage_logs` | `GET /api/users/friends/search`; `GET /api/users`, `POST /api/users`, `PATCH /api/users/:id`, `DELETE /api/users/:id` |
| 3 | `roles` | `roles.route.js`, `roles.controller.js`, `roles.db.js`, `roles.model.js`, `migration.js` | `role_page_permissions` | `GET /api/roles/me-permissions`, `GET /api/roles/matrix`, `PATCH /api/roles/matrix` |
| 4 | `plans` | `plans.route.js`, `plans.controller.js`, `plans.db.js`, `plans.model.js`, `migration.js` | `plans` (`allowed_pages` JSONB) | `GET /api/plans`, `POST /api/plans`, `PUT /api/plans/:id`, `PATCH /api/plans/:id/pages`, `DELETE /api/plans/:id` |
| 5 | `subscriptions` | `subscriptions.route.js`, `subscriptions.controller.js`, `subscriptions.db.js`, `subscriptions.model.js`, `migration.js` | `payment_cards`, `subscriptions`, `subscription_transactions` | `GET /api/subscriptions/me`, `POST /checkout`, `PATCH /:id/auto-renew`; `GET/POST /cards`, `GET/PUT/DELETE /cards/:id`; `GET /admin/overview`, `POST /admin/ai-analysis`, `POST /admin/ai-chat` |
| 6 | `expenses` | `expenses.route.js`, `expenses.controller.js`, `expenses.db.js`, `expenses.model.js`, `migration.js`, `quickParser.service.js` | `expenses`, `expense_items` | `GET /api/expenses`, `POST /`, `POST /ai-scan`, `POST /quick-parse`, `PUT /:id`, `DELETE /:id` |
| 7 | `income` | `income.route.js`, `income.controller.js`, `income.db.js`, `income.model.js`, `migration.js` | `income_records`, `income_items` | `GET /api/income`, `POST /`, `POST /ai-scan`, `POST /quick-parse`, `PUT /:id`, `DELETE /:id` |
| 8 | `friends` | `friends.route.js`, `friends.controller.js`, `friends.db.js`, `friends.model.js`, `migration.js` | `friend_records` | `GET /api/friends`, `POST /`, `PUT /:id`, `DELETE /:id` |
| 9 | `splits` | `splits.route.js`, `splits.controller.js`, `splits.db.js`, `splits.model.js`, `migration.js`, `duitnowQr.service.js` | `expense_splits` | Public: `GET /api/splits/public/:token`, `POST /public/:token/confirm-paid`; Auth: `GET /api/splits`, `POST /`, `GET /:id/share-qr`, `PUT /:id`, `POST /:id/pay`, `POST /:id/remind`, `DELETE /:id` |
| 10 | `notifications` | `notifications.route.js`, `notifications.controller.js`, `notifications.db.js`, `notifications.model.js`, `migration.js` | `notifications` | `GET /api/notifications`, `PATCH /read-all`, `PATCH /:id/read` |
| 11 | `chat` | `chat.db.js`, `migration.js` | `ai_chat_sessions`, `ai_chat_messages` | Accessed via `dashboard` & `subscriptions` AI controllers |
| 12 | `dashboard` | `dashboard.route.js`, `dashboard.controller.js`, `dashboard.db.js` | Aggregates `expenses`, `income_records`, `expense_splits`, `budgets`, `ai_chat_*` | `GET /api/dashboard/summary`, `/counts`, `/ai-chat/greeting`, `/ai-chat/sessions`, `/ai-chat/sessions/:id/messages`; `POST /ai-analysis`, `/ai-chat`, `/ai-chat/stream`, `/ai-chat/sessions`; `DELETE /ai-chat/sessions/:id` |
| 13 | `audit` | `audit.route.js`, `audit.controller.js`, `audit.db.js`, `audit.model.js`, `migration.js` | `audit_logs` (Declarative `RANGE(created_at)` monthly partitions) | `GET /api/audit-logs`, `POST /api/audit-logs`, `DELETE /api/audit-logs/:id` |
| 14 | `fx` | `fx.route.js`, `fx.controller.js`, `fx.service.js`, `migration.js` | `fx_rates_cache` | `GET /api/fx/rates`, `GET /api/fx/convert` |
| 15 | `budgets` | `budgets.route.js`, `budgets.controller.js`, `budgets.db.js`, `migration.js` | `budgets` | `GET /api/budgets`, `POST /`, `PUT /:id`, `DELETE /:id` |
| 16 | `recurring` | `recurring.route.js`, `recurring.controller.js`, `recurring.db.js`, `migration.js` | `recurring_rules` | `GET /api/recurring`, `POST /`, `POST /run-due`, `POST /:id/run-now`, `PUT /:id`, `DELETE /:id` |
| 17 | `groups` | `groups.route.js`, `groups.controller.js`, `groups.db.js`, `migration.js`, `debtSimplifier.js` | `trip_groups`, `trip_group_members`, `trip_group_expenses`, `trip_settlements` | `GET/POST /api/groups`, `GET/PUT/DELETE /:id`, `POST/DELETE /:id/members(/:memberId)`, `POST/DELETE /:id/expenses(/:expenseId)`, `POST /:id/settlements` |
| 18 | `reports` | `reports.route.js`, `reports.controller.js`, `lhdn.constants.js` | Reads `expenses`, `income_records`, `expense_splits` | `GET /api/reports/tax-summary`, `GET /export/xlsx`, `GET /export/pdf` |
| 19 | `qa` | `unit.test.js`, `integration.test.js`, `e2e.test.js`, `features_production.test.js` | Automated test suites | `npm run test:all` (21 tests) |

---

## 3. Python AI Fine-Tuning Microservice (`ai-fine-tuning/` — 17 files)

| Path | Role |
|---|---|
| `app/main.py` | FastAPI endpoints: `GET /health`, `POST /api/ai/greeting`, `/api/ai/plan`, `/api/ai/finalize`, `/api/ai/stream-finalize` (SSE), `/api/ai/analyze`, `GET /api/ai/dataset/stats` |
| `app/config.py` | Environment loader for `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, host/port |
| `app/guardrails.py` | 3-tier safety engine: sensitive credential/DB/CVV block, off-topic domain block, output PAN/secret/bcrypt redaction |
| `app/tools_schema.py` | Strict JSON schemas & `required_page` mappings for the 20 allowlisted Function Calling tools |
| `app/prompts.py` | Multilingual (`en`, `zh`, `ms`) opening greeting builder, persona prompt (`小追 / Aria`), SFT stats loader |
| `app/intent_engine.py` | Local deterministic fine-tuned NLU & multi-item batch extraction engine + empathetic zero-hallucination response composer |
| `app/llm_router.py` | Multi-LLM Function Calling dispatcher (`Gemini -> Groq -> OpenRouter -> local_finetuned_engine`) |
| `scripts/prepare_finetune.py` | Exports SFT dataset (`dataset/tracker_sft_dataset.jsonl`) into Gemini & OpenAI LoRA JSONL formats (`exports/`) |
| `dataset/*.json*` | `tracker_sft_dataset.jsonl`, `system_knowledge.json`, `eval_cases.json` |
| `tests/test_ai_service.py` | Pytest suite covering health, greeting, guardrails, batch expense extraction, RBAC denial, SSE streaming |

---

## 4. Frontend Application (`frontend/` — 49 source files)

### 4.1 App Router Pages (`src/app/` — 28 route files + `layout.tsx`, `loading.tsx`, `globals.css`)
| Route | File | Access Level | Required `pageKey` |
|---|---|---|---|
| `/` | `src/app/page.tsx` | Public redirect (`/dashboard` or `/login`) | — |
| `/login` | `src/app/login/page.tsx` | Public (prefilled `pin1@gmail.com` / `Pin@776253` + Remember Me + Password Eye) | — |
| `/register` | `src/app/register/page.tsx` | Public (User Name, Email, Password + strong password validation) | — |
| `/reset-password` | `src/app/reset-password/page.tsx` | Public (6-digit OTP reset flow) | — |
| `/pay/[token]` | `src/app/pay/[token]/page.tsx` | Public dynamic DuitNow QR & 1-click payment confirmation page | — |
| `/dashboard` | `src/app/dashboard/page.tsx` | Authenticated Workspace | `dashboard` (+ `ai_analysis` for Chatbot) |
| `/expenses` | `src/app/expenses/page.tsx` | Authenticated Workspace | `expenses` |
| `/income` | `src/app/income/page.tsx` | Authenticated Workspace | `income` |
| `/budgets` | `src/app/budgets/page.tsx` | Authenticated Workspace | `budgets` |
| `/recurring` | `src/app/recurring/page.tsx` | Authenticated Workspace | `recurring` |
| `/splits` | `src/app/splits/page.tsx` | Authenticated Workspace | `splits` |
| `/groups` | `src/app/groups/page.tsx` | Authenticated Workspace | `groups` |
| `/friends` | `src/app/friends/page.tsx` | Authenticated Workspace | `friends` |
| `/reports` | `src/app/reports/page.tsx` | Authenticated Workspace | `reports` |
| `/notifications` | `src/app/notifications/page.tsx` | Authenticated Workspace | `notifications` |
| `/billing` | `src/app/billing/page.tsx` | Authenticated Workspace | `billing` |
| `/payment-cards` | `src/app/payment-cards/page.tsx` | Authenticated Workspace | `payment_cards` |
| `/transactions` | `src/app/transactions/page.tsx` | Authenticated Workspace | `transactions` |
| `/profile` | `src/app/profile/page.tsx` | Authenticated Workspace | `profile` |
| `/admin` | `src/app/admin/page.tsx` | Redirect -> `/admin/overview` | — |
| `/admin/billing` | `src/app/admin/billing/page.tsx` | Legacy redirect -> `/admin/overview` | — |
| `/admin/overview` | `src/app/admin/overview/page.tsx` | Admin / Super Admin | `admin_overview` |
| `/admin/users` | `src/app/admin/users/page.tsx` | Admin / Super Admin | `admin_users` |
| `/admin/plans` | `src/app/admin/plans/page.tsx` | Admin / Super Admin | `admin_plans` |
| `/admin/subscriptions` | `src/app/admin/subscriptions/page.tsx` | Admin / Super Admin | `admin_subscriptions` |
| `/admin/transactions` | `src/app/admin/transactions/page.tsx` | Admin / Super Admin | `admin_transactions` |
| `/admin/roles` | `src/app/admin/roles/page.tsx` | Super Admin (2-tab Role Matrix + Plan Workspace Access) | `admin_roles` |
| `/admin/audit` | `src/app/admin/audit/page.tsx` | Admin / Super Admin | `admin_audit` |

### 4.2 Shared UI Components & Libraries (`src/components/`, `src/lib/` — 18 files)
- **Providers & Shell**: `AuthProvider.tsx`, `ThemeProvider.tsx`, `LanguageProvider.tsx`, `AlertProvider.tsx`, `AppShell.tsx` (`PersistentAppLayout` + `AppShell`), `PreferenceControls.tsx`
- **Interactive Widgets**: `RobotChatbot3D.tsx` (`dashboard` & `saas_executive` modes, SSE streaming), `VoiceQuickLogModal.tsx` (Web Speech API + WhatsApp paste), `RealisticCreditCard.tsx`
- **Primitives**: `Modal.tsx` (React Portal viewport-centered), `ConfirmDeleteModal.tsx`, `FilterBar.tsx`, `Pagination.tsx`, `PasswordInput.tsx`, `LoadingButton.tsx`, `BrandLoader.tsx`
- **Utilities**: `lib/api.ts` (JWT auto-refresh fetch client), `lib/format.ts`, `lib/translations.ts` (~88.7 KB EN/ZH/BM dictionary + dynamic regex matchers)

---

## 5. Code Comment & Junior-Readability Compliance Inventory
- **146 / 164** code files already include Chinese header documentation (`文件说明：...`).
- **18 / 164** code files currently lack Chinese header/section comments (logged in `INITIAL_RISK_REGISTER.md` for Phase 12 remediation).
