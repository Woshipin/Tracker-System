/**
 * 文件说明：Tracker System App Express 后端主入口
 * 挂载全部业务与高价值新模块路由、分布式安全限流、BullMQ 异步任务队列、安全异常脱敏与优雅停机机制。
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const pool = require('./config/db');
const { getCacheStatus } = require('./config/cache');
const { listAuditPartitions } = require('./config/partitioning');
const { securityHeaders, createRateLimiter } = require('./middleware/security');
const { httpRequestLogger, logSystemEvent, pruneOldLogs } = require('./services/systemLogger.service');
const { initQueue, registerJobHandler, enqueueJob, closeQueue, getQueueStatus } = require('./services/queue.service');
const { processDueRenewals } = require('./subscriptions/controller/subscriptions.controller');
const { evaluateBudgetPaceAlerts } = require('./budgets/db/budgets.db');
const { processDueRecurringRules } = require('./recurring/db/recurring.db');
const { getLiveRates } = require('./fx/services/fx.service');
const { seedDefaultRoleAccounts } = require('./scripts/seedDefaultAccounts');

// 1. 引入各业务模块路由
const authRoutes = require('./auth/route/auth.route');
const usersRoutes = require('./users/route/users.route');
const rolesRoutes = require('./roles/route/roles.route');
const plansRoutes = require('./plans/route/plans.route');
const subscriptionsRoutes = require('./subscriptions/route/subscriptions.route');
const expensesRoutes = require('./expenses/route/expenses.route');
const incomeRoutes = require('./income/route/income.route');
const friendsRoutes = require('./friends/route/friends.route');
const splitsRoutes = require('./splits/route/splits.route');
const notificationsRoutes = require('./notifications/route/notifications.route');
const dashboardRoutes = require('./dashboard/route/dashboard.route');
const auditRoutes = require('./audit/route/audit.route');
const fxRoutes = require('./fx/route/fx.route');
const masterRoutes = require('./master/route/master.route');
const budgetsRoutes = require('./budgets/route/budgets.route');
const recurringRoutes = require('./recurring/route/recurring.route');
const groupsRoutes = require('./groups/route/groups.route');
const reportsRoutes = require('./reports/route/reports.route');

// 2. 注册 BullMQ / 轻量异步任务处理器
registerJobHandler('check_budget_pace_alerts', async ({ userId, date, month }) => {
  if (!userId) return { skipped: true };
  return evaluateBudgetPaceAlerts(userId, date || month);
});
registerJobHandler('run_due_recurring_bills', async ({ userId = null } = {}) => {
  return processDueRecurringRules(userId);
});
registerJobHandler('refresh_fx_rates', async () => {
  return getLiveRates('MYR', true);
});
initQueue();

const app = express();
const PORT = Number(process.env.PORT) || 5000;

// 3. 全局安全响应头、CORS 与请求体大小限制
app.set('trust proxy', 1);
app.use(securityHeaders);
const allowedOrigins = String(process.env.FRONTEND_URL || process.env.CORS_ORIGIN || '')
  .split(',')
  .map((item) => item.trim().replace(/\/$/, ''))
  .filter(Boolean);
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) {
        return callback(null, true);
      }
      const normalizedOrigin = origin.replace(/\/$/, '');
      if (allowedOrigins.includes(normalizedOrigin)) {
        return callback(null, true);
      }
      if (
        String(process.env.ALLOW_VERCEL_PREVIEWS || '').toLowerCase() === 'true' &&
        /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(normalizedOrigin)
      ) {
        return callback(null, true);
      }
      const corsErr = new Error('CORS Origin Not Allowed.');
      corsErr.statusCode = 403;
      return callback(corsErr);
    },
    credentials: true,
  })
);
app.use(express.json({ limit: '15mb' }));
app.use(cookieParser());
app.use(httpRequestLogger);

// 4. 分级分布式限流防护（优先 Redis，本地自动回退内存）
const globalLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 600, keyPrefix: 'tracker-api' });
const authLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 60, keyPrefix: 'tracker-auth' });
const publicPayLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 60, keyPrefix: 'tracker-public-pay' });
app.use('/api', globalLimiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);
app.use('/api/auth/reset-password', authLimiter);
app.use('/api/splits/public', publicPayLimiter);

// 5. 生产级健康检查接口（生产环境仅返回最小化存活状态，不暴露数据库名、连接池细节或内部报错）
app.get('/api/health', async (req, res) => {
  try {
    if (process.env.NODE_ENV === 'production') {
      const result = await pool.query('SELECT NOW() AS time');
      return res.json({
        status: 'ok',
        service: 'Tracker System App Backend',
        time: result.rows[0].time,
      });
    }
    const [result, partitions] = await Promise.all([
      pool.query('SELECT current_database() AS db, NOW() AS time'),
      listAuditPartitions().catch(() => []),
    ]);
    return res.json({
      status: 'ok',
      service: 'Tracker System App Backend',
      database: result.rows[0].db,
      time: result.rows[0].time,
      pool: pool.getPoolStatus(),
      cache: getCacheStatus(),
      queue: getQueueStatus(),
      auditPartitionsCount: partitions.length,
    });
  } catch (err) {
    console.error('[HealthCheck Error]', err.message);
    return res.status(503).json({ status: 'degraded', error: 'Database Temporarily Unavailable.' });
  }
});

// 5b. 公开版本检查接口（Web 与 Mobile 启动/登录时自动检查是否为最新版本，支持环境变量热更新版本号与 APK 下载地址）
app.get('/api/system/version', (req, res) => {
  const defaultVersion = '1.0.1';
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  return res.json({
    web: {
      latestVersion: (process.env.WEB_LATEST_VERSION || defaultVersion).trim(),
      releaseNotes: (
        process.env.WEB_RELEASE_NOTES ||
        'Version 1.0.1 — Local-first API failover, Notification sections & UI improvements.'
      ).trim(),
      updatedAt: process.env.VERSION_UPDATED_AT || '2026-12-31T00:00:00Z',
    },
    mobile: {
      latestVersion: (process.env.MOBILE_LATEST_VERSION || defaultVersion).trim(),
      minSupportedVersion: (process.env.MOBILE_MIN_VERSION || '1.0.0').trim(),
      androidDownloadUrl: (
        process.env.MOBILE_ANDROID_DOWNLOAD_URL ||
        'https://github.com/Woshipin/Tracker-System/releases/latest'
      ).trim(),
      iosDownloadUrl: (
        process.env.MOBILE_IOS_DOWNLOAD_URL ||
        'https://github.com/Woshipin/Tracker-System/releases/latest'
      ).trim(),
      releaseNotes: (
        process.env.MOBILE_RELEASE_NOTES ||
        'Version 1.0.1 — Animated login hero, Notification sections, Web-parity Role Settings & 3D brand loader.'
      ).trim(),
      updatedAt: process.env.VERSION_UPDATED_AT || '2026-12-31T00:00:00Z',
    },
  });
});

// 6. 挂载业务模块 API 路由
app.use('/api/auth', authRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/roles', rolesRoutes);
app.use('/api/plans', plansRoutes);
app.use('/api/subscriptions', subscriptionsRoutes);
app.use('/api/expenses', expensesRoutes);
app.use('/api/income', incomeRoutes);
app.use('/api/friends', friendsRoutes);
app.use('/api/splits', splitsRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/audit-logs', auditRoutes);
app.use('/api/fx', fxRoutes);
app.use('/api/master', masterRoutes);
app.use('/api/budgets', budgetsRoutes);
app.use('/api/recurring', recurringRoutes);
app.use('/api/groups', groupsRoutes);
app.use('/api/reports', reportsRoutes);

// 7. 上传、JSON 解析与全局安全异常处理（区分 4xx 客户端错误与 500 服务端错误，防止内部堆栈外泄）
app.use((err, req, res, next) => {
  if (!err) return next();

  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'Uploaded File Exceeds Maximum Allowed Size (8 MB).' });
  }
  if (err.name === 'MulterError' || err.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    return res.status(400).json({ error: err.message || 'Malformed Request Payload.' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request Payload Too Large (Max 5 MB).' });
  }

  const status = Number(err.statusCode) || 500;
  if (status >= 400 && status < 500) {
    return res.status(status).json({ error: err.message || 'Request Rejected.' });
  }

  console.error('[Unhandled Express Error]', err.message || err);
  logSystemEvent('error', 'express_exception', err.message || 'Unhandled Express Error', {
    requestId: req.requestId || null,
    method: req.method,
    path: req.originalUrl,
    userId: req.user?.id || null,
    stack: err.stack || null,
  });
  return res.status(500).json({ error: 'Internal Server Error. Please Try Again Later.' });
});

app.use((req, res) => {
  res.status(404).json({ error: `Endpoint Not Found: ${req.method} ${req.originalUrl}` });
});

// 8. 启动服务、后台定时任务与优雅停机（SIGINT / SIGTERM 完整回收连接池）
if (require.main === module) {
  const httpServer = app.listen(PORT, () => {
    pruneOldLogs();
    logSystemEvent('info', 'lifecycle', `Backend server started on port ${PORT}`);
    console.log(`Tracker System App Backend running at http://localhost:${PORT}`);

    // 启动/部署时自动幂等同步角色权限、套餐与 5 个默认角色账号（不阻塞端口监听）
    if (process.env.NODE_ENV !== 'test' && process.env.DISABLE_STARTUP_SEED !== 'true') {
      seedDefaultRoleAccounts({ syncRolesAndPlans: true })
        .then((res) => {
          console.log(`[Startup Seed] Synced ${res.length} default role accounts.`);
        })
        .catch((err) => {
          console.error('[Startup Seed Warning]', err.message);
        });
    }
  });

  const renewIntervalMs = Number(process.env.AUTO_RENEW_INTERVAL_MS) || 6 * 60 * 60 * 1000;
  let schedulerTimer = null;
  if (typeof processDueRenewals === 'function') {
    schedulerTimer = setInterval(() => {
      processDueRenewals().catch((err) => {
        console.error('Auto-renewal scheduler error:', err.message);
      });
      enqueueJob('run_due_recurring_bills', {}).catch(() => {});
      enqueueJob('refresh_fx_rates', {}).catch(() => {});
    }, renewIntervalMs);
    schedulerTimer.unref();
  }

  let shuttingDown = false;
  const gracefulShutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\nReceived ${signal}. Draining HTTP server, queue workers, and PostgreSQL pool...`);
    if (schedulerTimer) clearInterval(schedulerTimer);
    httpServer.close(async () => {
      await closeQueue();
      await pool.end().catch(() => {});
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => {
    const msg = reason instanceof Error ? reason.message : String(reason);
    console.error('[Unhandled Promise Rejection]', msg);
    logSystemEvent('error', 'unhandled_rejection', msg, {
      stack: reason instanceof Error ? reason.stack : null,
    });
  });
  process.on('uncaughtException', (err) => {
    console.error('[Uncaught Exception]', err.message);
    logSystemEvent('error', 'uncaught_exception', err.message, { stack: err.stack || null });
  });
}

module.exports = app;
