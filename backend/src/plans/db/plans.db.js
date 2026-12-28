/**
 * 文件说明：套餐模块数据库操作层（支持服务端筛选、无限自定义套餐 CRUD 与套餐级 allowed_pages 页面权限控制）
 */

const pool = require('../../config/db');
const { sanitizeAllowedPages, sanitizeAllowedFunctions } = require('../../services/entitlements.service');

// 1. 查询套餐列表（支持搜索和状态筛选）
async function listPlans({ search = '', status = '', includeInactive = true } = {}) {
  const params = [];
  const conditions = [];

  if (search && search.trim()) {
    params.push(`%${search.trim()}%`);
    const idx = params.length;
    conditions.push(`(name ILIKE $${idx} OR mapped_role ILIKE $${idx} OR tagline ILIKE $${idx})`);
  }
  if (status === 'Active' || includeInactive === false) {
    conditions.push('is_active = TRUE');
  } else if (status === 'Inactive') {
    conditions.push('is_active = FALSE');
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const { rows } = await pool.query(
    `SELECT * FROM plans ${where} ORDER BY sort_order ASC, monthly_price ASC, created_at ASC`,
    params
  );
  return rows;
}

// 2. 按 UUID 查询单个套餐
async function findPlanById(id) {
  const { rows } = await pool.query('SELECT * FROM plans WHERE id = $1 LIMIT 1', [id]);
  return rows[0] || null;
}

// 3. 更新套餐（支持同步修改 allowed_pages）
async function updatePlan(id, fields) {
  const cleanPages =
    fields.allowedPages !== undefined
      ? JSON.stringify(sanitizeAllowedPages(fields.allowedPages, { fallbackToAll: false }))
      : null;

  const { rows } = await pool.query(
    `UPDATE plans
     SET name = COALESCE($1, name),
         mapped_role = COALESCE($2, mapped_role),
         tagline = COALESCE($3, tagline),
         monthly_price = COALESCE($4, monthly_price),
         annual_price = COALESCE($5, annual_price),
         ai_monthly_limit = COALESCE($6, ai_monthly_limit),
         recommended = COALESCE($7, recommended),
         is_active = COALESCE($8, is_active),
         features = COALESCE($9, features),
         allowed_pages = COALESCE($10::jsonb, allowed_pages),
         updated_at = NOW()
     WHERE id = $11
     RETURNING *`,
    [
      fields.name ?? null,
      fields.mappedRole ?? null,
      fields.tagline ?? null,
      fields.monthlyPrice ?? null,
      fields.annualPrice ?? null,
      fields.aiMonthlyLimit ?? null,
      fields.recommended ?? null,
      fields.isActive ?? null,
      fields.features ? JSON.stringify(fields.features) : null,
      cleanPages,
      id,
    ]
  );
  return rows[0] || null;
}

// 3b. 快捷更新单个套餐的工作区页面权限列表
async function updatePlanAllowedPages(id, allowedPages) {
  const clean = sanitizeAllowedPages(allowedPages, { fallbackToAll: false });
  const { rows } = await pool.query(
    `UPDATE plans
     SET allowed_pages = $1::jsonb,
         updated_at = NOW()
     WHERE id = $2
     RETURNING *`,
    [JSON.stringify(clean), id]
  );
  return rows[0] || null;
}

async function updatePlanAllowedFunctions(id, allowedFunctions) {
  const clean = sanitizeAllowedFunctions(allowedFunctions, { fallbackToAll: false });
  const { rows } = await pool.query(
    `UPDATE plans
     SET allowed_functions = $1::jsonb,
         updated_at = NOW()
     WHERE id = $2
     RETURNING *`,
    [JSON.stringify(clean), id]
  );
  return rows[0] || null;
}

// 4. 新增无限自定义套餐（默认角色解耦 mapped_role = 'custom'，自带独立 allowed_pages）
async function createPlan(fields) {
  const slug =
    String(fields.slug || fields.name || 'plan')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') +
    '-' +
    Date.now().toString().slice(-4);

  const cleanPages = sanitizeAllowedPages(fields.allowedPages, { fallbackToAll: true });

  const { rows } = await pool.query(
    `INSERT INTO plans (slug, name, mapped_role, tagline, monthly_price, annual_price, ai_monthly_limit, recommended, is_active, features, allowed_pages, sort_order)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12)
     RETURNING *`,
    [
      slug,
      fields.name,
      fields.mappedRole || 'custom',
      fields.tagline || '',
      Number(fields.monthlyPrice || 0),
      Number(fields.annualPrice || 0),
      parseInt(String(fields.aiMonthlyLimit ?? 10), 10),
      Boolean(fields.recommended),
      fields.isActive !== undefined ? Boolean(fields.isActive) : true,
      JSON.stringify(Array.isArray(fields.features) ? fields.features : []),
      JSON.stringify(cleanPages),
      Number(fields.sortOrder || 99),
    ]
  );
  return rows[0];
}

// 5. 按 UUID 删除套餐
async function deletePlan(id) {
  const { rowCount } = await pool.query('DELETE FROM plans WHERE id = $1', [id]);
  return rowCount > 0;
}

module.exports = {
  listPlans,
  findPlanById,
  createPlan,
  updatePlan,
  updatePlanAllowedPages,
  updatePlanAllowedFunctions,
  deletePlan,
};
