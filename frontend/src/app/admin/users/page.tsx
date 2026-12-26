/**
 * 文件说明：用户管理后台页面（完整 Add、Edit、View、Delete，表格列 Name、Email、Role、Active Plan、AI Used (Mo)、Status，服务端百万级分页）
 */
'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Eye, Pencil, Plus, Trash2 } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiRequest, withMinDelay } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { FilterBar } from '@/components/FilterBar';
import { PaginationBar } from '@/components/Pagination';
import { LoadingButton } from '@/components/LoadingButton';
import { PasswordInput } from '@/components/PasswordInput';
import { ConfirmDeleteModal } from '@/components/ConfirmDeleteModal';
import { Modal } from '@/components/Modal';

export default function AdminUsersPage() {
  const { user, canAccessPage, refreshNotificationCount } = useAuth();
  const { showSuccess, showError } = useAlert();
  const isSuperAdmin = user?.role === 'superadmin';

  // 1. 分页与筛选状态
  const [usersList, setUsersList] = useState<any[]>([]);
  const [plansList, setPlansList] = useState<any[]>([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 25, totalPages: 1 });
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // 2. View / Add / Edit / Delete 弹窗状态
  const [viewUser, setViewUser] = useState<any | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<any | null>(null);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [form, setForm] = useState({
    fullName: '',
    username: '',
    email: '',
    password: '',
    role: 'normal_user',
    assignedPlanId: '',
    status: 'Active',
    phone: '',
  });
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  // 3. 分页加载用户列表
  const loadUsers = useCallback(
    async (showToast = false) => {
      if (!canAccessPage('admin_users')) {
        setLoading(false);
        return;
      }
      if (showToast) setRefreshing(true);
      try {
        const qs = new URLSearchParams();
        qs.set('page', String(page));
        qs.set('limit', '25');
        if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
        if (roleFilter !== 'All') qs.set('role', roleFilter);
        if (statusFilter !== 'All') qs.set('status', statusFilter);

        const [res, plansRes] = await Promise.all([
          apiRequest(`/users?${qs.toString()}`),
          apiRequest('/plans').catch(() => ({ plans: [] })),
        ]);
        setUsersList(res.users || []);
        if (Array.isArray(plansRes.plans)) setPlansList(plansRes.plans);
        if (res.pagination) setPagination(res.pagination);
        if (showToast) showSuccess('Users Refreshed', 'User Directory Synced With Database.');
      } catch (err: any) {
        if (err.status !== 403) showError('Failed To Load Users', err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [canAccessPage, page, debouncedSearch, roleFilter, statusFilter, showError, showSuccess]
  );

  useEffect(() => {
    loadUsers(false);
  }, [loadUsers]);

  // 4. 打开新增 / 编辑弹窗
  const openAdd = () => {
    setEditingUser(null);
    setFormErrors({});
    setForm({
      fullName: '',
      username: '',
      email: '',
      password: '',
      role: 'normal_user',
      assignedPlanId: '',
      status: 'Active',
      phone: '',
    });
    setModalOpen(true);
  };

  const openEdit = (u: any) => {
    setEditingUser(u);
    setFormErrors({});
    setForm({
      fullName: u.fullName,
      username: u.username,
      email: u.email,
      password: '',
      role: u.role,
      assignedPlanId: u.activePlanId || '',
      status: u.status,
      phone: u.phone || '',
    });
    setModalOpen(true);
  };

  // 5. 红框表单验证
  const validate = () => {
    const next: Record<string, string> = {};
    if (!form.fullName.trim()) next.fullName = 'Name Is Required.';
    if (!form.email.trim()) next.email = 'Email Is Required.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      next.email = 'Please Enter A Valid Email.';
    }
    if (!editingUser) {
      if (!form.password || form.password.length < 8) {
        next.password = 'Password Must Be At Least 8 Characters.';
      }
    }
    setFormErrors(next);
    return Object.keys(next).length === 0;
  };

  // 6. 保存新增或更新用户
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !validate()) return;
    setSaving(true);
    try {
      if (editingUser) {
        const res = await withMinDelay(
          apiRequest(`/users/${editingUser.id}`, {
            method: 'PATCH',
            body: {
              fullName: form.fullName.trim(),
              email: form.email.trim(),
              role: form.role,
              status: form.status,
              phone: form.phone.trim(),
              ...(form.assignedPlanId ? { assignedPlanId: form.assignedPlanId } : {}),
            },
          }),
          300
        );
        showSuccess('User Updated', res.message);
      } else {
        const res = await withMinDelay(
          apiRequest('/users', {
            method: 'POST',
            body: {
              fullName: form.fullName.trim(),
              username: form.username.trim(),
              email: form.email.trim(),
              password: form.password,
              role: form.role,
              status: form.status,
              phone: form.phone.trim(),
              ...(form.assignedPlanId ? { assignedPlanId: form.assignedPlanId } : {}),
            },
          }),
          300
        );
        showSuccess('User Created', res.message);
      }
      setModalOpen(false);
      await loadUsers(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Save Failed', err.message);
    } finally {
      setSaving(false);
    }
  };

  // 7. 删除用户
  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await withMinDelay(apiRequest(`/users/${deleteTarget.id}`, { method: 'DELETE' }), 300);
      showSuccess('User Deleted', res.message);
      setDeleteTarget(null);
      await loadUsers(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Delete Failed', err.message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AppShell
      title="User Management"
      subtitle="Full User CRUD Directory (Add, View, Edit, Delete) With Role & Active Plan Tracking"
      requiredPageKey="admin_users"
    >
      <div className="space-y-4">
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search Name, @username, Or Email..."
          status={statusFilter}
          onStatusChange={(v) => {
            setStatusFilter(v);
            setPage(1);
          }}
          statusOptions={[
            { value: 'All', label: 'All' },
            { value: 'Active', label: 'Active' },
            { value: 'Suspended', label: 'Suspended' },
          ]}
          extraFilterSlot={
            <select
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value);
                setPage(1);
              }}
              className="ledger-input w-full sm:w-auto min-w-[145px] py-2 text-xs"
            >
              <option value="All">Role: All</option>
              <option value="superadmin">Super Admin</option>
              <option value="admin">Admin</option>
              <option value="luxury_user">Luxury User</option>
              <option value="premium_user">Premium User</option>
              <option value="normal_user">Normal User</option>
            </select>
          }
          onReset={() => {
            setSearch('');
            setRoleFilter('All');
            setStatusFilter('All');
            setPage(1);
          }}
          onRefresh={() => loadUsers(true)}
          refreshing={refreshing}
          bottomLeftSlot={
            <button type="button" onClick={openAdd} className="btn-primary py-2 text-xs">
              <Plus className="w-3.5 h-3.5" />
              <span>Add User</span>
            </button>
          }
        />

        {/* 用户表格（列：Name, Email, Role, Active Plan, AI Used (Mo), Status, Actions） */}
        <div className="ledger-card overflow-hidden">
          {loading ? (
            <div className="p-8 text-center text-sm text-[#64748B]">Loading Users...</div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E5E7EB]">
                    <tr>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">No</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Name</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Email</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Role</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Active Plan</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">AI Used (Mo)</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Status</th>
                      <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {usersList.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-5 py-10 text-center text-[#64748B]">
                          No User Accounts Found.
                        </td>
                      </tr>
                    ) : (
                      usersList.map((u, idx) => (
                        <tr key={u.id} className="hover:bg-[#F8FAFC]">
                          <td className="px-4 py-3 font-mono font-semibold text-[#64748B] tabular-nums whitespace-nowrap">
                            {(pagination.page - 1) * pagination.limit + idx + 1}
                          </td>
                          <td className="px-4 py-3 font-semibold text-[#0F172A] whitespace-nowrap">
                            {u.fullName}
                          </td>
                          <td className="px-4 py-3 text-[#475569] whitespace-nowrap">{u.email}</td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span className="px-2.5 py-0.5 rounded-full font-semibold bg-[#F1F5F9] text-[#334155]">
                              {u.roleLabel}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-semibold text-[#0F172A] whitespace-nowrap">
                            {u.activePlanName}
                          </td>
                          <td className="px-4 py-3 tabular-nums font-semibold whitespace-nowrap">
                            {u.aiUsedThisMonth}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span
                              className="px-2.5 py-0.5 rounded-full font-semibold"
                              style={
                                u.status === 'Active'
                                  ? { background: '#ECFDF5', color: '#065F46' }
                                  : { background: '#FEF2F2', color: '#991B1B' }
                              }
                            >
                              {u.status}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setViewUser(u)}
                                className="btn-secondary py-1.5 px-2.5 text-xs"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>View</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEdit(u)}
                                disabled={!isSuperAdmin && u.role === 'superadmin'}
                                className="btn-secondary py-1.5 px-2 text-xs"
                                title="Edit User"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              {isSuperAdmin && u.id !== user?.id && (
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(u)}
                                  className="btn-secondary py-1.5 px-2 text-xs text-[#DC2626] hover:border-[#FCA5A5] hover:bg-[#FEF2F2]"
                                  title="Delete User"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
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

      {/* 查看用户详情居中弹窗 */}
      <Modal
        open={Boolean(viewUser)}
        onClose={() => setViewUser(null)}
        title="User Profile Details"
        maxWidthClass="max-w-md"
      >
        {viewUser && (
          <div className="space-y-2.5 text-xs">
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">UUID</span>
              <span className="font-mono text-[11px] break-all text-right">{viewUser.id}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Name</span>
              <span className="font-bold">{viewUser.fullName}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Email</span>
              <span className="break-all">{viewUser.email}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Role</span>
              <span className="font-semibold">{viewUser.roleLabel}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Active Plan</span>
              <span className="font-semibold">{viewUser.activePlanName}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">AI Used (Mo)</span>
              <span className="font-semibold tabular-nums">{viewUser.aiUsedThisMonth}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Status</span>
              <span className="font-semibold">{viewUser.status}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Joined</span>
              <span className="tabular-nums">{formatDateTime(viewUser.createdAt)}</span>
            </div>
            <div className="flex justify-end pt-2">
              <button type="button" onClick={() => setViewUser(null)} className="btn-secondary text-xs py-2">
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* 新增 / 编辑用户居中弹窗 */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingUser ? 'Edit User Account' : 'Add New User Account'}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSave} noValidate className="space-y-3.5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Name *</label>
              <input
                type="text"
                value={form.fullName}
                onChange={(e) => {
                  setForm({ ...form, fullName: e.target.value });
                  setFormErrors((p) => ({ ...p, fullName: '' }));
                }}
                placeholder="Full Name"
                className={`ledger-input ${formErrors.fullName ? 'ledger-input-error' : ''}`}
              />
              {formErrors.fullName && <span className="field-error-text">{formErrors.fullName}</span>}
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Email *</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => {
                  setForm({ ...form, email: e.target.value });
                  setFormErrors((p) => ({ ...p, email: '' }));
                }}
                placeholder="user@trackersystem.app"
                className={`ledger-input ${formErrors.email ? 'ledger-input-error' : ''}`}
              />
              {formErrors.email && <span className="field-error-text">{formErrors.email}</span>}
            </div>

            {!editingUser && (
              <>
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Username (Optional)</label>
                  <input
                    type="text"
                    value={form.username}
                    onChange={(e) => setForm({ ...form, username: e.target.value })}
                    placeholder="Auto-generated if empty"
                    className="ledger-input font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Password *</label>
                  <PasswordInput
                    value={form.password}
                    onChange={(e) => {
                      setForm({ ...form, password: e.target.value });
                      setFormErrors((p) => ({ ...p, password: '' }));
                    }}
                    placeholder="Min 8 Characters"
                    error={Boolean(formErrors.password)}
                  />
                  {formErrors.password && <span className="field-error-text">{formErrors.password}</span>}
                </div>
              </>
            )}

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Role</label>
              <select
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
                className="ledger-input"
              >
                {isSuperAdmin && <option value="superadmin">Super Admin</option>}
                <option value="admin">Admin</option>
                <option value="luxury_user">Luxury User</option>
                <option value="premium_user">Premium User</option>
                <option value="normal_user">Normal User</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Status</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
                className="ledger-input"
              >
                <option value="Active">Active</option>
                <option value="Suspended">Suspended</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block font-semibold text-[#334155] mb-1">Assigned Plan (Optional)</label>
              <select
                value={form.assignedPlanId}
                onChange={(e) => setForm({ ...form, assignedPlanId: e.target.value })}
                className="ledger-input"
              >
                <option value="">Keep Current / Default For Role</option>
                {plansList.map((pl) => (
                  <option key={pl.id} value={pl.id}>
                    {pl.name} ({pl.isUnlimitedAi ? 'Unlimited AI' : `${pl.aiMonthlyLimit} AI/mo`} · {pl.allowedPagesCount}/{pl.totalWorkspacePages} Pages)
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary text-xs py-2">
              Cancel
            </button>
            <LoadingButton
              type="submit"
              loading={saving}
              loadingText={editingUser ? 'Updating...' : 'Creating...'}
              className="text-xs py-2"
            >
              {editingUser ? 'Update User' : 'Create User'}
            </LoadingButton>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete User Account"
        message={`Permanently delete user "${deleteTarget?.fullName}" (${deleteTarget?.email})?`}
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </AppShell>
  );
}
