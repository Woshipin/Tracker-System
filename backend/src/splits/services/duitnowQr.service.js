/**
 * 文件说明：免费本地 DuitNow EMVCo 支付二维码生成与 WhatsApp 催款分享链接工具（零外部付费 API）
 */

const QRCode = require('qrcode');

// 1. EMVCo TLV 编码辅助函数（Tag + 2位长度 + Value）
function tlv(tag, value) {
  const str = String(value || '');
  const len = String(str.length).padStart(2, '0');
  return `${tag}${len}${str}`;
}

// 2. 标准 EMVCo CRC-16/CCITT-FALSE 校验码计算
function crc16Ccitt(payload) {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i += 1) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

// 3. 构建符合马来西亚 DuitNow 标准的 EMVCo QR 报文字符串（含金额、收款人代理号与分账参考号）
function buildDuitNowEmvPayload({ proxyId, merchantName = 'Tracker System User', amount = 0, reference = '' }) {
  const cleanProxy = String(proxyId || '+60120000000').replace(/\s+/g, '').slice(0, 32);
  const cleanName = String(merchantName || 'Tracker User').replace(/[^A-Za-z0-9 ]/g, '').slice(0, 25) || 'Tracker User';
  const cleanRef = String(reference || 'SPLIT').replace(/[^A-Za-z0-9-]/g, '').slice(0, 20) || 'SPLIT';

  // Tag 26: Malaysia DuitNow Merchant Account Information (AID: A0000006150001)
  const merchantInfo = tlv('00', 'A0000006150001') + tlv('01', '01') + tlv('02', cleanProxy);
  const additionalData = tlv('01', cleanRef);

  const body =
    tlv('00', '01') + // Payload Format Indicator
    tlv('01', Number(amount) > 0 ? '12' : '11') + // 12 = Dynamic with fixed amount
    tlv('26', merchantInfo) +
    tlv('52', '0000') + // MCC
    tlv('53', '458') + // ISO 4217 Currency Code: 458 = MYR
    (Number(amount) > 0 ? tlv('54', Number(amount).toFixed(2)) : '') +
    tlv('58', 'MY') + // Country Code
    tlv('59', cleanName) +
    tlv('60', 'Kuala Lumpur') +
    tlv('62', additionalData) +
    '6304';

  return body + crc16Ccitt(body);
}

// 4. 生成 Base64 PNG 二维码图片与一键 WhatsApp 分享链接
async function generateSplitPaymentKit({
  split,
  ownerName,
  duitnowId,
  frontendBaseUrl = 'http://localhost:3000',
}) {
  const shareUrl = `${frontendBaseUrl.replace(/\/$/, '')}/pay/${split.share_token}`;
  const amount = Number(split.total_price || 0);
  const currency = String(split.currency || 'MYR').toUpperCase();
  const ref = `TS-${String(split.id || '').slice(0, 8).toUpperCase()}`;

  const emvPayload = buildDuitNowEmvPayload({
    proxyId: duitnowId || '+60127762531',
    merchantName: ownerName || 'Tracker User',
    amount,
    reference: ref,
  });

  const qrDataUrl = await QRCode.toDataURL(emvPayload, {
    width: 300,
    margin: 2,
    color: { dark: '#0F172A', light: '#FFFFFF' },
  });

  const waText = [
    `Hi ${split.friend_name || 'friend'}!`,
    `Shared bill reminder from ${ownerName || 'Tracker System App'}:`,
    `Item: ${split.items_name}`,
    `Amount Due: ${currency} ${amount.toFixed(2)}`,
    duitnowId ? `DuitNow ID: ${duitnowId}` : '',
    `View itemized bill & DuitNow QR: ${shareUrl}`,
  ]
    .filter(Boolean)
    .join('\n');

  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(waText)}`;

  return {
    share_token: split.share_token,
    share_url: shareUrl,
    duitnow_id: duitnowId || 'Not Configured (Default Demo Proxy)',
    reference: ref,
    emv_payload: emvPayload,
    qr_data_url: qrDataUrl,
    whatsapp_url: whatsappUrl,
  };
}

module.exports = {
  buildDuitNowEmvPayload,
  generateSplitPaymentKit,
};
