/**
 * 文件说明：多币种免费实时汇率服务（优先调用免费免 Key 的 Frankfurter 与 Open ER-API，并缓存至 Redis/内存与 PostgreSQL）
 */

const pool = require('../../config/db');
const { cacheGet, cacheSet } = require('../../config/cache');

const SUPPORTED_CURRENCIES = ['MYR', 'USD', 'SGD', 'EUR', 'GBP', 'JPY', 'CNY', 'THB', 'AUD', 'IDR', 'HKD', 'KRW'];

// 离线/极端网络异常时的准确兜底基准汇率（1 MYR 对应各币种）
const FALLBACK_RATES_FROM_MYR = {
  MYR: 1.0,
  USD: 0.225,
  SGD: 0.302,
  EUR: 0.208,
  GBP: 0.178,
  JPY: 34.8,
  CNY: 1.63,
  THB: 7.72,
  AUD: 0.348,
  IDR: 3620.0,
  HKD: 1.75,
  KRW: 318.0,
};

// 1. 从数据库 currencies 表加载全部已启用币种代码（与默认列表合并）
async function getConfiguredCurrencyCodes() {
  try {
    const { rows } = await pool.query('SELECT DISTINCT UPPER(code) AS code FROM currencies');
    const codes = new Set(SUPPORTED_CURRENCIES);
    for (const r of rows) {
      if (r.code) codes.add(String(r.code).toUpperCase());
    }
    return Array.from(codes);
  } catch {
    return SUPPORTED_CURRENCIES;
  }
}

// 2. 拉取免费公开实时汇率接口（完全免费、无需付费 Key）
async function fetchExternalFreeRates(base = 'MYR', targetCodes = SUPPORTED_CURRENCIES) {
  if (process.env.NODE_ENV === 'test' || process.env.DISABLE_EXTERNAL_FX === 'true') {
    return null;
  }

  const endpoints = [
    {
      source: 'open_er_api_free',
      url: `https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`,
      extract: (json) => ({
        rates: json && json.rates ? json.rates : null,
        onlineUpdatedAt: json?.time_last_update_utc || null,
      }),
    },
    {
      source: 'frankfurter_ecb_free',
      url: `https://api.frankfurter.dev/v1/latest?base=${encodeURIComponent(base)}`,
      extract: (json) => ({
        rates: json && json.rates ? { [base]: 1, ...json.rates } : null,
        onlineUpdatedAt: json?.date || null,
      }),
    },
  ];

  for (const ep of endpoints) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(ep.url, { signal: controller.signal });
      if (!res.ok) continue;
      const json = await res.json();
      const { rates: rawRates, onlineUpdatedAt } = ep.extract(json);
      if (rawRates && typeof rawRates === 'object') {
        const filtered = {};
        for (const code of targetCodes) {
          if (code === base) {
            filtered[code] = 1;
          } else if (Number.isFinite(Number(rawRates[code])) && Number(rawRates[code]) > 0) {
            filtered[code] = Number(Number(rawRates[code]).toFixed(6));
          }
        }
        if (Object.keys(filtered).length >= 5) {
          return { rates: filtered, source: ep.source, onlineUpdatedAt };
        }
      }
    } catch {
      // 尝试下一个免费接口
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

// 2. 将最新汇率持久化到 PostgreSQL fx_rates_cache 表
async function saveRatesToDb(base, rates, source) {
  try {
    for (const [target, rate] of Object.entries(rates)) {
      await pool.query(
        `INSERT INTO fx_rates_cache (base_currency, target_currency, rate, source, fetched_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (base_currency, target_currency) DO UPDATE
         SET rate = EXCLUDED.rate, source = EXCLUDED.source, fetched_at = NOW()`,
        [base, target, rate, source]
      );
    }
  } catch {
    // 忽略缓存写入异常，不影响主流程
  }
}

// 3. 从基础 MYR 汇率派生任意基准货币的完整汇率表
function buildFallbackRates(base = 'MYR') {
  const b = String(base || 'MYR').toUpperCase();
  const basePerMyr = FALLBACK_RATES_FROM_MYR[b] || 1;
  const result = {};
  for (const code of SUPPORTED_CURRENCIES) {
    result[code] = Number(((FALLBACK_RATES_FROM_MYR[code] || 1) / basePerMyr).toFixed(6));
  }
  result[b] = 1;
  return result;
}

// 4. 获取最新汇率（缓存优先级：Redis/内存 6小时 -> 免费外网 API -> PostgreSQL 缓存 -> 本地兜底；forceRefresh 时强制实时拉取线上数据）
async function getLiveRates(base = 'MYR', forceRefresh = false) {
  const configuredCodes = await getConfiguredCurrencyCodes();
  const cleanBase = configuredCodes.includes(String(base || '').toUpperCase())
    ? String(base).toUpperCase()
    : 'MYR';
  const cacheKey = `fx:rates:${cleanBase}`;

  if (!forceRefresh) {
    const cached = await cacheGet(cacheKey);
    if (cached) return cached;
  }

  // 尝试免费实时 API
  const live = await fetchExternalFreeRates(cleanBase, configuredCodes);
  if (live) {
    const merged = { ...buildFallbackRates(cleanBase), ...live.rates, [cleanBase]: 1 };
    const payload = {
      base: cleanBase,
      rates: merged,
      source: live.source,
      online_updated_at: live.onlineUpdatedAt || new Date().toISOString(),
      fetched_at: new Date().toISOString(),
      supported_currencies: configuredCodes,
    };
    await cacheSet(cacheKey, payload, 6 * 3600);
    await saveRatesToDb(cleanBase, merged, live.source);
    return payload;
  }

  // 尝试读取 PostgreSQL 已持久化汇率
  try {
    const { rows } = await pool.query(
      'SELECT target_currency, rate, source, fetched_at FROM fx_rates_cache WHERE base_currency = $1',
      [cleanBase]
    );
    if (rows.length >= 5) {
      const dbRates = { ...buildFallbackRates(cleanBase) };
      for (const r of rows) {
        dbRates[r.target_currency] = Number(r.rate);
      }
      const payload = {
        base: cleanBase,
        rates: dbRates,
        source: `${rows[0].source}_db_cache`,
        fetched_at: rows[0].fetched_at,
        supported_currencies: SUPPORTED_CURRENCIES,
      };
      await cacheSet(cacheKey, payload, 3600);
      return payload;
    }
  } catch {
    // 走兜底汇率
  }

  const fallbackRates = buildFallbackRates(cleanBase);
  const payload = {
    base: cleanBase,
    rates: fallbackRates,
    source: 'local_reference_rates',
    fetched_at: new Date().toISOString(),
    supported_currencies: SUPPORTED_CURRENCIES,
  };
  await cacheSet(cacheKey, payload, 1800);
  await saveRatesToDb(cleanBase, fallbackRates, 'local_reference_rates');
  return payload;
}

// 5. 货币换算函数（返回精确汇率与换算后金额）
async function convertCurrency(amount, from = 'MYR', to = 'MYR') {
  const numAmount = Math.max(0, Number(amount) || 0);
  const src = String(from || 'MYR').trim().toUpperCase();
  const dst = String(to || 'MYR').trim().toUpperCase();

  if (src === dst) {
    return {
      amount: Number(numAmount.toFixed(2)),
      from: src,
      to: dst,
      rate: 1,
      converted_amount: Number(numAmount.toFixed(2)),
      source: 'identity',
    };
  }

  const data = await getLiveRates('MYR', false);
  const srcPerMyr = Number(data.rates[src] || FALLBACK_RATES_FROM_MYR[src] || 1);
  const dstPerMyr = Number(data.rates[dst] || FALLBACK_RATES_FROM_MYR[dst] || 1);
  const rate = Number((dstPerMyr / srcPerMyr).toFixed(6));
  const converted = Number((numAmount * rate).toFixed(2));

  return {
    amount: Number(numAmount.toFixed(2)),
    from: src,
    to: dst,
    rate,
    converted_amount: converted,
    source: data.source,
    fetched_at: data.fetched_at,
  };
}

// 6. 将任意外币金额换算为系统本位币 MYR（供支出/收入/群组消费写入时自动记录）
async function convertToMyr(amount, currency = 'MYR') {
  const res = await convertCurrency(amount, currency, 'MYR');
  return {
    exchange_rate: res.rate,
    base_amount_myr: res.converted_amount,
    source: res.source,
  };
}

module.exports = {
  SUPPORTED_CURRENCIES,
  getLiveRates,
  convertCurrency,
  convertToMyr,
};
