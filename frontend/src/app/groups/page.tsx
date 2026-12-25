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
  UserPlus,
  ArrowRight,
  CheckCircle2,
  Share2,
  Sparkles,
  Receipt,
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

  // 添加成员
  const [newMemberName, setNewMemberName] = useState('');
  const [addingMember, setAddingMember] = useState(false);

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

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup || !newMemberName.trim() || addingMember) return;
    setAddingMember(true);
    try {
      const res = await apiRequest(`/groups/${activeGroup.id}/members`, {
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

  const openAddExpense = () => {
    if (!activeGroup) return;
    const allIds = (activeGroup.members || []).map((m: any) => m.id);
    setExpErrors({});
    setExpForm({
      title: '',
      category: 'travel',
      amount: '',
      currency: activeGroup.currency || 'MYR',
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

  const handleSettleTransfer = async (t: any) => {
    if (!activeGroup || settlingKey) return;
    const key = `${t.from_member_id}-${t.to_member_id}`;
    setSettlingKey(key);
    try {
      const res = await withMinDelay(
        apiRequest(`/groups/${activeGroup.id}/settlements`, {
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

  const handleShareWhatsApp = () => {
    if (!activeGroup) return;
    const lines = [
      `Group Settlement Summary — ${activeGroup.group_name}`,
      `Total Group Spend: RM ${Number(activeGroup.total_group_spend || 0).toFixed(2)}`,
      '',
      ...(activeGroup.simplified_transfers?.length > 0
        ? [
            'Simplified Transfers (Min-Cash-Flow):',
            ...activeGroup.simplified_transfers.map(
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
              onClick={handleShareWhatsApp}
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
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* 左侧群组列表 */}
            <div className="lg:col-span-4 space-y-2.5">
              {groups.map((g) => {
                const active = g.id === activeGroup?.id;
                return (
                  <div
                    key={g.id}
                    onClick={() => setSelectedId(g.id)}
                    className={`ledger-card p-4 cursor-pointer transition space-y-2 ${
                      active ? 'ring-2 ring-[#111827] dark:ring-[#F8FAFC]' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-display font-bold text-sm text-[#0F172A]">{g.group_name}</div>
                        <div className="text-[11px] text-[#64748B]">
                          {g.members?.length || 0} members · {g.expenses?.length || 0} expenses · {formatDate(g.trip_start_date)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteTarget(g);
                        }}
                        className="p-1 rounded-lg text-[#DC2626] hover:bg-[#FEF2F2]"
                        title="Delete Group"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-xs pt-1 border-t border-[#E5E7EB]">
                      <span className="text-[#64748B]">Total Spend:</span>
                      <strong className="text-[#0F172A] tabular-nums">
                        {formatCurrency(g.total_group_spend || 0, 'MYR')}
                      </strong>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 右侧群组详情与最优债务简化面板 */}
            {activeGroup && (
              <div className="lg:col-span-8 space-y-4">
                {/* 最优清账方案卡片 */}
                <div className="ledger-card p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display font-bold text-base text-[#0F172A] flex items-center gap-2">
                        <Sparkles className="w-4 h-4" />
                        <span>Smart Debt Simplification — {activeGroup.group_name}</span>
                      </h2>
                      <p className="text-xs text-[#64748B] mt-0.5">
                        Total Group Spend: <strong>{formatCurrency(activeGroup.total_group_spend, 'MYR')}</strong>
                        {activeGroup.transfers_saved > 0
                          ? ` · Saved ${activeGroup.transfers_saved} redundant transfer(s)!`
                          : ''}
                      </p>
                    </div>
                    <button type="button" onClick={openAddExpense} className="btn-primary py-2 px-3.5 text-xs">
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Shared Expense</span>
                    </button>
                  </div>

                  {activeGroup.simplified_transfers?.length === 0 ? (
                    <div className="p-4 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-semibold text-[#065F46] flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Everyone In This Group Is 100% Settled!</span>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {activeGroup.simplified_transfers.map((t: any) => {
                        const key = `${t.from_member_id}-${t.to_member_id}`;
                        return (
                          <div
                            key={key}
                            className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3"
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
                                onClick={() => handleSettleTransfer(t)}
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
                </div>

                {/* 成员余额表与新增成员 */}
                <div className="ledger-card p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display font-bold text-sm text-[#0F172A]">
                      Members &amp; Net Balances ({activeGroup.members?.length || 0})
                    </h3>
                    <form onSubmit={handleAddMember} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={newMemberName}
                        onChange={(e) => setNewMemberName(e.target.value)}
                        placeholder="Add member name..."
                        className="ledger-input py-1.5 text-xs w-40"
                      />
                      <LoadingButton type="submit" variant="secondary" loading={addingMember} className="py-1.5 px-3 text-xs">
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>Add</span>
                      </LoadingButton>
                    </form>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                    {(activeGroup.member_balances || []).map((mb: any) => (
                      <div key={mb.member_id} className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-xs space-y-1">
                        <div className="font-bold text-[#0F172A]">{mb.member_name}</div>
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
                </div>

                {/* 群组消费记录表 */}
                <div className="ledger-card overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-[#E5E7EB] flex items-center justify-between">
                    <h3 className="font-display font-bold text-sm text-[#0F172A] flex items-center gap-2">
                      <Receipt className="w-4 h-4" />
                      <span>Shared Group Expenses ({activeGroup.expenses?.length || 0})</span>
                    </h3>
                  </div>
                  {activeGroup.expenses?.length === 0 ? (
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
                          {activeGroup.expenses.map((ex: any, idx: number) => (
                            <tr key={ex.id}>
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
                </div>
              </div>
            )}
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
