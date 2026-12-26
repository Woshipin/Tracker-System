/**
 * 文件说明：Next.js 全局客户端异常错误边界组件（防止未预期渲染异常导致白屏，支持一键重试与返回仪表盘，适配亮暗双主题）
 */
'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, RotateCcw, LayoutDashboard } from 'lucide-react';

export default function GlobalRouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // 1. 记录客户端异常摘要便于排查，不向界面暴露底层敏感堆栈
  useEffect(() => {
    console.error('[Tracker System UI Error Boundary]', error?.message || 'Unexpected rendering error');
  }, [error]);

  return (
    <div className="min-h-[65vh] flex items-center justify-center p-4 sm:p-8">
      <div className="ledger-card max-w-md w-full p-7 sm:p-9 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-[#FEF2F2] border border-[#FECACA] text-[#EF4444] flex items-center justify-center mx-auto">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <h2 className="font-display font-bold text-lg text-[#0F172A]">
            Something Went Wrong On This View
          </h2>
          <p className="text-xs text-[#64748B] leading-relaxed">
            An unexpected display error occurred. Your financial records in PostgreSQL remain safe and unaffected.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
          <button type="button" onClick={() => reset()} className="btn-primary text-xs py-2">
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Try Again</span>
          </button>
          <Link href="/dashboard" className="btn-secondary text-xs py-2">
            <LayoutDashboard className="w-3.5 h-3.5" />
            <span>Back To Dashboard</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
