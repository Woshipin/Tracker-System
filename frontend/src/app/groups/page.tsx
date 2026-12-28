/**
 * 文件说明：群组多人群账与最优债务简化页面（多人旅游/合租记账、贪心最小转账清账算法、多币种折算 MYR 与一键清账/WhatsApp分享）
 */
'use client';

import React, { useCallback, useEffect, useState } from 'react';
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
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiRequest, withMinDelay } from '@/lib/api';
import { formatCurrency, formatDate, formatLabel } from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { LoadingButton } from '@/components/LoadingButton';
import { Modal } from '@/components/Modal';
import { ConfirmDeleteModal } from '@/components/ConfirmDeleteModal';

const CURRENCIES = ['MYR', 'SGD', 'USD', 'JPY', 'THB', 'EUR', 'GBP', 'CNY', 'AUD', 'IDR'];

export default function GroupTripsPage() {
  const { canAccessPage, refreshNotificationCount } = useAuth();
  const { showSuccess, showError } = useAlert();

  const [groups, setGroups] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [expandedGroupIds, setExpandedGroupIds] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // 新建群组弹窗
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [groupErrors, setGroupErrors] = useState<Record<string, string>>({});
  const [groupForm, setGroupForm] = useState({
    group_name: '',
    description: '',
    currency: 'MYR',
    trip_start_date: new Date().toISOString().slice(0, 10),
    membersText: 'Alex, Bella, Chen',
  });

  // 添加 / 编辑 / 删除成员
  const [newMemberName, setNewMemberName] = useState('');
  const [addingMember, setAddingMember] = useState(false);
  const [editMemberTarget, setEditMemberTarget] = useState<{ id: string; name: string } | null>(null);
  const [editMemberName, setEditMemberName] = useState('');
  const [editMemberError, setEditMemberError] = useState('');
  const [savingMember, setSavingMember] = useState(false);
  const [deleteMemberTarget, setDeleteMemberTarget] = useState<{ id: string; name: string } | null>(null);
  const [deletingMember, setDeletingMember] = useState(false);

  // 添加群组共享消费弹窗
  const [expModalOpen, setExpModalOpen] = useState(false);
  const [savingExp, setSavingExp] = useState(false);
  const [expErrors, setExpErrors] = useState<Record<string, string>>({});
  const [expForm, setExpForm] = useState({
    title: '',
    category: 'travel',
    amount: '',
    currency: 'MYR',
    expense_date: new Date().toISOString().slice(0, 10),
    paid_by_member_id: '',
    split_member_ids: [] as string[],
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
        if (showToast) showSuccess('Group Trips Refreshed', 'Synced Group Balances & Simplified Debts.');
      } catch (err: any) {
        showError('Load Failed', err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [canAccessPage, showError, showSuccess]
  );

  useEffect(() => {
    loadGroups(false);
  }, [loadGroups]);

  const activeGroup = groups.find((g) => g.id === selectedId) || groups[0] || null;

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingGroup) return;
    if (!groupForm.group_name.trim()) {
      setGroupErrors({ group_name: 'Group Name Is Required.' });
      return;
    }
    setGroupErrors({});
    setCreatingGroup(true);
    try {
      const members = groupForm.membersText
        .split(/[,，\n]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((member_name) => ({ member_name }));

      const res = await withMinDelay(
        apiRequest<any>('/groups', {
          method: 'POST',
          body: {
            group_name: groupForm.group_name.trim(),
            description: groupForm.description.trim(),
            currency: groupForm.currency,
            trip_start_date: groupForm.trip_start_date,
            members,
          },
        }),
        280
      );
      showSuccess('Trip Group Created', res.message);
      setGroupModalOpen(false);
      setGroupForm({
        group_name: '',
        description: '',
        currency: 'MYR',
        trip_start_date: new Date().toISOString().slice(0, 10),
        membersText: '',
      });
      await loadGroups(false);
      if (res.group?.id) setSelectedId(res.group.id);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Create Failed', err.message);
    } finally {
      setCreatingGroup(false);
    }
  };

  const handleAddMemberForGroup = async (e: React.FormEvent, groupId: string) => {
    e.preventDefault();
    if (!newMemberName.trim() || addingMember) return;
    setSelectedId(groupId);
    setAddingMember(true);
    try {
      const res = await apiRequest(`/groups/${groupId}/members`, {
        method: 'POST',
        body: { member_name: newMemberName.trim() },
      });
      setNewMemberName('');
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
    const allIds = (group.members || []).map((m: any) => m.id);
    setExpErrors({});
    setExpForm({
      title: '',
      category: 'travel',
      amount: '',
      currency: group.currency || 'MYR',
      expense_date: new Date().toISOString().slice(0, 10),
      paid_by_member_id: allIds[0] || '',
      split_member_ids: allIds,
      notes: '',
    });
    setExpModalOpen(true);
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup || savingExp) return;
    const errs: Record<string, string> = {};
    if (!expForm.title.trim()) errs.title = 'Expense Title Is Required.';
    if (!expForm.amount || Number(expForm.amount) <= 0) errs.amount = 'Amount Must Be Greater Than 0.';
    if (!expForm.paid_by_member_id) errs.paid_by_member_id = 'Select Who Paid.';
    if (expForm.split_member_ids.length === 0) errs.split_member_ids = 'Select At Least One Participant.';
    setExpErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSavingExp(true);
    try {
      const res = await withMinDelay(
        apiRequest(`/groups/${activeGroup.id}/expenses`, {
          method: 'POST',
          body: { ...expForm, amount: Number(expForm.amount) },
        }),
        280
      );
      showSuccess('Shared Expense Logged', res.message);
      setExpModalOpen(false);
      await loadGroups(false);
    } catch (err: any) {
      showError('Add Expense Failed', err.message);
    } finally {
      setSavingExp(false);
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
        260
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
    const lines = [
      `Group Settlement Summary — ${group.group_name}`,
      `Total Group Spend: RM ${Number(group.total_group_spend || 0).toFixed(2)}`,
      '',
      ...(group.simplified_transfers?.length > 0
        ? [
            'Simplified Transfers (Min-Cash-Flow):',
            ...group.simplified_transfers.map(
              (t: any, i: number) =>
                `${i + 1}. ${t.from_member_name} -> ${t.to_member_name}: RM ${Number(t.amount).toFixed(2)}`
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
      subtitle="Multi-Member Trip & Housemate Ledger With Min-Cash-Flow Debt Simplification"
      requiredPageKey="groups"
    >
      <div className="space-y-5">
        {/* 顶部栏 */}
        <div className="ledger-card p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setGroupModalOpen(true)}
              className="btn-primary py-2 px-4 text-xs"
            >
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

        {loading ? (
          <div className="ledger-card p-12 text-center text-sm text-[#64748B]">Loading Group Trips...</div>
        ) : groups.length === 0 ? (
          <div className="ledger-card p-12 text-center space-y-3">
            <Plane className="w-10 h-10 text-[#94A3B8] mx-auto" />
            <h3 className="font-display font-bold text-base text-[#0F172A]">No Trip Groups Yet</h3>
            <p className="text-xs text-[#64748B] max-w-md mx-auto">
              Create a group for your Japan trip, Penang weekend, or housemate bills. Our Min-Cash-Flow algorithm automatically simplifies everyone&apos;s debts into the fewest possible transfers!
            </p>
            <button type="button" onClick={() => setGroupModalOpen(true)} className="btn-primary text-xs py-2 px-4">
              <Plus className="w-4 h-4" />
              <span>Create First Group</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {groups.map((g) => {
              const isOpen = Boolean(expandedGroupIds[g.id]);
              return (
                <div key={g.id} className="ledger-card overflow-hidden">
                  {/* 可点击展开 / 收起的群组 Dropdown 标题栏 */}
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
                      <div className="w-10 h-10 rounded-xl bg-[#F1F5F9] dark:bg-[#1E293B] border border-[#E2E8F0] dark:border-[#334155] flex items-center justify-center shrink-0">
                        <Plane className="w-4 h-4 text-[#0F172A] dark:text-[#F8FAFC]" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="font-display font-bold text-base text-[#0F172A] dark:text-[#F8FAFC] break-words">
                            {g.group_name}
                          </h2>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#F1F5F9] dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1]">
                            {g.currency || 'MYR'}
                          </span>
                        </div>
                        <div className="text-xs text-[#64748B] mt-0.5">
                          {g.members?.length || 0} members · {g.expenses?.length || 0} expenses · {formatDate(g.trip_start_date)}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 shrink-0">
                      <div className="text-right">
                        <div className="text-[10px] uppercase font-semibold text-[#64748B]">Total Spend</div>
                        <div className="font-display font-bold text-sm sm:text-base text-[#0F172A] dark:text-[#F8FAFC] tabular-nums">
                          {formatCurrency(g.total_group_spend || 0, 'MYR')}
                        </div>
                      </div>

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
                        <ChevronDown
                          className={`w-4 h-4 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
                        />
                      </div>
                    </div>
                  </div>

                  {/* 展开后的三大整齐 Section 内容区 */}
                  {isOpen && (
                    <div className="border-t border-[#E5E7EB] dark:border-[#1E293B] p-4 sm:p-6 space-y-6 bg-[#F8FAFC]/50 dark:bg-[#0B1220]/40">
                      {/* Section 1: Smart Debt Simplification */}
                      <section className="ledger-card p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="font-display font-bold text-sm sm:text-base text-[#0F172A] flex items-center gap-2">
                              <Sparkles className="w-4 h-4" />
                              <span>1. Smart Debt Simplification</span>
                            </h3>
                            <p className="text-xs text-[#64748B] mt-0.5">
                              Total Group Spend: <strong>{formatCurrency(g.total_group_spend, 'MYR')}</strong>
                              {g.transfers_saved > 0
                                ? ` · Saved ${g.transfers_saved} redundant transfer(s)!`
                                : ''}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleShareWhatsAppForGroup(g)}
                              className="btn-secondary py-2 px-3 text-xs"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                              <span>Share WhatsApp</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openAddExpenseForGroup(g)}
                              className="btn-primary py-2 px-3.5 text-xs"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Add Shared Expense</span>
                            </button>
                          </div>
                        </div>

                        {g.simplified_transfers?.length === 0 ? (
                          <div className="p-4 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-semibold text-[#065F46] flex items-center gap-2">
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                            <span>Everyone In This Group Is 100% Settled!</span>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {g.simplified_transfers.map((t: any) => {
                              const key = `${t.from_member_id}-${t.to_member_id}`;
                              return (
                                <div
                                  key={key}
                                  className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1220] border border-[#E2E8F0] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-3"
                                >
                                  <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-[#0F172A]">
                                    <span className="px-2.5 py-1 rounded-lg bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]">
                                      {t.from_member_name}
                                    </span>
                                    <ArrowRight className="w-4 h-4 text-[#64748B]" />
                                    <span className="px-2.5 py-1 rounded-lg bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]">
                                      {t.to_member_name}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-3">
                                    <span className="font-display font-bold text-sm text-[#0F172A] tabular-nums">
                                      {formatCurrency(t.amount, 'MYR')}
                                    </span>
                                    <LoadingButton
                                      type="button"
                                      loading={settlingKey === key}
                                      loadingText="Settling..."
                                      onClick={() => handleSettleTransferForGroup(g.id, t)}
                                      className="py-1.5 px-3 text-xs"
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      <span>Mark Settled</span>
                                    </LoadingButton>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </section>

                      {/* Section 2: Members & Net Balances */}
                      <section className="ledger-card p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="font-display font-bold text-sm text-[#0F172A]">
                            2. Members &amp; Net Balances ({g.members?.length || 0})
                          </h3>
                          <form onSubmit={(e) => handleAddMemberForGroup(e, g.id)} className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                            <input
                              type="text"
                              value={newMemberName}
                              onChange={(e) => setNewMemberName(e.target.value)}
                              placeholder="Add member name..."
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
                                Paid: {formatCurrency(mb.total_paid, 'MYR')} · Share: {formatCurrency(mb.total_share, 'MYR')}
                              </div>
                              <div
                                className={`font-bold tabular-nums ${
                                  mb.net_balance > 0.01
                                    ? 'text-[#059669]'
                                    : mb.net_balance < -0.01
                                    ? 'text-[#DC2626]'
                                    : 'text-[#64748B]'
                                }`}
                              >
                                {mb.net_balance > 0.01
                                  ? `Gets back +${formatCurrency(mb.net_balance, 'MYR')}`
                                  : mb.net_balance < -0.01
                                  ? `Owes ${formatCurrency(Math.abs(mb.net_balance), 'MYR')}`
                                  : 'Settled (RM 0.00)'}
                              </div>
                            </div>
                          ))}
                        </div>
                      </section>

                      {/* Section 3: Shared Group Expenses */}
                      <section className="ledger-card overflow-hidden">
                        <div className="px-5 py-3.5 border-b border-[#E5E7EB] flex items-center justify-between">
                          <h3 className="font-display font-bold text-sm text-[#0F172A] flex items-center gap-2">
                            <Receipt className="w-4 h-4" />
                            <span>3. Shared Group Expenses ({g.expenses?.length || 0})</span>
                          </h3>
                        </div>
                        {g.expenses?.length === 0 ? (
                          <div className="p-8 text-center text-xs text-[#64748B]">
                            No shared expenses logged in this group yet. Click &quot;Add Shared Expense&quot; above!
                          </div>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs">
                              <thead className="bg-[#F8FAFC] border-b border-[#E5E7EB] text-[11px] font-semibold text-[#64748B] uppercase">
                                <tr>
                                  <th className="py-2.5 px-4 whitespace-nowrap">No</th>
                                  <th className="py-2.5 px-4">Date</th>
                                  <th className="py-2.5 px-4">Title</th>
                                  <th className="py-2.5 px-4">Paid By</th>
                                  <th className="py-2.5 px-4">Original</th>
                                  <th className="py-2.5 px-4">MYR Equivalent</th>
                                  <th className="py-2.5 px-4">Split Count</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#E5E7EB]">
                                {g.expenses.map((ex: any, idx: number) => (
                                  <tr key={ex.id} className="hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/60 transition-colors">
                                    <td className="py-2.5 px-4 font-mono font-semibold text-[#64748B] tabular-nums whitespace-nowrap">
                                      {idx + 1}
                                    </td>
                                    <td className="py-2.5 px-4 tabular-nums">{formatDate(ex.expense_date)}</td>
                                    <td className="py-2.5 px-4 font-bold text-[#0F172A]">{ex.title}</td>
                                    <td className="py-2.5 px-4">{ex.paid_by_name}</td>
                                    <td className="py-2.5 px-4 tabular-nums">
                                      {formatCurrency(ex.amount, ex.currency)}
                                    </td>
                                    <td className="py-2.5 px-4 font-bold tabular-nums text-[#0F172A]">
                                      {formatCurrency(ex.base_amount_myr, 'MYR')}
                                    </td>
                                    <td className="py-2.5 px-4">
                                      {(ex.split_member_ids || []).length} people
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

      {/* 新建群组弹窗 */}
      <Modal
        open={groupModalOpen}
        onClose={() => setGroupModalOpen(false)}
        title="Create New Trip / Shared Group"
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleCreateGroup} noValidate className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">Group Name *</label>
            <input
              type="text"
              value={groupForm.group_name}
              onChange={(e) => {
                setGroupForm({ ...groupForm, group_name: e.target.value });
                setGroupErrors({});
              }}
              placeholder="e.g. Tokyo Trip 2026, Penang Roadtrip"
              className={`ledger-input text-xs ${groupErrors.group_name ? 'ledger-input-error' : ''}`}
            />
            {groupErrors.group_name && <span className="field-error-text">{groupErrors.group_name}</span>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Default Currency</label>
              <select
                value={groupForm.currency}
                onChange={(e) => setGroupForm({ ...groupForm, currency: e.target.value })}
                className="ledger-input text-xs"
              >
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Start Date</label>
              <input
                type="date"
                value={groupForm.trip_start_date}
                onChange={(e) => setGroupForm({ ...groupForm, trip_start_date: e.target.value })}
                className="ledger-input text-xs"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              Members (Comma Separated — You Are Added Automatically)
            </label>
            <input
              type="text"
              value={groupForm.membersText}
              onChange={(e) => setGroupForm({ ...groupForm, membersText: e.target.value })}
              placeholder="e.g. Alex, Bella, Chen"
              className="ledger-input text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-[#E5E7EB]">
            <button type="button" onClick={() => setGroupModalOpen(false)} className="btn-secondary text-xs py-2">
              Cancel
            </button>
            <LoadingButton type="submit" loading={creatingGroup} loadingText="Creating..." className="text-xs py-2">
              Create Group
            </LoadingButton>
          </div>
        </form>
      </Modal>

      {/* 新增群组共享支出弹窗 */}
      <Modal
        open={expModalOpen}
        onClose={() => setExpModalOpen(false)}
        title="Add Shared Group Expense"
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleAddExpense} noValidate className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">Expense Title *</label>
            <input
              type="text"
              value={expForm.title}
              onChange={(e) => {
                setExpForm({ ...expForm, title: e.target.value });
                setExpErrors((p) => ({ ...p, title: '' }));
              }}
              placeholder="e.g. Hotel Booking, Seafood Dinner, Car Rental"
              className={`ledger-input text-xs ${expErrors.title ? 'ledger-input-error' : ''}`}
            />
            {expErrors.title && <span className="field-error-text">{expErrors.title}</span>}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Amount *</label>
              <input
                type="number"
                step="0.01"
                value={expForm.amount}
                onChange={(e) => {
                  setExpForm({ ...expForm, amount: e.target.value });
                  setExpErrors((p) => ({ ...p, amount: '' }));
                }}
                placeholder="e.g. 240.00"
                className={`ledger-input text-xs ${expErrors.amount ? 'ledger-input-error' : ''}`}
              />
              {expErrors.amount && <span className="field-error-text">{expErrors.amount}</span>}
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Currency (Live FX)</label>
              <select
                value={expForm.currency}
                onChange={(e) => setExpForm({ ...expForm, currency: e.target.value })}
                className="ledger-input text-xs"
              >
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Date</label>
              <input
                type="date"
                value={expForm.expense_date}
                onChange={(e) => setExpForm({ ...expForm, expense_date: e.target.value })}
                className="ledger-input text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">Paid By *</label>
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
            <label className="block text-xs font-semibold text-[#334155] mb-1.5">
              Split Equally Between *
            </label>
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
                        ? 'bg-[#111827] text-white border-[#111827]'
                        : 'bg-white text-[#475569] border-[#CBD5E1]'
                    }`}
                  >
                    {m.member_name}
                  </button>
                );
              })}
            </div>
            {expErrors.split_member_ids && (
              <span className="field-error-text">{expErrors.split_member_ids}</span>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E5E7EB]">
            <button type="button" onClick={() => setExpModalOpen(false)} className="btn-secondary text-xs py-2">
              Cancel
            </button>
            <LoadingButton type="submit" loading={savingExp} loadingText="Calculating..." className="text-xs py-2">
              Save &amp; Simplify Debts
            </LoadingButton>
          </div>
        </form>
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
