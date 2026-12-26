# ARCHITECTURE AUDIT REPORT

**Project:** Tracker System App (`Tracker-System`)  
**Phase:** Phase 2 — Complete System Architecture Audit  
**Baseline Commit:** `20d711e`

---

## 1. Architectural Overview & System Topology

`Tracker-System` employs a **3-tier modular service architecture**:

```text
[ Next.js 15 App Router (:3000) ]
   │  REST JSON + FormData + SSE (JWT Bearer + httpOnly Refresh Cookie)
   ▼
[ Node.js / Express 5 API (:5000) ] ──(HTTP JSON + SSE)──► [ Python FastAPI AI Service (:8001) ]
   │  ├─ pg.Pool (max=50 / PgBouncer-ready)                     └─ Guardrails + RBAC Tool Planner
   │  ├─ Cache/RateLimit (Redis or Bounded Memory LRU)             + Multi-LLM Router / Local SFT
   │  └─ Queue (BullMQ or In-Process setImmediate)
   ▼
[ PostgreSQL 17.6 (:5432, tracker_system_db) ]
   └─ 26 Base Tables (UUID PKs, 11 RLS Tables, Monthly Range-Partitioned audit_logs, B-Tree + GIN Trigram Indexes)
```

---

## 2. Frontend Architecture Evaluation (`frontend/`)

### Strengths
- **Clean Provider Hierarchy**: `ThemeProvider` -> `LanguageProvider` -> `AlertProvider` -> `AuthProvider` -> `PersistentAppLayout` prevents layout remounting or sidebar scroll jumps across route transitions.
- **Centralized Token Refresh (`src/lib/api.ts`)**: Single-flight `refreshInFlight` promise deduplicates concurrent `401` refresh calls so simultaneous page requests never trigger refresh storms.
- **Portal-Centered Modals (`src/components/Modal.tsx`)**: Renders onto `document.body` via `createPortal` with ESC key handling and body scroll lock.
- **Zero-Bundle-Bloat i18n (`LanguageProvider.tsx` + `translations.ts`)**: `WeakMap`-backed text/attribute node tracker translates static & dynamic DOM text across EN / 中文 / BM without rewriting every component tree.

### Architectural Defects Identified
1. **`ARCH-FE-01` (Medium) — Parent `useEffect` Runs Before Child `<AppShell requiredPageKey>` Guard**:
   - **Evidence**: Inspection of all 28 `page.tsx` files showed **16 of 21 protected pages** (`expenses`, `income`, `splits`, `friends`, `notifications`, `billing`, `payment-cards`, `transactions`, `profile`, `admin/overview`, `admin/users`, `admin/plans`, `admin/subscriptions`, `admin/transactions`, `admin/roles`, `admin/audit`) invoke `apiRequest(...)` inside the page component's `useEffect` without checking `canAccessPage(pageKey)` first.
   - **Impact**: In React, parent `useEffect` hooks fire even when `<AppShell>` short-circuits its children to render `<PageAccessRestricted />`. Direct URL navigation to a restricted page fires unnecessary `403` network requests and error toasts.
2. **`ARCH-FE-02` (Low) — Missing Global React Error Boundary (`app/error.tsx`)**:
   - No Next.js App Router `error.tsx` boundary exists to catch unexpected client rendering exceptions gracefully with a branded recovery UI.
3. **`ARCH-FE-03` (Low) — Unconfigured ESLint Script (`npm run lint`)**:
   - `frontend/package.json` defines `"lint": "next lint"`, which fails (`exit code 1`) in CI/non-TTY environments because no ESLint config is present.
4. **`ARCH-FE-04` (Low) — Unused Legacy Redirect Route & Orphaned DB Permission**:
   - `frontend/src/app/admin/billing/page.tsx` is a legacy redirect, and `role_page_permissions` retains 5 orphaned `admin_billing` rows in PostgreSQL.

---

## 3. Backend & Python AI Architecture Evaluation (`backend/`, `ai-fine-tuning/`)

### Strengths
- **Consistent Domain Modularity**: Every domain module follows a predictable, junior-friendly `route/ -> controller/ -> db/ -> model/ -> migration.js` structure.
- **Defense-in-Depth AI Architecture**: AI Function Calling never executes SQL inside the Python LLM layer; Python (`:8001`) only plans tool calls against RBAC-filtered schemas, while Node.js (`aiTools.service.js`) re-verifies `resolveUserPagePermissions` against PostgreSQL before mutating user-scoped data.
- **Graceful Infrastructure Fallbacks**: `cache.js` and `queue.service.js` automatically run via Redis/BullMQ when `REDIS_URL` is configured and degrade cleanly to bounded in-memory LRU (`MAX_LOCAL_ENTRIES = 5000`) and `setImmediate` locally.

### Architectural Defects Identified
1. **`ARCH-BE-01` (High) — Unbounded In-Memory Aggregation in `reports.controller.js`**:
   - `buildAnnualReportData` fetches `SELECT *` for an entire year of `expenses`, `income_records`, and `expense_splits` into Node.js memory to sum totals in JS, violating server-side aggregation principles for 1M+ records.
2. **`ARCH-BE-02` (High) — Per-Request Uncached Auth & Sidebar Count DB Fan-Out**:
   - `verifyAccessToken` (`protect.js`) executes 2 sequential DB queries on *every* authenticated HTTP request.
   - `getSidebarCounts` (`dashboard.controller.js`) executes 10–15 parallel `COUNT(*)` queries (including an uncached `SELECT COUNT(*) FROM audit_logs`) on every refresh/load.
3. **`ARCH-BE-03` (Medium) — Inconsistent Global Error Handler & Raw Exception Exposure**:
   - `server.js` line 127 maps unhandled errors without `err.statusCode` to HTTP `400` instead of `500`, and 15+ controllers return `res.status(500).json({ error: err.message })`, exposing raw PostgreSQL syntax/constraint messages.
4. **`ARCH-BE-04` (Medium) — N+1 Queries in `listChatSessions` & `listGroups`**:
   - `dashboard.controller.js` `listChatSessions` queries messages per session in a `Promise.all(sessions.map(...))` loop (`1 + N` queries).
   - `groups.db.js` `listGroups` runs `hydrateGroup` (3 queries per group = `1 + 3N` queries).
5. **`ARCH-BE-05` (Low) — Junior-Friendly Documentation Gap**:
   - 18 of 164 code files lack top-of-file Chinese purpose headers (`文件说明：...`).

---

## 4. Architecture Quality Scorecard (Pre-Fix Baseline)

| Dimension | Baseline Rating | Rationale |
|---|---|---|
| Modularity & Separation of Concerns | **9.0 / 10** | Clean 1:1 module boundaries across 16 backend modules + isolated Python AI service |
| Maintainability & Junior Readability | **8.5 / 10** | Clear SQL & controller flow; 18 small files need Chinese header comments |
| Security Architecture | **7.5 / 10** | Strong JWT+Refresh+1h idle+RLS design, but 4 admin routes lack `requirePageAccess` & file uploads lack magic-byte verification |
| Scalability (1M+ rows / 10k VUs) | **7.0 / 10** | Keyset cursor & monthly partitions exist, but `TO_CHAR(...)` predicates defeat indexes/partition pruning and `reports` loads full year into RAM |
| Reliability & Fault Tolerance | **8.0 / 10** | Multi-provider AI & cache/queue fallbacks work well; needs atomic locks on quota/recurring jobs & sanitized 500 handler |
