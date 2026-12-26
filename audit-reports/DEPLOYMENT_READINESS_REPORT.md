# DEPENDENCY & DEPLOYMENT READINESS AUDIT REPORT (BASELINE)

**Project:** Tracker System App (`Tracker-System`)  
**Phase:** Phase 11 — Dependency Security, Lockfiles, Environment Configs, Build Scripts & Infra Readiness  
**Baseline Commit:** `20d711e`

---

## 1. Dependency & Lockfile Audit

- **Lockfile Consistency**:
  - `backend/package-lock.json` (`180.9 KB`): Present and in sync with `backend/package.json`.
  - `frontend/package-lock.json` (`74.7 KB`): Present and in sync with `frontend/package.json`.
  - `ai-fine-tuning/requirements.txt`: Pinned exact versions (`fastapi==0.115.6`, `uvicorn==0.34.0`, `httpx==0.28.1`, `pydantic==2.10.6`, `python-dotenv==1.0.1`, `pytest==8.3.4`).
- **Vulnerability Scan (`npm audit`)**:
  - **Backend (`5` transitive advisories: `2 high`, `3 moderate`)**:
    - `minimatch` (`moderate`, via devDependency `nodemon`) & `uuid` (`moderate`, `<11.1.1` via `exceljs`) -> remediable via safe npm `overrides` without breaking `exceljs@4.4.0`.
    - `unzipper <=0.12.4` (`high`, GHSA-2756-j7rr-9464 Zip Slip via `exceljs@4.4.0`) -> `npm audit fix --force` would downgrade `exceljs` to `1.7.0` (breaking change). Mitigated by architecture: `Tracker-System` **never parses or unzips uploaded `.xlsx` files** (`exceljs` is strictly used write-only in `reports.controller.js:exportExcel`, and `upload.js` rejects `.xlsx`/`.zip` uploads).
  - **Frontend (`2` advisories: `1 high`, `1 moderate`)**:
    - `postcss` bundled internally by `next@15.5.31` -> requires `next@16` major upgrade (`npm audit fix --force`), avoided per Section 7.8 ("Do not perform uncontrolled major-version upgrades"). Mitigated because PostCSS runs only at build time on trusted repo CSS (`globals.css`).

---

## 2. Configuration, Build & Deployment Checklist

| Area | Baseline State | Finding / Action Needed |
|---|---|---|
| Environment Templates | `backend/.env.example` exists (`28` lines); `frontend/.env.example` missing | Update `backend/.env.example` to include `REDIS_URL`, `PGBOUNCER_MODE`, `PGBOUNCER_URL`, `DB_STATEMENT_TIMEOUT_MS`; create `frontend/.env.example` |
| Production Secret Guard | `protect.js` & `auth.controller.js` allow hardcoded fallback JWT secrets | Throw startup error if `NODE_ENV === 'production'` and `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` are missing or `<32` chars (`SEC-03`) |
| Docker Infra (`docker-compose.infra.yml`) | Hardcodes `DB_PASSWORD=123456` | Replace with `${DB_PASSWORD:?Set DB_PASSWORD in .env}` (`SEC-03`) |
| Git Hygiene (`.gitignore`) | `.env*`, `.next/`, `node_modules/`, `.venv/` ignored; `frontend/tsconfig.tsbuildinfo` tracked | Add `*.tsbuildinfo` to `.gitignore` and untrack `frontend/tsconfig.tsbuildinfo` (`git rm --cached`) |
| Frontend Build & Lint | `npm run build` **PASS** (`30/30` static + `1` dynamic); `npm run lint` **FAIL (`exit 1`)** | Configure non-interactive type/lint check script so `npm run lint` succeeds cleanly in CI |
| Health Checks | Backend `GET /api/health` (`:5000/api/health`) & Python AI `GET /health` (`:8001/health`) | Sanitize `/api/health` 500 error output so internal DB error details aren't exposed publicly |
| Documentation (`README.md`) | Lists deleted `invoices/` module and old `@trackersystem.app` seed emails | Update `README.md` to reflect current architecture (`ai-fine-tuning`, 18 backend modules, `pin1@gmail.com`..`pin5@gmail.com`, `node dev.js`, backup/restore & production env setup) |

---

## 3. Post-Remediation Deployment Verification & Operations Runbook

### Verified Build & Configuration Checks
- `frontend`: `npm run lint` (`tsc --noEmit`) **PASS (`exit 0`)**; `npm run build` (`next build` 15.5.31) **PASS (`exit 0`, 30 static + 1 dynamic route in `5.8s`)**.
- `backend`: `npm run migrate:all` **PASS** (idempotent across all 14 migration modules + monthly `audit_logs` partitions + 11-table RLS); `npm run test:all` **PASS (`31/31`)**.
- `ai-fine-tuning`: `pytest -v` **PASS (`7/7` in `0.49s`)**.
- Templates & Git Hygiene: `backend/.env.example`, `frontend/.env.example`, parameterized `docker-compose.infra.yml`, updated `README.md`, and `.gitignore` (`*.tsbuildinfo` untracked) all verified.

### Standard PostgreSQL Backup & Restore Procedure (Production SOP)
```powershell
# Full compressed custom-format backup (zero downtime, online consistent snapshot)
pg_dump -h localhost -p 5432 -U postgres -Fc -f tracker_system_db_$(Get-Date -Format yyyyMMdd_HHmm).dump tracker_system_db

# Restore into target database
pg_restore -h localhost -p 5432 -U postgres --clean --if-exists -d tracker_system_db tracker_system_db_<timestamp>.dump
```

