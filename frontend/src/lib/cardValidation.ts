/**
 * 文件说明：银行卡输入格式化与格式校验工具（支持卡号 4 位分组、13-19 位格式校验、MM/YY 有效期 10 年内未过期校验、3-4 位 CVV 与卡品牌识别）
 */

export function detectCardBrand(digits: string): string {
  const clean = digits.replace(/\D/g, '');
  if (/^4/.test(clean)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(clean)) return 'Mastercard';
  if (/^3[47]/.test(clean)) return 'American Express';
  if (/^62/.test(clean)) return 'UnionPay';
  return 'Visa';
}

export function formatCardNumberInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 19);
  if (/^3[47]/.test(digits)) {
    const p1 = digits.slice(0, 4);
    const p2 = digits.slice(4, 10);
    const p3 = digits.slice(10, 15);
    return [p1, p2, p3].filter(Boolean).join(' ');
  }
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

export function formatExpiryInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (digits.length >= 2) {
    let mm = Number(digits.slice(0, 2));
    if (mm > 12) mm = 12;
    if (digits.length >= 2 && mm === 0) mm = 1;
    const mmStr = String(mm).padStart(2, '0');
    return digits.length >= 3 ? `${mmStr}/${digits.slice(2)}` : mmStr;
  }
  return digits;
}

export function formatCvvInput(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 4);
}

// 仅校验银行卡号格式（13–19 位纯数字，不强制真实发卡行 Luhn，开发与生产通用）
export function isValidCardFormat(digits: string): boolean {
  const clean = digits.replace(/\D/g, '');
  return /^\d{13,19}$/.test(clean);
}

// 校验 MM/YY 是否格式正确、未过期且在未来 10 年真实发卡有效期内
export function isExpiryValidAndNotExpired(expiry: string): boolean {
  const m = expiry.trim().match(/^(0[1-9]|1[0-2])\/(\d{2})$/);
  if (!m) return false;
  const expMonth = Number(m[1]);
  const expYear = 2000 + Number(m[2]);
  const now = new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth() + 1;
  const notExpired = expYear > curYear || (expYear === curYear && expMonth >= curMonth);
  const withinMaxWindow = expYear <= curYear + 10;
  return notExpired && withinMaxWindow;
}
