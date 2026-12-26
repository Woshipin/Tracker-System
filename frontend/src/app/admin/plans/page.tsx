/**
 * 文件说明：管理员套餐与 AI 额度管理页面（方案 B：支持无限新增自定义套餐、角色解耦无需新增 Role、独立勾选 Workspace 页面权限，Card 卡片视图）
 */
'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Eye, Layers, Pencil, Plus, ShieldCheck, Sparkles, Trash2 } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiRequest, withMinDelay } from '@/lib/api';
import { formatCurrency } from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { LoadingButton } from '@/components/LoadingButton';
import { FilterBar } from '@/components/FilterBar';
import { ConfirmDeleteModal } from '@/components/ConfirmDeleteModal';
import { Modal } from '@/components/Modal';

interface WorkspacePageOption {
  pageKey: string;
  pageLabel: string;
  sortOrder?: number;
}

const FALLBACK_WORKSPACE_PAGES: WorkspacePageOption[] = [
  { pageKey: 'dashboard', pageLabel: 'Dashboard' },
  { pageKey: 'ai_analysis', pageLabel: 'AI Financial Analysis' },
  { pageKey: 'expenses', pageLabel: 'Expense Tracker' },
  { pageKey: 'income', pageLabel: 'Income Records' },
  { pageKey: 'budgets', pageLabel: 'Budgets & Alerts' },
  { pageKey: 'recurring', pageLabel: 'Recurring Bills' },
  { pageKey: 'splits', pageLabel: 'Friend Splits & Tags' },
  { pageKey: 'groups', pageLabel: 'Group Trips' },
  { pageKey: 'friends', pageLabel: 'Friend Records' },
  { pageKey: 'reports', pageLabel: 'Tax & Reports' },
  { pageKey: 'notifications', pageLabel: 'Notifications' },
  { pageKey: 'billing', pageLabel: 'Subscription Plans' },
  { pageKey: 'payment_cards', pageLabel: 'My Payment Cards' },
  { pageKey: 'transactions', pageLabel: 'Transactions' },
  { pageKey: 'profile', pageLabel: 'Profile & Security' },
];

const ESSENTIAL_PAGE_KEYS = [
  'dashboard',
  'expenses',
  'income',
  'notifications',
  'billing',
  'payment_cards',
  'transactions',
  'profile',
];

export default function AdminPlansPage() {
  const { user, canAccessPage, refreshUser, refreshNotificationCount } = useAuth();
  const { showSuccess, showError } = useAlert();
  const isSuperAdmin = user?.role === 'superadmin';

  // 1. 列表与筛选状态
  const [plans, setPlans] = useState<any[]>([]);
  const [workspacePages, setWorkspacePages] = useState<WorkspacePageOption[]>(FALLBACK_WORKSPACE_PAGES);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');

  // 2. View / Delete / Add-Edit 居中弹窗状态
  const [viewPlan, setViewPlan] = useState<any | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [form, setForm] = useState({
    name: '',
    mappedRole: 'custom',
    monthlyPrice: '0',
    annualPrice: '0',
    aiMonthlyLimit: '50',
    tagline: '',
    featuresText: '',
    allowedPages: FALLBACK_WORKSPACE_PAGES.map((p) => p.pageKey),
    isActive: true,
    recommended: false,
  });

  const pageLabelByKey = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of workspacePages) map[p.pageKey] = p.pageLabel;
    return map;
  }, [workspacePages]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 250);
    return () => clearTimeout(t);
  }, [search]);

  // 3. 加载套餐列表及全部工作区页面目录
  const loadPlans = useCallback(
    async (showToast = false) => {
      if (!canAccessPage('admin_plans')) {
        setLoading(false);
        return;
      }
      if (showToast) setRefreshing(true);
      try {
        const qs = new URLSearchParams();
        if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
        if (statusFilter !== 'All') qs.set('status', statusFilter);

        const res = await apiRequest(`/plans?${qs.toString()}`);
        setPlans(res.plans || []);
        if (Array.isArray(res.workspacePages) && res.workspacePages.length > 0) {
          setWorkspacePages(res.workspacePages);
        }
        if (showToast) showSuccess('Plans Refreshed', 'Plan & AI Quotas Synced With Database.');
      } catch (err: any) {
        showError('Failed To Load Plans', err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [canAccessPage, debouncedSearch, statusFilter, showError, showSuccess]
  );

  useEffect(() => {
    loadPlans(false);
  }, [loadPlans]);

  // 4. 打开新增 / 编辑弹窗（新增套餐默认使用角色解耦模式 custom，无需新增 Role）
  const openAdd = () => {
    setEditingId(null);
    setErrors({});
    setForm({
      name: '',
      mappedRole: 'custom',
      monthlyPrice: '0',
      annualPrice: '0',
      aiMonthlyLimit: '50',
      tagline: '',
      featuresText: '',
      allowedPages: workspacePages.map((p) => p.pageKey),
      isActive: true,
      recommended: false,
    });
    setModalOpen(true);
  };

  const openEdit = (p: any) => {
    setEditingId(p.id);
    setErrors({});
    setForm({
      name: p.name,
      mappedRole: p.mappedRole || 'custom',
      monthlyPrice: String(p.monthlyPrice),
      annualPrice: String(p.annualPrice),
      aiMonthlyLimit: String(p.aiMonthlyLimit),
      tagline: p.tagline || '',
      featuresText: Array.isArray(p.features) ? p.features.join('\n') : '',
      allowedPages: Array.isArray(p.allowedPages)
        ? p.allowedPages
        : workspacePages.map((w) => w.pageKey),
      isActive: Boolean(p.isActive),
      recommended: Boolean(p.recommended),
    });
    setModalOpen(true);
  };

  const toggleFormPage = (pageKey: string) => {
    setForm((prev) => {
      const exists = prev.allowedPages.includes(pageKey);
      const next = exists
        ? prev.allowedPages.filter((k) => k !== pageKey)
        : [...prev.allowedPages, pageKey];
      return { ...prev, allowedPages: next };
    });
  };

  // 5. 红框表单校验
  const validate = () => {
    const next: Record<string, string> = {};
    if (!form.name.trim()) next.name = 'Plan Name Is Required.';
    if (form.monthlyPrice === '' || Number.isNaN(Number(form.monthlyPrice)) || Number(form.monthlyPrice) < 0) {
      next.monthlyPrice = 'Enter A Valid Non-Negative Monthly Price.';
    }
    if (form.annualPrice === '' || Number.isNaN(Number(form.annualPrice)) || Number(form.annualPrice) < 0) {
      next.annualPrice = 'Enter A Valid Non-Negative Annual Price.';
    }
    if (form.aiMonthlyLimit === '' || Number.isNaN(parseInt(form.aiMonthlyLimit, 10))) {
      next.aiMonthlyLimit = 'Enter An Integer (-1 For Unlimited).';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  // 6. 保存新增或编辑
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !validate()) return;
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        mappedRole: form.mappedRole,
        monthlyPrice: Number(form.monthlyPrice),
        annualPrice: Number(form.annualPrice),
        aiMonthlyLimit: parseInt(form.aiMonthlyLimit, 10),
        tagline: form.tagline.trim(),
        features: form.featuresText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        allowedPages: form.allowedPages,
        isActive: form.isActive,
        recommended: form.recommended,
      };
      if (editingId) {
        const res = await withMinDelay(apiRequest(`/plans/${editingId}`, { method: 'PUT', body: payload }), 300);
        showSuccess('Plan Updated', res.message);
      } else {
        const res = await withMinDelay(apiRequest('/plans', { method: 'POST', body: payload }), 300);
        showSuccess('Plan Created', res.message);
      }
      setModalOpen(false);
      await loadPlans(false);
      await refreshUser();
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Save Failed', err.message);
    } finally {
      setSaving(false);
    }
  };

  // 7. 删除套餐
  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await withMinDelay(apiRequest(`/plans/${deleteTarget.id}`, { method: 'DELETE' }), 300);
      showSuccess('Plan Deleted', res.message);
      setDeleteTarget(null);
      await loadPlans(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Delete Failed', err.message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AppShell
      title="Plan & AI Quotas"
      subtitle="Manage Unlimited SaaS Plans, AI Monthly Quotas & Per-Plan Workspace Page Access"
      requiredPageKey="admin_plans"
    >
      <div className="space-y-4">
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search Plan Name Or Access Mode..."
          status={statusFilter}
          onStatusChange={setStatusFilter}
          statusOptions={[
            { value: 'All', label: 'All' },
            { value: 'Active', label: 'Active' },
            { value: 'Inactive', label: 'Inactive' },
          ]}
          onReset={() => {
            setSearch('');
            setStatusFilter('All');
          }}
          onRefresh={() => loadPlans(true)}
          refreshing={refreshing}
          bottomLeftSlot={
            <button type="button" onClick={openAdd} className="btn-primary py-2 text-xs">
              <Plus className="w-3.5 h-3.5" />
              <span>Add Plan</span>
            </button>
          }
        />

        {/* 卡片网格方式展示全部套餐（无上限，完全适配手机端与亮暗主题） */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="ledger-card p-6 h-64 animate-pulse" />
            ))}
          </div>
        ) : plans.length === 0 ? (
          <div className="ledger-card p-12 text-center space-y-2">
            <Layers className="w-6 h-6 text-[#111827] mx-auto" />
            <div className="text-sm font-semibold text-[#0F172A]">No Plans Found</div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {plans.map((p) => (
              <div
                key={p.id}
                className={`ledger-card ledger-card-hover p-5 sm:p-6 flex flex-col justify-between space-y-4 ${
                  p.recommended ? 'ring-2 ring-[#111827] border-[#111827]' : ''
                }`}
              >
                <div className="space-y-3">
                  {/* 卡片头部：套餐名 + 状态徽章 */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="font-display font-bold text-base text-[#0F172A] break-words">
                        {p.name}
                      </h3>
                      <div className="text-[11px] font-mono text-[#64748B] mt-0.5">
                        {p.mappedRoleLabel || (p.isCustomPlan ? 'Custom Plan (Decoupled)' : `Role: ${p.mappedRole}`)}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {p.recommended && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#111827] text-white">
                          Recommended
                        </span>
                      )}
                      <span
                        className="px-2 py-0.5 rounded-full text-[10px] font-semibold"
                        style={
                          p.isActive
                            ? { background: '#ECFDF5', color: '#065F46' }
                            : { background: '#F1F5F9', color: '#475569' }
                        }
                      >
                        {p.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </div>
                  </div>

                  {p.tagline && (
                    <p className="text-xs text-[#64748B] leading-relaxed break-words">{p.tagline}</p>
                  )}

                  {/* 价格与 AI 配额 */}
                  <div className="grid grid-cols-2 gap-2.5 p-3 rounded-xl bg-[#F8FAFC] border border-[#E5E7EB]">
                    <div>
                      <div className="text-[10px] font-semibold uppercase text-[#64748B]">Monthly</div>
                      <div className="font-display font-bold text-base tabular-nums text-[#0F172A]">
                        {formatCurrency(p.monthlyPrice, 'MYR')}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-semibold uppercase text-[#64748B]">Annual</div>
                      <div className="font-display font-bold text-base tabular-nums text-[#0F172A]">
                        {formatCurrency(p.annualPrice, 'MYR')}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-[#111827] text-xs font-semibold">
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {p.isUnlimitedAi ? 'AI Quota: Unlimited / Month' : `AI Quota: ${p.aiMonthlyLimit} / Month`}
                      </span>
                    </div>
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-[#334155] text-xs font-semibold">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {`${p.allowedPagesCount ?? workspacePages.length} / ${p.totalWorkspacePages ?? workspacePages.length} Workspace Pages`}
                      </span>
                    </div>
                  </div>

                  {/* 功能亮点列表 */}
                  {Array.isArray(p.features) && p.features.length > 0 && (
                    <ul className="space-y-1.5 pt-1 text-xs text-[#475569]">
                      {p.features.map((f: string, idx: number) => (
                        <li key={idx} className="flex items-start gap-2">
                          <Check className="w-3.5 h-3.5 text-[#111827] shrink-0 mt-0.5" />
                          <span className="break-words">{f}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* 卡片底部操作按钮：View / Edit / Delete */}
                <div className="pt-3 border-t border-[#F1F5F9] flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setViewPlan(p)}
                    className="btn-secondary flex-1 py-1.5 px-2.5 text-xs"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>View</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(p)}
                    className="btn-primary flex-1 py-1.5 px-2.5 text-xs"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                  {isSuperAdmin && (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(p)}
                      className="btn-secondary py-1.5 px-2.5 text-xs text-[#DC2626] hover:border-[#FCA5A5] hover:bg-[#FEF2F2]"
                      title="Delete Plan"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 查看套餐居中弹窗 */}
      <Modal
        open={Boolean(viewPlan)}
        onClose={() => setViewPlan(null)}
        title={viewPlan?.name || 'Plan Details'}
        subtitle={viewPlan ? viewPlan.mappedRoleLabel || `Role: ${viewPlan.mappedRole}` : ''}
        maxWidthClass="max-w-lg"
      >
        {viewPlan && (
          <div className="space-y-3 text-xs">
            <p className="text-[#475569] break-words">{viewPlan.tagline}</p>
            <div className="flex justify-between">
              <span className="text-[#64748B]">Monthly Price</span>
              <span className="font-bold tabular-nums">{formatCurrency(viewPlan.monthlyPrice, 'MYR')}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#64748B]">Annual Price</span>
              <span className="font-bold tabular-nums">{formatCurrency(viewPlan.annualPrice, 'MYR')}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#64748B]">AI Monthly Quota</span>
              <span className="font-semibold">
                {viewPlan.isUnlimitedAi ? 'Unlimited' : `${viewPlan.aiMonthlyLimit} / Month`}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#64748B]">Status</span>
              <span className="font-semibold">{viewPlan.isActive ? 'Active' : 'Inactive'}</span>
            </div>

            <div className="pt-2 border-t border-[#E5E7EB]">
              <div className="font-semibold text-[#0F172A] mb-2">
                {`Included Workspace Pages (${(viewPlan.allowedPages || []).length}/${workspacePages.length})`}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(viewPlan.allowedPages || []).length === 0 ? (
                  <span className="text-[#64748B]">No Workspace Pages Enabled</span>
                ) : (
                  (viewPlan.allowedPages || []).map((key: string) => (
                    <span
                      key={key}
                      className="px-2 py-0.5 rounded-md bg-[#F1F5F9] border border-[#E2E8F0] text-[#334155] font-medium"
                    >
                      {pageLabelByKey[key] || key}
                    </span>
                  ))
                )}
              </div>
            </div>

            <div className="pt-2 border-t border-[#E5E7EB]">
              <div className="font-semibold text-[#0F172A] mb-1.5">Included Features</div>
              <ul className="space-y-1 text-[#475569]">
                {(viewPlan.features || []).map((f: string, idx: number) => (
                  <li key={idx}>• {f}</li>
                ))}
              </ul>
            </div>
            <div className="flex justify-end pt-2">
              <button type="button" onClick={() => setViewPlan(null)} className="btn-secondary text-xs py-2">
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* 新增 / 编辑套餐居中弹窗（含角色解耦选项与 Workspace 页面权限勾选区） */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Edit Subscription Plan' : 'Add New Subscription Plan'}
        subtitle="Decoupled Architecture: Create Unlimited Plans Without Adding New Roles"
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSave} noValidate className="space-y-3.5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Plan Name *</label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => {
                  setForm({ ...form, name: e.target.value });
                  setErrors((p) => ({ ...p, name: '' }));
                }}
                placeholder="e.g. Student Lite Plan, Enterprise Plan"
                className={`ledger-input ${errors.name ? 'ledger-input-error' : ''}`}
              />
              {errors.name && <span className="field-error-text">{errors.name}</span>}
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Role Access Mode</label>
              <select
                value={form.mappedRole}
                onChange={(e) => setForm({ ...form, mappedRole: e.target.value })}
                className="ledger-input"
              >
                <option value="custom">Custom Plan (No New Role Needed)</option>
                <option value="normal_user">Normal User (Default Tier)</option>
                <option value="premium_user">Premium User (Default Tier)</option>
                <option value="luxury_user">Luxury User (Default Tier)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Monthly Price (RM) *</label>
              <input
                type="number"
                step="0.01"
                value={form.monthlyPrice}
                onChange={(e) => {
                  setForm({ ...form, monthlyPrice: e.target.value });
                  setErrors((p) => ({ ...p, monthlyPrice: '' }));
                }}
                className={`ledger-input tabular-nums ${errors.monthlyPrice ? 'ledger-input-error' : ''}`}
              />
              {errors.monthlyPrice && <span className="field-error-text">{errors.monthlyPrice}</span>}
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Annual Price (RM) *</label>
              <input
                type="number"
                step="0.01"
                value={form.annualPrice}
                onChange={(e) => {
                  setForm({ ...form, annualPrice: e.target.value });
                  setErrors((p) => ({ ...p, annualPrice: '' }));
                }}
                className={`ledger-input tabular-nums ${errors.annualPrice ? 'ledger-input-error' : ''}`}
              />
              {errors.annualPrice && <span className="field-error-text">{errors.annualPrice}</span>}
            </div>
          </div>

          <div>
            <label className="block font-semibold text-[#334155] mb-1">
              Monthly AI Quota (-1 = Unlimited) *
            </label>
            <input
              type="number"
              value={form.aiMonthlyLimit}
              onChange={(e) => {
                setForm({ ...form, aiMonthlyLimit: e.target.value });
                setErrors((p) => ({ ...p, aiMonthlyLimit: '' }));
              }}
              className={`ledger-input tabular-nums ${errors.aiMonthlyLimit ? 'ledger-input-error' : ''}`}
            />
            {errors.aiMonthlyLimit && <span className="field-error-text">{errors.aiMonthlyLimit}</span>}
          </div>

          {/* 套餐级 Workspace 页面访问勾选区 */}
          <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-[#0F172A]">
                  {`Included Workspace Pages (${form.allowedPages.length}/${workspacePages.length})`}
                </div>
                <div className="text-[11px] text-[#64748B]">
                  Subscribers On This Plan Automatically Unlock Checked Workspace Modules.
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, allowedPages: workspacePages.map((w) => w.pageKey) }))}
                  className="btn-secondary py-1 px-2 text-[11px]"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, allowedPages: [...ESSENTIAL_PAGE_KEYS] }))}
                  className="btn-secondary py-1 px-2 text-[11px]"
                >
                  Basic Only
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
              {workspacePages.map((wp) => {
                const checked = form.allowedPages.includes(wp.pageKey);
                return (
                  <label
                    key={wp.pageKey}
                    className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border cursor-pointer transition ${
                      checked
                        ? 'bg-white border-[#111827] text-[#0F172A] font-semibold'
                        : 'bg-transparent border-[#E2E8F0] text-[#64748B]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleFormPage(wp.pageKey)}
                      className="w-3.5 h-3.5 accent-[#111827] shrink-0"
                    />
                    <span className="break-words leading-tight">{wp.pageLabel}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block font-semibold text-[#334155] mb-1">Tagline</label>
            <textarea
              rows={2}
              value={form.tagline}
              onChange={(e) => setForm({ ...form, tagline: e.target.value })}
              className="ledger-input"
            />
          </div>

          <div>
            <label className="block font-semibold text-[#334155] mb-1">Features (One Per Line)</label>
            <textarea
              rows={3}
              value={form.featuresText}
              onChange={(e) => setForm({ ...form, featuresText: e.target.value })}
              className="ledger-input"
            />
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <label className="flex items-center gap-2 cursor-pointer font-medium">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                className="w-4 h-4 accent-[#111827]"
              />
              <span>Active Plan</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer font-medium">
              <input
                type="checkbox"
                checked={form.recommended}
                onChange={(e) => setForm({ ...form, recommended: e.target.checked })}
                className="w-4 h-4 accent-[#111827]"
              />
              <span>Recommended Badge</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary text-xs py-2">
              Cancel
            </button>
            <LoadingButton
              type="submit"
              loading={saving}
              loadingText={editingId ? 'Updating...' : 'Creating...'}
              className="text-xs py-2"
            >
              {editingId ? 'Update Plan' : 'Create Plan'}
            </LoadingButton>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Subscription Plan"
        message={`Are you sure you want to delete "${deleteTarget?.name}"? Existing subscriptions remain recorded in history.`}
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </AppShell>
  );
}
