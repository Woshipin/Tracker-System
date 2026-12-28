/**
 * 文件说明：好友记录管理页面（新增页面：完整 Add、Edit、View、Delete，记录每次 Add/Edit 的 Record Date 与 Record Time）
 */
'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Eye, Pencil, Plus, Trash2, UserPlus } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiRequest, withMinDelay } from '@/lib/api';
import { formatDate, formatLabel, formatTime } from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { FilterBar } from '@/components/FilterBar';
import { PaginationBar } from '@/components/Pagination';
import { LoadingButton } from '@/components/LoadingButton';
import { ConfirmDeleteModal } from '@/components/ConfirmDeleteModal';
import { Modal } from '@/components/Modal';

interface FriendCategoryOption {
  id: string;
  name: string;
  is_system_default: boolean;
}
const FRIEND_STATUSES = ['all', 'active', 'inactive', 'pending'];
const PHONE_COUNTRY_CODES = [
  { code: '+60', label: '🇲🇾 +60' },
  { code: '+65', label: '🇸🇬 +65' },
  { code: '+86', label: '🇨🇳 +86' },
  { code: '+62', label: '🇮🇩 +62' },
  { code: '+66', label: '🇹🇭 +66' },
  { code: '+1', label: '🇺🇸 +1' },
  { code: '+44', label: '🇬🇧 +44' },
  { code: '+61', label: '🇦🇺 +61' },
  { code: '+81', label: '🇯🇵 +81' },
  { code: '+82', label: '🇰🇷 +82' },
];

function splitPhoneValue(rawPhone = ''): { code: string; local: string } {
  const clean = String(rawPhone || '').trim();
  if (!clean) return { code: '+60', local: '' };
  const matched = PHONE_COUNTRY_CODES.find((c) => clean.startsWith(c.code));
  if (matched) {
    return { code: matched.code, local: clean.slice(matched.code.length).trim() };
  }
  return { code: '+60', local: clean };
}

interface FriendRecord {
  id: string;
  friend_name: string;
  category: string;
  status: string;
  email: string;
  phone: string;
  notes: string;
  record_date: string;
  record_time: string;
}

export default function FriendRecordsPage() {
  const { canAccessPage, refreshNotificationCount } = useAuth();
  const { showSuccess, showError } = useAlert();

  // 1. 列表、筛选与服务端分页状态
  const [friends, setFriends] = useState<FriendRecord[]>([]);
  const [dbFriendCategories, setDbFriendCategories] = useState<FriendCategoryOption[]>([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 25, total_pages: 1 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [month, setMonth] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);

  // 2. View / Add / Edit / Delete 弹窗状态
  const [viewItem, setViewItem] = useState<FriendRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FriendRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [form, setForm] = useState({
    friend_name: '',
    category: 'friend',
    status: 'active',
    email: '',
    phoneCode: '+60',
    phoneLocal: '',
    notes: '',
  });

  useEffect(() => {
    apiRequest<{ items: FriendCategoryOption[] }>('/master/categories?module=friend')
      .then((res) => setDbFriendCategories(res.items || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  // 3. 分页查询后端好友记录
  const loadFriends = useCallback(
    async (showToast = false) => {
      if (!canAccessPage('friends')) {
        setLoading(false);
        return;
      }
      if (showToast) setRefreshing(true);
      try {
        const qs = new URLSearchParams();
        qs.set('page', String(page));
        qs.set('limit', '25');
        if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
        if (categoryFilter !== 'all') qs.set('category', categoryFilter);
        if (statusFilter !== 'all') qs.set('status', statusFilter);
        if (month) qs.set('month', month);
        if (startDate) qs.set('startDate', startDate);
        if (endDate) qs.set('endDate', endDate);

        const res = await apiRequest<{ friends: FriendRecord[]; pagination: any }>(
          `/friends?${qs.toString()}`
        );
        setFriends(res.friends || []);
        if (res.pagination) setPagination(res.pagination);
        if (showToast) showSuccess('Friend Records Refreshed', 'Friend Directory Synced With Database.');
      } catch (err: any) {
        showError('Failed To Load Friend Records', err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [canAccessPage, page, debouncedSearch, categoryFilter, statusFilter, month, startDate, endDate, showError, showSuccess]
  );

  useEffect(() => {
    loadFriends(false);
  }, [loadFriends]);

  // 3b. 监听 AI 助手 Function Calling 更新好友记录事件并自动刷新
  useEffect(() => {
    const onAiUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail?.modules || detail.modules.includes('friends')) {
        loadFriends(false);
      }
    };
    window.addEventListener('tracker:ledger-updated', onAiUpdated);
    return () => window.removeEventListener('tracker:ledger-updated', onAiUpdated);
  }, [loadFriends]);

  // 4. 打开新增 / 编辑弹窗
  const openAdd = () => {
    setEditingId(null);
    setErrors({});
    setForm({
      friend_name: '',
      category: dbFriendCategories[0]?.name || 'friend',
      status: 'active',
      email: '',
      phoneCode: '+60',
      phoneLocal: '',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEdit = (f: FriendRecord) => {
    setEditingId(f.id);
    setErrors({});
    const parsedPhone = splitPhoneValue(f.phone);
    setForm({
      friend_name: formatLabel(f.friend_name),
      category: f.category,
      status: f.status,
      email: f.email || '',
      phoneCode: parsedPhone.code,
      phoneLocal: parsedPhone.local,
      notes: f.notes || '',
    });
    setModalOpen(true);
  };

  // 5. 红框表单验证（所有字段均允许为空；若填写了 Email 则校验格式）
  const validate = () => {
    const next: Record<string, string> = {};
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      next.email = 'Please Enter A Valid Email.';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  // 6. 保存新增或编辑（后端自动更新最新 Record Date 与 Record Time）
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !validate()) return;
    setSaving(true);
    try {
      const combinedPhone = form.phoneLocal.trim()
        ? `${form.phoneCode} ${form.phoneLocal.trim()}`
        : '';
      const payload = {
        friend_name: form.friend_name.trim().toLowerCase(),
        category: (form.category || 'friend').toLowerCase(),
        status: (form.status || 'active').toLowerCase(),
        email: form.email.trim().toLowerCase(),
        phone: combinedPhone,
        notes: form.notes.trim(),
      };
      if (editingId) {
        const res = await withMinDelay(apiRequest(`/friends/${editingId}`, { method: 'PUT', body: payload }), 300);
        showSuccess('Friend Record Updated', res.message);
      } else {
        const res = await withMinDelay(apiRequest('/friends', { method: 'POST', body: payload }), 300);
        showSuccess('Friend Record Added', res.message);
      }
      setModalOpen(false);
      await loadFriends(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Save Failed', err.message);
    } finally {
      setSaving(false);
    }
  };

  // 7. 删除好友记录
  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await withMinDelay(apiRequest(`/friends/${deleteTarget.id}`, { method: 'DELETE' }), 300);
      showSuccess('Friend Record Deleted', res.message);
      setDeleteTarget(null);
      await loadFriends(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Delete Failed', err.message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AppShell
      title="Friend Records"
      subtitle="Manage Your Friend Directory With Automatic Add & Edit Date/Time Tracking"
      requiredPageKey="friends"
    >
      <div className="space-y-4">
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search Friend Name, Email, Or Phone..."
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
          status={statusFilter}
          onStatusChange={(v) => {
            setStatusFilter(v);
            setPage(1);
          }}
          statusLabel="Status"
          statusOptions={FRIEND_STATUSES.map((s) => ({ value: s, label: s === 'all' ? 'All' : formatLabel(s) }))}
          extraFilterSlot={
            <select
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
              className="ledger-input w-full sm:w-auto min-w-[145px] py-2 text-xs"
            >
              <option value="all">Category: All</option>
              {dbFriendCategories.map((c) => (
                <option key={c.id} value={c.name}>
                  Category: {formatLabel(c.name)}
                </option>
              ))}
            </select>
          }
          onReset={() => {
            setSearch('');
            setCategoryFilter('all');
            setStatusFilter('all');
            setMonth('');
            setStartDate('');
            setEndDate('');
            setPage(1);
          }}
          onRefresh={() => loadFriends(true)}
          refreshing={refreshing}
          bottomLeftSlot={
            <button type="button" onClick={openAdd} className="btn-primary py-2 text-xs">
              <Plus className="w-3.5 h-3.5" />
              <span>Add Friend Record</span>
            </button>
          }
        />

        {/* 好友记录表格（Friend Name, Category, Status, Record Date, Record Time, Actions） */}
        <div className="ledger-card overflow-hidden">
          {loading ? (
            <div className="p-8 text-center text-sm text-[#64748B]">Loading Friend Records...</div>
          ) : friends.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <UserPlus className="w-6 h-6 text-[#111827] mx-auto" />
              <p className="text-xs text-[#64748B]">No Friend Records Found.</p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E5E7EB]">
                    <tr>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">No</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Friend Name</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Category</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Status</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Record Date</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Record Time</th>
                      <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {friends.map((f, idx) => (
                      <tr key={f.id} className="hover:bg-[#F8FAFC]">
                        <td className="px-4 py-3 font-mono font-semibold text-[#64748B] tabular-nums whitespace-nowrap">
                          {(pagination.page - 1) * pagination.limit + idx + 1}
                        </td>
                        <td className="px-4 py-3 font-semibold text-sm text-[#0F172A] break-words">
                          {formatLabel(f.friend_name)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="px-2.5 py-0.5 rounded-full font-semibold bg-white border border-[#E2E8F0] text-[#334155]">
                            {formatLabel(f.category)}
                          </span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className="px-2.5 py-0.5 rounded-full font-semibold"
                            style={
                              f.status === 'active'
                                ? { background: '#ECFDF5', color: '#065F46' }
                                : f.status === 'pending'
                                ? { background: '#FEF3C7', color: '#B45309' }
                                : { background: '#F1F5F9', color: '#475569' }
                            }
                          >
                            {formatLabel(f.status)}
                          </span>
                        </td>
                        <td className="px-4 py-3 tabular-nums text-[#475569] whitespace-nowrap">
                          {formatDate(f.record_date)}
                        </td>
                        <td className="px-4 py-3 tabular-nums text-[#64748B] whitespace-nowrap">
                          {formatTime(f.record_time)}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setViewItem(f)}
                              className="btn-secondary py-1.5 px-2.5 text-xs"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openEdit(f)}
                              className="btn-secondary py-1.5 px-2 text-xs"
                              title="Edit Friend"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(f)}
                              className="btn-secondary py-1.5 px-2 text-xs text-[#DC2626] hover:border-[#FCA5A5] hover:bg-[#FEF2F2]"
                              title="Delete Friend"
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
              <PaginationBar
                page={pagination.page}
                totalPages={pagination.total_pages}
                totalItems={pagination.total}
                pageSize={pagination.limit}
                onPageChange={setPage}
              />
            </>
          )}
        </div>
      </div>

      {/* 查看好友详情居中弹窗 */}
      <Modal
        open={Boolean(viewItem)}
        onClose={() => setViewItem(null)}
        title="Friend Record Details"
        maxWidthClass="max-w-md"
      >
        {viewItem && (
          <div className="space-y-2.5 text-xs">
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Friend Name</span>
              <span className="font-bold text-[#0F172A]">{formatLabel(viewItem.friend_name)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Category</span>
              <span>{formatLabel(viewItem.category)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Status</span>
              <span className="font-semibold">{formatLabel(viewItem.status)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Record Date</span>
              <span className="tabular-nums">{formatDate(viewItem.record_date)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B]">Record Time</span>
              <span className="tabular-nums">{formatTime(viewItem.record_time)}</span>
            </div>
            {viewItem.email && (
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Email</span>
                <span className="break-all">{viewItem.email}</span>
              </div>
            )}
            {viewItem.phone && (
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Phone</span>
                <span>{viewItem.phone}</span>
              </div>
            )}
            {viewItem.notes && (
              <div className="pt-2 border-t border-[#E5E7EB]">
                <span className="text-[#64748B] block mb-1">Notes</span>
                <p className="text-[#0F172A] break-words">{viewItem.notes}</p>
              </div>
            )}
            <div className="flex justify-end pt-2">
              <button type="button" onClick={() => setViewItem(null)} className="btn-secondary text-xs py-2">
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* 新增 / 编辑好友居中弹窗 */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Edit Friend Record' : 'Add Friend Record'}
        subtitle="Record Date & Record Time Update Automatically On Save"
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSave} noValidate className="space-y-3.5 text-xs">
          <div>
            <label className="block font-semibold text-[#334155] mb-1">Friend Name (Optional)</label>
            <input
              type="text"
              value={form.friend_name}
              onChange={(e) => {
                setForm({ ...form, friend_name: e.target.value });
                setErrors((p) => ({ ...p, friend_name: '' }));
              }}
              placeholder="e.g. Alex Tan"
              className={`ledger-input ${errors.friend_name ? 'ledger-input-error' : ''}`}
            />
            {errors.friend_name && <span className="field-error-text">{errors.friend_name}</span>}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Category *</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="ledger-input"
              >
                {dbFriendCategories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {formatLabel(c.name)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Status *</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
                className="ledger-input"
              >
                {FRIEND_STATUSES.filter((s) => s !== 'all').map((s) => (
                  <option key={s} value={s}>
                    {formatLabel(s)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Email (Optional)</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => {
                  setForm({ ...form, email: e.target.value });
                  setErrors((p) => ({ ...p, email: '' }));
                }}
                placeholder="friend@example.com"
                className={`ledger-input ${errors.email ? 'ledger-input-error' : ''}`}
              />
              {errors.email && <span className="field-error-text">{errors.email}</span>}
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Phone Number (Optional)</label>
              <div className="flex items-center gap-1.5">
                <select
                  value={form.phoneCode}
                  onChange={(e) => setForm({ ...form, phoneCode: e.target.value })}
                  className="ledger-input w-[108px] shrink-0 py-2 text-xs"
                >
                  {PHONE_COUNTRY_CODES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <input
                  type="tel"
                  inputMode="numeric"
                  value={form.phoneLocal}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      phoneLocal: e.target.value.replace(/[^\d\s-]/g, '').slice(0, 16),
                    })
                  }
                  placeholder="12-345 6789"
                  className="ledger-input flex-1"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-[#334155] mb-1">Notes</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="ledger-input"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary text-xs py-2">
              Cancel
            </button>
            <LoadingButton
              type="submit"
              loading={saving}
              loadingText={editingId ? 'Updating...' : 'Saving...'}
              className="text-xs py-2"
            >
              {editingId ? 'Update Friend Record' : 'Save Friend Record'}
            </LoadingButton>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Friend Record"
        message={`Permanently delete friend record "${formatLabel(deleteTarget?.friend_name)}"?`}
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </AppShell>
  );
}
