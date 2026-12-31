/**
 * 文件说明：财务报表导出与马来西亚 LHDN 扣税汇总 + 多币种实时汇率换算页面（支持一键下载 Excel .xlsx 与 LHDN 税务 PDF）
 */
'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  RefreshCw,
  ArrowLeftRight,
  ShieldCheck,
  Globe2,
  Download,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiRequest, getStoredToken } from '@/lib/api';
import { formatCurrency, getCurrentMonthDateRange } from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { LoadingButton } from '@/components/LoadingButton';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';

export default function TaxReportsPage() {
  const { canAccessPage } = useAuth();
  const { showSuccess, showError } = useAlert();

  // 1. LHDN 扣税汇总与报表状态（统一采用 From ~ To 日期区间，并自动推导 YA 年份）
  const currentYear = String(new Date().getFullYear());
  const [startDate, setStartDate] = useState(() => getCurrentMonthDateRange().from);
  const [endDate, setEndDate] = useState(() => getCurrentMonthDateRange().to);
  const year = (startDate || endDate || `${currentYear}-01-01`).slice(0, 4);
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [exportingXlsx, setExportingXlsx] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  // 2. 多币种免费实时汇率换算器状态
  const [fxData, setFxData] = useState<any>(null);
  const [dbCurrencies, setDbCurrencies] = useState<string[]>([]);
  const [fxAmount, setFxAmount] = useState('100');
  const [fxFrom, setFxFrom] = useState('SGD');
  const [fxTo, setFxTo] = useState('MYR');
  const [fxResult, setFxResult] = useState<any>(null);
  const [refreshingFx, setRefreshingFx] = useState(false);

  const loadData = useCallback(
    async (showToast = false) => {
      if (!canAccessPage('reports')) {
        setLoading(false);
        return;
      }
      if (showToast) setRefreshing(true);
      try {
        const [taxRes, ratesRes, curRes] = await Promise.all([
          apiRequest(`/reports/tax-summary?year=${encodeURIComponent(year)}`),
          apiRequest('/fx/rates?base=MYR'),
          apiRequest<any>('/master/currencies').catch(() => ({ items: [] })),
        ]);
        setReport(taxRes);
        setFxData(ratesRes);
        if (curRes.items?.length) setDbCurrencies(curRes.items.map((c: any) => String(c.code).toUpperCase()));
        if (showToast) showSuccess('Reports Refreshed', 'Synced LHDN Tax Totals & Live FX Rates.');
      } catch (err: any) {
        showError('Load Failed', err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [year, canAccessPage, showError, showSuccess]
  );

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  // 3. 实时换算汇率
  const runFxConvert = useCallback(async () => {
    const num = Number(fxAmount);
    if (!Number.isFinite(num) || num < 0) return;
    try {
      const res = await apiRequest(
        `/fx/convert?amount=${encodeURIComponent(num)}&from=${encodeURIComponent(fxFrom)}&to=${encodeURIComponent(fxTo)}`
      );
      setFxResult(res);
    } catch {
      // ignore
    }
  }, [fxAmount, fxFrom, fxTo]);

  useEffect(() => {
    runFxConvert();
  }, [runFxConvert]);

  const handleForceRefreshFx = async () => {
    setRefreshingFx(true);
    try {
      const res = await apiRequest('/fx/rates?base=MYR&refresh=true');
      setFxData(res);
      await runFxConvert();
      showSuccess('Live FX Updated', `Rates Refreshed From ${res.source}.`);
    } catch (err: any) {
      showError('FX Refresh Failed', err.message);
    } finally {
      setRefreshingFx(false);
    }
  };

  // 4. 安全携带 JWT 下载 Excel (.xlsx) 或 PDF 报表
  const handleDownload = async (type: 'xlsx' | 'pdf') => {
    if (type === 'xlsx') setExportingXlsx(true);
    else setExportingPdf(true);

    try {
      const token = getStoredToken();
      const res = await fetch(`${API_BASE}/reports/export/${type}?year=${encodeURIComponent(year)}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include',
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `Failed to export ${type.toUpperCase()}.`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        type === 'xlsx'
          ? `tracker-system-financial-lhdn-${year}.xlsx`
          : `tracker-system-lhdn-statement-${year}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showSuccess('Export Downloaded', `${type.toUpperCase()} Report For YA ${year} Downloaded.`);
    } catch (err: any) {
      showError('Export Failed', err.message);
    } finally {
      setExportingXlsx(false);
      setExportingPdf(false);
    }
  };

  const totals = report?.totals || {
    total_income_myr: 0,
    total_expense_myr: 0,
    net_cashflow_myr: 0,
    total_claimable_relief_myr: 0,
    estimated_tax_savings_myr: 0,
    tagged_receipts_count: 0,
  };
  const breakdown = report?.lhdn_breakdown || [];
  const currencies = dbCurrencies.length > 0
    ? dbCurrencies
    : fxData?.supported_currencies || ['MYR', 'USD', 'SGD', 'EUR', 'GBP', 'JPY', 'CNY', 'THB', 'AUD', 'IDR'];

  return (
    <AppShell
      title="Tax & Reports"
      subtitle="Malaysia LHDN Tax Relief Tracker, Excel (.xlsx) & PDF Statement Export + Live Multi-Currency FX"
      requiredPageKey="reports"
    >
      <div className="space-y-5">
        {/* 顶部 From ~ To 日期区间筛选与一键导出 */}
        <div className="ledger-card p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-[#64748B] whitespace-nowrap">From</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="ledger-input py-1.5 text-xs"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-[#64748B] whitespace-nowrap">To</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="ledger-input py-1.5 text-xs"
              />
            </div>
            <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#F1F5F9] dark:bg-[#1E293B] text-[#475569] dark:text-[#CBD5E1]">
              YA {year}
            </span>
            <button
              type="button"
              onClick={() => loadData(true)}
              disabled={refreshing}
              className="btn-secondary py-2 px-3 text-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <LoadingButton
              type="button"
              loading={exportingXlsx}
              loadingText="Generating..."
              onClick={() => handleDownload('xlsx')}
              className="py-2 px-4 text-xs"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Export Excel (.xlsx)</span>
            </LoadingButton>
            <LoadingButton
              type="button"
              variant="secondary"
              loading={exportingPdf}
              loadingText="Generating..."
              onClick={() => handleDownload('pdf')}
              className="py-2 px-4 text-xs"
            >
              <FileText className="w-4 h-4" />
              <span>Export LHDN PDF</span>
            </LoadingButton>
          </div>
        </div>

        {/* 核心统计 KPI */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="ledger-card p-4">
            <div className="text-[11px] font-semibold uppercase text-[#64748B]">
              LHDN Claimable Relief (YA {year})
            </div>
            <div className="font-display font-bold text-2xl text-[#059669] mt-1 tabular-nums">
              {formatCurrency(totals.total_claimable_relief_myr, 'MYR')}
            </div>
            <div className="text-xs text-[#64748B]">{totals.tagged_receipts_count} Tax-Tagged Receipts</div>
          </div>

          <div className="ledger-card p-4">
            <div className="text-[11px] font-semibold uppercase text-[#64748B]">
              Est. Tax Savings (11% Bracket)
            </div>
            <div className="font-display font-bold text-2xl text-[#0F172A] mt-1 tabular-nums">
              {formatCurrency(totals.estimated_tax_savings_myr, 'MYR')}
            </div>
            <div className="text-xs text-[#64748B]">Based On Claimable Relief</div>
          </div>

          <div className="ledger-card p-4">
            <div className="text-[11px] font-semibold uppercase text-[#64748B]">
              Annual Income (MYR)
            </div>
            <div className="font-display font-bold text-2xl text-[#0F172A] mt-1 tabular-nums">
              {formatCurrency(totals.total_income_myr, 'MYR')}
            </div>
            <div className="text-xs text-[#64748B]">Auto FX Converted To MYR</div>
          </div>

          <div className="ledger-card p-4">
            <div className="text-[11px] font-semibold uppercase text-[#64748B]">
              Annual Net Cash Flow (MYR)
            </div>
            <div className="font-display font-bold text-2xl text-[#0F172A] mt-1 tabular-nums">
              {formatCurrency(totals.net_cashflow_myr, 'MYR')}
            </div>
            <div className="text-xs text-[#64748B]">
              Expenses: {formatCurrency(totals.total_expense_myr, 'MYR')}
            </div>
          </div>
        </div>

        {/* 马来西亚 LHDN 扣税额度追踪器 */}
        <div className="ledger-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display font-bold text-base text-[#0F172A] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#059669]" />
                <span>Malaysia LHDN Personal Tax Relief Tracker (YA {year})</span>
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Tag eligible receipts in Expense Tracker to automatically track statutory LHDN relief caps.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleDownload('pdf')}
              className="btn-secondary py-1.5 px-3 text-xs"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Tax Summary PDF</span>
            </button>
          </div>

          {loading ? (
            <div className="py-10 text-center text-xs text-[#64748B]">Calculating LHDN Reliefs...</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {breakdown.map((item: any) => (
                <div
                  key={item.key}
                  className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-2"
                >
                  <div className="flex items-start justify-between gap-2 text-xs">
                    <div>
                      <div className="font-bold text-[#0F172A]">{item.label}</div>
                      <div className="text-[11px] text-[#64748B]">
                        {item.receipt_count} receipt(s) · Remaining Cap: {formatCurrency(item.remaining_cap_myr, 'MYR')}
                      </div>
                    </div>
                    <div className="text-right tabular-nums shrink-0">
                      <div className="font-bold text-[#0F172A]">
                        {formatCurrency(item.claimable_myr, 'MYR')}
                      </div>
                      <div className="text-[10px] text-[#64748B]">
                        / {formatCurrency(item.annual_cap_myr, 'MYR')}
                      </div>
                    </div>
                  </div>
                  <div className="w-full h-2 rounded-full bg-[#E2E8F0] dark:bg-[#1E293B] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#10B981] transition-all"
                      style={{ width: `${Math.min(100, item.utilization_pct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
