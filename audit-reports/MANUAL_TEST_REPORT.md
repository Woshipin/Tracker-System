# COMPLETE MANUAL TEST REPORT

**Project:** Tracker System App (`Tracker-System`)  
**Phase:** Phase 7 — Real Browser Multi-Role User Journeys, Interactive Controls & Failure Scenarios  
**Target URL:** `http://localhost:3000` (Next.js `15.5.31` production server + Express `:5000` + Python AI `:8001` + PostgreSQL `17.6`)  
**Browser Engine:** Built-in Chromium Webview (host-verified origin `http://localhost:3000`)

---

## 1. Multi-Role User Journey Verification

| Journey ID | Role / Account | Pages & Workflows Executed | Result | Evidence / Notes |
|---|---|---|---|---|
| `MAN-01` | Public Visitor | `/login`, `/register`, `/reset-password` — prefilled credentials, password visibility eye toggle, `EN`/`中文`/`BM` switch, `Dark`/`Light` switch, 5 password rule pills | **PASS** | All controls responsive; default `EN` + `Dark Mode` verified |
| `MAN-02` | `superadmin` (`pin1@gmail.com`) | Login -> `/dashboard` KPIs, 6-month trend, category chart, Recent Activity `No` (`1`–`13`), topbar `Ask AI` modal opening greeting & Send button | **PASS** | Centered Portal modal; Send button unobstructed |
| `MAN-03` | `superadmin` (`pin1@gmail.com`) | `/expenses` full CRUD: empty form validation -> create `"Audit Temp Tea"` (`RM 8.50`) -> edit (`RM 9.00`) -> View modal -> Delete confirmation -> baseline restored (`10` rows) | **PASS** | HTTP `201`/`200`; sequential `No` (`1`–`10`); audit logs recorded |
| `MAN-04` | `superadmin` (`pin1@gmail.com`) | `/income`, `/budgets`, `/recurring`, `/groups`, `/friends`, `/reports` (LHDN + FX) | **PASS** | All HTTP `200`; headers match sidebar labels 1:1; sequential `No` verified |
| `MAN-05` | `superadmin` (`pin1@gmail.com`) & Public Guest | `/splits` 7-day overdue red-border banner (`10 Days · RM 170.00`), DuitNow QR modal, public `/pay/[token]` itemized bill & QR | **PASS** | Public `/pay/a8c313ed768242796181e81feca81bed` loaded HTTP `200` without exposing user UUIDs |
| `MAN-06` | `superadmin` (`pin1@gmail.com`) | `/notifications` (overdue red section + newest-first inbox), `/billing` (`15 / 15 Workspace Pages`), `/payment-cards` (3D Visa card & View modal), `/transactions`, `/profile` | **PASS** | All modals centered via React Portal |
| `MAN-07` | `superadmin` (`pin1@gmail.com`) | Admin suite: `/admin/overview` (Executive AI Advisor + 6-mo charts), `/admin/users` (5 accounts), `/admin/plans` (3 cards), `/admin/subscriptions`, `/admin/transactions`, `/admin/roles` (2 tabs), `/admin/audit` | **PASS (with 2 minor findings)** | `/admin/roles` showed 23 rows instead of 22 (legacy `admin_billing` DB row); `/admin/audit` Module filter lacked 5 newer modules (`Budgets & Alerts`, `Recurring Bills`, `Group Trips`, `Tax & Reports`, `SaaS Overview`) |
| `MAN-08` | `normal_user` (`pin5@gmail.com`) | Logout `pin1` -> Login `pin5` -> verify no Admin section in sidebar -> verify topbar `AI Left: 3/5` pill at `1440x900` & `1280x800` -> `EN`/`中文`/`BM` workspace switch | **PASS** | `AI Left: 3/5` visible at both `1440px` and `1280px` |

---

## 2. Failure & Negative Scenario Testing

| Scenario ID | Failure / Negative Test | Expected Result | Actual Result | Status |
|---|---|---|---|---|
| `FAIL-01` | Submit `/login` with empty `User Name / Email` | Red input border (`ledger-input-error`) + inline field error message | Red border + `"User Name Or Email Is Required."` | **PASS** |
| `FAIL-02` | Submit `/login` with wrong password | HTTP `401` + unified error toast | HTTP `401` + `"Sign In Failed"` toast (toast overlapped top-right `PreferenceControls`) | **PASS (UX overlap logged)** |
| `FAIL-03` | Submit `+ Add Expense` modal with empty required fields | Red input borders + inline error text on `Items Name` & price | Red borders + inline messages; submission blocked | **PASS** |
| `FAIL-04` | `normal_user` (`pin5`) navigates directly via URL bar to `/admin/users` | Render `Page Access Restricted` card with **zero** unauthorized data shown and zero background 403 noise | `Page Access Restricted` rendered & blocked UI, **but** parent `useEffect` still fired `GET /api/users?page=1&limit=25` -> HTTP `403` in background | **DEFECT (`UI-02`)** |

---

## 3. Browser Console, Runtime & Compatibility Notes
- **Browser Console Errors**: **`0` errors** across the entire 55-step manual & responsive test run.
- **Browser Coverage**: Verified in Chromium Webview (`Chrome`/`Edge` Blink engine). Standalone `Firefox` and `Safari` (macOS/WebKit) binaries are not available in the automated Windows sandbox and are marked **NOT TESTED (Environment Limitation)** per Rule 2.3.

---

## 4. Phase 13 Post-Remediation Manual Re-Verification (`http://localhost:3000`)

Re-tested on the production Next.js build (`next start`) after commits `74c1dbb` and `811f4be` (host-verified screenshot `final_step_30.png`):

1. **`FAIL-02` / `UI-01` Re-Test (Toast Offset)**: Signed in as `pin1@gmail.com` at `1440x900`; toast rendered at `y = 64px` (`top-16`), cleanly below the `56px` topbar with **zero overlap** on language/theme/`Ask AI`/bell controls (**PASS**).
2. **`FAIL-04` / `UI-02` Re-Test (Restricted Direct URL)**: Signed in as `pin5@gmail.com` (`normal_user`) and navigated directly to `http://localhost:3000/admin/users`; `Page Access Restricted` card rendered with **`0` requests to `/api/users`**, **`0` HTTP `403` errors**, and **`0` console errors** (**PASS**).
3. **`MAN-07` Re-Test (`/admin/roles` & `/admin/audit`)**: `/admin/roles` now displays exact `22` page rows (`admin_billing` removed); `/admin/audit` Module dropdown now includes `Budgets & Alerts`, `Recurring Bills`, `Group Trips`, `Tax & Reports`, and `SaaS Overview` (**PASS**).
4. **Expense Split Registered-Friend Search Re-Test**: Opened `Split / Tag` modal on `/expenses`, typed `pin2` into `Search registered email/username (2+ chars)...`, and verified `"pin2 (pin2@gmail.com) · Registered Account"` populated dynamically (**PASS**).

