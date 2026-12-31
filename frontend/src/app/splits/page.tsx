/**
 * 文件说明：好友分账页面（含 7 天逾期红框置顶区、完整分账字段、整单或多项 Items Line 付款、Refresh 与居中弹窗）
 */
'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, BellRing, CheckCircle2, Eye, Pencil, Plus, Trash2, Users, QrCode, Copy, Share2, ExternalLink } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiRequest, withMinDelay } from '@/lib/api';
import { formatCurrency, formatDate, formatLabel, formatTime, getCurrentMonthDateRange } from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { LoadingButton } from '@/components/LoadingButton';
import { PaginationBar } from '@/components/Pagination';
import { FilterBar } from '@/components/FilterBar';
import { ConfirmDeleteModal } from '@/components/ConfirmDeleteModal';
import { Modal } from '@/components/Modal';
import { FriendMultiSelect, FriendOptionItem } from '@/components/FriendMultiSelect';

const PAYMENT_METHODS = ['cash', 'card', 'duitnow', 'bank_transfer', 'e_wallet', 'other'];

interface SplitLineItem {
  id?: string;
  items_name: string;
  quantity: number;
  original_price: number;
  tax: number;
  total_price: number;
}

interface SplitRecord {
  id: string;
  expense_id: string;
  friend_name: string;
  owner_name: string;
  items_name: string;
  category: string;
  payment_date: string;
  time: string;
  original_total_price: number;
  total_tax: number;
  total_price: number;
  unsplit_original_total_price?: number;
  unsplit_total_tax?: number;
  unsplit_total_price?: number;
  split_divisor?: number;
  payment_method: string;
  status: 'paid' | 'unpaid';
  split_mode: 'full' | 'items' | 'custom';
  items_line: SplitLineItem[];
  currency: string;
  payment_note: string;
  is_overdue: boolean;
  days_overdue: number;
}

export default function SplitsPage() {
  const { canAccessPage, refreshNotificationCount } = useAuth();
  const { showSuccess, showError } = useAlert();

  // 1. 列表、逾期警示、分页和筛选状态
  const [tab, setTab] = useState<'owed_to_me' | 'tagged_to_me'>('owed_to_me');
  const [splits, setSplits] = useState<SplitRecord[]>([]);
  const [overdueSplits, setOverdueSplits] = useState<SplitRecord[]>([]);
  const [counts, setCounts] = useState({ owed_to_me: 0, tagged_to_me: 0 });
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 25, total_pages: 1 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [month, setMonth] = useState('');
  const [startDate, setStartDate] = useState(() => getCurrentMonthDateRange().from);
  const [endDate, setEndDate] = useState(() => getCurrentMonthDateRange().to);
  const [page, setPage] = useState(1);

  // 2. View / Add / Edit / Delete 弹窗状态与逾期行发光高亮
  const [viewSplit, setViewSplit] = useState<SplitRecord | null>(null);
  const [highlightedSplitId, setHighlightedSplitId] = useState<string | null>(null);
  const rowRefs = React.useRef<Record<string, HTMLTableRowElement | null>>({});
  const [deleteTarget, setDeleteTarget] = useState<SplitRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  // DuitNow QR 与公开分享付款链接弹窗状态
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrKit, setQrKit] = useState<any>(null);

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [myExpenses, setMyExpenses] = useState<any[]>([]);
  const [friendOptions, setFriendOptions] = useState<{ id: string; label: string }[]>([]);
  const [selectedFriends, setSelectedFriends] = useState<FriendOptionItem[]>([]);
  const [includeOwnerInSplit, setIncludeOwnerInSplit] = useState(false);
  const [selectedExpId, setSelectedExpId] = useState('');
  const [splitMode, setSplitMode] = useState<'full' | 'items' | 'custom'>('full');
  const [customAmounts, setCustomAmounts] = useState<Record<string, string>>({});
  const [checkedItemIds, setCheckedItemIds] = useState<Record<string, boolean>>({});
  const [addPayMethod, setAddPayMethod] = useState('duitnow');
  const [addStatus, setAddStatus] = useState<'unpaid' | 'paid'>('unpaid');
  const [addErrors, setAddErrors] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);

  const [editTarget, setEditTarget] = useState<SplitRecord | null>(null);
  const [editForm, setEditForm] = useState({
    payment_date: '',
    time: '',
    payment_method: 'duitnow',
    status: 'unpaid',
    payment_note: '',
  });
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  // 3. 从后端分页加载分账列表与 7 天逾期列表
  const loadSplits = useCallback(
    async (showToast = false) => {
      if (!canAccessPage('splits')) {
        setLoading(false);
        return;
      }
      if (showToast) setRefreshing(true);
      try {
        const qs = new URLSearchParams();
        qs.set('tab', tab);
        qs.set('page', String(page));
        qs.set('limit', '25');
        if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
        if (statusFilter !== 'all') qs.set('status', statusFilter);
        if (month) qs.set('month', month);
        if (startDate) qs.set('startDate', startDate);
        if (endDate) qs.set('endDate', endDate);

        const res = await apiRequest<any>(`/splits?${qs.toString()}`);
        setSplits(res.splits || []);
        setOverdueSplits(res.overdue_splits || []);
        if (res.counts) setCounts(res.counts);
        if (res.pagination) setPagination(res.pagination);
        if (showToast) showSuccess('Friend Splits Refreshed', 'Latest Split Records Loaded.');
      } catch (err: any) {
        showError('Failed To Load Friend Splits', err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [canAccessPage, tab, page, debouncedSearch, statusFilter, month, startDate, endDate, showError, showSuccess]
  );

  useEffect(() => {
    loadSplits(false);
  }, [loadSplits]);

  // 3b. 监听 AI 助手 Function Calling 标记好友分账事件并自动刷新
  useEffect(() => {
    const onAiUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail?.modules || detail.modules.includes('splits')) {
        loadSplits(false);
      }
    };
    window.addEventListener('tracker:ledger-updated', onAiUpdated);
    return () => window.removeEventListener('tracker:ledger-updated', onAiUpdated);
  }, [loadSplits]);

  const refreshSplitFriendChoices = async (query = '') => {
    try {
      const cleanQ = query.trim();
      const [userRes, recRes] = await Promise.all([
        cleanQ.length >= 2
          ? apiRequest<any>(`/users/friends/search?q=${encodeURIComponent(cleanQ)}`)
          : Promise.resolve({ friends: [] }),
        apiRequest<any>('/friends?limit=100'),
      ]);
      const opts: { id: string; label: string }[] = [];
      for (const u of userRes.friends || []) {
        opts.push({ id: `user:${u.id}`, label: `${u.fullName} (${u.email}) · Registered Account` });
      }
      for (const r of recRes.friends || []) {
        opts.push({ id: `record:${r.id}`, label: `${formatLabel(r.friend_name)} (${formatLabel(r.category)}) · Friend Record` });
      }
      setFriendOptions(opts);
    } catch {
      // ignore
    }
  };

  // 4. 打开新增好友分账弹窗（加载个人支出和好友列表）
  const openAddSplit = async () => {
    setAddErrors({});
    setSelectedExpId('');
    setSelectedFriends([]);
    setIncludeOwnerInSplit(false);
    setSplitMode('full');
    setCustomAmounts({});
    setCheckedItemIds({});
    setAddPayMethod('duitnow');
    setAddStatus('unpaid');
    setAddModalOpen(true);

    try {
      const expRes = await apiRequest<any>('/expenses?limit=100');
      setMyExpenses(expRes.expenses || []);
      await refreshSplitFriendChoices('');
    } catch {
      // ignore
    }
  };

  const pickedExpense = myExpenses.find((e) => e.id === selectedExpId);

  const addUnsplitTotal = (() => {
    if (!pickedExpense) return 0;
    if (splitMode === 'full' || splitMode === 'custom') return Number(pickedExpense.total_price || 0);
    return Number(
      (pickedExpense.items_line || [])
        .filter((it: any) => checkedItemIds[it.id])
        .reduce((s: number, it: any) => s + Number(it.total_price || 0), 0)
        .toFixed(2)
    );
  })();
  const addSplitDivisor = splitMode === 'custom' ? 1 : Math.max(1, selectedFriends.length + (includeOwnerInSplit ? 1 : 0));
  const addPerFriendTotal = Number((addUnsplitTotal / addSplitDivisor).toFixed(2));
  const customAssignedTotal = Number(
    selectedFriends
      .reduce((s, f) => s + Math.max(0, Number(customAmounts[f.id] || 0)), 0)
      .toFixed(2)
  );
  const customOwnerRemaining = Number(Math.max(0, addUnsplitTotal - customAssignedTotal).toFixed(2));

  const handleCreateSplit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    const nextErr: Record<string, string> = {};
    if (!selectedExpId) nextErr.expense = 'Please Select An Expense Record.';
    if (selectedFriends.length === 0) nextErr.friend = 'Please Select At Least One Friend.';
    const pickedIds = Object.entries(checkedItemIds)
      .filter(([, ok]) => ok)
      .map(([id]) => id);
    if (splitMode === 'items' && pickedIds.length === 0) {
      nextErr.items = 'Please Select At Least One Line Item Or Choose Full Expense.';
    }
    if (splitMode === 'custom' && selectedFriends.length > 0) {
      const hasInvalid = selectedFriends.some((f) => !(Number(customAmounts[f.id]) > 0));
      if (hasInvalid) {
        nextErr.custom = 'Please Enter A Positive Amount (> 0) For Every Selected Friend.';
      } else if (pickedExpense && customAssignedTotal > Number(pickedExpense.total_price || 0) + 0.01) {
        nextErr.custom = `Total Custom Split (${formatCurrency(customAssignedTotal, pickedExpense.currency)}) Exceeds Bill Total (${formatCurrency(pickedExpense.total_price, pickedExpense.currency)}).`;
      }
    }
    setAddErrors(nextErr);
    if (Object.keys(nextErr).length > 0) return;

    const friendsPayload = selectedFriends.map((f) => {
      const [kind, id] = f.id.split(':');
      return {
        friend_user_id: kind === 'user' ? id : null,
        friend_record_id: kind === 'record' ? id : null,
        ...(splitMode === 'custom' ? { amount: Number(Number(customAmounts[f.id] || 0).toFixed(2)) } : {}),
      };
    });

    setCreating(true);
    try {
      const res = await withMinDelay(
        apiRequest('/splits', {
          method: 'POST',
          body: {
            expense_id: selectedExpId,
            friends: friendsPayload,
            split_divisor: addSplitDivisor,
            split_mode: splitMode,
            selected_item_ids: splitMode === 'items' ? pickedIds : [],
            payment_method: addPayMethod,
            status: addStatus,
          },
        }),
        320
      );
      showSuccess('Friend Split Created', res.message);
      setAddModalOpen(false);
      await loadSplits(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Create Split Failed', err.message);
    } finally {
      setCreating(false);
    }
  };

  // 5. 标记已付款 / 发送提醒 / 编辑 / 删除
  const handlePaySplit = async (splitId: string) => {
    if (busyId) return;
    setBusyId(splitId);
    try {
      const res = await apiRequest(`/splits/${splitId}/pay`, {
        method: 'POST',
        body: { payment_note: 'Paid Via Tracker System App' },
      });
      showSuccess('Payment Confirmed & Notified', res.message);
      await loadSplits(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Payment Update Failed', err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleRemind = async (splitId: string) => {
    if (busyId) return;
    setBusyId(splitId);
    try {
      const res = await apiRequest(`/splits/${splitId}/remind`, { method: 'POST' });
      showSuccess('Reminder Sent', res.message);
    } catch (err: any) {
      showError('Reminder Failed', err.message);
    } finally {
      setBusyId(null);
    }
  };

  // 打开 DuitNow QR 与一键分享付款链接弹窗
  const openShareQr = async (splitId: string) => {
    setQrModalOpen(true);
    setQrLoading(true);
    setQrKit(null);
    try {
      const res = await apiRequest(`/splits/${splitId}/share-qr`);
      setQrKit(res);
    } catch (err: any) {
      showError('DuitNow QR Failed', err.message);
      setQrModalOpen(false);
    } finally {
      setQrLoading(false);
    }
  };

  const openEdit = (sp: SplitRecord) => {
    setEditTarget(sp);
    setEditForm({
      payment_date: sp.payment_date,
      time: sp.time || '00:00:00',
      payment_method: sp.payment_method || 'cash',
      status: sp.status,
      payment_note: sp.payment_note || '',
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget || savingEdit) return;
    setSavingEdit(true);
    try {
      const res = await withMinDelay(
        apiRequest(`/splits/${editTarget.id}`, {
          method: 'PUT',
          body: editForm,
        }),
        300
      );
      showSuccess('Friend Split Updated', res.message);
      setEditTarget(null);
      await loadSplits(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Update Failed', err.message);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await withMinDelay(apiRequest(`/splits/${deleteTarget.id}`, { method: 'DELETE' }), 300);
      showSuccess('Split Removed', res.message);
      setDeleteTarget(null);
      await loadSplits(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Delete Failed', err.message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AppShell
      title="Friend Splits & Tags"
      subtitle="Full Expense Or Selected Line-Item Splits With Payment Status & Overdue Tracking"
      requiredPageKey="splits"
    >
      <div className="space-y-4">
        {/* 顶部红框警示区：超过 1 星期仍未付款的好友分账 */}
        {overdueSplits.length > 0 && (
          <div className="rounded-2xl border-2 border-[#EF4444] bg-[#FEF2F2]/80 p-4 space-y-3 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[#991B1B]">
                <AlertTriangle className="w-4 h-4 text-[#EF4444] shrink-0" />
                <h2 className="font-display font-bold text-sm">
                  Overdue Unpaid Friend Splits (Tagged Over 1 Week Ago · {overdueSplits.length})
                </h2>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#EF4444] text-white">
                Action Required
              </span>
            </div>
            <div className="space-y-2">
              {overdueSplits.map((sp) => (
                <div
                  key={sp.id}
                  className="bg-white rounded-xl border border-[#FCA5A5] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="font-bold text-[#0F172A]">
                      {formatLabel(sp.friend_name)} · {formatLabel(sp.items_name)}
                    </div>
                    <div className="text-[#991B1B] font-medium">
                      Unpaid For {sp.days_overdue} Days · {formatCurrency(sp.total_price, sp.currency)} ({formatLabel(sp.payment_method)})
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setHighlightedSplitId(sp.id);
                        rowRefs.current[sp.id]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        setViewSplit(sp);
                      }}
                      className="btn-secondary py-1.5 px-2.5 text-xs"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>View</span>
                    </button>
                    <LoadingButton
                      type="button"
                      variant="secondary"
                      loading={busyId === sp.id}
                      onClick={() => handleRemind(sp.id)}
                      className="py-1.5 px-2.5 text-xs"
                    >
                      <BellRing className="w-3.5 h-3.5" />
                      <span>Remind</span>
                    </LoadingButton>
                    <LoadingButton
                      type="button"
                      loading={busyId === sp.id}
                      onClick={() => handlePaySplit(sp.id)}
                      className="py-1.5 px-2.5 text-xs"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Mark Paid</span>
                    </LoadingButton>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 筛选栏 + 切换标签 + 左下方 Add Friend Split 按钮 */}
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search Friend Name, Items Name, Payment Method..."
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
          status={statusFilter}
          onStatusChange={(v) => {
            setStatusFilter(v);
            setPage(1);
          }}
          statusLabel="Status"
          statusOptions={[
            { value: 'all', label: 'All' },
            { value: 'unpaid', label: 'Unpaid' },
            { value: 'paid', label: 'Paid' },
          ]}
          onReset={() => {
            setSearch('');
            setStatusFilter('all');
            setMonth('');
            setStartDate('');
            setEndDate('');
            setPage(1);
          }}
          onRefresh={() => loadSplits(true)}
          refreshing={refreshing}
          bottomLeftSlot={
            <>
              <button type="button" onClick={openAddSplit} className="btn-primary py-2 text-xs">
                <Plus className="w-3.5 h-3.5" />
                <span>Add Friend Split</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('owed_to_me');
                  setPage(1);
                }}
                className={tab === 'owed_to_me' ? 'btn-primary py-2 text-xs' : 'btn-secondary py-2 text-xs'}
              >
                Friends Owe Me ({counts.owed_to_me})
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('tagged_to_me');
                  setPage(1);
                }}
                className={tab === 'tagged_to_me' ? 'btn-primary py-2 text-xs' : 'btn-secondary py-2 text-xs'}
              >
                Tagged To Me ({counts.tagged_to_me})
              </button>
            </>
          }
        />

        {/* 好友分账完整数据表 */}
        <div className="ledger-card overflow-hidden">
          {loading ? (
            <div className="p-8 text-center text-sm text-[#64748B]">Loading Friend Splits...</div>
          ) : splits.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Users className="w-6 h-6 text-[#111827] mx-auto" />
              <p className="text-xs text-[#64748B]">No Split Records Found.</p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E5E7EB]">
                    <tr>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">No</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Friend Name</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Items Name</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Category</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Payment Date</th>
                      <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Original Total Price</th>
                      <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Total Tax</th>
                      <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Total Price</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Time</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Payment Method</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Status</th>
                      <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {splits.map((sp, idx) => (
                      <tr
                        key={sp.id}
                        ref={(el) => {
                          rowRefs.current[sp.id] = el;
                        }}
                        className={
                          highlightedSplitId === sp.id
                            ? 'bg-amber-50/90 dark:bg-amber-500/15 ring-2 ring-inset ring-amber-400 dark:ring-amber-400 shadow-[0_0_20px_rgba(245,158,11,0.35)] dark:shadow-[0_0_22px_rgba(251,191,36,0.3)] transition-all duration-300'
                            : 'hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/60 transition-colors'
                        }
                      >
                        <td className="px-4 py-3 font-mono font-semibold text-[#64748B] tabular-nums whitespace-nowrap">
                          {(pagination.page - 1) * pagination.limit + idx + 1}
                        </td>
                        <td className="px-4 py-3 font-semibold text-[#0F172A] whitespace-nowrap">
                          {formatLabel(tab === 'owed_to_me' ? sp.friend_name : sp.owner_name || sp.friend_name)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[#0F172A] break-words">{formatLabel(sp.items_name)}</div>
                          <div className="text-[11px] text-[#64748B]">
                            {sp.split_mode === 'full' ? 'Full Expense' : `${sp.items_line.length} Selected Item(s)`}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="px-2.5 py-0.5 rounded-full font-semibold bg-white border border-[#E2E8F0] text-[#334155]">
                            {formatLabel(sp.category)}
                          </span>
                        </td>
                        <td className="px-4 py-3 tabular-nums text-[#475569] whitespace-nowrap">
                          {formatDate(sp.payment_date)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-[#334155] whitespace-nowrap">
                          {formatCurrency(sp.original_total_price, sp.currency)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-[#64748B] whitespace-nowrap">
                          {formatCurrency(sp.total_tax, sp.currency)}
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-sm tabular-nums text-[#0F172A] whitespace-nowrap">
                          <div>{formatCurrency(sp.total_price, sp.currency)}</div>
                          {(sp.split_divisor || 1) > 1 && (
                            <div className="text-[10px] font-normal text-[#64748B]">
                              1/{sp.split_divisor} of {formatCurrency(sp.unsplit_total_price ?? sp.total_price, sp.currency)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 tabular-nums text-[#64748B] whitespace-nowrap">
                          {formatTime(sp.time)}
                        </td>
                        <td className="px-4 py-3 text-[#334155] whitespace-nowrap">
                          {formatLabel(sp.payment_method)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className="px-2.5 py-0.5 rounded-full font-semibold"
                            style={
                              sp.status === 'paid'
                                ? { background: '#ECFDF5', color: '#065F46' }
                                : { background: '#FEF2F2', color: '#991B1B' }
                            }
                          >
                            {formatLabel(sp.status)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openShareQr(sp.id)}
                              className="btn-secondary py-1.5 px-2.5 text-xs"
                              title="DuitNow QR & Share Link"
                            >
                              <QrCode className="w-3.5 h-3.5" />
                              <span>DuitNow QR</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setViewSplit(sp)}
                              className="btn-secondary py-1.5 px-2.5 text-xs"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View</span>
                            </button>
                            {sp.status === 'unpaid' && tab === 'owed_to_me' && (
                              <LoadingButton
                                type="button"
                                variant="secondary"
                                loading={busyId === sp.id}
                                onClick={() => handleRemind(sp.id)}
                                className="py-1.5 px-2.5 text-xs"
                              >
                                <BellRing className="w-3.5 h-3.5" />
                                <span>Remind</span>
                              </LoadingButton>
                            )}
                            {sp.status === 'unpaid' && (
                              <LoadingButton
                                type="button"
                                loading={busyId === sp.id}
                                onClick={() => handlePaySplit(sp.id)}
                                className="py-1.5 px-2.5 text-xs"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>{tab === 'tagged_to_me' ? 'Pay & Notify' : 'Mark Paid'}</span>
                              </LoadingButton>
                            )}
                            {tab === 'owed_to_me' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEdit(sp)}
                                  className="btn-secondary py-1.5 px-2 text-xs"
                                  title="Edit Split"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(sp)}
                                  className="btn-secondary py-1.5 px-2 text-xs text-[#DC2626] hover:border-[#FCA5A5] hover:bg-[#FEF2F2]"
                                  title="Delete Split"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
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

      {/* 查看分账与 Items Line 居中弹窗 */}
      <Modal
        open={Boolean(viewSplit)}
        onClose={() => setViewSplit(null)}
        title="Friend Split Details"
        subtitle={viewSplit ? `${formatLabel(viewSplit.friend_name)} · ${formatLabel(viewSplit.items_name)}` : ''}
        maxWidthClass="max-w-2xl"
      >
        {viewSplit && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E5E7EB]">
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Friend Name</span>
                <span className="font-bold">{formatLabel(viewSplit.friend_name)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Category</span>
                <span>{formatLabel(viewSplit.category)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Payment Date &amp; Time</span>
                <span className="tabular-nums">
                  {formatDate(viewSplit.payment_date)} · {formatTime(viewSplit.time)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Payment Method</span>
                <span>{formatLabel(viewSplit.payment_method)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Status</span>
                <span className="font-bold">{formatLabel(viewSplit.status)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Split Mode</span>
                <span>{viewSplit.split_mode === 'full' ? 'Full Expense' : 'Selected Items Line'}</span>
              </div>
            </div>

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
                    {viewSplit.items_line.map((it, idx) => (
                      <tr key={it.id || idx}>
                        <td className="px-3 py-2 font-mono text-[#64748B] tabular-nums whitespace-nowrap">{idx + 1}</td>
                        <td className="px-3 py-2 font-medium text-[#0F172A]">{formatLabel(it.items_name)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{it.quantity}</td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {formatCurrency(it.original_price, viewSplit.currency)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {formatCurrency(it.tax, viewSplit.currency)}
                        </td>
                        <td className="px-3 py-2 text-right font-bold tabular-nums">
                          {formatCurrency(it.total_price, viewSplit.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-1 pt-2 border-t border-[#E5E7EB]">
              <div className="flex justify-between text-[#475569]">
                <span>Original Total Price</span>
                <span className="tabular-nums font-semibold">
                  {formatCurrency(viewSplit.original_total_price, viewSplit.currency)}
                </span>
              </div>
              <div className="flex justify-between text-[#475569]">
                <span>Total Tax</span>
                <span className="tabular-nums font-semibold">
                  {formatCurrency(viewSplit.total_tax, viewSplit.currency)}
                </span>
              </div>
              <div className="flex justify-between text-sm font-bold text-[#0F172A]">
                <span>Total Price (Friend Share)</span>
                <span className="tabular-nums">{formatCurrency(viewSplit.total_price, viewSplit.currency)}</span>
              </div>
              {(viewSplit.split_divisor || 1) > 1 && (
                <div className="flex justify-between text-xs text-[#64748B] pt-1">
                  <span>Original Unsplit Price (÷ {viewSplit.split_divisor})</span>
                  <span className="tabular-nums font-semibold">
                    {formatCurrency(viewSplit.unsplit_total_price ?? viewSplit.total_price, viewSplit.currency)}
                  </span>
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <button type="button" onClick={() => setViewSplit(null)} className="btn-secondary text-xs py-2">
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* 新增分账居中弹窗 */}
      <Modal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title="Add Friend Split"
        subtitle="Split Full Expense Or Select Specific Line Items"
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleCreateSplit} noValidate className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-[#334155] mb-1">Select Expense Record *</label>
            <select
              value={selectedExpId}
              onChange={(e) => {
                setSelectedExpId(e.target.value);
                setCheckedItemIds({});
                setAddErrors((p) => ({ ...p, expense: '', items: '' }));
              }}
              className={`ledger-input ${addErrors.expense ? 'ledger-input-error' : ''}`}
            >
              <option value="">— Select Expense —</option>
              {myExpenses.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {formatLabel(ex.items_name)} ({formatDate(ex.date)}) · {formatCurrency(ex.total_price, ex.currency)}
                </option>
              ))}
            </select>
            {addErrors.expense && <span className="field-error-text">{addErrors.expense}</span>}
          </div>

          {pickedExpense && (
            <div className="space-y-2.5 p-3 rounded-xl bg-[#F8FAFC] border border-[#E5E7EB]">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSplitMode('full');
                    setAddErrors((p) => ({ ...p, custom: '', items: '' }));
                  }}
                  className={splitMode === 'full' ? 'btn-primary py-1.5 text-xs' : 'btn-secondary py-1.5 text-xs'}
                >
                  Full Expense ({formatCurrency(pickedExpense.total_price, pickedExpense.currency)})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSplitMode('custom');
                    setAddErrors((p) => ({ ...p, custom: '', items: '' }));
                  }}
                  className={splitMode === 'custom' ? 'btn-primary py-1.5 text-xs' : 'btn-secondary py-1.5 text-xs'}
                >
                  Custom Amounts
                </button>
                <button
                  type="button"
                  disabled={!pickedExpense.items_line?.length}
                  onClick={() => {
                    setSplitMode('items');
                    setAddErrors((p) => ({ ...p, custom: '', items: '' }));
                  }}
                  className={splitMode === 'items' ? 'btn-primary py-1.5 text-xs' : 'btn-secondary py-1.5 text-xs'}
                >
                  Select Items Line ({pickedExpense.items_line?.length || 0})
                </button>
              </div>

              {splitMode === 'items' && (
                <div className="space-y-1.5 max-h-[180px] overflow-y-auto sidebar-scroll">
                  {(pickedExpense.items_line || []).map((it: any) => (
                    <label
                      key={it.id}
                      className="flex items-center justify-between gap-2 p-2.5 bg-white rounded-lg border border-[#E5E7EB] cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={Boolean(checkedItemIds[it.id])}
                          onChange={() => {
                            setCheckedItemIds((p) => ({ ...p, [it.id]: !p[it.id] }));
                            setAddErrors((p) => ({ ...p, items: '' }));
                          }}
                          className="w-4 h-4 accent-[#111827]"
                        />
                        <span className="font-medium text-[#0F172A]">
                          {formatLabel(it.items_name)} ×{it.quantity}
                        </span>
                      </span>
                      <span className="font-bold tabular-nums">
                        {formatCurrency(it.total_price, pickedExpense.currency)}
                      </span>
                    </label>
                  ))}
                </div>
              )}
              {addErrors.items && <span className="field-error-text">{addErrors.items}</span>}
            </div>
          )}

          <div>
            <label className="block font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">
              Select Friend(s) — Search &amp; Multi-Select *
            </label>
            <FriendMultiSelect
              options={friendOptions}
              selected={selectedFriends}
              onChange={(next) => {
                setSelectedFriends(next);
                setAddErrors((p) => ({ ...p, friend: '' }));
              }}
              onSearchQueryChange={(val) => refreshSplitFriendChoices(val)}
              hasError={Boolean(addErrors.friend)}
            />
            {addErrors.friend && <span className="field-error-text">{addErrors.friend}</span>}

            {splitMode !== 'custom' ? (
              <label className="mt-2 inline-flex items-center gap-2 text-[11px] font-medium text-[#475569] dark:text-[#94A3B8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeOwnerInSplit}
                  onChange={(e) => setIncludeOwnerInSplit(e.target.checked)}
                  className="w-3.5 h-3.5 accent-[#111827] rounded"
                />
                <span>Include me in equal split (÷ {addSplitDivisor})</span>
              </label>
            ) : selectedFriends.length > 0 ? (
              <div className="mt-2.5 space-y-2 p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1220] border border-[#E2E8F0] dark:border-[#1E293B]">
                <div className="text-[11px] font-semibold text-[#334155] dark:text-[#CBD5E1]">
                  Enter Exact Share For Each Friend ({pickedExpense?.currency || 'MYR'})
                </div>
                {selectedFriends.map((f) => (
                  <div key={f.id} className="flex items-center justify-between gap-3">
                    <span className="text-xs font-medium text-[#0F172A] dark:text-[#F8FAFC] truncate">
                      {f.label.split(' · ')[0]}
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      placeholder="0.00"
                      value={customAmounts[f.id] ?? ''}
                      onChange={(e) => {
                        setCustomAmounts((p) => ({ ...p, [f.id]: e.target.value }));
                        setAddErrors((p) => ({ ...p, custom: '' }));
                      }}
                      className={`ledger-input w-32 py-1 text-right tabular-nums ${addErrors.custom ? 'ledger-input-error' : ''}`}
                    />
                  </div>
                ))}
                {addErrors.custom && <span className="field-error-text block">{addErrors.custom}</span>}
              </div>
            ) : null}

            {pickedExpense && (
              <div className="mt-2.5 p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1220] border border-[#E2E8F0] dark:border-[#1E293B] space-y-1 text-xs">
                <div className="flex justify-between text-[#64748B]">
                  <span>Original Unsplit Total</span>
                  <span className="tabular-nums font-semibold">
                    {formatCurrency(addUnsplitTotal, pickedExpense.currency)}
                  </span>
                </div>
                {splitMode === 'custom' ? (
                  <>
                    <div className="flex justify-between font-bold text-[#059669] dark:text-[#34D399]">
                      <span>Friends Total ({selectedFriends.length})</span>
                      <span className="tabular-nums">
                        {formatCurrency(customAssignedTotal, pickedExpense.currency)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[#475569] dark:text-[#94A3B8]">
                      <span>Your Share (Remaining)</span>
                      <span className="tabular-nums font-semibold">
                        {formatCurrency(customOwnerRemaining, pickedExpense.currency)}
                      </span>
                    </div>
                  </>
                ) : (
                  addSplitDivisor > 1 && (
                    <div className="flex justify-between font-bold text-[#059669] dark:text-[#34D399]">
                      <span>Equal Split (÷ {addSplitDivisor}) Per Friend</span>
                      <span className="tabular-nums">
                        {formatCurrency(addPerFriendTotal, pickedExpense.currency)}
                      </span>
                    </div>
                  )
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Payment Method</label>
              <select
                value={addPayMethod}
                onChange={(e) => setAddPayMethod(e.target.value)}
                className="ledger-input"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {formatLabel(pm)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Status</label>
              <select
                value={addStatus}
                onChange={(e) => setAddStatus(e.target.value as 'unpaid' | 'paid')}
                className="ledger-input"
              >
                <option value="unpaid">Unpaid</option>
                <option value="paid">Paid</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAddModalOpen(false)} className="btn-secondary text-xs py-2">
              Cancel
            </button>
            <LoadingButton type="submit" loading={creating} loadingText="Saving..." className="text-xs py-2">
              Create Friend Split
            </LoadingButton>
          </div>
        </form>
      </Modal>

      {/* 编辑分账居中弹窗 */}
      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="Edit Friend Split"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSaveEdit} noValidate className="space-y-3.5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Payment Date</label>
              <input
                type="date"
                value={editForm.payment_date}
                onChange={(e) => setEditForm({ ...editForm, payment_date: e.target.value })}
                className="ledger-input"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Time</label>
              <input
                type="time"
                step="1"
                value={editForm.time}
                onChange={(e) => setEditForm({ ...editForm, time: e.target.value })}
                className="ledger-input"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Payment Method</label>
              <select
                value={editForm.payment_method}
                onChange={(e) => setEditForm({ ...editForm, payment_method: e.target.value })}
                className="ledger-input"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {formatLabel(pm)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Status</label>
              <select
                value={editForm.status}
                onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                className="ledger-input"
              >
                <option value="unpaid">Unpaid</option>
                <option value="paid">Paid</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-[#334155] mb-1">Payment Note</label>
            <input
              type="text"
              value={editForm.payment_note}
              onChange={(e) => setEditForm({ ...editForm, payment_note: e.target.value })}
              className="ledger-input"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditTarget(null)} className="btn-secondary text-xs py-2">
              Cancel
            </button>
            <LoadingButton type="submit" loading={savingEdit} loadingText="Updating..." className="text-xs py-2">
              Update Split
            </LoadingButton>
          </div>
        </form>
      </Modal>

      {/* DuitNow QR 与一键分享链接弹窗 */}
      <Modal
        open={qrModalOpen}
        onClose={() => setQrModalOpen(false)}
        title="DuitNow QR & Shareable Payment Link"
        maxWidthClass="max-w-md"
      >
        {qrLoading ? (
          <div className="py-10 text-center text-xs text-[#64748B]">Generating DuitNow EMVCo QR Code...</div>
        ) : qrKit ? (
          <div className="space-y-4 text-center text-xs">
            <div className="space-y-1">
              <div className="font-bold text-sm text-[#0F172A]">
                {formatLabel(qrKit.split?.friend_name)} · {formatLabel(qrKit.split?.items_name)}
              </div>
              <div className="font-display font-extrabold text-2xl text-[#0F172A] tabular-nums">
                {formatCurrency(qrKit.split?.total_price, qrKit.split?.currency)}
              </div>
              <div className="text-[11px] text-[#64748B]">
                DuitNow ID: <strong className="font-mono text-[#0F172A]">{qrKit.duitnow_id}</strong> · Ref: {qrKit.reference}
              </div>
            </div>

            {qrKit.qr_data_url && (
              <div className="inline-block p-3 bg-white rounded-2xl border border-[#CBD5E1] shadow-xs">
                <img src={qrKit.qr_data_url} alt="DuitNow QR" className="w-52 h-52 object-contain" />
              </div>
            )}

            <div className="p-2.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-left break-all font-mono text-[11px] text-[#334155]">
              {qrKit.share_url}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(qrKit.share_url);
                  showSuccess('Link Copied', 'Public DuitNow Payment Link Copied To Clipboard.');
                }}
                className="btn-secondary py-2 px-3 text-xs"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Pay Link</span>
              </button>
              <a
                href={qrKit.whatsapp_url}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary py-2 px-3 text-xs"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>WhatsApp Remind</span>
              </a>
              <a
                href={qrKit.share_url}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary py-2 px-3 text-xs"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open Page</span>
              </a>
            </div>
          </div>
        ) : null}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Friend Split"
        message={`Remove split record for "${formatLabel(deleteTarget?.friend_name)}" (${formatCurrency(
          deleteTarget?.total_price || 0,
          deleteTarget?.currency
        )})?`}
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </AppShell>
  );
}
