/**
 * 文件说明：前端通用格式化工具（货币、日期、时间以及将后端小写文字转为前端首字母大写的 Title Case）
 */

// 1. 货币格式化
export function formatCurrency(amount: number | string, currency = 'MYR'): string {
  const num = Number(amount || 0);
  const symbol =
    currency === 'MYR'
      ? 'RM '
      : currency === 'USD'
      ? '$ '
      : currency === 'SGD'
      ? 'S$ '
      : currency === 'EUR'
      ? '€ '
      : currency === 'GBP'
      ? '£ '
      : currency === 'JPY' || currency === 'CNY'
      ? '¥ '
      : `${currency} `;
  return `${symbol}${num.toLocaleString('en-MY', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

// 2. 日期格式化（精准解析 YYYY-MM-DD 本地日历日期，杜绝跨时区或年份错乱）
export function formatDate(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const raw = String(dateStr).trim();
  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const d = isoMatch
    ? new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]))
    : new Date(raw);
  if (Number.isNaN(d.getTime())) return raw.slice(0, 10);
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

// 3. 日期时间格式化
export function formatDateTime(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return String(dateStr);
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// 4. 时间格式化（HH:MM:SS -> HH:MM）
export function formatTime(timeStr?: string | null): string {
  if (!timeStr) return '—';
  return String(timeStr).slice(0, 8);
}

// 5. 直接保留数据库原始内容显示，不做首字母大写转换
export function formatLabel(raw?: string | null): string {
  if (!raw) return '—';
  const trimmed = String(raw).trim();
  return trimmed.length > 0 ? trimmed : '—';
}

// 6. 获取当前自然月的 From ~ To 默认日期区间（YYYY-MM-01 至当月最后一天）
export function getCurrentMonthDateRange(): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const lastDay = new Date(y, m, 0).getDate();
  return {
    from: `${y}-${String(m).padStart(2, '0')}-01`,
    to: `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
  };
}
