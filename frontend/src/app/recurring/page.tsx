/**
 * 文件说明：原 Recurring Bills 路由已合并进 Expense / Income / Budget 各自的 Set Auto 弹窗，此页面自动平滑跳转至 Expense Tracker
 */
'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function RecurringRedirectPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/expenses');
  }, [router]);
  return null;
}
