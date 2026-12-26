/**
 * 文件说明：角色与权限控制中心（方案 B：Tab 1 固定系统角色权限矩阵 + Tab 2 无限自定义套餐 Workspace 页面实时开关，支持搜索与手机端完美适配）
 */
'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Layers, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiRequest } from '@/lib/api';
import { formatCurrency } from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';

export default function AdminRolesPage() {
  const { user, canAccessPage, refreshUser } = useAuth();
  const { showSuccess, showError } = useAlert();

  const [activeTab, setActiveTab] = useState<'roles' | 'plans'>('roles');
  const [matrix, setMatrix] = useState<any>(null);
  const [plans, setPlans] = useState<any[]>([]);
  const [workspacePages, setWorkspacePages] = useState<Array<{ pageKey: string; pageLabel: string }>>([]);
  const [planSearch, setPlanSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatingKey, setUpdatingKey] = useState<string | null>(null);

  const isSuperAdmin = user?.role === 'superadmin';
  const canEditPlans = user?.role === 'superadmin' || user?.role === 'admin';

  // 1. 从数据库同时加载角色权限矩阵与全部套餐页面权益
  const loadData = useCallback(
    async (showToast = false) => {
      if (!canAccessPage('admin_roles')) {
        setLoading(false);
        return;
      }
      if (showToast) setRefreshing(true);
      try {
        const [matrixRes, plansRes] = await Promise.all([
          apiRequest('/roles/matrix'),
          apiRequest('/plans'),
        ]);
        setMatrix(matrixRes);
        setPlans(plansRes.plans || []);
        setWorkspacePages(plansRes.workspacePages || []);
        if (showToast) showSuccess('Role Matrix Refreshed', 'Permissions Synced With Database.');
      } catch (err: any) {
        if (err.status !== 403) showError('Failed To Load Role Matrix', err.message);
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

  // 2. 切换角色访问权限（系统角色层）
  const handleToggleRole = async (roleKey: string, pageKey: string, currentVal: boolean) => {
    if (!isSuperAdmin || updatingKey) return;
    const cellKey = `role:${roleKey}:${pageKey}`;
    setUpdatingKey(cellKey);
    try {
      const res = await apiRequest('/roles/matrix', {
        method: 'PUT',
        body: { roleKey, pageKey, canAccess: !currentVal },
      });
      setMatrix({ roles: res.roles, pages: res.pages });
      showSuccess('Access Permission Updated', res.message);
      await refreshUser();
    } catch (err: any) {
      showError('Permission Update Failed', err.message);
    } finally {
      setUpdatingKey(null);
    }
  };

  // 3. 切换任意套餐对某个 Workspace 页面的访问权限（方案 B 无限套餐层）
  const handleTogglePlanPage = async (planId: string, pageKey: string, currentVal: boolean) => {
    if (!canEditPlans || updatingKey) return;
    const cellKey = `plan:${planId}:${pageKey}`;
    setUpdatingKey(cellKey);
    try {
      const res = await apiRequest(`/plans/${planId}/pages`, {
        method: 'PATCH',
        body: { pageKey, canAccess: !currentVal },
      });
      if (res.plan) {
        setPlans((prev) => prev.map((p) => (p.id === planId ? res.plan : p)));
      }
      showSuccess('Plan Access Updated', res.message);
      await refreshUser();
    } catch (err: any) {
      showError('Permission Update Failed', err.message);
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

  return (
    <AppShell
      title="Role & Access Settings"
      subtitle="Control System Role Permissions & Unlimited Plan Workspace Access Independently"
      requiredPageKey="admin_roles"
    >
      <div className="space-y-4">
        {/* 顶部架构说明与 Tab 切换栏 */}
        <div className="ledger-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex rounded-xl border border-[#D5DAE2] bg-[#F8FAFC] p-1 text-xs font-semibold w-fit">
            <button
              type="button"
              onClick={() => setActiveTab('roles')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg transition ${
                activeTab === 'roles' ? 'bg-[#111827] text-white' : 'text-[#64748B]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>System Roles Matrix</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('plans')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg transition ${
                activeTab === 'plans' ? 'bg-[#111827] text-white' : 'text-[#64748B]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>{`Plan Workspace Access (${plans.length})`}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => loadData(true)}
            disabled={refreshing}
            className="btn-secondary py-2 px-3 text-xs self-start sm:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {/* Tab 1: 固定系统角色权限矩阵（绝不随无限套餐横向膨胀） */}
        {activeTab === 'roles' ? (
          <div className="ledger-card overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E5E7EB]">
              <h2 className="font-display font-bold text-base text-[#0F172A]">
                Role &amp; Page Visibility Matrix
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                {isSuperAdmin
                  ? 'Roles Stay Clean & Fixed For Administration & Global Guardrails. Unlimited Custom Plans Manage Workspace Modules In The Plan Workspace Access Tab.'
                  : 'Read-Only View. Sign In As Super Admin To Modify Role Permissions.'}
              </p>
            </div>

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
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {matrix.pages.map((p: any, idx: number) => (
                      <tr key={p.pageKey} className="hover:bg-[#F8FAFC]">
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
                          const checked = Boolean(p.permissions[r.key]);
                          const busy = updatingKey === `role:${r.key}:${p.pageKey}`;
                          return (
                            <td key={r.key} className="px-4 py-3.5 text-center">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={!isSuperAdmin || busy}
                                onChange={() => handleToggleRole(r.key, p.pageKey, checked)}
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
        ) : (
          /* Tab 2: 无限套餐 Workspace 页面权限控制（纵向扩展，支持创建 10/50/100+ 套餐不爆版） */
          <div className="space-y-4">
            <div className="ledger-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="font-display font-bold text-sm text-[#0F172A]">
                  Plan Workspace Access (Unlimited Plans)
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Toggle Which Workspace Pages Each Subscription Plan Unlocks — Works For Built-In &amp; Unlimited Custom Plans Without Adding New Roles.
                </p>
              </div>
              <div className="relative w-full sm:w-72 shrink-0">
                <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={planSearch}
                  onChange={(e) => setPlanSearch(e.target.value)}
                  placeholder="Search Plan Name..."
                  className="ledger-input pl-8 py-2 text-xs"
                />
              </div>
            </div>

            {loading ? (
              <div className="ledger-card p-8 text-center text-sm text-[#64748B]">Loading Plans...</div>
            ) : filteredPlans.length === 0 ? (
              <div className="ledger-card p-8 text-center text-sm text-[#64748B]">No Plans Found</div>
            ) : (
              <div className="space-y-4">
                {filteredPlans.map((plan: any, idx: number) => {
                  const allowedSet = new Set<string>(Array.isArray(plan.allowedPages) ? plan.allowedPages : []);
                  return (
                    <div key={plan.id} className="ledger-card p-4 sm:p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E5E7EB]">
                        <div className="flex items-center gap-2.5">
                          <span className="w-6 h-6 rounded-lg bg-[#111827] text-white text-[11px] font-mono font-bold flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <div>
                            <div className="font-display font-bold text-sm text-[#0F172A]">
                              {plan.name}
                            </div>
                            <div className="text-[11px] text-[#64748B]">
                              {plan.mappedRoleLabel || plan.mappedRole} · {formatCurrency(plan.monthlyPrice, 'MYR')}/mo ·{' '}
                              {plan.isUnlimitedAi ? 'Unlimited AI' : `${plan.aiMonthlyLimit} AI/mo`}
                            </div>
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#F1F5F9] text-[#334155]">
                          {`${allowedSet.size} / ${workspacePages.length} Workspace Pages`}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2">
                        {workspacePages.map((wp) => {
                          const checked = allowedSet.has(wp.pageKey);
                          const busy = updatingKey === `plan:${plan.id}:${wp.pageKey}`;
                          return (
                            <label
                              key={wp.pageKey}
                              className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-xs cursor-pointer transition ${
                                checked
                                  ? 'bg-[#F8FAFC] border-[#111827] text-[#0F172A] font-semibold'
                                  : 'bg-transparent border-[#E2E8F0] text-[#94A3B8]'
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
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
