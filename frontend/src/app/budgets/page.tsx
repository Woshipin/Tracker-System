/**
 * 文件说明：预算限额与超支预警页面（支持 Daily 日 / Monthly 月 / Yearly 年限额、绿黄红三色进度条与边框、自动通知及双主题适配）
 */
'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Target,
  Plus,
  RefreshCw,
  Pencil,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Flame,
  Repeat,
  RotateCcw,
  TrendingUp,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiRequest, withMinDelay } from '@/lib/api';
import { formatCurrency, formatLabel, getCurrentMonthDateRange } from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { LoadingButton } from '@/components/LoadingButton';
import { Modal } from '@/components/Modal';
import { ConfirmDeleteModal } from '@/components/ConfirmDeleteModal';
import { AutoScheduleModal } from '@/components/AutoScheduleModal';

const DEFAULT_CATEGORIES = [
  'all',
  'dining',
  'groceries',
  'transport',
  'utilities',
  'shopping',
  'health',
  'entertainment',
  'travel',
  'education',
  'other',
];

const YEARS = ['2028', '2027', '2026', '2025', '2024'];

type PeriodType = 'daily' | 'monthly' | 'yearly';

interface BudgetItem {
  id: string;
  category: string;
  period_type: PeriodType;
  budget_month: string;
  monthly_limit: number;
  alert_threshold_pct: number;
  is_custom_override?: boolean;
  notes: string;
  spent_amount: number;
  remaining_amount: number;
  used_pct: number;
  daily_burn_rate: number;
  projected_total: number;
  projected_overshoot: number;
  daily_safe_spend: number;
  days_in_month: number;
  days_elapsed: number;
  days_remaining: number;
  pace_status: 'on_track' | 'approaching' | 'pace_warning' | 'exceeded';
}

function getDefaultPeriodValue(periodType: PeriodType) {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  if (periodType === 'daily') return `${y}-${m}-${d}`;
  if (periodType === 'yearly') return String(y);
  return `${y}-${m}`;
}

export default function BudgetsPage() {
  const { canAccessPage, refreshNotificationCount } = useAuth();
  const { showSuccess, showError } = useAlert();

  // 1. 筛选与字典状态（统一采用 From ~ To 日期区间，默认当前月份）
  const [periodFilter, setPeriodFilter] = useState<'all' | PeriodType>('all');
  const [fromDate, setFromDate] = useState<string>(() => getCurrentMonthDateRange().from);
  const [toDate, setToDate] = useState<string>(() => getCurrentMonthDateRange().to);
  const [autoModalOpen, setAutoModalOpen] = useState(false);
  const [categories, setCategories] = useState<string[]>(DEFAULT_CATEGORIES);
  const [budgets, setBudgets] = useState<BudgetItem[]>([]);
  const [summary, setSummary] = useState({
    total_budget: 0,
    total_spent: 0,
    total_remaining: 0,
    total_over_budget: 0,
    overall_used_pct: 0,
    alerts_count: 0,
    total_income: 0,
    income_remaining_for_budget: 0,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // 2. 新增/编辑/删除弹窗状态
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [form, setForm] = useState({
    category: 'dining',
    period_type: 'monthly' as PeriodType,
    budget_month: getDefaultPeriodValue('monthly'),
    monthly_limit: '',
    alert_threshold_pct: '80',
    is_custom_override: false,
    notes: '',
  });
  const [deleteTarget, setDeleteTarget] = useState<BudgetItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  // 3. 加载数据库 Expense Categories
  useEffect(() => {
    if (!canAccessPage('budgets')) return;
    apiRequest<any>('/master/categories?module=expense')
      .then((res) => {
        if (res.items?.length) {
          setCategories(['all', ...res.items.map((c: any) => String(c.name))]);
        }
      })
      .catch(() => {});
  }, [canAccessPage]);

  // 4. 加载实时预算与消费预测数据
  const loadBudgets = useCallback(
    async (showToast = false) => {
      if (!canAccessPage('budgets')) {
        setLoading(false);
        return;
      }
      if (showToast) setRefreshing(true);
      try {
        const qs = new URLSearchParams();
        if (periodFilter !== 'all') qs.set('period_type', periodFilter);
        if (fromDate) qs.set('start_date', fromDate);
        if (toDate) qs.set('end_date', toDate);
        const res = await apiRequest<any>(`/budgets?${qs.toString()}`);
        setBudgets(res.budgets || []);
        if (res.summary) setSummary((prev) => ({ ...prev, ...res.summary }));
        await refreshNotificationCount();
        if (showToast) showSuccess('Budgets Refreshed', 'Live Budget Progress & Alerts Synced.');
      } catch (err: any) {
        showError('Failed To Load Budgets', err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [periodFilter, fromDate, toDate, canAccessPage, showError, showSuccess, refreshNotificationCount]
  );

  useEffect(() => {
    loadBudgets(false);
  }, [loadBudgets]);

  // 5. 打开新增或编辑弹窗
  const openAdd = () => {
    const pType: PeriodType = periodFilter === 'all' ? 'monthly' : periodFilter;
    setEditingId(null);
    setFormErrors({});
    setForm({
      category: categories.includes('dining') ? 'dining' : categories[0] || 'all',
      period_type: pType,
      budget_month: getDefaultPeriodValue(pType),
      monthly_limit: '',
      alert_threshold_pct: '80',
      is_custom_override: false,
      notes: '',
    });
    setModalOpen(true);
  };

  const openEdit = (b: BudgetItem) => {
    setEditingId(b.id);
    setFormErrors({});
    setForm({
      category: b.category,
      period_type: b.period_type || 'monthly',
      budget_month: b.budget_month,
      monthly_limit: String(b.monthly_limit),
      alert_threshold_pct: String(b.alert_threshold_pct),
      is_custom_override: Boolean(b.is_custom_override),
      notes: b.notes || '',
    });
    setModalOpen(true);
  };

  // 6. 校验并保存预算（默认限制不能超过总收入，勾选 Custom Budget Override 可突破上限）
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const errs: Record<string, string> = {};
    if (!form.category) errs.category = 'Category Is Required.';
    if (!form.budget_month) errs.budget_month = 'Period Is Required.';
    const numLimit = Number(form.monthly_limit);
    if (!form.monthly_limit || numLimit <= 0) {
      errs.monthly_limit = 'Budget Limit Must Be Greater Than 0.';
    }
    const pct = Number(form.alert_threshold_pct);
    if (!Number.isFinite(pct) || pct < 10 || pct > 100) {
      errs.alert_threshold_pct = 'Alert Threshold Must Be Between 10% And 100%.';
    }
    if (!form.is_custom_override && summary.total_income > 0) {
      const otherSum = budgets
        .filter((b) => b.id !== editingId && b.period_type === form.period_type && b.budget_month === form.budget_month && b.category !== form.category)
        .reduce((s, b) => s + Number(b.monthly_limit || 0), 0);
      if (otherSum + numLimit > summary.total_income + 0.001) {
        errs.monthly_limit = `Exceeds Total Income (${formatCurrency(summary.total_income, 'MYR')}). Turn on "Custom Budget Mode" below to set a higher limit.`;
      }
    }
    setFormErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSaving(true);
    try {
      const payload = {
        category: form.category,
        period_type: form.period_type,
        budget_month: form.budget_month,
        monthly_limit: numLimit,
        alert_threshold_pct: pct,
        is_custom_override: form.is_custom_override,
        notes: form.notes.trim(),
      };
      const res = await withMinDelay(
        editingId
          ? apiRequest(`/budgets/${editingId}`, { method: 'PUT', body: payload })
          : apiRequest('/budgets', { method: 'POST', body: payload }),
        280
      );
      showSuccess(editingId ? 'Budget Updated' : 'Budget Saved', res.message);
      setModalOpen(false);
      await loadBudgets(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Save Budget Failed', err.message);
    } finally {
      setSaving(false);
    }
  };

  // 7. 删除预算
  const handleDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await withMinDelay(apiRequest(`/budgets/${deleteTarget.id}`, { method: 'DELETE' }), 250);
      showSuccess('Budget Deleted', res.message);
      setDeleteTarget(null);
      await loadBudgets(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Delete Failed', err.message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AppShell
      title="Budgets & Alerts"
      subtitle="Daily, Monthly & Yearly Spending Limits With Live Green / Yellow / Red Progress & Automatic Alerts"
      requiredPageKey="budgets"
    >
      <div className="space-y-5">
        {/* 顶部工具栏：统一 From ~ To 日期筛选 + Auto Budget + Set Budget Limit */}
        <div className="ledger-card p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value as 'all' | PeriodType)}
              className="ledger-input py-1.5 text-xs w-36"
            >
              <option value="all">Period: All</option>
              <option value="daily">Period: Daily</option>
              <option value="monthly">Period: Monthly</option>
              <option value="yearly">Period: Yearly</option>
            </select>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-[#64748B]">From</span>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="ledger-input py-1.5 text-xs"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-[#64748B]">To</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="ledger-input py-1.5 text-xs"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                const range = getCurrentMonthDateRange();
                setPeriodFilter('all');
                setFromDate(range.from);
                setToDate(range.to);
              }}
              className="btn-secondary py-2 px-3 text-xs"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>

            <button
              type="button"
              onClick={() => loadBudgets(true)}
              disabled={refreshing}
              className="btn-secondary py-2 px-3 text-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoModalOpen(true)}
              className="btn-secondary py-2 px-3.5 text-xs"
            >
              <Repeat className="w-3.5 h-3.5" />
              <span>Set Auto Budget</span>
            </button>
            <button type="button" onClick={openAdd} className="btn-primary py-2 px-4 text-xs">
              <Plus className="w-4 h-4" />
              <span>Set Budget Limit</span>
            </button>
          </div>
        </div>

        {/* 总收入上限提示条 */}
        <div className="ledger-card px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[#334155] dark:text-[#CBD5E1]">
            Total Recorded Income:{' '}
            <strong className="text-emerald-600 dark:text-emerald-400">{formatCurrency(summary.total_income, 'MYR')}</strong>
            {' · '}Available Budget Headroom:{' '}
            <strong className="text-[#0F172A] dark:text-[#F8FAFC]">{formatCurrency(summary.income_remaining_for_budget, 'MYR')}</strong>
          </span>
          <span className="text-[11px] text-[#64748B]">
            Default budgets stay within Total Income; enable Custom Budget Mode to exceed it.
          </span>
        </div>

        {/* 四大核心汇总 KPI 卡片：Total Income / Spent So Far / Remaining / Over Budget */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="ledger-card p-4 space-y-1">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Total Income
            </div>
            <div className="font-display font-bold text-2xl text-[#059669] tabular-nums">
              {formatCurrency(summary.total_income, 'MYR')}
            </div>
            <div className="text-xs text-[#64748B]">
              Planned Budget: {formatCurrency(summary.total_budget, 'MYR')} ({budgets.length} Active)
            </div>
          </div>

          <div className="ledger-card p-4 space-y-1">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Spent So Far
            </div>
            <div className="font-display font-bold text-2xl text-[#0F172A] dark:text-[#F8FAFC] tabular-nums">
              {formatCurrency(summary.total_spent, 'MYR')}
            </div>
            <div className="text-xs text-[#64748B]">{summary.overall_used_pct}% Of Planned Budget</div>
          </div>

          <div className="ledger-card p-4 space-y-1">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Remaining
            </div>
            <div className="font-display font-bold text-2xl text-[#059669] tabular-nums">
              {formatCurrency(Math.max(0, summary.total_remaining), 'MYR')}
            </div>
            <div className="text-xs text-[#64748B]">Left To Spend Within Budget</div>
          </div>

          <div className="ledger-card p-4 space-y-1">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Over Budget
            </div>
            <div
              className={`font-display font-bold text-2xl tabular-nums ${
                summary.total_over_budget > 0 ? 'text-[#DC2626]' : 'text-[#059669]'
              }`}
            >
              {formatCurrency(summary.total_over_budget || 0, 'MYR')}
            </div>
            <div className="text-xs text-[#64748B]">
              {summary.total_over_budget > 0
                ? `${summary.alerts_count} Budget(s) Exceeded / Alerting`
                : 'All Budgets Within Limit'}
            </div>
          </div>
        </div>

        {/* 分类预算卡片网格（青/绿 <50%，黄 50%~threshold，红 >=threshold 或超支） */}
        {loading ? (
          <div className="ledger-card p-12 text-center text-sm text-[#64748B]">
            Loading Budgets &amp; Live Alerts...
          </div>
        ) : budgets.length === 0 ? (
          <div className="ledger-card p-12 text-center space-y-3">
            <Target className="w-10 h-10 text-[#94A3B8] mx-auto" />
            <h3 className="font-display font-bold text-base text-[#0F172A]">
              No Budget Limits Configured
            </h3>
            <p className="text-xs text-[#64748B] max-w-md mx-auto">
              Set Daily, Monthly, or Yearly spending limits (e.g. Dining RM 800/month or RM 50/day). Cards turn Green, Yellow, or Red automatically and notify you when limits are reached.
            </p>
            <button type="button" onClick={openAdd} className="btn-primary text-xs py-2 px-4">
              <Plus className="w-4 h-4" />
              <span>Set First Budget Limit</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {budgets.map((b) => {
              const barPct = Math.min(100, b.used_pct);
              const isRed = b.pace_status === 'exceeded' || b.pace_status === 'pace_warning';
              const isYellow = b.pace_status === 'approaching';

              const barColor = isRed
                ? 'bg-[#EF4444]'
                : isYellow
                ? 'bg-[#F59E0B]'
                : 'bg-[#10B981]';

              const borderStyle = isRed
                ? '!border-2 !border-[#EF4444] dark:!border-[#F87171]'
                : isYellow
                ? '!border-2 !border-[#F59E0B] dark:!border-[#FBBF24]'
                : '!border-2 !border-[#10B981] dark:!border-[#34D399]';

              const periodLabel =
                b.period_type === 'daily' ? 'Daily' : b.period_type === 'yearly' ? 'Yearly' : 'Monthly';

              return (
                <div key={b.id} className={`ledger-card p-5 space-y-4 ${borderStyle}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-display font-bold text-base text-[#0F172A]">
                          {b.category === 'all'
                            ? 'All Categories Total'
                            : formatLabel(String(b.category || '').replace(/^trip:\s*/i, ''))}
                        </h3>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#F1F5F9] dark:bg-[#1E293B] text-[#334155] dark:text-[#CBD5E1]">
                          {periodLabel} · {b.budget_month}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            isRed
                              ? 'bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]'
                              : isYellow
                              ? 'bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]'
                              : 'bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]'
                          }`}
                        >
                          {b.pace_status === 'exceeded' ? (
                            <Flame className="w-3 h-3" />
                          ) : isRed || isYellow ? (
                            <AlertTriangle className="w-3 h-3" />
                          ) : (
                            <CheckCircle2 className="w-3 h-3" />
                          )}
                          <span>
                            {b.pace_status === 'exceeded'
                              ? 'Limit Exceeded'
                              : isRed
                              ? 'Near Limit'
                              : isYellow
                              ? 'Midway'
                              : 'Safe'}
                          </span>
                        </span>
                      </div>
                      <p className="text-[11px] text-[#64748B] mt-0.5">
                        Alert At: {b.alert_threshold_pct}% · {b.days_remaining} day(s) left
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEdit(b)}
                        title="Edit Budget"
                        className="p-1.5 rounded-lg border border-[#E2E8F0] hover:bg-[#F1F5F9] text-[#475569]"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(b)}
                        title="Delete Budget"
                        className="p-1.5 rounded-lg border border-[#FECACA] text-[#DC2626] hover:bg-[#FEF2F2]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* 三色进度条 */}
                  <div className="space-y-1.5">
                    <div className="flex items-baseline justify-between text-xs tabular-nums">
                      <span className="font-bold text-[#0F172A]">
                        {formatCurrency(b.spent_amount, 'MYR')}
                      </span>
                      <span className="text-[#64748B]">
                        / {formatCurrency(b.monthly_limit, 'MYR')} ({b.used_pct}%)
                      </span>
                    </div>
                    <div className="w-full h-2.5 rounded-full bg-[#E2E8F0] dark:bg-[#1E293B] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                        style={{ width: `${barPct}%` }}
                      />
                    </div>
                  </div>

                  {/* 消费速率预测分析 */}
                  <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-[#E5E7EB] text-xs">
                    <div className="p-2.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
                      <div className="text-[10px] text-[#64748B] flex items-center gap-1">
                        <TrendingUp className="w-3 h-3" />
                        <span>Projected Period End</span>
                      </div>
                      <div className="font-bold text-[#0F172A] tabular-nums mt-0.5">
                        {formatCurrency(b.projected_total, 'MYR')}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
                      <div className="text-[10px] text-[#64748B]">Safe Daily Allowance</div>
                      <div className="font-bold text-[#0F172A] tabular-nums mt-0.5">
                        {formatCurrency(b.daily_safe_spend, 'MYR')}/day
                      </div>
                    </div>
                  </div>

                  {b.spent_amount > b.monthly_limit && (
                    <div className="p-2.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[11px] text-[#991B1B]">
                      Exceeded {periodLabel.toLowerCase()} limit by{' '}
                      <strong>{formatCurrency(b.spent_amount - b.monthly_limit, 'MYR')}</strong>! Notification alert sent.
                    </div>
                  )}

                  {b.notes && <p className="text-[11px] text-[#64748B] break-words">{b.notes}</p>}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 新增/编辑预算居中弹窗 */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Edit Budget Limit' : 'Set Budget Limit'}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSave} noValidate className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Category *</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className={`ledger-input text-xs ${formErrors.category ? 'ledger-input-error' : ''}`}
              >
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c === 'all' ? 'All Categories Total' : formatLabel(c)}
                  </option>
                ))}
              </select>
              {formErrors.category && <span className="field-error-text">{formErrors.category}</span>}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Period Type *</label>
              <select
                value={form.period_type}
                onChange={(e) => {
                  const nextType = e.target.value as PeriodType;
                  setForm({
                    ...form,
                    period_type: nextType,
                    budget_month: getDefaultPeriodValue(nextType),
                  });
                }}
                className="ledger-input text-xs"
              >
                <option value="daily">Daily</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                {form.period_type === 'daily'
                  ? 'Target Date *'
                  : form.period_type === 'yearly'
                  ? 'Target Year *'
                  : 'Target Month *'}
              </label>
              {form.period_type === 'daily' ? (
                <input
                  type="date"
                  value={form.budget_month}
                  onChange={(e) => setForm({ ...form, budget_month: e.target.value })}
                  className={`ledger-input text-xs ${formErrors.budget_month ? 'ledger-input-error' : ''}`}
                />
              ) : form.period_type === 'yearly' ? (
                <select
                  value={form.budget_month}
                  onChange={(e) => setForm({ ...form, budget_month: e.target.value })}
                  className={`ledger-input text-xs ${formErrors.budget_month ? 'ledger-input-error' : ''}`}
                >
                  {YEARS.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="month"
                  value={form.budget_month}
                  onChange={(e) => setForm({ ...form, budget_month: e.target.value })}
                  className={`ledger-input text-xs ${formErrors.budget_month ? 'ledger-input-error' : ''}`}
                />
              )}
              {formErrors.budget_month && (
                <span className="field-error-text">{formErrors.budget_month}</span>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                Limit Amount (MYR) *
              </label>
              <input
                type="number"
                step="0.01"
                min="1"
                value={form.monthly_limit}
                onChange={(e) => {
                  setForm({ ...form, monthly_limit: e.target.value });
                  setFormErrors((p) => ({ ...p, monthly_limit: '' }));
                }}
                placeholder="e.g. 800.00"
                className={`ledger-input text-xs ${formErrors.monthly_limit ? 'ledger-input-error' : ''}`}
              />
              {formErrors.monthly_limit && (
                <span className="field-error-text">{formErrors.monthly_limit}</span>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                Red Alert Threshold (%) *
              </label>
              <input
                type="number"
                min="10"
                max="100"
                value={form.alert_threshold_pct}
                onChange={(e) => {
                  setForm({ ...form, alert_threshold_pct: e.target.value });
                  setFormErrors((p) => ({ ...p, alert_threshold_pct: '' }));
                }}
                className={`ledger-input text-xs ${
                  formErrors.alert_threshold_pct ? 'ledger-input-error' : ''
                }`}
              />
              {formErrors.alert_threshold_pct && (
                <span className="field-error-text">{formErrors.alert_threshold_pct}</span>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Notes</label>
              <input
                type="text"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Optional spending goal note..."
                className="ledger-input text-xs"
              />
            </div>
          </div>

          {/* Custom Budget Override 开关：允许用户显式超过总收入上限 */}
          <div className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/25 p-3 space-y-1.5">
            <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-amber-800 dark:text-amber-300">
              <input
                type="checkbox"
                checked={form.is_custom_override}
                onChange={(e) => {
                  setForm({ ...form, is_custom_override: e.target.checked });
                  setFormErrors((p) => ({ ...p, monthly_limit: '' }));
                }}
                className="w-4 h-4 accent-amber-600 rounded"
              />
              <span>Custom Budget Mode (Allow Exceeding Total Income)</span>
            </label>
            <p className="text-[11px] text-amber-700/90 dark:text-amber-300/80">
              Current Total Income: {formatCurrency(summary.total_income, 'MYR')}. Leave unchecked to cap total budgets within your income.
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E5E7EB]">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary text-xs py-2">
              Cancel
            </button>
            <LoadingButton type="submit" loading={saving} loadingText="Saving..." className="text-xs py-2">
              {editingId ? 'Update Budget' : 'Save Budget'}
            </LoadingButton>
          </div>
        </form>
      </Modal>

      <AutoScheduleModal
        open={autoModalOpen}
        onClose={() => setAutoModalOpen(false)}
        moduleType="budget"
        totalIncome={summary.total_income}
        allocatedBudget={summary.total_budget}
        onChanged={() => loadBudgets(false)}
      />

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Delete Budget Limit"
        message={`Are you sure you want to delete the ${formatLabel(deleteTarget?.category)} (${deleteTarget?.period_type}) budget for ${deleteTarget?.budget_month}?`}
      />
    </AppShell>
  );
}
