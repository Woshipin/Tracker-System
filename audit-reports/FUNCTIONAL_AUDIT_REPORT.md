# FUNCTIONAL & BUSINESS LOGIC AUDIT REPORT

**Project:** Tracker System App (`Tracker-System`)  
**Phase:** Phase 3 — Complete Functionality, Business Logic, Edge Case & CRUD Audit  
**Baseline Commit:** `20d711e`

---

## 1. End-to-End Module Functional Matrix

| Module | CRUD / Core Operations | Search / Filter / Pagination | Business Rules Verified | Audit Findings |
|---|---|---|---|---|
| Authentication & Sessions | Register, Login (Email or Username), Refresh, Logout, Heartbeat, Forgot/Reset Password | — | 8+ char strong password, 1h idle auto-logout (`SESSION_IDLE_TIMEOUT`), SHA-256 refresh hash | `changePassword` does not revoke other active sessions; `forgotPassword` returns 404 on unknown email & exposes `devVerificationCode` unconditionally |
| Expense Tracker | Add, View, Edit, Delete, AI Receipt Scan, Voice/WhatsApp Quick Parse | Search, Category, Payment Method, Source, Tax Tag, Month, Date Range, Hybrid Offset + Keyset Cursor | Lowercase DB storage, transactional `expense_items` summation, FX conversion to `base_amount_myr`, async budget pace trigger | `?startDate=invalid` throws HTTP `500` raw PG error (`EDGE-DATE-01`) |
| Income Records | Add, View, Edit, Delete, AI Slip Scan, Voice/WhatsApp Quick Parse | Search, Category, Month, Date Range, Hybrid Offset + Keyset Cursor | Multi-product `income_items` summation, lowercase DB fields | `removeIncome` & `aiScanIncome` miss `cacheDelPrefix('dash:...')`; `aiScanIncome` & `quickParseIncome` miss `convertToMyr` FX normalization; `quickParseIncome` auto-save misses audit log |
| Friend Splits & Tags | Create (`full` or `items`), View, Edit, Pay, Remind, Delete, DuitNow QR, Public `/pay/[token]` | Tab (`owed_to_me` / `tagged_to_me`), Search, Status, Category, Month, Date Range, Pagination | 7-day overdue red-border flag (`is_overdue`), instant notifications (`split_tagged`, `split_paid`, `split_reminder`), EMVCo CRC16 QR | Mutations do not invalidate `dash:${userId}` cache; `confirmPublicSplitPaid` is non-atomic on double-submit (duplicate notifications/audit rows) |
| Friend Records | Add, View, Edit, Delete | Search, Category, Status, Month, Date Range, Pagination | Auto-stamps `record_date` & `record_time` on Add/Edit; auto-links registered user by email | Malformed `startDate`/`endDate` causes HTTP `500` |
| Notifications | List + 7-Day Overdue Splits section, Mark Read, Mark All Read | Search, Status (`Read`/`Unread`), Month, Date Range, Pagination | Newest-first ordering, overdue splits pinned at top | Malformed `startDate`/`endDate` causes HTTP `500` |
| Budgets & Alerts | Upsert, List with burn-rate metrics, Edit, Delete | Month filter (`YYYY-MM`) | Linear daily burn rate, projected overshoot, safe daily spend, deduplicated `last_alert_level` notifications | Working accurately; uses `base_amount_myr` |
| Recurring Bills | Add, List + Auto-Detected Subscriptions, Edit, Delete, Run Now, Run Due | Entry type, Status, Search | Advances `next_run_date` (`daily`/`weekly`/`monthly`/`yearly`), logs real Expense/Income + FX | `processDueRecurringRules` & `runNow` lack row-level `FOR UPDATE` locking against concurrent double execution |
| Group Trips | Create/Edit/Delete Group, Add/Remove Member, Add/Remove Shared Expense, Settle | Group list & detail | Min-Cash-Flow debt simplification (`<= N-1` transfers), multi-currency `base_amount_myr` | `addGroupExpense` & `recordSettlement` do not validate that member UUIDs belong to the target `group_id`; `removeMember` allows deleting a member referenced by existing expenses/settlements |
| Tax & Reports | Malaysia LHDN YA Summary, `.xlsx` 4-sheet export, `.pdf` statement export | Year (`YYYY`) | 8 LHDN relief caps, 11% estimated tax savings, OpenXML `.xlsx` & `%PDF-` binary output | Loads unbounded yearly `SELECT *` into memory instead of SQL `SUM()` |
| Plans, Billing, Cards & Transactions | Unlimited Custom Plans (Option B), Card Vault CRUD, Checkout, Auto-Renew toggle, Receipts | Search, Status/Brand, Month, Date Range, Pagination | Masked cards (`•••• last4`, zero PAN/CVV stored), decoupled `mapped_role='custom'` + `allowed_pages` | `deletePlanById` allows deleting built-in `slug='free'` fallback plan or plans with active subscribers without guard |
| Dashboard & SaaS Overview + AI | Personal KPIs, 6-mo trends, Boss SaaS MRR/ARR/Conversion, Aria AI Chatbot (20 tools + SSE) | Year, Month, Date Range, Activity Pagination | Strict RBAC + Plan page checks on AI Function Calling, persistent `ai_chat_sessions` | **Multi-currency mismatch (`LOGIC-01`)**: `dashboard.db.js` sums raw `total_price` / `total_amount` instead of `base_amount_myr` (mixing SGD/USD face values directly with MYR!); `aiTools.service.js` `expense_add` / `income_add` skip `convertToMyr` & `cacheDelPrefix('dash:...')` |

---

## 2. Live Edge-Case & Boundary Test Evidence

| Case ID | Input / Scenario | Expected Behavior | Baseline Actual Behavior | Verdict |
|---|---|---|---|---|
| `EDGE-DATE-01` | `GET /api/expenses?startDate=not-a-date` | `400 Bad Request` (validation error) | **`500 Internal Server Error`** (`invalid input syntax for type date: "not-a-date"`) | **DEFECT (MEDIUM)** |
| `EDGE-NEG-01` | `POST /api/expenses` with `total_price: -99` | `400 Bad Request` | `400 Bad Request` (`toMoney` clamps `<0` to `0`, rejected by `total_price <= 0`) | **PASS** |
| `EDGE-ZERO-01` | `POST /api/budgets` with `monthly_limit: -100` | `400 Bad Request` with `fields.monthly_limit` | `400 Bad Request` (`Zod` `positive()` check) | **PASS** |
| `EDGE-UNI-01` | Unicode + Emoji + SQLi + `<script>` in `items_name` | `201 Created`, parameterized storage, React auto-escaped | `201 Created`, stored safely via `$1..$15` bind params, no SQL execution | **PASS** |
| `EDGE-UUID-01` | Non-UUID `:id` param (`not-a-valid-uuid`, `1-or-1=1`) | `400 Bad Request` | `400 Bad Request` via `validateUuidParam` | **PASS** |
| `EDGE-FX-01` | Foreign currency expense (`SGD 50.00` -> `MYR ~165.60`) reflected in Dashboard total | Dashboard `totalExpense` sums `base_amount_myr` (`~165.60`) | Dashboard `totalExpense` summed raw `total_price` (`50.00`) while Budgets & Tax Reports summed `base_amount_myr` (`~165.60`) — **cross-page discrepancy!** | **DEFECT (HIGH)** |
| `EDGE-CONC-01` | Concurrent AI calls near monthly quota ceiling (`5/5`) | Strict enforcement at `5/5` (`403` on 6th) | Non-transactional `COUNT(*)` + `INSERT` allows concurrent burst to exceed `limit` | **DEFECT (MEDIUM)** |
