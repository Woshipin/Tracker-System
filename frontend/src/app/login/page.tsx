/**
 * 文件说明：现代化登录页面（仅保留 User Name / Email 与 Password 输入框、带密码显示眼睛图标、Remember Me 记住邮箱、8 位密码校验与专业金融工作室视觉设计）
 */
'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  ShieldCheck,
  Sparkles,
  Receipt,
  Users,
  Lock,
  Mail,
  CheckCircle2,
  Bot,
  Activity,
  Crown,
  Check,
  RefreshCw,
} from 'lucide-react';
import { apiRequest, withMinDelay } from '@/lib/api';
import {
  APP_VERSION,
  checkWebVersion,
  isUpdateDismissedFor,
  markUpdateDismissedFor,
  performWebHardRefresh,
  WebVersionStatus,
} from '@/lib/version';
import { Modal } from '@/components/Modal';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { LoadingButton } from '@/components/LoadingButton';
import { PasswordInput } from '@/components/PasswordInput';
import { PreferenceControls } from '@/components/PreferenceControls';
import { BrandLoader } from '@/components/BrandLoader';

const REMEMBER_EMAIL_KEY = 'tracker_remember_email';

export default function LoginPage() {
  const router = useRouter();
  const { user, loading: authLoading, setSessionFromPayload } = useAuth();
  const { showSuccess, showError } = useAlert();

  // 1. 登录表单状态（默认留空；仅当此前勾选 Remember Me 时回填记住的邮箱，绝不预填密码）
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [errors, setErrors] = useState<{ identifier?: string; password?: string }>({});
  const [submitting, setSubmitting] = useState(false);
  const [versionInfo, setVersionInfo] = useState<WebVersionStatus>({
    currentVersion: APP_VERSION,
    latestVersion: APP_VERSION,
    hasUpdate: false,
    releaseNotes: '',
    updatedAt: '',
  });
  const [showUpdateAlert, setShowUpdateAlert] = useState(false);
  const [checkingVersion, setCheckingVersion] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem(REMEMBER_EMAIL_KEY);
      if (saved) {
        setIdentifier(saved);
        setRememberMe(true);
      }
    }
    // 登录页启动时自动检查 Web 版本，若发现旧版本则弹出更新提示（支持立刻刷新或稍后去 Version 处更新）
    checkWebVersion().then((info) => {
      setVersionInfo(info);
      if (info.hasUpdate && !isUpdateDismissedFor(info.latestVersion)) {
        setShowUpdateAlert(true);
      }
    });
  }, []);

  const handleVersionAction = async () => {
    if (versionInfo.hasUpdate) {
      await performWebHardRefresh(versionInfo.latestVersion);
      return;
    }
    if (checkingVersion) return;
    setCheckingVersion(true);
    try {
      const info = await checkWebVersion();
      setVersionInfo(info);
      if (info.hasUpdate) {
        setShowUpdateAlert(true);
      } else {
        showSuccess('Up To Date', `You are running the latest Version ${info.currentVersion}.`);
      }
    } finally {
      setCheckingVersion(false);
    }
  };

  // 2. 表单验证（红框 + 红色错误提示，密码至少 8 位）
  const validate = () => {
    const next: { identifier?: string; password?: string } = {};
    if (!identifier.trim()) {
      next.identifier = 'User Name Or Email Is Required.';
    }
    if (!password) {
      next.password = 'Password Is Required.';
    } else if (password.length < 8) {
      next.password = 'Password Must Be At Least 8 Characters.';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  // 3. 提交登录并处理 Remember Me 记忆逻辑
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !validate()) return;

    setSubmitting(true);
    try {
      const cleanId = identifier.trim();
      const res = await withMinDelay(
        apiRequest('/auth/login', {
          method: 'POST',
          body: { identifier: cleanId, email: cleanId, password },
          skipAuth: true,
        }),
        360
      );

      // 根据勾选状态保存或清除 Remember Me 邮箱记录
      if (typeof window !== 'undefined') {
        if (rememberMe) {
          localStorage.setItem(REMEMBER_EMAIL_KEY, res.user?.email || cleanId);
        } else {
          localStorage.removeItem(REMEMBER_EMAIL_KEY);
        }
      }

      setSessionFromPayload(res);
      showSuccess('Signed In Successfully', `Welcome Back, ${res.user.fullName}.`);
      router.push('/dashboard');
    } catch (err: any) {
      showError('Sign In Failed', err.message || 'Please Check Your User Name / Email And Password.');
      setSubmitting(false);
    }
  };

  if (authLoading || user) {
    return <BrandLoader label="Redirecting To Workspace..." />;
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#F7F8FA]">
      {/* 4. 左侧现代化金融品牌设计画布 */}
      <div className="hidden lg:flex lg:w-[48%] xl:w-[50%] relative overflow-hidden p-10 xl:p-14 flex-col justify-between border-r border-[#E2E8F0] bg-gradient-to-br from-[#FFFFFF] via-[#F7F9FC] to-[#E8EDF4]">
        {/* 精致背景网格与银灰光晕纹理 */}
        <div
          className="pointer-events-none absolute inset-0 opacity-45"
          style={{
            backgroundImage:
              'radial-gradient(circle at 1px 1px, rgba(148, 163, 184, 0.28) 1px, transparent 0)',
            backgroundSize: '24px 24px',
          }}
        />
        <div className="pointer-events-none absolute -top-28 -right-24 w-96 h-96 rounded-full bg-gradient-to-br from-[#CBD5E1]/40 via-[#E2E8F0]/25 to-transparent blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-24 w-96 h-96 rounded-full bg-gradient-to-tr from-[#0F172A]/10 via-[#94A3B8]/20 to-transparent blur-3xl" />

        {/* 顶部品牌标志 */}
        <div className="relative z-10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#0F172A] via-[#27272A] to-[#52525B] text-white font-display font-bold text-sm flex items-center justify-center shadow-lg shadow-slate-900/15 ring-1 ring-white/20">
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

          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold bg-white/90 border border-[#E2E8F0] text-[#334155] shadow-2xs">
            <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />
            <span>Enterprise UUID Ready</span>
          </span>
        </div>

        {/* 中部核心标语与高质感 Bento 特性展示 */}
        <div className="relative z-10 space-y-7 max-w-xl my-8">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white/95 border border-[#D8E0EA] text-[#1E293B] shadow-xs">
              <Sparkles className="w-3.5 h-3.5 text-[#0F172A]" />
              <span>AI Assistant With Verified RBAC Function Calling</span>
            </div>
            <h1 className="font-display font-extrabold text-4xl xl:text-[42px] leading-[1.12] text-[#0F172A] tracking-tight">
              Financial Clarity Engineered For Precision &amp; Speed.
            </h1>
            <p className="text-sm text-[#475569] leading-relaxed max-w-lg">
              Manage itemized expenses and multi-product sales income, automate receipt OCR into PostgreSQL, split whole bills or individual line items with friends, and operate your ledger through a guarded AI co-pilot.
            </p>
          </div>

          {/* 精致微缩架构卡片组 */}
          <div className="grid grid-cols-2 gap-3.5">
            <div className="rounded-2xl bg-white/90 backdrop-blur-sm border border-[#E2E8F0] p-4 shadow-xs space-y-2">
              <div className="w-8 h-8 rounded-xl bg-[#0F172A] text-white flex items-center justify-center">
                <Receipt className="w-4 h-4" />
              </div>
              <div className="text-sm font-bold text-[#0F172A]">Line-Item OCR Ledger</div>
              <div className="text-xs text-[#64748B] leading-relaxed">
                Structured subtotal, tax, and line items stored cleanly in PostgreSQL.
              </div>
            </div>

            <div className="rounded-2xl bg-white/90 backdrop-blur-sm border border-[#E2E8F0] p-4 shadow-xs space-y-2">
              <div className="w-8 h-8 rounded-xl bg-[#1E293B] text-white flex items-center justify-center">
                <Users className="w-4 h-4" />
              </div>
              <div className="text-sm font-bold text-[#0F172A]">Smart Friend Splits</div>
              <div className="text-xs text-[#64748B] leading-relaxed">
                Split whole receipts or specific items with instant alerts &amp; 7-day overdue flags.
              </div>
            </div>

            <div className="rounded-2xl bg-white/90 backdrop-blur-sm border border-[#E2E8F0] p-4 shadow-xs space-y-2">
              <div className="w-8 h-8 rounded-xl bg-[#334155] text-white flex items-center justify-center">
                <Bot className="w-4 h-4" />
              </div>
              <div className="text-sm font-bold text-[#0F172A]">Tuned AI Co-Pilot</div>
              <div className="text-xs text-[#64748B] leading-relaxed">
                Executes verified ledger actions under strict role-based permissions.
              </div>
            </div>

            <div className="rounded-2xl bg-white/90 backdrop-blur-sm border border-[#E2E8F0] p-4 shadow-xs space-y-2">
              <div className="w-8 h-8 rounded-xl bg-[#475569] text-white flex items-center justify-center">
                <Activity className="w-4 h-4" />
              </div>
              <div className="text-sm font-bold text-[#0F172A]">Full Audit &amp; Scale</div>
              <div className="text-xs text-[#64748B] leading-relaxed">
                Indexed for 1M+ records with complete Super Admin audit traceability.
              </div>
            </div>
          </div>
        </div>

        {/* 底部安全认证条 */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#E2E8F0]/90 text-xs text-[#64748B]">
          <span>© 2026 Tracker System App</span>
          <div className="flex items-center gap-4 font-medium text-[#334155]">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#0F172A]" />
              <span>JWT + Refresh</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-[#0F172A]" />
              <span>1h Idle Protection</span>
            </span>
          </div>
        </div>
      </div>

      {/* 5. 右侧现代化极简登录表单卡片 */}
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
          {/* 移动端顶部品牌标识 */}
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
                <Lock className="w-3 h-3" />
                <span>Secure Workspace Access</span>
              </div>
              <h2 className="font-display font-extrabold text-2xl sm:text-[26px] text-[#0F172A] tracking-tight pt-1">
                Welcome Back
              </h2>
              <p className="text-xs sm:text-sm text-[#64748B] leading-relaxed">
                Sign in with your User Name or Email to access your live financial studio.
              </p>
            </div>

            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                  User Name / Email *
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#64748B]" />
                  <input
                    type="text"
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => {
                      setIdentifier(e.target.value);
                      if (errors.identifier) setErrors((p) => ({ ...p, identifier: undefined }));
                    }}
                    placeholder="Enter User Name Or Email"
                    className={`ledger-input pl-9 ${errors.identifier ? 'ledger-input-error' : ''}`}
                  />
                </div>
                {errors.identifier && <span className="field-error-text">{errors.identifier}</span>}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                  Password *
                </label>
                <PasswordInput
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errors.password) setErrors((p) => ({ ...p, password: undefined }));
                  }}
                  placeholder="Enter Your Password (Min 8 Characters)"
                  error={Boolean(errors.password)}
                  leftIcon={<Lock className="w-4 h-4" />}
                />
                {errors.password && <span className="field-error-text">{errors.password}</span>}
              </div>

              {/* Remember Me（带清晰边框勾选框）与 Forgot Password? 同行显示 */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setRememberMe(checked);
                      if (!checked && typeof window !== 'undefined') {
                        localStorage.removeItem(REMEMBER_EMAIL_KEY);
                      }
                    }}
                    className="sr-only"
                  />
                  <span
                    className={`w-4 h-4 rounded border-2 flex items-center justify-center transition ${
                      rememberMe
                        ? 'bg-[#0F172A] border-[#0F172A] text-white dark:bg-[#1E293B] dark:border-[#E2E8F0] dark:text-white'
                        : 'bg-white border-[#64748B] dark:bg-[#1E293B] dark:border-[#CBD5E1]'
                    }`}
                  >
                    {rememberMe && <Check className="w-3 h-3 stroke-[3]" />}
                  </span>
                  <span className="text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                    Remember Me (Save Email)
                  </span>
                </label>
                <Link
                  href="/reset-password"
                  className="text-xs font-semibold text-[#475569] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-white transition"
                >
                  Forgot Password?
                </Link>
              </div>

              <LoadingButton
                type="submit"
                loading={submitting}
                loadingText="Signing In..."
                className="w-full py-2.5 text-sm rounded-xl"
              >
                <span>Sign In</span>
                <ArrowRight className="w-4 h-4" />
              </LoadingButton>
            </form>

            <div className="pt-4 border-t border-[#F1F5F9] text-center text-xs text-[#64748B]">
              New To Tracker System App?{' '}
              <Link href="/register" className="font-bold text-[#0F172A] hover:opacity-80 transition">
                Create Account
              </Link>
            </div>

            {/* Version 1.0.1 分区与手动更新图标按钮 */}
            <div className="pt-3 border-t border-[#F1F5F9] dark:border-[#1E293B] flex items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-2 text-[#64748B]">
                <span className="font-mono font-semibold text-[#334155] dark:text-[#CBD5E1]">
                  Version {versionInfo.currentVersion}
                </span>
                {versionInfo.hasUpdate && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FEF3C7] text-[#B45309] dark:bg-amber-950/60 dark:text-amber-300">
                    v{versionInfo.latestVersion} Ready
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={handleVersionAction}
                disabled={checkingVersion}
                title={
                  versionInfo.hasUpdate
                    ? `Update to Version ${versionInfo.latestVersion}`
                    : 'Check for updates'
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition ${
                  versionInfo.hasUpdate
                    ? 'bg-[#0F172A] text-white border-[#0F172A] dark:bg-emerald-600 dark:border-emerald-500 hover:opacity-90'
                    : 'bg-[#F8FAFC] dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1] border-[#E2E8F0] dark:border-[#334155] hover:text-[#0F172A]'
                }`}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingVersion ? 'animate-spin' : ''}`} />
                <span>{versionInfo.hasUpdate ? 'Update' : 'Check'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 检测到旧版本时的更新提示弹窗（支持立即刷新更新，或稍后前往 Version 区更新） */}
      <Modal
        open={showUpdateAlert}
        onClose={() => {
          markUpdateDismissedFor(versionInfo.latestVersion);
          setShowUpdateAlert(false);
        }}
        title="New Version Available"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4 text-xs">
          <div className="p-3.5 rounded-xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-500/30 space-y-1.5">
            <div className="font-bold text-sm text-[#0F172A] dark:text-[#F8FAFC]">
              Version {versionInfo.latestVersion} is now available
            </div>
            <p className="text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
              You are currently using older <strong>Version {versionInfo.currentVersion}</strong>. Refresh now to load the latest version, or update anytime later from the Version section.
            </p>
            {versionInfo.releaseNotes && (
              <p className="text-[11px] text-[#64748B] pt-1">{versionInfo.releaseNotes}</p>
            )}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                markUpdateDismissedFor(versionInfo.latestVersion);
                setShowUpdateAlert(false);
              }}
              className="btn-secondary text-xs py-2 px-3.5"
            >
              Later
            </button>
            <button
              type="button"
              onClick={() => performWebHardRefresh(versionInfo.latestVersion)}
              className="btn-primary text-xs py-2 px-4"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Update Now (Refresh)</span>
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
