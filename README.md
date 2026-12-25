# Tracker System App

Full-stack SaaS financial & receipt tracker web application built with **Node.js + Express.js + PostgreSQL (`tracker_system_db`)** on the backend (aligned 1:1 with the `Saas-Backend` modular pattern) and **Next.js (App Router, TypeScript, Tailwind CSS)** on the frontend.

## Folder Structure

```text
Tracker-System/
├── backend/         # Node.js + Express.js + PostgreSQL + Google Gemini Free API
│   └── src/
│       ├── server.js
│       ├── config/          # db.js, setupDb.js, migrateAll.js
│       ├── middleware/      # protect.js, security.js, upload.js
│       ├── services/        # gemini.service.js (Vision OCR & Financial Analysis)
│       ├── auth/            # controller, db, model, route
│       ├── users/
│       ├── roles/           # Dynamic 5-role x 15-page RBAC matrix
│       ├── plans/           # Free, Premium, Luxury plans & monthly AI limits
│       ├── subscriptions/   # Checkout, opt-in saved cards, receipts, auto-renewal
│       ├── expenses/        # Expenses + line items + AI receipt scan
│       ├── income/          # Income records + AI slip scan
│       ├── invoices/        # Invoices + line items + AI invoice scan
│       ├── splits/          # Checked line-item split calculator + friend tagging + pay alerts
│       ├── notifications/   # In-app notification inbox
│       ├── dashboard/       # KPIs, 6-month charts, category mix, Gemini AI analysis
│       ├── audit/           # Admin audit logs
│       └── qa/              # comprehensive.qa.test.js
└── frontend/        # Next.js App Router (Desktop, iPad, Mobile responsive)
```

## Quick Start

### 1. Configure Free Gemini API Key
Edit `backend/.env` and paste your free Gemini API key (get one free at https://aistudio.google.com/apikey):

```env
GEMINI_API_KEY=your_free_gemini_api_key_here
```

### One-Command Start (No Root `node_modules`)

In the `Tracker-System` root folder, run:

```powershell
node dev.js
```

This starts both **Backend (`http://localhost:5000`)** and **Frontend (`http://localhost:3000`)** together in one terminal with color-coded logs. Press `Ctrl + C` once to stop both.

### 2. Run Backend (Port 5000)

```powershell
cd backend
npm install
npm run migrate:all
npm run dev
```

### 3. Run Frontend (Port 3000)

```powershell
cd frontend
npm install
npm run dev
```

Open **http://localhost:3000**.

## Seed Accounts (Unified Password: `Pin@776253`)

| Role | Email | Password |
|---|---|---|
| Super Admin (Default Login) | `superadmin@trackersystem.app` | `Pin@776253` |
| Admin | `admin@trackersystem.app` | `Pin@776253` |
| Premium User (`@alextan`) | `alex@trackersystem.app` | `Pin@776253` |
| Luxury User (`@meiling`) | `meiling@trackersystem.app` | `Pin@776253` |
| Normal User (Free Plan) | `user@trackersystem.app` | `Pin@776253` |
