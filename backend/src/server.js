/**
 * 文件说明：Tracker System App Express 后端主入口
 * 挂载全部业务与高价值新模块路由（含多币种 FX、月度预算预警、周期账单、群组多人群账、LHDN 税务报表导出）、分布式限流与 BullMQ 异步任务队列。
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const pool = require('./config/db');
const { getCacheStatus } = require('./config/cache');
const { listAuditPartitions } = require('./config/partitioning');
const { securityHeaders, createRateLimiter } = require('./middleware/security');
const { initQueue, registerJobHandler, enqueueJob, getQueueStatus } = require('./services/queue.service');
const { processDueRenewals } = require('./subscriptions/controller/subscriptions.controller');
const { evaluateBudgetPaceAlerts } = require('./budgets/db/budgets.db');
const { processDueRecurringRules } = require('./recurring/db/recurring.db');
const { getLiveRates } = require('./fx/services/fx.service');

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
// 高价值新模块路由
const fxRoutes = require('./fx/route/fx.route');
const budgetsRoutes = require('./budgets/route/budgets.route');
const recurringRoutes = require('./recurring/route/recurring.route');
const groupsRoutes = require('./groups/route/groups.route');
const reportsRoutes = require('./reports/route/reports.route');

// 2. 注册 BullMQ / 轻量异步任务处理器
registerJobHandler('check_budget_pace_alerts', async ({ userId, month }) => {
  if (!userId) return { skipped: true };
  return evaluateBudgetPaceAlerts(userId, month);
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
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) {
        return callback(null, true);
      }
      if (process.env.FRONTEND_URL && origin === process.env.FRONTEND_URL) {
        return callback(null, true);
      }
      return callback(new Error('CORS Origin Not Allowed'));
    },
    credentials: true,
  })
);
app.use(express.json({ limit: '5mb' }));
app.use(cookieParser());

// 4. 分级分布式限流防护（优先 Redis，本地自动回退内存，支持 10,000+ 正常并发用户）
const globalLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 600, keyPrefix: 'tracker-api' });
const authLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 120, keyPrefix: 'tracker-auth' });
app.use('/api', globalLimiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);
app.use('/api/auth/reset-password', authLimiter);

// 5. 生产级健康检查接口（包含 PostgreSQL 连接池、声明式分区数、缓存与队列状态）
app.get('/api/health', async (req, res) => {
  try {
    const [result, partitions] = await Promise.all([
      pool.query('SELECT current_database() AS db, NOW() AS time'),
      listAuditPartitions().catch(() => []),
    ]);
    res.json({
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
    res.status(500).json({ status: 'error', error: err.message });
  }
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
// 新增高价值功能路由
app.use('/api/fx', fxRoutes);
app.use('/api/budgets', budgetsRoutes);
app.use('/api/recurring', recurringRoutes);
app.use('/api/groups', groupsRoutes);
app.use('/api/reports', reportsRoutes);

// 7. 上传与全局异常处理
app.use((err, req, res, next) => {
  if (err) {
    const status = err.statusCode || (err.code === 'LIMIT_FILE_SIZE' ? 400 : 400);
    return res.status(status).json({ error: err.message || 'Unexpected Server Error.' });
  }
  return next();
});

app.use((req, res) => {
  res.status(404).json({ error: `Endpoint Not Found: ${req.method} ${req.originalUrl}` });
});

// 8. 启动服务与后台调度任务（订阅自动续费、周期账单自动入账、免费汇率刷新）
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Tracker System App Backend running at http://localhost:${PORT}`);
  });

  const renewIntervalMs = Number(process.env.AUTO_RENEW_INTERVAL_MS) || 6 * 60 * 60 * 1000;
  if (typeof processDueRenewals === 'function') {
    setInterval(() => {
      processDueRenewals().catch((err) => {
        console.error('Auto-renewal scheduler error:', err.message);
      });
      enqueueJob('run_due_recurring_bills', {}).catch(() => {});
      enqueueJob('refresh_fx_rates', {}).catch(() => {});
    }, renewIntervalMs).unref();
  }
}

module.exports = app;
