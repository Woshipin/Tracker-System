/**
 * 文件说明：全球实时汇率自动换算组件（无需手动点击 Apply，打开 Convert ON 即实时自动计算兑换后 Total Price，并将原币种与兑换后币种/金额一并存入数据库）
 */
'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Globe2, ArrowRight } from 'lucide-react';
import { apiRequest } from '@/lib/api';

const POPULAR_CURRENCIES = [
  'MYR', 'USD', 'SGD', 'EUR', 'GBP', 'JPY', 'CNY', 'THB', 'AUD', 'IDR',
  'HKD', 'KRW', 'TWD', 'CAD', 'CHF', 'INR', 'PHP', 'VND', 'NZD', 'AED',
];

const FALLBACK_RATES: Record<string, number> = {
  MYR: 1,
  USD: 0.225,
  SGD: 0.302,
  EUR: 0.208,
  GBP: 0.178,
  JPY: 34.8,
  CNY: 1.63,
  THB: 7.72,
  AUD: 0.348,
  IDR: 3620,
  HKD: 1.75,
  KRW: 318,
};

interface CachedFxState {
  ratesFromMyr: Record<string, number>;
  currencies: string[];
  source: string;
  fetchedAt: number;
}

let globalFxCache: CachedFxState | null = null;
let inflightPromise: Promise<CachedFxState> | null = null;

function sortGlobalCurrencies(codes: string[]): string[] {
  const unique = Array.from(
    new Set(codes.map((c) => String(c || '').trim().toUpperCase()).filter((c) => /^[A-Z]{3}$/.test(c)))
  );
  const popSet = new Set(POPULAR_CURRENCIES);
  const pinned = POPULAR_CURRENCIES.filter((c) => unique.includes(c));
  const rest = unique.filter((c) => !popSet.has(c)).sort();
  return [...pinned, ...rest];
}

async function fetchGlobalFxRates(forceRefresh = false): Promise<CachedFxState> {
  if (!forceRefresh && globalFxCache && Date.now() - globalFxCache.fetchedAt < 10 * 60 * 1000) {
    return globalFxCache;
  }
  if (!forceRefresh && inflightPromise) {
    return inflightPromise;
  }
  const req = apiRequest<{ rates?: Record<string, number>; supported_currencies?: string[]; source?: string }>(
    `/fx/rates?base=MYR${forceRefresh ? '&refresh=1' : ''}`
  )
    .then((res) => {
      const rates = res?.rates && Object.keys(res.rates).length > 0 ? res.rates : FALLBACK_RATES;
      const allCodes = res?.supported_currencies?.length ? res.supported_currencies : Object.keys(rates);
      const next: CachedFxState = {
        ratesFromMyr: { ...FALLBACK_RATES, ...rates, MYR: 1 },
        currencies: sortGlobalCurrencies(allCodes),
        source: res?.source || 'live_fx',
        fetchedAt: Date.now(),
      };
      globalFxCache = next;
      return next;
    })
    .catch(() => {
      const fallback: CachedFxState = {
        ratesFromMyr: FALLBACK_RATES,
        currencies: sortGlobalCurrencies(Object.keys(FALLBACK_RATES)),
        source: 'local_reference',
        fetchedAt: Date.now(),
      };
      if (!globalFxCache) globalFxCache = fallback;
      return globalFxCache;
    })
    .finally(() => {
      inflightPromise = null;
    });

  inflightPromise = req;
  return req;
}

export function useGlobalCurrencies() {
  const [state, setState] = useState<CachedFxState>(() =>
    globalFxCache || {
      ratesFromMyr: FALLBACK_RATES,
      currencies: sortGlobalCurrencies(Object.keys(FALLBACK_RATES)),
      source: 'local_reference',
      fetchedAt: 0,
    }
  );
  const [loading, setLoading] = useState(!globalFxCache);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    let active = true;
    fetchGlobalFxRates(false).then((data) => {
      if (active) {
        setState(data);
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const data = await fetchGlobalFxRates(true);
      setState(data);
    } finally {
      setRefreshing(false);
    }
  }, []);

  const getRate = useCallback(
    (from: string, to: string): number => {
      const src = String(from || 'MYR').trim().toUpperCase();
      const dst = String(to || 'MYR').trim().toUpperCase();
      if (src === dst) return 1;
      const srcPerMyr = Number(state.ratesFromMyr[src] || 0);
      const dstPerMyr = Number(state.ratesFromMyr[dst] || 0);
      if (srcPerMyr <= 0 || dstPerMyr <= 0) return 1;
      return Number((dstPerMyr / srcPerMyr).toFixed(6));
    },
    [state.ratesFromMyr]
  );

  return {
    currencies: state.currencies,
    ratesFromMyr: state.ratesFromMyr,
    source: state.source,
    loading,
    refreshing,
    refresh,
    getRate,
  };
}

export interface CurrencyConversionValue {
  enabled: boolean;
  targetCurrency: string;
  rate: number;
  convertedAmount: number;
}

interface CurrencyConverterBoxProps {
  sourceCurrency: string;
  amount: number;
  enabled: boolean;
  targetCurrency: string;
  defaultTargetCurrency?: string;
  onChange: (next: CurrencyConversionValue) => void;
}

export function CurrencyConverterBox({
  sourceCurrency,
  amount,
  enabled,
  targetCurrency,
  defaultTargetCurrency = 'MYR',
  onChange,
}: CurrencyConverterBoxProps) {
  const { currencies, refreshing, refresh, getRate } = useGlobalCurrencies();
  const cleanSrc = String(sourceCurrency || 'MYR').trim().toUpperCase();

  const resolvedTarget = useMemo(() => {
    const t = String(targetCurrency || '').trim().toUpperCase();
    if (t && t !== cleanSrc) return t;
    const def = String(defaultTargetCurrency || 'MYR').trim().toUpperCase();
    if (def !== cleanSrc) return def;
    return cleanSrc === 'MYR' ? 'USD' : 'MYR';
  }, [targetCurrency, cleanSrc, defaultTargetCurrency]);

  const liveRate = useMemo(() => getRate(cleanSrc, resolvedTarget), [getRate, cleanSrc, resolvedTarget]);
  const safeAmount = Number.isFinite(amount) && amount > 0 ? amount : 0;
  const convertedTotal = useMemo(() => Number((safeAmount * liveRate).toFixed(2)), [safeAmount, liveRate]);

  // 当 Convert ON 时，金额、原币种、目标币种或实时汇率变化，自动实时同步兑换结果给父表单（无需点击任何 Apply 按钮）
  useEffect(() => {
    if (!enabled) return;
    onChange({
      enabled: true,
      targetCurrency: resolvedTarget,
      rate: liveRate,
      convertedAmount: convertedTotal,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, resolvedTarget, liveRate, convertedTotal]);

  const handleToggle = () => {
    const nextEnabled = !enabled;
    if (nextEnabled) {
      onChange({
        enabled: true,
        targetCurrency: resolvedTarget,
        rate: liveRate,
        convertedAmount: convertedTotal,
      });
    } else {
      onChange({
        enabled: false,
        targetCurrency: '',
        rate: 0,
        convertedAmount: 0,
      });
    }
  };

  return (
    <div className="rounded-xl border border-sky-200/80 dark:border-sky-800/60 bg-sky-50/50 dark:bg-sky-950/20 p-3.5 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Globe2 className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
          <div>
            <span className="font-bold text-[#0F172A] dark:text-[#F8FAFC]">
              Convert Total Price To Another Currency (Optional)
            </span>
            <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
              {enabled
                ? 'Auto-calculating converted Total Price in real time. Both original & converted prices will be saved.'
                : `Keeping original currency (${cleanSrc}). Turn on Convert to also record converted Total Price in any global currency.`}
            </p>
          </div>
        </div>

        <label className="inline-flex items-center gap-2 cursor-pointer select-none shrink-0">
          <span className="text-[11px] font-semibold text-[#334155] dark:text-[#CBD5E1]">
            {enabled ? 'Convert ON' : 'Keep Original'}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            onClick={handleToggle}
            className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
              enabled ? 'bg-sky-600 dark:bg-sky-500' : 'bg-[#CBD5E1] dark:bg-[#334155]'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                enabled ? 'translate-x-4.5' : 'translate-x-1'
              }`}
            />
          </button>
        </label>
      </div>

      {enabled && (
        <div className="pt-2.5 border-t border-sky-200/70 dark:border-sky-800/50 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
            <div>
              <label className="block text-[11px] font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">
                Original Total Price ({cleanSrc})
              </label>
              <div className="ledger-input py-1.5 text-xs font-bold bg-white/80 dark:bg-[#0F172A]/70 tabular-nums">
                {cleanSrc} {safeAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">
                Convert To Currency (Global)
              </label>
              <select
                value={resolvedTarget}
                onChange={(e) => {
                  const nextDst = e.target.value;
                  const nextRate = getRate(cleanSrc, nextDst);
                  onChange({
                    enabled: true,
                    targetCurrency: nextDst,
                    rate: nextRate,
                    convertedAmount: Number((safeAmount * nextRate).toFixed(2)),
                  });
                }}
                className="ledger-input py-1.5 text-xs"
              >
                {currencies
                  .filter((code) => code !== cleanSrc)
                  .map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1">
                Converted Total Price ({resolvedTarget})
              </label>
              <div className="ledger-input py-1.5 text-xs font-bold text-sky-700 dark:text-sky-300 bg-white dark:bg-[#0F172A] border-sky-300 dark:border-sky-700 tabular-nums">
                {resolvedTarget} {convertedTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#475569] dark:text-[#94A3B8]">
            <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
              <span>Live Rate:</span>
              <strong className="text-[#0F172A] dark:text-[#F8FAFC]">
                1 {cleanSrc} = {liveRate} {resolvedTarget}
              </strong>
              <ArrowRight className="w-3 h-3 text-sky-500" />
              <span className="text-sky-700 dark:text-sky-300 font-semibold">
                {cleanSrc} {safeAmount.toFixed(2)} = {resolvedTarget} {convertedTotal.toFixed(2)}
              </span>
            </div>
            <button
              type="button"
              onClick={refresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-sky-300 dark:border-sky-700 hover:bg-sky-100 dark:hover:bg-sky-900/40 text-sky-700 dark:text-sky-300 font-semibold transition"
            >
              <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh Rate</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
