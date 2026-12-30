/**
 * 文件说明：系统基础字典数据查询层（统一 categories 表支持 module 区分、Payment Method、Currency、LHDN Tag）
 */

const pool = require('../../config/db');
const { seedDefaultMasterDataForUser } = require('./migration');

// 1. 允许操作的字典表配置（防止 SQL 注入）
const MASTER_TABLES = {
  categories: {
    table: 'categories',
    searchCols: ['name', 'module'],
    orderBy: 'module ASC, is_system_default DESC, name ASC',
  },
  payment_methods: {
    table: 'payment_methods',
    searchCols: ['name'],
    orderBy: 'is_system_default DESC, name ASC',
  },
  currencies: {
    table: 'currencies',
    searchCols: ['code', 'name'],
    orderBy: 'is_system_default DESC, code ASC',
  },
  lhdn_tax_tags: {
    table: 'lhdn_tax_tags',
    searchCols: ['tag_key', 'label'],
    orderBy: 'is_system_default DESC, annual_cap_myr ASC, tag_key ASC',
  },
};

// 2. 查询字典列表（严格按 user_id 隔离，categories 支持按 module 筛选）
async function listMasterItems(type, userId, { search = '', onlyDefault = 'all', module = 'all' } = {}) {
  const cfg = MASTER_TABLES[type];
  if (!cfg) throw new Error('Invalid master data type.');

  const params = [userId];
  const conditions = ['user_id = $1'];

  if (type === 'categories' && module && module !== 'all') {
    params.push(String(module).trim().toLowerCase());
    conditions.push(`LOWER(module) = $${params.length}`);
  }

  if (onlyDefault === 'default') {
    conditions.push('is_system_default = TRUE');
  } else if (onlyDefault === 'custom') {
    conditions.push('is_system_default = FALSE');
  }

  if (search && search.trim()) {
    params.push(`%${search.trim()}%`);
    const idx = params.length;
    const orParts = cfg.searchCols.map((c) => `${c} ILIKE $${idx}`);
    conditions.push(`(${orParts.join(' OR ')})`);
  }

  const sql = `
    SELECT * FROM ${cfg.table}
    WHERE ${conditions.join(' AND ')}
    ORDER BY ${cfg.orderBy}
  `;
  let { rows } = await pool.query(sql, params);

  // 若该用户在该基础字典表尚未初始化系统默认数据（例如直接 SQL 建号），自动补齐默认字典并重新查询
  if (rows.length === 0 && !search.trim() && onlyDefault !== 'custom' && userId) {
    const cntRes = await pool.query(`SELECT COUNT(*)::int AS cnt FROM ${cfg.table} WHERE user_id = $1`, [userId]);
    if (Number(cntRes.rows[0]?.cnt || 0) === 0) {
      await seedDefaultMasterDataForUser(userId);
      const retry = await pool.query(sql, params);
      rows = retry.rows;
    }
  }
  return rows;
}

// 3. 按 ID 查询单条记录
async function getMasterItemById(type, id, userId) {
  const cfg = MASTER_TABLES[type];
  if (!cfg) throw new Error('Invalid master data type.');

  const { rows } = await pool.query(
    `SELECT * FROM ${cfg.table}
     WHERE id = $1 AND user_id = $2
     LIMIT 1`,
    [id, userId]
  );
  return rows[0] || null;
}

// 4. 新增字典记录（严格绑定当前用户 user_id）
async function createMasterItem(type, userId, payload, isSystemDefault = false) {
  if (type === 'categories') {
    const { rows } = await pool.query(
      `INSERT INTO categories (user_id, name, module, is_system_default)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [userId, payload.name, payload.module || 'expense', isSystemDefault]
    );
    return rows[0];
  }

  if (type === 'payment_methods') {
    const { rows } = await pool.query(
      `INSERT INTO payment_methods (user_id, name, is_system_default)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [userId, payload.name, isSystemDefault]
    );
    return rows[0];
  }

  if (type === 'currencies') {
    const { rows } = await pool.query(
      `INSERT INTO currencies (user_id, code, name, symbol, is_system_default)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [userId, payload.code, payload.name, payload.symbol, isSystemDefault]
    );
    return rows[0];
  }

  if (type === 'lhdn_tax_tags') {
    const { rows } = await pool.query(
      `INSERT INTO lhdn_tax_tags (user_id, tag_key, label, annual_cap_myr, is_system_default)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [userId, payload.tag_key, payload.label, payload.annual_cap_myr, isSystemDefault]
    );
    return rows[0];
  }

  throw new Error('Invalid master data type.');
}

// 5. 更新字典记录
async function updateMasterItem(type, id, payload) {
  if (type === 'categories') {
    const { rows } = await pool.query(
      `UPDATE categories SET name = $1, module = $2, updated_at = NOW() WHERE id = $3 RETURNING *`,
      [payload.name, payload.module || 'expense', id]
    );
    return rows[0] || null;
  }

  if (type === 'payment_methods') {
    const { rows } = await pool.query(
      `UPDATE payment_methods SET name = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
      [payload.name, id]
    );
    return rows[0] || null;
  }

  if (type === 'currencies') {
    const { rows } = await pool.query(
      `UPDATE currencies SET code = $1, name = $2, symbol = $3, updated_at = NOW() WHERE id = $4 RETURNING *`,
      [payload.code, payload.name, payload.symbol, id]
    );
    return rows[0] || null;
  }

  if (type === 'lhdn_tax_tags') {
    const { rows } = await pool.query(
      `UPDATE lhdn_tax_tags SET tag_key = $1, label = $2, annual_cap_myr = $3, updated_at = NOW() WHERE id = $4 RETURNING *`,
      [payload.tag_key, payload.label, payload.annual_cap_myr, id]
    );
    return rows[0] || null;
  }

  throw new Error('Invalid master data type.');
}

// 6. 删除字典记录
async function deleteMasterItem(type, id) {
  const cfg = MASTER_TABLES[type];
  if (!cfg) throw new Error('Invalid master data type.');

  const { rowCount } = await pool.query(`DELETE FROM ${cfg.table} WHERE id = $1`, [id]);
  return rowCount > 0;
}

// 7. 一次性返回 Expense 表单所需的全部 DB 下拉数据（categories 仅取 module='expense'）
async function getExpenseDropdownOptions(userId) {
  const [categories, payment_methods, currencies, lhdn_tax_tags] = await Promise.all([
    listMasterItems('categories', userId, { module: 'expense' }),
    listMasterItems('payment_methods', userId),
    listMasterItems('currencies', userId),
    listMasterItems('lhdn_tax_tags', userId),
  ]);

  return {
    categories,
    payment_methods,
    currencies,
    lhdn_tax_tags,
  };
}

module.exports = {
  listMasterItems,
  getMasterItemById,
  createMasterItem,
  updateMasterItem,
  deleteMasterItem,
  getExpenseDropdownOptions,
};
