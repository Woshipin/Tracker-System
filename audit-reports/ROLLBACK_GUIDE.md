# ROLLBACK GUIDE

**Project:** Tracker System App (`Tracker-System`)  
**Protected Baseline Commit (`main`):** `20d711e`  
**Audit Branch:** `audit/full-system-improvement`

---

## 1. Full Branch Rollback (Instant Restore to Pre-Audit State)

Because all audit reports, tests, and fixes are isolated on `audit/full-system-improvement` while `main` remains untouched at `20d711e`:

```powershell
cd "C:\Users\user\Documents\1_My_Portfolio\Tracker-System"
git checkout main
```

This restores the exact pre-audit codebase in `<1 second` without losing any work saved on `audit/full-system-improvement`.

## 2. Selective Per-Commit Rollback

Each fix group on `audit/full-system-improvement` is committed independently (`fix: critical security issues`, `fix: backend business logic`, `fix: database and query optimization`, `fix: frontend functionality`, `fix: responsive UI and UX`, `test: ...`, `docs: ...`).

To revert a single commit group without discarding other improvements:

```powershell
git log --oneline main..audit/full-system-improvement
git revert <commit-sha>
```

## 3. Database Migration Rollback Safety
- All schema migrations use additive, backward-compatible `ADD COLUMN IF NOT EXISTS` and `CREATE INDEX IF NOT EXISTS` / `DROP INDEX IF EXISTS` operations.
- No existing columns or user records (`pin1`–`pin5`) are dropped.
- Specific index/column rollback SQL statements for any Phase 12 schema additions will be appended below when executed.
