/**
 * 文件说明：PostgreSQL 行级安全策略（Row-Level Security, RLS）自动配置脚本
 * 在数据库内核层强制隔离每个用户的私有账单、预算、周期规则、分账与聊天记录，彻底杜绝跨租户越权泄露。
 */

const pool = require('./db');

// 1. 需要开启 RLS 行级隔离的用户归属表定义
const RLS_TABLES = [
  { table: 'expense_record', condition: "user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid" },
  { table: 'income_records', condition: "user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid" },
  { table: 'friend_records', condition: "user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid" },
  {
    table: 'expense_splits',
    condition:
      "(owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid OR friend_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)",
  },
  { table: 'notifications', condition: "user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid" },
  { table: 'payment_cards', condition: "user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid" },
  { table: 'ai_chat_sessions', condition: "user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid" },
  { table: 'ai_chat_messages', condition: "user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid" },
  { table: 'ai_chat_feedback', condition: "user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid" },
  { table: 'ai_user_memories', condition: "user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid" },
  { table: 'budgets', condition: "user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid" },
  { table: 'recurring_rules', condition: "user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid" },
  { table: 'trip_groups', condition: "user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid" },
  { table: 'categories', condition: "user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid" },
  { table: 'payment_methods', condition: "user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid" },
  { table: 'currencies', condition: "user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid" },
  { table: 'lhdn_tax_tags', condition: "user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid" },
];

// 2. 开启 RLS 并创建幂等隔离策略 + 创建最小权限校验角色 tracker_rls_app
async function applyRowLevelSecurity() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 创建非超级用户应用角色（供生产环境开启严格 RLS 或集成测试验证数据库级隔离）
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tracker_rls_app') THEN
          CREATE ROLE tracker_rls_app NOLOGIN NOBYPASSRLS;
        END IF;
      END $$;
    `);
    await client.query('GRANT USAGE ON SCHEMA public TO tracker_rls_app;');

    for (const item of RLS_TABLES) {
      const existsRes = await client.query(
        `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1 LIMIT 1`,
        [item.table]
      );
      if (existsRes.rowCount === 0) continue;

      await client.query(`ALTER TABLE ${item.table} ENABLE ROW LEVEL SECURITY;`);
      await client.query(`DROP POLICY IF EXISTS rls_tenant_isolation_${item.table} ON ${item.table};`);

      // 允许当前会话对应的 user_id，或系统级 superadmin/admin 管理上下文访问
      const expr = `(${item.condition} OR current_setting('app.current_user_role', true) IN ('superadmin', 'admin'))`;
      await client.query(`
        CREATE POLICY rls_tenant_isolation_${item.table}
        ON ${item.table}
        USING (${expr})
        WITH CHECK (${expr});
      `);
      await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ${item.table} TO tracker_rls_app;`);
    }

    await client.query('COMMIT');
    console.log(`PostgreSQL Row-Level Security (RLS) active on ${RLS_TABLES.length} user tables.`);
    return { tablesProtected: RLS_TABLES.length };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { applyRowLevelSecurity, RLS_TABLES };
