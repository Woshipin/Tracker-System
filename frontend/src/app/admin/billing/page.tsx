/**
 * 文件说明：管理后台旧版账单路径重定向页面（平滑跳转至 /admin/subscriptions）
 */
'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function AdminBillingRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/admin/subscriptions');
  }, [router]);
  return null;
}
