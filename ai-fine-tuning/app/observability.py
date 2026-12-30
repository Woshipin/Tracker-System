"""
文件说明：AI 微服务轻量级可观测性、结构化日志、有界内存指标统计与滑动窗口防刷限流器
设计原则：零第三方重依赖、严格有界内存（绝不内存泄漏或 OOM）、日志绝不打印敏感密钥与用户 PII。
"""

import json
import logging
import time
from collections import deque
from typing import Any, Deque, Dict

# 1. 结构化 JSON 日志器（便于 Cloud Run / Docker 日志平台直接检索排查）
logger = logging.getLogger("tracker_ai")
if not logger.handlers:
    _handler = logging.StreamHandler()
    _handler.setFormatter(logging.Formatter("%(message)s"))
    logger.addHandler(_handler)
logger.setLevel(logging.INFO)
logger.propagate = False


def log_event(event: str, level: str = "INFO", **fields: Any) -> None:
    """输出单行 JSON 结构化日志（严禁传入密码、API Key 或完整卡号）"""
    record = {
        "ts": round(time.time(), 3),
        "level": level.upper(),
        "event": event,
        **fields,
    }
    line = json.dumps(record, ensure_ascii=False, default=str)
    if level.upper() == "ERROR":
        logger.error(line)
    elif level.upper() == "WARNING":
        logger.warning(line)
    else:
        logger.info(line)


# 2. 有界内存滑动窗口限流器（按客户端 IP 限制每分钟请求数，防止 DoS 攻击或 Token 被刷爆）
class BoundedRateLimiter:
    """固定上限键空间的每分钟滑动窗口限流器，自动清理过期 IP，防止内存无限增长"""

    def __init__(self, max_per_minute: int = 120, max_tracked_keys: int = 2000):
        self.max_per_minute = max(1, max_per_minute)
        self.max_tracked_keys = max(100, max_tracked_keys)
        self._buckets: Dict[str, Deque[float]] = {}
        self._last_gc = time.monotonic()

    def _gc_if_needed(self, now: float) -> None:
        if len(self._buckets) < self.max_tracked_keys and (now - self._last_gc) < 60.0:
            return
        cutoff = now - 60.0
        stale = [k for k, q in self._buckets.items() if not q or q[-1] < cutoff]
        for k in stale:
            self._buckets.pop(k, None)
        # 若极端情况下仍超上限，淘汰最久未活跃的 20% 键，确保内存恒定可控
        if len(self._buckets) > self.max_tracked_keys:
            drop_count = max(1, len(self._buckets) // 5)
            oldest_keys = sorted(self._buckets.keys(), key=lambda k: self._buckets[k][-1] if self._buckets[k] else 0.0)
            for k in oldest_keys[:drop_count]:
                self._buckets.pop(k, None)
        self._last_gc = now

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        self._gc_if_needed(now)
        cutoff = now - 60.0
        q = self._buckets.get(key)
        if q is None:
            q = deque()
            self._buckets[key] = q
        while q and q[0] < cutoff:
            q.popleft()
        if len(q) >= self.max_per_minute:
            return False
        q.append(now)
        return True


# 3. 轻量级服务运行指标统计（固定键集合 + 最近 200 次耗时滑动队列，零内存膨胀风险）
class ServiceMetrics:
    def __init__(self):
        self._started_at = time.time()
        self.total_requests = 0
        self.rate_limited_requests = 0
        self.auth_rejected_requests = 0
        self.payload_rejected_requests = 0
        self.guardrail_blocks: Dict[str, int] = {
            "blocked_security": 0,
            "blocked_off_topic": 0,
            "permission_denied": 0,
        }
        self.provider_hits: Dict[str, int] = {}
        self.provider_errors: Dict[str, int] = {}
        self._latencies_ms: Deque[float] = deque(maxlen=200)

    def record_request(self, latency_ms: float) -> None:
        self.total_requests += 1
        self._latencies_ms.append(round(latency_ms, 2))

    def record_provider_hit(self, provider: str) -> None:
        key = (provider or "unknown")[:48]
        if len(self.provider_hits) < 64 or key in self.provider_hits:
            self.provider_hits[key] = self.provider_hits.get(key, 0) + 1

    def record_provider_error(self, provider: str, reason: str = "") -> None:
        key = (provider or "unknown")[:48]
        if len(self.provider_errors) < 64 or key in self.provider_errors:
            self.provider_errors[key] = self.provider_errors.get(key, 0) + 1
        log_event("provider_error", level="WARNING", provider=key, reason=str(reason)[:240])

    def record_guardrail_block(self, status: str) -> None:
        if status in self.guardrail_blocks:
            self.guardrail_blocks[status] += 1

    def snapshot(self) -> Dict[str, Any]:
        lats = sorted(self._latencies_ms)
        avg_ms = round(sum(lats) / len(lats), 2) if lats else 0.0
        p95_ms = lats[int(len(lats) * 0.95) - 1] if len(lats) >= 2 else (lats[0] if lats else 0.0)
        return {
            "uptimeSeconds": round(time.time() - self._started_at, 1),
            "totalRequests": self.total_requests,
            "rateLimitedRequests": self.rate_limited_requests,
            "authRejectedRequests": self.auth_rejected_requests,
            "payloadRejectedRequests": self.payload_rejected_requests,
            "guardrailBlocks": dict(self.guardrail_blocks),
            "providerHits": dict(self.provider_hits),
            "providerErrors": dict(self.provider_errors),
            "latencyMs": {"avg": avg_ms, "p95": p95_ms, "samples": len(lats)},
        }


metrics = ServiceMetrics()
