/**
 * 文件说明：支出管理页面（完整表格列、Items Line 明细、左下方 Add & AI Scan 按钮、服务端百万级分页、居中弹窗与红框验证）
 */
'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Camera, Plus, Pencil, Trash2, Users, Eye, CheckSquare, Mic, Upload, Download } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiRequest, withMinDelay } from '@/lib/api';
import { formatCurrency, formatDate, formatDateTime, formatLabel, formatTime } from '@/lib/format';
import { fileToCompressedDataUrl, downloadDocumentImage } from '@/lib/imageUtils';
import { DocumentImageLightbox } from '@/components/DocumentImageLightbox';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { LoadingButton } from '@/components/LoadingButton';
import { PaginationBar } from '@/components/Pagination';
import { FilterBar } from '@/components/FilterBar';
import { ConfirmDeleteModal } from '@/components/ConfirmDeleteModal';
import { Modal } from '@/components/Modal';
import { VoiceQuickLogModal } from '@/components/VoiceQuickLogModal';
import { AiDocumentScanModal } from '@/components/AiDocumentScanModal';
import { FriendMultiSelect, FriendOptionItem } from '@/components/FriendMultiSelect';

interface CategoryOption {
  id: string;
  name: string;
  is_system_default: boolean;
}
interface PaymentMethodOption {
  id: string;
  name: string;
  is_system_default: boolean;
}
interface CurrencyOption {
  id: string;
  code: string;
  name: string;
  symbol: string;
  is_system_default: boolean;
}
interface LhdnTagOption {
  id: string;
  tag_key: string;
  label: string;
  annual_cap_myr: number;
  is_system_default: boolean;
}

interface ExpenseLineItem {
  id?: string;
  expense_id?: string;
  items_name: string;
  quantity: number | string;
  unit_price?: number | string | null;
  original_price: number | string;
  tax: number | string;
  total_price: number | string;
}

interface ExpenseRecord {
  id: string;
  user_id?: string;
  items_name: string;
  category: string;
  date: string;
  time: string;
  original_total_price: number;
  tax_rate?: number;
  total_tax: number;
  service_charge_rate?: number;
  service_charge?: number;
  other_charges?: number;
  total_price: number;
  payment_method: string;
  entry_source: string;
  currency: string;
  exchange_rate?: number;
  base_amount_myr?: number;
  tax_relief_category?: string;
  notes: string;
  document_image?: string;
  created_at?: string;
  updated_at?: string;
  items_line: ExpenseLineItem[];
}

interface FriendOption {
  id: string;
  label: string;
  type: 'user' | 'record';
}

function nowTimeStr() {
  return new Date().toTimeString().slice(0, 8);
}

export default function ExpensesPage() {
  const { user, canAccessPage, refreshUser, refreshNotificationCount } = useAuth();
  const { showSuccess, showError } = useAlert();

  // 1. 列表数据与服务端分页状态（支持 1M+ 级别数据）
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 25, total_pages: 1 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [scanModalOpen, setScanModalOpen] = useState(false);

  // 1b. 来自数据库的字典下拉数据（Category、Payment Method、Currency、LHDN Tag）
  const [dbCategories, setDbCategories] = useState<CategoryOption[]>([]);
  const [dbPaymentMethods, setDbPaymentMethods] = useState<PaymentMethodOption[]>([]);
  const [dbCurrencies, setDbCurrencies] = useState<CurrencyOption[]>([]);
  const [dbLhdnTags, setDbLhdnTags] = useState<LhdnTagOption[]>([]);

  // 2. 筛选条件（搜索防抖 300ms）
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [month, setMonth] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);

  // 3. 弹窗状态（View / Split / Delete / Add-Edit）
  const [viewExpense, setViewExpense] = useState<ExpenseRecord | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ src: string; title: string; fileName: string } | null>(null);
  const [splitExpense, setSplitExpense] = useState<ExpenseRecord | null>(null);
  const [splitMode, setSplitMode] = useState<'full' | 'items'>('items');
  const [checkedItemIds, setCheckedItemIds] = useState<Record<string, boolean>>({});
  const [splitPaymentMethod, setSplitPaymentMethod] = useState('duitnow');
  const [friendOptions, setFriendOptions] = useState<FriendOption[]>([]);
  const [selectedFriends, setSelectedFriends] = useState<FriendOptionItem[]>([]);
  const [includeOwnerInSplit, setIncludeOwnerInSplit] = useState(false);
  const [splitErrors, setSplitErrors] = useState<Record<string, string>>({});
  const [tagging, setTagging] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<ExpenseRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    items_name: '',
    category: 'dining',
    date: new Date().toISOString().slice(0, 10),
    time: nowTimeStr(),
    payment_method: 'card',
    entry_source: 'manual',
    currency: 'MYR',
    tax_relief_category: 'none',
    original_total_price: '',
    tax_rate: '',
    total_tax: '0',
    service_charge_rate: '',
    service_charge: '',
    other_charges: '',
    total_price: '',
    notes: '',
    document_image: '',
    items_line: [
      { items_name: '', quantity: 1, original_price: 0, tax: 0, total_price: 0 },
    ] as ExpenseLineItem[],
  });

  // 2b. 从数据库加载 5 大下拉字典选项
  const loadMasterOptions = useCallback(async () => {
    try {
      const res = await apiRequest<{
        categories: CategoryOption[];
        payment_methods: PaymentMethodOption[];
        currencies: CurrencyOption[];
        lhdn_tax_tags: LhdnTagOption[];
      }>('/master/expense-options');
      setDbCategories(res.categories || []);
      setDbPaymentMethods(res.payment_methods || []);
      setDbCurrencies(res.currencies || []);
      setDbLhdnTags(res.lhdn_tax_tags || []);
    } catch {
      // 忽略静默异常
    }
  }, []);

  useEffect(() => {
    loadMasterOptions();
  }, [loadMasterOptions]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  // 4. 分页请求后端支出列表
  const loadExpenses = useCallback(
    async (showToast = false) => {
      if (!canAccessPage('expenses')) {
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

        const res = await apiRequest<{ expenses: ExpenseRecord[]; pagination: any }>(
          `/expenses?${qs.toString()}`
        );
        setExpenses(res.expenses || []);
        if (res.pagination) setPagination(res.pagination);
        if (showToast) showSuccess('Expenses Refreshed', 'Expense Records Synced With Database.');
      } catch (err: any) {
        showError('Failed To Load Expenses', err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [canAccessPage, page, debouncedSearch, category, month, startDate, endDate, showError, showSuccess]
  );

  useEffect(() => {
    loadExpenses(false);
  }, [loadExpenses]);

  // 4b. 监听 AI 助手 Function Calling 写入/修改/删除支出事件并自动刷新表格
  useEffect(() => {
    const onAiUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail?.modules || detail.modules.includes('expenses')) {
        loadExpenses(false);
      }
    };
    window.addEventListener('tracker:ledger-updated', onAiUpdated);
    return () => window.removeEventListener('tracker:ledger-updated', onAiUpdated);
  }, [loadExpenses]);

  // 5. 加载可分账的好友列表（默认加载个人 Friend Records，输入 >=2 字符按需安全检索已注册用户）
  const loadFriendOptions = useCallback(async (query = '') => {
    try {
      const cleanQ = query.trim();
      const [usersRes, recRes] = await Promise.all([
        cleanQ.length >= 2
          ? apiRequest<{ friends: any[] }>(`/users/friends/search?q=${encodeURIComponent(cleanQ)}`)
          : Promise.resolve({ friends: [] }),
        apiRequest<{ friends: any[] }>('/friends?limit=100'),
      ]);
      const opts: FriendOption[] = [];
      for (const u of usersRes.friends || []) {
        opts.push({
          id: `user:${u.id}`,
          label: `${u.fullName} (${u.email}) · Registered Account`,
          type: 'user',
        });
      }
      for (const r of recRes.friends || []) {
        opts.push({
          id: `record:${r.id}`,
          label: `${formatLabel(r.friend_name)} (${formatLabel(r.category)}) · Friend Record`,
          type: 'record',
        });
      }
      setFriendOptions(opts);
    } catch {
      // 忽略静默异常
    }
  }, []);

  // 6. 打开新增 / 编辑弹窗
  const openAddModal = () => {
    setEditingId(null);
    setFormErrors({});
    setForm({
      items_name: '',
      category: dbCategories[0]?.name || 'dining',
      date: new Date().toISOString().slice(0, 10),
      time: '',
      payment_method: dbPaymentMethods[0]?.name || 'cash',
      entry_source: 'manual',
      currency: user?.currency || dbCurrencies[0]?.code || 'MYR',
      tax_relief_category: dbLhdnTags[0]?.tag_key || 'none',
      original_total_price: '',
      tax_rate: '',
      total_tax: '',
      service_charge_rate: '',
      service_charge: '',
      other_charges: '',
      total_price: '',
      notes: '',
      document_image: '',
      items_line: [{ items_name: '', quantity: 1, unit_price: '', original_price: '', tax: '', total_price: '' }],
    });
    setModalOpen(true);
  };

  const openEditModal = (exp: ExpenseRecord) => {
    setEditingId(exp.id);
    setFormErrors({});
    setForm({
      items_name: formatLabel(exp.items_name),
      category: exp.category,
      date: exp.date,
      time: exp.time || '',
      payment_method: exp.payment_method || 'cash',
      entry_source: exp.entry_source || 'manual',
      currency: exp.currency || 'MYR',
      tax_relief_category: exp.tax_relief_category || 'none',
      original_total_price: String(exp.original_total_price),
      tax_rate: exp.tax_rate ? String(exp.tax_rate) : '',
      total_tax: String(exp.total_tax),
      service_charge_rate: exp.service_charge_rate ? String(exp.service_charge_rate) : '',
      service_charge: exp.service_charge ? String(exp.service_charge) : '',
      other_charges: exp.other_charges ? String(exp.other_charges) : '',
      total_price: String(exp.total_price),
      notes: exp.notes || '',
      document_image: exp.document_image || '',
      items_line:
        exp.items_line.length > 0
          ? exp.items_line.map((it) => ({
              ...it,
              quantity: Math.max(1, Math.round(Number(it.quantity || 1))),
              unit_price: it.unit_price !== null && it.unit_price !== undefined ? it.unit_price : '',
              items_name: formatLabel(it.items_name),
            }))
          : [{ items_name: '', quantity: 1, unit_price: '', original_price: '', tax: '', total_price: '' }],
    });
    setModalOpen(true);
  };

  // 8. 更新单行 Items Line（Unit Price 可选留空；填单价自动算 Total Price，也可直接填 Total Price）
  const updateFormItem = (idx: number, key: keyof ExpenseLineItem, val: string) => {
    setForm((prev) => {
      const next = [...prev.items_line];
      const item = { ...next[idx] };
      if (key === 'items_name') item.items_name = val;
      if (key === 'quantity') item.quantity = val;
      if (key === 'unit_price') {
        item.unit_price = val;
        item.original_price = val;
      }
      if (key === 'original_price') item.original_price = val;
      if (key === 'tax') item.tax = val;
      if (key === 'total_price') item.total_price = val;

      const qtyNum = Math.max(1, Number(item.quantity || 1));
      const taxNum = Number(item.tax || 0);
      const hasUnit = String(item.unit_price ?? '').trim() !== '';

      if (key === 'total_price') {
        const totNum = Math.max(0, Number(val || 0));
        item.original_price = Number((Math.max(0, totNum - taxNum) / qtyNum).toFixed(2));
      } else if (hasUnit) {
        const unitNum = Math.max(0, Number(item.unit_price || 0));
        item.original_price = unitNum;
        item.total_price = Number((qtyNum * unitNum + taxNum).toFixed(2));
      } else if (String(item.total_price ?? '').trim() !== '') {
        const totNum = Math.max(0, Number(item.total_price || 0));
        item.original_price = Number((Math.max(0, totNum - taxNum) / qtyNum).toFixed(2));
      } else {
        item.original_price = 0;
        item.total_price = taxNum > 0 ? Number(taxNum.toFixed(2)) : '';
      }

      next[idx] = item;
      return { ...prev, items_line: next };
    });
    if (formErrors.items_line) setFormErrors((p) => ({ ...p, items_line: '' }));
  };

  const validItemsPreview = form.items_line.filter((it) => it.items_name.trim().length > 0);
  const computedOriginalTotal =
    validItemsPreview.length > 0
      ? Number(
          validItemsPreview
            .reduce((s, it) => s + Number(it.quantity || 0) * Number(it.original_price || 0), 0)
            .toFixed(2)
        )
      : Number(form.original_total_price || 0);
  const itemLineTaxTotal = Number(
    validItemsPreview.reduce((s, it) => s + Number(it.tax || 0), 0).toFixed(2)
  );
  const computedServiceCharge =
    form.service_charge_rate !== ''
      ? Number(((computedOriginalTotal * Number(form.service_charge_rate || 0)) / 100).toFixed(2))
      : Number(form.service_charge || 0);
  const computedTaxTotal =
    form.tax_rate !== ''
      ? Number(((computedOriginalTotal * Number(form.tax_rate || 0)) / 100).toFixed(2))
      : form.total_tax !== ''
      ? Number(form.total_tax || 0)
      : itemLineTaxTotal;
  const computedOtherCharges = Number(form.other_charges || 0);
  const computedGrandTotal = Number(
    (computedOriginalTotal + computedServiceCharge + computedTaxTotal + computedOtherCharges).toFixed(2)
  );

  // 9. 表单红框验证（Time 改为非必填）
  const validateExpenseForm = () => {
    const next: Record<string, string> = {};
    if (!form.items_name.trim()) next.items_name = 'Items Name Is Required.';
    if (!form.date) next.date = 'Date Is Required.';
    if (!form.payment_method) next.payment_method = 'Payment Method Is Required.';

    if (validItemsPreview.length === 0) {
      if (!form.original_total_price || Number(form.original_total_price) <= 0) {
        next.original_total_price = 'Enter A Positive Original Total Price Or Add Line Items.';
      }
      if (Number(form.total_tax || 0) < 0) next.total_tax = 'Tax Cannot Be Negative.';
    } else {
      const badRow = validItemsPreview.find(
        (it) => Number(it.quantity || 0) <= 0 || Number(it.original_price || 0) < 0 || Number(it.tax || 0) < 0
      );
      if (badRow) {
        next.items_line = 'Each Line Item Must Have Quantity > 0 And Non-Negative Price/Tax.';
      }
    }
    if (computedServiceCharge < 0) next.service_charge = 'Service Charge Cannot Be Negative.';
    if (computedTaxTotal < 0) next.total_tax = 'Tax Cannot Be Negative.';

    setFormErrors(next);
    return Object.keys(next).length === 0;
  };

  // 10. 提交保存支出（发送小写字段至后端）
  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !validateExpenseForm()) return;
    setSaving(true);
    try {
      const payload = {
        items_name: form.items_name.trim().toLowerCase(),
        category: form.category.toLowerCase(),
        date: form.date,
        time: form.time.trim(),
        payment_method: form.payment_method.toLowerCase(),
        entry_source: (form.entry_source || 'manual').toLowerCase(),
        currency: form.currency || 'MYR',
        tax_relief_category: form.tax_relief_category || 'none',
        original_total_price: computedOriginalTotal,
        tax_rate: Number(form.tax_rate || 0),
        total_tax: computedTaxTotal,
        service_charge_rate: Number(form.service_charge_rate || 0),
        service_charge: computedServiceCharge,
        other_charges: computedOtherCharges,
        total_price: computedGrandTotal,
        notes: form.notes.trim(),
        document_image: form.document_image || '',
        items_line: validItemsPreview.map((it) => ({
          items_name: it.items_name.trim().toLowerCase(),
          quantity: Math.max(1, Math.round(Number(it.quantity || 1))),
          unit_price: String(it.unit_price ?? '').trim() !== '' ? Number(it.unit_price) : null,
          original_price: Number(it.original_price || 0),
          tax: Number(it.tax || 0),
          total_price: Number(it.total_price || 0),
        })),
      };

      if (editingId) {
        const res = await withMinDelay(apiRequest(`/expenses/${editingId}`, { method: 'PUT', body: payload }), 300);
        showSuccess('Expense Updated', res.message);
      } else {
        const res = await withMinDelay(apiRequest('/expenses', { method: 'POST', body: payload }), 300);
        showSuccess('Expense Added', res.message);
      }
      setModalOpen(false);
      await loadExpenses(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Save Failed', err.message);
    } finally {
      setSaving(false);
    }
  };

  // 11. 删除确认
  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await withMinDelay(apiRequest(`/expenses/${deleteTarget.id}`, { method: 'DELETE' }), 300);
      showSuccess('Expense Deleted', res.message);
      setDeleteTarget(null);
      await loadExpenses(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Delete Failed', err.message);
    } finally {
      setDeleting(false);
    }
  };

  // 12. 打开好友分账弹窗（支持整笔费用或选择 1+ 明细行）
  const openSplitModal = (exp: ExpenseRecord) => {
    setSplitExpense(exp);
    setSplitMode(exp.items_line.length > 0 ? 'items' : 'full');
    const init: Record<string, boolean> = {};
    exp.items_line.forEach((it) => {
      if (it.id) init[it.id] = false;
    });
    setCheckedItemIds(init);
    setSelectedFriends([]);
    setIncludeOwnerInSplit(false);
    setSplitPaymentMethod(exp.payment_method || 'duitnow');
    setSplitErrors({});
    loadFriendOptions('');
  };

  const selectedIds = Object.entries(checkedItemIds)
    .filter(([, checked]) => checked)
    .map(([id]) => id);

  const splitPreviewTotals = (() => {
    if (!splitExpense) return { orig: 0, tax: 0, total: 0 };
    if (splitMode === 'full') {
      return {
        orig: splitExpense.original_total_price,
        tax: splitExpense.total_tax,
        total: splitExpense.total_price,
      };
    }
    const picked = splitExpense.items_line.filter((it) => it.id && checkedItemIds[it.id]);
    return {
      orig: Number(picked.reduce((s, it) => s + Number(it.quantity || 0) * Number(it.original_price || 0), 0).toFixed(2)),
      tax: Number(picked.reduce((s, it) => s + Number(it.tax || 0), 0).toFixed(2)),
      total: Number(picked.reduce((s, it) => s + Number(it.total_price || 0), 0).toFixed(2)),
    };
  })();

  const splitDivisor = Math.max(1, selectedFriends.length + (includeOwnerInSplit ? 1 : 0));
  const perFriendShareTotals = {
    orig: Number((splitPreviewTotals.orig / splitDivisor).toFixed(2)),
    tax: Number((splitPreviewTotals.tax / splitDivisor).toFixed(2)),
    total: Number((splitPreviewTotals.total / splitDivisor).toFixed(2)),
  };

  const handleTagFriend = async () => {
    if (!splitExpense || tagging) return;
    const nextErr: Record<string, string> = {};
    if (selectedFriends.length === 0) nextErr.friend = 'Please Select At Least One Friend Account Or Friend Record.';
    if (splitMode === 'items' && selectedIds.length === 0) {
      nextErr.items = 'Select At Least One Line Item Or Switch To Full Expense Mode.';
    }
    setSplitErrors(nextErr);
    if (Object.keys(nextErr).length > 0) return;

    const friendsPayload = selectedFriends.map((f) => {
      const [kind, id] = f.id.split(':');
      return {
        friend_user_id: kind === 'user' ? id : null,
        friend_record_id: kind === 'record' ? id : null,
      };
    });

    setTagging(true);
    try {
      const res = await withMinDelay(
        apiRequest('/splits', {
          method: 'POST',
          body: {
            expense_id: splitExpense.id,
            friends: friendsPayload,
            split_divisor: splitDivisor,
            split_mode: splitMode,
            selected_item_ids: splitMode === 'items' ? selectedIds : [],
            payment_method: splitPaymentMethod,
            status: 'unpaid',
          },
        }),
        320
      );
      showSuccess('Friend Split Created', res.message);
      setSplitExpense(null);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Tag Friend Failed', err.message);
    } finally {
      setTagging(false);
    }
  };

  const cur = user?.currency || 'MYR';

  return (
    <AppShell
      title="Expense Tracker"
      subtitle="Full Expense Ledger With Items Line, AI Document Scan & Friend Split Tagging"
      requiredPageKey="expenses"
    >
      <div className="space-y-4">
        {/* 筛选区 + 左下方 AI Receipt Scan 与 Add Expense 按钮 + Refresh 按钮 */}
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search Items Name, Payment Method, Notes..."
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
            ...dbCategories.map((c) => ({ value: c.name, label: formatLabel(c.name) })),
          ]}
          onReset={() => {
            setSearch('');
            setCategory('all');
            setMonth('');
            setStartDate('');
            setEndDate('');
            setPage(1);
          }}
          onRefresh={() => loadExpenses(true)}
          refreshing={refreshing}
          bottomLeftSlot={
            <>
              <button type="button" onClick={openAddModal} className="btn-primary py-2 text-xs">
                <Plus className="w-3.5 h-3.5" />
                <span>Add Expense</span>
              </button>
              <button
                type="button"
                onClick={() => setScanModalOpen(true)}
                className="btn-secondary py-2 text-xs"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>AI Document Scan</span>
              </button>
              <button
                type="button"
                onClick={() => setVoiceModalOpen(true)}
                className="btn-secondary py-2 text-xs"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>Voice / WhatsApp Log</span>
              </button>
            </>
          }
        />

        {/* 支出明细主表（展示全部要求列，零截断） */}
        <div className="ledger-card overflow-hidden">
          {loading ? (
            <div className="p-8 text-center text-sm text-[#64748B]">Loading Expenses...</div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E5E7EB]">
                    <tr>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">No</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Items Name</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Category</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Date</th>
                      <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Original Total Price</th>
                      <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Total Tax</th>
                      <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Total Price</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Time</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Payment Method</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Entry Source</th>
                      <th className="px-4 py-3 font-semibold text-right whitespace-nowrap sticky-action-th">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {expenses.length === 0 ? (
                      <tr>
                        <td colSpan={11} className="px-5 py-10 text-center text-[#64748B]">
                          No Expense Records Found.
                        </td>
                      </tr>
                    ) : (
                      expenses.map((exp, idx) => (
                        <tr key={exp.id} className="hover:bg-[#F8FAFC]">
                          <td className="px-4 py-3 font-mono font-semibold text-[#64748B] tabular-nums whitespace-nowrap">
                            {(pagination.page - 1) * pagination.limit + idx + 1}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-[#0F172A] text-sm break-words">
                              {formatLabel(exp.items_name)}
                            </div>
                            <div className="text-[11px] text-[#64748B] flex flex-wrap items-center gap-1.5 mt-0.5">
                              <span>
                                {exp.items_line.length} Line Item{exp.items_line.length === 1 ? '' : 's'}
                              </span>
                              {exp.tax_relief_category && exp.tax_relief_category !== 'none' && (
                                <span className="px-1.5 py-0.5 rounded bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0] text-[10px] font-bold">
                                  LHDN: {formatLabel(exp.tax_relief_category)}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span className="px-2.5 py-0.5 rounded-full font-semibold bg-white border border-[#E2E8F0] text-[#334155]">
                              {formatLabel(exp.category)}
                            </span>
                          </td>
                          <td className="px-4 py-3 tabular-nums text-[#475569] whitespace-nowrap">
                            {formatDate(exp.date)}
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums text-[#334155] whitespace-nowrap">
                            {formatCurrency(exp.original_total_price, exp.currency)}
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums text-[#64748B] whitespace-nowrap">
                            {formatCurrency(exp.total_tax, exp.currency)}
                          </td>
                          <td className="px-4 py-3 text-right font-bold text-sm tabular-nums text-[#0F172A] whitespace-nowrap">
                            <div>{formatCurrency(exp.total_price, exp.currency)}</div>
                            {exp.currency !== 'MYR' && exp.base_amount_myr ? (
                              <div className="text-[10px] font-medium text-[#64748B]">
                                ≈ RM {Number(exp.base_amount_myr).toFixed(2)}
                              </div>
                            ) : null}
                          </td>
                          <td className="px-4 py-3 tabular-nums text-[#64748B] whitespace-nowrap">
                            {formatTime(exp.time)}
                          </td>
                          <td className="px-4 py-3 text-[#334155] whitespace-nowrap">
                            {formatLabel(exp.payment_method)}
                          </td>
                          <td className="px-4 py-3 text-[#475569] whitespace-nowrap">
                            {formatLabel(exp.entry_source)}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap sticky-action-td">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openSplitModal(exp)}
                                className="btn-primary py-1.5 px-2.5 text-xs"
                              >
                                <Users className="w-3.5 h-3.5" />
                                <span>Split / Tag</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setViewExpense(exp)}
                                className="btn-secondary py-1.5 px-2.5 text-xs"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>View</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditModal(exp)}
                                className="btn-secondary py-1.5 px-2 text-xs"
                                title="Edit Expense"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(exp)}
                                className="btn-secondary py-1.5 px-2 text-xs text-[#DC2626] hover:border-[#FCA5A5] hover:bg-[#FEF2F2]"
                                title="Delete Expense"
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

      {/* 查看支出详情与 Items Line 居中弹窗 */}
      <Modal
        open={Boolean(viewExpense)}
        onClose={() => setViewExpense(null)}
        title="Expense Details"
        subtitle={viewExpense ? formatLabel(viewExpense.items_name) : ''}
        maxWidthClass="max-w-2xl"
      >
        {viewExpense && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E5E7EB]">
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Item Name</span>
                <span className="font-bold text-[#0F172A]">{formatLabel(viewExpense.items_name)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Category</span>
                <span className="font-semibold">{formatLabel(viewExpense.category)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Payment Method</span>
                <span>{formatLabel(viewExpense.payment_method)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Date</span>
                <span className="tabular-nums">{formatDate(viewExpense.date)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Time</span>
                <span className="tabular-nums">{formatTime(viewExpense.time)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Currency</span>
                <span className="font-semibold">{viewExpense.currency || 'MYR'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Exchange Rate</span>
                <span className="tabular-nums">{Number(viewExpense.exchange_rate ?? 1).toFixed(6)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Base Amount (MYR)</span>
                <span className="tabular-nums font-semibold">
                  RM {Number(viewExpense.base_amount_myr ?? viewExpense.total_price ?? 0).toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Malaysia LHDN Tax Relief Tag</span>
                <span>{formatLabel(viewExpense.tax_relief_category || 'none')}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Entry Source</span>
                <span>{formatLabel(viewExpense.entry_source)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Created At</span>
                <span className="tabular-nums">{viewExpense.created_at ? formatDateTime(viewExpense.created_at) : '—'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Updated At</span>
                <span className="tabular-nums">{viewExpense.updated_at ? formatDateTime(viewExpense.updated_at) : '—'}</span>
              </div>
            </div>

            {/* 单据图片展示框（含 View 大图与 Download 按钮） */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-[#0F172A]">Document Image</div>
                {viewExpense.document_image && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setLightboxImage({
                          src: viewExpense.document_image || '',
                          title: `Document Image · ${formatLabel(viewExpense.items_name)}`,
                          fileName: `${viewExpense.items_name || 'expense'}-${viewExpense.date || 'receipt'}`,
                        })
                      }
                      className="btn-secondary py-1 px-2.5 text-[11px] inline-flex items-center gap-1.5"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>View</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadDocumentImage(
                          viewExpense.document_image || '',
                          `${viewExpense.items_name || 'expense'}-${viewExpense.date || 'receipt'}`
                        )
                      }
                      className="btn-secondary py-1 px-2.5 text-[11px] inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download</span>
                    </button>
                  </div>
                )}
              </div>
              <div className="rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3">
                {viewExpense.document_image ? (
                  <div className="rounded-lg border border-[#E2E8F0] bg-white p-2 flex items-center justify-center overflow-hidden">
                    <img
                      src={viewExpense.document_image}
                      alt={formatLabel(viewExpense.items_name) || 'Expense Document'}
                      className="max-h-80 w-full object-contain rounded"
                    />
                  </div>
                ) : (
                  <div className="py-6 text-center text-[#64748B] border border-dashed border-[#CBD5E1] rounded-lg">
                    No Document Image Attached.
                  </div>
                )}
              </div>
            </div>

            {/* 完整分组 Notes 展示框 */}
            <div className="space-y-2">
              <div className="font-bold text-[#0F172A]">Notes</div>
              <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E5E7EB] text-[#0F172A] whitespace-pre-wrap break-words leading-relaxed">
                {viewExpense.notes ? viewExpense.notes : '—'}
              </div>
            </div>

            <div className="space-y-2">
              <div className="font-bold text-[#0F172A]">Items Line</div>
              {viewExpense.items_line.length === 0 ? (
                <p className="text-[#64748B]">No Line Items Attached.</p>
              ) : (
                <div className="overflow-x-auto border border-[#E5E7EB] rounded-xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E5E7EB]">
                      <tr>
                        <th className="px-3 py-2 font-semibold whitespace-nowrap">No</th>
                        <th className="px-3 py-2 font-semibold">Item Name</th>
                        <th className="px-3 py-2 font-semibold text-right">Qty</th>
                        <th className="px-3 py-2 font-semibold text-right">Unit Price</th>
                        <th className="px-3 py-2 font-semibold text-right">Tax</th>
                        <th className="px-3 py-2 font-semibold text-right">Total Price</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F5F9]">
                      {viewExpense.items_line.map((it, idx) => (
                        <tr key={it.id || idx}>
                          <td className="px-3 py-2 font-mono text-[#64748B] tabular-nums whitespace-nowrap">{idx + 1}</td>
                          <td className="px-3 py-2 font-medium text-[#0F172A]">{formatLabel(it.items_name)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{it.quantity}</td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {it.unit_price !== null && it.unit_price !== undefined
                              ? formatCurrency(Number(it.unit_price), viewExpense.currency)
                              : '—'}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatCurrency(Number(it.tax || 0), viewExpense.currency)}
                          </td>
                          <td className="px-3 py-2 text-right font-bold tabular-nums">
                            {formatCurrency(Number(it.total_price || 0), viewExpense.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="space-y-1.5 pt-2 border-t border-[#E5E7EB]">
              <div className="flex justify-between text-[#475569]">
                <span>Original Total Price</span>
                <span className="tabular-nums font-semibold">
                  {formatCurrency(viewExpense.original_total_price, viewExpense.currency)}
                </span>
              </div>
              {Number(viewExpense.service_charge || 0) > 0 && (
                <div className="flex justify-between text-[#475569]">
                  <span>
                    Service Charge{Number(viewExpense.service_charge_rate || 0) > 0 ? ` (${viewExpense.service_charge_rate}%)` : ''}
                  </span>
                  <span className="tabular-nums font-semibold">
                    {formatCurrency(viewExpense.service_charge || 0, viewExpense.currency)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-[#475569]">
                <span>
                  Total Tax{Number(viewExpense.tax_rate || 0) > 0 ? ` (${viewExpense.tax_rate}%)` : ''}
                </span>
                <span className="tabular-nums font-semibold">
                  {formatCurrency(viewExpense.total_tax, viewExpense.currency)}
                </span>
              </div>
              {Number(viewExpense.other_charges || 0) !== 0 && (
                <div className="flex justify-between text-[#475569]">
                  <span>Other Charges / Rounding</span>
                  <span className="tabular-nums font-semibold">
                    {formatCurrency(viewExpense.other_charges || 0, viewExpense.currency)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-sm font-bold text-[#0F172A] pt-1">
                <span>Total Price</span>
                <span className="tabular-nums">
                  {formatCurrency(viewExpense.total_price, viewExpense.currency)}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  const target = viewExpense;
                  setViewExpense(null);
                  openSplitModal(target);
                }}
                className="btn-primary text-xs py-2"
              >
                <Users className="w-3.5 h-3.5" />
                <span>Split / Tag Friend</span>
              </button>
              <button type="button" onClick={() => setViewExpense(null)} className="btn-secondary text-xs py-2">
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* 标记好友分账居中弹窗（支持整笔支出或选择 1+ Items Line） */}
      <Modal
        open={Boolean(splitExpense)}
        onClose={() => setSplitExpense(null)}
        title="Friend Splits & Tags"
        subtitle={splitExpense ? `${formatLabel(splitExpense.items_name)} · ${formatDate(splitExpense.date)}` : ''}
        maxWidthClass="max-w-xl"
      >
        {splitExpense && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSplitMode('full');
                  setSplitErrors((p) => ({ ...p, items: '' }));
                }}
                className={splitMode === 'full' ? 'btn-primary py-1.5 text-xs' : 'btn-secondary py-1.5 text-xs'}
              >
                Pay Full Expense Record
              </button>
              <button
                type="button"
                disabled={splitExpense.items_line.length === 0}
                onClick={() => {
                  setSplitMode('items');
                  setSplitErrors((p) => ({ ...p, items: '' }));
                }}
                className={splitMode === 'items' ? 'btn-primary py-1.5 text-xs' : 'btn-secondary py-1.5 text-xs'}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>Pay Selected Items Line</span>
              </button>
            </div>

            {splitMode === 'items' && splitExpense.items_line.length > 0 && (
              <div className="space-y-2 max-h-[220px] overflow-y-auto sidebar-scroll pr-1">
                {splitExpense.items_line.map((it) => {
                  const checked = Boolean(it.id && checkedItemIds[it.id]);
                  return (
                    <label
                      key={it.id}
                      className={`flex items-center justify-between gap-3 p-3 rounded-xl border cursor-pointer transition ${
                        checked ? 'bg-[#F1F5F9] border-[#334155]' : 'bg-white border-[#E5E7EB]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            if (it.id) {
                              setCheckedItemIds((p) => ({ ...p, [it.id!]: !p[it.id!] }));
                              setSplitErrors((p) => ({ ...p, items: '' }));
                            }
                          }}
                          className="w-4 h-4 accent-[#111827] shrink-0"
                        />
                        <span className="font-semibold text-[#0F172A] break-words">
                          {formatLabel(it.items_name)} ×{it.quantity} (Tax {formatCurrency(it.tax, splitExpense.currency)})
                        </span>
                      </span>
                      <span className="font-bold tabular-nums whitespace-nowrap">
                        {formatCurrency(it.total_price, splitExpense.currency)}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
            {splitErrors.items && <span className="field-error-text">{splitErrors.items}</span>}

            <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1220] border border-[#E2E8F0] dark:border-[#1E293B] space-y-1.5">
              <div className="text-[10px] font-bold uppercase text-[#64748B]">
                Original Unsplit Price (未平分原价)
              </div>
              <div className="flex justify-between text-[#64748B]">
                <span>Original Total Price</span>
                <span className="tabular-nums">{formatCurrency(splitPreviewTotals.orig, splitExpense.currency)}</span>
              </div>
              <div className="flex justify-between text-[#64748B]">
                <span>Total Tax</span>
                <span className="tabular-nums">{formatCurrency(splitPreviewTotals.tax, splitExpense.currency)}</span>
              </div>
              <div className="flex justify-between font-bold text-sm pt-1.5 border-t border-[#E2E8F0] dark:border-[#1E293B]">
                <span>Original Total</span>
                <span className="tabular-nums">{formatCurrency(splitPreviewTotals.total, splitExpense.currency)}</span>
              </div>

              {splitDivisor > 1 && (
                <div className="mt-2 pt-2 border-t border-dashed border-[#CBD5E1] dark:border-[#334155] space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-bold text-[#059669] dark:text-[#34D399]">
                    <span>Equal Split (÷ {splitDivisor} People)</span>
                    <span>Each Friend Pays</span>
                  </div>
                  <div className="flex justify-between text-[#64748B]">
                    <span>Per-Friend Original / Tax</span>
                    <span className="tabular-nums">
                      {formatCurrency(perFriendShareTotals.orig, splitExpense.currency)} + {formatCurrency(perFriendShareTotals.tax, splitExpense.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between font-bold text-sm text-[#059669] dark:text-[#34D399]">
                    <span>Per-Friend Split Total</span>
                    <span className="tabular-nums">{formatCurrency(perFriendShareTotals.total, splitExpense.currency)}</span>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">
                  Select Friend(s) — Search &amp; Multi-Select
                </label>
                <FriendMultiSelect
                  options={friendOptions}
                  selected={selectedFriends}
                  onChange={(next) => {
                    setSelectedFriends(next);
                    setSplitErrors((p) => ({ ...p, friend: '' }));
                  }}
                  onSearchQueryChange={(val) => loadFriendOptions(val)}
                  hasError={Boolean(splitErrors.friend)}
                />
                {splitErrors.friend && <span className="field-error-text">{splitErrors.friend}</span>}

                <label className="mt-2 inline-flex items-center gap-2 text-[11px] font-medium text-[#475569] dark:text-[#94A3B8] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeOwnerInSplit}
                    onChange={(e) => setIncludeOwnerInSplit(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#111827] rounded"
                  />
                  <span>
                    Include me in equal split (Total {splitDivisor} {splitDivisor === 1 ? 'person' : 'people'} — auto-divides price equally while keeping original price)
                  </span>
                </label>
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">Payment Method</label>
                <select
                  value={splitPaymentMethod}
                  onChange={(e) => setSplitPaymentMethod(e.target.value)}
                  className="ledger-input py-2 text-xs"
                >
                  {dbPaymentMethods.map((pm) => (
                    <option key={pm.id} value={pm.name}>
                      {formatLabel(pm.name)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSplitExpense(null)} className="btn-secondary text-xs py-2">
                Cancel
              </button>
              <LoadingButton
                type="button"
                loading={tagging}
                loadingText="Tagging..."
                onClick={handleTagFriend}
                className="text-xs py-2"
              >
                {selectedFriends.length > 1
                  ? `Tag ${selectedFriends.length} Friends (${formatCurrency(perFriendShareTotals.total, splitExpense.currency)} each)`
                  : `Tag Friend (${formatCurrency(perFriendShareTotals.total, splitExpense.currency)})`}
              </LoadingButton>
            </div>
          </div>
        )}
      </Modal>

      {/* 新增 / 编辑支出居中弹窗（含完整 Items Line 明细编辑器与表单红框验证） */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Edit Expense Record' : 'Add New Expense'}
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSaveExpense} noValidate className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <div className="sm:col-span-2 lg:col-span-1">
              <label className="block font-semibold text-[#334155] mb-1">Items Name *</label>
              <input
                type="text"
                value={form.items_name}
                onChange={(e) => {
                  setForm({ ...form, items_name: e.target.value });
                  setFormErrors((p) => ({ ...p, items_name: '' }));
                }}
                placeholder="e.g. Sushi Zanmai Dinner"
                className={`ledger-input ${formErrors.items_name ? 'ledger-input-error' : ''}`}
              />
              {formErrors.items_name && <span className="field-error-text">{formErrors.items_name}</span>}
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Category *</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="ledger-input"
              >
                {dbCategories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {formatLabel(c.name)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Payment Method *</label>
              <select
                value={form.payment_method}
                onChange={(e) => setForm({ ...form, payment_method: e.target.value })}
                className={`ledger-input ${formErrors.payment_method ? 'ledger-input-error' : ''}`}
              >
                {dbPaymentMethods.map((pm) => (
                  <option key={pm.id} value={pm.name}>
                    {formatLabel(pm.name)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Date *</label>
              <input
                type="date"
                value={form.date}
                onChange={(e) => {
                  setForm({ ...form, date: e.target.value });
                  setFormErrors((p) => ({ ...p, date: '' }));
                }}
                className={`ledger-input ${formErrors.date ? 'ledger-input-error' : ''}`}
              />
              {formErrors.date && <span className="field-error-text">{formErrors.date}</span>}
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Time (Optional)</label>
              <input
                type="time"
                step="1"
                value={form.time}
                onChange={(e) => {
                  setForm({ ...form, time: e.target.value });
                  setFormErrors((p) => ({ ...p, time: '' }));
                }}
                className="ledger-input"
              />
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Currency (Live FX)</label>
              <select
                value={form.currency}
                onChange={(e) => setForm({ ...form, currency: e.target.value })}
                className="ledger-input"
              >
                {dbCurrencies.map((c) => (
                  <option key={c.id} value={c.code}>
                    {c.code}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block font-semibold text-[#334155] mb-1">
                Malaysia LHDN Tax Relief Tag
              </label>
              <select
                value={form.tax_relief_category}
                onChange={(e) => setForm({ ...form, tax_relief_category: e.target.value })}
                className="ledger-input"
              >
                {dbLhdnTags.map((tag) => (
                  <option key={tag.id} value={tag.tag_key}>
                    {tag.annual_cap_myr > 0
                      ? `LHDN: ${tag.label} (Cap RM ${Number(tag.annual_cap_myr).toLocaleString()})`
                      : tag.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Items Line 编辑区域 */}
          <div className="space-y-2.5 p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E5E7EB]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-[#0F172A]">
                Items Line (Items Name · Quantity · Original Price · Tax · Total Price)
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
                <span>Add Line Item</span>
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
                      onChange={(e) => updateFormItem(idx, 'items_name', e.target.value)}
                      placeholder="Item Name"
                      className="ledger-input py-1.5 text-xs"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-1">
                    <label className="block text-[10px] font-semibold text-[#64748B] mb-0.5">Qty</label>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      placeholder="1"
                      value={it.quantity}
                      onChange={(e) => updateFormItem(idx, 'quantity', e.target.value)}
                      className="ledger-input py-1.5 text-xs tabular-nums"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <label className="block text-[10px] font-semibold text-[#64748B] mb-0.5">Unit Price</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Optional"
                      value={it.unit_price ?? ''}
                      onChange={(e) => updateFormItem(idx, 'unit_price', e.target.value)}
                      className="ledger-input py-1.5 text-xs tabular-nums"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <label className="block text-[10px] font-semibold text-[#64748B] mb-0.5">Tax</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Optional"
                      value={it.tax}
                      onChange={(e) => updateFormItem(idx, 'tax', e.target.value)}
                      className="ledger-input py-1.5 text-xs tabular-nums"
                    />
                  </div>
                  <div className="col-span-10 sm:col-span-2">
                    <label className="block text-[10px] font-semibold text-[#64748B] mb-0.5">Total Price</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="0.00"
                      value={it.total_price}
                      onChange={(e) => updateFormItem(idx, 'total_price', e.target.value)}
                      className="ledger-input py-1.5 text-xs font-bold tabular-nums"
                    />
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
                        title="Remove Item"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {formErrors.items_line && <span className="field-error-text">{formErrors.items_line}</span>}
          </div>

          {/* 整单汇总与自动税率/服务费/其他费用计算器（无论是否有明细行，均支持自由调整 Tax %、Service Charge % 与 Other Charges） */}
          <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1220] border border-[#E2E8F0] dark:border-[#1E293B] space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block font-semibold text-[#334155] mb-1">
                  Subtotal ({cur}) {validItemsPreview.length === 0 ? '*' : '(From Items)'}
                </label>
                {validItemsPreview.length === 0 ? (
                  <>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={form.original_total_price}
                      onChange={(e) => {
                        const val = e.target.value;
                        const sub = Number(val || 0);
                        setForm((p) => ({
                          ...p,
                          original_total_price: val,
                          ...(Number(p.tax_rate || 0) > 0
                            ? { total_tax: ((sub * Number(p.tax_rate)) / 100).toFixed(2) }
                            : {}),
                          ...(Number(p.service_charge_rate || 0) > 0
                            ? { service_charge: ((sub * Number(p.service_charge_rate)) / 100).toFixed(2) }
                            : {}),
                        }));
                        setFormErrors((p) => ({ ...p, original_total_price: '' }));
                      }}
                      className={`ledger-input tabular-nums ${formErrors.original_total_price ? 'ledger-input-error' : ''}`}
                    />
                    {formErrors.original_total_price && (
                      <span className="field-error-text">{formErrors.original_total_price}</span>
                    )}
                  </>
                ) : (
                  <input
                    type="text"
                    readOnly
                    value={formatCurrency(computedOriginalTotal, cur)}
                    className="ledger-input bg-white/70 dark:bg-[#0F172A] font-semibold tabular-nums"
                  />
                )}
              </div>

              <div>
                <label className="block font-semibold text-[#334155] mb-1">Service Charge (%)</label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    placeholder="0"
                    value={form.service_charge_rate}
                    onChange={(e) => {
                      const rate = e.target.value;
                      const amt = rate === '' ? '0' : ((computedOriginalTotal * Number(rate || 0)) / 100).toFixed(2);
                      setForm((p) => ({ ...p, service_charge_rate: rate, service_charge: amt }));
                      setFormErrors((p) => ({ ...p, service_charge: '' }));
                    }}
                    className={`ledger-input pr-7 tabular-nums text-xs ${formErrors.service_charge ? 'ledger-input-error' : ''}`}
                    title="Service Charge %"
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-[#64748B] pointer-events-none">%</span>
                </div>
                <div className="text-[10px] text-[#64748B] mt-1 tabular-nums">
                  = {formatCurrency(computedServiceCharge, cur)}
                </div>
                {formErrors.service_charge && <span className="field-error-text">{formErrors.service_charge}</span>}
              </div>

              <div>
                <label className="block font-semibold text-[#334155] mb-1">Tax (%)</label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    placeholder="0"
                    value={form.tax_rate}
                    onChange={(e) => {
                      const rate = e.target.value;
                      const amt = rate === '' ? '0' : ((computedOriginalTotal * Number(rate || 0)) / 100).toFixed(2);
                      setForm((p) => ({ ...p, tax_rate: rate, total_tax: amt }));
                      setFormErrors((p) => ({ ...p, total_tax: '' }));
                    }}
                    className={`ledger-input pr-7 tabular-nums text-xs ${formErrors.total_tax ? 'ledger-input-error' : ''}`}
                    title="Tax %"
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-[#64748B] pointer-events-none">%</span>
                </div>
                <div className="text-[10px] text-[#64748B] mt-1 tabular-nums">
                  = {formatCurrency(computedTaxTotal, cur)}
                </div>
                {formErrors.total_tax && <span className="field-error-text">{formErrors.total_tax}</span>}
              </div>

              <div>
                <label className="block font-semibold text-[#334155] mb-1">Other / Rounding ({cur})</label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={form.other_charges}
                  onChange={(e) => setForm((p) => ({ ...p, other_charges: e.target.value }))}
                  className="ledger-input tabular-nums text-xs"
                  title="Packaging, Delivery, Or Rounding (+/-)"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E2E8F0] dark:border-[#1E293B] text-xs">
              <div className="flex flex-wrap gap-3 text-[#64748B]">
                <span>Subtotal: <strong className="tabular-nums">{formatCurrency(computedOriginalTotal, cur)}</strong></span>
                <span>Service: <strong className="tabular-nums">{formatCurrency(computedServiceCharge, cur)}</strong></span>
                <span>Tax: <strong className="tabular-nums">{formatCurrency(computedTaxTotal, cur)}</strong></span>
                {computedOtherCharges !== 0 && (
                  <span>Other: <strong className="tabular-nums">{formatCurrency(computedOtherCharges, cur)}</strong></span>
                )}
              </div>
              <div className="text-sm font-bold text-[#0F172A] dark:text-[#F8FAFC]">
                Total Price: <span className="tabular-nums">{formatCurrency(computedGrandTotal, cur)}</span>
              </div>
            </div>
          </div>

          {/* 单据图片上传与预览框 */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="font-semibold text-[#334155]">Document Image</label>
              <div className="flex items-center gap-2">
                <label className="btn-secondary py-1 px-2.5 text-[11px] cursor-pointer inline-flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{form.document_image ? 'Replace Image' : 'Upload Image'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (ev) => {
                      const f = ev.target.files?.[0];
                      if (!f) return;
                      const dataUrl = await fileToCompressedDataUrl(f).catch(() => '');
                      if (dataUrl) setForm((prev) => ({ ...prev, document_image: dataUrl }));
                      ev.target.value = '';
                    }}
                  />
                </label>
                {form.document_image && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setLightboxImage({
                          src: form.document_image,
                          title: `Document Image · ${form.items_name || 'Expense'}`,
                          fileName: `${form.items_name || 'expense'}-${form.date || 'receipt'}`,
                        })
                      }
                      className="btn-secondary py-1 px-2.5 text-[11px] inline-flex items-center gap-1.5"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>View</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadDocumentImage(
                          form.document_image,
                          `${form.items_name || 'expense'}-${form.date || 'receipt'}`
                        )
                      }
                      className="btn-secondary py-1 px-2.5 text-[11px] inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, document_image: '' }))}
                      className="btn-secondary py-1 px-2.5 text-[11px] text-[#DC2626]"
                    >
                      Remove
                    </button>
                  </>
                )}
              </div>
            </div>
            <div className="rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3">
              {form.document_image ? (
                <div className="rounded-lg border border-[#E2E8F0] bg-white p-2 flex items-center justify-center overflow-hidden">
                  <img
                    src={form.document_image}
                    alt="Document Preview"
                    className="max-h-56 w-full object-contain rounded"
                  />
                </div>
              ) : (
                <div className="py-5 text-center text-[#64748B] border border-dashed border-[#CBD5E1] rounded-lg">
                  No image attached. Click &ldquo;Upload Image&rdquo; to attach a receipt or invoice photo.
                </div>
              )}
            </div>
          </div>

          <div>
            <label className="block font-semibold text-[#334155] mb-1">Notes</label>
            <textarea
              rows={6}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Optional Notes (e.g. [Merchant Info], [Receipt Details], [Payment & Discounts])..."
              className="ledger-input min-h-[145px] leading-relaxed whitespace-pre-wrap"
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
              {editingId ? 'Update Expense' : 'Save Expense'}
            </LoadingButton>
          </div>
        </form>
      </Modal>

      <VoiceQuickLogModal
        open={voiceModalOpen}
        onClose={() => setVoiceModalOpen(false)}
        entryType="expense"
        onSaved={() => {
          loadExpenses(false);
          refreshNotificationCount();
        }}
        onFillForm={(parsed) => {
          setEditingId(null);
          setFormErrors({});
          setForm({
            items_name: formatLabel(parsed.items_name),
            category: parsed.category || 'other',
            date: parsed.date || new Date().toISOString().slice(0, 10),
            time: parsed.time || nowTimeStr(),
            payment_method: parsed.payment_method || 'duitnow',
            entry_source: 'voice_whatsapp',
            currency: parsed.currency || 'MYR',
            tax_relief_category: parsed.tax_relief_category || 'none',
            original_total_price: String(parsed.original_total_price || parsed.total_price || ''),
            tax_rate: '',
            total_tax: '0',
            service_charge_rate: '',
            service_charge: '',
            other_charges: '',
            total_price: String(parsed.total_price || ''),
            notes: parsed.notes || '',
            document_image: '',
            items_line:
              Array.isArray(parsed.items_line) && parsed.items_line.length > 0
                ? parsed.items_line.map((it: any) => ({ ...it, items_name: formatLabel(it.items_name) }))
                : [{ items_name: formatLabel(parsed.items_name), quantity: 1, original_price: parsed.total_price || 0, tax: 0, total_price: parsed.total_price || 0 }],
          });
          setModalOpen(true);
        }}
      />

      <AiDocumentScanModal
        open={scanModalOpen}
        mode="expense"
        currency={cur}
        categories={dbCategories}
        paymentMethods={dbPaymentMethods}
        onClose={() => setScanModalOpen(false)}
        onQuotaUpdated={refreshUser}
        onSubmitted={async () => {
          await loadExpenses(false);
          await refreshNotificationCount();
        }}
      />

      <DocumentImageLightbox
        open={Boolean(lightboxImage)}
        src={lightboxImage?.src || ''}
        title={lightboxImage?.title || 'Document Image'}
        fileName={lightboxImage?.fileName || 'expense-document'}
        onClose={() => setLightboxImage(null)}
      />

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Expense Record"
        message={`Permanently delete "${formatLabel(deleteTarget?.items_name)}" (${formatCurrency(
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
