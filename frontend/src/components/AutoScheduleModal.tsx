/**
 * 文件说明：近全屏 Set Auto 定时自动化管理弹窗（统一服务于 Expense / Income / Budget 三大模块）
 * 功能：按当前 user_id 展示对应模块的 Auto 规则，支持设置 Start Date / End Date、是否开启 Auto（默认开启）、
 * 筛选 Auto ON / Auto OFF / From~To 日期 / 频率、一键切换开关、立即执行与 Budget 总收入上限校验（支持 Custom 超额模式）。
 */
'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Edit3,
  PauseCircle,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  RotateCcw,
  Search,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useAlert } from './AlertProvider';
import { LoadingButton } from './LoadingButton';

export type AutoModuleType = 'expense' | 'income' | 'budget';

interface AutoRule {
  id: string;
  rule_name: string;
  entry_type: AutoModuleType;
  category: string;
  amount: number;
  currency: string;
  payment_method: string;
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
  start_date: string;
  end_date: string | null;
  next_run_date: string;
  last_run_date: string | null;
  auto_create: boolean;
  status: 'active' | 'paused';
  alert_threshold_pct?: number;
  is_custom_budget?: boolean;
  notes: string;
  already_ran_this_period?: boolean;
}

interface AutoScheduleModalProps {
  open: boolean;
  onClose: () => void;
  moduleType: AutoModuleType;
  onChanged?: () => void;
  totalIncome?: number;
  allocatedBudget?: number;
}

const DEFAULT_CATEGORIES: Record<AutoModuleType, string[]> = {
  expense: ['dining', 'groceries', 'transport', 'utilities', 'housing', 'health', 'shopping', 'education', 'entertainment', 'other'],
  income: ['salary', 'freelance', 'sales', 'investment', 'rental', 'bonus', 'refund', 'other'],
  budget: ['all', 'dining', 'groceries', 'transport', 'utilities', 'housing', 'health', 'shopping', 'education', 'entertainment', 'other'],
};

const MODULE_META: Record<AutoModuleType, { title: string; subtitle: string; amountLabel: string; namePlaceholder: string }> = {
  expense: {
    title: 'Auto Expense Schedules',
    subtitle: 'Manage your recurring fixed expenses with Start/End dates and Auto ON/OFF control.',
    amountLabel: 'Amount',
    namePlaceholder: 'e.g. House Rent, Unifi Fibre, Netflix',
  },
  income: {
    title: 'Auto Income Schedules',
    subtitle: 'Manage your recurring fixed salary or income streams with Start/End dates and Auto ON/OFF control.',
    amountLabel: 'Amount',
    namePlaceholder: 'e.g. Monthly Salary, Studio Rental Income',
  },
  budget: {
    title: 'Auto Budget Schedules',
    subtitle: 'Automatically renew category budgets on schedule with Start/End dates and optional Custom Income Override.',
    amountLabel: 'Budget Limit (MYR)',
    namePlaceholder: 'e.g. Monthly Dining Budget, Groceries Cap',
  },
};

export function AutoScheduleModal({
  open,
  onClose,
  moduleType,
  onChanged,
  totalIncome = 0,
  allocatedBudget = 0,
}: AutoScheduleModalProps) {
  const { showSuccess, showError } = useAlert();
  const meta = MODULE_META[moduleType];
  const today = new Date().toISOString().slice(0, 10);

  const [rules, setRules] = useState<AutoRule[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [runningDue, setRunningDue] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // 筛选状态（支持 Auto ON / Auto OFF / 频率 / From ~ To 日期区间 / 搜索）
  const [search, setSearch] = useState('');
  const [autoFilter, setAutoFilter] = useState<'all' | 'auto' | 'manual'>('all');
  const [freqFilter, setFreqFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // 主数据下拉选项
  const [categories, setCategories] = useState<string[]>(DEFAULT_CATEGORIES[moduleType]);
  const [paymentMethods, setPaymentMethods] = useState<string[]>(['duitnow', 'bank_transfer', 'card', 'ewallet', 'cash']);
  const [currencies, setCurrencies] = useState<string[]>(['MYR', 'USD', 'SGD', 'EUR', 'GBP', 'JPY', 'CNY', 'THB']);

  // 新增/编辑表单状态（默认 auto_create = true）
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [ruleName, setRuleName] = useState('');
  const [category, setCategory] = useState(DEFAULT_CATEGORIES[moduleType][0]);
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('MYR');
  const [paymentMethod, setPaymentMethod] = useState('duitnow');
  const [frequency, setFrequency] = useState<'daily' | 'weekly' | 'monthly' | 'yearly'>('monthly');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState('');
  const [autoEnabled, setAutoEnabled] = useState(true);
  const [alertPct, setAlertPct] = useState('80');
  const [isCustomBudget, setIsCustomBudget] = useState(false);
  const [notes, setNotes] = useState('');

  const loadRules = useCallback(async () => {
    if (!open) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      qs.set('entry_type', moduleType);
      if (autoFilter !== 'all') qs.set('auto_create', autoFilter);
      if (freqFilter !== 'all') qs.set('frequency', freqFilter);
      if (search.trim()) qs.set('search', search.trim());
      if (fromDate) qs.set('start_date', fromDate);
      if (toDate) qs.set('end_date', toDate);

      const res = await apiRequest<{ rules: AutoRule[] }>(`/recurring?${qs.toString()}`);
      setRules(res.rules || []);
    } catch (err: any) {
      showError('Load Auto Schedules Failed', err.message);
    } finally {
      setLoading(false);
    }
  }, [open, moduleType, autoFilter, freqFilter, search, fromDate, toDate, showError]);

  useEffect(() => {
    if (!open) return;
    loadRules();
  }, [open, loadRules]);

  useEffect(() => {
    if (!open) return;
    const catMod = moduleType === 'income' ? 'income' : 'expense';
    Promise.all([
      apiRequest<any>(`/master/categories?module=${catMod}`).catch(() => ({ items: [] })),
      apiRequest<any>('/master/payment-methods').catch(() => ({ items: [] })),
      apiRequest<any>('/master/currencies').catch(() => ({ items: [] })),
    ]).then(([catRes, pmRes, curRes]) => {
      if (catRes.items?.length) {
        const list = catRes.items.map((c: any) => String(c.name).toLowerCase());
        setCategories(moduleType === 'budget' ? ['all', ...list.filter((x: string) => x !== 'all')] : list);
      }
      if (pmRes.items?.length) setPaymentMethods(pmRes.items.map((p: any) => String(p.name).toLowerCase()));
      if (curRes.items?.length) setCurrencies(curRes.items.map((c: any) => String(c.code).toUpperCase()));
    });
  }, [open, moduleType]);

  const resetForm = () => {
    setEditingId(null);
    setRuleName('');
    setCategory(categories[0] || DEFAULT_CATEGORIES[moduleType][0]);
    setAmount('');
    setCurrency('MYR');
    setPaymentMethod(paymentMethods[0] || 'duitnow');
    setFrequency('monthly');
    setStartDate(today);
    setEndDate('');
    setAutoEnabled(true);
    setAlertPct('80');
    setIsCustomBudget(false);
    setNotes('');
  };

  const openCreateForm = () => {
    resetForm();
    setShowForm(true);
  };

  const openEditForm = (r: AutoRule) => {
    setEditingId(r.id);
    setRuleName(r.rule_name);
    setCategory(r.category);
    setAmount(String(r.amount));
    setCurrency(r.currency || 'MYR');
    setPaymentMethod(r.payment_method || 'duitnow');
    setFrequency(r.frequency || 'monthly');
    setStartDate(r.start_date || r.next_run_date || today);
    setEndDate(r.end_date || '');
    setAutoEnabled(Boolean(r.auto_create && r.status === 'active'));
    setAlertPct(String(r.alert_threshold_pct || 80));
    setIsCustomBudget(Boolean(r.is_custom_budget));
    setNotes(r.notes || '');
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const numAmt = Number(amount);
    if (!ruleName.trim()) {
      showError('Missing Name', 'Please enter a schedule name.');
      return;
    }
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      showError('Invalid Amount', 'Amount must be greater than 0.');
      return;
    }
    if (endDate && startDate && endDate < startDate) {
      showError('Invalid Date Range', 'End Date cannot be earlier than Start Date.');
      return;
    }
    // Budget 模式下校验默认不可超过总收入，除非勾选 Custom Override
    if (moduleType === 'budget' && !isCustomBudget && totalIncome > 0 && numAmt > totalIncome) {
      showError(
        'Exceeds Total Income',
        `Auto Budget (MYR ${numAmt.toFixed(2)}) exceeds your Total Income (MYR ${totalIncome.toFixed(2)}). Enable "Custom Budget (Allow Exceeding Income)" to proceed.`
      );
      return;
    }

    setSaving(true);
    try {
      const payload = {
        rule_name: ruleName.trim(),
        entry_type: moduleType,
        category,
        amount: numAmt,
        currency: moduleType === 'budget' ? 'MYR' : currency,
        payment_method: paymentMethod,
        frequency,
        start_date: startDate || today,
        end_date: endDate || null,
        next_run_date: startDate || today,
        auto_create: autoEnabled,
        status: autoEnabled ? 'active' : 'paused',
        alert_threshold_pct: Number(alertPct) || 80,
        is_custom_budget: moduleType === 'budget' ? isCustomBudget : false,
        notes: notes.trim(),
      };

      if (editingId) {
        await apiRequest(`/recurring/${editingId}`, { method: 'PUT', body: payload });
        showSuccess('Auto Schedule Updated', 'Your auto schedule has been saved.');
      } else {
        await apiRequest('/recurring', { method: 'POST', body: payload });
        showSuccess('Auto Schedule Created', 'New auto schedule saved to database.');
      }
      setShowForm(false);
      resetForm();
      await loadRules();
      onChanged?.();
    } catch (err: any) {
      showError('Save Failed', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleAuto = async (r: AutoRule) => {
    const nextAuto = !(r.auto_create && r.status === 'active');
    setTogglingId(r.id);
    try {
      await apiRequest(`/recurring/${r.id}`, {
        method: 'PUT',
        body: { auto_create: nextAuto, status: nextAuto ? 'active' : 'paused' },
      });
      showSuccess(nextAuto ? 'Auto Enabled' : 'Auto Paused', `${r.rule_name} is now ${nextAuto ? 'Auto ON' : 'Auto OFF'}.`);
      await loadRules();
      onChanged?.();
    } catch (err: any) {
      showError('Update Failed', err.message);
    } finally {
      setTogglingId(null);
    }
  };

  const handleRunNow = async (r: AutoRule) => {
    setRunningId(r.id);
    try {
      await apiRequest(`/recurring/${r.id}/run-now`, { method: 'POST' });
      showSuccess('Executed Now', `Generated ${moduleType} record for ${r.rule_name}.`);
      await loadRules();
      onChanged?.();
    } catch (err: any) {
      showError('Execution Failed', err.message);
    } finally {
      setRunningId(null);
    }
  };

  const handleRunDue = async () => {
    setRunningDue(true);
    try {
      const res = await apiRequest<{ message: string }>('/recurring/run-due', { method: 'POST' });
      showSuccess('Due Schedules Processed', res.message);
      await loadRules();
      onChanged?.();
    } catch (err: any) {
      showError('Run Due Failed', err.message);
    } finally {
      setRunningDue(false);
    }
  };

  const handleDelete = async (r: AutoRule) => {
    if (!window.confirm(`Delete auto schedule "${r.rule_name}"?`)) return;
    try {
      await apiRequest(`/recurring/${r.id}`, { method: 'DELETE' });
      showSuccess('Deleted', 'Auto schedule removed.');
      await loadRules();
      onChanged?.();
    } catch (err: any) {
      showError('Delete Failed', err.message);
    }
  };

  const stats = useMemo(() => {
    const autoCount = rules.filter((r) => r.auto_create && r.status === 'active').length;
    const offCount = rules.length - autoCount;
    const totalAmt = rules
      .filter((r) => r.auto_create && r.status === 'active')
      .reduce((s, r) => s + Number(r.amount || 0), 0);
    return { total: rules.length, autoCount, offCount, totalAmt };
  }, [rules]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <div className="w-[96vw] max-w-[1440px] h-[92vh] bg-white dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* 1. 顶部标题栏 */}
        <div className="px-4 sm:px-6 py-4 border-b border-[#E2E8F0] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Repeat className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-[#0F172A] dark:text-[#F8FAFC] break-words">
                {meta.title}
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] break-words">{meta.subtitle}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <LoadingButton
              type="button"
              loading={runningDue}
              loadingText="Running..."
              onClick={handleRunDue}
              className="btn-secondary py-2 px-3 text-xs"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Run Due Now</span>
            </LoadingButton>
            <button type="button" onClick={openCreateForm} className="btn-primary py-2 px-3.5 text-xs">
              <Plus className="w-3.5 h-3.5" />
              <span>New Auto Rule</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-[#64748B] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B]"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* 2. 主滚动内容区 */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {/* 汇总统计卡片 */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="ledger-card p-3.5">
              <p className="text-[11px] font-semibold text-[#64748B] uppercase">Total Schedules</p>
              <p className="text-xl font-bold text-[#0F172A] dark:text-[#F8FAFC] mt-1">{stats.total}</p>
            </div>
            <div className="ledger-card p-3.5">
              <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 uppercase">Auto ON (Active)</p>
              <p className="text-xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">{stats.autoCount}</p>
            </div>
            <div className="ledger-card p-3.5">
              <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 uppercase">Auto OFF (Paused)</p>
              <p className="text-xl font-bold text-amber-600 dark:text-amber-400 mt-1">{stats.offCount}</p>
            </div>
            <div className="ledger-card p-3.5">
              <p className="text-[11px] font-semibold text-[#64748B] uppercase">Active Total</p>
              <p className="text-xl font-bold text-[#0F172A] dark:text-[#F8FAFC] mt-1">
                RM {stats.totalAmt.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </p>
            </div>
          </div>

          {/* Budget 总收入上限参考提示 */}
          {moduleType === 'budget' && (
            <div className="rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/70 dark:bg-indigo-950/30 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-indigo-900 dark:text-indigo-200">
                Total Income: <strong>RM {totalIncome.toLocaleString('en-MY', { minimumFractionDigits: 2 })}</strong> · Current Allocated Budgets:{' '}
                <strong>RM {allocatedBudget.toLocaleString('en-MY', { minimumFractionDigits: 2 })}</strong>
              </span>
              <span className="text-indigo-700 dark:text-indigo-300">
                Default limit cannot exceed Total Income unless Custom Budget Override is enabled.
              </span>
            </div>
          )}

          {/* 新增/编辑 Auto 表单 */}
          {showForm && (
            <form
              onSubmit={handleSave}
              className="rounded-2xl border-2 border-indigo-200 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-950/20 p-4 sm:p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F8FAFC]">
                  {editingId ? 'Edit Auto Schedule' : `Add New Auto ${moduleType.charAt(0).toUpperCase() + moduleType.slice(1)}`}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    resetForm();
                  }}
                  className="text-xs font-semibold text-[#64748B] hover:text-[#0F172A] dark:hover:text-white"
                >
                  Cancel
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">Schedule Name *</label>
                  <input
                    type="text"
                    required
                    value={ruleName}
                    onChange={(e) => setRuleName(e.target.value)}
                    placeholder={meta.namePlaceholder}
                    className="ledger-input text-xs py-2"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">Category *</label>
                  <select value={category} onChange={(e) => setCategory(e.target.value)} className="ledger-input text-xs py-2">
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {c === 'all' ? 'All Categories' : c.charAt(0).toUpperCase() + c.slice(1)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">{meta.amountLabel} *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0.00"
                    className="ledger-input text-xs py-2"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">Frequency *</label>
                  <select
                    value={frequency}
                    onChange={(e) => setFrequency(e.target.value as any)}
                    className="ledger-input text-xs py-2"
                  >
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                    <option value="yearly">Yearly</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">Start Date *</label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="ledger-input text-xs py-2"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">
                    End Date <span className="font-normal text-[#64748B]">(Optional)</span>
                  </label>
                  <input
                    type="date"
                    value={endDate}
                    min={startDate || undefined}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="ledger-input text-xs py-2"
                  />
                </div>

                {moduleType !== 'budget' ? (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">Currency</label>
                      <select value={currency} onChange={(e) => setCurrency(e.target.value)} className="ledger-input text-xs py-2">
                        {currencies.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">Payment Method</label>
                      <select
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value)}
                        className="ledger-input text-xs py-2"
                      >
                        {paymentMethods.map((p) => (
                          <option key={p} value={p}>
                            {p.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase())}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">Alert Threshold (%)</label>
                    <input
                      type="number"
                      min="10"
                      max="100"
                      value={alertPct}
                      onChange={(e) => setAlertPct(e.target.value)}
                      className="ledger-input text-xs py-2"
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                  <input
                    type="checkbox"
                    checked={autoEnabled}
                    onChange={(e) => setAutoEnabled(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600 rounded"
                  />
                  <span>Enable Auto Execution (Default: Auto ON)</span>
                </label>

                {moduleType === 'budget' && (
                  <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-amber-700 dark:text-amber-300">
                    <input
                      type="checkbox"
                      checked={isCustomBudget}
                      onChange={(e) => setIsCustomBudget(e.target.checked)}
                      className="w-4 h-4 accent-amber-600 rounded"
                    />
                    <span>Custom Budget Mode (Allow Exceeding Total Income)</span>
                  </label>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">Notes</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional schedule details..."
                  className="ledger-input text-xs py-2"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    resetForm();
                  }}
                  className="btn-secondary py-2 px-4 text-xs"
                >
                  Cancel
                </button>
                <LoadingButton type="submit" loading={saving} loadingText="Saving..." className="btn-primary py-2 px-5 text-xs">
                  {editingId ? 'Save Changes' : 'Create Auto Schedule'}
                </LoadingButton>
              </div>
            </form>
          )}

          {/* 3. Modal 内筛选栏（清晰区分 Auto ON / Auto OFF + From ~ To） */}
          <div className="ledger-card p-3.5 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[180px] sm:max-w-[260px]">
              <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search schedule name or category..."
                className="ledger-input pl-9 py-2 text-xs"
              />
            </div>

            <select
              value={autoFilter}
              onChange={(e) => setAutoFilter(e.target.value as any)}
              className="ledger-input w-full sm:w-auto min-w-[155px] py-2 text-xs"
            >
              <option value="all">Auto Status: All</option>
              <option value="auto">Auto ON (Active)</option>
              <option value="manual">Auto OFF (Paused)</option>
            </select>

            <select
              value={freqFilter}
              onChange={(e) => setFreqFilter(e.target.value)}
              className="ledger-input w-full sm:w-auto min-w-[140px] py-2 text-xs"
            >
              <option value="all">Frequency: All</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>

            <div className="flex items-center gap-1.5 w-full sm:w-auto">
              <span className="text-[11px] font-semibold text-[#64748B]">From</span>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="ledger-input flex-1 sm:w-auto py-2 text-xs"
              />
            </div>

            <div className="flex items-center gap-1.5 w-full sm:w-auto">
              <span className="text-[11px] font-semibold text-[#64748B]">To</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="ledger-input flex-1 sm:w-auto py-2 text-xs"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                setSearch('');
                setAutoFilter('all');
                setFreqFilter('all');
                setFromDate('');
                setToDate('');
              }}
              className="btn-secondary py-2 px-3 text-xs"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>

            <button type="button" onClick={loadRules} disabled={loading} className="btn-secondary py-2 px-3 text-xs">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          {/* 4. 规则列表表格（全内容显示，无覆盖与截断） */}
          <div className="ledger-card overflow-hidden">
            {loading ? (
              <div className="p-10 text-center text-xs text-[#64748B]">Loading auto schedules...</div>
            ) : rules.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <CalendarClock className="w-10 h-10 mx-auto text-[#94A3B8]" />
                <p className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">No Auto Schedules Found</p>
                <p className="text-xs text-[#64748B]">
                  Click <strong>New Auto Rule</strong> above to create an automatic {moduleType} schedule.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#1E293B]/60 text-[#475569] dark:text-[#94A3B8]">
                      <th className="py-3 px-4 font-semibold">No</th>
                      <th className="py-3 px-4 font-semibold">Schedule Name & Category</th>
                      <th className="py-3 px-4 font-semibold">Amount</th>
                      <th className="py-3 px-4 font-semibold">Frequency</th>
                      <th className="py-3 px-4 font-semibold">Start → End Date</th>
                      <th className="py-3 px-4 font-semibold">Next Run</th>
                      <th className="py-3 px-4 font-semibold">Auto Status</th>
                      <th className="py-3 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9] dark:divide-[#1E293B]">
                    {rules.map((r, idx) => {
                      const isAutoOn = Boolean(r.auto_create && r.status === 'active');
                      return (
                        <tr key={r.id} className="hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/40">
                          <td className="py-3 px-4 text-[#64748B] font-medium">{idx + 1}</td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-[#0F172A] dark:text-[#F8FAFC] capitalize break-words">{r.rule_name}</p>
                            <p className="text-[11px] text-[#64748B] capitalize">
                              {r.category}
                              {r.is_custom_budget ? ' · Custom Override' : ''}
                              {r.notes ? ` · ${r.notes}` : ''}
                            </p>
                          </td>
                          <td className="py-3 px-4 font-bold text-[#0F172A] dark:text-[#F8FAFC] whitespace-nowrap">
                            {r.currency} {Number(r.amount || 0).toLocaleString('en-MY', { minimumFractionDigits: 2 })}
                          </td>
                          <td className="py-3 px-4 capitalize whitespace-nowrap">{r.frequency}</td>
                          <td className="py-3 px-4 whitespace-nowrap text-[#475569] dark:text-[#CBD5E1]">
                            {r.start_date || r.next_run_date} → {r.end_date || 'Ongoing'}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap font-medium">{r.next_run_date}</td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <button
                              type="button"
                              disabled={togglingId === r.id}
                              onClick={() => handleToggleAuto(r)}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold transition ${
                                isAutoOn
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                              }`}
                            >
                              {isAutoOn ? <CheckCircle2 className="w-3.5 h-3.5" /> : <PauseCircle className="w-3.5 h-3.5" />}
                              <span>{isAutoOn ? 'Auto ON' : 'Auto OFF'}</span>
                            </button>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={!isAutoOn || runningId === r.id || r.already_ran_this_period}
                                onClick={() => handleRunNow(r)}
                                title={r.already_ran_this_period ? 'Already ran this period' : 'Run Now'}
                                className="btn-secondary py-1.5 px-2.5 text-[11px] disabled:opacity-40"
                              >
                                <Play className="w-3 h-3" />
                                <span>{r.already_ran_this_period ? 'Ran' : 'Run'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditForm(r)}
                                className="btn-secondary py-1.5 px-2 text-[11px]"
                                title="Edit"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(r)}
                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                title="Delete"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
