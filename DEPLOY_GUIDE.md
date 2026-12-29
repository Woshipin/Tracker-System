# Tracker-System 部署与 CI/CD 完整指南（方案一：Vercel + Google Cloud Run + Neon PostgreSQL）

## 1. 架构与服务 URL 总览

| 服务模块 | 部署平台 | 免费额度说明 | 生产 URL 格式（部署后填入） | 关键连接变量 |
| :--- | :--- | :--- | :--- | :--- |
| **Frontend (Next.js 15)** | **Vercel (Hobby)** | 100 GB/月流量（非商业个人用途） | `https://<your-project>.vercel.app` | `NEXT_PUBLIC_API_URL=https://<backend-run-url>/api` |
| **Backend (Node.js)** | **Google Cloud Run** | Always Free (200万请求/月) + Google AI Pro $10/月额度 | `https://tracker-system-backend-<hash>-uc.a.run.app` | `DATABASE_URL`, `AI_FINE_TUNING_URL`, `FRONTEND_URL` |
| **AI Service (FastAPI)** | **Google Cloud Run** | Always Free 共享额度（缩容到 0） | `https://tracker-system-ai-<hash>-uc.a.run.app` | `INTERNAL_AI_KEY` |
| **Database (PostgreSQL)** | **Neon (Free Tier)** | 永久免费 1 GB 存储（SSL 直连） | `postgres://...@ep-xxx.neon.tech/neondb?sslmode=require` | 由 Backend 的 `DATABASE_URL` 连接 |

---

## 2. 首次部署步骤（逐步执行）

### 第 1 步：创建 Neon PostgreSQL 数据库并初始化表结构
1. 前往 [Neon Console](https://console.neon.tech) 创建免费项目，复制连接字符串（`DATABASE_URL`）。
2. 在本地 `backend/` 目录执行一次数据库迁移（把所有表和初始角色/套餐写入 Neon）：
   ```powershell
   cd backend
   $env:DATABASE_URL="postgresql://<user>:<pass>@<host>.neon.tech/neondb?sslmode=require"
   npm run migrate:all
   ```

### 第 2 步：在 Google Cloud 部署 AI 与 Backend（使用你的 Google AI Pro $10/月额度）
1. 登录 [Google AI Studio](https://aistudio.google.com/) / Google Cloud Console，关联你的 **Google AI Pro** 开发者福利，创建一个 GCP 项目并启用 **Cloud Run API** 与 **Cloud Build API**（区域推荐 `us-central1` 以享受 Always Free）。
2. 安装并登录 Google Cloud CLI：
   ```powershell
   gcloud auth login
   gcloud config set project <你的_GCP_PROJECT_ID>
   ```
3. 先部署 **Python AI 微服务**：
   ```powershell
   gcloud run deploy tracker-system-ai `
     --source ./ai-fine-tuning `
     --region us-central1 `
     --allow-unauthenticated `
     --min-instances 0 `
     --max-instances 2 `
     --memory 512Mi
   ```
   部署完成后记录输出的 Service URL（即 `AI_URL`）。
4. 再部署 **Node.js Backend**（把 Neon `DATABASE_URL`、刚拿到的 `AI_URL` 以及你的邮箱/Gemini Key 传入）：
   ```powershell
   gcloud run deploy tracker-system-backend `
     --source ./backend `
     --region us-central1 `
     --allow-unauthenticated `
     --min-instances 0 `
     --max-instances 3 `
     --memory 512Mi `
     --set-env-vars "NODE_ENV=production,DATABASE_URL=<NEON_URL>,AI_FINE_TUNING_URL=<AI_URL>,GEMINI_API_KEY=<YOUR_KEY>,JWT_SECRET=<RANDOM_32_CHARS>,JWT_REFRESH_SECRET=<RANDOM_32_CHARS>,ALLOW_VERCEL_PREVIEWS=true"
   ```
   部署完成后记录输出的 Service URL（即 `BACKEND_URL`）。

### 第 3 步：在 Vercel 部署 Frontend（Next.js）
1. 前往 [Vercel Dashboard](https://vercel.com/new) 导入 GitHub 仓库 `Woshipin/Tracker-System`，**Root Directory** 选择 `frontend`。
2. 在 **Environment Variables** 中添加：
   - `NEXT_PUBLIC_API_URL` = `https://<你的_BACKEND_URL>/api`
3. 点击 **Deploy**，部署完成后拿到 `FRONTEND_URL`（如 `https://tracker-system.vercel.app`）。
4. 回到 Cloud Run 更新 Backend 的 `FRONTEND_URL` 环境变量为你的 Vercel 域名（确保跨域 Cookie 和 CORS 严格放行）。

---

## 3. 配置 GitHub Actions 自动 CI/CD（`.github/workflows/ci-cd.yml`）
以后每次 `git push origin main`，GitHub Actions 会自动：
1. 运行 Frontend (`tsc --noEmit` + `next build`)、Backend (`node --check` + `test:unit`)、AI (`pytest`) 检查；
2. 全部通过后自动更新 **Google Cloud Run (`ai` + `backend`)** 与 **Vercel (`frontend`)**。

请在 GitHub 仓库 **Settings → Secrets and variables → Actions** 中配置以下条目：
* **Variables**：
  * `GCP_REGION` = `us-central1`
  * `FRONTEND_URL` = `https://<your-project>.vercel.app`
  * `NEXT_PUBLIC_API_URL` = `https://<backend-run-url>/api`
* **Secrets**：
  * `GCP_SA_KEY`（GCP Service Account JSON 密钥，需具备 Cloud Run Admin / Cloud Build Editor / Service Account User 权限）
  * `DATABASE_URL`、`JWT_SECRET`、`JWT_REFRESH_SECRET`、`GEMINI_API_KEY`、`INTERNAL_AI_KEY`
  * `MAIL_HOST`、`MAIL_PORT`、`MAIL_USERNAME`、`MAIL_PASSWORD`、`MAIL_ENCRYPTION`、`MAIL_FROM_ADDRESS`
  * `VERCEL_TOKEN`、`VERCEL_ORG_ID`、`VERCEL_PROJECT_ID`
