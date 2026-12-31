/**
 * 文件说明：我的支付卡管理页面（完整支持 Add、Edit、View、Delete、实时卡片预览、Refresh 刷新按钮与红框表单校验）
 */
'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CreditCard, Eye, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiRequest, withMinDelay } from '@/lib/api';
import { formatDateTime, getCurrentMonthDateRange } from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { RealisticCreditCard } from '@/components/RealisticCreditCard';
import { FilterBar } from '@/components/FilterBar';
import { ConfirmDeleteModal } from '@/components/ConfirmDeleteModal';
import { Modal } from '@/components/Modal';
import { LoadingButton } from '@/components/LoadingButton';
import { PasswordInput } from '@/components/PasswordInput';

import {
  detectCardBrand,
  formatCardNumberInput,
  formatCvvInput,
  formatExpiryInput,
  isExpiryValidAndNotExpired,
  isValidCardFormat,
} from '@/lib/cardValidation';

export default function MyPaymentCardsPage() {
  const { canAccessPage, refreshNotificationCount } = useAuth();
  const { showSuccess, showError } = useAlert();

  // 2. 列表与筛选状态
  const [cards, setCards] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [brandFilter, setBrandFilter] = useState('All');
  const [autoRenewFilter, setAutoRenewFilter] = useState('All');
  const [month, setMonth] = useState('');
  const [startDate, setStartDate] = useState(() => getCurrentMonthDateRange().from);
  const [endDate, setEndDate] = useState(() => getCurrentMonthDateRange().to);

  // 3. 弹窗状态（Add / Edit / View / Delete）
  const [formOpen, setFormOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<any | null>(null);
  const [viewCard, setViewCard] = useState<any | null>(null);
  const [deleteCard, setDeleteCard] = useState<any | null>(null);

  const [cardholderName, setCardholderName] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [cvv, setCvv] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [autoRenewConsent, setAutoRenewConsent] = useState(true);
  const [showCardBack, setShowCardBack] = useState(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  // 4. 从 PostgreSQL 查询当前用户的支付卡
  const loadCards = useCallback(
    async (showToast = false) => {
      if (!canAccessPage('payment_cards')) {
        setLoading(false);
        return;
      }
      if (showToast) setRefreshing(true);
      try {
        const qs = new URLSearchParams();
        if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
        if (brandFilter !== 'All') qs.set('brand', brandFilter);
        if (autoRenewFilter !== 'All') qs.set('autoRenew', autoRenewFilter);
        if (month) qs.set('month', month);
        if (startDate) qs.set('startDate', startDate);
        if (endDate) qs.set('endDate', endDate);

        const res = await apiRequest<any>(`/subscriptions/cards?${qs.toString()}`);
        setCards(res.cards || []);
        if (showToast) showSuccess('Payment Cards Refreshed', 'Saved Cards Synced With Database.');
      } catch (err: any) {
        showError('Failed To Load Payment Cards', err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [canAccessPage, debouncedSearch, brandFilter, autoRenewFilter, month, startDate, endDate, showError, showSuccess]
  );

  useEffect(() => {
    loadCards(false);
  }, [loadCards]);

  // 4b. 监听 AI 助手 Function Calling 更新支付卡事件并自动刷新
  useEffect(() => {
    const onAiUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail?.modules || detail.modules.includes('payment_cards')) {
        loadCards(false);
      }
    };
    window.addEventListener('tracker:ledger-updated', onAiUpdated);
    return () => window.removeEventListener('tracker:ledger-updated', onAiUpdated);
  }, [loadCards]);

  // 5. 打开新增 / 编辑支付卡弹窗
  const openAddModal = () => {
    setEditingCard(null);
    setCardholderName('');
    setCardNumber('');
    setExpiryDate('');
    setCvv('');
    setIsDefault(cards.length === 0);
    setAutoRenewConsent(true);
    setShowCardBack(false);
    setFormErrors({});
    setFormOpen(true);
  };

  const openEditModal = (card: any) => {
    setEditingCard(card);
    setCardholderName(card.cardholderName || '');
    setCardNumber('');
    setExpiryDate(card.expiryDate || '');
    setCvv('');
    setIsDefault(Boolean(card.isDefault));
    setAutoRenewConsent(Boolean(card.autoRenewConsent));
    setShowCardBack(false);
    setFormErrors({});
    setFormOpen(true);
  };

  // 6. 表单校验并提交 Add / Edit 请求（真实银行卡格式 + 10年内有效期 + 3-4位CVV，支持开发与生产通用）
  const validateForm = () => {
    const next: Record<string, string> = {};
    const digits = cardNumber.replace(/\D/g, '');
    if (!cardholderName.trim() || !/^[a-zA-Z\s.'-]{2,80}$/.test(cardholderName.trim())) {
      next.cardholderName = 'Enter A Valid Cardholder Name (Letters Only).';
    }
    if (!editingCard) {
      if (!isValidCardFormat(digits)) {
        next.cardNumber = 'Card Number Must Be 13 To 19 Digits.';
      }
      if (!/^\d{3,4}$/.test(cvv.trim())) {
        next.cvv = 'CVV Must Be 3 Or 4 Digits.';
      }
    } else if (cardNumber.trim() && !isValidCardFormat(digits)) {
      next.cardNumber = 'Replacement Card Number Must Be 13 To 19 Digits.';
    }
    if (!isExpiryValidAndNotExpired(expiryDate)) {
      next.expiryDate = 'Expiry Must Be Valid MM/YY, Not Expired, And Within 10 Years.';
    }
    setFormErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSaveCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !validateForm()) return;
    setSaving(true);

    try {
      const payload: Record<string, any> = {
        cardholderName: cardholderName.trim(),
        expiryDate: expiryDate.trim(),
        isDefault,
        autoRenewConsent,
      };
      if (!editingCard) {
        payload.cardNumber = cardNumber.replace(/\D/g, '');
        payload.cvv = cvv.trim();
      } else if (cardNumber.trim()) {
        payload.cardNumber = cardNumber.replace(/\D/g, '');
      }

      const res = await withMinDelay(
        apiRequest<any>(
          editingCard ? `/subscriptions/cards/${editingCard.id}` : '/subscriptions/cards',
          {
            method: editingCard ? 'PUT' : 'POST',
            body: payload,
          }
        ),
        320
      );

      showSuccess(
        editingCard ? 'Payment Card Updated' : 'Payment Card Added',
        res.message
      );
      setFormOpen(false);
      await loadCards(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError(editingCard ? 'Update Failed' : 'Add Card Failed', err.message);
    } finally {
      setSaving(false);
    }
  };

  // 7. 删除已保存的支付卡
  const confirmDelete = async () => {
    if (!deleteCard || deleting) return;
    setDeleting(true);
    try {
      const res = await withMinDelay(
        apiRequest(`/subscriptions/cards/${deleteCard.id}`, { method: 'DELETE' }),
        300
      );
      showSuccess('Payment Card Deleted', res.message);
      setDeleteCard(null);
      await loadCards(false);
      await refreshNotificationCount();
    } catch (err: any) {
      showError('Deletion Failed', err.message);
    } finally {
      setDeleting(false);
    }
  };

  const previewDigits = cardNumber.replace(/\D/g, '');
  const previewBrand = previewDigits
    ? detectCardBrand(previewDigits)
    : editingCard?.brand || 'Visa';
  const previewNumber = cardNumber.trim()
    ? cardNumber
    : editingCard?.cardMasked || '•••• •••• •••• ••••';

  return (
    <AppShell
      title="My Payment Cards"
      subtitle="Add, View, Edit & Delete Your Saved Auto-Subscription Payment Cards"
      requiredPageKey="payment_cards"
    >
      <div className="space-y-5">
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search Cardholder Or Last 4 Digits..."
          month={month}
          onMonthChange={setMonth}
          startDate={startDate}
          onStartDateChange={setStartDate}
          endDate={endDate}
          onEndDateChange={setEndDate}
          status={brandFilter}
          onStatusChange={setBrandFilter}
          statusLabel="Brand"
          statusOptions={[
            { value: 'All', label: 'All' },
            { value: 'Visa', label: 'Visa' },
            { value: 'Mastercard', label: 'Mastercard' },
            { value: 'American Express', label: 'Amex' },
            { value: 'UnionPay', label: 'UnionPay' },
          ]}
          extraFilterSlot={
            <select
              value={autoRenewFilter}
              onChange={(e) => setAutoRenewFilter(e.target.value)}
              className="ledger-input w-full sm:w-auto min-w-[155px] py-2 text-xs"
            >
              <option value="All">Auto-Renew: All</option>
              <option value="on">Auto-Renewal On</option>
              <option value="off">Manual Only</option>
            </select>
          }
          onReset={() => {
            setSearch('');
            setBrandFilter('All');
            setAutoRenewFilter('All');
            setMonth('');
            setStartDate('');
            setEndDate('');
          }}
          onRefresh={() => loadCards(true)}
          refreshing={refreshing}
          bottomLeftSlot={
            <button type="button" onClick={openAddModal} className="btn-primary py-2 px-3.5 text-xs">
              <Plus className="w-4 h-4" />
              <span>Add Payment Card</span>
            </button>
          }
        />

        {loading ? (
          <div className="ledger-card p-8 text-center text-sm text-[#64748B]">
            Loading Payment Cards...
          </div>
        ) : cards.length === 0 ? (
          <div className="ledger-card p-12 text-center space-y-3">
            <CreditCard className="w-7 h-7 text-[#111827] mx-auto" />
            <div className="text-sm font-semibold text-[#0F172A]">No Saved Payment Cards</div>
            <p className="text-xs text-[#64748B] max-w-md mx-auto">
              Add a payment card below for fast subscription checkout and automated renewals. Full card numbers and CVV are never stored.
            </p>
            <div className="pt-1">
              <button type="button" onClick={openAddModal} className="btn-primary text-xs py-2 px-4">
                <Plus className="w-4 h-4" />
                <span>Add Your First Card</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {cards.map((c, idx) => (
              <div key={c.id} className="ledger-card ledger-card-hover p-4 space-y-3.5">
                <RealisticCreditCard
                  cardNumber={c.cardMasked}
                  cardholderName={c.cardholderName}
                  expiryDate={c.expiryDate}
                  brand={c.brand}
                  variant={idx % 3 === 1 ? 'platinum' : idx % 3 === 2 ? 'graphite' : 'obsidian'}
                  compact
                />
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {c.isDefault && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#111827] text-white">
                        <Star className="w-2.5 h-2.5" />
                        <span>Default</span>
                      </span>
                    )}
                    <span
                      className={`text-[11px] font-semibold ${
                        c.autoRenewConsent ? 'text-[#059669]' : 'text-[#64748B]'
                      }`}
                    >
                      {c.autoRenewConsent ? 'Auto-Renewal On' : 'Manual Only'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setViewCard(c)}
                      className="btn-secondary py-1.5 px-2.5 text-xs"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>View</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(c)}
                      className="btn-secondary py-1.5 px-2.5 text-xs"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteCard(c)}
                      className="btn-secondary py-1.5 px-2.5 text-xs text-[#DC2626] hover:border-[#FCA5A5] hover:bg-[#FEF2F2]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 8. 居中新增 / 编辑支付卡弹窗 */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingCard ? 'Edit Payment Card' : 'Add Payment Card'}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveCard} noValidate className="space-y-4 text-xs">
          <RealisticCreditCard
            cardNumber={previewNumber}
            cardholderName={cardholderName || 'CARDHOLDER NAME'}
            expiryDate={expiryDate || 'MM/YY'}
            cvv={cvv}
            brand={previewBrand}
            showBack={showCardBack}
            variant="obsidian"
            compact
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block font-semibold text-[#334155] mb-1">Cardholder Name *</label>
              <input
                type="text"
                value={cardholderName}
                onFocus={() => setShowCardBack(false)}
                onChange={(e) => {
                  setCardholderName(e.target.value);
                  setFormErrors((p) => ({ ...p, cardholderName: '' }));
                }}
                placeholder="e.g. Alex Tan"
                className={`ledger-input ${formErrors.cardholderName ? 'ledger-input-error' : ''}`}
              />
              {formErrors.cardholderName && (
                <span className="field-error-text">{formErrors.cardholderName}</span>
              )}
            </div>

            <div className="sm:col-span-2">
              <label className="block font-semibold text-[#334155] mb-1">
                {editingCard ? 'Replace Card Number (Optional)' : 'Card Number *'}
              </label>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={cardNumber}
                onFocus={() => setShowCardBack(false)}
                onChange={(e) => {
                  setCardNumber(formatCardNumberInput(e.target.value));
                  setFormErrors((p) => ({ ...p, cardNumber: '' }));
                }}
                placeholder={
                  editingCard
                    ? `Current: ${editingCard.cardMasked} (Leave Empty To Keep)`
                    : '4242 4242 4242 4242'
                }
                className={`ledger-input font-mono ${formErrors.cardNumber ? 'ledger-input-error' : ''}`}
              />
              {formErrors.cardNumber && (
                <span className="field-error-text">{formErrors.cardNumber}</span>
              )}
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Expiry Date (MM/YY) *</label>
              <input
                type="text"
                inputMode="numeric"
                value={expiryDate}
                onFocus={() => setShowCardBack(false)}
                onChange={(e) => {
                  setExpiryDate(formatExpiryInput(e.target.value));
                  setFormErrors((p) => ({ ...p, expiryDate: '' }));
                }}
                placeholder="09/29"
                className={`ledger-input font-mono ${formErrors.expiryDate ? 'ledger-input-error' : ''}`}
              />
              {formErrors.expiryDate && (
                <span className="field-error-text">{formErrors.expiryDate}</span>
              )}
            </div>

            {!editingCard && (
              <div>
                <label className="block font-semibold text-[#334155] mb-1">CVV *</label>
                <PasswordInput
                  inputMode="numeric"
                  maxLength={4}
                  autoComplete="new-password"
                  value={cvv}
                  onFocus={() => setShowCardBack(true)}
                  onBlur={() => setShowCardBack(false)}
                  onChange={(e) => {
                    setCvv(formatCvvInput(e.target.value));
                    setFormErrors((p) => ({ ...p, cvv: '' }));
                  }}
                  placeholder="123"
                  error={Boolean(formErrors.cvv)}
                  className="font-mono"
                />
                {formErrors.cvv && <span className="field-error-text">{formErrors.cvv}</span>}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <label className="flex items-center gap-2.5 p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] cursor-pointer">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="w-4 h-4 accent-[#111827]"
              />
              <span className="font-semibold text-[#0F172A]">Set As Default Card</span>
            </label>

            <label className="flex items-center gap-2.5 p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] cursor-pointer">
              <input
                type="checkbox"
                checked={autoRenewConsent}
                onChange={(e) => setAutoRenewConsent(e.target.checked)}
                className="w-4 h-4 accent-[#111827]"
              />
              <span className="font-semibold text-[#0F172A]">Allow Auto-Renewal</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="btn-secondary text-xs py-2"
            >
              Cancel
            </button>
            <LoadingButton
              type="submit"
              loading={saving}
              loadingText={editingCard ? 'Updating...' : 'Saving...'}
              className="text-xs py-2"
            >
              {editingCard ? 'Update Card' : 'Save Card'}
            </LoadingButton>
          </div>
        </form>
      </Modal>

      {/* 9. 居中查看支付卡详情弹窗 */}
      <Modal
        open={Boolean(viewCard)}
        onClose={() => setViewCard(null)}
        title="Payment Card Details"
        maxWidthClass="max-w-md"
      >
        {viewCard && (
          <div className="space-y-4">
            <RealisticCreditCard
              cardNumber={viewCard.cardMasked}
              cardholderName={viewCard.cardholderName}
              expiryDate={viewCard.expiryDate}
              brand={viewCard.brand}
              variant="obsidian"
              compact
            />
            <div className="space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Cardholder Name</span>
                <span className="font-semibold text-[#0F172A] break-words">{viewCard.cardholderName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Card Brand</span>
                <span className="font-semibold text-[#0F172A]">{viewCard.brand}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Masked Number</span>
                <span className="font-mono font-semibold text-[#0F172A]">{viewCard.cardMasked}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Expiry Date</span>
                <span className="font-mono font-semibold text-[#0F172A]">{viewCard.expiryDate}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Default Card</span>
                <span className="font-semibold text-[#0F172A]">{viewCard.isDefault ? 'Yes' : 'No'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Auto-Renewal Consent</span>
                <span className="font-semibold text-[#059669]">
                  {viewCard.autoRenewConsent ? 'Enabled' : 'Disabled'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#64748B]">Saved Timestamp</span>
                <span className="tabular-nums text-[#475569]">{formatDateTime(viewCard.createdAt)}</span>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const target = viewCard;
                  setViewCard(null);
                  openEditModal(target);
                }}
                className="btn-secondary text-xs py-2"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
              <button type="button" onClick={() => setViewCard(null)} className="btn-primary text-xs py-2">
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* 10. 居中删除确认弹窗 */}
      <ConfirmDeleteModal
        open={Boolean(deleteCard)}
        title="Delete Saved Payment Card"
        message={`Delete ${deleteCard?.brand} ${deleteCard?.cardMasked}? Any linked automatic subscription renewal will be paused.`}
        confirmLabel="Delete Card"
        loading={deleting}
        onConfirm={confirmDelete}
        onClose={() => setDeleteCard(null)}
      />
    </AppShell>
  );
}
