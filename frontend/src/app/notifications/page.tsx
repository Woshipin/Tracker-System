/**
 * 文件说明：通知中心页面（顶部红框展示超 1 星期未还钱的好友分账、最新通知排在最上面、含 Refresh 与居中弹窗）
 */
'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Bell, BellRing, Check, CheckCheck, CheckCircle2, Eye } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiRequest, withMinDelay } from '@/lib/api';
import { formatCurrency, formatDate, formatDateTime, formatLabel } from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { LoadingButton } from '@/components/LoadingButton';
import { FilterBar } from '@/components/FilterBar';
import { PaginationBar } from '@/components/Pagination';
import { Modal } from '@/components/Modal';

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

interface OverdueSplitItem {
  id: string;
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
  const { canAccessPage, refreshNotificationCount } = useAuth();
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

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [month, setMonth] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [status, setStatus] = useState('All');
  const [page, setPage] = useState(1);

  const [viewItem, setViewItem] = useState<NotificationItem | null>(null);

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

  return (
    <AppShell
      title="Notifications"
      subtitle="Friend Tag Requests, Friend Payment Alerts & Overdue 7+ Days Unpaid Splits"
      requiredPageKey="notifications"
    >
      <div className="space-y-4">
        {/* 5. 顶部红色边框置顶区块：标记朋友超过 1 星期仍未还钱的 Friend Splits & Tags */}
        {overdueSplits.length > 0 && (
          <div className="rounded-2xl border-2 border-[#EF4444] bg-[#FEF2F2]/80 p-4 sm:p-5 space-y-3 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[#991B1B]">
                <AlertTriangle className="w-5 h-5 text-[#EF4444] shrink-0" />
                <div>
                  <h2 className="font-display font-bold text-sm">
                    Overdue Friend Splits &amp; Tags (Unpaid Over 1 Week · {overdueSplits.length})
                  </h2>
                  <p className="text-[11px] text-[#B91C1C]">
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
                  className="bg-white rounded-xl border border-[#FCA5A5] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="font-bold text-[#0F172A] text-sm">
                      {formatLabel(sp.friend_name)} — {formatLabel(sp.items_name)}
                    </div>
                    <div className="text-[#991B1B] font-semibold">
                      Unpaid · Overdue {sp.days_overdue} Days · Amount:{' '}
                      {formatCurrency(sp.total_price, sp.currency)}
                    </div>
                    <div className="text-[#64748B]">
                      Category: {formatLabel(sp.category)} · Payment Date: {formatDate(sp.payment_date)} · Method:{' '}
                      {formatLabel(sp.payment_method)}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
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
            unreadCount > 0 ? (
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
            ) : null
          }
        />

        {/* 7. 通知列表（最新数据永远排在最上面） */}
        <div className="ledger-card overflow-hidden">
          {loading ? (
            <div className="p-8 text-center text-sm text-[#64748B]">Loading Notifications...</div>
          ) : items.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <Bell className="w-6 h-6 text-[#111827] mx-auto" />
              <div className="text-sm font-semibold text-[#0F172A]">No Notifications Found</div>
            </div>
          ) : (
            <>
              <div className="divide-y divide-[#F1F5F9]">
                {items.map((n) => (
                  <div
                    key={n.id}
                    className={`px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 transition ${
                      n.isRead ? 'bg-white' : 'bg-[#FEF2F2]/35'
                    }`}
                  >
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm text-[#0F172A] break-words">
                          {n.title}
                        </span>
                        {!n.isRead && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#EF4444] text-white">
                            Unread
                          </span>
                        )}
                        {n.type === 'split_tagged' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#FEF3C7] text-[#B45309]">
                            Friend Tagged You
                          </span>
                        )}
                        {n.type === 'split_paid' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#ECFDF5] text-[#065F46]">
                            Friend Paid
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#475569] leading-relaxed break-words">{n.message}</p>
                      <div className="text-[11px] text-[#94A3B8] tabular-nums">
                        {formatDateTime(n.createdAt)}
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
                    </div>
                  </div>
                ))}
              </div>
              <PaginationBar
                page={pagination.page}
                totalPages={pagination.totalPages}
                totalItems={pagination.total}
                pageSize={pagination.limit}
                onPageChange={setPage}
              />
            </>
          )}
        </div>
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
    </AppShell>
  );
}
