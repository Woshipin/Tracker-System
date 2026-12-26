# GIT CHANGELOG

**Protected Baseline Branch:** `main` (`20d711e`, 100% untouched)  
**Dedicated Audit & Remediation Branch:** `audit/full-system-improvement`

---

## Logical Commit History on `audit/full-system-improvement`

| Order | Commit SHA | Commit Message | Summary of Verified Changes |
|---:|---|---|---|
| 1 | `5368a99` | `audit: initial project baseline` | Phase 0 & 1 baseline discovery, module inventory, baseline test evidence, initial risk register, and Git safety guides (zero source files touched). |
| 2 | `8e2879a` | `fix: critical security issues` | Enforced `requirePageAccess`/`requireAnyPageAccess` across admin & shared routes; magic-byte upload signature validation; CSPRNG OTP + 5-try lockout + anti-enumeration `forgotPassword` + `changePassword` session revocation; `<2`-char friend search guard; strong admin user password check; CSP/CORP headers; fail-fast production JWT secret check; graceful shutdown; sanitized error responses; parameterized `docker-compose.infra.yml`; untracked `tsconfig.tsbuildinfo`. |
| 3 | `93a0861` | `fix: backend business logic` | Removed orphaned `admin_billing` rows (`110` clean permission rows); added `20s` coherent entitlements cache; protected built-in `Free Plan` from deletion; added `FOR UPDATE` row lock on `assertAndConsumeAiQuota`; unified multi-currency `base_amount_myr` sums in `dashboard.db.js`; added `convertToMyr` & audit logs to quick/AI income; added `FOR UPDATE SKIP LOCKED` on recurring & auto-renewal jobs; batched `groups.db.js` queries & protected active group members from cascade deletion. |
| 4 | `1a669a4` | `fix: database and query optimization` | Replaced `TO_CHAR`/`EXTRACT` filters with index- & partition-pruning-friendly `monthToDateRange` `TIMESTAMPTZ`/`DATE` ranges across 8 DB modules; skipped redundant `COUNT(*)` in keyset `cursor` mode + added 15s count cache; upgraded `users.db.js` to `LEFT JOIN LATERAL`; added batch `listMessagesForSessions`. |
| 5 | `7d25feb` | `perf: performance improvements` | Rewrote `reports.controller.js` annual tax summary & PDF export to SQL `SUM`/`COUNT` aggregation (`10,048 ms / +566.7 MB` -> `288 ms / +0.28 MB` on 621k rows); collapsed `getSidebarCounts` from 15 SQL queries into 1 scalar-subquery SQL execution with 15s single-flight cache. |
| 6 | `74c1dbb` | `fix: frontend functionality` | Added `canAccessPage` pre-fetch guards across 16 protected pages (eliminating background `403` requests); added Next.js `app/error.tsx` recovery boundary; added 5 missing audit modules to `/admin/audit`; added 2+ char registered-friend search input to Expense & Split modals; configured `npm run lint` (`tsc --noEmit`); added missing Chinese file headers. |
| 7 | `811f4be` | `fix: responsive UI and UX` | Offset toast container to `top-16` (`64px`, below `56px` topbar); added `@media (min-width: 768px)` sticky right `Actions` column; responsive `md:w-[224px] lg:w-[268px]` sidebar & mobile drawer `<Lock />` feedback; WCAG 2.2 AA `PasswordInput` keyboard focus + `aria-pressed`, `Modal` `aria-labelledby`, `ConfirmDeleteModal` `aria-label`, and `RealisticCreditCard` `break-words`; completed 100% Chinese code headers. |
| 8 | `80ef578` | `test: unit, integration, API, security, and concurrency coverage` | Added `backend/src/qa/security_edge_regression.test.js` (10 new security, malformed-date, multi-currency, concurrency & integrity tests), minimized production `/api/health`, added `pool.end()` cleanup in `features_production.test.js`, bringing automated test total to `38 / 38 PASS`. |
| 9 | `eec9a1e` | `perf: single-flight coherent caching for auth, expenses, and notifications` | Upgraded session auth, expense list, and notification inbox reads to single-flight `cacheGetOrLoad` with immediate write-through invalidation (`10,000 VUs` -> `2,609 RPS`, `P95 = 10.75 ms`, `0.00%` error rate; `15,000 VUs` -> `3,375.6 RPS`, `P95 = 13.62 ms`, `0.00%` error rate). |
| 10 | *(HEAD)* | `docs: final audit reports` | Completed all 20 `/audit-reports/` deliverables and updated `README.md`. |
