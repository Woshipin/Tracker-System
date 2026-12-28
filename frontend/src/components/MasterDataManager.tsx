/**
 * 文件说明：系统基础字典通用管理组件（支持 Category、Payment Method、Currency、LHDN Tag、Total Tax 的增删改查、System Default 标记、居中弹窗与红框验证）
 */
'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Eye, Pencil, Plus, RefreshCw, Search, ShieldCheck, Trash2 } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiRequest, withMinDelay } from '@/lib/api';
import { formatLabel } from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { LoadingButton } from '@/components/LoadingButton';
import { Modal } from '@/components/Modal';
import { ConfirmDeleteModal } from '@/components/ConfirmDeleteModal';

export type MasterResourceType =
  | 'categories'
  | 'payment-methods'
  | 'currencies'
  | 'lhdn-tags';

interface MasterDataManagerProps {
  resource: MasterResourceType;
  pageKey: string;
  title: string;
  subtitle: string;
}

export function MasterDataManager({ resource, pageKey, title, subtitle }: MasterDataManagerProps) {
  const { user, canAccessPage } = useAuth();
  const { showSuccess, showError } = useAlert();
  const isAdmin = ['superadmin', 'admin'].includes(String(user?.role || '').toLowerCase());

  // 1. 列表与筛选状态
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'default' | 'custom'>('all');
  const [moduleFilter, setModuleFilter] = useState<'all' | 'expense' | 'income' | 'friend'>('all');

  // 2. 弹窗状态（View / Add-Edit / Delete）
  const [viewItem, setViewItem] = useState<any | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [form, setForm] = useState({
    name: '',
    module: 'expense',
    code: '',
    symbol: '',
    tag_key: '',
    label: '',
    annual_cap_myr: '0',
    is_system_default: false,
  });

  // 3. 从后端读取字典数据
  const loadItems = useCallback(
    async (showToast = false) => {
      if (!canAccessPage(pageKey)) {
        setLoading(false);
        return;
      }
      if (showToast) setRefreshing(true);
      try {
        const qs = new URLSearchParams();
        if (search.trim()) qs.set('search', search.trim());
        if (filterMode !== 'all') qs.set('filter', filterMode);
        if (resource === 'categories' && moduleFilter !== 'all') qs.set('module', moduleFilter);
        const res = await apiRequest<{ items: any[] }>(`/master/${resource}?${qs.toString()}`);
        setItems(res.items || []);
        if (showToast) showSuccess(`${title} Refreshed`, `${title} Records Synced With Database.`);
      } catch (err: any) {
        showError(`Failed To Load ${title}`, err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [canAccessPage, filterMode, moduleFilter, pageKey, resource, search, showError, showSuccess, title]
  );

  useEffect(() => {
    const t = setTimeout(() => {
      loadItems(false);
    }, 200);
    return () => clearTimeout(t);
  }, [loadItems]);

  // 4. 打开新增 / 编辑弹窗
  const openAddModal = () => {
    setEditingId(null);
    setFormErrors({});
    setForm({
      name: '',
      module: moduleFilter !== 'all' ? moduleFilter : 'expense',
      code: '',
      symbol: '',
      tag_key: '',
      label: '',
      annual_cap_myr: '0',
      is_system_default: false,
    });
    setModalOpen(true);
  };

  const openEditModal = (item: any) => {
    setEditingId(item.id);
    setFormErrors({});
    setForm({
      name: item.name ? formatLabel(item.name) : '',
      module: item.module || 'expense',
      code: item.code || '',
      symbol: item.symbol || '',
      tag_key: item.tag_key || '',
      label: item.label || '',
      annual_cap_myr: String(item.annual_cap_myr ?? 0),
      is_system_default: Boolean(item.is_system_default),
    });
    setModalOpen(true);
  };

  // 5. 红框表单校验
  const validateForm = () => {
    const errs: Record<string, string> = {};
    if (resource === 'categories' || resource === 'payment-methods') {
      if (!form.name.trim()) errs.name = `${title} Name Is Required.`;
    } else if (resource === 'currencies') {
      if (!form.code.trim() || form.code.trim().length < 2) errs.code = 'Currency Code (e.g. MYR) Is Required.';
      if (!form.name.trim()) errs.name = 'Currency Name Is Required.';
    } else if (resource === 'lhdn-tags') {
      if (!form.tag_key.trim()) errs.tag_key = 'Tag Key Is Required.';
      if (!form.label.trim()) errs.label = 'Tag Label Is Required.';
      if (Number(form.annual_cap_myr) < 0) errs.annual_cap_myr = 'Annual Cap Must Be 0 Or Positive.';
    }
    setFormErrors(errs);
    return Object.keys(errs).length === 0;
  };

  // 6. 保存提交
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !validateForm()) return;
    setSaving(true);
    try {
      let body: any = {};
      if (resource === 'categories') {
        body = {
          name: form.name.trim().toLowerCase(),
          module: form.module || 'expense',
          is_system_default: form.is_system_default,
        };
      } else if (resource === 'payment-methods') {
        body = { name: form.name.trim().toLowerCase(), is_system_default: form.is_system_default };
      } else if (resource === 'currencies') {
        body = {
          code: form.code.trim().toUpperCase(),
          name: form.name.trim().toLowerCase(),
          symbol: form.symbol.trim() || form.code.trim().toUpperCase(),
          is_system_default: form.is_system_default,
        };
      } else if (resource === 'lhdn-tags') {
        body = {
          tag_key: form.tag_key.trim().toLowerCase(),
          label: form.label.trim(),
          annual_cap_myr: Number(form.annual_cap_myr || 0),
          is_system_default: form.is_system_default,
        };
      }

      if (editingId) {
        const res = await withMinDelay(
          apiRequest(`/master/${resource}/${editingId}`, { method: 'PUT', body }),
          300
        );
        showSuccess(`${title} Updated`, res.message);
      } else {
        const res = await withMinDelay(
          apiRequest(`/master/${resource}`, { method: 'POST', body }),
          300
        );
        showSuccess(`${title} Added`, res.message);
      }
      setModalOpen(false);
      await loadItems(false);
    } catch (err: any) {
      showError('Save Failed', err.message);
    } finally {
      setSaving(false);
    }
  };

  // 7. 删除确认
  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await withMinDelay(
        apiRequest(`/master/${resource}/${deleteTarget.id}`, { method: 'DELETE' }),
        300
      );
      showSuccess(`${title} Deleted`, res.message);
      setDeleteTarget(null);
      await loadItems(false);
    } catch (err: any) {
      showError('Delete Failed', err.message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AppShell title={title} subtitle={subtitle} requiredPageKey={pageKey}>
      <div className="space-y-4">
        {/* 筛选与操作栏 */}
        <div className="ledger-card p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search ${title}...`}
                className="ledger-input pl-8 py-2 text-xs"
              />
            </div>

            {resource === 'categories' && (
              <select
                value={moduleFilter}
                onChange={(e) => setModuleFilter(e.target.value as 'all' | 'expense' | 'income' | 'friend')}
                className="ledger-input w-auto py-2 text-xs"
              >
                <option value="all">Module: All</option>
                <option value="expense">Module: Expense</option>
                <option value="income">Module: Income</option>
                <option value="friend">Module: Friend</option>
              </select>
            )}

            <select
              value={filterMode}
              onChange={(e) => setFilterMode(e.target.value as 'all' | 'default' | 'custom')}
              className="ledger-input w-auto py-2 text-xs"
            >
              <option value="all">Type: All</option>
              <option value="default">System Default Only</option>
              <option value="custom">Custom Only</option>
            </select>

            <button
              type="button"
              onClick={() => {
                setSearch('');
                setFilterMode('all');
                setModuleFilter('all');
              }}
              className="btn-secondary py-2 text-xs"
            >
              Reset
            </button>

            <button
              type="button"
              onClick={() => loadItems(true)}
              disabled={refreshing}
              className="btn-secondary py-2 text-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[#F1F5F9]">
            <button type="button" onClick={openAddModal} className="btn-primary py-2 text-xs">
              <Plus className="w-3.5 h-3.5" />
              <span>Add {title}</span>
            </button>
          </div>
        </div>

        {/* 列表表格 */}
        <div className="ledger-card overflow-hidden">
          {loading ? (
            <div className="p-8 text-center text-sm text-[#64748B]">Loading {title}...</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E5E7EB]">
                  <tr>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">No</th>
                    {resource === 'currencies' && (
                      <>
                        <th className="px-4 py-3 font-semibold whitespace-nowrap">Code</th>
                        <th className="px-4 py-3 font-semibold whitespace-nowrap">Name</th>
                        <th className="px-4 py-3 font-semibold whitespace-nowrap">Symbol</th>
                      </>
                    )}
                    {resource === 'lhdn-tags' && (
                      <>
                        <th className="px-4 py-3 font-semibold whitespace-nowrap">Tag Key</th>
                        <th className="px-4 py-3 font-semibold whitespace-nowrap">Label</th>
                        <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Annual Cap (MYR)</th>
                      </>
                    )}
                    {resource === 'categories' && (
                      <>
                        <th className="px-4 py-3 font-semibold whitespace-nowrap">Name</th>
                        <th className="px-4 py-3 font-semibold whitespace-nowrap">Module</th>
                      </>
                    )}
                    {resource === 'payment-methods' && (
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Name</th>
                    )}
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">Source Type</th>
                    <th className="px-4 py-3 font-semibold text-right whitespace-nowrap sticky-action-th">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {items.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-10 text-center text-[#64748B]">
                        No Records Found.
                      </td>
                    </tr>
                  ) : (
                    items.map((item, idx) => (
                      <tr key={item.id} className="hover:bg-[#F8FAFC]">
                        <td className="px-4 py-3 font-mono font-semibold text-[#64748B] tabular-nums whitespace-nowrap">
                          {idx + 1}
                        </td>

                        {resource === 'currencies' && (
                          <>
                            <td className="px-4 py-3 font-bold text-[#0F172A] whitespace-nowrap">{item.code}</td>
                            <td className="px-4 py-3 text-[#334155] whitespace-nowrap">{formatLabel(item.name)}</td>
                            <td className="px-4 py-3 font-mono text-[#475569] whitespace-nowrap">{item.symbol}</td>
                          </>
                        )}

                        {resource === 'lhdn-tags' && (
                          <>
                            <td className="px-4 py-3 font-mono font-semibold text-[#0F172A] whitespace-nowrap">
                              {item.tag_key}
                            </td>
                            <td className="px-4 py-3 text-[#334155]">{item.label}</td>
                            <td className="px-4 py-3 text-right tabular-nums font-semibold whitespace-nowrap">
                              RM {Number(item.annual_cap_myr || 0).toLocaleString()}
                            </td>
                          </>
                        )}

                        {resource === 'categories' && (
                          <>
                            <td className="px-4 py-3 font-semibold text-[#0F172A] whitespace-nowrap">
                              {formatLabel(item.name)}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#F8FAFC] text-[#334155] border border-[#E2E8F0]">
                                {formatLabel(item.module || 'expense')}
                              </span>
                            </td>
                          </>
                        )}

                        {resource === 'payment-methods' && (
                          <td className="px-4 py-3 font-semibold text-[#0F172A] whitespace-nowrap">
                            {formatLabel(item.name)}
                          </td>
                        )}

                        <td className="px-4 py-3 whitespace-nowrap">
                          {item.is_system_default ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]">
                              <ShieldCheck className="w-3 h-3" />
                              System Default
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#F1F5F9] text-[#475569] border border-[#E2E8F0]">
                              Custom
                            </span>
                          )}
                        </td>

                        <td className="px-4 py-3 text-right whitespace-nowrap sticky-action-td">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setViewItem(item)}
                              className="btn-secondary py-1.5 px-2.5 text-xs"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              className="btn-secondary py-1.5 px-2 text-xs"
                              title="Edit"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(item)}
                              className="btn-secondary py-1.5 px-2 text-xs text-[#DC2626] hover:border-[#FCA5A5] hover:bg-[#FEF2F2]"
                              title="Delete"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* 查看详情居中弹窗 */}
      <Modal
        open={Boolean(viewItem)}
        onClose={() => setViewItem(null)}
        title={`${title} Details`}
        maxWidthClass="max-w-md"
      >
        {viewItem && (
          <div className="space-y-3 text-xs">
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E5E7EB] space-y-2">
              {viewItem.name !== undefined && (
                <div className="flex justify-between gap-2">
                  <span className="text-[#64748B]">Name</span>
                  <span className="font-bold text-[#0F172A]">{formatLabel(viewItem.name)}</span>
                </div>
              )}
              {viewItem.module !== undefined && (
                <div className="flex justify-between gap-2">
                  <span className="text-[#64748B]">Module</span>
                  <span className="font-semibold">{formatLabel(viewItem.module)}</span>
                </div>
              )}
              {viewItem.code !== undefined && (
                <div className="flex justify-between gap-2">
                  <span className="text-[#64748B]">Code / Symbol</span>
                  <span className="font-bold text-[#0F172A]">
                    {viewItem.code} ({viewItem.symbol})
                  </span>
                </div>
              )}
              {viewItem.tag_key !== undefined && (
                <>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#64748B]">Tag Key</span>
                    <span className="font-mono font-bold text-[#0F172A]">{viewItem.tag_key}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#64748B]">Label</span>
                    <span className="font-semibold text-right">{viewItem.label}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#64748B]">Annual Cap (MYR)</span>
                    <span className="font-bold tabular-nums">
                      RM {Number(viewItem.annual_cap_myr || 0).toLocaleString()}
                    </span>
                  </div>
                </>
              )}
              {viewItem.rate_percent !== undefined && (
                <div className="flex justify-between gap-2">
                  <span className="text-[#64748B]">Rate (%)</span>
                  <span className="font-bold tabular-nums">{Number(viewItem.rate_percent || 0).toFixed(2)}%</span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Type</span>
                <span className="font-semibold">
                  {viewItem.is_system_default ? 'System Default' : 'Custom'}
                </span>
              </div>
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={() => setViewItem(null)} className="btn-secondary text-xs py-2">
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* 新增 / 编辑居中弹窗 */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? `Edit ${title}` : `Add ${title}`}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSave} noValidate className="space-y-4 text-xs">
          {(resource === 'categories' || resource === 'payment-methods') && (
            <>
              <div>
                <label className="block font-semibold text-[#334155] mb-1">Name *</label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => {
                    setForm({ ...form, name: e.target.value });
                    setFormErrors((p) => ({ ...p, name: '' }));
                  }}
                  placeholder={`Enter ${title} Name...`}
                  className={`ledger-input ${formErrors.name ? 'ledger-input-error' : ''}`}
                />
                {formErrors.name && <span className="field-error-text">{formErrors.name}</span>}
              </div>
              {resource === 'categories' && (
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Module *</label>
                  <select
                    value={form.module}
                    onChange={(e) => setForm({ ...form, module: e.target.value })}
                    className="ledger-input"
                  >
                    <option value="expense">Expense</option>
                    <option value="income">Income</option>
                    <option value="friend">Friend</option>
                  </select>
                </div>
              )}
            </>
          )}

          {resource === 'currencies' && (
            <>
              <div>
                <label className="block font-semibold text-[#334155] mb-1">Currency Code *</label>
                <input
                  type="text"
                  value={form.code}
                  onChange={(e) => {
                    setForm({ ...form, code: e.target.value.toUpperCase() });
                    setFormErrors((p) => ({ ...p, code: '' }));
                  }}
                  placeholder="e.g. MYR, USD, SGD"
                  className={`ledger-input ${formErrors.code ? 'ledger-input-error' : ''}`}
                />
                {formErrors.code && <span className="field-error-text">{formErrors.code}</span>}
              </div>
              <div>
                <label className="block font-semibold text-[#334155] mb-1">Currency Name *</label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => {
                    setForm({ ...form, name: e.target.value });
                    setFormErrors((p) => ({ ...p, name: '' }));
                  }}
                  placeholder="e.g. Malaysian Ringgit"
                  className={`ledger-input ${formErrors.name ? 'ledger-input-error' : ''}`}
                />
                {formErrors.name && <span className="field-error-text">{formErrors.name}</span>}
              </div>
              <div>
                <label className="block font-semibold text-[#334155] mb-1">Symbol</label>
                <input
                  type="text"
                  value={form.symbol}
                  onChange={(e) => setForm({ ...form, symbol: e.target.value })}
                  placeholder="e.g. RM, $"
                  className="ledger-input"
                />
              </div>
            </>
          )}

          {resource === 'lhdn-tags' && (
            <>
              <div>
                <label className="block font-semibold text-[#334155] mb-1">Tag Key *</label>
                <input
                  type="text"
                  value={form.tag_key}
                  onChange={(e) => {
                    setForm({ ...form, tag_key: e.target.value });
                    setFormErrors((p) => ({ ...p, tag_key: '' }));
                  }}
                  placeholder="e.g. lifestyle"
                  className={`ledger-input ${formErrors.tag_key ? 'ledger-input-error' : ''}`}
                />
                {formErrors.tag_key && <span className="field-error-text">{formErrors.tag_key}</span>}
              </div>
              <div>
                <label className="block font-semibold text-[#334155] mb-1">Label *</label>
                <input
                  type="text"
                  value={form.label}
                  onChange={(e) => {
                    setForm({ ...form, label: e.target.value });
                    setFormErrors((p) => ({ ...p, label: '' }));
                  }}
                  placeholder="e.g. Lifestyle (Books, Devices, Internet)"
                  className={`ledger-input ${formErrors.label ? 'ledger-input-error' : ''}`}
                />
                {formErrors.label && <span className="field-error-text">{formErrors.label}</span>}
              </div>
              <div>
                <label className="block font-semibold text-[#334155] mb-1">Annual Cap (MYR)</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.annual_cap_myr}
                  onChange={(e) => {
                    setForm({ ...form, annual_cap_myr: e.target.value });
                    setFormErrors((p) => ({ ...p, annual_cap_myr: '' }));
                  }}
                  className={`ledger-input tabular-nums ${formErrors.annual_cap_myr ? 'ledger-input-error' : ''}`}
                />
                {formErrors.annual_cap_myr && <span className="field-error-text">{formErrors.annual_cap_myr}</span>}
              </div>
            </>
          )}

          {isAdmin && !editingId && (
            <label className="flex items-center gap-2 text-xs text-[#334155] cursor-pointer">
              <input
                type="checkbox"
                checked={form.is_system_default}
                onChange={(e) => setForm({ ...form, is_system_default: e.target.checked })}
                className="w-4 h-4 accent-[#111827]"
              />
              <span>Mark as System Default (Visible to all users)</span>
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary text-xs py-2">
              Cancel
            </button>
            <LoadingButton type="submit" loading={saving} loadingText="Saving..." className="text-xs py-2">
              {editingId ? 'Update' : 'Save'}
            </LoadingButton>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title={`Delete ${title}`}
        message={`Permanently delete "${formatLabel(
          deleteTarget?.name || deleteTarget?.code || deleteTarget?.tag_key || ''
        )}"?`}
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </AppShell>
  );
}
