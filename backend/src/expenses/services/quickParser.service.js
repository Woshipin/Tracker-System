/**
 * 文件说明：免费语音（Web Speech API）与 WhatsApp 文本快捷记账解析器（支持 EN / 中文 / BM 自动提取金额、币种、分类、支付方式与 LHDN 扣税标签）
 */

const { formatPgDate } = require('../../middleware/security');
const { convertToMyr } = require('../../fx/services/fx.service');

const CATEGORY_RULES = [
  { cat: 'dining', re: /(lunch|dinner|breakfast|coffee|latte|kopi|makan|nasi|ramen|sushi|cafe|tea|teh|food|restaurant|晚餐|午餐|早餐|咖啡|奶茶|吃饭|拉面|火锅|鸡饭|茶室)/i },
  { cat: 'groceries', re: /(grocer|supermarket|jaya|village|lotus|tesco|aeon|mydin|99 speedmart|买菜|超市|水果|牛奶|面包|pasar)/i },
  { cat: 'transport', re: /(grab|taxi|uber|petrol|fuel|petronas|shell|toll|tng|mrt|lrt|ktm|bus|parking|打车|加油|车费|过路费|停车|minyak|tambang)/i },
  { cat: 'utilities', re: /(tnb|tenaga|electric|water|syabas|unifi|wifi|internet|maxis|celcom|digi|indah water|电费|水费|网费|话费|bil)/i },
  { cat: 'health', re: /(clinic|hospital|doctor|dental|pharmacy|guardian|watsons|medicine|checkup|看病|药房|体检|牙科|klinik|ubat)/i },
  { cat: 'education', re: /(book|course|tuition|udemy|coursera|university|college|书|课程|学费|培训|buku|yuran)/i },
  { cat: 'shopping', re: /(shopee|lazada|uniqlo|zara|mall|shirt|shoes|laptop|phone|iphone|ipad|衣服|鞋子|电脑|手机|网购|beli)/i },
  { cat: 'entertainment', re: /(movie|cinema|gsc|tgv|netflix|spotify|game|concert|电影|游戏|娱乐|wayang)/i },
  { cat: 'travel', re: /(hotel|flight|airasia|mas|airbnb|trip|resort|机票|酒店|旅游|旅行|cuti|tiket)/i },
];

const PAYMENT_RULES = [
  { pm: 'duitnow', re: /(duitnow|qr|duit now)/i },
  { pm: 'e_wallet', re: /(tng|touch\s*n\s*go|grabpay|boost|shopeepay|ewallet|e-wallet|电子钱包)/i },
  { pm: 'cash', re: /(cash|tunai|现金)/i },
  { pm: 'bank_transfer', re: /(transfer|fpx|maybank|cimb|public bank|hong leong|转账|银行)/i },
  { pm: 'card', re: /(card|visa|master|credit|debit|刷卡|信用卡|kad)/i },
];

const LHDN_RULES = [
  { tag: 'lifestyle', re: /(book|laptop|tablet|smartphone|internet|unifi|wifi|书|电脑|手机|网费|buku)/i },
  { tag: 'sports_equipment', re: /(gym|badminton|running|racket|sport|fitness|健身|运动|球拍|sukan)/i },
  { tag: 'medical', re: /(clinic|hospital|doctor|dental|checkup|medical|体检|看病|医院|牙科|klinik)/i },
  { tag: 'education', re: /(course|tuition|degree|master|diploma|certification|学费|课程|培训|yuran)/i },
  { tag: 'ev_charging', re: /(ev charg|tesla|gentari|jomcharge|充电桩)/i },
  { tag: 'childcare', re: /(kindergarten|taska|tadika|childcare|幼儿园|托儿所)/i },
  { tag: 'domestic_tourism', re: /(hotel|resort|langkawi|penang|sabah|melaka|genting|cameron|国内旅游|酒店)/i },
];

// 1. 解析多语言自然语言记账文本（语音转文字或复制粘贴 WhatsApp 账单）
async function parseQuickTransactionText(rawText, entryType = 'expense') {
  const text = String(rawText || '').trim();
  const now = new Date();

  // 提取币种与金额（支持 RM 25.50 / SGD 12 / $18 / 38块 / 45元 / 120.50）
  let currency = 'MYR';
  let amount = 0;

  const currFirst = text.match(/\b(MYR|RM|SGD|USD|EUR|GBP|JPY|CNY|THB|AUD|IDR)\s*([0-9]+(?:\.[0-9]{1,2})?)/i);
  const symbolFirst = text.match(/(\$|S\$|¥|€|£)\s*([0-9]+(?:\.[0-9]{1,2})?)/);
  const suffixNum = text.match(/([0-9]+(?:\.[0-9]{1,2})?)\s*(RM|MYR|SGD|USD|CNY|JPY|THB|块|元|令吉|ringgit)/i);
  const bareNum = text.match(/([0-9]+(?:\.[0-9]{1,2})?)/);

  if (currFirst) {
    currency = currFirst[1].toUpperCase() === 'RM' ? 'MYR' : currFirst[1].toUpperCase();
    amount = Number(currFirst[2]);
  } else if (symbolFirst) {
    const sym = symbolFirst[1];
    currency = sym === 'S$' ? 'SGD' : sym === '¥' ? 'JPY' : sym === '€' ? 'EUR' : sym === '£' ? 'GBP' : 'USD';
    amount = Number(symbolFirst[2]);
  } else if (suffixNum) {
    const unit = suffixNum[2].toUpperCase();
    currency = ['RM', 'MYR', '块', '元', '令吉', 'RINGGIT'].includes(unit) ? 'MYR' : unit;
    amount = Number(suffixNum[1]);
  } else if (bareNum) {
    amount = Number(bareNum[1]);
  }

  // 提取分类
  let category = entryType === 'income' ? 'sales' : 'other';
  if (entryType === 'income') {
    if (/(salary|gaji|工资|薪水)/i.test(text)) category = 'salary';
    else if (/(freelance|project|外包|接单)/i.test(text)) category = 'freelance';
    else if (/(bonus|奖金|分红)/i.test(text)) category = 'bonus';
    else if (/(rent|sewa|房租)/i.test(text)) category = 'rental';
    else if (/(refund|退款)/i.test(text)) category = 'refund';
    else category = 'sales';
  } else {
    for (const rule of CATEGORY_RULES) {
      if (rule.re.test(text)) {
        category = rule.cat;
        break;
      }
    }
  }

  // 提取支付方式与 LHDN 税务标签
  let paymentMethod = 'duitnow';
  for (const rule of PAYMENT_RULES) {
    if (rule.re.test(text)) {
      paymentMethod = rule.pm;
      break;
    }
  }

  let taxReliefCategory = 'none';
  if (entryType === 'expense') {
    for (const rule of LHDN_RULES) {
      if (rule.re.test(text)) {
        taxReliefCategory = rule.tag;
        break;
      }
    }
  }

  // 清洗商品/商户名称
  let cleanName = text
    .replace(/\b(MYR|RM|SGD|USD|EUR|GBP|JPY|CNY|THB|AUD|IDR)\s*[0-9]+(?:\.[0-9]{1,2})?/gi, '')
    .replace(/(\$|S\$|¥|€|£)\s*[0-9]+(?:\.[0-9]{1,2})?/g, '')
    .replace(/[0-9]+(?:\.[0-9]{1,2})?\s*(RM|MYR|SGD|USD|块|元|令吉|ringgit)?/gi, '')
    .replace(/\b(spent|paid|bought|pay|via|with|by|using|cash|card|duitnow|tng|transfer|e-wallet|tunai|kad)\b/gi, '')
    .replace(/(刚才|今天|花了|买了|消费|支付|现金|刷卡|转账|用了|收款|卖了)/g, '')
    .replace(/[:：,，。!！?？]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  if (!cleanName || cleanName.length < 2) {
    cleanName = entryType === 'income' ? `${category} quick income` : `${category} quick expense`;
  }

  const fx = await convertToMyr(amount, currency);
  const today = formatPgDate(now);
  const timeStr = now.toTimeString().slice(0, 8);

  return {
    entry_type: entryType,
    item_name: cleanName.slice(0, 140),
    items_name: cleanName.slice(0, 140),
    income_name: cleanName.slice(0, 140),
    category,
    date: today,
    time: timeStr,
    payment_method: paymentMethod,
    currency,
    exchange_rate: fx.exchange_rate,
    base_amount_myr: fx.base_amount_myr,
    tax_relief_category: taxReliefCategory,
    original_total_price: Number(amount.toFixed(2)),
    total_tax: 0,
    total_price: Number(amount.toFixed(2)),
    total_amount: Number(amount.toFixed(2)),
    entry_source: 'voice_whatsapp',
    notes: `quick parsed from: ${text.slice(0, 180)}`,
    items_line: [
      {
        item_name: cleanName.slice(0, 140),
        items_name: cleanName.slice(0, 140),
        quantity: 1,
        original_price: Number(amount.toFixed(2)),
        tax: 0,
        total_price: Number(amount.toFixed(2)),
      },
    ],
  };
}

module.exports = { parseQuickTransactionText };
