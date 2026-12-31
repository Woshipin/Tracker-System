/**
 * 文件说明：角色与权限控制中心（全折叠 Dropdown 布局：1. 套餐页面/功能/AI额度设置 2. 系统角色矩阵 3. 单账号AI使用次数覆盖；Super Admin 恒定全权，全面适配桌面/平板/手机及明暗主题）
 */
'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  Cpu,
  Layers,
  Lock,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiRequest } from '@/lib/api';
import { formatCurrency, formatLabel } from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';

interface WorkspacePageDef {
  pageKey: string;
  pageLabel: string;
}

interface SystemFunctionDef {
  functionKey: string;
  functionLabel: string;
}

interface AccountQuotaItem {
  id: string;
  fullName: string;
  email: string;
  role: string;
  status: string;
  planName: string;
  usedThisMonth: number;
  planAiLimit: number;
  aiQuotaOverride: number | null;
  effectiveLimit: number;
}

export default function AdminRolesPage() {
  const { user, canAccessPage, refreshUser } = useAuth();
  const { showSuccess, showError } = useAlert();

  // 1. 数据状态
  const [matrix, setMatrix] = useState<any>(null);
  const [plans, setPlans] = useState<any[]>([]);
  const [workspacePages, setWorkspacePages] = useState<WorkspacePageDef[]>([]);
  const [systemFunctions, setSystemFunctions] = useState<SystemFunctionDef[]>([]);
  const [accounts, setAccounts] = useState<AccountQuotaItem[]>([]);
  const [billingMonth, setBillingMonth] = useState('');

  // 2. 折叠 Dropdown 开关状态（支持全模块展开/收起 + 每个套餐独立展开/收起）
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    plans: true,
    roles: false,
    accounts: false,
  });
  const [openPlanIds, setOpenPlanIds] = useState<Record<string, boolean>>({});

  // 3. 搜索与输入编辑状态
  const [planSearch, setPlanSearch] = useState('');
  const [accountSearch, setAccountSearch] = useState('');
  const [planQuotaDrafts, setPlanQuotaDrafts] = useState<Record<string, { limit: string; unlimited: boolean }>>({});
  const [accountQuotaDrafts, setAccountQuotaDrafts] = useState<Record<string, string>>({});

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatingKey, setUpdatingKey] = useState<string | null>(null);

  const isSuperAdmin = user?.role === 'superadmin';
  const canEditPlans = user?.role === 'superadmin' || user?.role === 'admin';

  // 4. 加载 Role Matrix、Plans (Pages + Functions + AI Quota) 与 Account AI Quotas
  const loadData = useCallback(
    async (showToast = false) => {
      if (!canAccessPage('admin_roles')) {
        setLoading(false);
        return;
      }
      if (showToast) setRefreshing(true);
      try {
        const [matrixRes, plansRes, accRes] = await Promise.all([
          apiRequest('/roles/matrix'),
          apiRequest('/plans'),
          apiRequest('/users/ai-quotas').catch(() => ({ accounts: [], billingMonth: '' })),
        ]);
        setMatrix(matrixRes);
        const loadedPlans = plansRes.plans || [];
        setPlans(loadedPlans);
        setWorkspacePages(plansRes.workspacePages || []);
        setSystemFunctions(plansRes.systemFunctions || []);

        const nextPlanDrafts: Record<string, { limit: string; unlimited: boolean }> = {};
        loadedPlans.forEach((p: any) => {
          nextPlanDrafts[p.id] = {
            limit: p.isUnlimitedAi ? '100' : String(p.aiMonthlyLimit ?? 5),
            unlimited: Boolean(p.isUnlimitedAi),
          };
        });
        setPlanQuotaDrafts(nextPlanDrafts);
        setOpenPlanIds((prev) => {
          if (Object.keys(prev).length > 0 || loadedPlans.length === 0) return prev;
          return { [loadedPlans[0].id]: true };
        });

        const accList: AccountQuotaItem[] = accRes.accounts || [];
        setAccounts(accList);
        setBillingMonth(accRes.billingMonth || '');
        const nextAccDrafts: Record<string, string> = {};
        accList.forEach((a) => {
          nextAccDrafts[a.id] = a.aiQuotaOverride === null ? '' : String(a.aiQuotaOverride);
        });
        setAccountQuotaDrafts(nextAccDrafts);

        if (showToast) showSuccess('Settings Refreshed', 'Roles, Plan Functions & AI Quotas Synced.');
      } catch (err: any) {
        if (err.status !== 403) showError('Failed To Load Role & Access Settings', err.message);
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

  // 5. 切换系统角色页面权限（Super Admin 恒定全权；Admin 在拥有 admin_roles 权限时可调整除 Super Admin 与 System Audit Logs 外的权限）
  const handleToggleRole = async (roleKey: string, pageKey: string, currentVal: boolean) => {
    if (!canEditPlans || updatingKey || roleKey === 'superadmin') return;
    if (!isSuperAdmin && pageKey === 'admin_audit') return;
    const cellKey = `role:${roleKey}:${pageKey}`;
    setUpdatingKey(cellKey);
    try {
      const res = await apiRequest('/roles/matrix', {
        method: 'PUT',
        body: { roleKey, pageKey, canAccess: !currentVal },
      });
      setMatrix({ roles: res.roles, pages: res.pages });
      showSuccess('Role Access Updated', res.message);
      await refreshUser();
    } catch (err: any) {
      showError('Update Failed', err.message);
    } finally {
      setUpdatingKey(null);
    }
  };

  // 6. 切换套餐对某个 Workspace 页面的访问权限
  const handleTogglePlanPage = async (planId: string, pageKey: string, currentVal: boolean) => {
    if (!canEditPlans || updatingKey) return;
    const cellKey = `plan-page:${planId}:${pageKey}`;
    setUpdatingKey(cellKey);
    try {
      const res = await apiRequest(`/plans/${planId}/pages`, {
        method: 'PATCH',
        body: { pageKey, canAccess: !currentVal },
      });
      if (res.plan) {
        setPlans((prev) => prev.map((p) => (p.id === planId ? res.plan : p)));
      }
      showSuccess('Plan Page Updated', res.message);
      await refreshUser();
    } catch (err: any) {
      showError('Update Failed', err.message);
    } finally {
      setUpdatingKey(null);
    }
  };

  // 7. 切换套餐对某个系统功能（Function）的开关
  const handleTogglePlanFunction = async (planId: string, functionKey: string, currentVal: boolean) => {
    if (!canEditPlans || updatingKey) return;
    const cellKey = `plan-fn:${planId}:${functionKey}`;
    setUpdatingKey(cellKey);
    try {
      const res = await apiRequest(`/plans/${planId}/functions`, {
        method: 'PATCH',
        body: { functionKey, canAccess: !currentVal },
      });
      if (res.plan) {
        setPlans((prev) => prev.map((p) => (p.id === planId ? res.plan : p)));
      }
      showSuccess('Plan Function Updated', res.message);
      await refreshUser();
    } catch (err: any) {
      showError('Update Failed', err.message);
    } finally {
      setUpdatingKey(null);
    }
  };

  // 8. 保存某个套餐的每月 AI 次数上限
  const handleSavePlanQuota = async (planId: string) => {
    if (!canEditPlans || updatingKey) return;
    const draft = planQuotaDrafts[planId];
    if (!draft) return;
    const nextLimit = draft.unlimited ? -1 : parseInt(draft.limit || '0', 10);
    if (Number.isNaN(nextLimit) || (!draft.unlimited && nextLimit < 0)) {
      showError('Invalid Quota', 'AI Monthly Limit must be 0 or higher, or select Unlimited.');
      return;
    }
    const cellKey = `plan-quota:${planId}`;
    setUpdatingKey(cellKey);
    try {
      const res = await apiRequest(`/plans/${planId}/quota`, {
        method: 'PATCH',
        body: { aiMonthlyLimit: nextLimit },
      });
      if (res.plan) {
        setPlans((prev) => prev.map((p) => (p.id === planId ? res.plan : p)));
      }
      showSuccess('Plan AI Quota Updated', res.message);
      await loadData(false);
      await refreshUser();
    } catch (err: any) {
      showError('Update Failed', err.message);
    } finally {
      setUpdatingKey(null);
    }
  };

  // 9. 保存单个账号的每月 AI 使用次数覆盖
  const handleSaveAccountQuota = async (acc: AccountQuotaItem, overrideValue?: string) => {
    if (!canEditPlans || updatingKey || acc.role === 'superadmin') return;
    const raw = overrideValue !== undefined ? overrideValue : accountQuotaDrafts[acc.id] ?? '';
    const trimmed = String(raw).trim();
    const payloadVal = trimmed === '' ? null : parseInt(trimmed, 10);
    if (payloadVal !== null && (Number.isNaN(payloadVal) || payloadVal < -1)) {
      showError('Invalid Limit', 'Enter 0+, -1 (Unlimited), or leave blank for Plan Default.');
      return;
    }

    const cellKey = `acc-quota:${acc.id}`;
    setUpdatingKey(cellKey);
    try {
      const res = await apiRequest(`/users/${acc.id}/ai-quota`, {
        method: 'PATCH',
        body: { aiQuotaOverride: payloadVal },
      });
      showSuccess('Account AI Quota Saved', res.message);
      await loadData(false);
      await refreshUser();
    } catch (err: any) {
      showError('Save Failed', err.message);
    } finally {
      setUpdatingKey(null);
    }
  };

  const filteredPlans = useMemo(() => {
    const q = planSearch.trim().toLowerCase();
    if (!q) return plans;
    return plans.filter(
      (p) =>
        String(p.name || '').toLowerCase().includes(q) ||
        String(p.mappedRoleLabel || p.mappedRole || '').toLowerCase().includes(q)
    );
  }, [plans, planSearch]);

  const filteredAccounts = useMemo(() => {
    const q = accountSearch.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter(
      (a) =>
        a.fullName.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        a.role.toLowerCase().includes(q) ||
        a.planName.toLowerCase().includes(q)
    );
  }, [accounts, accountSearch]);

  const toggleSection = (key: string) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <AppShell
      title="Role & Access Settings"
      subtitle="Configure Plan Pages, Page Functions, System Roles & Per-Account AI Usage Limits (Super Admin Always Full Access)"
      requiredPageKey="admin_roles"
    >
      <div className="space-y-4">
        {/* 顶部操作与说明栏 */}
        <div className="ledger-card p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-[#475569] dark:text-[#CBD5E1]">
            <ShieldCheck className="w-4 h-4 text-[#059669] shrink-0" />
            <span>
              <strong>Super Admin</strong> has unrestricted access to all pages, functions &amp; unlimited AI. Controls below apply to <strong>Plan Users &amp; Admin</strong>.
            </span>
          </div>
          <button
            type="button"
            onClick={() => loadData(true)}
            disabled={refreshing}
            className="btn-secondary py-2 px-3.5 text-xs shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {/* Dropdown Section 1: 套餐页面权限、页面功能与每月 AI 额度 */}
        <div className="ledger-card overflow-hidden">
          <div
            role="button"
            tabIndex={0}
            onClick={() => toggleSection('plans')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggleSection('plans');
              }
            }}
            className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 cursor-pointer hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/50 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-9 h-9 rounded-xl bg-[#F1F5F9] dark:bg-[#1E293B] border border-[#E2E8F0] dark:border-[#334155] flex items-center justify-center shrink-0">
                <Layers className="w-4 h-4 text-[#0F172A] dark:text-[#F8FAFC]" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display font-bold text-sm sm:text-base text-[#0F172A] dark:text-[#F8FAFC] break-words">
                  1. Plan Pages, Functions &amp; AI Quotas ({plans.length})
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5 break-words">
                  Expand any subscription plan below to configure accessible Workspace Pages, allowed Page Functions &amp; Monthly AI Quota.
                </p>
              </div>
            </div>
            <div className="p-1.5 rounded-lg bg-[#F1F5F9] dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1] shrink-0">
              <ChevronDown
                className={`w-4 h-4 transition-transform duration-200 ${openSections.plans ? 'rotate-180' : ''}`}
              />
            </div>
          </div>

          {openSections.plans && (
            <div className="border-t border-[#E5E7EB] dark:border-[#1E293B] p-4 sm:p-5 space-y-4 bg-[#F8FAFC]/50 dark:bg-[#0B1220]/40">
              <div className="relative w-full sm:w-80">
                <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={planSearch}
                  onChange={(e) => setPlanSearch(e.target.value)}
                  placeholder="Search Plan Name..."
                  className="ledger-input pl-8 py-2 text-xs"
                />
              </div>

              {loading ? (
                <div className="p-8 text-center text-sm text-[#64748B]">Loading Plans...</div>
              ) : filteredPlans.length === 0 ? (
                <div className="p-8 text-center text-sm text-[#64748B]">No Plans Found</div>
              ) : (
                <div className="space-y-3">
                  {filteredPlans.map((plan: any, idx: number) => {
                    const isPlanOpen = Boolean(openPlanIds[plan.id]);
                    const allowedPageSet = new Set<string>(Array.isArray(plan.allowedPages) ? plan.allowedPages : []);
                    const allowedFnSet = new Set<string>(Array.isArray(plan.allowedFunctions) ? plan.allowedFunctions : []);
                    const quotaDraft = planQuotaDrafts[plan.id] || {
                      limit: String(plan.aiMonthlyLimit ?? 5),
                      unlimited: Boolean(plan.isUnlimitedAi),
                    };

                    return (
                      <div key={plan.id} className="ledger-card overflow-hidden">
                        {/* 单个套餐折叠头部 */}
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => setOpenPlanIds((prev) => ({ ...prev, [plan.id]: !prev[plan.id] }))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setOpenPlanIds((prev) => ({ ...prev, [plan.id]: !prev[plan.id] }));
                            }
                          }}
                          className="p-4 flex flex-wrap items-center justify-between gap-3 cursor-pointer hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/50 transition-colors"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-6 h-6 rounded-lg bg-[#111827] dark:bg-[#F8FAFC] text-white dark:text-[#0F172A] text-[11px] font-mono font-bold flex items-center justify-center shrink-0">
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <div className="font-display font-bold text-sm text-[#0F172A] dark:text-[#F8FAFC] break-words">
                                {plan.name}
                              </div>
                              <div className="text-[11px] text-[#64748B] break-words">
                                {plan.mappedRoleLabel || plan.mappedRole} · {formatCurrency(plan.monthlyPrice, 'MYR')}/mo ·{' '}
                                {plan.isUnlimitedAi ? 'Unlimited AI' : `${plan.aiMonthlyLimit} AI/mo`}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#F1F5F9] dark:bg-[#1E293B] text-[#334155] dark:text-[#CBD5E1]">
                              {`${allowedPageSet.size}/${workspacePages.length} Pages`}
                            </span>
                            <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#ECFDF5] dark:bg-emerald-950/40 text-[#047857] dark:text-emerald-300">
                              {`${allowedFnSet.size}/${systemFunctions.length} Functions`}
                            </span>
                            <ChevronDown
                              className={`w-4 h-4 text-[#64748B] transition-transform duration-200 ${
                                isPlanOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </div>
                        </div>

                        {/* 单个套餐展开后的三块设置 */}
                        {isPlanOpen && (
                          <div className="border-t border-[#E5E7EB] dark:border-[#1E293B] p-4 sm:p-5 space-y-5">
                            {/* A. AI Monthly Quota */}
                            <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1220] border border-[#E2E8F0] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-3">
                              <div className="flex items-center gap-2 text-xs">
                                <Sparkles className="w-4 h-4 text-[#059669] shrink-0" />
                                <div>
                                  <div className="font-bold text-[#0F172A] dark:text-[#F8FAFC]">
                                    Plan Monthly AI Usage Limit
                                  </div>
                                  <div className="text-[11px] text-[#64748B]">
                                    Default AI scans &amp; AI Assistant calls per month for subscribers on {plan.name}.
                                  </div>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-2">
                                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] cursor-pointer">
                                  <input
                                    type="checkbox"
                                    disabled={!canEditPlans}
                                    checked={quotaDraft.unlimited}
                                    onChange={(e) =>
                                      setPlanQuotaDrafts((prev) => ({
                                        ...prev,
                                        [plan.id]: { ...quotaDraft, unlimited: e.target.checked },
                                      }))
                                    }
                                    className="w-3.5 h-3.5 accent-[#111827]"
                                  />
                                  <span>Unlimited</span>
                                </label>
                                {!quotaDraft.unlimited && (
                                  <input
                                    type="number"
                                    min="0"
                                    disabled={!canEditPlans}
                                    value={quotaDraft.limit}
                                    onChange={(e) =>
                                      setPlanQuotaDrafts((prev) => ({
                                        ...prev,
                                        [plan.id]: { ...quotaDraft, limit: e.target.value },
                                      }))
                                    }
                                    className="ledger-input py-1.5 text-xs w-24 tabular-nums"
                                  />
                                )}
                                <button
                                  type="button"
                                  disabled={!canEditPlans || updatingKey === `plan-quota:${plan.id}`}
                                  onClick={() => handleSavePlanQuota(plan.id)}
                                  className="btn-primary py-1.5 px-3 text-xs"
                                >
                                  <Save className="w-3.5 h-3.5" />
                                  <span>Save Quota</span>
                                </button>
                              </div>
                            </div>

                            {/* B. Page Functions Access */}
                            <div className="space-y-2">
                              <div className="text-xs font-bold text-[#0F172A] dark:text-[#F8FAFC] flex items-center gap-1.5">
                                <SlidersHorizontal className="w-3.5 h-3.5" />
                                <span>Allowed Page Functions ({allowedFnSet.size} / {systemFunctions.length})</span>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                                {systemFunctions.map((fn) => {
                                  const checked = allowedFnSet.has(fn.functionKey);
                                  const busy = updatingKey === `plan-fn:${plan.id}:${fn.functionKey}`;
                                  return (
                                    <label
                                      key={fn.functionKey}
                                      className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer transition ${
                                        checked
                                          ? 'bg-[#ECFDF5]/60 dark:bg-emerald-950/30 border-[#10B981] text-[#065F46] dark:text-emerald-300 font-semibold'
                                          : 'bg-transparent border-[#E2E8F0] dark:border-[#1E293B] text-[#64748B]'
                                      } ${!canEditPlans || busy ? 'opacity-60 cursor-not-allowed' : ''}`}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        disabled={!canEditPlans || busy}
                                        onChange={() => handleTogglePlanFunction(plan.id, fn.functionKey, checked)}
                                        className="w-3.5 h-3.5 accent-[#059669] shrink-0"
                                      />
                                      <span className="break-words leading-tight">{fn.functionLabel}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>

                            {/* C. Workspace Pages Access */}
                            <div className="space-y-2">
                              <div className="text-xs font-bold text-[#0F172A] dark:text-[#F8FAFC] flex items-center gap-1.5">
                                <Layers className="w-3.5 h-3.5" />
                                <span>Allowed Workspace Pages ({allowedPageSet.size} / {workspacePages.length})</span>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
                                {workspacePages.map((wp) => {
                                  const checked = allowedPageSet.has(wp.pageKey);
                                  const busy = updatingKey === `plan-page:${plan.id}:${wp.pageKey}`;
                                  return (
                                    <label
                                      key={wp.pageKey}
                                      className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-xs cursor-pointer transition ${
                                        checked
                                          ? 'bg-[#F8FAFC] dark:bg-[#1E293B] border-[#111827] dark:border-[#60A5FA] text-[#0F172A] dark:text-[#F8FAFC] font-semibold'
                                          : 'bg-transparent border-[#E2E8F0] dark:border-[#1E293B] text-[#94A3B8]'
                                      } ${!canEditPlans || busy ? 'opacity-60 cursor-not-allowed' : ''}`}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        disabled={!canEditPlans || busy}
                                        onChange={() => handleTogglePlanPage(plan.id, wp.pageKey, checked)}
                                        className="w-3.5 h-3.5 accent-[#111827] shrink-0"
                                      />
                                      <span className="break-words leading-tight">{wp.pageLabel}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Dropdown Section 2: 系统角色权限矩阵（Admin & Plan Roles；Super Admin 恒定全权） */}
        <div className="ledger-card overflow-hidden">
          <div
            role="button"
            tabIndex={0}
            onClick={() => toggleSection('roles')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggleSection('roles');
              }
            }}
            className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 cursor-pointer hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/50 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-9 h-9 rounded-xl bg-[#F1F5F9] dark:bg-[#1E293B] border border-[#E2E8F0] dark:border-[#334155] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4 text-[#0F172A] dark:text-[#F8FAFC]" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display font-bold text-sm sm:text-base text-[#0F172A] dark:text-[#F8FAFC] break-words">
                  2. System Roles &amp; Page Visibility Matrix
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5 break-words">
                  Configure page visibility for Admin &amp; Plan roles. Super Admin is permanently unlocked for all pages.
                </p>
              </div>
            </div>
            <div className="p-1.5 rounded-lg bg-[#F1F5F9] dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1] shrink-0">
              <ChevronDown
                className={`w-4 h-4 transition-transform duration-200 ${openSections.roles ? 'rotate-180' : ''}`}
              />
            </div>
          </div>

          {openSections.roles && (
            <div className="border-t border-[#E5E7EB] dark:border-[#1E293B]">
              {loading || !matrix ? (
                <div className="p-8 text-center text-sm text-[#64748B]">Loading Access Matrix...</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E5E7EB]">
                      <tr>
                        <th className="px-4 py-3.5 font-semibold whitespace-nowrap">No</th>
                        <th className="px-5 py-3.5 font-semibold whitespace-nowrap">System / Admin Page</th>
                        {matrix.roles.map((r: any) => (
                          <th key={r.key} className="px-4 py-3.5 font-semibold text-center whitespace-nowrap">
                            {r.label}
                            {r.key === 'superadmin' && (
                              <span className="ml-1 text-[10px] text-[#059669]">(Full)</span>
                            )}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F5F9]">
                      {matrix.pages.map((p: any, idx: number) => (
                        <tr key={p.pageKey} className="hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/60">
                          <td className="px-4 py-3.5 font-mono font-semibold text-[#64748B] tabular-nums whitespace-nowrap">
                            {idx + 1}
                          </td>
                          <td className="px-5 py-3.5 font-semibold text-[#0F172A] whitespace-nowrap">
                            {p.pageLabel}
                            {p.isAdminPage && (
                              <span className="ml-2 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#111827] text-white">
                                Admin
                              </span>
                            )}
                          </td>
                          {matrix.roles.map((r: any) => {
                            const isSuperCol = r.key === 'superadmin';
                            const isAuditLockedForAdmin = !isSuperAdmin && p.pageKey === 'admin_audit';
                            const checked = isSuperCol ? true : Boolean(p.permissions[r.key]);
                            const busy = updatingKey === `role:${r.key}:${p.pageKey}`;
                            return (
                              <td key={r.key} className="px-4 py-3.5 text-center">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={!canEditPlans || busy || isSuperCol || isAuditLockedForAdmin}
                                  onChange={() => handleToggleRole(r.key, p.pageKey, checked)}
                                  title={
                                    isSuperCol
                                      ? 'Super Admin always has unrestricted access'
                                      : isAuditLockedForAdmin
                                      ? 'Only Super Admin can change System Audit Logs access'
                                      : canEditPlans
                                      ? 'Toggle role access'
                                      : 'Access restricted'
                                  }
                                  className="w-4 h-4 accent-[#111827] cursor-pointer disabled:cursor-not-allowed"
                                />
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Dropdown Section 3: 单账号 AI 使用次数配置 */}
        <div className="ledger-card overflow-hidden">
          <div
            role="button"
            tabIndex={0}
            onClick={() => toggleSection('accounts')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggleSection('accounts');
              }
            }}
            className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 cursor-pointer hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/50 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-9 h-9 rounded-xl bg-[#F1F5F9] dark:bg-[#1E293B] border border-[#E2E8F0] dark:border-[#334155] flex items-center justify-center shrink-0">
                <Cpu className="w-4 h-4 text-[#0F172A] dark:text-[#F8FAFC]" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display font-bold text-sm sm:text-base text-[#0F172A] dark:text-[#F8FAFC] break-words">
                  3. Account AI Usage Quotas ({accounts.length})
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5 break-words">
                  Override monthly AI usage count for any individual account ({billingMonth || 'Current Month'}). Leave blank to follow Plan default; -1 = Unlimited.
                </p>
              </div>
            </div>
            <div className="p-1.5 rounded-lg bg-[#F1F5F9] dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1] shrink-0">
              <ChevronDown
                className={`w-4 h-4 transition-transform duration-200 ${openSections.accounts ? 'rotate-180' : ''}`}
              />
            </div>
          </div>

          {openSections.accounts && (
            <div className="border-t border-[#E5E7EB] dark:border-[#1E293B] p-4 sm:p-5 space-y-4 bg-[#F8FAFC]/50 dark:bg-[#0B1220]/40">
              <div className="relative w-full sm:w-80">
                <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={accountSearch}
                  onChange={(e) => setAccountSearch(e.target.value)}
                  placeholder="Search Account Name, Email Or Plan..."
                  className="ledger-input pl-8 py-2 text-xs"
                />
              </div>

              {filteredAccounts.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#64748B] flex flex-col items-center gap-2">
                  <Users className="w-6 h-6 text-[#94A3B8]" />
                  <span>No matching accounts found.</span>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {filteredAccounts.map((acc) => {
                    const isSuper = acc.role === 'superadmin';
                    const draft = accountQuotaDrafts[acc.id] ?? '';
                    const busy = updatingKey === `acc-quota:${acc.id}`;
                    return (
                      <div
                        key={acc.id}
                        className="ledger-card p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-bold text-sm text-[#0F172A] dark:text-[#F8FAFC] break-words">
                              {acc.fullName}
                            </div>
                            <div className="text-[11px] text-[#64748B] break-words">{acc.email}</div>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#F1F5F9] dark:bg-[#1E293B] text-[#334155] dark:text-[#CBD5E1]">
                                {formatLabel(acc.role)}
                              </span>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#EFF6FF] dark:bg-sky-950/40 text-[#1D4ED8] dark:text-sky-300">
                                {acc.planName}
                              </span>
                            </div>
                          </div>

                          <div className="text-right tabular-nums shrink-0">
                            <div className="text-[10px] uppercase text-[#64748B] font-semibold">Used / Limit</div>
                            <div className="font-display font-bold text-sm text-[#0F172A] dark:text-[#F8FAFC]">
                              {acc.usedThisMonth} / {acc.effectiveLimit < 0 ? 'Unlimited' : acc.effectiveLimit}
                            </div>
                          </div>
                        </div>

                        {isSuper ? (
                          <div className="p-2.5 rounded-lg bg-[#ECFDF5] dark:bg-emerald-950/30 border border-[#A7F3D0] dark:border-emerald-500/40 text-[11px] font-semibold text-[#047857] dark:text-emerald-300 flex items-center gap-1.5">
                            <Lock className="w-3.5 h-3.5 shrink-0" />
                            <span>Super Admin Always Unlimited (Protected)</span>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E5E7EB] dark:border-[#1E293B]">
                            <input
                              type="number"
                              min="-1"
                              disabled={!canEditPlans || busy}
                              value={draft}
                              onChange={(e) =>
                                setAccountQuotaDrafts((prev) => ({ ...prev, [acc.id]: e.target.value }))
                              }
                              placeholder={
                                acc.planAiLimit < 0
                                  ? 'Plan Default (Unlimited)'
                                  : `Plan Default (${acc.planAiLimit})`
                              }
                              className="ledger-input py-1.5 text-xs flex-1 min-w-[140px] tabular-nums"
                            />
                            <button
                              type="button"
                              disabled={!canEditPlans || busy}
                              onClick={() => handleSaveAccountQuota(acc)}
                              className="btn-primary py-1.5 px-3 text-xs"
                            >
                              <Save className="w-3.5 h-3.5" />
                              <span>Save</span>
                            </button>
                            {acc.aiQuotaOverride !== null && (
                              <button
                                type="button"
                                disabled={!canEditPlans || busy}
                                onClick={() => handleSaveAccountQuota(acc, '')}
                                className="btn-secondary py-1.5 px-2.5 text-xs"
                                title="Reset to Plan Default"
                              >
                                Reset
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
