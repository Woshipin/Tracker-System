/**
 * 文件说明：AI Function Calling 安全工具执行器（第二重 PostgreSQL RBAC 角色权限强制校验 + 24 个白名单财务工具 + 删除二次安全确认）
 * 所有写库操作严格限定当前登录用户 UUID，并自动写入 System Audit Logs。
 */

const pool = require('../config/db');
const expensesDb = require('../expenses/db/expenses.db');
const { normalizeExpensePayload, toExpenseDto } = require('../expenses/model/expenses.model');
const incomeDb = require('../income/db/income.db');
const { normalizeIncomePayload, toIncomeDto } = require('../income/model/income.model');
const { getDashboardData } = require('../dashboard/db/dashboard.db');
const splitsDb = require('../splits/db/splits.db');
const { toSplitDto } = require('../splits/model/splits.model');
const friendsDb = require('../friends/db/friends.db');
const { normalizeFriendPayload, toFriendDto } = require('../friends/model/friends.model');
const budgetsDb = require('../budgets/db/budgets.db');
const recurringDb = require('../recurring/db/recurring.db');
const groupsDb = require('../groups/db/groups.db');
const { buildAnnualReportData } = require('../reports/controller/reports.controller');
const subDb = require('../subscriptions/db/subscriptions.db');
const { detectCardBrand, toCardDto, toTransactionDto } = require('../subscriptions/model/subscriptions.model');
const { listPlans } = require('../plans/db/plans.db');
const { toPlanDto } = require('../plans/model/plans.model');
const notifDb = require('../notifications/db/notifications.db');
const authDb = require('../auth/db/auth.db');
const { sanitizeUser, normalizeUsername } = require('../auth/model/auth.model');
const { getUserAiQuotaStatus } = require('./gemini.service');
const { resolveUserPagePermissions } = require('./entitlements.service');
const { convertToMyr } = require('../fx/services/fx.service');
const { cacheDelPrefix } = require('../config/cache');
const { invalidateAuthCache } = require('../middleware/protect');
const { insertAuditLog } = require('../audit/db/audit.db');
const { isValidUuid, cleanLowerText, toMoney } = require('../middleware/security');

// 1. 严格白名单：工具名 -> 必需的 role_page_permissions.page_key
const TOOL_PAGE_MAP = {
  expense_add: 'expenses',
  expense_edit: 'expenses',
  expense_delete: 'expenses',
  expense_view: 'expenses',
  income_add: 'income',
  income_edit: 'income',
  income_delete: 'income',
  income_view: 'income',
  dashboard_analysis: 'dashboard',
  tag_friend: 'splits',
  friend_add: 'friends',
  friend_edit: 'friends',
  friend_delete: 'friends',
  payment_card_add: 'payment_cards',
  payment_card_edit: 'payment_cards',
  payment_card_delete: 'payment_cards',
  subscription_plans_analysis: 'billing',
  notification_review_message: 'notifications',
  profile_edit_update: 'profile',
  transaction_review: 'transactions',
  budgets_review: 'budgets',
  budget_set: 'budgets',
  recurring_bills_review: 'recurring',
  recurring_bill_add: 'recurring',
  group_trips_review: 'groups',
  tax_report_summary: 'reports',
};

// 2. 查询当前用户在数据库中的实时页面权限映射表（方案 B：同时校验系统角色与生效自定义套餐）
async function getUserAllowedPagesMap(userId, role) {
  const { pageMap } = await resolveUserPagePermissions(userId, role);
  return pageMap;
}

// 兼容旧签名（仅传 role 时退回角色查询）
async function getRoleAllowedPagesMap(role, userId = null) {
  if (userId) {
    return getUserAllowedPagesMap(userId, role);
  }
  const { rows } = await pool.query(
    'SELECT page_key, can_access FROM role_page_permissions WHERE role_key = $1',
    [role]
  );
  const map = {};
  for (const r of rows) {
    map[r.page_key] = Boolean(r.can_access);
  }
  return map;
}

// 3. 按 ID 或关键字定位用户的单笔支出
async function findUserExpense(userId, { id, match_name } = {}) {
  if (id && isValidUuid(id)) {
    return expensesDb.getExpenseById(id, userId);
  }
  const list = await expensesDb.listUserExpenses(userId, {
    search: String(match_name || '').trim(),
    page: 1,
    limit: 1,
  });
  return list.rows[0] || null;
}

// 4. 按 ID 或关键字定位用户的单笔收入
async function findUserIncome(userId, { id, match_name } = {}) {
  if (id && isValidUuid(id)) {
    return incomeDb.getIncomeById(id, userId);
  }
  const list = await incomeDb.listUserIncome(userId, {
    search: String(match_name || '').trim(),
    page: 1,
    limit: 1,
  });
  return list.rows[0] || null;
}

// 5. 按 ID 或名字定位用户的好友记录
async function findUserFriendRecord(userId, { id, match_name, friend_name } = {}) {
  if (id && isValidUuid(id)) {
    return friendsDb.findFriendRecordById(id, userId);
  }
  const kw = String(match_name || friend_name || '').trim();
  const list = await friendsDb.listFriendRecords(userId, { search: kw, page: 1, limit: 1 });
  return list.rows[0] || null;
}

// 6. 执行单个经过 RBAC 权限复验的白名单工具
async function executeAiToolCall(toolCall, user, allowedPages) {
  const name = String(toolCall?.name || '').trim();
  const args = toolCall?.arguments || {};

  // A. 检查是否在 20 个白名单工具内
  const requiredPage = TOOL_PAGE_MAP[name];
  if (!requiredPage) {
    await insertAuditLog({
      actorUserId: user.id,
      actor: `${user.fullName} (${user.email})`,
      role: user.role,
      module: 'AI Chat',
      action: 'Tool Blocked',
      target: name || 'unknown_tool',
      details: `Blocked non-allowlisted AI tool call: ${name}`,
    });
    return { name, ok: false, permissionDenied: true, error: 'This action is not permitted for AI Assistant.' };
  }

  // B. 强校验当前角色的数据库页面权限（防止任何越权调用）
  const hasPermission =
    requiredPage in allowedPages ? Boolean(allowedPages[requiredPage]) : user.role === 'superadmin';
  if (!hasPermission) {
    await insertAuditLog({
      actorUserId: user.id,
      actor: `${user.fullName} (${user.email})`,
      role: user.role,
      module: 'AI Chat',
      action: 'Permission Denied',
      target: `${name} (${requiredPage})`,
      details: `Role ${user.role} lacks permission for page ${requiredPage}.`,
    });
    return {
      name,
      ok: false,
      permissionDenied: true,
      error: `Role ${user.role} does not have permission for ${requiredPage}.`,
    };
  }

  try {
    // --- 1. EXPENSE ADD (支持单笔或批量写入多笔支出) ---
    if (name === 'expense_add') {
      const rawList = Array.isArray(args.expenses) && args.expenses.length > 0 ? args.expenses : [args];
      const saved = [];
      for (const item of rawList.slice(0, 20)) {
        const normalized = normalizeExpensePayload({
          ...item,
          entry_source: 'ai_chat',
          currency: item.currency || user.currency || 'MYR',
        });
        const fx = await convertToMyr(normalized.total_price, normalized.currency);
        normalized.exchange_rate = fx.exchange_rate;
        normalized.base_amount_myr = fx.base_amount_myr;
        const created = await expensesDb.createExpenseWithItems(user.id, normalized);
        saved.push(toExpenseDto(created));
      }
      await Promise.all([
        cacheDelPrefix(`dash:${user.id}`),
        cacheDelPrefix(`counts:${user.id}`),
        cacheDelPrefix(`exp_cnt:${user.id}`),
      ]);
      await insertAuditLog({
        actorUserId: user.id,
        actor: `${user.fullName} (${user.email})`,
        role: user.role,
        module: 'Expenses',
        action: 'AI Created',
        target: `${saved.length} Expense Record(s)`,
        details: `AI Function Calling inserted ${saved.length} expense(s): ${saved.map((e) => e.items_name).join(', ')}.`,
      });
      return { name, ok: true, mutatedModule: 'expenses', result: { expenses: saved, count: saved.length } };
    }

    // --- 2. EXPENSE VIEW ---
    if (name === 'expense_view') {
      const res = await expensesDb.listUserExpenses(user.id, {
        search: String(args.search || '').trim(),
        category: String(args.category || '').trim(),
        month: String(args.month || '').trim(),
        startDate: String(args.start_date || '').trim(),
        endDate: String(args.end_date || '').trim(),
        page: 1,
        limit: Math.min(Number(args.limit) || 10, 20),
      });
      return {
        name,
        ok: true,
        result: { expenses: res.rows.map(toExpenseDto), total: res.pagination.total },
      };
    }

    // --- 3. EXPENSE EDIT ---
    if (name === 'expense_edit') {
      const target = await findUserExpense(user.id, args);
      if (!target) {
        return { name, ok: false, error: 'Could not find a matching expense record to edit.' };
      }
      const nextPayload = normalizeExpensePayload({
        items_name: args.items_name || target.items_name,
        category: args.category || target.category,
        date: args.date || target.date,
        time: args.time || target.time,
        payment_method: args.payment_method || target.payment_method,
        entry_source: target.entry_source || 'manual',
        currency: args.currency || target.currency || user.currency || 'MYR',
        tax_relief_category: args.tax_relief_category || target.tax_relief_category || 'none',
        tax_rate: args.tax_rate !== undefined ? Number(args.tax_rate) : Number(target.tax_rate || 0),
        service_charge_rate:
          args.service_charge_rate !== undefined ? Number(args.service_charge_rate) : Number(target.service_charge_rate || 0),
        service_charge:
          args.service_charge !== undefined ? toMoney(args.service_charge) : toMoney(target.service_charge || 0),
        other_charges:
          args.other_charges !== undefined ? Number(args.other_charges) : Number(target.other_charges || 0),
        notes: args.notes !== undefined ? args.notes : target.notes,
        total_tax: args.total_tax !== undefined ? toMoney(args.total_tax) : toMoney(target.total_tax),
        total_price: args.total_price !== undefined ? toMoney(args.total_price) : toMoney(target.total_price),
        original_total_price:
          args.total_price !== undefined
            ? Math.max(0, toMoney(args.total_price) - (args.total_tax !== undefined ? toMoney(args.total_tax) : 0))
            : toMoney(target.original_total_price),
        items_line:
          args.total_price !== undefined
            ? [
                {
                  items_name: args.items_name || target.items_name,
                  quantity: 1,
                  original_price: Math.max(
                    0,
                    toMoney(args.total_price) - (args.total_tax !== undefined ? toMoney(args.total_tax) : 0)
                  ),
                  tax: args.total_tax !== undefined ? toMoney(args.total_tax) : 0,
                },
              ]
            : target.items_line || [],
      });
      const fx = await convertToMyr(nextPayload.total_price, nextPayload.currency);
      nextPayload.exchange_rate = fx.exchange_rate;
      nextPayload.base_amount_myr = fx.base_amount_myr;
      const updated = await expensesDb.updateExpenseWithItems(target.id, user.id, nextPayload);
      await Promise.all([
        cacheDelPrefix(`dash:${user.id}`),
        cacheDelPrefix(`counts:${user.id}`),
        cacheDelPrefix(`exp_cnt:${user.id}`),
      ]);
      await insertAuditLog({
        actorUserId: user.id,
        actor: `${user.fullName} (${user.email})`,
        role: user.role,
        module: 'Expenses',
        action: 'AI Updated',
        target: `Expense ${updated.items_name}`,
        details: `AI updated expense ${updated.id} to total ${updated.total_price}.`,
      });
      return { name, ok: true, mutatedModule: 'expenses', result: { expense: toExpenseDto(updated) } };
    }

    // --- 4. EXPENSE DELETE（confirmed === false 时返回二次确认预览，防模糊匹配误删）---
    if (name === 'expense_delete') {
      const target = await findUserExpense(user.id, args);
      if (!target) {
        return { name, ok: false, error: 'Could not find a matching expense record to delete.' };
      }
      if (args.confirmed === false) {
        return {
          name,
          ok: true,
          result: {
            requiresConfirmation: true,
            preview: {
              id: target.id,
              label: target.items_name,
              date: target.date,
              amount: Number(target.total_price || 0),
            },
          },
        };
      }
      await expensesDb.deleteExpense(target.id, user.id);
      await Promise.all([
        cacheDelPrefix(`dash:${user.id}`),
        cacheDelPrefix(`counts:${user.id}`),
        cacheDelPrefix(`exp_cnt:${user.id}`),
      ]);
      await insertAuditLog({
        actorUserId: user.id,
        actor: `${user.fullName} (${user.email})`,
        role: user.role,
        module: 'Expenses',
        action: 'AI Deleted',
        target: `Expense ${target.items_name}`,
        details: `AI deleted expense ${target.id}.`,
      });
      return { name, ok: true, mutatedModule: 'expenses', result: { deletedId: target.id, deletedName: target.items_name } };
    }

    // --- 5. INCOME ADD ---
    if (name === 'income_add') {
      const normalized = normalizeIncomePayload({
        ...args,
        currency: args.currency || user.currency || 'MYR',
      });
      const fx = await convertToMyr(normalized.total_amount, normalized.currency);
      normalized.exchange_rate = fx.exchange_rate;
      normalized.base_amount_myr = fx.base_amount_myr;
      const created = await incomeDb.createIncomeRecord(user.id, normalized);
      await Promise.all([
        cacheDelPrefix(`dash:${user.id}`),
        cacheDelPrefix(`counts:${user.id}`),
        cacheDelPrefix(`inc_cnt:${user.id}`),
      ]);
      await insertAuditLog({
        actorUserId: user.id,
        actor: `${user.fullName} (${user.email})`,
        role: user.role,
        module: 'Income',
        action: 'AI Created',
        target: `Income ${created.income_name}`,
        details: `AI recorded income ${created.income_name} (${created.total_amount}).`,
      });
      return { name, ok: true, mutatedModule: 'income', result: { income: toIncomeDto(created) } };
    }

    // --- 6. INCOME VIEW ---
    if (name === 'income_view') {
      const res = await incomeDb.listUserIncome(user.id, {
        search: String(args.search || '').trim(),
        category: String(args.category || '').trim(),
        page: 1,
        limit: Math.min(Number(args.limit) || 10, 20),
      });
      return { name, ok: true, result: { incomes: res.rows.map(toIncomeDto), total: res.pagination.total } };
    }

    // --- 7. INCOME EDIT ---
    if (name === 'income_edit') {
      const target = await findUserIncome(user.id, args);
      if (!target) {
        return { name, ok: false, error: 'Could not find a matching income record to edit.' };
      }
      const nextPayload = normalizeIncomePayload({
        income_name: args.income_name || target.income_name,
        category: args.category || target.category,
        reference: args.reference !== undefined ? args.reference : target.reference,
        date: target.date,
        time: target.time,
        currency: target.currency || user.currency || 'MYR',
        notes: args.notes !== undefined ? args.notes : target.notes,
        total_amount: args.total_amount !== undefined ? toMoney(args.total_amount) : toMoney(target.total_amount),
        items_line: args.total_amount !== undefined ? [] : target.items_line || [],
      });
      const fx = await convertToMyr(nextPayload.total_amount, nextPayload.currency);
      nextPayload.exchange_rate = fx.exchange_rate;
      nextPayload.base_amount_myr = fx.base_amount_myr;
      const updated = await incomeDb.updateIncomeRecord(target.id, user.id, nextPayload);
      await Promise.all([
        cacheDelPrefix(`dash:${user.id}`),
        cacheDelPrefix(`counts:${user.id}`),
        cacheDelPrefix(`inc_cnt:${user.id}`),
      ]);
      await insertAuditLog({
        actorUserId: user.id,
        actor: `${user.fullName} (${user.email})`,
        role: user.role,
        module: 'Income',
        action: 'AI Updated',
        target: `Income ${updated.income_name}`,
        details: `AI updated income ${updated.id} to ${updated.total_amount}.`,
      });
      return { name, ok: true, mutatedModule: 'income', result: { income: toIncomeDto(updated) } };
    }

    // --- 8. INCOME DELETE（confirmed === false 时返回二次确认预览）---
    if (name === 'income_delete') {
      const target = await findUserIncome(user.id, args);
      if (!target) {
        return { name, ok: false, error: 'Could not find a matching income record to delete.' };
      }
      if (args.confirmed === false) {
        return {
          name,
          ok: true,
          result: {
            requiresConfirmation: true,
            preview: {
              id: target.id,
              label: target.income_name,
              date: target.date,
              amount: Number(target.total_amount || 0),
            },
          },
        };
      }
      await incomeDb.deleteIncomeRecord(target.id, user.id);
      await Promise.all([
        cacheDelPrefix(`dash:${user.id}`),
        cacheDelPrefix(`counts:${user.id}`),
        cacheDelPrefix(`inc_cnt:${user.id}`),
      ]);
      await insertAuditLog({
        actorUserId: user.id,
        actor: `${user.fullName} (${user.email})`,
        role: user.role,
        module: 'Income',
        action: 'AI Deleted',
        target: `Income ${target.income_name}`,
        details: `AI deleted income ${target.id}.`,
      });
      return { name, ok: true, mutatedModule: 'income', result: { deletedId: target.id, deletedName: target.income_name } };
    }

    // --- 9. DASHBOARD ANALYSIS ---
    if (name === 'dashboard_analysis') {
      const data = await getDashboardData(user.id, {
        year: args.year || '',
        month: args.month || '',
        page: 1,
        limit: 10,
      });
      return { name, ok: true, result: data };
    }

    // --- 10. TAG FRIEND (Friend Splits & Tags) ---
    if (name === 'tag_friend') {
      const expense = await findUserExpense(user.id, {
        id: args.expense_id,
        match_name: args.expense_match,
      });
      if (!expense) {
        return { name, ok: false, error: 'Could not find a matching expense to split with your friend.' };
      }
      const friendQuery = String(args.friend_name || '').trim();
      if (!friendQuery) {
        return { name, ok: false, error: 'Please specify which friend you would like to tag.' };
      }

      // 先从系统注册用户中匹配好友（可收到站内通知），若无则按好友姓名创建记录
      const friendUserRes = await pool.query(
        `SELECT id, full_name, username, email
         FROM users
         WHERE id <> $1 AND (LOWER(full_name) LIKE LOWER($2) OR LOWER(username) LIKE LOWER($2) OR LOWER(email) LIKE LOWER($2))
         LIMIT 1`,
        [user.id, `%${friendQuery}%`]
      );
      const friendUser = friendUserRes.rows[0] || null;
      const customAmt = Number(args.custom_amount || 0);
      const splitMode =
        args.split_mode === 'custom' || customAmt > 0
          ? 'custom'
          : args.split_mode === 'items'
          ? 'items'
          : 'full';
      const allItems = Array.isArray(expense.items_line) ? expense.items_line : [];
      let chosenItems = splitMode === 'custom' ? [] : allItems;
      if (splitMode === 'items' && Array.isArray(args.item_names) && args.item_names.length > 0) {
        const lowerWanted = args.item_names.map((s) => String(s).toLowerCase());
        const matched = allItems.filter((it) =>
          lowerWanted.some((w) => String(it.items_name || '').toLowerCase().includes(w))
        );
        if (matched.length > 0) chosenItems = matched;
      }

      const itemsLine = chosenItems.map((it) => ({
        expense_item_id: it.id,
        items_name: cleanLowerText(it.items_name, expense.items_name),
        quantity: Number(it.quantity || 1),
        original_price: toMoney(it.original_price),
        tax: toMoney(it.tax),
        total_price: toMoney(it.total_price),
      }));

      const origTotal =
        splitMode === 'custom' && customAmt > 0
          ? toMoney(customAmt)
          : itemsLine.length > 0
          ? Number(itemsLine.reduce((s, it) => s + it.original_price * it.quantity, 0).toFixed(2))
          : toMoney(expense.original_total_price);
      const taxTotal =
        splitMode === 'custom' && customAmt > 0
          ? 0
          : itemsLine.length > 0
          ? Number(itemsLine.reduce((s, it) => s + it.tax, 0).toFixed(2))
          : toMoney(expense.total_tax);
      const grandTotal =
        splitMode === 'custom' && customAmt > 0
          ? toMoney(customAmt)
          : itemsLine.length > 0
          ? Number(itemsLine.reduce((s, it) => s + it.total_price, 0).toFixed(2))
          : toMoney(expense.total_price);

      const created = await splitsDb.createSplit({
        expense_id: expense.id,
        owner_user_id: user.id,
        friend_user_id: friendUser ? friendUser.id : null,
        friend_name: cleanLowerText(friendUser ? friendUser.full_name : friendQuery),
        items_name: cleanLowerText(expense.items_name),
        category: cleanLowerText(expense.category, 'other'),
        payment_date: new Date().toISOString().slice(0, 10),
        payment_time: new Date().toTimeString().slice(0, 8),
        payment_method: cleanLowerText(args.payment_method || expense.payment_method, 'duitnow'),
        split_mode: splitMode,
        original_total_price: origTotal,
        total_tax: taxTotal,
        total_price: grandTotal,
        status: 'unpaid',
        items_line: itemsLine,
        currency: expense.currency || user.currency || 'MYR',
      });

      if (friendUser) {
        await notifDb.createNotification({
          userId: friendUser.id,
          type: 'split_tagged',
          title: 'Friend Tagged You To Pay',
          message: `${user.fullName} tagged you to pay RM ${grandTotal.toFixed(2)} for ${expense.items_name}.`,
          relatedId: created.id,
        });
      }

      await insertAuditLog({
        actorUserId: user.id,
        actor: `${user.fullName} (${user.email})`,
        role: user.role,
        module: 'Friend Splits',
        action: 'AI Tagged',
        target: `${created.friend_name} (${created.items_name})`,
        details: `AI created ${splitMode} split for ${created.friend_name} totaling ${grandTotal}.`,
      });
      await Promise.all([
        cacheDelPrefix(`dash:${user.id}`),
        cacheDelPrefix(`counts:${user.id}`),
        friendUser ? cacheDelPrefix(`counts:${friendUser.id}`) : Promise.resolve(),
      ]);
      return { name, ok: true, mutatedModule: 'splits', result: { split: toSplitDto(created) } };
    }

    // --- 11. FRIEND ADD ---
    if (name === 'friend_add') {
      const normalized = normalizeFriendPayload(args);
      const created = await friendsDb.createFriendRecord(user.id, normalized);
      await insertAuditLog({
        actorUserId: user.id,
        actor: `${user.fullName} (${user.email})`,
        role: user.role,
        module: 'Friend Records',
        action: 'AI Created',
        target: `Friend ${created.friend_name}`,
        details: `AI added friend record ${created.friend_name} (${created.category}, ${created.status}).`,
      });
      return { name, ok: true, mutatedModule: 'friends', result: { friend: toFriendDto(created) } };
    }

    // --- 12. FRIEND EDIT ---
    if (name === 'friend_edit') {
      const target = await findUserFriendRecord(user.id, args);
      if (!target) {
        return { name, ok: false, error: 'Could not find a matching friend record to edit.' };
      }
      const normalized = normalizeFriendPayload({
        friend_name: args.friend_name || target.friend_name,
        category: args.category || target.category,
        status: args.status || target.status,
        email: args.email !== undefined && args.email !== null ? args.email : target.email,
        phone: args.phone !== undefined && args.phone !== null ? args.phone : target.phone,
        notes: args.notes !== undefined && args.notes !== null ? args.notes : target.notes,
      });
      const updated = await friendsDb.updateFriendRecord(target.id, user.id, normalized);
      await insertAuditLog({
        actorUserId: user.id,
        actor: `${user.fullName} (${user.email})`,
        role: user.role,
        module: 'Friend Records',
        action: 'AI Updated',
        target: `Friend ${updated.friend_name}`,
        details: `AI updated friend ${updated.friend_name} (${updated.category}, ${updated.status}).`,
      });
      return { name, ok: true, mutatedModule: 'friends', result: { friend: toFriendDto(updated) } };
    }

    // --- 13. FRIEND DELETE（confirmed === false 时返回二次确认预览）---
    if (name === 'friend_delete') {
      const target = await findUserFriendRecord(user.id, args);
      if (!target) {
        return { name, ok: false, error: 'Could not find a matching friend record to delete.' };
      }
      if (args.confirmed === false) {
        return {
          name,
          ok: true,
          result: {
            requiresConfirmation: true,
            preview: {
              id: target.id,
              label: target.friend_name,
              date: target.record_date,
              amount: null,
            },
          },
        };
      }
      await friendsDb.deleteFriendRecord(target.id, user.id);
      await insertAuditLog({
        actorUserId: user.id,
        actor: `${user.fullName} (${user.email})`,
        role: user.role,
        module: 'Friend Records',
        action: 'AI Deleted',
        target: `Friend ${target.friend_name}`,
        details: `AI deleted friend record ${target.id}.`,
      });
      return { name, ok: true, mutatedModule: 'friends', result: { deletedId: target.id, deletedName: target.friend_name } };
    }

    // --- 14. PAYMENT CARD ADD ---
    if (name === 'payment_card_add') {
      const cleanName = String(args.cardholderName || user.fullName || '').trim();
      const digits = String(args.cardNumber || '').replace(/\D/g, '');
      const cleanExpiry = String(args.expiryDate || '').trim();
      const cleanCvv = String(args.cvv || '').replace(/\D/g, '');
      if (!cleanName || digits.length < 12 || !/^(0[1-9]|1[0-2])\/\d{2}$/.test(cleanExpiry) || cleanCvv.length < 3) {
        return {
          name,
          ok: false,
          error: 'Please provide Cardholder Name, 12-19 digit Card Number, Expiry (MM/YY), and 3-4 digit CVV to add a card.',
        };
      }
      const brand = detectCardBrand(digits);
      const last4 = digits.slice(-4);
      const created = await subDb.createCard(user.id, {
        cardholderName: cleanName,
        brand,
        cardLast4: last4,
        cardMasked: `•••• •••• •••• ${last4}`,
        expiryDate: cleanExpiry,
        isDefault: Boolean(args.isDefault),
        autoRenewConsent: args.autoRenewConsent !== false,
      });
      await insertAuditLog({
        actorUserId: user.id,
        actor: `${user.fullName} (${user.email})`,
        role: user.role,
        module: 'Payment Cards',
        action: 'AI Created',
        target: `${brand} •••• ${last4}`,
        details: `AI added masked payment card ending in ${last4}.`,
      });
      return { name, ok: true, mutatedModule: 'payment_cards', result: { card: toCardDto(created) } };
    }

    // --- 15. PAYMENT CARD EDIT ---
    if (name === 'payment_card_edit') {
      const cards = await subDb.getUserCards(user.id, {});
      const target =
        (args.id && isValidUuid(args.id) && cards.find((c) => c.id === args.id)) ||
        (args.cardLast4 && cards.find((c) => c.card_last4 === String(args.cardLast4).slice(-4))) ||
        cards[0];
      if (!target) {
        return { name, ok: false, error: 'No saved payment card found to edit.' };
      }
      const updated = await subDb.updateCard(target.id, user.id, {
        cardholderName: args.cardholderName ? String(args.cardholderName).trim() : undefined,
        expiryDate: args.expiryDate && /^(0[1-9]|1[0-2])\/\d{2}$/.test(String(args.expiryDate)) ? args.expiryDate : undefined,
        isDefault: args.isDefault,
        autoRenewConsent: args.autoRenewConsent,
      });
      await insertAuditLog({
        actorUserId: user.id,
        actor: `${user.fullName} (${user.email})`,
        role: user.role,
        module: 'Payment Cards',
        action: 'AI Updated',
        target: `${updated.brand} •••• ${updated.card_last4}`,
        details: `AI updated payment card ${updated.id}.`,
      });
      return { name, ok: true, mutatedModule: 'payment_cards', result: { card: toCardDto(updated) } };
    }

    // --- 16. PAYMENT CARD DELETE（confirmed === false 时返回二次确认预览）---
    if (name === 'payment_card_delete') {
      const cards = await subDb.getUserCards(user.id, {});
      const target =
        (args.id && isValidUuid(args.id) && cards.find((c) => c.id === args.id)) ||
        (args.cardLast4 && cards.find((c) => c.card_last4 === String(args.cardLast4).slice(-4))) ||
        cards[0];
      if (!target) {
        return { name, ok: false, error: 'No matching saved payment card found to delete.' };
      }
      if (args.confirmed === false) {
        return {
          name,
          ok: true,
          result: {
            requiresConfirmation: true,
            preview: {
              id: target.id,
              label: `${target.brand} •••• ${target.card_last4}`,
              date: target.expiry_date,
              amount: null,
            },
          },
        };
      }
      await subDb.deleteCard(target.id, user.id);
      await insertAuditLog({
        actorUserId: user.id,
        actor: `${user.fullName} (${user.email})`,
        role: user.role,
        module: 'Payment Cards',
        action: 'AI Deleted',
        target: `${target.brand} •••• ${target.card_last4}`,
        details: `AI removed payment card ending in ${target.card_last4}.`,
      });
      return {
        name,
        ok: true,
        mutatedModule: 'payment_cards',
        result: { deletedCard: `${target.brand} •••• ${target.card_last4}` },
      };
    }

    // --- 17. SUBSCRIPTION PLANS ANALYSIS ---
    if (name === 'subscription_plans_analysis') {
      const [plans, aiQuota, activeSub] = await Promise.all([
        listPlans({ includeInactive: false }),
        getUserAiQuotaStatus(user.id, user.role),
        subDb.getUserActiveSubscription(user.id),
      ]);
      return {
        name,
        ok: true,
        result: {
          plans: plans.map(toPlanDto),
          aiQuota,
          activeSubscription: activeSub ? { planName: activeSub.plan_name, billingCycle: activeSub.billing_cycle } : null,
        },
      };
    }

    // --- 18. NOTIFICATION REVIEW MESSAGE ---
    if (name === 'notification_review_message') {
      const [notifRes, overdue] = await Promise.all([
        notifDb.listUserNotifications(user.id, { page: 1, limit: Math.min(Number(args.limit) || 10, 20) }),
        splitsDb.listOverdueSplitsForUser(user.id),
      ]);
      return {
        name,
        ok: true,
        result: {
          notifications: notifRes.items,
          unreadCount: notifRes.unreadCount,
          overdue_splits: overdue.map(toSplitDto),
        },
      };
    }

    // --- 19. PROFILE EDIT AND UPDATE (严禁修改 role/status/password) ---
    if (name === 'profile_edit_update') {
      let cleanUsername = null;
      if (args.username) {
        cleanUsername = normalizeUsername(args.username);
        const dup = await authDb.findUserByUsername(cleanUsername);
        if (dup && dup.id !== user.id) {
          return { name, ok: false, error: 'That User Name is already taken.' };
        }
      }
      let cleanEmail = null;
      if (args.email) {
        cleanEmail = String(args.email).trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          return { name, ok: false, error: 'Please provide a valid Email.' };
        }
        const dup = await authDb.findUserByEmail(cleanEmail);
        if (dup && dup.id !== user.id) {
          return { name, ok: false, error: 'That Email is already in use.' };
        }
      }
      const updated = await authDb.updateUserProfile(user.id, {
        fullName: args.fullName ? String(args.fullName).trim() : null,
        username: cleanUsername,
        email: cleanEmail,
        phone: args.phone !== undefined ? String(args.phone).trim() : undefined,
        currency: args.currency ? String(args.currency).toUpperCase() : null,
      });
      await insertAuditLog({
        actorUserId: user.id,
        actor: `${updated.full_name} (${updated.email})`,
        role: updated.role,
        module: 'Profile',
        action: 'AI Updated',
        target: `Profile ${updated.email}`,
        details: `AI updated safe profile fields for ${updated.email}.`,
      });
      await invalidateAuthCache(user.id);
      return { name, ok: true, mutatedModule: 'profile', result: { user: sanitizeUser(updated) } };
    }

    // --- 20. TRANSACTION REVIEW ---
    if (name === 'transaction_review') {
      const txRes = await subDb.getUserTransactions(user.id, {
        page: 1,
        limit: Math.min(Number(args.limit) || 10, 20),
      });
      return {
        name,
        ok: true,
        result: {
          transactions: txRes.rows.map(toTransactionDto),
          total: txRes.pagination.total,
        },
      };
    }

    // --- 21. BUDGETS & PACE ALERTS REVIEW（只读聚合）---
    if (name === 'budgets_review') {
      const data = await budgetsDb.listBudgetsWithProgress(user.id, args.month || '');
      return { name, ok: true, result: data };
    }

    // --- 21b. BUDGET SET（创建或更新分类预算限额与预警阈值）---
    if (name === 'budget_set') {
      const limitVal = toMoney(args.monthly_limit);
      if (limitVal <= 0) {
        return { name, ok: false, error: 'Budget limit must be greater than 0.' };
      }
      const saved = await budgetsDb.upsertBudget(user.id, {
        category: cleanLowerText(args.category, 'dining'),
        period_type: cleanLowerText(args.period_type, 'monthly'),
        budget_month: args.budget_month || '',
        monthly_limit: limitVal,
        alert_threshold_pct: Math.min(100, Math.max(10, Number(args.alert_threshold_pct || 80))),
        notes: String(args.notes || '').trim(),
      });
      await insertAuditLog({
        actorUserId: user.id,
        actor: `${user.fullName} (${user.email})`,
        role: user.role,
        module: 'Budgets',
        action: 'AI Upserted',
        target: `Budget ${saved.category} (${saved.budget_month})`,
        details: `AI set ${saved.period_type} budget for ${saved.category} to ${saved.monthly_limit}.`,
      });
      return { name, ok: true, mutatedModule: 'budgets', result: { budget: saved } };
    }

    // --- 22. RECURRING BILLS & SUBSCRIPTION DETECTOR REVIEW（只读）---
    if (name === 'recurring_bills_review') {
      const [rules, candidates] = await Promise.all([
        recurringDb.listRules(user.id, { status: args.status || 'all' }),
        recurringDb.detectRecurringCandidates(user.id),
      ]);
      return { name, ok: true, result: { rules, candidates } };
    }

    // --- 22b. RECURRING BILL / FIXED INCOME ADD ---
    if (name === 'recurring_bill_add') {
      const amountVal = toMoney(args.amount);
      if (!args.rule_name || amountVal <= 0) {
        return { name, ok: false, error: 'Recurring rule name and positive amount are required.' };
      }
      const entryType = String(args.entry_type || 'expense').toLowerCase() === 'income' ? 'income' : 'expense';
      const created = await recurringDb.createRule(user.id, {
        rule_name: String(args.rule_name).trim(),
        entry_type: entryType,
        category: cleanLowerText(args.category, entryType === 'income' ? 'salary' : 'utilities'),
        amount: amountVal,
        currency: String(args.currency || user.currency || 'MYR').toUpperCase(),
        payment_method: cleanLowerText(args.payment_method, entryType === 'income' ? 'bank_transfer' : 'duitnow'),
        frequency: cleanLowerText(args.frequency, 'monthly'),
        next_run_date: args.next_run_date || new Date().toISOString().slice(0, 10),
        auto_create: true,
        status: 'active',
        notes: String(args.notes || '').trim(),
      });
      await insertAuditLog({
        actorUserId: user.id,
        actor: `${user.fullName} (${user.email})`,
        role: user.role,
        module: 'Recurring Bills',
        action: 'AI Created',
        target: `Recurring ${created.rule_name}`,
        details: `AI created ${created.entry_type} recurring rule ${created.rule_name} (${created.currency} ${created.amount}/${created.frequency}).`,
      });
      return { name, ok: true, mutatedModule: 'recurring', result: { rule: created } };
    }

    // --- 23. GROUP TRIPS & SMART DEBT SIMPLIFICATION REVIEW（只读）---
    if (name === 'group_trips_review') {
      const groups = await groupsDb.listGroups(user.id);
      return { name, ok: true, result: { groups } };
    }

    // --- 24. MALAYSIA LHDN TAX & ANNUAL REPORT SUMMARY（纯 SQL 聚合，零明细拉取）---
    if (name === 'tax_report_summary') {
      const data = await buildAnnualReportData(user.id, args.year || '', {
        expenseLimit: 0,
        incomeLimit: 0,
      });
      return {
        name,
        ok: true,
        result: {
          year: data.year,
          totals: data.totals,
          lhdn_breakdown: data.lhdn_breakdown,
        },
      };
    }

    return { name, ok: false, error: 'Unsupported tool.' };
  } catch (err) {
    return { name, ok: false, error: err.message };
  }
}

module.exports = {
  TOOL_PAGE_MAP,
  getUserAllowedPagesMap,
  getRoleAllowedPagesMap,
  executeAiToolCall,
};
