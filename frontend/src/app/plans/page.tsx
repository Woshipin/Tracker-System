/**
 * 文件说明：Subscription Plans 套餐展示与选配页面（配备返回箭头、系统级双主题 Header、Section 间距与未登录/已登录自适应体验）
 */
'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Check, Crown, Layers, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { formatCurrency } from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { PreferenceControls } from '@/components/PreferenceControls';

interface PlanItem {
  id: string;
  slug: string;
  name: string;
  mappedRole: string;
  tagline: string;
  monthlyPrice: number;
  annualPrice: number;
  aiMonthlyLimit: number;
  isUnlimitedAi: boolean;
  recommended: boolean;
  features: string[];
  allowedPagesCount?: number;
  totalWorkspacePages?: number;
}

export default function SubscriptionPlansPage() {
  const { user, activeSubscription } = useAuth();
  const { showSuccess, showError } = useAlert();
  const router = useRouter();

  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');

  const loadPlans = useCallback(
    async (showToast = false) => {
      if (showToast) setRefreshing(true);
      try {
        const res = await apiRequest<{ plans: PlanItem[] }>('/plans?status=Active', { skipAuth: true });
        setPlans(res.plans || []);
        if (showToast) showSuccess('Plans Refreshed', 'Subscription Plans Synced With Database.');
      } catch (err: any) {
        showError('Load Plans Failed', err.message || 'Unable To Load Subscription Plans.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [showError, showSuccess]
  );

  useEffect(() => {
    loadPlans(false);
  }, [loadPlans]);

  const handleBack = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      router.back();
    } else {
      router.push(user ? '/dashboard' : '/login');
    }
  };

  const handleSelectPlan = (plan: PlanItem) => {
    if (user) {
      router.push(`/billing?selectPlan=${encodeURIComponent(plan.id)}&cycle=${billingCycle}`);
    } else {
      router.push(`/register?plan=${encodeURIComponent(plan.slug)}`);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#070B14] flex flex-col">
      {/* 1. 顶部系统级导航栏（含 Return 返回箭头、页面标题、语言/暗黑切换与快捷跳转） */}
      <header className="sticky top-0 z-20 border-b border-[#E5E7EB] dark:border-[#1E293B] bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 min-h-16 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={handleBack}
              className="btn-secondary py-1.5 px-3 text-xs shrink-0"
              aria-label="Return To Previous Page"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Return</span>
            </button>
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#0F172A] to-[#3F3F46] text-white font-display font-bold text-xs flex items-center justify-center shrink-0">
              TS
            </div>
            <div className="min-w-0">
              <div className="font-display font-bold text-sm sm:text-base text-[#0F172A] flex items-center gap-1.5 leading-tight">
                <Crown className="w-4 h-4 text-[#D97706] dark:text-[#FBBF24] shrink-0" />
                <span>Subscription Plans</span>
              </div>
              <div className="text-[11px] text-[#64748B] break-words">
                Tracker System App · Compare Plans, AI Quotas &amp; Workspace Features
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <PreferenceControls compact />
            {user ? (
              <Link href="/billing" className="btn-primary py-1.5 px-3 text-xs">
                <Layers className="w-3.5 h-3.5" />
                <span>My Subscription Plans</span>
              </Link>
            ) : (
              <>
                <Link href="/login" className="btn-secondary py-1.5 px-3 text-xs">
                  <span>Login</span>
                </Link>
                <Link href="/register" className="btn-primary py-1.5 px-3 text-xs">
                  <span>Register</span>
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* 2. 主体内容区（规范 Section 间距、外边距与卡片网格） */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        {/* Section 1: 顶部方案概览与计费周期切换栏 */}
        <section className="ledger-card p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#F1F5F9] dark:bg-[#1E293B] text-[11px] font-semibold text-[#334155]">
              <Sparkles className="w-3 h-3" />
              <span>{user ? `Active Plan: ${activeSubscription?.planName || user.roleLabel}` : 'Flexible Personal & Executive Plans'}</span>
            </div>
            <h1 className="font-display font-extrabold text-xl sm:text-2xl text-[#0F172A] pt-1">
              Choose The Right Plan For Your Financial Studio
            </h1>
            <p className="text-xs sm:text-sm text-[#64748B]">
              Upgrade anytime with instant role &amp; AI quota activation, or switch between Monthly and Annual billing.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <div className="inline-flex rounded-xl p-1 bg-[#F1F5F9] dark:bg-[#162033] border border-[#E2E8F0] dark:border-[#243045]">
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                  billingCycle === 'monthly'
                    ? 'bg-white dark:bg-[#1E293B] text-[#0F172A] dark:text-[#F8FAFC] shadow-2xs'
                    : 'text-[#64748B]'
                }`}
              >
                Monthly Billing
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('annual')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                  billingCycle === 'annual'
                    ? 'bg-white dark:bg-[#1E293B] text-[#0F172A] dark:text-[#F8FAFC] shadow-2xs'
                    : 'text-[#64748B]'
                }`}
              >
                Annual Billing (Save ~17%)
              </button>
            </div>

            <button
              type="button"
              onClick={() => loadPlans(true)}
              disabled={refreshing}
              className="btn-secondary text-xs py-2 px-3"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </section>

        {/* Section 2: 套餐卡片对比网格 */}
        <section>
          {loading ? (
            <div className="ledger-card p-12 text-center text-sm text-[#64748B]">
              Loading Subscription Plans...
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
              {plans.map((p) => {
                const isCurrent = Boolean(
                  user &&
                    (activeSubscription?.planId
                      ? activeSubscription.planId === p.id
                      : activeSubscription?.planName?.toLowerCase() === p.name.toLowerCase())
                );
                const displayPrice = billingCycle === 'annual' ? p.annualPrice / 12 : p.monthlyPrice;
                return (
                  <div
                    key={p.id}
                    className={`ledger-card ledger-card-hover p-6 flex flex-col justify-between space-y-5 ${
                      p.recommended ? 'ring-2 ring-[#111827] dark:ring-[#94A3B8]' : ''
                    }`}
                  >
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h2 className="font-display font-bold text-lg text-[#0F172A]">{p.name}</h2>
                          <p className="text-xs text-[#64748B] mt-0.5">{p.tagline}</p>
                        </div>
                        {isCurrent ? (
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0] shrink-0">
                            Current
                          </span>
                        ) : p.recommended ? (
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#111827] text-white shrink-0">
                            Recommended
                          </span>
                        ) : null}
                      </div>

                      <div>
                        <div className="flex items-baseline gap-1">
                          <span className="font-display font-extrabold text-3xl text-[#0F172A] tabular-nums">
                            {formatCurrency(displayPrice, 'MYR')}
                          </span>
                          <span className="text-xs text-[#64748B]">/ Month</span>
                        </div>
                        {billingCycle === 'annual' && p.annualPrice > 0 && (
                          <div className="text-[11px] text-[#059669] font-semibold mt-1">
                            Billed Annually: {formatCurrency(p.annualPrice, 'MYR')} / Year
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F1F5F9] dark:bg-[#1E293B] text-xs font-semibold text-[#0F172A]">
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>{p.isUnlimitedAi ? 'Unlimited AI Credits' : `${p.aiMonthlyLimit} AI Scans / Mo`}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F1F5F9] dark:bg-[#1E293B] text-xs font-semibold text-[#0F172A]">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>
                            {p.allowedPagesCount ?? 0} / {p.totalWorkspacePages ?? 20} Workspace Pages
                          </span>
                        </span>
                      </div>

                      <ul className="space-y-2 pt-1">
                        {p.features.map((f) => (
                          <li key={f} className="flex items-start gap-2 text-xs text-[#334155]">
                            <Check className="w-3.5 h-3.5 text-[#059669] shrink-0 mt-0.5" />
                            <span>{f}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleSelectPlan(p)}
                      className={p.recommended ? 'btn-primary w-full py-2.5 text-xs' : 'btn-secondary w-full py-2.5 text-xs'}
                    >
                      {user ? (isCurrent ? `Renew ${p.name}` : `Choose ${p.name}`) : `Get Started With ${p.name}`}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Section 3: 安全与自动续费说明 */}
        <section className="ledger-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#64748B]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#059669] shrink-0" />
            <span>
              PCI-DSS Safe Card Vaulting: CVV is never stored in our database. Toggle Auto-Renew anytime in My Subscription Plans.
            </span>
          </div>
          {user && (
            <Link href="/billing" className="font-semibold text-[#0F172A] hover:underline">
              Manage My Subscription Plans →
            </Link>
          )}
        </section>
      </main>
    </div>
  );
}
