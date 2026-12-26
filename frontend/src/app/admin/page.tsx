/**
 * 文件说明：管理后台根路径重定向页面（自动跳转至老板经营总览 /admin/overview）
 */
'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function AdminIndexRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/admin/overview');
  }, [router]);
  return null;
}
