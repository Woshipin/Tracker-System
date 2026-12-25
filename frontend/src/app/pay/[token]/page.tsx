/**
 * 文件说明：免登录公开 DuitNow QR 好友分账付款页面（/pay/[token]，支持扫码支付、明细核对与一键确认已付款）
 */
'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, QrCode, Receipt, Copy, Check, ArrowLeft } from 'lucide-react';
import { apiRequest, withMinDelay } from '@/lib/api';
import { formatCurrency, formatDate, formatLabel } from '@/lib/format';
import { useAlert } from '@/components/AlertProvider';
import { LoadingButton } from '@/components/LoadingButton';
import { PreferenceControls } from '@/components/PreferenceControls';

export default function PublicSplitPayPage() {
  const params = useParams();
  const token = String(params?.token || '');
  const { showSuccess, showError } = useAlert();

  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [payerNote, setPayerNote] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState(false);

  const loadBill = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await apiRequest(`/splits/public/${token}`, { skipAuth: true });
      setData(res);
      setErrorMsg('');
    } catch (err: any) {
      setErrorMsg(err.message || 'Shared Payment Link Not Found.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadBill();
  }, [loadBill]);

  const handleConfirmPaid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (confirming) return;
    setConfirming(true);
    try {
      const res = await withMinDelay(
        apiRequest(`/splits/public/${token}/confirm-paid`, {
          method: 'POST',
          skipAuth: true,
          body: { payment_note: payerNote.trim() || 'Paid via DuitNow QR' },
        }),
        300
      );
      showSuccess('Payment Confirmed', res.message);
      await loadBill();
    } catch (err: any) {
      showError('Confirmation Failed', err.message);
    } finally {
      setConfirming(false);
    }
  };

  const handleCopyId = () => {
    if (!data?.duitnow_id) return;
    navigator.clipboard?.writeText(data.duitnow_id);
    setCopied(true);
    showSuccess('Copied', 'DuitNow ID Copied To Clipboard.');
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="min-h-screen px-4 py-8 flex flex-col items-center justify-center">
      <div className="w-full max-w-lg space-y-4">
        <div className="flex items-center justify-between gap-2">
          <Link href="/login" className="inline-flex items-center gap-2 text-xs font-semibold text-[#64748B] hover:text-[#0F172A]">
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Tracker System App</span>
          </Link>
          <PreferenceControls compact />
        </div>

        <div className="ledger-card p-6 sm:p-7 space-y-5">
          {loading ? (
            <div className="py-12 text-center text-sm text-[#64748B]">Loading Shared DuitNow Bill...</div>
          ) : errorMsg ? (
            <div className="py-10 text-center space-y-3">
              <Receipt className="w-10 h-10 text-[#94A3B8] mx-auto" />
              <h2 className="font-display font-bold text-lg text-[#0F172A]">Payment Link Unavailable</h2>
              <p className="text-xs text-[#64748B]">{errorMsg}</p>
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3 border-b border-[#E5E7EB] pb-4">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                    <QrCode className="w-3.5 h-3.5" />
                    <span>DuitNow Shared Bill</span>
                  </div>
                  <h1 className="font-display font-bold text-xl text-[#0F172A] mt-1">
                    {formatLabel(data.split.items_name)}
                  </h1>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Requested by <strong>{formatLabel(data.split.owner_name)}</strong> · For{' '}
                    <strong>{formatLabel(data.split.friend_name)}</strong> · {formatDate(data.split.payment_date)}
                  </p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                    data.split.status === 'paid'
                      ? 'bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]'
                      : 'bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A]'
                  }`}
                >
                  {formatLabel(data.split.status)}
                </span>
              </div>

              {/* 金额与 DuitNow QR */}
              <div className="flex flex-col items-center text-center p-5 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-3">
                <div className="text-xs font-semibold text-[#64748B]">Total Amount To Pay</div>
                <div className="font-display font-extrabold text-3xl text-[#0F172A] tabular-nums">
                  {formatCurrency(data.split.total_price, data.split.currency)}
                </div>

                {data.qr_data_url && (
                  <div className="p-3 bg-white rounded-2xl border border-[#CBD5E1] shadow-xs">
                    <img
                      src={data.qr_data_url}
                      alt="DuitNow Payment QR Code"
                      className="w-52 h-52 object-contain"
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
                  <span className="text-[#64748B]">
                    DuitNow ID: <strong className="text-[#0F172A] font-mono">{data.duitnow_id}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyId}
                    className="btn-secondary py-1 px-2 text-[11px]"
                  >
                    {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <div className="text-[11px] text-[#64748B]">Ref: {data.reference}</div>
              </div>

              {/* 明细行 Items Line */}
              {Array.isArray(data.split.items_line) && data.split.items_line.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-bold text-[#334155]">Itemized Breakdown</div>
                  <div className="rounded-xl border border-[#E2E8F0] divide-y divide-[#E5E7EB]">
                    {data.split.items_line.map((it: any, idx: number) => (
                      <div key={idx} className="px-3.5 py-2.5 flex items-center justify-between text-xs">
                        <div>
                          <div className="font-semibold text-[#0F172A]">{formatLabel(it.items_name)}</div>
                          <div className="text-[11px] text-[#64748B]">
                            Qty {it.quantity} × {formatCurrency(it.original_price, data.split.currency)}
                            {Number(it.tax) > 0 ? ` + Tax ${formatCurrency(it.tax, data.split.currency)}` : ''}
                          </div>
                        </div>
                        <div className="font-bold text-[#0F172A] tabular-nums">
                          {formatCurrency(it.total_price, data.split.currency)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 确认已付款表单 */}
              {data.split.status === 'paid' ? (
                <div className="p-4 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-center text-xs font-semibold text-[#065F46] flex items-center justify-center gap-2">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>This Shared Bill Has Been Paid &amp; Confirmed. Thank You!</span>
                </div>
              ) : (
                <form onSubmit={handleConfirmPaid} className="space-y-3 pt-1">
                  <div>
                    <label className="block text-xs font-semibold text-[#334155] mb-1">
                      Payment Reference / Note (Optional)
                    </label>
                    <input
                      type="text"
                      value={payerNote}
                      onChange={(e) => setPayerNote(e.target.value)}
                      placeholder="e.g. DuitNow Ref #882311"
                      className="ledger-input text-xs"
                    />
                  </div>
                  <LoadingButton
                    type="submit"
                    loading={confirming}
                    loadingText="Confirming Payment..."
                    className="w-full py-2.5 text-sm"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>I&apos;ve Paid via DuitNow · Notify Owner</span>
                  </LoadingButton>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
