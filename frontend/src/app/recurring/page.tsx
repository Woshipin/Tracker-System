/**
 * 文件说明：周期性账单与固定收支自动化页面（支持智能识别历史重复订阅、一键转周期规则、到期自动入账与 CRUD 管理）
 */
'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Repeat,
  Plus,
  RefreshCw,
  Play,
  Pause,
  Pencil,
  Trash2,
  Sparkles,
  CalendarClock,
  Zap,
  Eye,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiRequest, withMinDelay } from '@/lib/api';
import { formatCurrency, formatDate, formatLabel } from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { LoadingButton } from '@/components/LoadingButton';
import { Modal } from '@/components/Modal';
import { ConfirmDeleteModal } from '@/components/ConfirmDeleteModal';

// 判断周期规则在当前周期（日/月/年）是否已经执行过
function hasRunInCurrentPeriodClient(rule: any): boolean {
  if (!rule?.last_run_date) return false;
  const last = String(rule.last_run_date).slice(0, 10);
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const freq = String(rule.frequency || 'monthly').toLowerCase();
  if (freq === 'daily') return last === today;
  if (freq === 'monthly') return last.slice(0, 7) === today.slice(0, 7);
  if (freq === 'yearly') return last.slice(0, 4) === today.slice(0, 4);
  if (freq === 'weekly') {
    const diffDays = (new Date(`${today}T00:00:00Z`).getTime() - new Date(`${last}T00:00:00Z`).getTime()) / 86400000;
    return diffDays >= 0 && diffDays < 7;
  }
  return false;
}

const DEFAULT_CURRENCIES = ['MYR', 'USD', 'SGD', 'EUR', 'GBP', 'JPY', 'CNY', 'THB', 'AUD', 'IDR'];
const DEFAULT_PAYMENT_METHODS = ['duitnow', 'card', 'bank_transfer', 'e_wallet', 'cash', 'other'];

export default function RecurringBillsPage() {
  const { canAccessPage, refreshNotificationCount } = useAuth();
  const { showSuccess, showError } = useAlert();

  const [rules, setRules] = useState<any[]>([]);
  const [detected, setDetected] = useState<any[]>([]);
  const [expenseCategories, setExpenseCategories] = useState<string[]>(['utilities', 'dining', 'groceries', 'transport', 'other']);
  const [incomeCategories, setIncomeCategories] = useState<string[]>(['salary', 'sales', 'freelance', 'rental', 'other']);
  const [paymentMethods, setPaymentMethods] = useState<string[]>(DEFAULT_PAYMENT_METHODS);
  const [currencies, setCurrencies] = useState<string[]>(DEFAULT_CURRENCIES);
  const [lhdnTags, setLhdnTags] = useState<Array<{ tag_key: string; label: string }>>([]);
  const [summary, setSummary] = useState({
    active_rules: 0,
    monthly_committed_expense: 0,
    monthly_recurring_income: 0,
    detected_count: 0,
    daily_count: 0,
    monthly_count: 0,
    yearly_count: 0,
    daily_total: 0,
    monthly_total: 0,
    yearly_total: 0,
  });
  const [entryFilter, setEntryFilter] = useState('all');
  const [frequencyFilter, setFrequencyFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [viewRule, setViewRule] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [runningDue, setRunningDue] = useState(false);
  const [busyRuleId, setBusyRuleId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [form, setForm] = useState({
    rule_name: '',
    entry_type: 'expense',
    category: 'utilities',
    amount: '',
    currency: 'MYR',
    payment_method: 'duitnow',
    tax_relief_category: 'none',
    frequency: 'monthly',
    next_run_date: new Date().toISOString().slice(0, 10),
    auto_create: true,
    status: 'active',
    notes: '',
  });
  const [deleteTarget, setDeleteTarget] = useState<any>(null);
  const [deleting, setDeleting] = useState(false);

  const loadRules = useCallback(
    async (showToast = false) => {
      if (!canAccessPage('recurring')) {
        setLoading(false);
        return;
      }
      if (showToast) setRefreshing(true);
      try {
        const qs = new URLSearchParams();
        if (entryFilter !== 'all') qs.set('entry_type', entryFilter);
        if (frequencyFilter !== 'all') qs.set('frequency', frequencyFilter);
        if (statusFilter !== 'all') qs.set('status', statusFilter);
        const res = await apiRequest<any>(`/recurring?${qs.toString()}`);
        setRules(res.rules || []);
        setDetected(res.detected_subscriptions || []);
        if (res.summary) setSummary(res.summary);
        if (showToast) showSuccess('Recurring Bills Refreshed', 'Synced Rules & Detected Subscriptions.');
      } catch (err: any) {
        showError('Load Failed', err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [entryFilter, frequencyFilter, statusFilter, canAccessPage, showError, showSuccess]
  );

  useEffect(() => {
    loadRules(false);
  }, [loadRules]);

  useEffect(() => {
    if (!canAccessPage('recurring')) return;
    Promise.all([
      apiRequest<any>('/master/categories?module=expense').catch(() => ({ items: [] })),
      apiRequest<any>('/master/categories?module=income').catch(() => ({ items: [] })),
      apiRequest<any>('/master/payment-methods').catch(() => ({ items: [] })),
      apiRequest<any>('/master/currencies').catch(() => ({ items: [] })),
      apiRequest<any>('/master/lhdn-tags').catch(() => ({ items: [] })),
    ]).then(([expCatRes, incCatRes, pmRes, curRes, tagRes]) => {
      if (expCatRes.items?.length) setExpenseCategories(expCatRes.items.map((x: any) => x.name));
      if (incCatRes.items?.length) setIncomeCategories(incCatRes.items.map((x: any) => x.name));
      if (pmRes.items?.length) setPaymentMethods(pmRes.items.map((x: any) => x.name));
      if (curRes.items?.length) setCurrencies(curRes.items.map((x: any) => x.code));
      if (tagRes.items?.length) setLhdnTags(tagRes.items);
    });
  }, [canAccessPage]);

  const openAdd = (prefill?: any) => {
    setEditingId(null);
    setFormErrors({});
    setForm({
      rule_name: prefill?.rule_name || '',
      entry_type: prefill?.entry_type || 'expense',
      category: prefill?.category || expenseCategories[0] || 'utilities',
      amount: prefill?.estimated_amount ? String(prefill.estimated_amount) : '',
      currency: prefill?.currency || currencies[0] || 'MYR',
      payment_method: prefill?.payment_method || paymentMethods[0] || 'duitnow',
      tax_relief_category: prefill?.tax_relief_category || 'none',
      frequency: prefill?.suggested_frequency || 'monthly',
      next_run_date: prefill?.suggested_next_date || new Date().toISOString().slice(0, 10),
      auto_create: true,
      status: 'active',
      notes: prefill ? 'Converted from auto-detected subscription' : '',
    });
    setModalOpen(true);
  };

  const openEdit = (r: any) => {
    setEditingId(r.id);
    setFormErrors({});
    setForm({
      rule_name: r.rule_name,
      entry_type: r.entry_type,
      category: r.category,
      amount: String(r.amount),
      currency: r.currency || 'MYR',
      payment_method: r.payment_method || 'duitnow',
      tax_relief_category: r.tax_relief_category || 'none',
      frequency: r.frequency || 'monthly',
      next_run_date: r.next_run_date,
      auto_create: Boolean(r.auto_create),
      status: r.status || 'active',
      notes: r.notes || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const errs: Record<string, string> = {};
    if (!form.rule_name.trim()) errs.rule_name = 'Rule Name Is Required.';
    if (!form.amount || Number(form.amount) <= 0) errs.amount = 'Amount Must Be Greater Than 0.';
    if (!form.next_run_date) errs.next_run_date = 'Next Run Date Is Required.';
    setFormErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSaving(true);
    try {
      const payload = { ...form, amount: Number(form.amount) };
      const res = await withMinDelay(
        editingId
          ? apiRequest(`/recurring/${editingId}`, { method: 'PUT', body: payload })
          : apiRequest('/recurring', { method: 'POST', body: payload }),
        280
      );
      showSuccess(editingId ? 'Rule Updated' : 'Rule Created', res.message);
      setModalOpen(false);
      await loadRules(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Save Failed', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleRunNow = async (ruleId: string) => {
    if (busyRuleId) return;
    setBusyRuleId(ruleId);
    try {
      const res = await withMinDelay(apiRequest(`/recurring/${ruleId}/run-now`, { method: 'POST' }), 260);
      showSuccess('Entry Generated', res.message);
      await loadRules(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Run Failed', err.message);
    } finally {
      setBusyRuleId(null);
    }
  };

  const handleToggleStatus = async (r: any) => {
    setBusyRuleId(r.id);
    try {
      const nextStatus = r.status === 'active' ? 'paused' : 'active';
      await apiRequest(`/recurring/${r.id}`, { method: 'PUT', body: { status: nextStatus } });
      showSuccess('Status Updated', `Rule ${nextStatus === 'active' ? 'Resumed' : 'Paused'}.`);
      await loadRules(false);
    } catch (err: any) {
      showError('Update Failed', err.message);
    } finally {
      setBusyRuleId(null);
    }
  };

  const handleRunDue = async () => {
    setRunningDue(true);
    try {
      const res = await withMinDelay(apiRequest('/recurring/run-due', { method: 'POST' }), 280);
      showSuccess('Batch Check Completed', res.message);
      await loadRules(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Run Due Failed', err.message);
    } finally {
      setRunningDue(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await withMinDelay(apiRequest(`/recurring/${deleteTarget.id}`, { method: 'DELETE' }), 240);
      showSuccess('Rule Deleted', res.message);
      setDeleteTarget(null);
      await loadRules(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Delete Failed', err.message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AppShell
      title="Recurring Bills"
      subtitle="Automated Fixed Expenses, Subscriptions & Salary Rules With Smart Detection"
      requiredPageKey="recurring"
    >
      <div className="space-y-5">
        {/* KPI 汇总卡片 */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="ledger-card p-4">
            <div className="text-[11px] font-semibold uppercase text-[#64748B]">Active Rules</div>
            <div className="font-display font-bold text-2xl text-[#0F172A] mt-1 tabular-nums">
              {summary.active_rules}
            </div>
          </div>
          <div className="ledger-card p-4">
            <div className="text-[11px] font-semibold uppercase text-[#64748B]">
              Est. Monthly Fixed Bills
            </div>
            <div className="font-display font-bold text-2xl text-[#DC2626] mt-1 tabular-nums">
              {formatCurrency(summary.monthly_committed_expense, 'MYR')}
            </div>
          </div>
          <div className="ledger-card p-4">
            <div className="text-[11px] font-semibold uppercase text-[#64748B]">
              Est. Monthly Recurring Income
            </div>
            <div className="font-display font-bold text-2xl text-[#059669] mt-1 tabular-nums">
              {formatCurrency(summary.monthly_recurring_income, 'MYR')}
            </div>
          </div>
          <div className="ledger-card p-4">
            <div className="text-[11px] font-semibold uppercase text-[#64748B]">
              Detected Subscriptions
            </div>
            <div className="font-display font-bold text-2xl text-[#0F172A] mt-1 tabular-nums">
              {summary.detected_count}
            </div>
          </div>
        </div>

        {/* 年 / 月 / 日 周期分布统计卡片 */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="ledger-card p-4 flex items-center justify-between">
            <div>
              <div className="text-[11px] font-semibold uppercase text-[#64748B]">Daily Rules (日)</div>
              <div className="font-display font-bold text-xl text-[#0F172A] mt-0.5 tabular-nums">
                {summary.daily_count} Active
              </div>
            </div>
            <div className="text-right tabular-nums">
              <div className="text-[10px] text-[#64748B] uppercase">Per Day Total</div>
              <div className="font-bold text-sm text-[#0F172A]">
                {formatCurrency(summary.daily_total, 'MYR')}
              </div>
            </div>
          </div>

          <div className="ledger-card p-4 flex items-center justify-between">
            <div>
              <div className="text-[11px] font-semibold uppercase text-[#64748B]">Monthly Rules (月)</div>
              <div className="font-display font-bold text-xl text-[#0F172A] mt-0.5 tabular-nums">
                {summary.monthly_count} Active
              </div>
            </div>
            <div className="text-right tabular-nums">
              <div className="text-[10px] text-[#64748B] uppercase">Per Month Total</div>
              <div className="font-bold text-sm text-[#0F172A]">
                {formatCurrency(summary.monthly_total, 'MYR')}
              </div>
            </div>
          </div>

          <div className="ledger-card p-4 flex items-center justify-between">
            <div>
              <div className="text-[11px] font-semibold uppercase text-[#64748B]">Yearly Rules (年)</div>
              <div className="font-display font-bold text-xl text-[#0F172A] mt-0.5 tabular-nums">
                {summary.yearly_count} Active
              </div>
            </div>
            <div className="text-right tabular-nums">
              <div className="text-[10px] text-[#64748B] uppercase">Per Year Total</div>
              <div className="font-bold text-sm text-[#0F172A]">
                {formatCurrency(summary.yearly_total, 'MYR')}
              </div>
            </div>
          </div>
        </div>

        {/* 智能识别到的重复订阅建议区 */}
        {detected.length > 0 && (
          <div className="ledger-card p-5 space-y-3 border-[#93C5FD]">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#0F172A]" />
                <h2 className="font-display font-bold text-sm text-[#0F172A]">
                  Auto-Detected Recurring Subscriptions ({detected.length})
                </h2>
              </div>
              <span className="text-[11px] text-[#64748B]">
                Discovered from your PostgreSQL expense history
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {detected.map((cand, idx) => (
                <div
                  key={`${cand.rule_name}-${idx}`}
                  className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex flex-col justify-between gap-2.5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-xs text-[#0F172A]">
                        {formatLabel(cand.rule_name)}
                      </span>
                      <span className="font-bold text-xs text-[#0F172A] tabular-nums">
                        {formatCurrency(cand.estimated_amount, cand.currency)}/mo
                      </span>
                    </div>
                    <p className="text-[11px] text-[#64748B] mt-1">{cand.reason}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openAdd(cand)}
                    className="btn-secondary py-1.5 px-3 text-[11px] w-full justify-center"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Convert To Recurring Rule</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 筛选与主操作栏 */}
        <div className="ledger-card p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={entryFilter}
              onChange={(e) => setEntryFilter(e.target.value)}
              className="ledger-input py-1.5 text-xs w-40"
            >
              <option value="all">Type: All</option>
              <option value="expense">Fixed Expense</option>
              <option value="income">Fixed Income</option>
            </select>
            <select
              value={frequencyFilter}
              onChange={(e) => setFrequencyFilter(e.target.value)}
              className="ledger-input py-1.5 text-xs w-44"
            >
              <option value="all">Frequency: All</option>
              <option value="daily">Daily (日)</option>
              <option value="monthly">Monthly (月)</option>
              <option value="yearly">Yearly (年)</option>
              <option value="weekly">Weekly</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="ledger-input py-1.5 text-xs w-40"
            >
              <option value="all">Status: All</option>
              <option value="active">Active</option>
              <option value="paused">Paused</option>
            </select>
            <button
              type="button"
              onClick={() => loadRules(true)}
              disabled={refreshing}
              className="btn-secondary py-1.5 px-3 text-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E5E7EB]">
            <button type="button" onClick={() => openAdd()} className="btn-primary py-2 px-4 text-xs">
              <Plus className="w-4 h-4" />
              <span>Add Recurring Rule</span>
            </button>
            <LoadingButton
              type="button"
              variant="secondary"
              loading={runningDue}
              loadingText="Checking..."
              onClick={handleRunDue}
              className="py-2 px-4 text-xs"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Run Due Rules Now</span>
            </LoadingButton>
          </div>
        </div>

        {/* 周期规则列表 */}
        <div className="ledger-card overflow-hidden">
          {loading ? (
            <div className="p-10 text-center text-sm text-[#64748B]">Loading Recurring Rules...</div>
          ) : rules.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <CalendarClock className="w-10 h-10 text-[#94A3B8] mx-auto" />
              <div className="font-display font-bold text-base text-[#0F172A]">
                No Recurring Rules Configured Yet
              </div>
              <p className="text-xs text-[#64748B]">
                Add fixed rent, internet, Netflix, Spotify, or monthly salary rules for 1-click and automatic ledger generation.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] border-b border-[#E5E7EB] text-[11px] font-semibold text-[#64748B] uppercase">
                  <tr>
                    <th className="py-3 px-4 whitespace-nowrap">No</th>
                    <th className="py-3 px-4">Rule Name</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Frequency</th>
                    <th className="py-3 px-4">Amount</th>
                    <th className="py-3 px-4">Next Run</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {rules.map((r, idx) => (
                    <tr key={r.id} className="hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/60 transition-colors">
                      <td className="py-3 px-4 font-mono font-semibold text-[#64748B] tabular-nums whitespace-nowrap">
                        {idx + 1}
                      </td>
                      <td className="py-3 px-4 font-bold text-[#0F172A]">
                        <div>{formatLabel(r.rule_name)}</div>
                        {r.last_run_date && (
                          <div className="text-[10px] font-normal text-[#64748B]">
                            Last run: {formatDate(r.last_run_date)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            r.entry_type === 'income'
                              ? 'bg-[#ECFDF5] text-[#047857]'
                              : 'bg-[#FEF2F2] text-[#DC2626]'
                          }`}
                        >
                          {r.entry_type === 'income' ? 'Fixed Income' : 'Fixed Expense'}
                        </span>
                      </td>
                      <td className="py-3 px-4">{formatLabel(r.category)}</td>
                      <td className="py-3 px-4">{formatLabel(r.frequency)}</td>
                      <td className="py-3 px-4 font-bold tabular-nums text-[#0F172A]">
                        {formatCurrency(r.amount, r.currency)}
                      </td>
                      <td className="py-3 px-4 tabular-nums">{formatDate(r.next_run_date)}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            r.status === 'active'
                              ? 'bg-[#ECFDF5] text-[#047857]'
                              : 'bg-[#F1F5F9] text-[#475569]'
                          }`}
                        >
                          {formatLabel(r.status)}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {(() => {
                            const isPaused = r.status === 'paused';
                            const ranThisPeriod = Boolean(r.already_ran_this_period || hasRunInCurrentPeriodClient(r));
                            const runDisabled = busyRuleId === r.id || isPaused || ranThisPeriod;
                            const runLabel = isPaused
                              ? 'Paused'
                              : ranThisPeriod
                              ? r.frequency === 'daily'
                                ? 'Ran Today'
                                : r.frequency === 'yearly'
                                ? 'Ran This Year'
                                : 'Ran This Month'
                              : 'Run Now';
                            return (
                              <button
                                type="button"
                                disabled={runDisabled}
                                onClick={() => handleRunNow(r.id)}
                                className={`btn-primary py-1 px-2.5 text-[11px] ${
                                  runDisabled ? 'opacity-45 cursor-not-allowed' : ''
                                }`}
                                title={
                                  isPaused
                                    ? 'Paused rule cannot be executed'
                                    : ranThisPeriod
                                    ? `Already executed for this ${r.frequency} period`
                                    : 'Log This Entry Now'
                                }
                              >
                                <Play className="w-3 h-3" />
                                <span>{runLabel}</span>
                              </button>
                            );
                          })()}
                          <button
                            type="button"
                            onClick={() => setViewRule(r)}
                            className="btn-secondary py-1 px-2 text-[11px]"
                            title="View Details"
                          >
                            <Eye className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={busyRuleId === r.id}
                            onClick={() => handleToggleStatus(r)}
                            className="btn-secondary py-1 px-2 text-[11px]"
                            title={r.status === 'active' ? 'Pause' : 'Resume'}
                          >
                            {r.status === 'active' ? <Pause className="w-3 h-3" /> : <Repeat className="w-3 h-3" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(r)}
                            className="btn-secondary py-1 px-2 text-[11px]"
                            title="Edit"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(r)}
                            className="p-1.5 rounded-lg border border-[#FECACA] text-[#DC2626] hover:bg-[#FEF2F2]"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* 新增 / 编辑周期规则弹窗 */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Edit Recurring Rule' : 'Add Recurring Bill / Income Rule'}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSave} noValidate className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#334155] mb-1">Rule Name *</label>
              <input
                type="text"
                value={form.rule_name}
                onChange={(e) => {
                  setForm({ ...form, rule_name: e.target.value });
                  setFormErrors((p) => ({ ...p, rule_name: '' }));
                }}
                placeholder="e.g. Unifi Home Fibre, Netflix, Monthly Salary"
                className={`ledger-input text-xs ${formErrors.rule_name ? 'ledger-input-error' : ''}`}
              />
              {formErrors.rule_name && <span className="field-error-text">{formErrors.rule_name}</span>}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Entry Type</label>
              <select
                value={form.entry_type}
                onChange={(e) => {
                  const nextType = e.target.value;
                  const nextCats = nextType === 'income' ? incomeCategories : expenseCategories;
                  setForm({
                    ...form,
                    entry_type: nextType,
                    category: nextCats.includes(form.category) ? form.category : nextCats[0] || 'other',
                  });
                }}
                className="ledger-input text-xs"
              >
                <option value="expense">Fixed Expense</option>
                <option value="income">Fixed Income</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Category</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="ledger-input text-xs"
              >
                {(form.entry_type === 'income' ? incomeCategories : expenseCategories).map((c) => (
                  <option key={c} value={c}>
                    {formatLabel(c)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Amount *</label>
              <input
                type="number"
                step="0.01"
                value={form.amount}
                onChange={(e) => {
                  setForm({ ...form, amount: e.target.value });
                  setFormErrors((p) => ({ ...p, amount: '' }));
                }}
                placeholder="e.g. 129.00"
                className={`ledger-input text-xs ${formErrors.amount ? 'ledger-input-error' : ''}`}
              />
              {formErrors.amount && <span className="field-error-text">{formErrors.amount}</span>}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Currency</label>
              <select
                value={form.currency}
                onChange={(e) => setForm({ ...form, currency: e.target.value })}
                className="ledger-input text-xs"
              >
                {currencies.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Frequency</label>
              <select
                value={form.frequency}
                onChange={(e) => setForm({ ...form, frequency: e.target.value })}
                className="ledger-input text-xs"
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Next Run Date *</label>
              <input
                type="date"
                value={form.next_run_date}
                onChange={(e) => setForm({ ...form, next_run_date: e.target.value })}
                className={`ledger-input text-xs ${formErrors.next_run_date ? 'ledger-input-error' : ''}`}
              />
            </div>

            {form.entry_type === 'expense' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">Payment Method</label>
                  <select
                    value={form.payment_method}
                    onChange={(e) => setForm({ ...form, payment_method: e.target.value })}
                    className="ledger-input text-xs"
                  >
                    {paymentMethods.map((pm) => (
                      <option key={pm} value={pm}>
                        {formatLabel(pm)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">Malaysia LHDN Tax Relief Tag</label>
                  <select
                    value={form.tax_relief_category}
                    onChange={(e) => setForm({ ...form, tax_relief_category: e.target.value })}
                    className="ledger-input text-xs"
                  >
                    <option value="none">None (Non-Deductible)</option>
                    {lhdnTags
                      .filter((t) => String(t.tag_key).toLowerCase() !== 'none')
                      .map((t) => (
                        <option key={t.tag_key} value={t.tag_key}>
                          {t.label}
                        </option>
                      ))}
                  </select>
                </div>
              </>
            )}

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#334155] mb-1">Notes</label>
              <input
                type="text"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Optional note for auto-generated ledger record..."
                className="ledger-input text-xs"
              />
            </div>

            <div className="flex items-center gap-2 pt-5">
              <input
                id="auto-create-chk"
                type="checkbox"
                checked={form.auto_create}
                onChange={(e) => setForm({ ...form, auto_create: e.target.checked })}
                className="rounded"
              />
              <label htmlFor="auto-create-chk" className="text-xs font-semibold text-[#334155]">
                Auto-Create On Due Date
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E5E7EB]">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary text-xs py-2">
              Cancel
            </button>
            <LoadingButton type="submit" loading={saving} loadingText="Saving..." className="text-xs py-2">
              {editingId ? 'Update Rule' : 'Save Rule'}
            </LoadingButton>
          </div>
        </form>
      </Modal>

      {/* 查看周期规则完整详情弹窗（除 ID 外显示全部字段） */}
      <Modal
        open={Boolean(viewRule)}
        onClose={() => setViewRule(null)}
        title="Recurring Rule Details"
        subtitle={viewRule ? formatLabel(viewRule.rule_name) : ''}
        maxWidthClass="max-w-lg"
      >
        {viewRule && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1220] border border-[#E2E8F0] dark:border-[#1E293B]">
              <div>
                <div className="text-[10px] uppercase text-[#64748B] font-semibold">Rule Name</div>
                <div className="font-bold text-[#0F172A] dark:text-[#F8FAFC] mt-0.5">{formatLabel(viewRule.rule_name)}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-[#64748B] font-semibold">Entry Type</div>
                <div className="font-bold text-[#0F172A] dark:text-[#F8FAFC] mt-0.5">
                  {viewRule.entry_type === 'income' ? 'Fixed Income' : 'Fixed Expense'}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-[#64748B] font-semibold">Category</div>
                <div className="font-semibold text-[#0F172A] dark:text-[#F8FAFC] mt-0.5">{formatLabel(viewRule.category)}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-[#64748B] font-semibold">Frequency</div>
                <div className="font-semibold text-[#0F172A] dark:text-[#F8FAFC] mt-0.5">{formatLabel(viewRule.frequency)}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-[#64748B] font-semibold">Amount</div>
                <div className="font-bold text-[#0F172A] dark:text-[#F8FAFC] mt-0.5 tabular-nums">
                  {formatCurrency(viewRule.amount, viewRule.currency)}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-[#64748B] font-semibold">Currency</div>
                <div className="font-semibold text-[#0F172A] dark:text-[#F8FAFC] mt-0.5">{viewRule.currency}</div>
              </div>
              {viewRule.entry_type === 'expense' && (
                <>
                  <div>
                    <div className="text-[10px] uppercase text-[#64748B] font-semibold">Payment Method</div>
                    <div className="font-semibold text-[#0F172A] dark:text-[#F8FAFC] mt-0.5">{formatLabel(viewRule.payment_method)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-[#64748B] font-semibold">LHDN Tax Relief Tag</div>
                    <div className="font-semibold text-[#0F172A] dark:text-[#F8FAFC] mt-0.5">{formatLabel(viewRule.tax_relief_category || 'none')}</div>
                  </div>
                </>
              )}
              <div>
                <div className="text-[10px] uppercase text-[#64748B] font-semibold">Next Run Date</div>
                <div className="font-semibold text-[#0F172A] dark:text-[#F8FAFC] mt-0.5 tabular-nums">{formatDate(viewRule.next_run_date)}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-[#64748B] font-semibold">Last Run Date</div>
                <div className="font-semibold text-[#0F172A] dark:text-[#F8FAFC] mt-0.5 tabular-nums">
                  {viewRule.last_run_date ? formatDate(viewRule.last_run_date) : 'Never Run Yet'}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-[#64748B] font-semibold">Status</div>
                <div className="font-bold text-[#0F172A] dark:text-[#F8FAFC] mt-0.5">{formatLabel(viewRule.status)}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-[#64748B] font-semibold">Auto-Create On Due Date</div>
                <div className="font-semibold text-[#0F172A] dark:text-[#F8FAFC] mt-0.5">{viewRule.auto_create ? 'Enabled' : 'Disabled'}</div>
              </div>
              <div className="sm:col-span-2">
                <div className="text-[10px] uppercase text-[#64748B] font-semibold">Notes</div>
                <div className="text-[#334155] dark:text-[#CBD5E1] mt-0.5">{viewRule.notes || '—'}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-[#64748B] font-semibold">Created At</div>
                <div className="text-[#64748B] mt-0.5 tabular-nums">
                  {viewRule.created_at ? new Date(viewRule.created_at).toLocaleString() : '—'}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-[#64748B] font-semibold">Updated At</div>
                <div className="text-[#64748B] mt-0.5 tabular-nums">
                  {viewRule.updated_at ? new Date(viewRule.updated_at).toLocaleString() : '—'}
                </div>
              </div>
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={() => setViewRule(null)} className="btn-secondary text-xs py-2 px-4">
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Delete Recurring Rule"
        message={`Delete recurring rule "${formatLabel(deleteTarget?.rule_name)}"?`}
      />
    </AppShell>
  );
}
