# DATABASE & DATA INTEGRITY AUDIT REPORT

**Project:** Tracker System App (`Tracker-System`)  
**Phase:** Phase 5 — Database Architecture, Query Plans, 1M+ Dataset Testing & Data Integrity Audit  
**Database Engine:** `PostgreSQL 17.6 on x86_64-windows (64-bit)`  
**Primary Database:** `tracker_system_db` (untouched; 5 real seed users `pin1`–`pin5`)  
**Isolated 1M+ Benchmark Database:** `tracker_system_perf_audit_db` (`1,050,000` `expenses` + `1,020,000` partitioned `audit_logs`)

---

## 1. Schema, Constraint & Relationship Audit

- **26 Base Tables**: All primary keys use `UUID` (`DEFAULT gen_random_uuid()` via `pgcrypto`); `audit_logs` uses composite `PRIMARY KEY (id, created_at)` with `PARTITION BY RANGE (created_at)` across monthly partitions (`audit_logs_y2026m10` .. `audit_logs_y2027m04` + `audit_logs_default`).
- **Foreign Keys & Referential Integrity**: 35 base-table foreign keys verified via `pg_constraint`:
  - User-owned child tables cascade cleanly on user deletion (`ON DELETE CASCADE`).
  - Financial audit & billing history tables preserve records via `ON DELETE SET NULL` (`audit_logs.actor_user_id`, `subscription_transactions.plan_id`, `subscription_transactions.subscription_id`, `subscriptions.payment_card_id`).
- **Row-Level Security (RLS)**: Enabled on 11 user-owned tables with non-superuser verification role `tracker_rls_app` (`NOBYPASSRLS`).
  - *Note*: Default local connection uses superuser `postgres` (which bypasses PG RLS unless `SET LOCAL ROLE tracker_rls_app` is active in `withRlsContext`), while application SQL enforces `WHERE user_id = $1`.
- **Unique Constraints Verified**: `users(email)`, `users(username)`, `plans(slug)`, `role_page_permissions(role_key, page_key)`, `budgets(user_id, category, budget_month)`, `fx_rates_cache(base_currency, target_currency)`, `subscription_transactions(receipt_no)`, `subscription_transactions(transaction_ref)`.

---

## 2. Progressive Large Dataset Benchmark (`10k -> 100k -> 500k -> 1,050,000+` Rows)

Executed against isolated `tracker_system_perf_audit_db` (`pin1` owns 60% = `630,000` rows at the `1.05M` stage across 20 users):

| Total `expenses` Rows | Target User Rows | Page 1 (`LIMIT 25` + `COUNT`) | Keyset Cursor (`with COUNT`) | **Pure Keyset Cursor SQL** | Deep Offset (`Page 4000 / OFFSET 100k`) | Combined Trigram Search + Filter + Date Range | Month Filter (`TO_CHAR`) | SQL Category `SUM` Aggregation |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **10,000** | 6,000 | `37.45 ms` | `3.61 ms` | `0.42 ms` | `9.55 ms` | `10.11 ms` (436 hits) | `6.74 ms` | `3.90 ms` |
| **100,000** | 60,000 | `26.43 ms` | `26.62 ms` | `0.95 ms` | `48.32 ms` | `29.56 ms` (4,314 hits) | `91.69 ms` | `79.31 ms` |
| **500,000** | 300,000 | `161.03 ms` | `74.06 ms` | `1.40 ms` | `177.09 ms` | `161.34 ms` (21,576 hits) | `120.96 ms` | `100.90 ms` |
| **1,050,000** | **630,000** | `149.65 ms` | `138.59 ms` | **`1.83 ms`** | `271.60 ms` | `278.36 ms` (45,311 hits) | `207.15 ms` | `180.19 ms` |

### Concurrent Operations on `1,050,000` Rows
- **50 Simultaneous Filtered Reads (`LIMIT 25`)**: Completed in **`420.8 ms` total** (`~8.42 ms` average per query, `0` errors).
- **20 Simultaneous Row Updates**: Completed in **`13.7 ms` total** (`~0.69 ms` average per update, `0` deadlocks/rollbacks).

---

## 3. `EXPLAIN (ANALYZE, BUFFERS)` Findings & Confirmed Bottlenecks

### 3.1 `DB-PERF-01` (CRITICAL / HIGH) — Unbounded Annual Report Fetch (`+566.7 MB` Heap / `10,048.1 ms`)
- **Measured Evidence on `1,050,000` DB (`621,372` rows for 2026)**:
  - Calling `buildAnnualReportData(uid, 2026)` in `reports.controller.js` took **`10,048.1 ms`** and increased Node.js V8 heap by **`+566.7 MB`** for a *single* request because it runs `SELECT * FROM expenses WHERE user_id = $1 AND expense_date BETWEEN ...` without `LIMIT` and sums amounts in JavaScript!
- **Remediation**: Push annual totals & LHDN category sums into PostgreSQL `SUM(...)` queries (`~180 ms`, `<2 MB` RAM), fetch only top `50` rows for PDF summary, and cap/stream Excel ledger rows safely.

### 3.2 `DB-PERF-02` (HIGH) — `TO_CHAR(...)` Disables Declarative Partition Pruning & Date Index Ranges
- **Measured `EXPLAIN (ANALYZE, BUFFERS)` on `1,020,000` Partitioned `audit_logs`**:
  - **Baseline (`WHERE TO_CHAR(created_at, 'YYYY-MM') = '2026-12'`)**: `Merge Append` scanned **all 8 partitions** (`audit_logs_y2026m10`..`audit_logs_default`), `Planning Buffers: shared hit=238 read=38`, `Planning Time: 3.338 ms`, `Execution Time: 0.593 ms` (and forces full partition scans when counting empty months).
  - **Range Predicate (`WHERE created_at >= '2026-12-01T00:00:00Z' AND created_at < '2027-01-01T00:00:00Z'`)**: Pruned **7 of 8 partitions**, scanning **only `audit_logs_y2026m12`** (`Buffers: shared hit=4`, `Planning Time: 0.558 ms`, **`Execution Time: 0.048 ms` — 12.4x faster**).
- **Same anti-pattern found in**: `expenses.db.js`, `income.db.js`, `splits.db.js`, `friends.db.js`, `notifications.db.js`, `subscriptions.db.js`, `budgets.db.js`, and `dashboard.db.js` (`EXTRACT(YEAR/MONTH FROM col)`). Converting `YYYY-MM` and `YYYY` filters into index-friendly `[startDate, nextMonthDate)` date ranges enables B-tree range scans across all 8 modules!

### 3.3 `DB-PERF-03` (HIGH) — Redundant Uncached `COUNT(*)` During Keyset Cursor Pagination
- **Measured `EXPLAIN (ANALYZE, BUFFERS)` on `1,050,000` `expenses`**:
  - Pure Keyset Cursor `Index Scan using idx_expenses_user_date` executes in **`0.578 ms`** (`1.83 ms` round-trip in Node.js, `Buffers: shared read=30`).
  - However, `expensesDb.listUserExpenses`, `incomeDb.listUserIncome`, and `auditDb.listAuditLogs` unconditionally execute `SELECT COUNT(*)` even on cursor requests (`138.59 ms` vs `1.83 ms` — **75x overhead**). Caching filter count keys for `15s` (invalidated on write) and skipping `COUNT(*)` when `skip_count=1` or on cursor follow-ups eliminates 98% of pagination latency at 1M+ scale.

### 3.4 `DB-PERF-04` (MEDIUM) — Non-Lateral `ai_usage_logs` Join in `users.db.js` & N+1 Loops
- `users.db.js:listUsersAdmin` groups all `ai_usage_logs` for the billing month before `LIMIT 25` instead of `LEFT JOIN LATERAL`.
- `groups.db.js:listGroups` (`1 + 3N` queries) and `dashboard.controller.js:listChatSessions` (`1 + N` queries) exhibit N+1 patterns.

### 3.5 `DB-INT-01` (MEDIUM) — Cascading Silent Expense Loss on Group Member Deletion & Orphaned `admin_billing`
- `trip_group_expenses.paid_by_member_id` and `trip_settlements` have `ON DELETE CASCADE` to `trip_group_members(id)`; `groups.db.js:removeMember` must reject deleting a member who has recorded expenses or settlements (`400`) and `addGroupExpense`/`recordSettlement` must verify member ownership within `group_id`.
- `role_page_permissions` contains 5 orphaned `admin_billing` rows from an earlier schema iteration.

---

## 4. Post-Remediation Verification on `1,050,000` `expenses` + `1,020,000` `audit_logs`

Re-executed against `tracker_system_perf_audit_db` after commits `1a669a4` and `7d25feb`, followed by clean teardown (`DROP DATABASE IF EXISTS tracker_system_perf_audit_db`):

| Benchmark Operation (`1,050,000` `expenses`, `630,000` for `pin1`; `1,020,000` `audit_logs`) | Baseline (Before Fix) | After-Fix Measured | Improvement Factor |
|---|---:|---:|---:|
| **`listUserExpenses` Page 1 (`LIMIT 25`, Cold Count)** | `149.65 ms` | **`63.67 ms`** | `2.35x` faster |
| **`listUserExpenses` Page 1 (`LIMIT 25`, Warm 15s Count Cache)** | `149.65 ms` | **`2.12 ms`** | **`70.6x` faster** |
| **`listUserExpenses` Keyset Cursor Page 2 (No Redundant `COUNT(*)`)** | `138.59 ms` | **`1.59 ms`** | **`87.2x` faster** |
| **`listUserExpenses` Month Filter (`2026-12` B-Tree Range vs `TO_CHAR`)** | `207.15 ms` | **`10.68 ms`** | **`19.4x` faster** |
| **`listAuditLogs` Partition-Pruned Month (`2026-12`, `1.02M` Rows)** | All 8 partitions scanned | **`91.80 ms`** (`45.16 ms` cursor; 7/8 partitions pruned) | Single-partition scan |
| **Annual LHDN Tax Summary (`621,372` Rows in 2026) — Latency** | `10,048.10 ms` | **`288.37 ms`** | **`34.8x` faster** |
| **Annual LHDN Tax Summary (`621,372` Rows in 2026) — V8 Heap Delta** | `+566.70 MB` | **`+0.28 MB`** | **`99.95%` less RAM (`2,024x` smaller)** |
| **50 Simultaneous Keyset Cursor Reads (`LIMIT 25`)** | `420.80 ms` | **`385.06 ms`** (`0` errors) | Stable sub-8ms avg |
| **20 Simultaneous Atomic Row Updates** | `13.70 ms` | **`23.47 ms`** (`0` deadlocks/rollbacks) | ACID verified |
| **`role_page_permissions` Integrity Check** | `115` rows (5 orphaned `admin_billing`) | **`110` rows (`22 × 5`, `0` orphans)** | **100% clean** |

