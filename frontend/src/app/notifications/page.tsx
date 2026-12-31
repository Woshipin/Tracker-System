/**
 * 文件说明：通知中心页面（顶部红框展示超 1 星期未还钱的好友分账、最新通知排在最上面、含 Refresh 与居中弹窗）
 */
'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  Eye,
  Trash2,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiRequest, withMinDelay } from '@/lib/api';
import { formatCurrency, formatDate, formatDateTime, formatLabel, getCurrentMonthDateRange } from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { LoadingButton } from '@/components/LoadingButton';
import { FilterBar } from '@/components/FilterBar';
import { PaginationBar } from '@/components/Pagination';
import { ConfirmDeleteModal } from '@/components/ConfirmDeleteModal';
import { Modal } from '@/components/Modal';

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  relatedId?: string;
  isRead: boolean;
  createdAt: string;
}

interface OverdueSplitItem {
  id: string;
  owner_user_id?: string;
  friend_user_id?: string;
  friend_name: string;
  items_name: string;
  category: string;
  payment_date: string;
  total_price: number;
  currency: string;
  days_overdue: number;
  payment_method: string;
  status: string;
}

export default function NotificationsPage() {
  const { user, canAccessPage, refreshNotificationCount } = useAuth();
  const { showSuccess, showError } = useAlert();

  // 1. 通知列表、超 7 天逾期分账、分页与筛选状态
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [overdueSplits, setOverdueSplits] = useState<OverdueSplitItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 25, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [busySplitId, setBusySplitId] = useState<string | null>(null);
  const [redBorderEnabled, setRedBorderEnabled] = useState(true);

  useEffect(() => {
    try {
      setRedBorderEnabled(localStorage.getItem('tracker_notif_red_border') !== '0');
    } catch {
      // 忽略异常
    }
  }, []);

  const toggleRedNavBorder = () => {
    const next = !redBorderEnabled;
    setRedBorderEnabled(next);
    try {
      localStorage.setItem('tracker_notif_red_border', next ? '1' : '0');
    } catch {
      // 忽略异常
    }
    window.dispatchEvent(new Event('tracker:notif-border-toggle'));
    showSuccess(
      next ? 'Red Alert Border Enabled' : 'Red Alert Border Disabled',
      next
        ? 'Sidebar Notifications border will stay red while alerts are active.'
        : 'Sidebar Notifications red alert border has been turned off.'
    );
  };

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [month, setMonth] = useState('');
  const [startDate, setStartDate] = useState(() => getCurrentMonthDateRange().from);
  const [endDate, setEndDate] = useState(() => getCurrentMonthDateRange().to);
  const [status, setStatus] = useState('All');
  const [page, setPage] = useState(1);

  const [viewItem, setViewItem] = useState<NotificationItem | null>(null);
  const [viewOverdueSplit, setViewOverdueSplit] = useState<OverdueSplitItem | null>(null);
  const [highlightedNotifId, setHighlightedNotifId] = useState<string | null>(null);
  const notifRefs = React.useRef<Record<string, HTMLDivElement | null>>({});
  const [selectedReadIds, setSelectedReadIds] = useState<Record<string, boolean>>({});
  const [deleteTargetIds, setDeleteTargetIds] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [openSections, setOpenSections] = useState<{ unread: boolean; read: boolean }>({
    unread: true,
    read: true,
  });

  // 根据通知类型/标题生成统一的分类标签，方便在分区中快速识别
  const getCategoryTag = (n: NotificationItem): { label: string; className: string } => {
    const type = (n.type || '').toLowerCase();
    const title = (n.title || '').toLowerCase();
    if (type === 'split_tagged') {
      return {
        label: 'Friend Tagged You',
        className: 'bg-[#FEF3C7] text-[#B45309] dark:bg-amber-950/50 dark:text-amber-300',
      };
    }
    if (type === 'split_paid') {
      return {
        label: 'Friend Paid',
        className: 'bg-[#ECFDF5] text-[#065F46] dark:bg-emerald-950/50 dark:text-emerald-300',
      };
    }
    if (type.includes('budget') || title.includes('budget')) {
      return {
        label: 'Budget Alert',
        className: 'bg-[#FEF2F2] text-[#B91C1C] dark:bg-red-950/50 dark:text-red-300',
      };
    }
    if (type.includes('trip') || title.includes('trip')) {
      return {
        label: 'Trip Split',
        className: 'bg-[#EEF2FF] text-[#3730A3] dark:bg-indigo-950/50 dark:text-indigo-300',
      };
    }
    if (type.includes('split') || title.includes('split')) {
      return {
        label: 'Friend Split',
        className: 'bg-[#EFF6FF] text-[#1D4ED8] dark:bg-sky-950/50 dark:text-sky-300',
      };
    }
    return {
      label: 'System',
      className: 'bg-[#F1F5F9] text-[#475569] dark:bg-[#1E293B] dark:text-[#CBD5E1]',
    };
  };

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  // 2. 分页加载最新通知与超过 1 星期未付款的好友分账
  const loadNotifications = useCallback(
    async (showToast = false) => {
      if (!canAccessPage('notifications')) {
        setLoading(false);
        return;
      }
      if (showToast) setRefreshing(true);
      try {
        const qs = new URLSearchParams();
        qs.set('page', String(page));
        qs.set('limit', '25');
        if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
        if (status !== 'All') qs.set('status', status);
        if (month) qs.set('month', month);
        if (startDate) qs.set('startDate', startDate);
        if (endDate) qs.set('endDate', endDate);

        const res = await apiRequest<any>(`/notifications?${qs.toString()}`);
        setItems(res.notifications || []);
        setOverdueSplits(res.overdue_splits || []);
        setUnreadCount(Number(res.unreadCount || 0));
        setSelectedReadIds({});
        if (res.pagination) setPagination(res.pagination);
        if (showToast) showSuccess('Notifications Refreshed', 'Latest Notifications Loaded.');
      } catch (err: any) {
        showError('Failed To Load Notifications', err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [canAccessPage, page, debouncedSearch, status, month, startDate, endDate, showError, showSuccess]
  );

  useEffect(() => {
    loadNotifications(false);
  }, [loadNotifications]);

  // 3. 标记单条/全部已读
  const markOneRead = async (id: string) => {
    try {
      const res = await apiRequest(`/notifications/${id}/read`, { method: 'PATCH' });
      showSuccess('Marked As Read', res.message || 'Notification Marked As Read.');
      await loadNotifications(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Update Failed', err.message);
    }
  };

  const markAllRead = async () => {
    if (markingAll) return;
    setMarkingAll(true);
    try {
      const res = await withMinDelay(apiRequest('/notifications/read-all', { method: 'PATCH' }), 300);
      showSuccess('All Caught Up', res.message);
      await loadNotifications(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Update Failed', err.message);
    } finally {
      setMarkingAll(false);
    }
  };

  // 4. 在红框逾期区直接发送提醒或标记已还钱
  const handleOverdueRemind = async (splitId: string) => {
    if (busySplitId) return;
    setBusySplitId(splitId);
    try {
      const res = await apiRequest(`/splits/${splitId}/remind`, { method: 'POST' });
      showSuccess('Reminder Sent', res.message);
    } catch (err: any) {
      showError('Reminder Failed', err.message);
    } finally {
      setBusySplitId(null);
    }
  };

  const handleOverduePay = async (splitId: string) => {
    if (busySplitId) return;
    setBusySplitId(splitId);
    try {
      const res = await apiRequest(`/splits/${splitId}/pay`, {
        method: 'POST',
        body: { payment_note: 'Settled From Overdue Alert' },
      });
      showSuccess('Split Paid', res.message);
      await loadNotifications(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Update Failed', err.message);
    } finally {
      setBusySplitId(null);
    }
  };

  // 4b. 点击红框逾期区的 View 按钮：自动定位并高亮发光对应通知卡片（与 Friend Splits & Tags 一致）
  const handleViewOverdueSplit = (sp: OverdueSplitItem) => {
    const matched = items.find(
      (n) =>
        (n.relatedId && n.relatedId === sp.id) ||
        (n.message?.toLowerCase().includes(sp.friend_name.toLowerCase()) &&
          n.message?.toLowerCase().includes(sp.items_name.toLowerCase()))
    );
    if (matched) {
      setHighlightedNotifId(matched.id);
      const el = notifRefs.current[matched.id];
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setViewItem(matched);
      return;
    }
    setViewOverdueSplit(sp);
  };

  // 4c. 批量或单条删除已读通知
  const readItemsOnPage = items.filter((n) => n.isRead);
  const checkedReadIds = Object.entries(selectedReadIds)
    .filter(([id, checked]) => checked && items.some((n) => n.id === id && n.isRead))
    .map(([id]) => id);
  const allReadSelected = readItemsOnPage.length > 0 && checkedReadIds.length === readItemsOnPage.length;

  const toggleSelectAllRead = () => {
    if (allReadSelected) {
      setSelectedReadIds({});
    } else {
      const next: Record<string, boolean> = {};
      readItemsOnPage.forEach((n) => {
        next[n.id] = true;
      });
      setSelectedReadIds(next);
    }
  };

  const handleConfirmDelete = async () => {
    if (deleteTargetIds.length === 0 || deleting) return;
    setDeleting(true);
    try {
      const res =
        deleteTargetIds.length === 1
          ? await withMinDelay(apiRequest(`/notifications/${deleteTargetIds[0]}`, { method: 'DELETE' }), 240)
          : await withMinDelay(
              apiRequest('/notifications/bulk-delete', {
                method: 'POST',
                body: { ids: deleteTargetIds },
              }),
              260
            );
      showSuccess('Deleted', res.message || 'Notification(s) deleted.');
      setDeleteTargetIds([]);
      setSelectedReadIds({});
      await loadNotifications(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Delete Failed', err.message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AppShell
      title="Notifications"
      subtitle="Friend Tag Requests, Friend Payment Alerts & Overdue 7+ Days Unpaid Splits"
      requiredPageKey="notifications"
    >
      <div className="space-y-4">
        {/* 5. 顶部红色边框置顶区块：标记朋友超过 1 星期仍未还钱的 Friend Splits & Tags */}
        {overdueSplits.length > 0 && (
          <div className="rounded-2xl border-2 border-[#EF4444] bg-[#FEF2F2]/80 dark:bg-red-950/25 dark:border-red-500/80 p-4 sm:p-5 space-y-3 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[#991B1B] dark:text-red-300">
                <AlertTriangle className="w-5 h-5 text-[#EF4444] shrink-0" />
                <div>
                  <h2 className="font-display font-bold text-sm">
                    Overdue Friend Splits &amp; Tags (Unpaid Over 1 Week · {overdueSplits.length})
                  </h2>
                  <p className="text-[11px] text-[#B91C1C] dark:text-red-300/80">
                    These Tagged Friend Splits Have Been Unpaid For More Than 7 Days.
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#EF4444] text-white">
                Overdue 7+ Days
              </span>
            </div>

            <div className="space-y-2.5">
              {overdueSplits.map((sp) => (
                <div
                  key={sp.id}
                  className="bg-white dark:bg-[#111827] rounded-xl border border-[#FCA5A5] dark:border-red-500/40 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="font-bold text-[#0F172A] dark:text-[#F8FAFC] text-sm">
                      {formatLabel(sp.friend_name)} — {formatLabel(sp.items_name)}
                    </div>
                    <div className="text-[#991B1B] dark:text-red-400 font-semibold">
                      Unpaid · Overdue {sp.days_overdue} Days · Amount:{' '}
                      {formatCurrency(sp.total_price, sp.currency)}
                    </div>
                    <div className="text-[#64748B]">
                      Category: {formatLabel(sp.category)} · Payment Date: {formatDate(sp.payment_date)} · Method:{' '}
                      {formatLabel(sp.payment_method)}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleViewOverdueSplit(sp)}
                      className="btn-secondary py-1.5 px-2.5 text-xs"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>View</span>
                    </button>
                    {/* 严格权限：只有收钱的人（owner_user_id === 当前用户）才显示 Remind Friend 与 Mark Paid */}
                    {(!sp.owner_user_id || sp.owner_user_id === user?.id) && (
                      <>
                        <LoadingButton
                          type="button"
                          variant="secondary"
                          loading={busySplitId === sp.id}
                          onClick={() => handleOverdueRemind(sp.id)}
                          className="py-1.5 px-2.5 text-xs"
                        >
                          <BellRing className="w-3.5 h-3.5" />
                          <span>Remind Friend</span>
                        </LoadingButton>
                        <LoadingButton
                          type="button"
                          loading={busySplitId === sp.id}
                          onClick={() => handleOverduePay(sp.id)}
                          className="py-1.5 px-2.5 text-xs"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Mark Paid</span>
                        </LoadingButton>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 6. 筛选与刷新栏 */}
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search Notification Title Or Message..."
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
          status={status}
          onStatusChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          statusOptions={[
            { value: 'All', label: 'All' },
            { value: 'Unread', label: 'Unread' },
            { value: 'Read', label: 'Read' },
          ]}
          onReset={() => {
            setSearch('');
            setMonth('');
            setStartDate('');
            setEndDate('');
            setStatus('All');
            setPage(1);
          }}
          onRefresh={() => loadNotifications(true)}
          refreshing={refreshing}
          bottomLeftSlot={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={toggleRedNavBorder}
                className={
                  redBorderEnabled
                    ? 'btn-secondary py-2 text-xs border-[#EF4444] text-[#DC2626] dark:border-red-500/80 dark:text-red-400'
                    : 'btn-secondary py-2 text-xs'
                }
              >
                {redBorderEnabled ? <BellRing className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
                <span>{redBorderEnabled ? 'Red Alert Border: ON' : 'Red Alert Border: OFF'}</span>
              </button>
              {unreadCount > 0 && (
                <LoadingButton
                  type="button"
                  variant="secondary"
                  loading={markingAll}
                  onClick={markAllRead}
                  className="text-xs py-2"
                >
                  <CheckCheck className="w-4 h-4" />
                  <span>Mark All Read ({unreadCount})</span>
                </LoadingButton>
              )}
              {readItemsOnPage.length > 0 && (
                <button
                  type="button"
                  onClick={toggleSelectAllRead}
                  className="btn-secondary text-xs py-2"
                >
                  <span>{allReadSelected ? 'Unselect Read' : `Select All Read (${readItemsOnPage.length})`}</span>
                </button>
              )}
              {checkedReadIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDeleteTargetIds(checkedReadIds)}
                  className="btn-secondary text-xs py-2 border-[#FCA5A5] text-[#DC2626] hover:bg-[#FEF2F2] dark:border-red-500/60 dark:text-red-400"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete Selected ({checkedReadIds.length})</span>
                </button>
              )}
            </div>
          }
        />

        {/* 7. 通知列表（按 Unread / Read 分区展示，最新数据永远排在最上面） */}
        {loading ? (
          <div className="ledger-card p-8 text-center text-sm text-[#64748B]">Loading Notifications...</div>
        ) : items.length === 0 ? (
          <div className="ledger-card p-12 text-center space-y-2">
            <Bell className="w-6 h-6 text-[#111827] dark:text-[#F8FAFC] mx-auto" />
            <div className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">No Notifications Found</div>
          </div>
        ) : (
          <div className="space-y-4">
            {(() => {
              const unreadList = items.filter((n) => !n.isRead);
              const readList = items.filter((n) => n.isRead);

              const renderRow = (n: NotificationItem) => {
                const isHighlighted = highlightedNotifId === n.id;
                const isChecked = Boolean(selectedReadIds[n.id]);
                const tag = getCategoryTag(n);
                return (
                  <div
                    key={n.id}
                    ref={(el) => {
                      notifRefs.current[n.id] = el;
                    }}
                    onClick={() => {
                      if (isHighlighted) setHighlightedNotifId(null);
                    }}
                    className={`px-4 sm:px-5 py-4 border-b border-[#F1F5F9] dark:border-[#243045] last:border-b-0 flex flex-col sm:flex-row sm:items-start justify-between gap-3 transition-all ${
                      isHighlighted
                        ? 'bg-amber-50/80 dark:bg-amber-950/35 ring-2 ring-inset ring-amber-400 shadow-[0_0_24px_rgba(251,191,36,0.35)]'
                        : n.isRead
                        ? 'bg-white dark:bg-[#111827] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/60'
                        : 'bg-sky-50/70 dark:bg-slate-800/75 border-l-4 border-l-sky-500 dark:border-l-sky-400 hover:bg-sky-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <input
                        type="checkbox"
                        disabled={!n.isRead}
                        checked={isChecked}
                        onChange={(e) =>
                          setSelectedReadIds((prev) => ({ ...prev, [n.id]: e.target.checked }))
                        }
                        title={
                          n.isRead
                            ? 'Select read notification for delete'
                            : 'Unread notifications cannot be deleted'
                        }
                        className={`mt-1 w-4 h-4 accent-[#111827] shrink-0 ${
                          !n.isRead ? 'opacity-35 cursor-not-allowed' : 'cursor-pointer'
                        }`}
                      />
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-sm text-[#0F172A] dark:text-[#F8FAFC] break-words">
                            {n.title}
                          </span>
                          {!n.isRead && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#EF4444] text-white">
                              Unread
                            </span>
                          )}
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${tag.className}`}>
                            {tag.label}
                          </span>
                        </div>
                        <p className="text-xs text-[#475569] dark:text-[#CBD5E1] leading-relaxed break-words">
                          {n.message}
                        </p>
                        <div className="text-[11px] text-[#94A3B8] tabular-nums">
                          {formatDateTime(n.createdAt)}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setViewItem(n)}
                        className="btn-secondary py-1.5 px-2.5 text-xs"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View</span>
                      </button>
                      {!n.isRead && (
                        <button
                          type="button"
                          onClick={() => markOneRead(n.id)}
                          className="btn-primary py-1.5 px-2.5 text-xs"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Read</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!n.isRead}
                        onClick={() => setDeleteTargetIds([n.id])}
                        title={
                          n.isRead
                            ? 'Delete Read Notification'
                            : 'Read this notification first before deleting'
                        }
                        className={`btn-secondary py-1.5 px-2 text-xs ${
                          n.isRead
                            ? 'text-[#DC2626] hover:border-[#FCA5A5] hover:bg-[#FEF2F2] dark:text-red-400'
                            : 'opacity-40 cursor-not-allowed'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              };

              return (
                <>
                  {/* Section 1: Unread Notifications */}
                  {unreadList.length > 0 && (
                    <div className="ledger-card overflow-hidden border-sky-200/80 dark:border-sky-500/30">
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => setOpenSections((s) => ({ ...s, unread: !s.unread }))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setOpenSections((s) => ({ ...s, unread: !s.unread }));
                          }
                        }}
                        className="px-4 sm:px-5 py-3.5 bg-sky-50/70 dark:bg-sky-950/30 border-b border-[#E5E7EB] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-sky-500/15 dark:bg-sky-500/20 border border-sky-500/30 flex items-center justify-center shrink-0">
                            <BellRing className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="font-display font-bold text-sm text-[#0F172A] dark:text-[#F8FAFC]">
                                Unread Notifications
                              </h3>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#EF4444] text-white">
                                {unreadList.length}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#64748B]">
                              Action required &amp; new alerts on this page
                            </p>
                          </div>
                        </div>
                        <ChevronDown
                          className={`w-4 h-4 text-[#64748B] transition-transform duration-200 ${
                            openSections.unread ? 'rotate-180' : ''
                          }`}
                        />
                      </div>
                      {openSections.unread && <div className="flex flex-col">{unreadList.map(renderRow)}</div>}
                    </div>
                  )}

                  {/* Section 2: Read Notifications */}
                  {readList.length > 0 && (
                    <div className="ledger-card overflow-hidden">
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => setOpenSections((s) => ({ ...s, read: !s.read }))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setOpenSections((s) => ({ ...s, read: !s.read }));
                          }
                        }}
                        className="px-4 sm:px-5 py-3.5 bg-[#F8FAFC] dark:bg-[#0F172A]/70 border-b border-[#E5E7EB] dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-[#F1F5F9] dark:bg-[#1E293B] border border-[#E2E8F0] dark:border-[#334155] flex items-center justify-center shrink-0">
                            <CheckCircle2 className="w-4 h-4 text-[#059669] dark:text-emerald-400" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="font-display font-bold text-sm text-[#0F172A] dark:text-[#F8FAFC]">
                                Read Notifications
                              </h3>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#E2E8F0] dark:bg-[#1E293B] text-[#334155] dark:text-[#CBD5E1]">
                                {readList.length}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#64748B]">
                              Reviewed history · Select items to bulk delete
                            </p>
                          </div>
                        </div>
                        <ChevronDown
                          className={`w-4 h-4 text-[#64748B] transition-transform duration-200 ${
                            openSections.read ? 'rotate-180' : ''
                          }`}
                        />
                      </div>
                      {openSections.read && <div className="flex flex-col">{readList.map(renderRow)}</div>}
                    </div>
                  )}

                  <div className="ledger-card overflow-hidden">
                    <PaginationBar
                      page={pagination.page}
                      totalPages={pagination.totalPages}
                      totalItems={pagination.total}
                      pageSize={pagination.limit}
                      onPageChange={setPage}
                    />
                  </div>
                </>
              );
            })()}
          </div>
        )}
      </div>

      {/* 查看通知详情居中弹窗 */}
      <Modal
        open={Boolean(viewItem)}
        onClose={() => setViewItem(null)}
        title="Notification Details"
        maxWidthClass="max-w-md"
      >
        {viewItem && (
          <div className="space-y-4 text-xs">
            <div className="space-y-2">
              <div className="font-bold text-sm text-[#0F172A] break-words">{viewItem.title}</div>
              <p className="text-[#475569] leading-relaxed break-words">{viewItem.message}</p>
              <div className="text-[#94A3B8] pt-2 tabular-nums">
                Timestamp: {formatDateTime(viewItem.createdAt)}
              </div>
              <div className="text-[#475569]">
                Status: <strong>{viewItem.isRead ? 'Read' : 'Unread'}</strong>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              {!viewItem.isRead && (
                <button
                  type="button"
                  onClick={async () => {
                    await markOneRead(viewItem.id);
                    setViewItem({ ...viewItem, isRead: true });
                  }}
                  className="btn-primary text-xs py-2"
                >
                  Mark As Read
                </button>
              )}
              <button type="button" onClick={() => setViewItem(null)} className="btn-secondary text-xs py-2">
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* 逾期分账详情兜底弹窗（当对应通知不在当前分页时显示） */}
      <Modal
        open={Boolean(viewOverdueSplit)}
        onClose={() => setViewOverdueSplit(null)}
        title="Overdue Friend Split Details"
        maxWidthClass="max-w-md"
      >
        {viewOverdueSplit && (
          <div className="space-y-3 text-xs">
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1220] border border-[#E2E8F0] dark:border-[#1E293B] space-y-2">
              <div className="flex justify-between">
                <span className="text-[#64748B]">Friend</span>
                <span className="font-bold">{formatLabel(viewOverdueSplit.friend_name)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#64748B]">Items Name</span>
                <span className="font-semibold">{formatLabel(viewOverdueSplit.items_name)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#64748B]">Amount</span>
                <span className="font-bold text-[#DC2626] tabular-nums">
                  {formatCurrency(viewOverdueSplit.total_price, viewOverdueSplit.currency)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#64748B]">Overdue</span>
                <span className="font-bold text-[#DC2626]">{viewOverdueSplit.days_overdue} Days</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#64748B]">Payment Date</span>
                <span>{formatDate(viewOverdueSplit.payment_date)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#64748B]">Method</span>
                <span>{formatLabel(viewOverdueSplit.payment_method)}</span>
              </div>
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={() => setViewOverdueSplit(null)} className="btn-secondary text-xs py-2 px-4">
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={deleteTargetIds.length > 0}
        onClose={() => setDeleteTargetIds([])}
        onConfirm={handleConfirmDelete}
        loading={deleting}
        title={deleteTargetIds.length > 1 ? 'Delete Read Notifications' : 'Delete Read Notification'}
        message={`Permanently delete ${deleteTargetIds.length} read notification(s)? Unread notifications are protected and cannot be deleted.`}
      />
    </AppShell>
  );
}
