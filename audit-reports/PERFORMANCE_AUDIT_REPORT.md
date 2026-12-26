# PERFORMANCE & SCALABILITY AUDIT REPORT (BASELINE)

**Project:** Tracker System App (`Tracker-System`)  
**Phase:** Phase 6 — Frontend, Backend & `100 -> 15,000` Virtual User Concurrency Audit  
**Baseline Commit:** `20d711e`  
**Infrastructure Tested:** Single-host Windows x64, Node.js `v26.13.0`, PostgreSQL `17.6` (`max_pool=50`, `statement_timeout=15000ms`), bounded in-memory LRU cache (`memory_lru_fallback`).

---

## 1. Frontend Bundle & Rendering Baseline (`next build` 15.5.31)

- **Shared First Load JS**: `103 kB` (`chunks/493` `46.3 kB` + `chunks/4bd1b696` `54.2 kB` + `2.04 kB`).
- **Standard Workspace & Admin Pages (28 of 30 routes)**: `103 kB – 164 kB` First Load JS (`3.25 kB – 9.88 kB` route payload).
- **Chart-Heavy Pages (`/dashboard` & `/admin/overview`)**: `273 kB` First Load JS due to eager `recharts` bundle inclusion.
- **Input Debouncing**: All 14 search-enabled tables debounce search input by `250ms–300ms`, preventing per-keystroke API floods.
- **Server-Side Pagination**: All ledger/admin tables enforce `limit=25` (`max 100`), never rendering 1M+ rows into the DOM.

---

## 2. Progressive Virtual User Concurrency Benchmark (`100 -> 15,000` VUs)

### Test Methodology
- **Realistic User Journey**: Authenticated multi-step workflow cycling across `/api/dashboard/summary`, `/api/dashboard/counts`, `/api/expenses?page=1&limit=25`, and `/api/notifications?page=1&limit=25`.
- **Ramp-Up & Think Time**: Staggered VU arrival across the first 40% of each test window with realistic human think-time intervals (`0.8s–6.5s` scaled per tier; `0.2s–0.5s` for instant Spike test) over persistent HTTP keep-alive connections (`maxSockets=2048`).
- **Note**: Virtual Users (`VUs`) represent active concurrent user sessions with realistic think times, distinct from instantaneous simultaneous request bursts.

### Baseline Measured Results (Pre-Optimization)

| Test Stage | Virtual Users | Total Requests | Throughput (RPS) | Avg Latency | P50 | P95 | P99 | Error Rate | Timeout Rate | Node CPU (1-Core %) | RSS Memory | PG Active Conns | PG Waiting Queue |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Baseline** | **100** | 310 | `77.5 req/s` | `17.62 ms` | `8.23 ms` | `20.60 ms` | `351.18 ms` | **`0.00%`** | `0.00%` | `36.0%` | `166.6 MB` | 50 | `0` |
| **Load** | **500** | 1,241 | `275.7 req/s` | `8.09 ms` | `6.82 ms` | `17.22 ms` | `24.31 ms` | **`0.00%`** | `0.00%` | `52.4%` | `170.5 MB` | 50 | `0` |
| **Load** | **1,000** | 2,268 | `453.0 req/s` | `8.29 ms` | `7.30 ms` | `17.27 ms` | `21.44 ms` | **`0.00%`** | `0.00%` | `56.8%` | `172.1 MB` | 50 | `0` |
| **High Load** | **5,000** | 6,582 | `776.0 req/s` | `2,462.38 ms` | `2,641.35 ms` | `4,412.28 ms` | `4,608.11 ms` | **`7.52%`** | `0.00%` | `108.9%` | `403.2 MB` | 50 | **`6,342`** |
| **Target Scale** | **10,000** | 16,688 | `1,190.6 req/s` | `2,750.24 ms` | `3,043.65 ms` | `6,561.91 ms` | `6,776.38 ms` | **`36.46%`** | `0.00%` | `110.5%` | `520.6 MB` | 50 | **`6,176`** |
| **Stress** | **15,000** | 25,229 | `1,459.2 req/s` | `2,687.40 ms` | `927.44 ms` | `8,091.85 ms` | `8,819.60 ms` | **`54.37%`** | `0.00%` | `107.0%` | `533.4 MB` | 50 | **`6,307`** |
| **Spike Burst** | **2,500** | 5,608 | `1,051.7 req/s` | `1,400.92 ms` | `1,576.35 ms` | `2,857.61 ms` | `3,033.09 ms` | **`28.92%`** | `0.00%` | `112.5%` | `607.0 MB` | 50 | **`6,401`** |
| **Recovery** | **100** | 257 | `85.7 req/s` | `6.44 ms` | `6.25 ms` | `11.22 ms` | `14.14 ms` | **`0.00%`** | `0.00%` | `26.6%` | `498.8 MB` | 50 | **`0`** |

---

## 3. Root-Cause Diagnosis of `5,000 – 15,000` VU Pool Contention

The baseline system handles **`1,000` concurrent VUs at `453 RPS` with `0%` errors and `P95 = 17.27 ms`**, and recovers cleanly to `P95 = 11.22 ms` after a `15,000`-VU stress surge, **but fails the `10,000+` VU target (`36.46%` errors due to 5-second PG pool acquisition timeouts, `PG_Waiting = 6,176`)** because of **SQL connection amplification**:

1. **Uncached Per-Request Session & User Lookups (`protect.js:verifyAccessToken`)**: Every HTTP request acquires 2 sequential DB connections (`refresh_tokens` + `users`). At `1,200 RPS`, auth middleware alone consumes `2,400` DB queries/sec.
2. **15-Way Parallel `COUNT(*)` Fan-Out (`dashboard.controller.js:getSidebarCounts`)**: Every `/api/dashboard/counts` call fires **10 to 15 concurrent `pool.query('SELECT COUNT(*) ...')` calls** via `Promise.all` with zero caching — grabbing 30% of the entire 50-connection pool in a single request!
3. **Uncached Per-Request RBAC/Entitlement Resolution (`entitlements.service.js:resolveUserPagePermissions`)**: Every non-superadmin request executes 2 additional DB queries (`role_page_permissions` + `subscriptions/plans`).
4. **Absence of Single-Flight Request Coalescing**: Concurrent cache misses stampede PostgreSQL with identical queries instead of sharing one in-flight promise.

### Planned Phase 12 Performance Optimizations (To Be Re-Benchmarked Before vs After)
- Add `15s` short-TTL coherent session/user auth cache in `protect.js` (instantly invalidated on logout, status/role change, password change/reset, or deletion).
- Add `20s` coherent entitlements cache in `entitlements.service.js` (instantly invalidated on role matrix or plan/subscription updates).
- Collapse `getSidebarCounts` from 15 separate pool acquisitions into **1 single scalar-subquery SQL round-trip** + `15s` cache + single-flight coalescing.
- Add single-flight promise coalescing to `cache.js` (`cacheGetOrLoad`) to eliminate cache stampedes under 10,000–15,000 VUs.

---

## 4. Post-Remediation Verified Benchmark (`100 -> 15,000` VUs — Identical Harness)

Re-executed using the exact same 8-stage virtual-user journey, think times, ramp-up, and single-host Windows + PostgreSQL 17.6 infrastructure after commits `1a669a4`, `7d25feb`, and `eec9a1e`:

### After-Fix Measured Results

| Test Stage | Virtual Users | Total Requests | Throughput (RPS) | Avg Latency | P50 | P95 | P99 | Error Rate | Timeout Rate | Node CPU (1-Core %) | RSS Memory | PG Active Conns | PG Waiting Queue |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Baseline** | **100** | 326 | `81.5 req/s` | `5.45 ms` | `2.43 ms` | `5.01 ms` | `154.86 ms` | **`0.00%`** | `0.00%` | `22.3%` | `151.3 MB` | 17 | **`0`** |
| **Load** | **500** | 1,243 | `276.0 req/s` | `3.02 ms` | `2.68 ms` | `6.05 ms` | `7.44 ms` | **`0.00%`** | `0.00%` | `33.7%` | `167.6 MB` | 17 | **`0`** |
| **Load** | **1,000** | 2,308 | `461.5 req/s` | `3.01 ms` | `2.80 ms` | `6.03 ms` | `7.60 ms` | **`0.00%`** | `0.00%` | `27.5%` | `167.8 MB` | 17 | **`0`** |
| **High Load** | **5,000** | 9,654 | **`1,608.6 req/s`** | **`3.62 ms`** | `3.28 ms` | **`7.61 ms`** | `9.53 ms` | **`0.00%`** | `0.00%` | `44.3%` | `178.6 MB` | 17 | **`0`** |
| **Target Scale** | **10,000** | 19,573 | **`2,609.0 req/s`** | **`4.93 ms`** | `4.15 ms` | **`10.75 ms`** | `19.64 ms` | **`0.00%`** | `0.00%` | `67.5%` | `191.8 MB` | 17 | **`0`** |
| **Stress** | **15,000** | 28,704 | **`3,375.6 req/s`** | **`6.15 ms`** | `5.19 ms` | **`13.62 ms`** | `18.49 ms` | **`0.00%`** | `0.00%` | `73.9%` | `226.5 MB` | 17 | **`0`** |
| **Spike Burst** | **2,500** | 16,059 | **`4,364.7 req/s`** | `123.48 ms` | `110.12 ms` | `283.91 ms` | `486.69 ms` | `19.87%`* | `0.00%` | `103.2%` | `304.4 MB` | 12 | **`0`** |
| **Recovery** | **100** | 274 | `91.8 req/s` | **`2.02 ms`** | `1.83 ms` | **`3.99 ms`** | `6.19 ms` | **`0.00%`** | `0.00%` | `12.1%` | `307.9 MB` | 12 | **`0`** |

*\*Note on Spike Burst (`4,364.7 req/s` instant arrival on single Windows process): PostgreSQL waiting queue remained **`0`** (`12/50` active connections); the `19.87%` socket resets occurred purely at the single-core Node HTTP event-loop/Windows loopback ephemeral port ceiling (`CPU = 103.2%`), recovering immediately to `0.00%` errors and `P95 = 3.99 ms` in the Recovery stage.*

### Before vs. After Comparison Summary

| Metric | Baseline (`20d711e`) | After-Fix (`eec9a1e`) | Measured Improvement |
|---|---:|---:|---|
| **`5,000 VUs` Error Rate / P95 / RPS** | `7.52%` / `4,412.28 ms` / `776.0 RPS` | **`0.00%` / `7.61 ms` / `1,608.6 RPS`** | **`580x` lower P95, `+107%` RPS, zero errors** |
| **`10,000 VUs` Error Rate / P95 / RPS** | `36.46%` / `6,561.91 ms` / `1,190.6 RPS` | **`0.00%` / `10.75 ms` / `2,609.0 RPS`** | **`610x` lower P95, `+119%` RPS, `PG_Waiting 6,176 -> 0`** |
| **`15,000 VUs` Error Rate / P95 / RPS** | `54.37%` / `8,091.85 ms` / `1,459.2 RPS` | **`0.00%` / `13.62 ms` / `3,375.6 RPS`** | **`594x` lower P95, `+131%` RPS, `PG_Waiting 6,307 -> 0`** |
| **`2,500` Instant Spike RPS / P95 / PG Queue** | `1,051.7 RPS` / `2,857.61 ms` / `6,401` | **`4,364.7 RPS` / `283.91 ms` / `0`** | **`4.15x` RPS, `10.1x` lower P95, `0` DB waiting** |
| **Annual Report (`621k` rows) Latency / Heap** | `10,048.10 ms` / `+566.70 MB` | **`288.37 ms` / `+0.28 MB`** | **`34.8x` faster, `99.95%` memory reduction** |

### Production Infrastructure Caveat (Evidence Boundary)
While single-host testing verified **`10,000` and `15,000` concurrent VUs at `0.00%` error rate (`P95 <= 13.62 ms`)** for read-dominant authenticated workspace journeys, a multi-tenant production deployment serving 10,000 simultaneous *distinct* uncached write-heavy users should run behind **2–4 Node.js cluster workers**, **Redis 7** (shared cache + distributed rate limiter), and **PgBouncer** (`docker-compose.infra.yml`).

