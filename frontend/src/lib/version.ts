/**
 * 文件说明：Web 端版本管理与热更新检查工具（当前版本 Version 1.0.1，支持登录页与侧边栏 Version 区域检查更新并强制刷新到最新版本）
 */
'use client';

import { apiRequest } from './api';

export const APP_VERSION = '1.0.1';
const STORED_VERSION_KEY = 'tracker_web_app_version';
const DISMISSED_VERSION_KEY = 'tracker_web_update_dismissed_version';

export interface WebVersionStatus {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseNotes: string;
  updatedAt: string;
}

/** 语义化版本比较：a < b 返回 -1，a === b 返回 0，a > b 返回 1 */
export function compareSemver(a: string, b: string): number {
  const pa = String(a || '0.0.0')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va < vb) return -1;
    if (va > vb) return 1;
  }
  return 0;
}

export function isUpdateDismissedFor(version: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return sessionStorage.getItem(DISMISSED_VERSION_KEY) === version;
  } catch {
    return false;
  }
}

export function markUpdateDismissedFor(version: string): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(DISMISSED_VERSION_KEY, version);
  } catch {
    // 忽略存储异常
  }
}

/** 向后端 /api/system/version 检查 Web 最新版本（若本地浏览器曾缓存旧版本或服务端版本更新，均判定为有新版本） */
export async function checkWebVersion(): Promise<WebVersionStatus> {
  try {
    const res = await apiRequest<any>('/system/version', { skipAuth: true });
    const webInfo = res?.web || {};
    const latestVersion = String(webInfo.latestVersion || APP_VERSION).trim();
    const storedVersion =
      typeof window !== 'undefined' ? localStorage.getItem(STORED_VERSION_KEY) : null;

    // 若服务端声明的版本高于当前构建版本，或当前浏览器曾记录的版本低于服务端最新版本
    const isOlderThanServer = compareSemver(APP_VERSION, latestVersion) < 0;
    const storedOlder = Boolean(storedVersion && compareSemver(storedVersion, latestVersion) < 0);

    if (typeof window !== 'undefined' && !storedVersion) {
      localStorage.setItem(STORED_VERSION_KEY, APP_VERSION);
    }

    return {
      currentVersion: APP_VERSION,
      latestVersion,
      hasUpdate: isOlderThanServer || storedOlder,
      releaseNotes:
        String(webInfo.releaseNotes || '').trim() ||
        'A newer version of Tracker System App is ready.',
      updatedAt: String(webInfo.updatedAt || ''),
    };
  } catch {
    return {
      currentVersion: APP_VERSION,
      latestVersion: APP_VERSION,
      hasUpdate: false,
      releaseNotes: '',
      updatedAt: '',
    };
  }
}

/** 清理缓存并强制刷新页面以加载最新 Web 版本 */
export async function performWebHardRefresh(targetVersion?: string): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if (targetVersion) {
      localStorage.setItem(STORED_VERSION_KEY, targetVersion);
    }
    sessionStorage.removeItem(DISMISSED_VERSION_KEY);
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.update().catch(() => {})));
    }
  } catch {
    // 忽略缓存清理异常
  }
  const url = new URL(window.location.href);
  url.searchParams.set('v', targetVersion || String(Date.now()));
  window.location.replace(url.toString());
}
