# ERROR HANDLING & SYSTEM RELIABILITY AUDIT REPORT

**Project:** Tracker System App (`Tracker-System`)  
**Phase:** Phase 10 — Exception Handling, Timeouts, Retries, Rollbacks, Background Jobs & Graceful Shutdown  
**Baseline Commit:** `20d711e`

---

## 1. Reliability Strengths Verified

1. **Transactional Database Integrity (`BEGIN` / `COMMIT` / `ROLLBACK` / `finally { client.release() }`)**:
   - Verified across multi-table writes: `createExpenseWithItems`, `updateExpenseWithItems`, `createIncomeRecord`, `updateIncomeRecord`, `checkoutSubscription`, `createCard`, `updateCard`, `deleteCard`, `assignPlanToUserAdmin`, `createGroup`, `createSession`, `ensureAuditLogsPartitioned`, and `applyRowLevelSecurity`. Zero connection leaks (`client.release()` always inside `finally`).
2. **External Service Timeouts & Deterministic Fallbacks**:
   - Python AI client (`aiFineTuning.service.js`): `AbortController` (`3s–20s` timeouts) with automatic fallback to Node financial assistant and static persona greeting if `:8001` is unreachable.
   - Free LLM router (`gemini.service.js` & `llm_router.py`): Cascading fallback (`Gemini -> Groq -> OpenRouter -> Local Fine-Tuned Engine`), guaranteeing 100% uptime without external API keys.
   - Free FX service (`fx.service.js`): `5s` `AbortController` timeout across Frankfurter -> Open ER-API -> PostgreSQL `fx_rates_cache` -> local MYR reference table.
3. **Bounded Memory Structures**:
   - `cache.js`: `MAX_LOCAL_ENTRIES = 5000` with `60s` `.unref()` eviction timer prevents unbounded memory growth when running without Redis.
   - `db.js`: `statement_timeout: 15000ms` prevents runaway queries from locking PostgreSQL indefinitely.

---

## 2. Reliability & Error-Handling Defects Identified

| ID | Severity | Component | Defect | Remediation |
|---|---|---|---|---|
| `REL-01` | **MEDIUM** | `backend/src/server.js`, controllers | **Raw Error Exposure & Wrong Default Status Code**: Global Express error handler defaults `status` to `400` even for unexpected internal exceptions, `/api/health` echoes `err.message`, and controllers return `res.status(500).json({ error: err.message })`, exposing internal SQL error strings. | Add centralized `handleControllerError(res, err, fallbackMsg)` helper returning safe messages on `500` while preserving intentional `4xx` business errors; fix `server.js` global error middleware (`500` default for unhandled internal errors, `400` for Multer/JSON syntax errors, `403` for CORS). |
| `REL-02` | **MEDIUM** | `backend/src/server.js` | **Missing Graceful Shutdown (`SIGTERM`/`SIGINT`) & Unhandled Rejection Logging**: `server.js` starts `app.listen` and background intervals without closing the HTTP server, BullMQ worker, or `pg.Pool` cleanly on `SIGTERM`/`SIGINT`. | Attach `SIGINT`/`SIGTERM` graceful shutdown handler in `server.js` (`server.close` -> `closeQueue` -> `pool.end`) and log `unhandledRejection` safely without crashing unnecessarily. |
| `REL-03` | **MEDIUM** | `gemini.service.js`, `recurring.db.js`, `subscriptions.controller.js`, `splits.db.js` | **Race Conditions on Quota, Recurring Execution & Public Payment Confirmation**: `assertAndConsumeAiQuota` uses unlocked `COUNT + INSERT`; `processDueRecurringRules` & `processDueRenewals` lack `FOR UPDATE SKIP LOCKED`; `confirmPublicSplitPaid` checks `status === 'paid'` before non-conditional `UPDATE`. | Wrap `assertAndConsumeAiQuota` in a per-user `FOR UPDATE` transaction; use `FOR UPDATE SKIP LOCKED` on due recurring/subscription batch jobs; add `WHERE id = $5 AND LOWER(status) <> 'paid'` atomic check in `markSplitPaid`. |
| `REL-04` | **LOW** | `frontend/src/app/error.tsx`, `not-found.tsx` | **Missing App Router Client Error Boundary**: Unexpected runtime rendering exceptions in a page component lack a styled `app/error.tsx` recovery boundary. | Add `frontend/src/app/error.tsx` with a clean retry + Back to Dashboard recovery card matching Light/Dark themes. |

---

## 3. Post-Remediation Reliability Verification

- **`REL-01` Fixed & Verified (`8e2879a`, `80ef578`)**: `sendSafeError` in `middleware/security.js` maps PostgreSQL `22007`/`22008`/`22P02` syntax errors to `400`, preserves intentional `4xx` business errors, and returns a safe generic message on `500`; `server.js` global error handler now defaults unexpected exceptions to `500`, Multer/JSON syntax errors to `400`, and CORS blocks to `403`.
- **`REL-02` Fixed & Verified (`8e2879a`)**: `server.js` registers `SIGINT`/`SIGTERM` `gracefulShutdown` (`clearInterval` on recurring scheduler -> `server.close` -> `closeQueue` -> `pool.end` with `10s` safety timeout) plus `unhandledRejection` logging.
- **`REL-03` Fixed & Verified (`93a0861`, `80ef578`)**: `assertAndConsumeAiQuota` locks the user row (`SELECT id FROM users WHERE id = $1 FOR UPDATE`, verified under 5-way burst in `Concurrency 9`); `markSplitPaid` enforces `WHERE LOWER(status) <> 'paid'`; recurring bills and subscription renewals lock rows with `FOR UPDATE SKIP LOCKED`.
- **`REL-04` Fixed & Verified (`74c1dbb`)**: `frontend/src/app/error.tsx` compiled cleanly in `next build` with Dark/Light mode support and retry/dashboard recovery actions.

