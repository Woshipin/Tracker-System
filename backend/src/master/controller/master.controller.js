/**
 * 文件说明：系统基础字典控制器（支持 Category 区分 expense/income/friend、Payment Method、Currency、LHDN Tag 的增删改查，支持删除系统默认项）
 */

const masterDb = require('../db/master.db');
const { insertAuditLog } = require('../../audit/db/audit.db');
const { sendSafeError } = require('../../middleware/security');

const URL_TO_TYPE = {
  categories: 'categories',
  'payment-methods': 'payment_methods',
  currencies: 'currencies',
  'lhdn-tags': 'lhdn_tax_tags',
};

const TYPE_LABELS = {
  categories: 'Category',
  payment_methods: 'Payment Method',
  currencies: 'Currency (Live FX)',
  lhdn_tax_tags: 'Malaysia LHDN Tax Relief Tag',
};

const VALID_CATEGORY_MODULES = new Set(['expense', 'income', 'friend']);

function isAdminUser(user) {
  const role = String(user?.role || '').toLowerCase();
  return role === 'superadmin' || role === 'admin';
}

function validateAndNormalizePayload(type, body = {}) {
  if (type === 'categories') {
    const name = String(body.name || '').trim().toLowerCase().replace(/\s+/g, '_');
    const rawMod = String(body.module || 'expense').trim().toLowerCase();
    const mod = VALID_CATEGORY_MODULES.has(rawMod) ? rawMod : 'expense';
    if (!name) return { error: 'Category Name Is Required.' };
    return { data: { name, module: mod } };
  }

  if (type === 'payment_methods') {
    const name = String(body.name || '').trim().toLowerCase().replace(/\s+/g, '_');
    if (!name) return { error: `${TYPE_LABELS[type]} Name Is Required.` };
    return { data: { name } };
  }

  if (type === 'currencies') {
    const code = String(body.code || '').trim().toUpperCase();
    const name = String(body.name || '').trim().toLowerCase();
    const symbol = String(body.symbol || '').trim();
    if (!code || code.length < 2 || code.length > 10) {
      return { error: 'Currency Code (e.g. MYR, USD) Is Required.' };
    }
    if (!name) return { error: 'Currency Name Is Required.' };
    return { data: { code, name, symbol: symbol || code } };
  }

  if (type === 'lhdn_tax_tags') {
    const tag_key = String(body.tag_key || '').trim().toLowerCase().replace(/\s+/g, '_');
    const label = String(body.label || '').trim();
    const annual_cap_myr = Number(body.annual_cap_myr ?? 0);
    if (!tag_key) return { error: 'Tax Tag Key Is Required.' };
    if (!label) return { error: 'Tax Tag Label Is Required.' };
    if (!Number.isFinite(annual_cap_myr) || annual_cap_myr < 0) {
      return { error: 'Annual Cap (MYR) Must Be 0 Or Positive.' };
    }
    return { data: { tag_key, label, annual_cap_myr: Number(annual_cap_myr.toFixed(2)) } };
  }

  return { error: 'Invalid Master Data Type.' };
}

// 1. 一次性获取 Expense 页面所需全部 DB 下拉选项
async function getExpenseOptions(req, res) {
  try {
    const options = await masterDb.getExpenseDropdownOptions(req.user.id);
    return res.json(options);
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Load Expense Options.');
  }
}

// 2. 查询指定字典表列表（categories 支持 ?module=expense|income|friend）
async function listItems(req, res) {
  try {
    const type = URL_TO_TYPE[req.params.type];
    if (!type) return res.status(404).json({ error: 'Unknown Master Data Resource.' });

    const items = await masterDb.listMasterItems(type, req.user.id, {
      search: String(req.query.search || '').trim(),
      onlyDefault: String(req.query.filter || 'all'),
      module: String(req.query.module || 'all').trim().toLowerCase(),
    });
    return res.json({ items });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Load Master Data.');
  }
}

// 3. 新增字典记录
async function createItem(req, res) {
  try {
    const type = URL_TO_TYPE[req.params.type];
    if (!type) return res.status(404).json({ error: 'Unknown Master Data Resource.' });

    const { data, error } = validateAndNormalizePayload(type, req.body);
    if (error) return res.status(400).json({ error });

    const wantDefault = Boolean(req.body?.is_system_default) && isAdminUser(req.user);
    const created = await masterDb.createMasterItem(type, req.user.id, data, wantDefault);

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: TYPE_LABELS[type],
      action: 'Created',
      target: created.name || created.code || created.tag_key,
      details: `Created ${TYPE_LABELS[type]} (systemDefault=${created.is_system_default}).`,
    });

    return res.status(201).json({
      message: `${TYPE_LABELS[type]} Created Successfully.`,
      item: created,
    });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A Record With This Name Or Code Already Exists.' });
    }
    return sendSafeError(res, err, 'Failed To Create Master Data.');
  }
}

// 4. 更新字典记录（当前用户可编辑自己名下的记录含 System Default）
async function updateItem(req, res) {
  try {
    const type = URL_TO_TYPE[req.params.type];
    if (!type) return res.status(404).json({ error: 'Unknown Master Data Resource.' });

    const existing = await masterDb.getMasterItemById(type, req.params.id, req.user.id);
    if (!existing) return res.status(404).json({ error: 'Record Not Found.' });

    const { data, error } = validateAndNormalizePayload(type, req.body);
    if (error) return res.status(400).json({ error });

    const updated = await masterDb.updateMasterItem(type, existing.id, data);

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: TYPE_LABELS[type],
      action: 'Updated',
      target: updated.name || updated.code || updated.tag_key,
      details: `Updated ${TYPE_LABELS[type]} (${updated.id}).`,
    });

    return res.json({
      message: `${TYPE_LABELS[type]} Updated Successfully.`,
      item: updated,
    });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A Record With This Name Or Code Already Exists.' });
    }
    return sendSafeError(res, err, 'Failed To Update Master Data.');
  }
}

// 5. 删除字典记录（允许删除自己名下的所有记录，包括 System Default）
async function deleteItem(req, res) {
  try {
    const type = URL_TO_TYPE[req.params.type];
    if (!type) return res.status(404).json({ error: 'Unknown Master Data Resource.' });

    const existing = await masterDb.getMasterItemById(type, req.params.id, req.user.id);
    if (!existing) return res.status(404).json({ error: 'Record Not Found.' });

    await masterDb.deleteMasterItem(type, existing.id);

    await insertAuditLog({
      actorUserId: req.user.id,
      actor: `${req.user.fullName} (${req.user.email})`,
      role: req.user.role,
      module: TYPE_LABELS[type],
      action: 'Deleted',
      target: existing.name || existing.code || existing.tag_key,
      details: `Deleted ${TYPE_LABELS[type]} (${existing.id}).`,
    });

    return res.json({ message: `${TYPE_LABELS[type]} Deleted Successfully.` });
  } catch (err) {
    return sendSafeError(res, err, 'Failed To Delete Master Data.');
  }
}

module.exports = {
  getExpenseOptions,
  listItems,
  createItem,
  updateItem,
  deleteItem,
};
