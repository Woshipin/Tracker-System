/**
 * 文件说明：实时线上汇率页面（支持任意基准货币切换、一键实时同步线上最新汇率与即时货币换算）
 */
'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Globe2, RefreshCw, Search } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiRequest } from '@/lib/api';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';

interface FxRatesResponse {
  base: string;
  rates: Record<string, number>;
  source: string;
  online_updated_at?: string;
  fetched_at: string;
  supported_currencies: string[];
}

export default function ExchangeRatesPage() {
  const { canAccessPage } = useAuth();
  const { showSuccess, showError } = useAlert();

  const [baseCurrency, setBaseCurrency] = useState('MYR');
  const [data, setData] = useState<FxRatesResponse | null>(null);
  const [currencies, setCurrencies] = useState<Array<{ code: string; name: string; symbol: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // 快速换算器与全球货币搜索状态
  const [calcAmount, setCalcAmount] = useState('100');
  const [calcFrom, setCalcFrom] = useState('USD');
  const [calcTo, setCalcTo] = useState('MYR');
  const [searchQuery, setSearchQuery] = useState('');

  const loadRates = useCallback(
    async (forceOnlineRefresh = false) => {
      if (!canAccessPage('exchange_rates')) {
        setLoading(false);
        return;
      }
      if (forceOnlineRefresh) setRefreshing(true);
      try {
        const [fxRes, curRes] = await Promise.all([
          apiRequest<FxRatesResponse>(
            `/fx/rates?base=${encodeURIComponent(baseCurrency)}${forceOnlineRefresh ? '&refresh=1' : ''}`
          ),
          apiRequest<{ items: Array<{ code: string; name: string; symbol: string }> }>('/master/currencies'),
        ]);
        setData(fxRes);
        setCurrencies(curRes.items || []);
        if (forceOnlineRefresh) {
          showSuccess('Live Exchange Rates Updated', `Synced real-time online rates (${fxRes.source}).`);
        }
      } catch (err: any) {
        showError('Failed To Load Live Exchange Rates', err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [baseCurrency, canAccessPage, showError, showSuccess]
  );

  useEffect(() => {
    loadRates(true);
  }, [loadRates]);

  const currencyNameMap = useMemo(
    () => new Map(currencies.map((c) => [c.code.toUpperCase(), c])),
    [currencies]
  );

  // 使用浏览器原生 Intl.DisplayNames 为全球 160+ ISO 货币提供完整英文名称
  const getGlobalCurrencyName = useCallback(
    (code: string) => {
      const upper = code.toUpperCase();
      const dbMeta = currencyNameMap.get(upper);
      if (dbMeta?.name && dbMeta.name.toUpperCase() !== upper) return dbMeta.name;
      try {
        if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
          const dn = new Intl.DisplayNames(['en'], { type: 'currency' });
          const resolved = dn.of(upper);
          if (resolved) return resolved;
        }
      } catch {
        // ignore
      }
      return upper;
    },
    [currencyNameMap]
  );

  const allRateEntries = useMemo(
    () => (data ? Object.entries(data.rates).sort(([a], [b]) => a.localeCompare(b)) : []),
    [data]
  );

  const allCurrencyCodes = useMemo(
    () => (allRateEntries.length > 0 ? allRateEntries.map(([code]) => code) : ['MYR', 'USD', 'SGD', 'EUR', 'GBP']),
    [allRateEntries]
  );

  const rateEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allRateEntries;
    return allRateEntries.filter(([code]) => {
      const fullName = getGlobalCurrencyName(code).toLowerCase();
      return code.toLowerCase().includes(q) || fullName.includes(q);
    });
  }, [allRateEntries, searchQuery, getGlobalCurrencyName]);

  const fromRate = data?.rates[calcFrom] || 1;
  const toRate = data?.rates[calcTo] || 1;
  const convertedValue = ((Number(calcAmount) || 0) / fromRate) * toRate;

  return (
    <AppShell
      title="Live Exchange Rates"
      subtitle="Real-Time Online Currency Exchange Rates & Instant Multi-Currency Converter"
      requiredPageKey="exchange_rates"
    >
      <div className="space-y-4">
        {/* 顶部控制栏：基准货币选择 + 实时线上刷新 */}
        <div className="ledger-card p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="flex items-center gap-2">
              <Globe2 className="w-4 h-4 text-[#64748B]" />
              <span className="font-semibold text-[#334155]">Base Currency:</span>
              <select
                value={baseCurrency}
                onChange={(e) => setBaseCurrency(e.target.value)}
                className="ledger-input w-auto py-1.5 text-xs font-bold"
              >
                {allCurrencyCodes.map((code) => (
                  <option key={code} value={code}>
                    {code} — {getGlobalCurrencyName(code)}
                  </option>
                ))}
              </select>
            </div>
            {data && (
              <span className="text-[#64748B]">
                Source: <strong className="text-[#0F172A]">{data.source}</strong> · Synced At:{' '}
                <strong className="text-[#0F172A]">{new Date(data.fetched_at).toLocaleString()}</strong>
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => loadRates(true)}
            disabled={refreshing}
            className="btn-primary py-2 text-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Syncing Online...' : 'Refresh Live Online Rates'}</span>
          </button>
        </div>

        {/* 快速实时货币换算器 */}
        <div className="ledger-card p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-[#0F172A]">
            <ArrowLeftRight className="w-4 h-4" />
            <span>Instant Live Converter</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs items-end">
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Amount</label>
              <input
                type="number"
                step="0.01"
                value={calcAmount}
                onChange={(e) => setCalcAmount(e.target.value)}
                className="ledger-input tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">From</label>
              <select
                value={calcFrom}
                onChange={(e) => setCalcFrom(e.target.value)}
                className="ledger-input"
              >
                {allRateEntries.map(([code]) => (
                  <option key={code} value={code}>
                    {code} — {getGlobalCurrencyName(code)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">To</label>
              <select
                value={calcTo}
                onChange={(e) => setCalcTo(e.target.value)}
                className="ledger-input"
              >
                {allRateEntries.map(([code]) => (
                  <option key={code} value={code}>
                    {code} — {getGlobalCurrencyName(code)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Converted Result</label>
              <div className="ledger-input font-bold tabular-nums text-[#0F172A] bg-[#F8FAFC]">
                {calcTo} {Number.isFinite(convertedValue) ? convertedValue.toFixed(4) : '0.0000'}
              </div>
            </div>
          </div>
        </div>

        {/* 全球实时线上汇率表（含快速搜索） */}
        <div className="ledger-card overflow-hidden">
          <div className="p-3.5 border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-2.5">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search any global currency (e.g. USD, Euro, Yen, GBP, Ringgit)..."
                className="ledger-input pl-8 py-1.5 text-xs"
              />
            </div>
            <div className="text-xs font-semibold text-[#64748B] tabular-nums">
              Showing {rateEntries.length} / {allRateEntries.length} Global Currencies
            </div>
          </div>
          {loading ? (
            <div className="p-8 text-center text-sm text-[#64748B]">Loading Real-Time Online Exchange Rates...</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E5E7EB]">
                  <tr>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">No</th>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">Currency Code</th>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">Currency Name</th>
                    <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">
                      Rate (1 {baseCurrency} =)
                    </th>
                    <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">
                      Inverse (1 Unit = {baseCurrency})
                    </th>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">Online Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {rateEntries.map(([code, rate], idx) => {
                    const meta = currencyNameMap.get(code);
                    const inverse = rate > 0 ? 1 / rate : 0;
                    return (
                      <tr key={code} className="hover:bg-[#F8FAFC]">
                        <td className="px-4 py-3 font-mono font-semibold text-[#64748B] tabular-nums whitespace-nowrap">
                          {idx + 1}
                        </td>
                        <td className="px-4 py-3 font-bold text-[#0F172A] whitespace-nowrap">
                          {code} {meta?.symbol ? `(${meta.symbol})` : ''}
                        </td>
                        <td className="px-4 py-3 text-[#334155] whitespace-nowrap">
                          {getGlobalCurrencyName(code)}
                        </td>
                        <td className="px-4 py-3 text-right font-bold tabular-nums text-[#0F172A] whitespace-nowrap">
                          {Number(rate).toFixed(6)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-[#475569] whitespace-nowrap">
                          {inverse.toFixed(6)}
                        </td>
                        <td className="px-4 py-3 text-[#64748B] whitespace-nowrap">
                          {data?.source || 'online'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
