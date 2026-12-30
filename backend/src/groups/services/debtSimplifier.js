/**
 * 文件说明：群组多人群账最优债务简化算法（Min-Cash-Flow Greedy Algorithm）
 * 将多人之间错综复杂的互相代垫记录压缩为最少次数的转账指令（例如 12 笔旅费压缩为 2 笔转账）。
 */

function simplifyGroupDebts(members = [], expenses = [], settlements = []) {
  // 1. 初始化每个成员的净余额、垫付总额、分摊总额、已还总数（repaid）
  const balanceMap = new Map();
  const paidMap = new Map();
  const shareMap = new Map();
  const repaidMap = new Map();
  const memberById = new Map();

  for (const m of members) {
    balanceMap.set(m.id, 0);
    paidMap.set(m.id, 0);
    shareMap.set(m.id, 0);
    repaidMap.set(m.id, 0);
    memberById.set(m.id, m);
  }

  let totalGroupSpend = 0;

  // 2. 累加每笔群组支出的代垫人与分摊人金额（统一折算为群组本位 MYR）
  for (const exp of expenses) {
    const amt = Number(exp.base_amount_myr > 0 ? exp.base_amount_myr : exp.amount || 0);
    if (amt <= 0) continue;
    totalGroupSpend += amt;

    if (balanceMap.has(exp.paid_by_member_id)) {
      balanceMap.set(exp.paid_by_member_id, balanceMap.get(exp.paid_by_member_id) + amt);
      paidMap.set(exp.paid_by_member_id, paidMap.get(exp.paid_by_member_id) + amt);
    }

    const rawSplitIds = Array.isArray(exp.split_member_ids) ? exp.split_member_ids : [];
    const validSplitIds = rawSplitIds.filter((id) => balanceMap.has(id));
    const participants = validSplitIds.length > 0 ? validSplitIds : members.map((m) => m.id);
    if (participants.length === 0) continue;

    // 支持 Custom 指定金额分摊（按原始币种比例折算为本位金额）与 Equal 平分模式
    const customMap = exp.split_mode === 'custom' && exp.custom_splits && typeof exp.custom_splits === 'object' ? exp.custom_splits : null;
    const customSum = customMap
      ? participants.reduce((s, pid) => s + Math.max(0, Number(customMap[pid] || 0)), 0)
      : 0;

    if (customMap && customSum > 0) {
      for (const pid of participants) {
        const rawShare = Math.max(0, Number(customMap[pid] || 0));
        const shareAmt = (rawShare / customSum) * amt;
        balanceMap.set(pid, balanceMap.get(pid) - shareAmt);
        shareMap.set(pid, shareMap.get(pid) + shareAmt);
      }
    } else {
      const perHead = amt / participants.length;
      for (const pid of participants) {
        balanceMap.set(pid, balanceMap.get(pid) - perHead);
        shareMap.set(pid, shareMap.get(pid) + perHead);
      }
    }
  }

  // 3. 扣除已完成结算的转账记录并累计每个成员的「已还钱总数」
  for (const st of settlements) {
    const amt = Number(st.amount || 0);
    if (amt <= 0) continue;
    if (balanceMap.has(st.from_member_id)) {
      balanceMap.set(st.from_member_id, balanceMap.get(st.from_member_id) + amt);
      repaidMap.set(st.from_member_id, repaidMap.get(st.from_member_id) + amt);
    }
    if (balanceMap.has(st.to_member_id)) {
      balanceMap.set(st.to_member_id, balanceMap.get(st.to_member_id) - amt);
    }
  }

  // 4. 构建成员明细余额表（含还钱总数 total_repaid、欠钱总数 total_owed 与待收回 to_receive）
  const memberBalances = [];
  const debtors = [];
  const creditors = [];

  for (const m of members) {
    const net = Number((balanceMap.get(m.id) || 0).toFixed(2));
    const totalRepaid = Number((repaidMap.get(m.id) || 0).toFixed(2));
    const totalOwed = net < -0.01 ? Number(Math.abs(net).toFixed(2)) : 0;
    const toReceive = net > 0.01 ? net : 0;
    memberBalances.push({
      member_id: m.id,
      member_name: m.member_name,
      email: m.email || '',
      resolved_user_id: m.resolved_user_id || null,
      total_paid: Number((paidMap.get(m.id) || 0).toFixed(2)),
      total_share: Number((shareMap.get(m.id) || 0).toFixed(2)),
      total_repaid: totalRepaid,
      total_owed: totalOwed,
      to_receive: toReceive,
      net_balance: net,
    });
    if (net < -0.01) {
      debtors.push({ member: m, amount: Math.abs(net) });
    } else if (net > 0.01) {
      creditors.push({ member: m, amount: net });
    }
  }

  // 5. 贪心匹配最大债务人与最大债权人，得到最少转账次数的最优清账计划（附带收款人 user_id 用于权限控制）
  const simplifiedTransfers = [];
  let guard = 0;

  while (debtors.length > 0 && creditors.length > 0 && guard < 200) {
    guard += 1;
    debtors.sort((a, b) => b.amount - a.amount);
    creditors.sort((a, b) => b.amount - a.amount);

    const debtor = debtors[0];
    const creditor = creditors[0];
    const transferAmt = Number(Math.min(debtor.amount, creditor.amount).toFixed(2));

    if (transferAmt >= 0.01) {
      simplifiedTransfers.push({
        from_member_id: debtor.member.id,
        from_member_name: debtor.member.member_name,
        to_member_id: creditor.member.id,
        to_member_name: creditor.member.member_name,
        to_user_id: creditor.member.resolved_user_id || null,
        amount: transferAmt,
      });
    }

    debtor.amount = Number((debtor.amount - transferAmt).toFixed(2));
    creditor.amount = Number((creditor.amount - transferAmt).toFixed(2));

    if (debtor.amount < 0.01) debtors.shift();
    if (creditor.amount < 0.01) creditors.shift();
  }

  // 统计原本未经简化可能需要多少次两两结账
  const naiveTransferCount = expenses.reduce((sum, e) => {
    const cnt = Array.isArray(e.split_member_ids) ? e.split_member_ids.length : members.length;
    return sum + Math.max(0, cnt - 1);
  }, 0);

  return {
    total_group_spend: Number(totalGroupSpend.toFixed(2)),
    member_balances: memberBalances,
    simplified_transfers: simplifiedTransfers,
    transfers_saved: Math.max(0, naiveTransferCount - simplifiedTransfers.length),
  };
}

module.exports = { simplifyGroupDebts };
