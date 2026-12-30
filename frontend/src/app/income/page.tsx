/**
 * 文件说明：收入记录页面（含多产品销售 Items Line、左下方 Add & AI Scan 按钮、Refresh 按钮、服务端分页与居中弹窗）
 */
'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Plus, Pencil, Trash2, Eye, Repeat, Play, Pause } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiRequest, withMinDelay } from '@/lib/api';
import { formatCurrency, formatDate, formatDateTime, formatLabel, formatTime } from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { LoadingButton } from '@/components/LoadingButton';
import { PaginationBar } from '@/components/Pagination';
import { FilterBar } from '@/components/FilterBar';
import { ConfirmDeleteModal } from '@/components/ConfirmDeleteModal';
import { Modal } from '@/components/Modal';

interface IncomeCategoryOption {
  id: string;
  name: string;
  is_system_default: boolean;
}

interface IncomeLineItem {
  id?: string;
  items_name: string;
  quantity: number | string;
  original_price: number | string;
  tax: number | string;
  total_price: number;
}

interface IncomeRecord {
  id: string;
  income_name: string;
  category: string;
  reference: string;
  date: string;
  time: string;
  original_total_price: number;
  total_tax: number;
  total_amount: number;
  source?: string;
  entry_source?: string;
  currency: string;
  exchange_rate?: number;
  base_amount_myr?: number;
  notes: string;
  created_at?: string;
  updated_at?: string;
  items_line: IncomeLineItem[];
}

function nowTimeStr() {
  return new Date().toTimeString().slice(0, 8);
}

export default function IncomePage() {
  const { user, canAccessPage, refreshUser, refreshNotificationCount } = useAuth();
  const { showSuccess, showError } = useAlert();
  const fileRef = useRef<HTMLInputElement | null>(null);

  // 1. 列表与服务端分页状态
  const [records, setRecords] = useState<IncomeRecord[]>([]);
  const [dbIncomeCategories, setDbIncomeCategories] = useState<IncomeCategoryOption[]>([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 25, total_pages: 1 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [scanning, setScanning] = useState(false);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [month, setMonth] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);

  const [viewRecord, setViewRecord] = useState<IncomeRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<IncomeRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // 1b. 固定月薪 / 周期性收入规则状态
  const [fixedIncomeRules, setFixedIncomeRules] = useState<any[]>([]);
  const [fixedModalOpen, setFixedModalOpen] = useState(false);
  const [savingFixed, setSavingFixed] = useState(false);
  const [fixedBusyId, setFixedBusyId] = useState<string | null>(null);
  const [fixedForm, setFixedForm] = useState({
    title: 'Monthly Salary',
    category: 'salary',
    amount: '',
    frequency: 'monthly',
    next_run_date: new Date().toISOString().slice(0, 10),
    notes: '',
  });
  const [form, setForm] = useState({
    income_name: '',
    category: 'sales',
    reference: '',
    date: new Date().toISOString().slice(0, 10),
    time: nowTimeStr(),
    total_amount: '',
    notes: '',
    items_line: [
      { items_name: '', quantity: 1, original_price: 0, tax: 0, total_price: 0 },
    ] as IncomeLineItem[],
  });

  useEffect(() => {
    apiRequest<{ items: IncomeCategoryOption[] }>('/master/categories?module=income')
      .then((res) => setDbIncomeCategories(res.items || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  // 2. 分页加载收入数据
  const loadIncome = useCallback(
    async (showToast = false) => {
      if (!canAccessPage('income')) {
        setLoading(false);
        return;
      }
      if (showToast) setRefreshing(true);
      try {
        const qs = new URLSearchParams();
        qs.set('page', String(page));
        qs.set('limit', '25');
        if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
        if (category !== 'all') qs.set('category', category);
        if (month) qs.set('month', month);
        if (startDate) qs.set('startDate', startDate);
        if (endDate) qs.set('endDate', endDate);

        const [res, recRes] = await Promise.all([
          apiRequest<{ income: IncomeRecord[]; pagination: any }>(`/income?${qs.toString()}`),
          apiRequest<{ rules: any[] }>('/recurring?entry_type=income').catch(() => ({ rules: [] })),
        ]);
        setRecords(res.income || []);
        setFixedIncomeRules((recRes.rules || []).filter((r: any) => r.entry_type === 'income'));
        if (res.pagination) setPagination(res.pagination);
        if (showToast) showSuccess('Income Refreshed', 'Income Records Synced With Database.');
      } catch (err: any) {
        showError('Failed To Load Income', err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [canAccessPage, page, debouncedSearch, category, month, startDate, endDate, showError, showSuccess]
  );

  useEffect(() => {
    loadIncome(false);
  }, [loadIncome]);

  // 2b. 监听 AI 助手 Function Calling 更新收入事件并自动刷新
  useEffect(() => {
    const onAiUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail?.modules || detail.modules.includes('income')) {
        loadIncome(false);
      }
    };
    window.addEventListener('tracker:ledger-updated', onAiUpdated);
    return () => window.removeEventListener('tracker:ledger-updated', onAiUpdated);
  }, [loadIncome]);

  // 3. AI 收入单据扫描
  const handleAiScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || scanning) return;
    setScanning(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('autoSave', 'true');
      const res = await apiRequest('/income/ai-scan', {
        method: 'POST',
        body: fd,
        isFormData: true,
      });
      showSuccess('AI Income Slip Saved', res.message);
      await refreshUser();
      await loadIncome(false);
    } catch (err: any) {
      showError('AI Slip Scan Failed', err.message);
    } finally {
      setScanning(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  // 4. 打开新增 / 编辑弹窗
  const openAdd = () => {
    setEditingId(null);
    setErrors({});
    setForm({
      income_name: '',
      category: 'sales',
      reference: '',
      date: new Date().toISOString().slice(0, 10),
      time: nowTimeStr(),
      total_amount: '',
      notes: '',
      items_line: [{ items_name: '', quantity: 1, original_price: '', tax: '', total_price: 0 }],
    });
    setModalOpen(true);
  };

  const openEdit = (r: IncomeRecord) => {
    setEditingId(r.id);
    setErrors({});
    setForm({
      income_name: formatLabel(r.income_name),
      category: r.category,
      reference: r.reference ? r.reference.toUpperCase() : '',
      date: r.date,
      time: r.time || nowTimeStr(),
      total_amount: String(r.total_amount),
      notes: r.notes || '',
      items_line:
        r.items_line.length > 0
          ? r.items_line.map((it) => ({ ...it, items_name: formatLabel(it.items_name) }))
          : [{ items_name: '', quantity: 1, original_price: '', tax: '', total_price: 0 }],
    });
    setModalOpen(true);
  };

  // 5. 更新明细行并自动计算总价（允许输入过程中删除 0）
  const updateItem = (idx: number, key: keyof IncomeLineItem, val: string) => {
    setForm((prev) => {
      const next = [...prev.items_line];
      const item = { ...next[idx] };
      if (key === 'items_name') item.items_name = val;
      if (key === 'quantity') item.quantity = val;
      if (key === 'original_price') item.original_price = val;
      if (key === 'tax') item.tax = val;
      const qtyNum = Math.max(0, Number(item.quantity || 0));
      const origNum = Number(item.original_price || 0);
      const taxNum = Number(item.tax || 0);
      item.total_price = Number((qtyNum * origNum + taxNum).toFixed(2));
      next[idx] = item;
      return { ...prev, items_line: next };
    });
    if (errors.items_line) setErrors((p) => ({ ...p, items_line: '' }));
  };

  const validItems = form.items_line.filter((it) => it.items_name.trim().length > 0);
  const itemsOriginalSum = Number(
    validItems.reduce((s, it) => s + Number(it.quantity || 0) * Number(it.original_price || 0), 0).toFixed(2)
  );
  const itemsTaxSum = Number(validItems.reduce((s, it) => s + Number(it.tax || 0), 0).toFixed(2));
  const itemsGrandTotal = Number(validItems.reduce((s, it) => s + Number(it.total_price || 0), 0).toFixed(2));

  // 6. 表单红框验证
  const validate = () => {
    const next: Record<string, string> = {};
    if (!form.income_name.trim()) next.income_name = 'Income Name Is Required.';
    if (!form.date) next.date = 'Date Is Required.';
    if (!form.time) next.time = 'Time Is Required.';
    if (validItems.length === 0 && (!form.total_amount || Number(form.total_amount) <= 0)) {
      next.total_amount = 'Enter A Positive Total Amount Or Add At Least One Line Item.';
    }
    if (
      validItems.some(
        (it) => Number(it.quantity || 0) <= 0 || Number(it.original_price || 0) < 0 || Number(it.tax || 0) < 0
      )
    ) {
      next.items_line = 'Each Line Item Must Have Quantity > 0 And Non-Negative Price/Tax.';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  // 7. 保存收入至后端（全小写字段）
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !validate()) return;
    setSaving(true);
    try {
      const payload = {
        income_name: form.income_name.trim().toLowerCase(),
        category: form.category.toLowerCase(),
        reference: form.reference.trim().toLowerCase(),
        date: form.date,
        time: form.time,
        original_total_price: validItems.length > 0 ? itemsOriginalSum : Number(form.total_amount || 0),
        total_tax: validItems.length > 0 ? itemsTaxSum : 0,
        total_amount: validItems.length > 0 ? itemsGrandTotal : Number(form.total_amount || 0),
        notes: form.notes.trim().toLowerCase(),
        items_line: validItems.map((it) => ({
          items_name: it.items_name.trim().toLowerCase(),
          quantity: Math.max(1, Math.round(Number(it.quantity || 1))),
          original_price: Number(it.original_price || 0),
          tax: Number(it.tax || 0),
          total_price: Number(it.total_price || 0),
        })),
      };

      if (editingId) {
        const res = await withMinDelay(apiRequest(`/income/${editingId}`, { method: 'PUT', body: payload }), 300);
        showSuccess('Income Updated', res.message);
      } else {
        const res = await withMinDelay(apiRequest('/income', { method: 'POST', body: payload }), 300);
        showSuccess('Income Added', res.message);
      }
      setModalOpen(false);
      await loadIncome(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Save Failed', err.message);
    } finally {
      setSaving(false);
    }
  };

  // 8. 删除收入
  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await withMinDelay(apiRequest(`/income/${deleteTarget.id}`, { method: 'DELETE' }), 300);
      showSuccess('Income Deleted', res.message);
      setDeleteTarget(null);
      await loadIncome(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Delete Failed', err.message);
    } finally {
      setDeleting(false);
    }
  };

  const cur = user?.currency || 'MYR';

  return (
    <AppShell
      title="Income Records"
      subtitle="Track Product Sales & Income With Multi-Item Lines And AI Slip Scan"
      requiredPageKey="income"
    >
      <div className="space-y-4">
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search Income Name Or Reference..."
          month={month}
          onMonthChange={(v) => {
            setMonth(v);
            setPage(1);
          }}
          startDate={startDate}
          onStartDateChange={(v) => {
            setStartDate(v);
            setPage(1);
          }}
          endDate={endDate}
          onEndDateChange={(v) => {
            setEndDate(v);
            setPage(1);
          }}
          status={category}
          onStatusChange={(v) => {
            setCategory(v);
            setPage(1);
          }}
          statusLabel="Category"
          statusOptions={[
            { value: 'all', label: 'All' },
            ...dbIncomeCategories.map((c) => ({ value: c.name, label: formatLabel(c.name) })),
          ]}
          onReset={() => {
            setSearch('');
            setCategory('all');
            setMonth('');
            setStartDate('');
            setEndDate('');
            setPage(1);
          }}
          onRefresh={() => loadIncome(true)}
          refreshing={refreshing}
          bottomLeftSlot={
            <>
              <input
                ref={fileRef}
                type="file"
                accept="image/*,application/pdf"
                onChange={handleAiScan}
                className="hidden"
              />
              <button type="button" onClick={openAdd} className="btn-primary py-2 text-xs">
                <Plus className="w-3.5 h-3.5" />
                <span>Add Income</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setFixedForm({
                    title: 'Monthly Salary',
                    category: 'salary',
                    amount: '',
                    frequency: 'monthly',
                    next_run_date: new Date().toISOString().slice(0, 10),
                    notes: '',
                  });
                  setFixedModalOpen(true);
                }}
                className="btn-secondary py-2 text-xs"
              >
                <Repeat className="w-3.5 h-3.5" />
                <span>Set Fixed Salary</span>
              </button>
              <LoadingButton
                type="button"
                variant="secondary"
                loading={scanning}
                loadingText="Scanning..."
                onClick={() => fileRef.current?.click()}
                className="py-2 text-xs"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>AI Slip Scan</span>
              </LoadingButton>
            </>
          }
        />

        {/* 固定月收入 / 自动发薪规则卡片 */}
        {fixedIncomeRules.length > 0 && (
          <div className="ledger-card p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Repeat className="w-4 h-4 text-[#059669]" />
                <span className="font-display font-bold text-xs text-[#0F172A]">
                  Fixed Recurring Income ({fixedIncomeRules.filter((r) => r.status === 'active').length} Active)
                </span>
              </div>
              <span className="text-[11px] text-[#64748B]">
                Auto-records on schedule · Add extra freelance/bonus anytime with Add Income
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {fixedIncomeRules.map((rule) => (
                <div
                  key={rule.id}
                  className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1220] border border-[#E2E8F0] dark:border-[#1E293B] flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[#0F172A] truncate">
                      {formatLabel(rule.rule_name || rule.title)}
                    </div>
                    <div className="text-[11px] text-[#059669] font-bold tabular-nums">
                      + {formatCurrency(rule.amount, rule.currency || 'MYR')} / {formatLabel(rule.frequency)}
                    </div>
                    <div className="text-[10px] text-[#64748B]">
                      Next: {formatDate(rule.next_run_date)} · {rule.status === 'active' ? 'Active' : 'Paused'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={fixedBusyId === rule.id}
                      onClick={async () => {
                        setFixedBusyId(rule.id);
                        try {
                          await apiRequest(`/recurring/${rule.id}/run-now`, { method: 'POST' });
                          showSuccess('Income Recorded', `${formatLabel(rule.rule_name || rule.title)} added to Income Records.`);
                          await loadIncome(false);
                        } catch (err: any) {
                          showError('Record Failed', err.message);
                        } finally {
                          setFixedBusyId(null);
                        }
                      }}
                      className="btn-secondary py-1 px-2 text-[11px]"
                      title="Record Now"
                    >
                      <Play className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={fixedBusyId === rule.id}
                      onClick={async () => {
                        setFixedBusyId(rule.id);
                        try {
                          const nextStatus = rule.status === 'active' ? 'paused' : 'active';
                          await apiRequest(`/recurring/${rule.id}`, {
                            method: 'PUT',
                            body: { status: nextStatus },
                          });
                          await loadIncome(false);
                        } catch (err: any) {
                          showError('Update Failed', err.message);
                        } finally {
                          setFixedBusyId(null);
                        }
                      }}
                      className="btn-secondary py-1 px-2 text-[11px]"
                      title={rule.status === 'active' ? 'Pause Rule' : 'Resume Rule'}
                    >
                      {rule.status === 'active' ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 收入数据主表 */}
        <div className="ledger-card overflow-hidden">
          {loading ? (
            <div className="p-8 text-center text-sm text-[#64748B]">Loading Income Records...</div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E5E7EB]">
                    <tr>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">No</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Income Name</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Category</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Reference</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Date</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Time</th>
                      <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Total Amount</th>
                      <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {records.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-5 py-10 text-center text-[#64748B]">
                          No Income Records Found.
                        </td>
                      </tr>
                    ) : (
                      records.map((r, idx) => (
                        <tr key={r.id} className="hover:bg-[#F8FAFC]">
                          <td className="px-4 py-3 font-mono font-semibold text-[#64748B] tabular-nums whitespace-nowrap">
                            {(pagination.page - 1) * pagination.limit + idx + 1}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-sm text-[#0F172A] break-words">
                              {formatLabel(r.income_name)}
                            </div>
                            <div className="text-[11px] text-[#64748B]">
                              {r.items_line.length} Line Item{r.items_line.length === 1 ? '' : 's'}
                            </div>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span className="px-2.5 py-0.5 rounded-full font-semibold bg-white border border-[#E2E8F0] text-[#334155]">
                              {formatLabel(r.category)}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono text-[#475569] whitespace-nowrap">
                            {r.reference ? r.reference.toUpperCase() : '—'}
                          </td>
                          <td className="px-4 py-3 tabular-nums text-[#475569] whitespace-nowrap">
                            {formatDate(r.date)}
                          </td>
                          <td className="px-4 py-3 tabular-nums text-[#64748B] whitespace-nowrap">
                            {formatTime(r.time)}
                          </td>
                          <td className="px-4 py-3 text-right font-bold text-sm tabular-nums text-[#059669] whitespace-nowrap">
                            + {formatCurrency(r.total_amount, r.currency)}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setViewRecord(r)}
                                className="btn-secondary py-1.5 px-2.5 text-xs"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>View</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEdit(r)}
                                className="btn-secondary py-1.5 px-2 text-xs"
                                title="Edit Income"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(r)}
                                className="btn-secondary py-1.5 px-2 text-xs text-[#DC2626] hover:border-[#FCA5A5] hover:bg-[#FEF2F2]"
                                title="Delete Income"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <PaginationBar
                page={pagination.page}
                totalPages={pagination.total_pages}
                totalItems={pagination.total}
                pageSize={pagination.limit}
                onPageChange={setPage}
              />
            </>
          )}
        </div>
      </div>

      {/* 查看收入与多产品明细行居中弹窗 */}
      <Modal
        open={Boolean(viewRecord)}
        onClose={() => setViewRecord(null)}
        title="Income Details"
        subtitle={viewRecord ? formatLabel(viewRecord.income_name) : ''}
        maxWidthClass="max-w-2xl"
      >
        {viewRecord && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E5E7EB]">
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Income Name</span>
                <span className="font-bold text-[#0F172A]">{formatLabel(viewRecord.income_name)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Category</span>
                <span>{formatLabel(viewRecord.category)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Reference</span>
                <span className="font-mono">{viewRecord.reference ? viewRecord.reference.toUpperCase() : '—'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Date</span>
                <span className="tabular-nums">{formatDate(viewRecord.date)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Time</span>
                <span className="tabular-nums">{formatTime(viewRecord.time)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Currency</span>
                <span className="font-semibold">{viewRecord.currency || 'MYR'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Exchange Rate</span>
                <span className="tabular-nums">{Number(viewRecord.exchange_rate ?? 1).toFixed(6)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Base Amount (MYR)</span>
                <span className="tabular-nums font-semibold">
                  RM {Number(viewRecord.base_amount_myr ?? viewRecord.total_amount ?? 0).toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Original Total Price</span>
                <span className="tabular-nums">
                  {formatCurrency(viewRecord.original_total_price, viewRecord.currency)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Total Tax</span>
                <span className="tabular-nums">
                  {formatCurrency(viewRecord.total_tax, viewRecord.currency)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Entry Source</span>
                <span>{formatLabel(viewRecord.entry_source || viewRecord.source || 'manual')}</span>
              </div>
              <div className="flex justify-between gap-2 sm:col-span-2">
                <span className="text-[#64748B]">Notes</span>
                <span className="text-right break-words">{viewRecord.notes ? viewRecord.notes : '—'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Created At</span>
                <span className="tabular-nums">{viewRecord.created_at ? formatDateTime(viewRecord.created_at) : '—'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Updated At</span>
                <span className="tabular-nums">{viewRecord.updated_at ? formatDateTime(viewRecord.updated_at) : '—'}</span>
              </div>
            </div>

            {viewRecord.items_line.length > 0 && (
              <div className="space-y-2">
                <div className="font-bold text-[#0F172A]">Items Line</div>
                <div className="overflow-x-auto border border-[#E5E7EB] rounded-xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E5E7EB]">
                      <tr>
                        <th className="px-3 py-2 font-semibold whitespace-nowrap">No</th>
                        <th className="px-3 py-2 font-semibold">Items Name</th>
                        <th className="px-3 py-2 font-semibold text-right">Quantity</th>
                        <th className="px-3 py-2 font-semibold text-right">Original Price</th>
                        <th className="px-3 py-2 font-semibold text-right">Tax</th>
                        <th className="px-3 py-2 font-semibold text-right">Total Price</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F5F9]">
                      {viewRecord.items_line.map((it, idx) => (
                        <tr key={it.id || idx}>
                          <td className="px-3 py-2 font-mono text-[#64748B] tabular-nums whitespace-nowrap">{idx + 1}</td>
                          <td className="px-3 py-2 font-medium text-[#0F172A]">{formatLabel(it.items_name)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{it.quantity}</td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatCurrency(it.original_price, viewRecord.currency)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatCurrency(it.tax, viewRecord.currency)}
                          </td>
                          <td className="px-3 py-2 text-right font-bold tabular-nums">
                            {formatCurrency(it.total_price, viewRecord.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="flex justify-between pt-3 border-t border-[#E5E7EB] text-sm font-bold">
              <span>Total Amount</span>
              <span className="text-[#059669] tabular-nums">
                + {formatCurrency(viewRecord.total_amount, viewRecord.currency)}
              </span>
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={() => setViewRecord(null)} className="btn-secondary text-xs py-2">
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* 新增 / 编辑收入居中弹窗（含多产品 Items Line 编辑器与红框验证） */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Edit Income Record' : 'Add New Income'}
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSave} noValidate className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <div className="sm:col-span-2 lg:col-span-1">
              <label className="block font-semibold text-[#334155] mb-1">Income Name *</label>
              <input
                type="text"
                value={form.income_name}
                onChange={(e) => {
                  setForm({ ...form, income_name: e.target.value });
                  setErrors((p) => ({ ...p, income_name: '' }));
                }}
                placeholder="e.g. Product Order Batch #12"
                className={`ledger-input ${errors.income_name ? 'ledger-input-error' : ''}`}
              />
              {errors.income_name && <span className="field-error-text">{errors.income_name}</span>}
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Category *</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="ledger-input"
              >
                {dbIncomeCategories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {formatLabel(c.name)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Reference</label>
              <input
                type="text"
                value={form.reference}
                onChange={(e) => setForm({ ...form, reference: e.target.value })}
                placeholder="REF-2026-001"
                className="ledger-input font-mono"
              />
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Date *</label>
              <input
                type="date"
                value={form.date}
                onChange={(e) => {
                  setForm({ ...form, date: e.target.value });
                  setErrors((p) => ({ ...p, date: '' }));
                }}
                className={`ledger-input ${errors.date ? 'ledger-input-error' : ''}`}
              />
              {errors.date && <span className="field-error-text">{errors.date}</span>}
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Time *</label>
              <input
                type="time"
                step="1"
                value={form.time}
                onChange={(e) => {
                  setForm({ ...form, time: e.target.value });
                  setErrors((p) => ({ ...p, time: '' }));
                }}
                className={`ledger-input ${errors.time ? 'ledger-input-error' : ''}`}
              />
              {errors.time && <span className="field-error-text">{errors.time}</span>}
            </div>

            {validItems.length === 0 && (
              <div>
                <label className="block font-semibold text-[#334155] mb-1">Total Amount ({cur}) *</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.total_amount}
                  onChange={(e) => {
                    setForm({ ...form, total_amount: e.target.value });
                    setErrors((p) => ({ ...p, total_amount: '' }));
                  }}
                  className={`ledger-input tabular-nums ${errors.total_amount ? 'ledger-input-error' : ''}`}
                />
                {errors.total_amount && <span className="field-error-text">{errors.total_amount}</span>}
              </div>
            )}
          </div>

          {/* 销售多产品 Items Line 编辑器 */}
          <div className="space-y-2.5 p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E5E7EB]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-[#0F172A]">
                Items Line (Optional For Multi-Product Sales: Items Name · Quantity · Original Price · Tax · Total Price)
              </span>
              <button
                type="button"
                onClick={() =>
                  setForm((p) => ({
                    ...p,
                    items_line: [
                      ...p.items_line,
                      { items_name: '', quantity: 1, original_price: '', tax: '', total_price: 0 },
                    ],
                  }))
                }
                className="btn-secondary py-1 px-2.5 text-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Product Item</span>
              </button>
            </div>

            <div className="space-y-2">
              {form.items_line.map((it, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-white p-2.5 rounded-lg border border-[#E5E7EB]">
                  <div className="col-span-12 sm:col-span-4">
                    <label className="block text-[10px] font-semibold text-[#64748B] mb-0.5">Items Name</label>
                    <input
                      type="text"
                      value={it.items_name}
                      onChange={(e) => updateItem(idx, 'items_name', e.target.value)}
                      placeholder="Product Name"
                      className="ledger-input py-1.5 text-xs"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <label className="block text-[10px] font-semibold text-[#64748B] mb-0.5">Quantity</label>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      value={it.quantity}
                      onChange={(e) => updateItem(idx, 'quantity', e.target.value)}
                      className="ledger-input py-1.5 text-xs tabular-nums"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <label className="block text-[10px] font-semibold text-[#64748B] mb-0.5">Original Price</label>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={it.original_price}
                      onChange={(e) => updateItem(idx, 'original_price', e.target.value)}
                      className="ledger-input py-1.5 text-xs tabular-nums"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <label className="block text-[10px] font-semibold text-[#64748B] mb-0.5">Tax</label>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={it.tax}
                      onChange={(e) => updateItem(idx, 'tax', e.target.value)}
                      className="ledger-input py-1.5 text-xs tabular-nums"
                    />
                  </div>
                  <div className="col-span-10 sm:col-span-1 text-right">
                    <label className="block text-[10px] font-semibold text-[#64748B] mb-0.5">Total</label>
                    <div className="font-bold tabular-nums text-[#059669] py-1.5">{it.total_price.toFixed(2)}</div>
                  </div>
                  <div className="col-span-2 sm:col-span-1 flex justify-end pt-3">
                    {form.items_line.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setForm((p) => ({
                            ...p,
                            items_line: p.items_line.filter((_, i) => i !== idx),
                          }))
                        }
                        className="p-1.5 rounded-lg text-[#DC2626] hover:bg-[#FEF2F2]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {errors.items_line && <span className="field-error-text">{errors.items_line}</span>}

            {validItems.length > 0 && (
              <div className="pt-2 border-t border-[#E5E7EB] flex flex-wrap justify-between gap-2 font-semibold">
                <span>Original: {formatCurrency(itemsOriginalSum, cur)}</span>
                <span>Tax: {formatCurrency(itemsTaxSum, cur)}</span>
                <span className="text-[#059669]">Total Amount: {formatCurrency(itemsGrandTotal, cur)}</span>
              </div>
            )}
          </div>

          <div>
            <label className="block font-semibold text-[#334155] mb-1">Notes</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Optional Notes..."
              className="ledger-input"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary text-xs py-2">
              Cancel
            </button>
            <LoadingButton
              type="submit"
              loading={saving}
              loadingText={editingId ? 'Updating...' : 'Saving...'}
              className="text-xs py-2"
            >
              {editingId ? 'Update Income' : 'Save Income'}
            </LoadingButton>
          </div>
        </form>
      </Modal>

      <Modal
        open={fixedModalOpen}
        onClose={() => setFixedModalOpen(false)}
        title="Set Fixed Monthly Income / Salary"
        subtitle="Automatically records your recurring salary on schedule so you only add extra income manually."
        maxWidthClass="max-w-lg"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (savingFixed) return;
            const amt = Number(fixedForm.amount || 0);
            if (!fixedForm.title.trim() || !(amt > 0) || !fixedForm.next_run_date) {
              showError('Validation Error', 'Please enter Title, positive Amount, and Next Pay Date.');
              return;
            }
            setSavingFixed(true);
            try {
              await withMinDelay(
                apiRequest('/recurring', {
                  method: 'POST',
                  body: {
                    entry_type: 'income',
                    rule_name: fixedForm.title.trim().toLowerCase(),
                    category: fixedForm.category.toLowerCase(),
                    amount: amt,
                    currency: user?.currency || 'MYR',
                    frequency: fixedForm.frequency,
                    next_run_date: fixedForm.next_run_date,
                    auto_create: true,
                    notes: fixedForm.notes.trim(),
                  },
                }),
                280
              );
              showSuccess('Fixed Income Rule Saved', 'Your recurring income schedule is now active.');
              setFixedModalOpen(false);
              await loadIncome(false);
            } catch (err: any) {
              showError('Save Failed', err.message);
            } finally {
              setSavingFixed(false);
            }
          }}
          className="space-y-3.5 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Income Title *</label>
              <input
                type="text"
                value={fixedForm.title}
                onChange={(e) => setFixedForm((p) => ({ ...p, title: e.target.value }))}
                placeholder="e.g. Monthly Salary"
                className="ledger-input"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Category *</label>
              <select
                value={fixedForm.category}
                onChange={(e) => setFixedForm((p) => ({ ...p, category: e.target.value }))}
                className="ledger-input"
              >
                {dbIncomeCategories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {formatLabel(c.name)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">
                Fixed Amount ({user?.currency || 'MYR'}) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                placeholder="2800.00"
                value={fixedForm.amount}
                onChange={(e) => setFixedForm((p) => ({ ...p, amount: e.target.value }))}
                className="ledger-input tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Frequency *</label>
              <select
                value={fixedForm.frequency}
                onChange={(e) => setFixedForm((p) => ({ ...p, frequency: e.target.value }))}
                className="ledger-input"
              >
                <option value="monthly">Monthly</option>
                <option value="weekly">Weekly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block font-semibold text-[#334155] mb-1">Next Pay / Auto-Record Date *</label>
              <input
                type="date"
                value={fixedForm.next_run_date}
                onChange={(e) => setFixedForm((p) => ({ ...p, next_run_date: e.target.value }))}
                className="ledger-input"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setFixedModalOpen(false)} className="btn-secondary text-xs py-2">
              Cancel
            </button>
            <LoadingButton type="submit" loading={savingFixed} loadingText="Saving..." className="text-xs py-2">
              Save Fixed Income
            </LoadingButton>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Income Record"
        message={`Permanently delete "${formatLabel(deleteTarget?.income_name)}" (${formatCurrency(
          deleteTarget?.total_amount || 0,
          deleteTarget?.currency
        )})?`}
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </AppShell>
  );
}
