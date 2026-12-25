/**
 * 文件说明：多币种实时汇率接口控制器（支持查看全币种汇率表与实时双向换算）
 */

const { getLiveRates, convertCurrency } = require('../services/fx.service');

async function listRates(req, res) {
  try {
    const base = String(req.query.base || 'MYR').toUpperCase();
    const force = req.query.refresh === 'true' || req.query.refresh === '1';
    const data = await getLiveRates(base, force);
    return res.json(data);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

async function convert(req, res) {
  try {
    const amount = Number(req.query.amount ?? 1);
    const from = String(req.query.from || 'USD').toUpperCase();
    const to = String(req.query.to || 'MYR').toUpperCase();
    if (!Number.isFinite(amount) || amount < 0) {
      return res.status(400).json({ error: 'Amount Must Be A Valid Non-Negative Number.' });
    }
    const result = await convertCurrency(amount, from, to);
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

module.exports = { listRates, convert };
