/**
 * 文件说明：系统根入口分流页面（已登录跳转至 /dashboard，未登录跳转至 /login）
 */
'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { BrandLoader } from '@/components/BrandLoader';

export default function HomePage() {
  const router = useRouter();
  const { user, loading } = useAuth();

  useEffect(() => {
    if (!loading) {
      router.replace(user ? '/dashboard' : '/login');
    }
  }, [loading, user, router]);

  return <BrandLoader label="Opening Tracker System App..." />;
}
