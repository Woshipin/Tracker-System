/**
 * 文件说明：现代化注册页面（仅保留 User Name、Email、Password 三个字段、密码眼睛切换图标、实时 8 位强密码校验提示与高端极简双栏设计）
 */
'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Check,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  User,
  Wallet,
  CreditCard,
  Bell,
  Crown,
} from 'lucide-react';
import { apiRequest, withMinDelay } from '@/lib/api';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { LoadingButton } from '@/components/LoadingButton';
import { PasswordInput } from '@/components/PasswordInput';
import { PreferenceControls } from '@/components/PreferenceControls';
import { BrandLoader } from '@/components/BrandLoader';

export default function RegisterPage() {
  const router = useRouter();
  const { user, loading: authLoading, setSessionFromPayload } = useAuth();
  const { showSuccess, showError } = useAlert();

  // 1. 注册表单状态（按要求仅包含 User Name、Email、Password）
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  // 2. 密码实时强度检查项（至少 8 位 + 大小写 + 数字 + 特殊符号）
  const passwordChecks = useMemo(
    () => [
      { key: 'len', label: '8+ Chars', ok: password.length >= 8 },
      { key: 'upper', label: 'Uppercase', ok: /[A-Z]/.test(password) },
      { key: 'lower', label: 'Lowercase', ok: /[a-z]/.test(password) },
      { key: 'num', label: 'Number', ok: /[0-9]/.test(password) },
      { key: 'sym', label: 'Symbol', ok: /[^A-Za-z0-9]/.test(password) },
    ],
    [password]
  );

  // 3. 提交前红框表单验证
  const validate = () => {
    const next: Record<string, string> = {};
    const cleanUser = username.trim().replace(/^@/, '');
    if (!cleanUser) {
      next.username = 'User Name Is Required.';
    } else if (!/^[a-zA-Z0-9_]{3,24}$/.test(cleanUser)) {
      next.username = 'User Name Must Be 3–24 Letters, Numbers, Or Underscores.';
    }

    if (!email.trim()) {
      next.email = 'Email Is Required.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      next.email = 'Please Enter A Valid Email.';
    }

    if (!password) {
      next.password = 'Password Is Required.';
    } else if (password.length < 8) {
      next.password = 'Password Must Be At Least 8 Characters.';
    } else if (!/[A-Z]/.test(password)) {
      next.password = 'Password Must Include At Least 1 Uppercase Letter.';
    } else if (!/[a-z]/.test(password)) {
      next.password = 'Password Must Include At Least 1 Lowercase Letter.';
    } else if (!/[0-9]/.test(password)) {
      next.password = 'Password Must Include At Least 1 Number.';
    } else if (!/[^A-Za-z0-9]/.test(password)) {
      next.password = 'Password Must Include At Least 1 Special Character (e.g. @, #, !).';
    }

    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const clearErr = (k: string) => {
    if (errors[k]) setErrors((p) => ({ ...p, [k]: '' }));
  };

  // 4. 提交注册至后端 PostgreSQL
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !validate()) return;

    setSubmitting(true);
    try {
      const cleanUser = username.trim().replace(/^@/, '');
      const res = await withMinDelay(
        apiRequest('/auth/register', {
          method: 'POST',
          body: {
            username: cleanUser,
            fullName: cleanUser,
            email: email.trim(),
            password,
          },
          skipAuth: true,
        }),
        400
      );
      setSessionFromPayload(res);
      showSuccess('Account Created', 'Welcome To Tracker System App! Your Workspace Is Ready.');
      router.push('/dashboard');
    } catch (err: any) {
      showError('Registration Failed', err.message || 'Unable To Create Account.');
      setSubmitting(false);
    }
  };

  if (authLoading || user) {
    return <BrandLoader label="Redirecting To Workspace..." />;
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#F7F8FA]">
      {/* 5. 左侧现代化品牌设计画布 */}
      <div className="hidden lg:flex lg:w-[48%] xl:w-[50%] relative overflow-hidden p-10 xl:p-14 flex-col justify-between border-r border-[#E2E8F0] bg-gradient-to-br from-[#FFFFFF] via-[#F7F9FC] to-[#E8EDF4]">
        <div
          className="pointer-events-none absolute inset-0 opacity-45"
          style={{
            backgroundImage:
              'radial-gradient(circle at 1px 1px, rgba(148, 163, 184, 0.28) 1px, transparent 0)',
            backgroundSize: '24px 24px',
          }}
        />
        <div className="pointer-events-none absolute -top-24 -left-24 w-96 h-96 rounded-full bg-gradient-to-br from-[#CBD5E1]/40 via-[#E2E8F0]/20 to-transparent blur-3xl" />
        <div className="pointer-events-none absolute -bottom-28 -right-20 w-96 h-96 rounded-full bg-gradient-to-tl from-[#0F172A]/10 via-[#94A3B8]/20 to-transparent blur-3xl" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#0F172A] via-[#27272A] to-[#52525B] text-white font-display font-bold text-sm flex items-center justify-center shadow-lg shadow-slate-900/15">
            TS
          </div>
          <div>
            <div className="font-display font-bold text-lg text-[#0F172A] tracking-tight">
              Tracker System App
            </div>
            <div className="text-xs font-medium text-[#64748B]">
              Financial Control &amp; AI Ledger Studio
            </div>
          </div>
        </div>

        <div className="relative z-10 space-y-6 max-w-xl my-8">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white/95 border border-[#D8E0EA] text-[#1E293B] shadow-xs">
            <Sparkles className="w-3.5 h-3.5 text-[#0F172A]" />
            <span>Start Free In Seconds · Upgrade Anytime</span>
          </div>

          <h1 className="font-display font-extrabold text-4xl xl:text-[42px] leading-[1.12] text-[#0F172A] tracking-tight">
            Build Your Personal &amp; Business Ledger With Confidence.
          </h1>
          <p className="text-sm text-[#475569] leading-relaxed max-w-lg">
            Every account gets live PostgreSQL cash-flow analytics, itemized expense and income records, smart friend split alerts, saved payment card management, and an AI financial assistant.
          </p>

          <div className="space-y-3 pt-1">
            {[
              {
                icon: Wallet,
                title: 'Unified Income & Expense Line Items',
                desc: 'Track original prices, taxes, quantities, payment methods, and AI-scanned receipts.',
              },
              {
                icon: Bell,
                title: 'Real-Time Split & 7-Day Overdue Alerts',
                desc: 'Know immediately when friends pay or when shared tabs pass one week unpaid.',
              },
              {
                icon: CreditCard,
                title: 'Full Payment Card & Subscription Control',
                desc: 'Add, view, update, and remove cards safely without storing raw card numbers.',
              },
            ].map((item) => {
              const Icon = item.icon;
              if (authLoading || user) {
    return <BrandLoader label="Redirecting To Workspace..." />;
  }

  return (
                <div
                  key={item.title}
                  className="flex items-start gap-3.5 p-3.5 rounded-2xl bg-white/85 border border-[#E2E8F0] shadow-2xs"
                >
                  <div className="w-9 h-9 rounded-xl bg-[#0F172A] text-white flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-[#0F172A]">{item.title}</div>
                    <div className="text-[11px] text-[#64748B] mt-0.5 leading-relaxed">{item.desc}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between pt-4 border-t border-[#E2E8F0]/90 text-xs text-[#64748B]">
          <span>© 2026 Tracker System App</span>
          <span className="inline-flex items-center gap-1.5 font-medium text-[#334155]">
            <ShieldCheck className="w-4 h-4 text-[#0F172A]" />
            <span>Bcrypt + UUID + RBAC Protected</span>
          </span>
        </div>
      </div>

      {/* 6. 右侧注册表单卡片 */}
      <div className="flex-1 flex items-center justify-center p-5 sm:p-8 lg:p-12 relative">
        <div className="absolute top-4 right-4 sm:top-6 sm:right-6 z-20 flex items-center gap-2">
          <Link
            href="/plans"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-white/95 dark:bg-[#1E293B] text-[#0F172A] dark:text-[#F8FAFC] border border-[#E2E8F0] dark:border-[#334155] hover:border-[#94A3B8] transition shadow-2xs"
          >
            <Crown className="w-3.5 h-3.5 text-[#D97706] dark:text-[#FBBF24]" />
            <span>Subscription Plans</span>
          </Link>
          <PreferenceControls compact />
        </div>
        <div className="w-full max-w-[440px] space-y-6 pt-8 sm:pt-0">
          <div className="flex lg:hidden items-center justify-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#0F172A] to-[#3F3F46] text-white font-display font-bold text-sm flex items-center justify-center shadow-md">
              TS
            </div>
            <div>
              <div className="font-display font-bold text-base text-[#0F172A] leading-tight">
                Tracker System App
              </div>
              <div className="text-[11px] text-[#64748B]">Financial Control Studio</div>
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-[#E2E8F0] shadow-[0_18px_48px_-20px_rgba(15,23,42,0.16),0_0_0_1px_rgba(226,232,240,0.6)] p-6 sm:p-8 space-y-6">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F1F5F9] text-[#334155] text-[11px] font-semibold">
                <Sparkles className="w-3 h-3" />
                <span>Free Plan Included</span>
              </div>
              <h1 className="font-display font-extrabold text-2xl sm:text-[26px] text-[#0F172A] tracking-tight pt-1">
                Create Account
              </h1>
              <p className="text-xs sm:text-sm text-[#64748B] leading-relaxed">
                Enter your User Name, Email, and a strong password to get started.
              </p>
            </div>

            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                  User Name *
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#64748B]" />
                  <input
                    type="text"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      clearErr('username');
                    }}
                    placeholder="e.g. pin1"
                    className={`ledger-input pl-9 ${errors.username ? 'ledger-input-error' : ''}`}
                  />
                </div>
                {errors.username && <span className="field-error-text">{errors.username}</span>}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                  Email *
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#64748B]" />
                  <input
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      clearErr('email');
                    }}
                    placeholder="you@trackersystem.app"
                    className={`ledger-input pl-9 ${errors.email ? 'ledger-input-error' : ''}`}
                  />
                </div>
                {errors.email && <span className="field-error-text">{errors.email}</span>}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                  Password *
                </label>
                <PasswordInput
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    clearErr('password');
                  }}
                  placeholder="Min 8 Chars (Upper, Lower, Number, Symbol)"
                  error={Boolean(errors.password)}
                  leftIcon={<Lock className="w-4 h-4" />}
                />
                {errors.password && <span className="field-error-text">{errors.password}</span>}

                {/* 密码规则实时状态标签 */}
                <div className="flex flex-wrap gap-1.5 mt-2.5">
                  {passwordChecks.map((rule) => (
                    <span
                      key={rule.key}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border transition ${
                        rule.ok
                          ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                          : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#64748B]'
                      }`}
                    >
                      <Check className={`w-2.5 h-2.5 ${rule.ok ? 'opacity-100' : 'opacity-35'}`} />
                      <span>{rule.label}</span>
                    </span>
                  ))}
                </div>
              </div>

              <LoadingButton
                type="submit"
                loading={submitting}
                loadingText="Creating Account..."
                className="w-full py-2.5 text-sm rounded-xl"
              >
                <span>Create Account</span>
                <ArrowRight className="w-4 h-4" />
              </LoadingButton>
            </form>

            <div className="pt-4 border-t border-[#F1F5F9] text-center text-xs text-[#64748B]">
              Already Have An Account?{' '}
              <Link href="/login" className="font-bold text-[#0F172A] hover:opacity-80 transition">
                Sign In
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
