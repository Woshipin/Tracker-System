/**
 * 文件说明：系统审计日志后台页面（表格列与 Saas-Frontend SuperAdmin Audit Logs 完全一致：No、Log Code、Timestamp、Actor / Role、Module、Action、Target & Summary、Action）
 */
'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Eye, Trash2 } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiRequest, withMinDelay } from '@/lib/api';
import { formatDateTime, getCurrentMonthDateRange } from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { FilterBar } from '@/components/FilterBar';
import { PaginationBar } from '@/components/Pagination';
import { ConfirmDeleteModal } from '@/components/ConfirmDeleteModal';
import { Modal } from '@/components/Modal';

const AUDIT_MODULES = [
  'All',
  'Authentication',
  'Profile',
  'Expenses',
  'Income',
  'Budgets & Alerts',
  'Recurring Bills',
  'Friend Splits',
  'Group Trips',
  'Friend Records',
  'Tax & Reports',
  'Notifications',
  'Plans',
  'Subscriptions',
  'Payment Cards',
  'SaaS Overview',
  'Users',
  'Roles',
  'AI Chat',
  'System',
];

const AUDIT_ACTIONS = [
  'All',
  'Login',
  'Register',
  'Logout',
  'Refresh',
  'Created',
  'Updated',
  'Deleted',
  'Paid',
  'Reminder',
  'AI Scan',
  'AI Chat',
  'AI Analysis',
  'Subscribed',
  'Auto-Renew',
  'Permission',
  'Change Password',
  'Forgot Password',
  'Reset Password',
  'Note',
];

export default function AdminAuditPage() {
  const { user, canAccessPage } = useAuth();
  const { showSuccess, showError } = useAlert();
  const isSuperAdmin = user?.role === 'superadmin';

  // 1. 分页、搜索与模块/操作筛选状态（支持 1M+ 日志稳定分页）
  const [logs, setLogs] = useState<any[]>([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 25, totalPages: 1 });
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('All');
  const [actionFilter, setActionFilter] = useState('All');
  const [month, setMonth] = useState('');
  const [startDate, setStartDate] = useState(() => getCurrentMonthDateRange().from);
  const [endDate, setEndDate] = useState(() => getCurrentMonthDateRange().to);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // 2. View / Delete 弹窗状态（审计日志仅支持查看与 SuperAdmin 删除，不支持新增/编辑）
  const [viewLog, setViewLog] = useState<any | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  // 3. 分页查询审计日志
  const loadLogs = useCallback(
    async (showToast = false) => {
      if (!canAccessPage('admin_audit') || !isSuperAdmin) {
        setLoading(false);
        return;
      }
      if (showToast) setRefreshing(true);
      try {
        const qs = new URLSearchParams();
        qs.set('page', String(page));
        qs.set('limit', '25');
        if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
        if (moduleFilter !== 'All') qs.set('module', moduleFilter);
        if (actionFilter !== 'All') qs.set('action', actionFilter);
        if (month) qs.set('month', month);
        if (startDate) qs.set('startDate', startDate);
        if (endDate) qs.set('endDate', endDate);

        const res = await apiRequest(`/audit-logs?${qs.toString()}`);
        setLogs(res.logs || []);
        if (res.pagination) setPagination(res.pagination);
        if (showToast) showSuccess('Audit Logs Refreshed', 'Real-Time Audit Trail Updated.');
      } catch (err: any) {
        if (err.status !== 403) showError('Failed To Load Audit Logs', err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [canAccessPage, isSuperAdmin, page, debouncedSearch, moduleFilter, actionFilter, month, startDate, endDate, showError, showSuccess]
  );

  useEffect(() => {
    loadLogs(false);
  }, [loadLogs]);

  // 4. 删除审计日志（仅限 SuperAdmin）
  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await withMinDelay(apiRequest(`/audit-logs/${deleteTarget.id}`, { method: 'DELETE' }), 300);
      showSuccess('Audit Log Deleted', res.message);
      setDeleteTarget(null);
      await loadLogs(false);
    } catch (err: any) {
      showError('Delete Failed', err.message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AppShell
      title="System Audit Logs"
      subtitle="Real-Time PostgreSQL Audit Trail Across Every Action In The System (Indexed For 1M+ Rows)"
      requiredPageKey="admin_audit"
    >
      <div className="space-y-4">
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search Actor, Target, Details, Log Code..."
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
          status={moduleFilter}
          onStatusChange={(v) => {
            setModuleFilter(v);
            setPage(1);
          }}
          statusLabel="Module"
          statusOptions={AUDIT_MODULES.map((m) => ({ value: m, label: m }))}
          extraFilterSlot={
            <select
              value={actionFilter}
              onChange={(e) => {
                setActionFilter(e.target.value);
                setPage(1);
              }}
              className="ledger-input w-full sm:w-auto min-w-[145px] py-2 text-xs"
            >
              {AUDIT_ACTIONS.map((a) => (
                <option key={a} value={a}>
                  Action: {a}
                </option>
              ))}
            </select>
          }
          onReset={() => {
            setSearch('');
            setModuleFilter('All');
            setActionFilter('All');
            setMonth('');
            setStartDate('');
            setEndDate('');
            setPage(1);
          }}
          onRefresh={() => loadLogs(true)}
          refreshing={refreshing}
        />

        {/* 与 Saas-Frontend SuperAdmin Audit Logs 完全一致的 8 列表格（且不截断文字） */}
        <div className="ledger-card overflow-hidden">
          {loading ? (
            <div className="p-8 text-center text-sm text-[#64748B]">Loading Audit Logs...</div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E5E7EB]">
                    <tr>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">No</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Log Code</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Timestamp</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Actor / Role</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Module</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Action</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Target &amp; Summary</th>
                      <th className="px-4 py-3 font-semibold text-right whitespace-nowrap sticky-action-th">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {logs.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-5 py-10 text-center text-[#64748B]">
                          No Audit Logs Found.
                        </td>
                      </tr>
                    ) : (
                      logs.map((log, idx) => (
                        <tr key={log.id} className="hover:bg-[#F8FAFC]">
                          <td className="px-4 py-3 font-mono text-[#64748B] whitespace-nowrap">
                            {(pagination.page - 1) * pagination.limit + idx + 1}
                          </td>
                          <td className="px-4 py-3 font-mono font-bold text-[#0F172A] whitespace-nowrap">
                            {log.logCode}
                          </td>
                          <td className="px-4 py-3 tabular-nums text-[#64748B] whitespace-nowrap">
                            {formatDateTime(log.createdAt)}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-[#0F172A] break-words">{log.actor}</div>
                            <div className="text-[11px] text-[#64748B]">{log.role}</div>
                          </td>
                          <td className="px-4 py-3 font-semibold text-[#334155] whitespace-nowrap">
                            {log.module}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span className="px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-[#F1F5F9] text-[#111827] border border-[#E2E8F0]">
                              {log.action}
                            </span>
                          </td>
                          <td className="px-4 py-3 min-w-[220px]">
                            <div className="font-semibold text-[#0F172A] break-words">{log.target}</div>
                            {log.details && (
                              <div className="text-[11px] text-[#64748B] mt-0.5 break-words leading-snug">
                                {log.details}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap sticky-action-td">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setViewLog(log)}
                                className="btn-secondary py-1.5 px-2.5 text-xs"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>View</span>
                              </button>
                              {isSuperAdmin && (
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(log)}
                                  className="btn-secondary py-1.5 px-2.5 text-xs text-[#DC2626] hover:border-[#FCA5A5] hover:bg-[#FEF2F2]"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Delete</span>
                                </button>
                              )}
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
                totalPages={pagination.totalPages}
                totalItems={pagination.total}
                pageSize={pagination.limit}
                onPageChange={setPage}
              />
            </>
          )}
        </div>
      </div>

      {/* 查看审计详情居中弹窗 */}
      <Modal
        open={Boolean(viewLog)}
        onClose={() => setViewLog(null)}
        title={`Audit Log · ${viewLog?.logCode || ''}`}
        subtitle={viewLog ? `${viewLog.module} · ${viewLog.action}` : ''}
        maxWidthClass="max-w-lg"
      >
        {viewLog && (
          <div className="space-y-2.5 text-xs">
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Record UUID</span>
              <span className="font-mono text-[11px] break-all text-right">{viewLog.id}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Log Code</span>
              <span className="font-mono font-bold">{viewLog.logCode}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Actor</span>
              <span className="font-semibold text-right break-words">{viewLog.actor}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Role</span>
              <span>{viewLog.role}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Module</span>
              <span className="font-semibold">{viewLog.module}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Action</span>
              <span className="font-bold">{viewLog.action}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Target</span>
              <span className="font-semibold text-right break-words">{viewLog.target}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Timestamp</span>
              <span className="tabular-nums">{formatDateTime(viewLog.createdAt)}</span>
            </div>
            <div className="pt-2 border-t border-[#E5E7EB]">
              <span className="text-[#64748B] block mb-1">Full Details</span>
              <p className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-[#0F172A] break-words leading-relaxed">
                {viewLog.details || '—'}
              </p>
            </div>
            <div className="flex justify-end pt-2">
              <button type="button" onClick={() => setViewLog(null)} className="btn-secondary text-xs py-2">
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Audit Log"
        message={`Permanently delete audit log "${deleteTarget?.logCode}" (${deleteTarget?.action})?`}
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </AppShell>
  );
}
