/**
 * 文件说明：群组多人群账最优债务简化算法（Min-Cash-Flow Greedy Algorithm）
 * 将多人之间错综复杂的互相代垫记录压缩为最少次数的转账指令（例如 12 笔旅费压缩为 2 笔转账）。
 */

function simplifyGroupDebts(members = [], expenses = [], settlements = []) {
  // 1. 初始化每个成员的净余额（正数 = 应收回，负数 = 应支付）
  const balanceMap = new Map();
  const paidMap = new Map();
  const shareMap = new Map();
  const memberById = new Map();

  for (const m of members) {
    balanceMap.set(m.id, 0);
    paidMap.set(m.id, 0);
    shareMap.set(m.id, 0);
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

    const perHead = amt / participants.length;
    for (const pid of participants) {
      balanceMap.set(pid, balanceMap.get(pid) - perHead);
      shareMap.set(pid, shareMap.get(pid) + perHead);
    }
  }

  // 3. 扣除已完成结算的转账记录
  for (const st of settlements) {
    const amt = Number(st.amount || 0);
    if (amt <= 0) continue;
    if (balanceMap.has(st.from_member_id)) {
      balanceMap.set(st.from_member_id, balanceMap.get(st.from_member_id) + amt);
    }
    if (balanceMap.has(st.to_member_id)) {
      balanceMap.set(st.to_member_id, balanceMap.get(st.to_member_id) - amt);
    }
  }

  // 4. 构建成员明细余额表与债务人/债权人队列
  const memberBalances = [];
  const debtors = [];
  const creditors = [];

  for (const m of members) {
    const net = Number((balanceMap.get(m.id) || 0).toFixed(2));
    memberBalances.push({
      member_id: m.id,
      member_name: m.member_name,
      email: m.email || '',
      total_paid: Number((paidMap.get(m.id) || 0).toFixed(2)),
      total_share: Number((shareMap.get(m.id) || 0).toFixed(2)),
      net_balance: net,
    });
    if (net < -0.01) {
      debtors.push({ member: m, amount: Math.abs(net) });
    } else if (net > 0.01) {
      creditors.push({ member: m, amount: net });
    }
  }

  // 5. 贪心匹配最大债务人与最大债权人，得到最少转账次数的最优清账计划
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
