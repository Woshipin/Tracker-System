/**
 * 文件说明：仪表盘页面（100% 实时读取 PostgreSQL 数据、服务端分页、Refresh 按钮与持久化 AI 聊天助手）
 */
'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  TrendingUp,
  TrendingDown,
  Wallet,
  Users,
  ArrowUpRight,
  Crown,
  ChevronDown,
  ChevronRight,
  Lock,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { AppShell } from '@/components/AppShell';
import { apiRequest } from '@/lib/api';
import { formatCurrency, formatDate, formatLabel } from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { useTheme } from '@/components/ThemeProvider';
import { PaginationBar } from '@/components/Pagination';
import { FilterBar } from '@/components/FilterBar';
import { RobotChatbot3D } from '@/components/RobotChatbot3D';
import { FloatingAiJumpButton } from '@/components/FloatingAiJumpButton';

const LIGHT_PIE_COLORS = ['#0F172A', '#334155', '#64748B', '#0F766E', '#475569', '#94A3B8', '#CBD5E1'];
const DARK_PIE_COLORS = ['#F8FAFC', '#38BDF8', '#2DD4BF', '#A78BFA', '#94A3B8', '#60A5FA', '#CBD5E1'];

function formatAxisCompact(val: number): string {
  if (val >= 1000) return `${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 1)}k`;
  return String(val);
}

export default function DashboardPage() {
  const { user, activeSubscription, effectivePlan, aiQuota, canAccessPage, refreshUser } = useAuth();
  const currentPlanName = activeSubscription?.planName || effectivePlan?.name || aiQuota?.planName || 'Free Plan';
  const canUseAi = canAccessPage('ai_analysis');
  const { showSuccess, showError } = useAlert();
  const { isDark } = useTheme();
  const pieColors = isDark ? DARK_PIE_COLORS : LIGHT_PIE_COLORS;
  const chartPrimary = isDark ? '#F8FAFC' : '#111827';
  const chartAccent = isDark ? '#2DD4BF' : '#0F766E';
  const chartGrid = isDark ? '#1E293B' : '#EEF2F6';
  const chartTick = isDark ? '#94A3B8' : '#64748B';
  const tooltipStyle = isDark
    ? { borderRadius: '10px', border: '1px solid #334155', backgroundColor: '#0F172A', color: '#F8FAFC', fontSize: '12px' }
    : { borderRadius: '10px', border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF', color: '#0F172A', fontSize: '12px' };

  // 1. 筛选与分页状态（默认展示当前月份的 From ~ To 区间，支持多选 Expense Category）
  const defaultDateRange = useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    const lastDay = new Date(y, m, 0).getDate();
    return {
      from: `${y}-${String(m).padStart(2, '0')}-01`,
      to: `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
    };
  }, []);
  const [startDate, setStartDate] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [endDate, setEndDate] = useState(() => {
    const now = new Date();
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  });
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [allExpenseCategories, setAllExpenseCategories] = useState<string[]>([]);
  const [catDropdownOpen, setCatDropdownOpen] = useState(false);
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [summary, setSummary] = useState<any>(null);
  const [chartMode, setChartMode] = useState<'combined' | 'expense'>('combined');
  const [recentExpanded, setRecentExpanded] = useState(true);

  useEffect(() => {
    apiRequest<{ items?: Array<{ name: string }> }>('/master/categories?module=expense')
      .then((res) => setAllExpenseCategories((res.items || []).map((c) => c.name)))
      .catch(() => {});
  }, []);

  // 2. 从后端实时读取 PostgreSQL 统计数据
  const loadDashboard = useCallback(
    async (showToast = false) => {
      if (!canAccessPage('dashboard')) {
        setLoading(false);
        return;
      }
      if (showToast) setRefreshing(true);
      try {
        const qs = new URLSearchParams();
        if (startDate) qs.set('startDate', startDate);
        if (endDate) qs.set('endDate', endDate);
        if (selectedCategories.length > 0) qs.set('categories', selectedCategories.join(','));
        qs.set('page', String(page));
        qs.set('limit', '25');

        const data = await apiRequest(`/dashboard/summary?${qs.toString()}`);
        setSummary(data);
        if (showToast) showSuccess('Dashboard Refreshed', 'Live Database Metrics Updated.');
      } catch (err: any) {
        showError('Dashboard Load Failed', err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [startDate, endDate, selectedCategories, page, canAccessPage, showError, showSuccess]
  );

  useEffect(() => {
    loadDashboard(false);
  }, [loadDashboard]);

  const cur = summary?.currency || user?.currency || 'MYR';
  const kpis = summary?.kpis || {
    totalIncome: 0,
    totalExpense: 0,
    netCashFlow: 0,
    savingsRate: 0,
    pendingSplitsAmount: 0,
    pendingSplitsCount: 0,
    overdueSplitsCount: 0,
  };

  const trendData = useMemo(() => {
    return (summary?.monthlyTrend || []).map((d: any) => ({
      ...d,
      net: Number(((d.income || 0) - (d.expense || 0)).toFixed(2)),
    }));
  }, [summary?.monthlyTrend]);

  const categories = useMemo(() => {
    const raw = summary?.categoryBreakdown || [];
    const total = raw.reduce((s: number, c: any) => s + Number(c.total || 0), 0);
    return raw.map((c: any) => ({
      ...c,
      label: formatLabel(c.category),
      pct: total > 0 ? Math.round((Number(c.total || 0) / total) * 100) : 0,
    }));
  }, [summary?.categoryBreakdown]);

  const recentRows = summary?.recentActivity || [];
  const recentPagination = summary?.recentPagination || { total: 0, page: 1, limit: 25, totalPages: 1 };

  return (
    <AppShell
      title="Dashboard"
      subtitle="Live PostgreSQL Income, Expense, Friend Splits & Persistent AI Financial Chatbot"
      requiredPageKey="dashboard"
    >
      <div className="space-y-4">
        {/* 3. 统一 From ~ To 日期筛选栏 + 刷新按钮 */}
        <FilterBar
          startDate={startDate}
          onStartDateChange={(v) => {
            setStartDate(v);
            setPage(1);
          }}
          endDate={endDate}
          onEndDateChange={(v) => {
            setEndDate(v);
            setPage(1);
          }}
          extraFilterSlot={
            <div className="relative">
              <button
                type="button"
                onClick={() => setCatDropdownOpen((v) => !v)}
                className="ledger-input py-2 px-3 text-xs flex items-center gap-1.5 min-w-[160px] justify-between"
              >
                <span className="truncate">
                  {selectedCategories.length === 0
                    ? 'Category: All'
                    : selectedCategories.length === 1
                    ? `Category: ${formatLabel(selectedCategories[0])}`
                    : `Categories (${selectedCategories.length})`}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
              </button>
              {catDropdownOpen && (
                <div className="absolute left-0 top-full mt-1.5 w-60 rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-white dark:bg-[#0F172A] shadow-xl p-2 z-30 space-y-1 max-h-64 overflow-y-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategories([]);
                      setPage(1);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-semibold ${
                      selectedCategories.length === 0
                        ? 'bg-[#111827] text-white dark:bg-white dark:text-[#0F172A]'
                        : 'hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B]'
                    }`}
                  >
                    All Categories
                  </button>
                  {allExpenseCategories.map((cat) => {
                    const checked = selectedCategories.includes(cat);
                    return (
                      <label
                        key={cat}
                        className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] cursor-pointer text-xs"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setSelectedCategories((prev) =>
                              prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
                            );
                            setPage(1);
                          }}
                          className="w-3.5 h-3.5 accent-[#111827]"
                        />
                        <span>{formatLabel(cat)}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          }
          onReset={() => {
            setStartDate(defaultDateRange.from);
            setEndDate(defaultDateRange.to);
            setSelectedCategories([]);
            setCatDropdownOpen(false);
            setPage(1);
          }}
          onRefresh={() => loadDashboard(true)}
          refreshing={refreshing}
        />

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="ledger-card p-4 h-24 animate-pulse" />
            ))}
          </div>
        ) : (
          <>
            {(user?.role === 'normal_user' || user?.role === 'premium_user') && !aiQuota?.isUnlimited && (
              <div className="ledger-card p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-gradient-to-r from-white via-[#F8FAFC] to-[#EEF2F6]">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#111827] to-[#3F3F46] text-white flex items-center justify-center shrink-0">
                    <Crown className="w-4 h-4" />
                  </div>
                  <div className="font-display font-bold text-xs sm:text-sm text-[#0F172A]">
                    {`Current Plan: ${currentPlanName} — Upgrade For More AI Credits & Modules`}
                  </div>
                </div>
                <Link href="/billing" className="btn-primary text-xs shrink-0 py-2">
                  <span>Explore Plans</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            )}

            {/* 4. 四大核心 KPI 指标卡 */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
              <div className="ledger-card ledger-card-hover p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                    Total Income
                  </span>
                  <TrendingUp className="w-4 h-4 text-[#059669]" />
                </div>
                <div className="font-display font-bold text-xl tabular-nums text-[#0F172A]">
                  {formatCurrency(kpis.totalIncome, cur)}
                </div>
                <div className="text-[11px] text-[#059669] font-medium">Live Database Inflows</div>
              </div>

              <div className="ledger-card ledger-card-hover p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                    Total Expense
                  </span>
                  <TrendingDown className="w-4 h-4 text-[#DC2626]" />
                </div>
                <div className="font-display font-bold text-xl tabular-nums text-[#0F172A]">
                  {formatCurrency(kpis.totalExpense, cur)}
                </div>
                <div className="text-[11px] text-[#64748B] font-medium">Manual &amp; AI Scanned</div>
              </div>

              <div className="ledger-card ledger-card-hover p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                    Net Cash Flow
                  </span>
                  <Wallet className="w-4 h-4 text-[#111827]" />
                </div>
                <div
                  className="font-display font-bold text-xl tabular-nums"
                  style={{ color: kpis.netCashFlow >= 0 ? (isDark ? '#F8FAFC' : '#0F172A') : (isDark ? '#F87171' : '#DC2626') }}
                >
                  {formatCurrency(kpis.netCashFlow, cur)}
                </div>
                <div className="text-[11px] text-[#475569] font-medium tabular-nums">
                  Savings Rate: {kpis.savingsRate}%
                </div>
              </div>

              <div className="ledger-card ledger-card-hover p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                    Unpaid Splits
                  </span>
                  <Users className="w-4 h-4 text-[#334155]" />
                </div>
                <div className="font-display font-bold text-xl tabular-nums text-[#0F172A]">
                  {formatCurrency(kpis.pendingSplitsAmount, cur)}
                </div>
                <Link
                  href="/splits"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#111827]"
                >
                  <span>
                    {kpis.pendingSplitsCount} Unpaid
                    {kpis.overdueSplitsCount > 0 ? ` (${kpis.overdueSplitsCount} Overdue 7d+)` : ''}
                  </span>
                  <ArrowUpRight className="w-3 h-3" />
                </Link>
              </div>
            </div>

            {/* 5. 收入与支出 6 个月趋势折线面积图 */}
            <div className="ledger-card p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display font-bold text-sm text-[#0F172A]">
                    Income Vs Expense Trend
                  </h2>
                  <p className="text-[11px] text-[#64748B]">
                    6-Month Cash Flow Trajectory From PostgreSQL
                  </p>
                </div>
                <div className="inline-flex rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setChartMode('combined')}
                    className={`px-2.5 py-1 rounded-md transition ${
                      chartMode === 'combined' ? 'bg-[#111827] text-white' : 'text-[#64748B]'
                    }`}
                  >
                    All Cash Flow
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartMode('expense')}
                    className={`px-2.5 py-1 rounded-md transition ${
                      chartMode === 'expense' ? 'bg-[#111827] text-white' : 'text-[#64748B]'
                    }`}
                  >
                    Expense Focus
                  </button>
                </div>
              </div>

              <div className="h-[250px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trendData} margin={{ top: 10, right: 12, left: -10, bottom: 0 }}>
                    <defs>
                      <linearGradient id="incomeTrail" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={chartPrimary} stopOpacity={isDark ? 0.34 : 0.26} />
                        <stop offset="60%" stopColor={chartPrimary} stopOpacity={0.07} />
                        <stop offset="100%" stopColor={chartPrimary} stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="expenseTrail" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={chartAccent} stopOpacity={isDark ? 0.34 : 0.28} />
                        <stop offset="65%" stopColor={chartAccent} stopOpacity={0.07} />
                        <stop offset="100%" stopColor={chartAccent} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartGrid} vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: chartTick }} axisLine={false} tickLine={false} />
                    <YAxis tickFormatter={formatAxisCompact} tick={{ fontSize: 11, fill: chartTick }} axisLine={false} tickLine={false} />
                    <Tooltip
                      formatter={(value: any, name: any) => [formatCurrency(Number(value), cur), name]}
                      contentStyle={tooltipStyle}
                    />
                    {chartMode === 'combined' && (
                      <Area
                        type="monotone"
                        dataKey="income"
                        name="Income"
                        stroke={chartPrimary}
                        strokeWidth={2.5}
                        fill="url(#incomeTrail)"
                        dot={{ r: 3.5, fill: isDark ? '#0F172A' : '#FFFFFF', stroke: chartPrimary, strokeWidth: 2 }}
                        isAnimationActive={false}
                      />
                    )}
                    <Area
                      type="monotone"
                      dataKey="expense"
                      name="Expense"
                      stroke={chartAccent}
                      strokeWidth={2.25}
                      fill="url(#expenseTrail)"
                      dot={{ r: 3, fill: isDark ? '#0F172A' : '#FFFFFF', stroke: chartAccent, strokeWidth: 2 }}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 6. 月度净现金流柱状图与支出分类环形图 */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
              <div className="ledger-card p-4 sm:p-5 xl:col-span-6 space-y-3">
                <div>
                  <h2 className="font-display font-bold text-sm text-[#0F172A]">Monthly Net Cash Flow</h2>
                  <p className="text-[11px] text-[#64748B]">Monthly Surplus After Expenses</p>
                </div>
                <div className="h-[220px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={trendData} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                      <defs>
                        <linearGradient id="netBarGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={chartPrimary} stopOpacity={0.95} />
                          <stop offset="100%" stopColor={isDark ? '#64748B' : '#64748B'} stopOpacity={0.5} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke={chartGrid} vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: chartTick }} axisLine={false} tickLine={false} />
                      <YAxis tickFormatter={formatAxisCompact} tick={{ fontSize: 11, fill: chartTick }} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={tooltipStyle} formatter={(value: any) => [formatCurrency(Number(value), cur), 'Net']} />
                      <Bar dataKey="net" name="Net Cash Flow" fill="url(#netBarGrad)" radius={[8, 8, 2, 2]} maxBarSize={36} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="ledger-card p-4 sm:p-5 xl:col-span-6 space-y-3">
                <div>
                  <h2 className="font-display font-bold text-sm text-[#0F172A]">Expense Category Mix</h2>
                  <p className="text-[11px] text-[#64748B]">Distribution &amp; Share By Category</p>
                </div>
                {categories.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                    <div className="sm:col-span-5 h-[200px] relative">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie data={categories} dataKey="total" nameKey="label" innerRadius={52} outerRadius={78} paddingAngle={3} isAnimationActive={false}>
                            {categories.map((_: any, i: number) => (
                              <Cell key={i} fill={pieColors[i % pieColors.length]} />
                            ))}
                          </Pie>
                          <Tooltip contentStyle={tooltipStyle} formatter={(value: any) => [formatCurrency(Number(value), cur), 'Spend']} />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                        <span className="text-[10px] font-semibold uppercase text-[#64748B]">Total</span>
                        <span className="text-xs font-bold tabular-nums text-[#0F172A]">
                          {formatCurrency(kpis.totalExpense, cur)}
                        </span>
                      </div>
                    </div>
                    <div className="sm:col-span-7 space-y-2 text-xs">
                      {categories.slice(0, 6).map((c: any, i: number) => (
                        <div key={c.category} className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-2 font-medium text-[#334155]">
                              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: pieColors[i % pieColors.length] }} />
                              <span>{c.label}</span>
                            </span>
                            <span className="font-semibold tabular-nums whitespace-nowrap">
                              {formatCurrency(c.total, cur)} ({c.pct}%)
                            </span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-[#F1F5F9] overflow-hidden">
                            <div className="h-full rounded-full" style={{ width: `${c.pct}%`, backgroundColor: pieColors[i % pieColors.length] }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[#64748B] py-12 text-center">No Expense Data In Database Yet.</p>
                )}
              </div>
            </div>

            {/* 7. 可折叠最近实时账本明细表（仅展示数据库真实 Expense 与 Income） */}
            <div className="ledger-card overflow-hidden">
              <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 bg-gradient-to-r from-white to-[#F8FAFC]">
                <button type="button" onClick={() => setRecentExpanded((v) => !v)} className="flex items-center gap-2 text-left">
                  {recentExpanded ? (
                    <ChevronDown className="w-4 h-4 text-[#0F172A]" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-[#64748B]" />
                  )}
                  <div>
                    <h2 className="font-display font-bold text-sm text-[#0F172A]">
                      Recent Ledger Activity ({recentPagination.total})
                    </h2>
                    <p className="text-[11px] text-[#64748B]">
                      Click Header To {recentExpanded ? 'Collapse' : 'Expand'} Table
                    </p>
                  </div>
                </button>
                <Link href="/expenses" className="btn-secondary py-1.5 px-3 text-xs">
                  Manage Expenses
                </Link>
              </div>

              {recentExpanded && (
                <>
                  <div className="overflow-x-auto border-t border-[#E5E7EB]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E5E7EB]">
                        <tr>
                          <th className="px-4 py-3 font-semibold whitespace-nowrap">No</th>
                          <th className="px-4 py-3 font-semibold whitespace-nowrap">Date</th>
                          <th className="px-4 py-3 font-semibold whitespace-nowrap">Items Name</th>
                          <th className="px-4 py-3 font-semibold whitespace-nowrap">Category</th>
                          <th className="px-4 py-3 font-semibold whitespace-nowrap">Type</th>
                          <th className="px-4 py-3 font-semibold whitespace-nowrap">Source</th>
                          <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F5F9]">
                        {recentRows.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="px-5 py-8 text-center text-[#64748B]">
                              No Ledger Activity Recorded Yet.
                            </td>
                          </tr>
                        ) : (
                          recentRows.map((row: any, idx: number) => (
                            <tr key={`${row.recordType}-${row.id}`} className="hover:bg-[#F8FAFC]">
                              <td className="px-4 py-3 font-mono font-semibold text-[#64748B] tabular-nums whitespace-nowrap">
                                {(recentPagination.page - 1) * recentPagination.limit + idx + 1}
                              </td>
                              <td className="px-4 py-3 tabular-nums text-[#64748B] whitespace-nowrap">
                                {formatDate(row.recordDate)}
                              </td>
                              <td className="px-4 py-3 font-semibold text-[#0F172A] break-words">
                                {formatLabel(row.title)}
                              </td>
                              <td className="px-4 py-3 text-[#334155] whitespace-nowrap">
                                {formatLabel(row.category)}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                <span
                                  className="px-2.5 py-0.5 rounded-full font-semibold"
                                  style={
                                    row.recordType === 'Income'
                                      ? isDark
                                        ? { background: 'rgba(16,185,129,0.2)', color: '#6EE7B7' }
                                        : { background: '#ECFDF5', color: '#065F46' }
                                      : isDark
                                      ? { background: 'rgba(239,68,68,0.2)', color: '#FCA5A5' }
                                      : { background: '#FEF2F2', color: '#991B1B' }
                                  }
                                >
                                  {row.recordType}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-[#475569] whitespace-nowrap">
                                {formatLabel(row.entrySource)}
                              </td>
                              <td
                                className="px-4 py-3 text-right font-bold tabular-nums whitespace-nowrap"
                                style={{
                                  color:
                                    row.recordType === 'Income'
                                      ? isDark
                                        ? '#34D399'
                                        : '#059669'
                                      : isDark
                                      ? '#F8FAFC'
                                      : '#0F172A',
                                }}
                              >
                                {row.recordType === 'Income' ? '+' : '-'}{' '}
                                {formatCurrency(row.amount, cur)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  <PaginationBar
                    page={recentPagination.page}
                    totalPages={recentPagination.totalPages}
                    totalItems={recentPagination.total}
                    pageSize={recentPagination.limit}
                    onPageChange={setPage}
                  />
                </>
              )}
            </div>

            {/* 8. 底部持久化 AI 财务聊天助手（受当前套餐 ai_analysis 权益控制，未解锁时优雅展示升级提示卡片且绝不触发 403） */}
            <div id="ai-chatbot-section" className="pb-20">
              {canUseAi ? (
                <RobotChatbot3D onQuotaUsed={refreshUser} onDataMutated={() => loadDashboard(false)} />
              ) : (
                <div className="ledger-card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#FEF2F2] text-[#EF4444] border border-[#FECACA] flex items-center justify-center shrink-0">
                      <Lock className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="font-display font-bold text-sm text-[#0F172A]">
                        AI Financial Analysis Locked
                      </div>
                      <p className="text-xs text-[#64748B] mt-0.5">
                        Upgrade Your Plan To Unlock AI Financial Analysis &amp; Chatbot.
                      </p>
                    </div>
                  </div>
                  <Link href="/billing" className="btn-primary text-xs shrink-0 py-2">
                    <span>View Subscription Plans</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              )}
            </div>
          </>
        )}
      </div>
      {canUseAi && <FloatingAiJumpButton targetId="ai-chatbot-section" label="AI Assistant" />}
    </AppShell>
  );
}
