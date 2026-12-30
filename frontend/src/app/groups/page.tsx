/**
 * 文件说明：群组旅行与多人群账页面（支持接入 Friend Records + 自定义成员、Trip 总预算、From~To 往返日期、实时外币折算预览与 Equal/Custom 分摊）
 */
'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plane,
  Plus,
  RefreshCw,
  Trash2,
  Pencil,
  UserPlus,
  ArrowRight,
  CheckCircle2,
  Share2,
  Sparkles,
  Receipt,
  ChevronDown,
  Users,
  X,
  Calendar,
  Wallet,
  Eye,
  Coins,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiRequest, withMinDelay } from '@/lib/api';
import { formatCurrency, formatDate } from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { LoadingButton } from '@/components/LoadingButton';
import { Modal } from '@/components/Modal';
import { ConfirmDeleteModal } from '@/components/ConfirmDeleteModal';

const DEFAULT_CURRENCIES = ['MYR', 'SGD', 'USD', 'JPY', 'THB', 'EUR', 'GBP', 'CNY', 'AUD', 'IDR', 'KRW', 'HKD', 'TWD'];
const TRIP_EXPENSE_CATEGORIES = ['travel', 'hotel', 'dining', 'transport', 'tickets', 'shopping', 'activities', 'other'];

interface FriendItem {
  id: string;
  friend_name: string;
  email?: string;
  phone?: string;
  category?: string;
}

interface DraftMember {
  member_name: string;
  email?: string;
  friend_id?: string | null;
}

function calcTripDays(start?: string | null, end?: string | null): number | null {
  if (!start || !end) return null;
  const s = new Date(`${start}T00:00:00`);
  const e = new Date(`${end}T00:00:00`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) return null;
  return Math.round((e.getTime() - s.getTime()) / 86400000) + 1;
}

export default function GroupTripsPage() {
  const { user, canAccessPage, refreshNotificationCount } = useAuth();
  const { showSuccess, showError } = useAlert();

  const today = new Date().toISOString().slice(0, 10);
  const personalCurrency = String(user?.currency || 'MYR').toUpperCase();

  // 双币种显示模式：both = 同时显示 Trip 币种与个人币种；trip = 仅 Trip 币种；personal = 仅个人币种
  const [currencyView, setCurrencyView] = useState<'both' | 'trip' | 'personal'>('both');
  // 消费明细弹窗与成员/欠款明细弹窗（让还款前能清楚看到每一笔买了什么）
  const [viewExpense, setViewExpense] = useState<{ group: any; expense: any } | null>(null);
  const [viewBreakdown, setViewBreakdown] = useState<{ group: any; title: string; memberId: string; peerMemberId?: string } | null>(null);

  const [groups, setGroups] = useState<any[]>([]);
  const [friends, setFriends] = useState<FriendItem[]>([]);
  const [fxRates, setFxRates] = useState<Record<string, number>>({ MYR: 1 });
  const [currencies, setCurrencies] = useState<string[]>(DEFAULT_CURRENCIES);

  const [selectedId, setSelectedId] = useState<string>('');
  const [expandedGroupIds, setExpandedGroupIds] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // 新建 / 编辑 Trip 弹窗
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [groupErrors, setGroupErrors] = useState<Record<string, string>>({});
  const [groupForm, setGroupForm] = useState({
    group_name: '',
    description: '',
    currency: 'MYR',
    total_budget: '',
    trip_start_date: today,
    trip_end_date: today,
  });
  const [selectedFriendIds, setSelectedFriendIds] = useState<string[]>([]);
  const [customMembers, setCustomMembers] = useState<DraftMember[]>([]);
  const [customMemberInput, setCustomMemberInput] = useState('');

  // 群组内添加成员（支持选 Friend Record 或输入自定义成员）
  const [pickedFriendId, setPickedFriendId] = useState('');
  const [newMemberName, setNewMemberName] = useState('');
  const [addingMember, setAddingMember] = useState(false);
  const [editMemberTarget, setEditMemberTarget] = useState<{ id: string; name: string } | null>(null);
  const [editMemberName, setEditMemberName] = useState('');
  const [editMemberError, setEditMemberError] = useState('');
  const [savingMember, setSavingMember] = useState(false);
  const [deleteMemberTarget, setDeleteMemberTarget] = useState<{ id: string; name: string } | null>(null);
  const [deletingMember, setDeletingMember] = useState(false);

  // 添加群组共享消费弹窗（简化流程 + 详细字段 + From~To + Live FX 折算预览 + Equal/Custom 分摊）
  const [expModalOpen, setExpModalOpen] = useState(false);
  const [savingExp, setSavingExp] = useState(false);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [markingPaidKey, setMarkingPaidKey] = useState<string | null>(null);
  const [expErrors, setExpErrors] = useState<Record<string, string>>({});
  const [expForm, setExpForm] = useState({
    title: '',
    category: 'travel',
    amount: '',
    currency: 'MYR',
    expense_date: today,
    expense_end_date: '',
    paid_by_member_id: '',
    split_mode: 'equal' as 'equal' | 'custom',
    split_member_ids: [] as string[],
    custom_splits: {} as Record<string, string>,
    notes: '',
  });

  const [deleteTarget, setDeleteTarget] = useState<any>(null);
  const [deleting, setDeleting] = useState(false);
  const [settlingKey, setSettlingKey] = useState<string | null>(null);

  const loadGroups = useCallback(
    async (showToast = false) => {
      if (!canAccessPage('groups')) {
        setLoading(false);
        return;
      }
      if (showToast) setRefreshing(true);
      try {
        const res = await apiRequest<{ groups: any[] }>('/groups');
        const list = res.groups || [];
        setGroups(list);
        setSelectedId((prev) => (prev && list.some((g) => g.id === prev) ? prev : list[0]?.id || ''));
        setExpandedGroupIds((prev) => {
          if (Object.keys(prev).length > 0 || list.length === 0) return prev;
          return { [list[0].id]: true };
        });
        if (showToast) showSuccess('Group Trips Refreshed', 'Synced Trip Budgets, Members & Simplified Debts.');
      } catch (err: any) {
        showError('Load Failed', err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [canAccessPage, showError, showSuccess]
  );

  // 加载 Friend Records 与实时汇率（用于选好友与实时外币换算预览）
  useEffect(() => {
    if (!canAccessPage('groups')) return;
    loadGroups(false);
    apiRequest<{ friends?: FriendItem[] }>('/friends?limit=200')
      .then((res) => setFriends(res.friends || []))
      .catch(() => {});
    apiRequest<any>('/fx/rates?base=MYR')
      .then((res) => {
        if (res?.rates && typeof res.rates === 'object') {
          setFxRates(res.rates);
          const keys = Object.keys(res.rates).sort();
          const preferred = DEFAULT_CURRENCIES.filter((c) => keys.includes(c));
          const rest = keys.filter((c) => !preferred.includes(c));
          if (keys.length > 0) setCurrencies([...preferred, ...rest]);
        }
      })
      .catch(() => {});
  }, [canAccessPage, loadGroups]);

  const activeGroup = groups.find((g) => g.id === selectedId) || groups[0] || null;

  // 计算外币实时折算 MYR 预览（让用户清楚看到选 Currency 的实际作用）
  const liveMyrPreview = useMemo(() => {
    const amt = Number(expForm.amount || 0);
    if (!Number.isFinite(amt) || amt <= 0) return null;
    if (expForm.currency === 'MYR') return { myr: amt, rate: 1 };
    const rateFromMyr = Number(fxRates[expForm.currency] || 0);
    if (rateFromMyr <= 0) return null;
    return { myr: Number((amt / rateFromMyr).toFixed(2)), rate: Number((1 / rateFromMyr).toFixed(4)) };
  }, [expForm.amount, expForm.currency, fxRates]);

  // 将底层 MYR 金额按实时汇率转换为任意目标币种
  const convertFromMyr = useCallback(
    (myrAmount: number, targetCurrency: string) => {
      const code = String(targetCurrency || 'MYR').toUpperCase();
      if (code === 'MYR') return Number(myrAmount || 0);
      const rate = Number(fxRates[code] || 0);
      if (rate <= 0) return Number(myrAmount || 0);
      return Number((Number(myrAmount || 0) * rate).toFixed(2));
    },
    [fxRates]
  );

  // 按用户所选显示模式（Trip 币种 / 个人币种 / 双币种同时显示）统一格式化金额
  const formatTripMoney = useCallback(
    (myrAmount: number, tripCurrency = 'MYR') => {
      const tripCur = String(tripCurrency || 'MYR').toUpperCase();
      const tripVal = convertFromMyr(myrAmount, tripCur);
      const personalVal = convertFromMyr(myrAmount, personalCurrency);

      if (currencyView === 'trip') {
        return formatCurrency(tripVal, tripCur);
      }
      if (currencyView === 'personal') {
        return formatCurrency(personalVal, personalCurrency);
      }
      if (tripCur === personalCurrency) {
        return formatCurrency(tripVal, tripCur);
      }
      return `${formatCurrency(tripVal, tripCur)} (${formatCurrency(personalVal, personalCurrency)})`;
    },
    [convertFromMyr, currencyView, personalCurrency]
  );

  // 计算单笔支出中某位成员分摊到的 MYR 金额（支持 Equal 与 Custom）
  const getMemberShareMyr = useCallback((ex: any, memberId: string, allMembers: any[]) => {
    const amt = Number(ex.base_amount_myr > 0 ? ex.base_amount_myr : ex.amount || 0);
    const splitIds: string[] = Array.isArray(ex.split_member_ids) && ex.split_member_ids.length > 0
      ? ex.split_member_ids
      : allMembers.map((m) => m.id);
    if (!splitIds.includes(memberId)) return 0;
    if (ex.split_mode === 'custom' && ex.custom_splits && typeof ex.custom_splits === 'object') {
      const sum = splitIds.reduce((s, id) => s + Math.max(0, Number(ex.custom_splits[id] || 0)), 0);
      if (sum > 0) {
        return Number(((Math.max(0, Number(ex.custom_splits[memberId] || 0)) / sum) * amt).toFixed(2));
      }
    }
    return Number((amt / Math.max(1, splitIds.length)).toFixed(2));
  }, []);

  const openCreateTripModal = () => {
    setEditingGroupId(null);
    setGroupErrors({});
    setGroupForm({
      group_name: '',
      description: '',
      currency: 'MYR',
      total_budget: '',
      trip_start_date: today,
      trip_end_date: today,
    });
    setSelectedFriendIds([]);
    setCustomMembers([]);
    setCustomMemberInput('');
    setGroupModalOpen(true);
  };

  const openEditTripModal = (g: any) => {
    setEditingGroupId(g.id);
    setGroupErrors({});
    setGroupForm({
      group_name: g.group_name || '',
      description: g.description || '',
      currency: g.currency || 'MYR',
      total_budget: g.total_budget ? String(g.total_budget) : '',
      trip_start_date: g.trip_start_date || today,
      trip_end_date: g.trip_end_date || g.trip_start_date || today,
    });
    setGroupModalOpen(true);
  };

  const addCustomDraftMember = () => {
    const name = customMemberInput.trim();
    if (!name) return;
    if (!customMembers.some((m) => m.member_name.toLowerCase() === name.toLowerCase())) {
      setCustomMembers((prev) => [...prev, { member_name: name, email: '', friend_id: null }]);
    }
    setCustomMemberInput('');
  };

  const handleSaveGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingGroup) return;
    const errs: Record<string, string> = {};
    if (!groupForm.group_name.trim()) errs.group_name = 'Trip Name Is Required.';
    if (groupForm.trip_end_date && groupForm.trip_start_date && groupForm.trip_end_date < groupForm.trip_start_date) {
      errs.trip_end_date = 'Return Date (To) Cannot Be Earlier Than Departure Date (From).';
    }
    setGroupErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setCreatingGroup(true);
    try {
      const budgetVal = groupForm.total_budget ? Number(groupForm.total_budget) : 0;
      if (editingGroupId) {
        const res = await withMinDelay(
          apiRequest<any>(`/groups/${editingGroupId}`, {
            method: 'PUT',
            body: {
              group_name: groupForm.group_name.trim(),
              description: groupForm.description.trim(),
              currency: groupForm.currency,
              total_budget: budgetVal,
              trip_start_date: groupForm.trip_start_date,
              trip_end_date: groupForm.trip_end_date || null,
            },
          }),
          240
        );
        showSuccess('Trip Updated', res.message);
      } else {
        const friendMembers: DraftMember[] = friends
          .filter((f) => selectedFriendIds.includes(f.id))
          .map((f) => ({ member_name: f.friend_name, email: f.email || '', friend_id: f.id }));
        const pendingTyped = customMemberInput.trim()
          ? [{ member_name: customMemberInput.trim(), email: '', friend_id: null }]
          : [];
        const members = [...friendMembers, ...customMembers, ...pendingTyped];

        const res = await withMinDelay(
          apiRequest<any>('/groups', {
            method: 'POST',
            body: {
              group_name: groupForm.group_name.trim(),
              description: groupForm.description.trim(),
              currency: groupForm.currency,
              total_budget: budgetVal,
              trip_start_date: groupForm.trip_start_date,
              trip_end_date: groupForm.trip_end_date || null,
              members,
            },
          }),
          280
        );
        showSuccess('Trip Group Created', res.message);
        if (res.group?.id) {
          setSelectedId(res.group.id);
          setExpandedGroupIds((prev) => ({ ...prev, [res.group.id]: true }));
        }
      }
      setGroupModalOpen(false);
      await loadGroups(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError(editingGroupId ? 'Update Failed' : 'Create Failed', err.message);
    } finally {
      setCreatingGroup(false);
    }
  };

  const handleAddMemberForGroup = async (e: React.FormEvent, groupId: string) => {
    e.preventDefault();
    if (addingMember) return;
    let payload: { member_name: string; email?: string; friend_id?: string | null } | null = null;
    if (pickedFriendId) {
      const f = friends.find((x) => x.id === pickedFriendId);
      if (f) payload = { member_name: f.friend_name, email: f.email || '', friend_id: f.id };
    } else if (newMemberName.trim()) {
      payload = { member_name: newMemberName.trim(), email: '', friend_id: null };
    }
    if (!payload) return;

    setSelectedId(groupId);
    setAddingMember(true);
    try {
      const res = await apiRequest(`/groups/${groupId}/members`, {
        method: 'POST',
        body: payload,
      });
      setNewMemberName('');
      setPickedFriendId('');
      showSuccess('Member Added', res.message);
      await loadGroups(false);
    } catch (err: any) {
      showError('Add Member Failed', err.message);
    } finally {
      setAddingMember(false);
    }
  };

  const openAddExpenseForGroup = (group: any) => {
    setSelectedId(group.id);
    setEditingExpenseId(null);
    const firstId = group.members?.[0]?.id || '';
    setExpErrors({});
    setExpForm({
      title: '',
      category: 'travel',
      amount: '',
      currency: group.currency || 'MYR',
      expense_date: group.trip_start_date || today,
      expense_end_date: '',
      paid_by_member_id: firstId,
      // 默认只勾选付款人本人（避免朋友聚餐/个人消费误全选），可通过上方按钮一键全选或自定义各自金额
      split_mode: 'equal',
      split_member_ids: firstId ? [firstId] : [],
      custom_splits: {},
      notes: '',
    });
    setExpModalOpen(true);
  };

  const openEditExpenseForGroup = (group: any, ex: any) => {
    setSelectedId(group.id);
    setEditingExpenseId(ex.id);
    setExpErrors({});
    const customStrMap: Record<string, string> = {};
    if (ex.custom_splits && typeof ex.custom_splits === 'object') {
      Object.entries(ex.custom_splits).forEach(([k, v]) => {
        customStrMap[k] = String(v ?? '');
      });
    }
    setExpForm({
      title: ex.title || '',
      category: ex.category || 'travel',
      amount: String(ex.amount ?? ''),
      currency: ex.currency || group.currency || 'MYR',
      expense_date: ex.expense_date || group.trip_start_date || today,
      expense_end_date: ex.expense_end_date || '',
      paid_by_member_id: ex.paid_by_member_id || group.members?.[0]?.id || '',
      split_mode: ex.split_mode === 'custom' ? 'custom' : 'equal',
      split_member_ids: Array.isArray(ex.split_member_ids) ? [...ex.split_member_ids] : [],
      custom_splits: customStrMap,
      notes: ex.notes || '',
    });
    setExpModalOpen(true);
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup || savingExp) return;
    const errs: Record<string, string> = {};
    if (!expForm.title.trim()) errs.title = 'Please enter a title for this trip expense.';
    if (!expForm.amount || Number(expForm.amount) <= 0) errs.amount = 'Please enter an amount greater than 0.';
    if (!expForm.paid_by_member_id) errs.paid_by_member_id = 'Please select who paid for this expense.';
    if (expForm.split_member_ids.length === 0) errs.split_member_ids = 'Please select at least one member to split this expense.';
    if (expForm.expense_end_date && expForm.expense_date && expForm.expense_end_date < expForm.expense_date) {
      errs.expense_end_date = 'The end date (To) cannot be earlier than the start date (From).';
    }

    // 自定义分摊模式强校验：分配总和既不能超过总数，也不能少于总数
    const customSplitsNum: Record<string, number> = {};
    if (expForm.split_mode === 'custom' && Number(expForm.amount) > 0 && expForm.split_member_ids.length > 0) {
      let customSum = 0;
      for (const mid of expForm.split_member_ids) {
        const val = Math.max(0, Number(expForm.custom_splits[mid] || 0));
        customSplitsNum[mid] = val;
        customSum += val;
      }
      customSum = Number(customSum.toFixed(2));
      const targetAmt = Number(Number(expForm.amount).toFixed(2));
      const diff = Number((customSum - targetAmt).toFixed(2));
      if (diff > 0.01) {
        errs.split_member_ids = `Your custom split total (${formatCurrency(customSum, expForm.currency)}) exceeds the expense total (${formatCurrency(targetAmt, expForm.currency)}) by ${formatCurrency(diff, expForm.currency)}. Please reduce the split amounts so they match exactly.`;
      } else if (diff < -0.01) {
        errs.split_member_ids = `Your custom split total (${formatCurrency(customSum, expForm.currency)}) is less than the expense total (${formatCurrency(targetAmt, expForm.currency)}) by ${formatCurrency(Math.abs(diff), expForm.currency)}. Please assign the remaining amount so they match exactly.`;
      }
    }

    setExpErrors(errs);
    const errMsgs = Object.values(errs);
    if (errMsgs.length > 0) {
      showError('Please Check Trip Expense', errMsgs[0]);
      return;
    }

    setSavingExp(true);
    try {
      const endpoint = editingExpenseId
        ? `/groups/${activeGroup.id}/expenses/${editingExpenseId}`
        : `/groups/${activeGroup.id}/expenses`;
      const method = editingExpenseId ? 'PUT' : 'POST';
      const res = await withMinDelay(
        apiRequest(endpoint, {
          method,
          body: {
            title: expForm.title.trim(),
            category: expForm.category,
            amount: Number(expForm.amount),
            currency: expForm.currency,
            expense_date: expForm.expense_date,
            expense_end_date: expForm.expense_end_date || null,
            paid_by_member_id: expForm.paid_by_member_id,
            split_mode: expForm.split_mode,
            custom_splits: customSplitsNum,
            split_member_ids: expForm.split_member_ids,
            notes: expForm.notes.trim(),
          },
        }),
        260
      );
      showSuccess(editingExpenseId ? 'Trip Expense Updated' : 'Shared Expense Logged', res.message);
      setExpModalOpen(false);
      setEditingExpenseId(null);
      await loadGroups(false);
    } catch (err: any) {
      showError(editingExpenseId ? 'Update Expense Failed' : 'Add Expense Failed', err.message);
    } finally {
      setSavingExp(false);
    }
  };

  // 仅收钱人（旅程发起人）可在 Shared Expense Details 中标记某成员已付款
  const handleMarkExpenseMemberPaid = async (groupId: string, expenseId: string, memberId: string) => {
    const key = `${expenseId}:${memberId}`;
    if (markingPaidKey) return;
    setMarkingPaidKey(key);
    try {
      const res = await withMinDelay(
        apiRequest<{ message: string; group: any }>(`/groups/${groupId}/expenses/${expenseId}/mark-paid`, {
          method: 'POST',
          body: { member_id: memberId },
        }),
        240
      );
      showSuccess('Marked As Paid', res.message);
      await loadGroups(false);
      if (res.group) {
        const refreshedExp = (res.group.expenses || []).find((x: any) => x.id === expenseId);
        if (refreshedExp) {
          setViewExpense({ group: res.group, expense: refreshedExp });
        }
      }
    } catch (err: any) {
      showError('Mark Paid Failed', err.message);
    } finally {
      setMarkingPaidKey(null);
    }
  };

  const handleDeleteExpense = async (groupId: string, expenseId: string) => {
    if (!window.confirm('Delete this shared trip expense?')) return;
    try {
      await apiRequest(`/groups/${groupId}/expenses/${expenseId}`, { method: 'DELETE' });
      showSuccess('Expense Deleted', 'Trip balances updated.');
      await loadGroups(false);
    } catch (err: any) {
      showError('Delete Failed', err.message);
    }
  };

  const handleSettleTransferForGroup = async (groupId: string, t: any) => {
    if (settlingKey) return;
    const key = `${t.from_member_id}-${t.to_member_id}`;
    setSettlingKey(key);
    try {
      const res = await withMinDelay(
        apiRequest(`/groups/${groupId}/settlements`, {
          method: 'POST',
          body: {
            from_member_id: t.from_member_id,
            to_member_id: t.to_member_id,
            amount: t.amount,
            notes: `Settled simplified transfer (${t.from_member_name} -> ${t.to_member_name})`,
          },
        }),
        240
      );
      showSuccess('Transfer Settled', res.message);
      await loadGroups(false);
    } catch (err: any) {
      showError('Settlement Failed', err.message);
    } finally {
      setSettlingKey(null);
    }
  };

  const handleShareWhatsAppForGroup = (group: any) => {
    if (!group) return;
    const tripCur = group.currency || 'MYR';
    const dateRange = group.trip_end_date
      ? `${group.trip_start_date} -> ${group.trip_end_date}`
      : group.trip_start_date;
    const lines = [
      `Group Trip Summary — ${group.group_name} (${dateRange})`,
      ...(group.total_budget > 0 ? [`Trip Budget: ${formatTripMoney(Number(group.total_budget), tripCur)}`] : []),
      `Total Group Spend: ${formatTripMoney(Number(group.total_group_spend || 0), tripCur)}`,
      '',
      ...(group.simplified_transfers?.length > 0
        ? [
            'Simplified Transfers (Min-Cash-Flow):',
            ...group.simplified_transfers.map(
              (t: any, i: number) =>
                `${i + 1}. ${t.from_member_name} -> ${t.to_member_name}: ${formatTripMoney(Number(t.amount), tripCur)}`
            ),
          ]
        : ['All group balances are 100% settled!']),
    ];
    window.open(`https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`, '_blank');
  };

  const handleDeleteGroup = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await withMinDelay(apiRequest(`/groups/${deleteTarget.id}`, { method: 'DELETE' }), 240);
      showSuccess('Group Deleted', res.message);
      setDeleteTarget(null);
      await loadGroups(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Delete Failed', err.message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AppShell
      title="Group Trips"
      subtitle="Trip Budget, Round-Trip Dates (From -> To), Friend Records Picker & Smart Debt Simplification"
      requiredPageKey="groups"
    >
      <div className="space-y-4">
        {/* 顶部操作栏 + 双币种显示切换（Trip 币种 / 个人币种 / 同时显示） */}
        <div className="ledger-card p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={openCreateTripModal} className="btn-primary py-2 px-4 text-xs">
              <Plus className="w-4 h-4" />
              <span>New Trip Group</span>
            </button>
            <button
              type="button"
              onClick={() => loadGroups(true)}
              disabled={refreshing}
              className="btn-secondary py-2 px-3 text-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 max-w-full">
            <div className="flex flex-wrap items-center gap-1 max-w-full rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B1220] p-1 text-[11px] font-semibold">
              <Coins className="w-3.5 h-3.5 text-[#64748B] ml-1.5 mr-0.5 shrink-0" />
              {(
                [
                  { key: 'both', label: `Both (Trip + ${personalCurrency})` },
                  { key: 'trip', label: 'Trip Currency' },
                  { key: 'personal', label: `Personal (${personalCurrency})` },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setCurrencyView(opt.key)}
                  className={`px-2.5 py-1 rounded-lg transition whitespace-nowrap ${
                    currencyView === opt.key
                      ? 'bg-[#0F172A] dark:bg-indigo-600 text-white shadow-sm'
                      : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {activeGroup && (
              <button
                type="button"
                onClick={() => handleShareWhatsAppForGroup(activeGroup)}
                className="btn-secondary py-2 px-3.5 text-xs"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Share Plan On WhatsApp</span>
              </button>
            )}
          </div>
        </div>

        {loading ? (
          <div className="ledger-card p-12 text-center text-sm text-[#64748B]">Loading Group Trips...</div>
        ) : groups.length === 0 ? (
          <div className="ledger-card p-12 text-center space-y-3">
            <Plane className="w-10 h-10 text-[#94A3B8] mx-auto" />
            <h3 className="font-display font-bold text-base text-[#0F172A] dark:text-[#F8FAFC]">No Trip Groups Yet</h3>
            <p className="text-xs text-[#64748B] max-w-md mx-auto">
              Create a trip with From/To dates, Total Trip Budget, and pick friends directly from your Friend Records (or add custom companions).
            </p>
            <button type="button" onClick={openCreateTripModal} className="btn-primary text-xs py-2 px-4">
              <Plus className="w-4 h-4" />
              <span>Create First Trip</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {groups.map((g) => {
              const isOpen = Boolean(expandedGroupIds[g.id]);
              const tripDays = calcTripDays(g.trip_start_date, g.trip_end_date);
              const hasBudget = Number(g.total_budget || 0) > 0;
              const budgetPct = hasBudget ? Math.min(100, Number(g.budget_used_pct || 0)) : 0;
              const isOverBudget = hasBudget && Number(g.total_group_spend || 0) > Number(g.total_budget || 0);

              return (
                <div key={g.id} className="ledger-card overflow-hidden">
                  {/* 可展开 / 收起的群组标题栏 */}
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setSelectedId(g.id);
                      setExpandedGroupIds((prev) => ({ ...prev, [g.id]: !prev[g.id] }));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedId(g.id);
                        setExpandedGroupIds((prev) => ({ ...prev, [g.id]: !prev[g.id] }));
                      }
                    }}
                    className="w-full p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 cursor-pointer hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/50 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center shrink-0">
                        <Plane className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="font-display font-bold text-base text-[#0F172A] dark:text-[#F8FAFC] break-words">
                            {g.group_name}
                          </h2>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#F1F5F9] dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1]">
                            {g.currency || 'MYR'}
                          </span>
                          {tripDays && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/10 text-indigo-700 dark:text-indigo-300">
                              {tripDays} {tripDays === 1 ? 'Day' : 'Days'}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#64748B] mt-0.5 flex flex-wrap items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {formatDate(g.trip_start_date)}
                            {g.trip_end_date ? ` → ${formatDate(g.trip_end_date)}` : ''}
                          </span>
                          <span>·</span>
                          <span>{g.members?.length || 0} members</span>
                          <span>·</span>
                          <span>{g.expenses?.length || 0} expenses</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 shrink-0">
                      <div className="text-right">
                        <div className="text-[10px] uppercase font-semibold text-[#64748B]">
                          {hasBudget ? 'Spent / Budget' : 'Total Spend'}
                        </div>
                        <div className="font-display font-bold text-sm sm:text-base text-[#0F172A] dark:text-[#F8FAFC] tabular-nums">
                          {formatTripMoney(g.total_group_spend || 0, g.currency)}
                          {hasBudget && (
                            <span className={`text-xs font-semibold ml-1 ${isOverBudget ? 'text-rose-600' : 'text-[#64748B]'}`}>
                              / {formatTripMoney(g.total_budget, g.currency)}
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditTripModal(g);
                        }}
                        className="p-2 rounded-lg border border-[#E2E8F0] dark:border-[#334155] text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B]"
                        title="Edit Trip Details & Budget"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteTarget(g);
                        }}
                        className="p-2 rounded-lg border border-[#FECACA] text-[#DC2626] hover:bg-[#FEF2F2] dark:border-red-500/40 dark:text-red-400 dark:hover:bg-red-950/30"
                        title="Delete Group"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>

                      <div className="p-1.5 rounded-lg bg-[#F1F5F9] dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1]">
                        <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
                      </div>
                    </div>
                  </div>

                  {/* 展开内容区：预算进度条 + 精简三段式卡片 */}
                  {isOpen && (
                    <div className="border-t border-[#E5E7EB] dark:border-[#1E293B] p-4 sm:p-6 space-y-5 bg-[#F8FAFC]/50 dark:bg-[#0B1220]/40">
                      {/* Trip 总预算进度条 + 一键记账栏 */}
                      <div className="ledger-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="flex-1 space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <Wallet className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                            <span className="font-bold text-[#0F172A] dark:text-[#F8FAFC]">
                              Trip Budget Overview
                            </span>
                            {hasBudget ? (
                              <span className={`font-semibold ${isOverBudget ? 'text-rose-600' : 'text-emerald-600 dark:text-emerald-400'}`}>
                                {isOverBudget
                                  ? `Over Budget by ${formatTripMoney(Math.abs(g.budget_remaining || 0), g.currency)}`
                                  : `Remaining: ${formatTripMoney(g.budget_remaining || 0, g.currency)} (${g.budget_used_pct || 0}% used)`}
                              </span>
                            ) : (
                              <span className="text-[#64748B]">No total budget set yet (click Edit Trip to set one).</span>
                            )}
                          </div>
                          {hasBudget && (
                            <div className="w-full h-2 rounded-full bg-[#E2E8F0] dark:bg-[#1E293B] overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${
                                  isOverBudget ? 'bg-rose-500' : budgetPct >= 80 ? 'bg-amber-500' : 'bg-emerald-500'
                                }`}
                                style={{ width: `${budgetPct}%` }}
                              />
                            </div>
                          )}
                          {g.description && <p className="text-xs text-[#64748B] break-words">{g.description}</p>}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleShareWhatsAppForGroup(g)}
                            className="btn-secondary py-2 px-3 text-xs"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                            <span>WhatsApp</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openAddExpenseForGroup(g)}
                            className="btn-primary py-2 px-4 text-xs"
                          >
                            <Plus className="w-4 h-4" />
                            <span>Add Trip Expense</span>
                          </button>
                        </div>
                      </div>

                      {/* Section 1: Smart Debt Simplification */}
                      <section className="ledger-card p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="font-display font-bold text-sm text-[#0F172A] dark:text-[#F8FAFC] flex items-center gap-2">
                            <Sparkles className="w-4 h-4 text-amber-500" />
                            <span>1. Who Pays Whom (Smart Debt Simplification)</span>
                          </h3>
                          {g.transfers_saved > 0 && (
                            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                              Saved {g.transfers_saved} Extra Transfer(s)
                            </span>
                          )}
                        </div>

                        {!g.simplified_transfers || g.simplified_transfers.length === 0 ? (
                          <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                            <span>Everyone in this trip is completely settled!</span>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {g.simplified_transfers.map((t: any, idx: number) => {
                              const key = `${t.from_member_id}-${t.to_member_id}`;
                              return (
                                <div
                                  key={key + idx}
                                  className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1220] border border-[#E2E8F0] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-3"
                                >
                                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                                    <span className="text-rose-600 dark:text-rose-400">{t.from_member_name}</span>
                                    <ArrowRight className="w-3.5 h-3.5 text-[#94A3B8]" />
                                    <span className="text-emerald-600 dark:text-emerald-400">{t.to_member_name}</span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-bold text-sm tabular-nums text-[#0F172A] dark:text-[#F8FAFC]">
                                      {formatTripMoney(t.amount, g.currency)}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setViewBreakdown({
                                          group: g,
                                          title: `${t.from_member_name} → ${t.to_member_name} Expense Breakdown`,
                                          memberId: t.from_member_id,
                                          peerMemberId: t.to_member_id,
                                        })
                                      }
                                      className="btn-secondary py-1.5 px-2.5 text-xs"
                                    >
                                      <Eye className="w-3.5 h-3.5" />
                                      <span>View Detail</span>
                                    </button>
                                    {/* 只有收款人（Paid By 本人）才可以看到并点击 Mark Paid */}
                                    {t.to_user_id && t.to_user_id === user?.id && (
                                      <LoadingButton
                                        type="button"
                                        variant="secondary"
                                        loading={settlingKey === key}
                                        loadingText="Settling..."
                                        onClick={() => handleSettleTransferForGroup(g.id, t)}
                                        className="py-1.5 px-3 text-xs"
                                      >
                                        Mark Paid
                                      </LoadingButton>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </section>

                      {/* Section 2: Members & Net Balances（支持直接选 Friend Records 或添加自定义成员） */}
                      <section className="ledger-card p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="font-display font-bold text-sm text-[#0F172A] dark:text-[#F8FAFC] flex items-center gap-2">
                            <Users className="w-4 h-4" />
                            <span>2. Trip Members &amp; Balances ({g.members?.length || 0})</span>
                          </h3>
                          <form onSubmit={(e) => handleAddMemberForGroup(e, g.id)} className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
                            {friends.length > 0 && (
                              <select
                                value={pickedFriendId}
                                onChange={(e) => {
                                  setPickedFriendId(e.target.value);
                                  if (e.target.value) setNewMemberName('');
                                }}
                                className="ledger-input py-1.5 text-xs w-full sm:w-48"
                              >
                                <option value="">Pick From Friend Records...</option>
                                {friends.map((f) => (
                                  <option key={f.id} value={f.id}>
                                    {f.friend_name} {f.category ? `(${f.category})` : ''}
                                  </option>
                                ))}
                              </select>
                            )}
                            <input
                              type="text"
                              value={newMemberName}
                              onChange={(e) => {
                                setNewMemberName(e.target.value);
                                if (e.target.value) setPickedFriendId('');
                              }}
                              placeholder="Or type custom member..."
                              className="ledger-input py-1.5 text-xs w-full sm:w-44"
                            />
                            <LoadingButton type="submit" variant="secondary" loading={addingMember} className="py-1.5 px-3 text-xs">
                              <UserPlus className="w-3.5 h-3.5" />
                              <span>Add</span>
                            </LoadingButton>
                          </form>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                          {(g.member_balances || []).map((mb: any) => (
                            <div
                              key={mb.member_id}
                              className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1220] border border-[#E2E8F0] dark:border-[#1E293B] text-xs space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="font-bold text-[#0F172A] dark:text-[#F8FAFC] break-words">
                                  {mb.member_name}
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedId(g.id);
                                      setEditMemberTarget({ id: mb.member_id, name: mb.member_name });
                                      setEditMemberName(mb.member_name);
                                      setEditMemberError('');
                                    }}
                                    className="p-1 rounded-md text-[#64748B] hover:text-[#0F172A] hover:bg-[#E2E8F0]/60 dark:hover:text-white dark:hover:bg-[#1E293B]"
                                    title="Edit Member"
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedId(g.id);
                                      setDeleteMemberTarget({ id: mb.member_id, name: mb.member_name });
                                    }}
                                    className="p-1 rounded-md text-[#DC2626] hover:bg-[#FEF2F2] dark:text-red-400 dark:hover:bg-red-950/40"
                                    title="Delete Member"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                              <div className="text-[11px] text-[#64748B]">
                                Paid (Fronted): {formatTripMoney(mb.total_paid, g.currency)} · Share: {formatTripMoney(mb.total_share, g.currency)}
                              </div>
                              <div className="grid grid-cols-2 gap-1.5 pt-1 text-[11px]">
                                <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-2 py-1">
                                  <span className="block text-[10px] text-[#64748B]">Repaid (已还)</span>
                                  <span className="font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                                    {formatTripMoney(mb.total_repaid || 0, g.currency)}
                                  </span>
                                </div>
                                <div className="rounded-lg bg-rose-500/10 border border-rose-500/20 px-2 py-1">
                                  <span className="block text-[10px] text-[#64748B]">Owes (欠款)</span>
                                  <span className={`font-bold tabular-nums ${Number(mb.total_owed || 0) > 0.01 ? 'text-rose-600 dark:text-rose-400' : 'text-[#64748B]'}`}>
                                    {formatTripMoney(mb.total_owed || 0, g.currency)}
                                  </span>
                                </div>
                              </div>
                              <div className="flex items-center justify-between gap-2 pt-1">
                                <div
                                  className={`font-bold tabular-nums ${
                                    Number(mb.to_receive || 0) > 0.01
                                      ? 'text-[#059669]'
                                      : Number(mb.total_owed || 0) > 0.01
                                      ? 'text-[#DC2626]'
                                      : 'text-[#64748B]'
                                  }`}
                                >
                                  {Number(mb.to_receive || 0) > 0.01
                                    ? `To Receive +${formatTripMoney(mb.to_receive, g.currency)}`
                                    : Number(mb.total_owed || 0) > 0.01
                                    ? `Owes ${formatTripMoney(mb.total_owed, g.currency)}`
                                    : `Settled (${formatTripMoney(0, g.currency)})`}
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setViewBreakdown({
                                      group: g,
                                      title: `${mb.member_name}'s Trip Expense Detail`,
                                      memberId: mb.member_id,
                                    })
                                  }
                                  className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap"
                                >
                                  View Detail
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </section>

                      {/* Section 3: Shared Group Expenses */}
                      <section className="ledger-card overflow-hidden">
                        <div className="px-5 py-3.5 border-b border-[#E5E7EB] dark:border-[#1E293B] flex items-center justify-between">
                          <h3 className="font-display font-bold text-sm text-[#0F172A] dark:text-[#F8FAFC] flex items-center gap-2">
                            <Receipt className="w-4 h-4" />
                            <span>3. Shared Trip Expenses ({g.expenses?.length || 0})</span>
                          </h3>
                        </div>
                        {g.expenses?.length === 0 ? (
                          <div className="p-8 text-center text-xs text-[#64748B]">
                            No shared expenses logged in this trip yet. Click &quot;Add Trip Expense&quot; above!
                          </div>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs">
                              <thead className="bg-[#F8FAFC] dark:bg-[#1E293B]/60 border-b border-[#E5E7EB] dark:border-[#1E293B] text-[11px] font-semibold text-[#64748B] uppercase">
                                <tr>
                                  <th className="py-2.5 px-4 whitespace-nowrap">No</th>
                                  <th className="py-2.5 px-4">Date (From → To)</th>
                                  <th className="py-2.5 px-4">Title &amp; Category</th>
                                  <th className="py-2.5 px-4">Paid By</th>
                                  <th className="py-2.5 px-4">Paid Amount</th>
                                  <th className="py-2.5 px-4">Settlement Amount</th>
                                  <th className="py-2.5 px-4">Split</th>
                                  <th className="py-2.5 px-4">Status</th>
                                  <th className="py-2.5 px-4 text-right">Actions</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#E5E7EB] dark:divide-[#1E293B]">
                                {g.expenses.map((ex: any, idx: number) => (
                                  <tr key={ex.id} className="hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/60 transition-colors">
                                    <td className="py-2.5 px-4 font-mono font-semibold text-[#64748B] tabular-nums whitespace-nowrap">
                                      {idx + 1}
                                    </td>
                                    <td className="py-2.5 px-4 tabular-nums whitespace-nowrap">
                                      {formatDate(ex.expense_date)}
                                      {ex.expense_end_date && ex.expense_end_date !== ex.expense_date
                                        ? ` → ${formatDate(ex.expense_end_date)}`
                                        : ''}
                                    </td>
                                    <td className="py-2.5 px-4">
                                      <p className="font-bold text-[#0F172A] dark:text-[#F8FAFC] break-words">{ex.title}</p>
                                      <p className="text-[11px] text-[#64748B] capitalize">
                                        {ex.category || 'travel'}
                                        {ex.notes ? ` · ${ex.notes}` : ''}
                                      </p>
                                    </td>
                                    <td className="py-2.5 px-4 whitespace-nowrap">{ex.paid_by_name}</td>
                                    <td className="py-2.5 px-4 tabular-nums whitespace-nowrap">
                                      {formatCurrency(ex.amount, ex.currency)}
                                    </td>
                                    <td className="py-2.5 px-4 font-bold tabular-nums text-[#0F172A] dark:text-[#F8FAFC] whitespace-nowrap">
                                      {formatTripMoney(ex.base_amount_myr, g.currency)}
                                    </td>
                                    <td className="py-2.5 px-4 whitespace-nowrap">
                                      {(ex.split_member_ids || []).length} people ({ex.split_mode === 'custom' ? 'Custom' : 'Equal'})
                                    </td>
                                    <td className="py-2.5 px-4 whitespace-nowrap">
                                      <span
                                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                          ex.expense_status === 'complete'
                                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                        }`}
                                      >
                                        {ex.expense_status === 'complete' ? 'Complete' : 'Pending'}
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                                      <div className="inline-flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => setViewExpense({ group: g, expense: ex })}
                                          className="btn-secondary py-1 px-2 text-[11px]"
                                          title="View Expense Details"
                                        >
                                          <Eye className="w-3.5 h-3.5" />
                                          <span>View</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => openEditExpenseForGroup(g, ex)}
                                          className="btn-secondary py-1 px-2 text-[11px]"
                                          title="Edit Trip Expense"
                                        >
                                          <Pencil className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleDeleteExpense(g.id, ex.id)}
                                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                          title="Delete Expense"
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
                      </section>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 新建 / 编辑 Trip 弹窗（含 Total Budget、From~To 往返日期、Friend Records 多选 + 自定义成员） */}
      <Modal
        open={groupModalOpen}
        onClose={() => setGroupModalOpen(false)}
        title={editingGroupId ? 'Edit Trip Details & Budget' : 'Create New Trip / Shared Group'}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSaveGroup} noValidate className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">Trip / Group Name *</label>
              <input
                type="text"
                value={groupForm.group_name}
                onChange={(e) => {
                  setGroupForm({ ...groupForm, group_name: e.target.value });
                  setGroupErrors((p) => ({ ...p, group_name: '' }));
                }}
                placeholder="e.g. Tokyo Trip 2026, Penang Roadtrip"
                className={`ledger-input text-xs ${groupErrors.group_name ? 'ledger-input-error' : ''}`}
              />
              {groupErrors.group_name && <span className="field-error-text">{groupErrors.group_name}</span>}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">
                Total Trip Budget (MYR) <span className="font-normal text-[#64748B]">(Optional)</span>
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={groupForm.total_budget}
                onChange={(e) => setGroupForm({ ...groupForm, total_budget: e.target.value })}
                placeholder="e.g. 5000.00"
                className="ledger-input text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">
                Destination Currency (Live FX)
              </label>
              <select
                value={groupForm.currency}
                onChange={(e) => setGroupForm({ ...groupForm, currency: e.target.value })}
                className="ledger-input text-xs"
              >
                {currencies.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <p className="text-[10px] text-[#64748B] mt-1">
                Default currency when logging expenses; foreign spending auto-converts to MYR for settlement.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">Departure Date (From) *</label>
              <input
                type="date"
                value={groupForm.trip_start_date}
                onChange={(e) => setGroupForm({ ...groupForm, trip_start_date: e.target.value })}
                className="ledger-input text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">Return Date (To) *</label>
              <input
                type="date"
                value={groupForm.trip_end_date}
                min={groupForm.trip_start_date || undefined}
                onChange={(e) => {
                  setGroupForm({ ...groupForm, trip_end_date: e.target.value });
                  setGroupErrors((p) => ({ ...p, trip_end_date: '' }));
                }}
                className={`ledger-input text-xs ${groupErrors.trip_end_date ? 'ledger-input-error' : ''}`}
              />
              {groupErrors.trip_end_date && <span className="field-error-text">{groupErrors.trip_end_date}</span>}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">
              Trip Notes / Itinerary <span className="font-normal text-[#64748B]">(Optional)</span>
            </label>
            <input
              type="text"
              value={groupForm.description}
              onChange={(e) => setGroupForm({ ...groupForm, description: e.target.value })}
              placeholder="e.g. Flight MH088, Shinjuku hotel, JR Pass..."
              className="ledger-input text-xs"
            />
          </div>

          {/* 仅在新建时展示 Friend Records 多选 + 自定义成员添加器 */}
          {!editingGroupId && (
            <div className="space-y-3 rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0B1220] p-3.5">
              <div>
                <label className="block text-xs font-bold text-[#0F172A] dark:text-[#F8FAFC] mb-1.5">
                  Select Companions From Friend Records <span className="font-normal text-[#64748B]">(You are added automatically)</span>
                </label>
                {friends.length === 0 ? (
                  <p className="text-[11px] text-[#64748B]">No friends in Friend Records yet — add custom companions below.</p>
                ) : (
                  <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto">
                    {friends.map((f) => {
                      const active = selectedFriendIds.includes(f.id);
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() =>
                            setSelectedFriendIds((prev) =>
                              active ? prev.filter((id) => id !== f.id) : [...prev, f.id]
                            )
                          }
                          className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                            active
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-white dark:bg-[#0F172A] text-[#334155] dark:text-[#CBD5E1] border-[#CBD5E1] dark:border-[#334155]'
                          }`}
                        >
                          {f.friend_name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-[#E2E8F0] dark:border-[#1E293B]">
                <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1.5">
                  Add Custom Companion (Not In Friend Records)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={customMemberInput}
                    onChange={(e) => setCustomMemberInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addCustomDraftMember();
                      }
                    }}
                    placeholder="Type a name and click Add..."
                    className="ledger-input text-xs flex-1"
                  />
                  <button type="button" onClick={addCustomDraftMember} className="btn-secondary py-2 px-3 text-xs shrink-0">
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </div>
                {customMembers.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {customMembers.map((cm, idx) => (
                      <span
                        key={cm.member_name + idx}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      >
                        {cm.member_name}
                        <button
                          type="button"
                          onClick={() => setCustomMembers((prev) => prev.filter((_, i) => i !== idx))}
                          className="hover:text-rose-500"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E5E7EB] dark:border-[#1E293B]">
            <button type="button" onClick={() => setGroupModalOpen(false)} className="btn-secondary text-xs py-2">
              Cancel
            </button>
            <LoadingButton type="submit" loading={creatingGroup} loadingText="Saving..." className="text-xs py-2">
              {editingGroupId ? 'Save Trip Changes' : 'Create Trip Group'}
            </LoadingButton>
          </div>
        </form>
      </Modal>

      {/* 新增 / 编辑群组共享支出弹窗（From~To、实时外币换算说明、Equal/Custom 严格等额校验分摊） */}
      <Modal
        open={expModalOpen}
        onClose={() => {
          setExpModalOpen(false);
          setEditingExpenseId(null);
        }}
        title={editingExpenseId ? 'Edit Shared Trip Expense' : 'Add Shared Trip Expense'}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleAddExpense} noValidate className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">Expense Title *</label>
              <input
                type="text"
                value={expForm.title}
                onChange={(e) => {
                  setExpForm({ ...expForm, title: e.target.value });
                  setExpErrors((p) => ({ ...p, title: '' }));
                }}
                placeholder="e.g. Shinjuku Hotel (3 Nights), Sushi Dinner, Car Rental"
                className={`ledger-input text-xs ${expErrors.title ? 'ledger-input-error' : ''}`}
              />
              {expErrors.title && <span className="field-error-text">{expErrors.title}</span>}
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">Category</label>
              <select
                value={expForm.category}
                onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
                className="ledger-input text-xs"
              >
                {TRIP_EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c.charAt(0).toUpperCase() + c.slice(1)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">Amount Paid *</label>
              <input
                type="number"
                step="0.01"
                value={expForm.amount}
                onChange={(e) => {
                  setExpForm({ ...expForm, amount: e.target.value });
                  setExpErrors((p) => ({ ...p, amount: '' }));
                }}
                placeholder="e.g. 15000"
                className={`ledger-input text-xs ${expErrors.amount ? 'ledger-input-error' : ''}`}
              />
              {expErrors.amount && <span className="field-error-text">{expErrors.amount}</span>}
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">Paid Currency</label>
              <select
                value={expForm.currency}
                onChange={(e) => setExpForm({ ...expForm, currency: e.target.value })}
                className="ledger-input text-xs"
              >
                {currencies.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">From Date *</label>
              <input
                type="date"
                value={expForm.expense_date}
                onChange={(e) => setExpForm({ ...expForm, expense_date: e.target.value })}
                className="ledger-input text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">
                To Date <span className="font-normal text-[#64748B]">(Optional)</span>
              </label>
              <input
                type="date"
                value={expForm.expense_end_date}
                min={expForm.expense_date || undefined}
                onChange={(e) => {
                  setExpForm({ ...expForm, expense_end_date: e.target.value });
                  setExpErrors((p) => ({ ...p, expense_end_date: '' }));
                }}
                className={`ledger-input text-xs ${expErrors.expense_end_date ? 'ledger-input-error' : ''}`}
              />
              {expErrors.expense_end_date && <span className="field-error-text">{expErrors.expense_end_date}</span>}
            </div>
          </div>

          {/* 实时外币折算说明（当选择了外币时自动显示折算成 MYR 的金额） */}
          {liveMyrPreview && expForm.currency !== 'MYR' && (
            <div className="rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/60 px-3.5 py-2 text-xs text-indigo-800 dark:text-indigo-200">
              Live FX Auto-Conversion: <strong>{expForm.currency} {Number(expForm.amount).toLocaleString()}</strong> ≈{' '}
              <strong>MYR {liveMyrPreview.myr.toLocaleString('en-MY', { minimumFractionDigits: 2 })}</strong> (1 {expForm.currency} ≈ RM {liveMyrPreview.rate}) — automatically converted for fair trip settlement.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">Paid By *</label>
              <select
                value={expForm.paid_by_member_id}
                onChange={(e) => setExpForm({ ...expForm, paid_by_member_id: e.target.value })}
                className="ledger-input text-xs"
              >
                {(activeGroup?.members || []).map((m: any) => (
                  <option key={m.id} value={m.id}>{m.member_name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">Split Method</label>
              <select
                value={expForm.split_mode}
                onChange={(e) => setExpForm({ ...expForm, split_mode: e.target.value as 'equal' | 'custom' })}
                className="ledger-input text-xs"
              >
                <option value="equal">Equal Split (Divide Evenly)</option>
                <option value="custom">Custom Amount Per Member</option>
              </select>
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label className="text-xs font-semibold text-[#334155] dark:text-[#CBD5E1]">
                Split Between * <span className="font-normal text-[#64748B]">(Default: Payer only — pick who shares this bill)</span>
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setExpForm((prev) => ({
                      ...prev,
                      split_member_ids: (activeGroup?.members || []).map((m: any) => m.id),
                    }))
                  }
                  className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[#F1F5F9] dark:bg-[#1E293B] text-[#334155] dark:text-[#CBD5E1] hover:bg-[#E2E8F0]"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setExpForm((prev) => ({
                      ...prev,
                      split_member_ids: prev.paid_by_member_id ? [prev.paid_by_member_id] : [],
                    }))
                  }
                  className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[#F1F5F9] dark:bg-[#1E293B] text-[#334155] dark:text-[#CBD5E1] hover:bg-[#E2E8F0]"
                >
                  Payer Only
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {(activeGroup?.members || []).map((m: any) => {
                const checked = expForm.split_member_ids.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setExpForm((prev) => ({
                        ...prev,
                        split_member_ids: checked
                          ? prev.split_member_ids.filter((id) => id !== m.id)
                          : [...prev.split_member_ids, m.id],
                      }));
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                      checked
                        ? 'bg-[#111827] dark:bg-indigo-600 text-white border-[#111827] dark:border-indigo-600'
                        : 'bg-white dark:bg-[#0F172A] text-[#475569] dark:text-[#CBD5E1] border-[#CBD5E1] dark:border-[#334155]'
                    }`}
                  >
                    {m.member_name}
                  </button>
                );
              })}
            </div>
            <p className="text-[10px] text-[#64748B] mt-1">
              Tip: If Jeremy paid on your behalf, set Paid By = Jeremy and select only yourself in Split Between. If a bill is 60 (you 40, Jeremy 20), choose Custom Amount Per Member.
            </p>
            {expErrors.split_member_ids && <span className="field-error-text">{expErrors.split_member_ids}</span>}
          </div>

          {/* Custom Split 指定每人金额输入框（实时计算已分配与剩余金额 + 一键填满剩余） */}
          {expForm.split_mode === 'custom' && expForm.split_member_ids.length > 0 && (() => {
            const totalAmt = Number(expForm.amount || 0);
            const allocated = expForm.split_member_ids.reduce(
              (s, id) => s + Math.max(0, Number(expForm.custom_splits[id] || 0)),
              0
            );
            const diff = Number((totalAmt - allocated).toFixed(2));
            return (
              <div className="rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/40 dark:bg-indigo-950/20 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold">
                  <span className="text-indigo-800 dark:text-indigo-300">
                    Enter each member&apos;s exact share ({expForm.currency}):
                  </span>
                  <span className={Math.abs(diff) <= 0.01 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                    Allocated: {allocated.toFixed(2)} / {totalAmt.toFixed(2)} {Math.abs(diff) <= 0.01 ? '✓' : `(Remaining: ${diff.toFixed(2)})`}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(activeGroup?.members || [])
                    .filter((m: any) => expForm.split_member_ids.includes(m.id))
                    .map((m: any) => (
                      <div key={m.id} className="flex items-center gap-1.5">
                        <span className="text-xs font-medium text-[#334155] dark:text-[#CBD5E1] min-w-[80px] break-words">
                          {m.member_name}
                        </span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={expForm.custom_splits[m.id] || ''}
                          onChange={(e) =>
                            setExpForm((prev) => ({
                              ...prev,
                              custom_splits: { ...prev.custom_splits, [m.id]: e.target.value },
                            }))
                          }
                          placeholder="0.00"
                          className="ledger-input py-1.5 text-xs flex-1"
                        />
                        {diff > 0.01 && (
                          <button
                            type="button"
                            onClick={() => {
                              const curVal = Math.max(0, Number(expForm.custom_splits[m.id] || 0));
                              setExpForm((prev) => ({
                                ...prev,
                                custom_splits: { ...prev.custom_splits, [m.id]: String(Number((curVal + diff).toFixed(2))) },
                              }));
                            }}
                            title="Fill remaining amount"
                            className="text-[10px] font-semibold px-1.5 py-1 rounded bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 whitespace-nowrap"
                          >
                            +Rest
                          </button>
                        )}
                      </div>
                    ))}
                </div>
              </div>
            );
          })()}

          <div>
            <label className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">Notes</label>
            <input
              type="text"
              value={expForm.notes}
              onChange={(e) => setExpForm({ ...expForm, notes: e.target.value })}
              placeholder="Optional receipt or booking details..."
              className="ledger-input text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E5E7EB] dark:border-[#1E293B]">
            <button type="button" onClick={() => setExpModalOpen(false)} className="btn-secondary text-xs py-2">
              Cancel
            </button>
            <LoadingButton type="submit" loading={savingExp} loadingText={editingExpenseId ? 'Updating...' : 'Calculating...'} className="text-xs py-2">
              {editingExpenseId ? 'Update Trip Expense' : 'Save & Simplify Debts'}
            </LoadingButton>
          </div>
        </form>
      </Modal>

      {/* 单笔消费完整详情弹窗（显示 Complete/Pending 状态、每人已付/待付状态，仅收钱人可点击 Mark Paid） */}
      <Modal
        open={Boolean(viewExpense)}
        onClose={() => setViewExpense(null)}
        title="Shared Expense Details"
        maxWidthClass="max-w-lg"
      >
        {viewExpense && (() => {
          const { group: g, expense: ex } = viewExpense;
          const allMembers = g.members || [];
          const memberStatuses: any[] =
            Array.isArray(ex.member_payment_statuses) && ex.member_payment_statuses.length > 0
              ? ex.member_payment_statuses
              : allMembers
                  .filter((m: any) => (ex.split_member_ids || []).includes(m.id))
                  .map((m: any) => ({
                    member_id: m.id,
                    member_name: m.member_name,
                    share_amount_myr: getMemberShareMyr(ex, m.id, allMembers),
                    is_payer: m.id === ex.paid_by_member_id,
                    status: m.id === ex.paid_by_member_id ? 'paid' : 'pending',
                  }));
          const isComplete = ex.expense_status === 'complete' || memberStatuses.every((p) => p.status === 'paid');
          // 严格权限：只有该笔账单的 Paid By（付款人/Owner）本人登录时才可见并点击 Mark Paid
          const isPayerOwner = Boolean(ex.paid_by_user_id && ex.paid_by_user_id === user?.id);

          return (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1220] border border-[#E2E8F0] dark:border-[#1E293B] p-3.5">
                <div className="col-span-2 flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[10px] uppercase font-semibold text-[#64748B]">Expense Title</div>
                    <div className="text-sm font-bold text-[#0F172A] dark:text-[#F8FAFC] mt-0.5 break-words">{ex.title}</div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                      isComplete
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                    }`}
                  >
                    {isComplete ? 'Complete' : 'Pending'}
                  </span>
                </div>
                <div>
                  <div className="text-[10px] uppercase font-semibold text-[#64748B]">Category</div>
                  <div className="font-semibold capitalize mt-0.5">{ex.category || 'travel'}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase font-semibold text-[#64748B]">Paid By</div>
                  <div className="font-semibold mt-0.5">{ex.paid_by_name}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase font-semibold text-[#64748B]">Date (From → To)</div>
                  <div className="font-semibold mt-0.5">
                    {formatDate(ex.expense_date)}
                    {ex.expense_end_date && ex.expense_end_date !== ex.expense_date ? ` → ${formatDate(ex.expense_end_date)}` : ''}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase font-semibold text-[#64748B]">Original Paid</div>
                  <div className="font-bold mt-0.5">{formatCurrency(ex.amount, ex.currency)}</div>
                </div>
                <div className="col-span-2">
                  <div className="text-[10px] uppercase font-semibold text-[#64748B]">Converted Settlement Amount</div>
                  <div className="font-bold text-indigo-600 dark:text-indigo-400 mt-0.5">
                    {formatTripMoney(ex.base_amount_myr, g.currency)}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#0F172A] dark:text-[#F8FAFC]">
                    Per-Member Share &amp; Payment Status ({ex.split_mode === 'custom' ? 'Custom Amount' : 'Equal Split'})
                  </span>
                </div>
                <div className="divide-y divide-[#E2E8F0] dark:divide-[#1E293B] rounded-xl border border-[#E2E8F0] dark:border-[#1E293B]">
                  {memberStatuses.map((p: any) => {
                    const shareMyr = Number(p.share_amount_myr ?? getMemberShareMyr(ex, p.member_id, allMembers));
                    const isPaid = p.status === 'paid' || p.is_payer;
                    const busyKey = `${ex.id}:${p.member_id}`;
                    return (
                      <div key={p.member_id} className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-semibold text-[#0F172A] dark:text-[#F8FAFC] break-words">
                            {p.member_name}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              isPaid
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {p.is_payer ? 'Paid (Payer)' : isPaid ? 'Paid' : 'Pending'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-bold tabular-nums">{formatTripMoney(shareMyr, g.currency)}</span>
                          {!isPaid && isPayerOwner && (
                            <LoadingButton
                              type="button"
                              variant="primary"
                              loading={markingPaidKey === busyKey}
                              loadingText="Saving..."
                              onClick={() => handleMarkExpenseMemberPaid(g.id, ex.id, p.member_id)}
                              className="py-1 px-2.5 text-[11px]"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Mark Paid</span>
                            </LoadingButton>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {ex.notes && (
                <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#0B1220] border border-[#E2E8F0] dark:border-[#1E293B] p-3">
                  <div className="text-[10px] uppercase font-semibold text-[#64748B] mb-1">Notes</div>
                  <p className="whitespace-pre-wrap break-words text-[#334155] dark:text-[#CBD5E1]">{ex.notes}</p>
                </div>
              )}

              <div className="flex justify-end">
                <button type="button" onClick={() => setViewExpense(null)} className="btn-secondary text-xs py-2 px-4">
                  Close
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* 成员 / 欠款逐笔消费明细弹窗（还款前一眼看清每一笔买了什么、谁垫付、各分摊多少） */}
      <Modal
        open={Boolean(viewBreakdown)}
        onClose={() => setViewBreakdown(null)}
        title={viewBreakdown?.title || 'Trip Expense Breakdown'}
        maxWidthClass="max-w-2xl"
      >
        {viewBreakdown && (() => {
          const { group: g, memberId, peerMemberId } = viewBreakdown;
          const allMembers = g.members || [];
          const relatedExpenses = (g.expenses || []).filter((ex: any) => {
            const inSplit = (ex.split_member_ids || []).includes(memberId);
            const isPayer = ex.paid_by_member_id === memberId;
            if (!peerMemberId) return inSplit || isPayer;
            // 若查看 A -> B 的还款明细，优先展示 B 垫付且 A 参与分摊（或 A 垫付且 B 参与分摊）的账单
            const peerInSplit = (ex.split_member_ids || []).includes(peerMemberId);
            const peerIsPayer = ex.paid_by_member_id === peerMemberId;
            return (peerIsPayer && inSplit) || (isPayer && peerInSplit);
          });
          const listToShow = relatedExpenses.length > 0 ? relatedExpenses : (g.expenses || []).filter((ex: any) => (ex.split_member_ids || []).includes(memberId) || ex.paid_by_member_id === memberId);

          return (
            <div className="space-y-3 text-xs">
              {listToShow.length === 0 ? (
                <p className="text-center text-[#64748B] py-6">No shared expenses recorded for this member yet.</p>
              ) : (
                <div className="divide-y divide-[#E2E8F0] dark:divide-[#1E293B] rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] max-h-[60vh] overflow-y-auto">
                  {listToShow.map((ex: any) => {
                    const myShareMyr = getMemberShareMyr(ex, memberId, allMembers);
                    return (
                      <div key={ex.id} className="p-3.5 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-[#0F172A] dark:text-[#F8FAFC] break-words">{ex.title}</span>
                          <span className="font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
                            Share: {formatTripMoney(myShareMyr, g.currency)}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#64748B] flex flex-wrap items-center gap-2">
                          <span>{formatDate(ex.expense_date)}</span>
                          <span>·</span>
                          <span>Paid by <strong>{ex.paid_by_name}</strong> ({formatCurrency(ex.amount, ex.currency)})</span>
                          <span>·</span>
                          <span className="capitalize">{ex.category || 'travel'}</span>
                        </div>
                        {ex.notes && <p className="text-[11px] text-[#475569] dark:text-[#94A3B8] break-words">Note: {ex.notes}</p>}
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="flex justify-end">
                <button type="button" onClick={() => setViewBreakdown(null)} className="btn-secondary text-xs py-2 px-4">
                  Close
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* 编辑群组成员弹窗 */}
      <Modal
        open={Boolean(editMemberTarget)}
        onClose={() => setEditMemberTarget(null)}
        title="Edit Group Member"
        maxWidthClass="max-w-sm"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!activeGroup || !editMemberTarget || savingMember) return;
            if (!editMemberName.trim()) {
              setEditMemberError('Member Name Is Required.');
              return;
            }
            setSavingMember(true);
            try {
              const res = await withMinDelay(
                apiRequest(`/groups/${activeGroup.id}/members/${editMemberTarget.id}`, {
                  method: 'PUT',
                  body: { member_name: editMemberName.trim() },
                }),
                220
              );
              showSuccess('Member Updated', res.message);
              setEditMemberTarget(null);
              await loadGroups(false);
            } catch (err: any) {
              showError('Update Failed', err.message);
            } finally {
              setSavingMember(false);
            }
          }}
          noValidate
          className="space-y-4 text-xs"
        >
          <div>
            <label className="block font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">Member Name *</label>
            <input
              type="text"
              value={editMemberName}
              onChange={(e) => {
                setEditMemberName(e.target.value);
                setEditMemberError('');
              }}
              className={`ledger-input text-xs ${editMemberError ? 'ledger-input-error' : ''}`}
            />
            {editMemberError && <span className="field-error-text">{editMemberError}</span>}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditMemberTarget(null)} className="btn-secondary text-xs py-2">
              Cancel
            </button>
            <LoadingButton type="submit" loading={savingMember} loadingText="Saving..." className="text-xs py-2">
              Save
            </LoadingButton>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteMemberTarget)}
        onClose={() => setDeleteMemberTarget(null)}
        onConfirm={async () => {
          if (!activeGroup || !deleteMemberTarget || deletingMember) return;
          setDeletingMember(true);
          try {
            const res = await withMinDelay(
              apiRequest(`/groups/${activeGroup.id}/members/${deleteMemberTarget.id}`, { method: 'DELETE' }),
              220
            );
            showSuccess('Member Deleted', res.message);
            setDeleteMemberTarget(null);
            await loadGroups(false);
          } catch (err: any) {
            showError('Cannot Delete Member', err.message);
          } finally {
            setDeletingMember(false);
          }
        }}
        loading={deletingMember}
        title="Delete Group Member"
        message={`Remove member "${deleteMemberTarget?.name}" from this group? (Members with existing shared expenses cannot be deleted until those expenses are removed.)`}
      />

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteGroup}
        loading={deleting}
        title="Delete Trip Group"
        message={`Delete "${deleteTarget?.group_name}" and all its shared expenses?`}
      />
    </AppShell>
  );
}
