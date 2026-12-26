# ROLLBACK GUIDE

**Project:** Tracker System App (`Tracker-System`)  
**Protected Baseline Branch & Commit:** `main` (`20d711e`, untouched)  
**Audit & Remediation Branch:** `audit/full-system-improvement`

---

## 1. Instant Full Rollback to Pre-Audit State (`< 1 Second`)

All modifications were committed exclusively to `audit/full-system-improvement`. Neither `main` (`20d711e`) nor `origin/main` was modified.

```powershell
cd "C:\Users\user\Documents\1_My_Portfolio\Tracker-System"
git checkout main
```

---

## 2. Granular Per-Commit Rollback on `audit/full-system-improvement`

Because fixes were separated into independent, test-verified commits, any single group can be reverted cleanly via `git revert <sha>`:

| Commit SHA | Scope | Safe Revert Command |
|---|---|---|
| `eec9a1e` | Single-flight coherent caching (`auth`, `expenses`, `notifications`) | `git revert eec9a1e` |
| `80ef578` | Security/edge/concurrency automated test suite (`security_edge_regression.test.js`) | `git revert 80ef578` |
| `811f4be` | Responsive UI, `top-16` toast, sticky right table actions & WCAG ARIA | `git revert 811f4be` |
| `74c1dbb` | Frontend `canAccessPage` pre-fetch guards, `error.tsx` & `lint` script | `git revert 74c1dbb` |
| `7d25feb` | SQL annual report aggregation & single-query `getSidebarCounts` | `git revert 7d25feb` |
| `1a669a4` | B-tree/partition-pruning date ranges & cursor skip-count optimization | `git revert 1a669a4` |
| `93a0861` | Backend business logic, multi-currency MYR Dashboard & `FOR UPDATE` quota lock | `git revert 93a0861` |
| `8e2879a` | Critical security fixes (admin RBAC matrix, magic-byte upload, OTP lockout) | `git revert 8e2879a` |

---

## 3. Database Schema Rollback Notes (`tracker_system_db`)

Only two backward-compatible schema adjustments were applied to `tracker_system_db`:
1. Added `failed_attempts INTEGER NOT NULL DEFAULT 0` to `password_resets` (`ADD COLUMN IF NOT EXISTS`).
2. Deleted 5 orphaned `page_key = 'admin_billing'` rows from `role_page_permissions`.

Both changes are 100% backward-compatible with `main` (`20d711e`), meaning switching back to `main` requires **zero** destructive SQL migration. If explicit column removal is ever desired in a local dev DB:

```sql
ALTER TABLE password_resets DROP COLUMN IF EXISTS failed_attempts;
```
