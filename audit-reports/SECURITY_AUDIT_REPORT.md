# APPLICATION SECURITY AUDIT REPORT

**Project:** Tracker System App (`Tracker-System`)  
**Phase:** Phase 4 — Complete Application Security Audit (Static, Dynamic, Config & Dependency)  
**Baseline Commit:** `20d711e`

---

## 1. Security Posture Summary

### Verified Security Controls Already Working
- **Parameterized SQL Everywhere**: All 16 backend `*.db.js` modules use `$1, $2, ...` positional bind parameters; dynamic SQL identifiers are restricted to hardcoded table constants in `rls.js` and `UTC` date-derived `audit_logs_yYYYYmMM` partition names. **Zero SQL Injection vulnerabilities found.**
- **Password Hashing & Token Storage**: `bcryptjs` (cost 10) for passwords and reset OTPs; `refresh_tokens` stores SHA-256 `token_hash` rather than raw JWTs; 1-hour inactivity revocation (`SESSION_IDLE_TIMEOUT_MS = 3,600,000`) verified dynamically.
- **Cross-Tenant IDOR Protection**: All customer endpoints scope queries with `WHERE id = $1 AND user_id = $2` (verified via live cross-user probes `SEC-IDOR-01` and `SEC-IDOR-02`, both returning `404`), backed by PostgreSQL Row-Level Security policies on 11 tables.
- **PCI / Card Data Minimization**: `payment_cards` never persists full card PANs or CVVs — only `brand`, `card_last4`, `card_masked`, and `expiry_date`.
- **AI Prompt-Injection & Sensitive Output Guardrails**: 3-layer Python guardrail (`check_security_violation`, `check_off_topic`, `redact_sensitive_output`) + Node-side DB permission re-verification (`executeAiToolCall`).

---

## 2. Confirmed Security Vulnerabilities & Weaknesses

| Finding ID | Severity | Component | Vulnerability | Reproduction / Evidence | Root Cause | Planned Remediation |
|---|---|---|---|---|---|---|
| `SEC-01` | **HIGH** | `users.route.js`, `plans.route.js`, `roles.route.js`, `audit.route.js`, `subscriptions.route.js` | **Broken Access Control — Admin RBAC Matrix Bypass via Direct HTTP** | Setting `admin_users = FALSE` for role `admin` in `role_page_permissions` and calling `GET /api/users` as `pin2` (`admin`) returned **`200 OK` with all 5 users** (`SEC-RBAC-01`). Similarly `GET /api/roles/matrix` allowed `admin` despite `admin_roles = FALSE` by default. | Admin routes checked `requireRole('superadmin', 'admin')` without enforcing `requirePageAccess(...)` / `requireAnyPageAccess(...)` against `role_page_permissions`. | Add `requirePageAccess` / `requireAnyPageAccess` middleware across all admin & billing routes so backend enforcement matches the RBAC matrix 1:1. |
| `SEC-02` | **HIGH** | `auth.controller.js` (`forgotPassword`, `resetPassword`), `auth/db/migration.js` | **OTP Leakage in Production Mode, Account Enumeration & No OTP Brute-Force Lockout** | `POST /api/auth/forgot-password` with unknown email returned **`404`** (`SEC-ENUM-02`); for valid emails it unconditionally returns `devVerificationCode` in JSON regardless of `NODE_ENV`, generates OTP with non-CSPRNG `Math.random()`, and allows unlimited OTP guesses per code within 15m. | Missing `NODE_ENV === 'production'` gate on `devVerificationCode`, explicit 404 branch on missing email, `Math.random()`, and no `failed_attempts` counter on `password_resets`. | Use `crypto.randomInt(100000, 1000000)`, return uniform `200` message on unknown email, omit `devVerificationCode` when `NODE_ENV === 'production'`, and invalidate reset token after 5 failed attempts. |
| `SEC-03` | **HIGH** | `protect.js`, `auth.controller.js`, `docker-compose.infra.yml` | **Hardcoded Fallback JWT Secrets & Infra Default Password** | `protect.js:11` and `auth.controller.js:18-19` fall back to `'tracker_system_access_secret_key_local_dev'` if env vars are omitted even in `NODE_ENV=production`; `docker-compose.infra.yml:14` hardcodes `DB_PASSWORD=123456`. | Convenience local defaults were not gated against `NODE_ENV === 'production'`. | Fail-fast at startup if `NODE_ENV === 'production'` and JWT secrets are missing/weak; parameterize `${DB_PASSWORD:?Set DB_PASSWORD}` in `docker-compose.infra.yml`. |
| `SEC-04` | **MEDIUM** | `middleware/upload.js`, `expenses.controller.js`, `income.controller.js` | **File Upload MIME Spoofing (Missing Magic-Byte Content Validation)** | Uploading `<html><script>alert(1)</script></html>` with spoofed `Content-Type: image/png` to `POST /api/expenses/ai-scan` returned **`201 Created`** (`SEC-UPLOAD-01`). | `upload.js` checked only client-supplied `file.mimetype` without verifying actual binary magic bytes (`PNG`, `JPEG`, `WEBP`, `PDF`, `HEIC/HEIF`) or sanitizing filename/extension. | Add binary magic-byte signature validator middleware (`validateUploadedFileContent`) rejecting spoofed/corrupted buffers with `400` before consuming AI quota. |
| `SEC-05` | **MEDIUM** | `server.js`, all `*.controller.js`, `*.db.js` | **Internal Database Error Message Disclosure & Misclassified 500 Status** | `GET /api/expenses?startDate=not-a-date` returned **`500`** with raw PostgreSQL error `'invalid input syntax for type date: "not-a-date"'` (`EDGE-DATE-01`); `server.js:127` defaulted unknown errors to HTTP `400`; `/api/health` leaked `err.message`. | Controllers echoed `err.message` directly on 500 responses and date query inputs lacked format validation. | Validate query date/month formats (`400` on invalid format) and introduce centralized `sendServerError(res, err)` helper that logs server-side while returning a safe client message on `500`. |
| `SEC-06` | **MEDIUM** | `users.controller.js`, `users.route.js`, `users.db.js` | **Blank-Query User Directory Enumeration & Weak Admin Password Check** | `GET /api/users/friends/search?q=` as `normal_user` (`pin5`) returned **`200`** with all 4 other active platform accounts & emails (`SEC-ENUM-01`). Also `users.controller.js:createUser` only checked `password.length >= 8` instead of `validateStrongPassword`. | No minimum search query length on `/friends/search`; separate password check in `users.controller.js`. | Require `q.trim().length >= 2` (return `{ friends: [] }` for empty/1-char queries), gate behind `requireAnyPageAccess('splits', 'friends', 'groups')`, and enforce `validateStrongPassword` in `users.controller.js`. |
| `SEC-07` | **MEDIUM** | `auth.controller.js` (`changePassword`), `middleware/security.js` | **Stale Sessions After Password Change & Missing CSP Header** | `changePassword` updates `password_hash` without revoking other active `refresh_tokens`; `securityHeaders` sets HSTS/XFO/nosniff but lacks `Content-Security-Policy` and `Cross-Origin-Opener-Policy`. | `revokeRefreshTokensByUser` was called in `resetPassword` but omitted in `changePassword`. | Revoke other refresh sessions (preserving current `req.sessionId`) upon `changePassword`; add API `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` & `Cross-Origin-Resource-Policy` headers. |
| `SEC-08` | **MEDIUM** | `backend/package.json`, `frontend/package.json` | **Transitive Dependency CVEs (`npm audit`)** | Backend: 5 advisories (`unzipper` High GHSA-2756-j7rr-9464, `uuid` Moderate GHSA-w5hq-g745-h8pq via `exceljs`; `minimatch` Moderate via `nodemon`). Frontend: 2 advisories (`postcss` inside `next@15.5.31`). | Transitive sub-dependencies pinned below patched point releases. | Apply safe non-breaking `overrides` in `backend/package.json` (`uuid`, `minimatch`) where compatible and document `exceljs` write-only usage & `next@15` build-time-only PostCSS risk without forcing breaking `next@16` / `exceljs@1.7` downgrades. |

---

## 3. Post-Remediation Security Verification Status (Phase 12 & 13)

| Finding ID | Remediation Commit | Verification Procedure | Final Status |
|---|---|---|---|
| `SEC-01` | `8e2879a` | Automated `Security 2` test toggled `admin` + `admin_users = FALSE` and verified direct `GET /api/users` returned `403`, and `GET /api/roles/matrix` as `admin` returned `403`. | **FIXED & VERIFIED** |
| `SEC-02` | `8e2879a` | Automated `Security 4` test verified `200` on unknown email, bcrypt-hashed OTP in DB, and rejection of valid OTP on 6th try after 5 failed attempts. | **FIXED & VERIFIED** |
| `SEC-03` | `8e2879a` | `protect.js` & `auth.controller.js` throw startup error if `NODE_ENV=production` and JWT secrets `< 32` chars; `docker-compose.infra.yml` uses `${DB_PASSWORD:?...}`. | **FIXED & VERIFIED** |
| `SEC-04` | `8e2879a` | Automated `Security 3` test uploaded HTML disguised as `image/png` to `/expenses/ai-scan` & `/income/ai-scan` -> rejected with `400` and `0` AI quota consumed. | **FIXED & VERIFIED** |
| `SEC-05` | `8e2879a`, `80ef578` | Automated `Security 1` & `Edge 6` tests verified sanitized production `/api/health` and `400` responses (no SQL leaks) across 10 malformed date endpoints. | **FIXED & VERIFIED** |
| `SEC-06` | `8e2879a` | Automated `Security 5` & `Business 7` tests verified `[]` on `<2`-char friend search and `400` rejection on weak admin-created passwords. | **FIXED & VERIFIED** |
| `SEC-07` | `8e2879a` | Automated `Security 1` & `Security 4` tests verified CSP/CORP headers and immediate `401` session revocation on other devices after `changePassword`. | **FIXED & VERIFIED** |
| `SEC-08` | Documented | Architectural mitigation verified: `exceljs` is write-only (`upload.js` blocks `.xlsx`/`.zip` via magic-byte whitelist); `postcss` runs at build-time only on repo CSS. Uncontrolled major upgrades (`next@16` / `exceljs@1.7` downgrade) avoided per Section 7.8. | **MITIGATED & DOCUMENTED** |

