/**
 * 文件说明：重置密码页面（支持 Email 验证码申请、密码眼睛切换图标与至少 8 位强密码校验）
 */
'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { KeyRound, ArrowLeft, Mail, Lock } from 'lucide-react';
import { apiRequest, withMinDelay } from '@/lib/api';
import { useAlert } from '@/components/AlertProvider';
import { LoadingButton } from '@/components/LoadingButton';
import { PasswordInput } from '@/components/PasswordInput';
import { PreferenceControls } from '@/components/PreferenceControls';
import { useAuth } from '@/components/AuthProvider';
import { BrandLoader } from '@/components/BrandLoader';

export default function ResetPasswordPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { showSuccess, showError } = useAlert();

  const [step, setStep] = useState<1 | 2>(1);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [devCodeHint, setDevCodeHint] = useState('');
  const [emailSentReal, setEmailSentReal] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  // 1. 请求 6 位重置验证码
  const handleRequestCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErrors({ email: 'Please Enter A Valid Registered Email.' });
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      const res = await withMinDelay(
        apiRequest('/auth/forgot-password', {
          method: 'POST',
          body: { email: email.trim() },
          skipAuth: true,
        }),
        360
      );
      if (res.devVerificationCode) {
        setDevCodeHint(res.devVerificationCode);
        setCode(res.devVerificationCode);
      } else {
        setDevCodeHint('');
        setCode('');
      }
      setEmailSentReal(Boolean(res.emailSent));
      setStep(2);
      showSuccess(
        'Verification Code Sent',
        res.emailSent
          ? `A 6-Digit Verification Code has been sent to ${email.trim()}. Please check your Gmail inbox.`
          : res.message || 'Check Your Email Or Local Code Below.'
      );
    } catch (err: any) {
      showError('Reset Request Failed', err.message || 'Could Not Send Verification Code.');
    } finally {
      setSubmitting(false);
    }
  };

  // 2. 验证 6 位码并提交 8 位以上强密码
  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const next: Record<string, string> = {};
    if (!code.trim() || code.trim().length < 6) {
      next.code = 'Please Enter The 6-Digit Verification Code.';
    }
    if (!newPassword || newPassword.length < 8) {
      next.newPassword = 'New Password Must Be At Least 8 Characters.';
    } else if (!/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) || !/[0-9]/.test(newPassword) || !/[^A-Za-z0-9]/.test(newPassword)) {
      next.newPassword = 'Password Must Include Uppercase, Lowercase, Number, And Symbol.';
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSubmitting(true);
    try {
      const res = await withMinDelay(
        apiRequest('/auth/reset-password', {
          method: 'POST',
          body: { email: email.trim(), code: code.trim(), newPassword },
          skipAuth: true,
        }),
        380
      );
      showSuccess('Password Reset Complete', res.message);
      router.push('/login');
    } catch (err: any) {
      showError('Password Reset Failed', err.message || 'Invalid Or Expired Verification Code.');
      setSubmitting(false);
    }
  };

  if (authLoading || user) {
    return <BrandLoader label="Redirecting To Workspace..." />;
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-5 sm:p-8 bg-[#F7F8FA] relative">
      <div className="absolute top-4 right-4 sm:top-6 sm:right-6 z-20">
        <PreferenceControls compact />
      </div>
      <div className="w-full max-w-[440px] space-y-6">
        <div className="flex items-center justify-center gap-2.5">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#0F172A] to-[#3F3F46] text-white font-display font-bold text-sm flex items-center justify-center shadow-md">
            TS
          </div>
          <span className="font-display font-bold text-lg text-[#0F172A]">Tracker System App</span>
        </div>

        <div className="rounded-2xl bg-white border border-[#E2E8F0] shadow-[0_18px_48px_-20px_rgba(15,23,42,0.16)] p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-b from-white to-[#F1F5F9] border border-[#E2E8F0] text-[#0F172A] flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display font-bold text-xl text-[#0F172A]">Reset Password</h1>
              <p className="text-xs text-[#64748B]">
                {step === 1
                  ? 'Request A 6-Digit Verification Code For Your Account.'
                  : 'Enter The Verification Code And Your New Strong Password.'}
              </p>
            </div>
          </div>

          {step === 1 ? (
            <form onSubmit={handleRequestCode} noValidate className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                  Email *
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#64748B]" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setErrors({});
                    }}
                    placeholder="Enter Your Registered Email"
                    className={`ledger-input pl-9 ${errors.email ? 'ledger-input-error' : ''}`}
                  />
                </div>
                {errors.email && <span className="field-error-text">{errors.email}</span>}
              </div>
              <LoadingButton
                type="submit"
                loading={submitting}
                loadingText="Generating Code..."
                className="w-full py-2.5 rounded-xl"
              >
                Send Verification Code
              </LoadingButton>
            </form>
          ) : (
            <form key="step-2-reset-form" onSubmit={handleResetPassword} autoComplete="off" noValidate className="space-y-4">
              {emailSentReal && (
                <div className="p-3 rounded-xl bg-[#ECFDF5] dark:bg-emerald-950/35 border border-[#A7F3D0] dark:border-emerald-500/40 text-xs text-[#065F46] dark:text-emerald-300">
                  Verification code sent to <strong>{email}</strong>. Please check your Gmail inbox (or Spam folder).
                </div>
              )}
              {devCodeHint && (
                <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#CBD5E1] text-xs text-[#0F172A]">
                  Local Dev Code (SMTP not configured):{' '}
                  <strong className="font-mono text-sm tracking-wider">{devCodeHint}</strong>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                  6-Digit Verification Code *
                </label>
                <input
                  key="otp-code-input"
                  name="otpVerificationCode"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                    setErrors((p) => ({ ...p, code: '' }));
                  }}
                  placeholder="Enter 6-Digit Code From Gmail"
                  className={`ledger-input font-mono tabular-nums tracking-widest ${
                    errors.code ? 'ledger-input-error' : ''
                  }`}
                />
                {errors.code && <span className="field-error-text">{errors.code}</span>}
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                  New Password *
                </label>
                <PasswordInput
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    setErrors((p) => ({ ...p, newPassword: '' }));
                  }}
                  placeholder="Min 8 Chars (Upper, Lower, Number, Symbol)"
                  error={Boolean(errors.newPassword)}
                  leftIcon={<Lock className="w-4 h-4" />}
                />
                {errors.newPassword && (
                  <span className="field-error-text">{errors.newPassword}</span>
                )}
              </div>
              <LoadingButton
                type="submit"
                loading={submitting}
                loadingText="Updating Password..."
                className="w-full py-2.5 rounded-xl"
              >
                Confirm Password Reset
              </LoadingButton>
            </form>
          )}

          <Link
            href="/login"
            className="flex items-center justify-center gap-1.5 text-xs font-semibold text-[#64748B] hover:text-[#0F172A]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back To Sign In
          </Link>
        </div>
      </div>
    </div>
  );
}
