/**
 * 文件说明：个人交易记录页面（标题统一改为 Transactions，保留原表格列，新增服务端分页、Refresh 与居中收据弹窗）
 */
'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Eye, Printer } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiRequest } from '@/lib/api';
import { formatCurrency, formatDateTime, getCurrentMonthDateRange } from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { FilterBar } from '@/components/FilterBar';
import { PaginationBar } from '@/components/Pagination';
import { Modal } from '@/components/Modal';

export default function TransactionsPage() {
  const { canAccessPage } = useAuth();
  const { showSuccess, showError } = useAlert();
  const [transactions, setTransactions] = useState<any[]>([]);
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

  const [receiptModal, setReceiptModal] = useState<any | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  // 1. 分页查询当前用户订阅交易记录
  const loadData = useCallback(
    async (showToast = false) => {
      if (!canAccessPage('transactions')) {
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

        const res = await apiRequest<any>(`/subscriptions/me?${qs.toString()}`);
        setTransactions(res.transactions || []);
        if (res.pagination) setPagination(res.pagination);
        if (showToast) showSuccess('Transactions Refreshed', 'Latest Transaction Receipts Loaded.');
      } catch (err: any) {
        showError('Failed To Load Transactions', err.message);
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
      title="Transactions"
      subtitle="View Your Personal Subscription Payments & Official Printable Receipts"
      requiredPageKey="transactions"
    >
      <div className="space-y-4">
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search Receipt No, Plan, Or Card..."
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
            { value: 'Paid', label: 'Paid' },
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

        {/* 交易记录表格（保留原有全部列） */}
        <div className="ledger-card overflow-hidden">
          {loading ? (
            <div className="p-8 text-center text-sm text-[#64748B]">Loading Transactions...</div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E5E7EB]">
                    <tr>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">No</th>
                      <th className="px-5 py-3 font-semibold whitespace-nowrap">Receipt No</th>
                      <th className="px-5 py-3 font-semibold whitespace-nowrap">Plan</th>
                      <th className="px-5 py-3 font-semibold whitespace-nowrap">Payment Method</th>
                      <th className="px-5 py-3 font-semibold whitespace-nowrap">Auto-Renew</th>
                      <th className="px-5 py-3 font-semibold whitespace-nowrap">Paid Date</th>
                      <th className="px-5 py-3 font-semibold text-right whitespace-nowrap">Amount</th>
                      <th className="px-5 py-3 font-semibold text-right whitespace-nowrap">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {transactions.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-5 py-8 text-center text-[#64748B]">
                          No Transaction Records Found.
                        </td>
                      </tr>
                    ) : (
                      transactions.map((tx, idx) => (
                        <tr key={tx.id} className="hover:bg-[#F8FAFC]">
                          <td className="px-4 py-3.5 font-mono font-semibold text-[#64748B] tabular-nums whitespace-nowrap">
                            {(pagination.page - 1) * pagination.limit + idx + 1}
                          </td>
                          <td className="px-5 py-3.5 font-mono font-semibold text-[#0F172A] whitespace-nowrap">
                            {tx.receiptNo}
                          </td>
                          <td className="px-5 py-3.5 font-semibold text-[#0F172A] whitespace-nowrap">
                            {tx.planName}{' '}
                            <span className="font-normal text-[#64748B]">({tx.billingCycle})</span>
                          </td>
                          <td className="px-5 py-3.5 text-[#475569] whitespace-nowrap">
                            {tx.paymentMethod}
                          </td>
                          <td className="px-5 py-3.5 whitespace-nowrap">
                            <span
                              className="px-2 py-0.5 rounded-full font-semibold"
                              style={
                                tx.autoRenewEnabled
                                  ? { background: '#ECFDF5', color: '#065F46' }
                                  : { background: '#F1F5F9', color: '#475569' }
                              }
                            >
                              {tx.autoRenewEnabled ? 'Auto-Renew' : 'One-Time'}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 tabular-nums text-[#64748B] whitespace-nowrap">
                            {formatDateTime(tx.paidAt)}
                          </td>
                          <td className="px-5 py-3.5 text-right font-bold tabular-nums text-[#0F172A] whitespace-nowrap">
                            {formatCurrency(tx.grandTotal, 'MYR')}
                          </td>
                          <td className="px-5 py-3.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setReceiptModal(tx)}
                              className="btn-secondary py-1.5 px-2.5 text-xs"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View Receipt</span>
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

      {/* 官方收据居中弹窗 */}
      <Modal
        open={Boolean(receiptModal)}
        onClose={() => setReceiptModal(null)}
        title="Official Receipt"
        subtitle="Tracker System App"
        maxWidthClass="max-w-md"
      >
        {receiptModal && (
          <div className="space-y-5 text-xs">
            <div className="space-y-2.5">
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Receipt No</span>
                <span className="font-mono font-bold text-[#0F172A]">{receiptModal.receiptNo}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Transaction Ref</span>
                <span className="font-mono text-[#0F172A]">{receiptModal.transactionRef}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Plan</span>
                <span className="font-semibold text-[#0F172A]">
                  {receiptModal.planName} ({receiptModal.billingCycle})
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Payment Method</span>
                <span className="text-[#0F172A]">{receiptModal.paymentMethod}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Paid Date</span>
                <span className="tabular-nums text-[#475569]">
                  {formatDateTime(receiptModal.paidAt)}
                </span>
              </div>
              <div className="flex justify-between pt-3 border-t border-[#E5E7EB] font-bold text-sm">
                <span>Total Paid</span>
                <span className="tabular-nums">
                  {formatCurrency(receiptModal.grandTotal, 'MYR')}
                </span>
              </div>
            </div>
            <div className="flex gap-2.5">
              <button type="button" onClick={() => window.print()} className="btn-primary flex-1">
                <Printer className="w-4 h-4" />
                <span>Print Receipt</span>
              </button>
              <button type="button" onClick={() => setReceiptModal(null)} className="btn-secondary">
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>
    </AppShell>
  );
}
