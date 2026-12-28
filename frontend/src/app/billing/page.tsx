/**
 * 文件说明：用户订阅套餐页面（新增 Refresh 按钮、居中付款弹窗、完整红框表单验证与统一提示）
 */
'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, Crown, FileCheck2, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiRequest, withMinDelay } from '@/lib/api';
import { formatCurrency, formatDate } from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { LoadingButton } from '@/components/LoadingButton';
import { PasswordInput } from '@/components/PasswordInput';
import { RealisticCreditCard } from '@/components/RealisticCreditCard';
import { Modal } from '@/components/Modal';

interface PlanItem {
  id: string;
  slug: string;
  name: string;
  mappedRole: string;
  isCustomPlan?: boolean;
  tagline: string;
  monthlyPrice: number;
  annualPrice: number;
  aiMonthlyLimit: number;
  isUnlimitedAi: boolean;
  recommended: boolean;
  features: string[];
  allowedPages?: string[];
  allowedPagesCount?: number;
  totalWorkspacePages?: number;
}

interface SavedCard {
  id: string;
  cardholderName: string;
  brand: string;
  cardLast4: string;
  cardMasked: string;
  expiryDate: string;
}

import {
  formatCardNumberInput,
  formatCvvInput,
  formatExpiryInput,
  isExpiryValidAndNotExpired,
  isValidCardFormat,
} from '@/lib/cardValidation';

export default function BillingPlansPage() {
  const { user, canAccessPage, refreshUser } = useAuth();
  const { showSuccess, showError } = useAlert();

  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [subscription, setSubscription] = useState<any>(null);
  const [subscriptions, setSubscriptions] = useState<any[]>([]);
  const [cards, setCards] = useState<SavedCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');

  const [paymentModalPlan, setPaymentModalPlan] = useState<PlanItem | null>(null);
  const [useSavedCardId, setUseSavedCardId] = useState('');
  const [cardholderName, setCardholderName] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [cvv, setCvv] = useState('');
  const [showCardBack, setShowCardBack] = useState(false);
  const [saveCard, setSaveCard] = useState(true);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [togglingRenew, setTogglingRenew] = useState(false);

  // 1. 加载套餐与当前订阅状态
  const loadData = useCallback(
    async (showToast = false) => {
      if (!canAccessPage('billing')) {
        setLoading(false);
        return;
      }
      if (showToast) setRefreshing(true);
      try {
        const [plansRes, billingRes] = await Promise.all([
          apiRequest<{ plans: PlanItem[] }>('/plans?status=Active', { skipAuth: true }),
          apiRequest<any>('/subscriptions/me'),
        ]);
        setPlans(plansRes.plans || []);
        setSubscription(billingRes.subscription || null);
        setSubscriptions(billingRes.subscriptions || []);
        setCards(billingRes.cards || []);
        if (showToast) showSuccess('My Subscription Plans Refreshed', 'Subscription Plan Records Synced With Database.');
      } catch (err: any) {
        showError('Failed To Load Plans', err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [canAccessPage, showError, showSuccess]
  );

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  // 若从 Header / Login / Register 的 Subscription Plans 页面带 ?selectPlan= 跳转，自动打开对应结账弹窗
  useEffect(() => {
    if (typeof window === 'undefined' || plans.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const selectPlanId = params.get('selectPlan');
    const cycleParam = params.get('cycle');
    if (cycleParam === 'annual' || cycleParam === 'monthly') {
      setBillingCycle(cycleParam);
    }
    if (selectPlanId) {
      const matched = plans.find((p) => p.id === selectPlanId);
      if (matched) {
        openPaymentModal(matched);
      }
    }
  }, [plans]);

  const openPaymentModal = (plan: PlanItem) => {
    setPaymentModalPlan(plan);
    setUseSavedCardId('');
    setCardholderName(user?.fullName || '');
    setCardNumber('');
    setExpiryDate('');
    setCvv('');
    setShowCardBack(false);
    setSaveCard(true);
    setTermsAccepted(false);
    setErrors({});
  };

  const modalPrice = paymentModalPlan
    ? billingCycle === 'annual'
      ? paymentModalPlan.annualPrice
      : paymentModalPlan.monthlyPrice
    : 0;
  const isPaidPlan = modalPrice > 0;

  // 2. 结账红框表单验证（真实银行卡格式 + 10年内未过期有效期 + 3-4位CVV，支持开发与生产通用）
  const validatePayment = () => {
    const next: Record<string, string> = {};
    if (isPaidPlan) {
      if (!useSavedCardId) {
        const digits = cardNumber.replace(/\D/g, '');
        if (!cardholderName.trim() || !/^[a-zA-Z\s.'-]{2,80}$/.test(cardholderName.trim())) {
          next.cardholderName = 'Enter A Valid Cardholder Name (Letters Only).';
        }
        if (!isValidCardFormat(digits)) {
          next.cardNumber = 'Card Number Must Be 13 To 19 Digits.';
        }
        if (!isExpiryValidAndNotExpired(expiryDate)) {
          next.expiryDate = 'Enter Valid Expiry (MM/YY, Not Expired, Within 10 Years).';
        }
        if (!/^\d{3,4}$/.test(cvv.trim())) {
          next.cvv = 'Enter Valid 3 Or 4-Digit CVV.';
        }
      }
      if (!termsAccepted) {
        next.termsAccepted = 'You Must Agree To The Payment Conditions.';
      }
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  // 3. 提交订阅支付
  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentModalPlan || submitting || !validatePayment()) return;
    setSubmitting(true);
    try {
      const res = await withMinDelay(
        apiRequest('/subscriptions/checkout', {
          method: 'POST',
          body: {
            planId: paymentModalPlan.id,
            billingCycle,
            savedCardId: useSavedCardId || null,
            cardholderName: cardholderName.trim(),
            cardNumber: cardNumber.replace(/\s+/g, ''),
            expiryDate: expiryDate.trim(),
            cvv: cvv.trim(),
            saveCard: isPaidPlan && !useSavedCardId ? saveCard : false,
            termsAccepted: isPaidPlan ? termsAccepted : true,
          },
        }),
        360
      );
      showSuccess('Subscription Activated', res.message);
      setPaymentModalPlan(null);
      await refreshUser();
      await loadData(false);
    } catch (err: any) {
      showError('Payment Failed', err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleAutoRenew = async (enable: boolean, targetSubId?: string) => {
    const subId = targetSubId || subscription?.id;
    if (!subId || togglingRenew) return;
    setTogglingRenew(true);
    try {
      const res = await withMinDelay(
        apiRequest(`/subscriptions/${subId}/auto-renew`, {
          method: 'PATCH',
          body: { autoRenew: enable },
        }),
        320
      );
      showSuccess('Auto-Subscription Updated', res.message);
      await loadData(false);
    } catch (err: any) {
      showError('Update Failed', err.message);
    } finally {
      setTogglingRenew(false);
    }
  };

  const currentRole = user?.role || 'normal_user';
  const luxuryPlan = plans.find((p) => p.slug === 'luxury');

  return (
    <AppShell
      title="My Subscription Plans"
      subtitle="View Your Subscription Plan Records, Toggle Auto-Renew & Manage Active Billing"
      requiredPageKey="billing"
    >
      {loading ? (
        <div className="ledger-card p-8 text-center text-sm text-[#64748B]">Loading My Subscription Plans...</div>
      ) : (
        <div className="space-y-5">
          {/* 当前套餐概览 + Auto-Renew 开关 + 浏览全部套餐入口 */}
          <div className="ledger-card p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                Your Active Plan
              </div>
              <div className="font-display font-bold text-lg text-[#0F172A]">
                {subscription ? subscription.planName : user?.roleLabel || 'Free Plan'}
              </div>
              <p className="text-xs text-[#64748B]">
                {subscription
                  ? `Cycle: ${subscription.billingCycle} · Expires ${formatDate(
                      subscription.expiresAt
                    )} · Auto-Renew: ${subscription.autoRenew ? 'Enabled' : 'Disabled'}`
                  : 'Currently On Free Plan. Upgrade Anytime To Unlock More AI Credits.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => loadData(true)}
                disabled={refreshing}
                className="btn-secondary text-xs py-2"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
              <Link href="/plans" className="btn-primary text-xs py-2">
                <Crown className="w-3.5 h-3.5" />
                <span>Browse Subscription Plans</span>
              </Link>
              {subscription && subscription.amount > 0 && (
                <LoadingButton
                  type="button"
                  variant="secondary"
                  loading={togglingRenew}
                  onClick={() => handleToggleAutoRenew(!subscription.autoRenew)}
                  className="text-xs"
                >
                  {subscription.autoRenew ? 'Disable Auto-Renew' : 'Enable Auto-Renew'}
                </LoadingButton>
              )}
            </div>
          </div>

          {/* 我的订阅记录列表（带 Auto-Renew 按钮） */}
          <div className="ledger-card overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E5E7EB] flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display font-bold text-sm text-[#0F172A]">
                  My Subscription Plan Records
                </h2>
                <p className="text-xs text-[#64748B]">
                  All your active and historical subscription plan records with instant Auto-Renew control.
                </p>
              </div>
            </div>
            {subscriptions.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#64748B]">
                No subscription plan records yet. Click &quot;Browse Subscription Plans&quot; to choose a plan.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E5E7EB]">
                    <tr>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">No</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Plan Name</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Billing Cycle</th>
                      <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Amount</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Payment Card</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Expires At</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Status</th>
                      <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Auto-Renew</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {subscriptions.map((sub, idx) => (
                      <tr key={sub.id} className="hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/60">
                        <td className="px-4 py-3 font-mono font-semibold text-[#64748B] tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="px-4 py-3 font-bold text-[#0F172A] whitespace-nowrap">
                          {sub.planName}
                        </td>
                        <td className="px-4 py-3 capitalize text-[#334155] whitespace-nowrap">
                          {sub.billingCycle}
                        </td>
                        <td className="px-4 py-3 text-right font-bold tabular-nums text-[#0F172A] whitespace-nowrap">
                          {formatCurrency(sub.amount, 'MYR')}
                        </td>
                        <td className="px-4 py-3 text-[#475569] whitespace-nowrap">
                          {sub.cardLast4 ? `${sub.cardBrand || 'Card'} •••• ${sub.cardLast4}` : '—'}
                        </td>
                        <td className="px-4 py-3 tabular-nums text-[#475569] whitespace-nowrap">
                          {formatDate(sub.expiresAt)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              String(sub.status).toLowerCase() === 'active'
                                ? 'bg-[#ECFDF5] text-[#047857]'
                                : 'bg-[#F1F5F9] text-[#475569]'
                            }`}
                          >
                            {sub.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {String(sub.status).toLowerCase() === 'active' && sub.amount > 0 ? (
                            <LoadingButton
                              type="button"
                              variant={sub.autoRenew ? 'primary' : 'secondary'}
                              loading={togglingRenew}
                              onClick={() => handleToggleAutoRenew(!sub.autoRenew, sub.id)}
                              className="py-1 px-2.5 text-[11px]"
                            >
                              {sub.autoRenew ? 'Auto-Renew: ON' : 'Auto-Renew: OFF'}
                            </LoadingButton>
                          ) : (
                            <span className="text-[11px] text-[#64748B]">
                              {sub.autoRenew ? 'ON' : 'OFF'}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="flex items-center justify-start sm:justify-end">
            <div className="inline-flex rounded-xl border border-[#D5DAE2] bg-white p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`px-3.5 py-1.5 rounded-lg transition ${
                  billingCycle === 'monthly' ? 'bg-[#111827] text-white' : 'text-[#64748B]'
                }`}
              >
                Monthly Billing
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('annual')}
                className={`px-3.5 py-1.5 rounded-lg transition ${
                  billingCycle === 'annual' ? 'bg-[#111827] text-white' : 'text-[#64748B]'
                }`}
              >
                Annual Billing (Save ~17%)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {plans.map((plan) => {
              const price = billingCycle === 'annual' ? plan.annualPrice : plan.monthlyPrice;
              const isCurrent = subscription?.planId
                ? subscription.planId === plan.id
                : (currentRole === 'normal_user' && plan.slug === 'free') ||
                  (currentRole === 'premium_user' && plan.slug === 'premium') ||
                  (currentRole === 'luxury_user' && plan.slug === 'luxury');
              const isRec =
                (currentRole === 'premium_user' && plan.slug === 'luxury') ||
                (currentRole === 'normal_user' && plan.slug === 'premium') ||
                (currentRole !== 'premium_user' && currentRole !== 'normal_user' && plan.recommended);

              return (
                <div
                  key={plan.id}
                  className={`ledger-card ledger-card-hover p-6 flex flex-col justify-between space-y-5 ${
                    isRec ? 'ring-2 ring-[#111827] border-[#111827]' : ''
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-display font-bold text-base text-[#0F172A]">{plan.name}</h3>
                      {isCurrent ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#ECFDF5] text-[#065F46]">
                          Current
                        </span>
                      ) : isRec ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#111827] text-white">
                          Recommended
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs text-[#64748B] leading-relaxed">{plan.tagline}</p>
                    <div>
                      <span className="font-display font-extrabold text-2xl tabular-nums text-[#0F172A]">
                        {formatCurrency(price, 'MYR')}
                      </span>
                      <span className="text-xs text-[#64748B]">
                        {' '}
                        {billingCycle === 'annual' ? '/ Year' : '/ Month'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-[#111827] text-xs font-semibold">
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>
                          {plan.isUnlimitedAi ? 'Unlimited AI Credits' : `${plan.aiMonthlyLimit} AI Scans / Mo`}
                        </span>
                      </div>
                      {plan.allowedPagesCount !== undefined && plan.totalWorkspacePages !== undefined && (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-[#334155] text-xs font-semibold">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>
                            {`${plan.allowedPagesCount} / ${plan.totalWorkspacePages} Workspace Pages`}
                          </span>
                        </div>
                      )}
                    </div>
                    <ul className="space-y-1.5 pt-2 text-xs text-[#475569]">
                      {plan.features.map((f, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <Check className="w-3.5 h-3.5 text-[#111827] shrink-0 mt-0.5" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => openPaymentModal(plan)}
                    className={isRec ? 'btn-primary w-full' : 'btn-secondary w-full'}
                  >
                    {isCurrent ? `Renew ${plan.name}` : `Choose ${plan.name}`}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 居中支付结账弹窗 */}
      <Modal
        open={Boolean(paymentModalPlan)}
        onClose={() => setPaymentModalPlan(null)}
        title={
          paymentModalPlan
            ? `${paymentModalPlan.name} — ${formatCurrency(modalPrice, 'MYR')} (${billingCycle})`
            : ''
        }
        subtitle="Secure Card Checkout"
        maxWidthClass="max-w-2xl"
      >
        {paymentModalPlan && (
          <form onSubmit={handleCheckout} noValidate autoComplete="off" className="space-y-4">
            {isPaidPlan ? (
              <>
                <div className="max-w-sm mx-auto">
                  <RealisticCreditCard
                    cardNumber={
                      useSavedCardId
                        ? cards.find((c) => c.id === useSavedCardId)?.cardMasked
                        : cardNumber
                    }
                    cardholderName={
                      useSavedCardId
                        ? cards.find((c) => c.id === useSavedCardId)?.cardholderName
                        : cardholderName
                    }
                    expiryDate={
                      useSavedCardId
                        ? cards.find((c) => c.id === useSavedCardId)?.expiryDate
                        : expiryDate
                    }
                    cvv={cvv}
                    showBack={showCardBack}
                    variant={paymentModalPlan.slug === 'luxury' ? 'obsidian' : 'graphite'}
                  />
                </div>

                {cards.length > 0 && (
                  <select
                    value={useSavedCardId}
                    onChange={(e) => {
                      setUseSavedCardId(e.target.value);
                      setErrors({});
                    }}
                    className="ledger-input"
                  >
                    <option value="">Enter A New Payment Card</option>
                    {cards.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.brand} {c.cardMasked} (Exp {c.expiryDate})
                      </option>
                    ))}
                  </select>
                )}

                {!useSavedCardId && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#334155] mb-1">
                        Cardholder Name *
                      </label>
                      <input
                        type="text"
                        autoComplete="off"
                        value={cardholderName}
                        onFocus={() => setShowCardBack(false)}
                        onChange={(e) => {
                          setCardholderName(e.target.value);
                          setErrors((p) => ({ ...p, cardholderName: '' }));
                        }}
                        className={`ledger-input ${errors.cardholderName ? 'ledger-input-error' : ''}`}
                      />
                      {errors.cardholderName && (
                        <span className="field-error-text">{errors.cardholderName}</span>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#334155] mb-1">
                        Card Number *
                      </label>
                      <input
                        type="text"
                        autoComplete="off"
                        inputMode="numeric"
                        value={cardNumber}
                        onFocus={() => setShowCardBack(false)}
                        onChange={(e) => {
                          setCardNumber(formatCardNumberInput(e.target.value));
                          setErrors((p) => ({ ...p, cardNumber: '' }));
                        }}
                        placeholder="4242 4242 4242 4242"
                        className={`ledger-input font-mono ${errors.cardNumber ? 'ledger-input-error' : ''}`}
                      />
                      {errors.cardNumber && (
                        <span className="field-error-text">{errors.cardNumber}</span>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#334155] mb-1">
                        Expiry Date (MM/YY) *
                      </label>
                      <input
                        type="text"
                        autoComplete="new-password"
                        inputMode="numeric"
                        value={expiryDate}
                        onFocus={() => setShowCardBack(false)}
                        onChange={(e) => {
                          setExpiryDate(formatExpiryInput(e.target.value));
                          setErrors((p) => ({ ...p, expiryDate: '' }));
                        }}
                        placeholder="09/29"
                        className={`ledger-input font-mono ${errors.expiryDate ? 'ledger-input-error' : ''}`}
                      />
                      {errors.expiryDate && (
                        <span className="field-error-text">{errors.expiryDate}</span>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#334155] mb-1">CVV *</label>
                      <PasswordInput
                        autoComplete="new-password"
                        inputMode="numeric"
                        maxLength={4}
                        value={cvv}
                        onFocus={() => setShowCardBack(true)}
                        onBlur={() => setShowCardBack(false)}
                        onChange={(e) => {
                          setCvv(formatCvvInput(e.target.value));
                          setErrors((p) => ({ ...p, cvv: '' }));
                        }}
                        placeholder="123"
                        error={Boolean(errors.cvv)}
                        className="font-mono"
                      />
                      {errors.cvv && <span className="field-error-text">{errors.cvv}</span>}
                    </div>
                  </div>
                )}

                {!useSavedCardId && (
                  <label className="flex items-start gap-3 p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] cursor-pointer text-xs">
                    <input
                      type="checkbox"
                      checked={saveCard}
                      onChange={(e) => setSaveCard(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-[#111827]"
                    />
                    <span>
                      <strong className="text-[#0F172A]">Save Payment Card For Auto-Subscription</strong>
                      <span className="block text-[#64748B] mt-0.5">
                        Masked Card Details Are Vaulted And Auto-Renewed Each Cycle.
                      </span>
                    </span>
                  </label>
                )}

                <label
                  className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer text-xs ${
                    errors.termsAccepted ? 'bg-[#FEF2F2] border-[#EF4444]' : 'bg-[#F8FAFC] border-[#CBD5E1]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={termsAccepted}
                    onChange={(e) => {
                      setTermsAccepted(e.target.checked);
                      setErrors((p) => ({ ...p, termsAccepted: '' }));
                    }}
                    className="mt-0.5 w-4 h-4 accent-[#111827]"
                  />
                  <span className="text-[#0F172A] font-medium">
                    <ShieldCheck className="w-3.5 h-3.5 inline mr-1" />
                    I Agree To The Payment Conditions &amp; Recurring Auto-Subscription Policy (
                    {formatCurrency(modalPrice, 'MYR')} / {billingCycle}).
                  </span>
                </label>
                {errors.termsAccepted && <span className="field-error-text">{errors.termsAccepted}</span>}
              </>
            ) : (
              <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-xs text-[#334155]">
                No Payment Card Required For Free Plan Activation.
              </div>
            )}

            <div className="flex justify-end gap-2.5 pt-2">
              <button type="button" onClick={() => setPaymentModalPlan(null)} className="btn-secondary">
                Cancel
              </button>
              <LoadingButton type="submit" loading={submitting} loadingText="Processing Payment...">
                <FileCheck2 className="w-4 h-4" />
                <span>
                  {isPaidPlan ? `Pay ${formatCurrency(modalPrice, 'MYR')}` : `Activate ${paymentModalPlan.name}`}
                </span>
              </LoadingButton>
            </div>
          </form>
        )}
      </Modal>
    </AppShell>
  );
}
