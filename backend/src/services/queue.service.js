/**
 * 文件说明：异步任务队列服务（生产环境自动启用 Redis + BullMQ，本地未启动 Redis 时自动切换为轻量异步执行器）
 * 用于周期账单自动生成、定时刷新免费汇率、预算超速预警与优雅停机回收。
 */

const { Queue, Worker } = require('bullmq');

const REDIS_URL = (process.env.REDIS_URL || '').trim();
let bullQueue = null;
let bullWorker = null;
let queueMode = 'in_process_async';
const handlers = new Map();
const stats = { enqueued: 0, completed: 0, failed: 0 };

// 1. 注册任务处理器（各模块启动时注入自己的执行逻辑）
function registerJobHandler(jobName, fn) {
  handlers.set(jobName, fn);
}

// 2. 初始化 BullMQ（仅当 REDIS_URL 存在时连接 Redis，避免无 Redis 本地环境报错）
function initQueue() {
  if (!REDIS_URL || bullQueue) return;
  try {
    const connection = { url: REDIS_URL, maxRetriesPerRequest: null };
    bullQueue = new Queue('tracker-system-jobs', { connection });
    bullWorker = new Worker(
      'tracker-system-jobs',
      async (job) => {
        const fn = handlers.get(job.name);
        if (!fn) return { skipped: true };
        return await fn(job.data || {});
      },
      { connection, concurrency: 5 }
    );
    bullWorker.on('completed', () => {
      stats.completed += 1;
    });
    bullWorker.on('failed', () => {
      stats.failed += 1;
    });
    bullWorker.on('error', () => {
      queueMode = 'in_process_async';
    });
    queueMode = 'bullmq_redis';
  } catch {
    bullQueue = null;
    bullWorker = null;
    queueMode = 'in_process_async';
  }
}

// 3. 派发异步任务（优先 BullMQ，否则 setImmediate 异步非阻塞执行）
async function enqueueJob(jobName, payload = {}) {
  stats.enqueued += 1;
  if (bullQueue && queueMode === 'bullmq_redis') {
    try {
      await bullQueue.add(jobName, payload, {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: 100,
        removeOnFail: 200,
      });
      return { queued: true, mode: 'bullmq_redis' };
    } catch {
      // 降级本地执行
    }
  }

  const fn = handlers.get(jobName);
  if (fn) {
    setImmediate(async () => {
      try {
        await fn(payload);
        stats.completed += 1;
      } catch (err) {
        stats.failed += 1;
        console.error(`Async job [${jobName}] error:`, err.message);
      }
    });
  }
  return { queued: true, mode: 'in_process_async' };
}

// 4. 优雅关闭 BullMQ Worker 与 Queue 连接（供进程 SIGINT/SIGTERM 停机调用）
async function closeQueue() {
  try {
    if (bullWorker) await bullWorker.close();
    if (bullQueue) await bullQueue.close();
  } catch {
    // 忽略关闭阶段异常
  } finally {
    bullWorker = null;
    bullQueue = null;
  }
}

function getQueueStatus() {
  return {
    mode: queueMode,
    redisConfigured: Boolean(REDIS_URL),
    registeredJobs: Array.from(handlers.keys()),
    stats: { ...stats },
  };
}

module.exports = {
  initQueue,
  registerJobHandler,
  enqueueJob,
  closeQueue,
  getQueueStatus,
};
