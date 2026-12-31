/**
 * 文件说明：管理员全平台订阅列表页面（标题与侧边栏完全一致为 All Subscriptions，支持服务端分页、Refresh 与居中详情弹窗）
 */
'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Eye } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiRequest } from '@/lib/api';
import { formatCurrency, formatDate, getCurrentMonthDateRange } from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { FilterBar } from '@/components/FilterBar';
import { PaginationBar } from '@/components/Pagination';
import { Modal } from '@/components/Modal';

export default function AdminSubscriptionsPage() {
  const { canAccessPage } = useAuth();
  const { showSuccess, showError } = useAlert();
  const [subscriptions, setSubscriptions] = useState<any[]>([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 25, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [month, setMonth] = useState('');
  const [startDate, setStartDate] = useState(() => getCurrentMonthDateRange().from);
  const [endDate, setEndDate] = useState(() => getCurrentMonthDateRange().to);
  const [status, setStatus] = useState('All');
  const [page, setPage] = useState(1);

  const [viewItem, setViewItem] = useState<any | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const loadData = useCallback(
    async (showToast = false) => {
      if (!canAccessPage('admin_subscriptions')) {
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

        const res = await apiRequest(`/subscriptions/admin/overview?${qs.toString()}`);
        setSubscriptions(res.subscriptions || []);
        if (res.subscriptionsPagination) setPagination(res.subscriptionsPagination);
        if (showToast) showSuccess('Subscriptions Refreshed', 'Subscription Registry Synced.');
      } catch (err: any) {
        if (err.status !== 403) showError('Failed To Load Subscriptions', err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [canAccessPage, page, debouncedSearch, status, month, startDate, endDate, showError, showSuccess]
  );

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  return (
    <AppShell
      title="All Subscriptions"
      subtitle="Platform-Wide Subscription Registry Across Every Registered User"
      requiredPageKey="admin_subscriptions"
    >
      <div className="space-y-4">
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search User, Email, Or Plan..."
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
            { value: 'Active', label: 'Active' },
            { value: 'Superseded', label: 'Superseded' },
          ]}
          onReset={() => {
            setSearch('');
            setMonth('');
            setStartDate('');
            setEndDate('');
            setStatus('All');
            setPage(1);
          }}
          onRefresh={() => loadData(true)}
          refreshing={refreshing}
        />

        <div className="ledger-card overflow-hidden">
          {loading ? (
            <div className="p-8 text-center text-sm text-[#64748B]">Loading Subscriptions...</div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E5E7EB]">
                    <tr>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">No</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">User</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Plan</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Amount</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Auto-Renew Card</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Status</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Expires At</th>
                      <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {subscriptions.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-5 py-8 text-center text-[#64748B]">
                          No Subscription Records Found.
                        </td>
                      </tr>
                    ) : (
                      subscriptions.map((s, idx) => (
                        <tr key={s.id} className="hover:bg-[#F8FAFC]">
                          <td className="px-4 py-3 font-mono font-semibold text-[#64748B] tabular-nums whitespace-nowrap">
                            {(pagination.page - 1) * pagination.limit + idx + 1}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-[#0F172A] break-words">{s.fullName}</div>
                            <div className="text-[11px] text-[#64748B] break-all">{s.email}</div>
                          </td>
                          <td className="px-4 py-3 font-semibold text-[#0F172A] whitespace-nowrap">{s.planName}</td>
                          <td className="px-4 py-3 tabular-nums whitespace-nowrap">
                            {formatCurrency(s.amount, 'MYR')} ({s.billingCycle})
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            {s.autoRenew ? (
                              <span className="font-semibold text-[#059669]">
                                {s.cardBrand} •••• {s.cardLast4}
                              </span>
                            ) : (
                              <span className="text-[#64748B]">Off</span>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span className="px-2 py-0.5 rounded-full font-semibold bg-[#ECFDF5] text-[#065F46]">
                              {s.status}
                            </span>
                          </td>
                          <td className="px-4 py-3 tabular-nums text-[#64748B] whitespace-nowrap">
                            {formatDate(s.expiresAt)}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setViewItem(s)}
                              className="btn-secondary py-1.5 px-2.5 text-xs"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View</span>
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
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

      <Modal
        open={Boolean(viewItem)}
        onClose={() => setViewItem(null)}
        title="Subscription Record"
        maxWidthClass="max-w-md"
      >
        {viewItem && (
          <div className="space-y-2.5 text-xs">
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Subscriber</span>
              <span className="font-semibold text-[#0F172A]">{viewItem.fullName}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Email</span>
              <span className="text-[#475569] break-all">{viewItem.email}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Plan</span>
              <span className="font-semibold text-[#0F172A]">{viewItem.planName}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Amount</span>
              <span className="tabular-nums font-semibold">
                {formatCurrency(viewItem.amount, 'MYR')} ({viewItem.billingCycle})
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Saved Card</span>
              <span className="font-mono">
                {viewItem.cardMasked ? `${viewItem.cardBrand} ${viewItem.cardMasked}` : 'None'}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Expires</span>
              <span className="tabular-nums">{formatDate(viewItem.expiresAt)}</span>
            </div>
            <div className="flex justify-end pt-2">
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
