/**
 * 文件说明：角色与页面权限矩阵设置页面（新增 Refresh 按钮，修改后实时写入数据库与审计日志）
 */
'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiRequest } from '@/lib/api';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';

export default function AdminRolesPage() {
  const { user, refreshUser } = useAuth();
  const { showSuccess, showError } = useAlert();

  const [matrix, setMatrix] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatingKey, setUpdatingKey] = useState<string | null>(null);

  const isSuperAdmin = user?.role === 'superadmin';

  // 1. 从数据库加载角色权限矩阵
  const loadMatrix = useCallback(
    async (showToast = false) => {
      if (showToast) setRefreshing(true);
      try {
        const res = await apiRequest('/roles/matrix');
        setMatrix(res);
        if (showToast) showSuccess('Role Matrix Refreshed', 'Permissions Synced With Database.');
      } catch (err: any) {
        if (err.status !== 403) showError('Failed To Load Role Matrix', err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [showError, showSuccess]
  );

  useEffect(() => {
    loadMatrix(false);
  }, [loadMatrix]);

  // 2. 切换角色访问权限
  const handleToggle = async (roleKey: string, pageKey: string, currentVal: boolean) => {
    if (!isSuperAdmin || updatingKey) return;
    const cellKey = `${roleKey}:${pageKey}`;
    setUpdatingKey(cellKey);
    try {
      const res = await apiRequest('/roles/matrix', {
        method: 'PUT',
        body: { roleKey, pageKey, canAccess: !currentVal },
      });
      setMatrix({ roles: res.roles, pages: res.pages });
      showSuccess('Access Permission Updated', res.message);
      await refreshUser();
    } catch (err: any) {
      showError('Permission Update Failed', err.message);
    } finally {
      setUpdatingKey(null);
    }
  };

  return (
    <AppShell
      title="Role & Access Settings"
      subtitle="Dynamically Control Which Pages Each Role Can View In The Unified Sidebar"
      requiredPageKey="admin_roles"
    >
      <div className="ledger-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-base text-[#0F172A]">
              Role &amp; Page Visibility Matrix
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              {isSuperAdmin
                ? 'Check Or Uncheck Any Cell To Immediately Grant Or Restrict Sidebar Access For That Role.'
                : 'Read-Only View. Sign In As Super Admin To Modify Role Permissions.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => loadMatrix(true)}
            disabled={refreshing}
            className="btn-secondary py-2 px-3 text-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {loading || !matrix ? (
          <div className="p-8 text-center text-sm text-[#64748B]">Loading Access Matrix...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E5E7EB]">
                <tr>
                  <th className="px-4 py-3.5 font-semibold whitespace-nowrap">No</th>
                  <th className="px-5 py-3.5 font-semibold whitespace-nowrap">System / Admin Page</th>
                  {matrix.roles.map((r: any) => (
                    <th key={r.key} className="px-4 py-3.5 font-semibold text-center whitespace-nowrap">
                      {r.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {matrix.pages.map((p: any, idx: number) => (
                  <tr key={p.pageKey} className="hover:bg-[#F8FAFC]">
                    <td className="px-4 py-3.5 font-mono font-semibold text-[#64748B] tabular-nums whitespace-nowrap">
                      {idx + 1}
                    </td>
                    <td className="px-5 py-3.5 font-semibold text-[#0F172A] whitespace-nowrap">
                      {p.pageLabel}
                      {p.isAdminPage && (
                        <span className="ml-2 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#111827] text-white">
                          Admin
                        </span>
                      )}
                    </td>
                    {matrix.roles.map((r: any) => {
                      const checked = Boolean(p.permissions[r.key]);
                      const busy = updatingKey === `${r.key}:${p.pageKey}`;
                      return (
                        <td key={r.key} className="px-4 py-3.5 text-center">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={!isSuperAdmin || busy}
                            onChange={() => handleToggle(r.key, p.pageKey, checked)}
                            className="w-4 h-4 accent-[#111827] cursor-pointer disabled:cursor-not-allowed"
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}
