/**
 * 文件说明：老板专属 SaaS Overview 商业经营总览页面（与 Dashboard 同等级视觉设计：FilterBar、4+ 核心营收与用户指标卡、6个月趋势图、角色柱状图、套餐环形占比图、可折叠平台交易表含顺序 No 与老板专属 SaaS AI 顾问）
 */
'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Users,
  CreditCard,
  Sparkles,
  TrendingUp,
  Layers,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Crown,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { AppShell } from '@/components/AppShell';
import { apiRequest } from '@/lib/api';
import { formatCurrency, formatDateTime, getCurrentMonthDateRange } from '@/lib/format';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { useTheme } from '@/components/ThemeProvider';
import { FilterBar } from '@/components/FilterBar';
import { PaginationBar } from '@/components/Pagination';
import { RobotChatbot3D } from '@/components/RobotChatbot3D';
import { FloatingAiJumpButton } from '@/components/FloatingAiJumpButton';

const LIGHT_PIE_COLORS = ['#0F172A', '#334155', '#0F766E', '#64748B', '#94A3B8', '#CBD5E1'];
const DARK_PIE_COLORS = ['#F8FAFC', '#38BDF8', '#2DD4BF', '#A78BFA', '#94A3B8', '#60A5FA'];

function formatAxisCompact(val: number): string {
  if (val >= 1000) return `${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 1)}k`;
  return String(val);
}

export default function AdminOverviewPage() {
  const { canAccessPage, refreshUser } = useAuth();
  const { showSuccess, showError } = useAlert();
  const { isDark } = useTheme();

  const pieColors = isDark ? DARK_PIE_COLORS : LIGHT_PIE_COLORS;
  const chartPrimary = isDark ? '#F8FAFC' : '#111827';
  const chartAccent = isDark ? '#2DD4BF' : '#0F766E';
  const chartGrid = isDark ? '#1E293B' : '#EEF2F6';
  const chartTick = isDark ? '#94A3B8' : '#64748B';
  const tooltipStyle = isDark
    ? {
        borderRadius: '10px',
        border: '1px solid #334155',
        backgroundColor: '#0F172A',
        color: '#F8FAFC',
        fontSize: '12px',
      }
    : {
        borderRadius: '10px',
        border: '1px solid #E2E8F0',
        backgroundColor: '#FFFFFF',
        color: '#0F172A',
        fontSize: '12px',
      };

  // 1. 筛选、图表切换与分页状态
  const [year, setYear] = useState('');
  const [month, setMonth] = useState('');
  const [startDate, setStartDate] = useState(() => getCurrentMonthDateRange().from);
  const [endDate, setEndDate] = useState(() => getCurrentMonthDateRange().to);
  const [page, setPage] = useState(1);

  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [trendMode, setTrendMode] = useState<'revenue' | 'orders'>('revenue');
  const [barMode, setBarMode] = useState<'roles' | 'signups'>('roles');
  const [recentExpanded, setRecentExpanded] = useState(true);

  // 2. 从 PostgreSQL 实时加载老板级全平台 SaaS 统计数据
  const loadData = useCallback(
    async (showToast = false) => {
      if (!canAccessPage('admin_overview')) {
        setLoading(false);
        return;
      }
      if (showToast) setRefreshing(true);
      try {
        const qs = new URLSearchParams();
        if (year) qs.set('year', year);
        if (month) qs.set('month', month);
        if (startDate) qs.set('startDate', startDate);
        if (endDate) qs.set('endDate', endDate);
        qs.set('page', String(page));
        qs.set('limit', '15');

        const res = await apiRequest(`/subscriptions/admin/overview?${qs.toString()}`);
        setData(res);
        if (showToast) showSuccess('SaaS Overview Refreshed', 'Live Platform Metrics Synced With Database.');
      } catch (err: any) {
        if (err.status !== 403) showError('Overview Load Failed', err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [canAccessPage, year, month, startDate, endDate, page, showError, showSuccess]
  );

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  const metrics = data?.overview || {
    totalUsers: 0,
    activeUsers: 0,
    activePaidSubscribers: 0,
    totalRevenue: 0,
    paidTransactionsCount: 0,
    mrr: 0,
    arr: 0,
    paidConversionRate: 0,
    arpu: 0,
    savedAutoRenewCards: 0,
    totalAiCalls: 0,
  };

  const trendData = useMemo(() => data?.charts?.revenueTrend || [], [data?.charts?.revenueTrend]);
  const roleData = useMemo(() => data?.charts?.roleDistribution || [], [data?.charts?.roleDistribution]);

  const planDistribution = useMemo(() => {
    const raw = data?.charts?.planDistribution || [];
    const totalCount = raw.reduce((s: number, p: any) => s + Number(p.count || 0), 0);
    return raw.map((p: any) => ({
      ...p,
      pct: totalCount > 0 ? Math.round((Number(p.count || 0) / totalCount) * 100) : 0,
    }));
  }, [data?.charts?.planDistribution]);

  const totalPlanUsers = useMemo(
    () => planDistribution.reduce((s: number, p: any) => s + Number(p.count || 0), 0),
    [planDistribution]
  );
  const totalPlansCount = metrics.totalPlansCount ?? planDistribution.length;
  const chartPieSlices = useMemo(
    () => planDistribution.filter((p: any) => Number(p.count || 0) > 0),
    [planDistribution]
  );

  const txRows = data?.transactions || [];
  const txPagination = data?.transactionsPagination || { total: 0, page: 1, limit: 15, totalPages: 1 };

  return (
    <AppShell
      title="SaaS Overview"
      subtitle="Platform-Wide Analytics Across All Users, Subscriptions, Revenue & AI Usage"
      requiredPageKey="admin_overview"
    >
      <div className="space-y-4">
        {/* 3. 顶部日期筛选栏 + Refresh（与 Dashboard 样式 100% 统一） */}
        <FilterBar
          year={year}
          onYearChange={(v) => {
            setYear(v);
            setPage(1);
          }}
          month={month}
          onMonthChange={(v) => {
            setMonth(v);
            setPage(1);
          }}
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
          onReset={() => {
            setYear('');
            setMonth('');
            setStartDate('');
            setEndDate('');
            setPage(1);
          }}
          onRefresh={() => loadData(true)}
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
            {/* 4. 老板经营快报条（与 Dashboard 顶部横幅呼应） */}
            <div className="ledger-card p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-gradient-to-r from-white via-[#F8FAFC] to-[#EEF2F6]">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#111827] to-[#3F3F46] text-white flex items-center justify-center shrink-0">
                  <Crown className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-display font-bold text-xs sm:text-sm text-[#0F172A]">
                    Executive SaaS Pulse · MRR {formatCurrency(metrics.mrr, 'MYR')} · ARR {formatCurrency(metrics.arr, 'MYR')}
                  </div>
                  <div className="text-[11px] text-[#64748B]">
                    ARPU: {formatCurrency(metrics.arpu, 'MYR')} · Auto-Renew Cards: {metrics.savedAutoRenewCards} · Conversion: {metrics.paidConversionRate}%
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Link href="/admin/users" className="btn-secondary text-xs py-2">
                  <span>Manage Users</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </Link>
                <Link href="/admin/plans" className="btn-primary text-xs py-2">
                  <span>Plan &amp; AI Quotas</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>

            {/* 5. 四大核心老板 KPI 指标卡（与 Dashboard 4 列风格完全一致） */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
              <div className="ledger-card ledger-card-hover p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                    Total Revenue Earned
                  </span>
                  <TrendingUp className="w-4 h-4 text-[#059669]" />
                </div>
                <div className="font-display font-bold text-xl tabular-nums text-[#0F172A]">
                  {formatCurrency(metrics.totalRevenue, 'MYR')}
                </div>
                <div className="text-[11px] text-[#059669] font-medium tabular-nums">
                  {metrics.paidTransactionsCount} Paid Receipts · MRR {formatCurrency(metrics.mrr, 'MYR')}
                </div>
              </div>

              <div className="ledger-card ledger-card-hover p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                    Paid Subscribers
                  </span>
                  <Layers className="w-4 h-4 text-[#059669]" />
                </div>
                <div className="font-display font-bold text-xl tabular-nums text-[#0F172A]">
                  {metrics.activePaidSubscribers}
                </div>
                <Link
                  href="/admin/subscriptions"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#059669]"
                >
                  <span>Conversion Rate: {metrics.paidConversionRate}%</span>
                  <ArrowUpRight className="w-3 h-3" />
                </Link>
              </div>

              <div className="ledger-card ledger-card-hover p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                    Total Platform Users
                  </span>
                  <Users className="w-4 h-4 text-[#111827]" />
                </div>
                <div className="font-display font-bold text-xl tabular-nums text-[#0F172A]">
                  {metrics.totalUsers}
                </div>
                <div className="text-[11px] text-[#475569] font-medium tabular-nums">
                  {metrics.activeUsers} Active · {metrics.savedAutoRenewCards} Saved Cards
                </div>
              </div>

              <div className="ledger-card ledger-card-hover p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                    Platform AI Usage
                  </span>
                  <Sparkles className="w-4 h-4 text-[#334155]" />
                </div>
                <div className="font-display font-bold text-xl tabular-nums text-[#0F172A]">
                  {metrics.totalAiCalls}
                </div>
                <Link
                  href="/admin/audit"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#111827]"
                >
                  <CreditCard className="w-3 h-3" />
                  <span>All Platform AI Calls</span>
                  <ArrowUpRight className="w-3 h-3" />
                </Link>
              </div>
            </div>

            {/* 6. 连续 6 个月平台营收与订单增长趋势面积图（与 Dashboard 折线面积图同款设计） */}
            <div className="ledger-card p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display font-bold text-sm text-[#0F172A]">
                    Platform Subscription Revenue Trend
                  </h2>
                  <p className="text-[11px] text-[#64748B]">
                    6-Month Revenue Collected (MYR) &amp; Paid Orders From PostgreSQL
                  </p>
                </div>
                <div className="inline-flex rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setTrendMode('revenue')}
                    className={`px-2.5 py-1 rounded-md transition ${
                      trendMode === 'revenue' ? 'bg-[#111827] text-white' : 'text-[#64748B]'
                    }`}
                  >
                    Revenue (MYR)
                  </button>
                  <button
                    type="button"
                    onClick={() => setTrendMode('orders')}
                    className={`px-2.5 py-1 rounded-md transition ${
                      trendMode === 'orders' ? 'bg-[#111827] text-white' : 'text-[#64748B]'
                    }`}
                  >
                    Users &amp; Orders
                  </button>
                </div>
              </div>

              <div className="h-[250px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trendData} margin={{ top: 10, right: 12, left: -10, bottom: 0 }}>
                    <defs>
                      <linearGradient id="saasRevTrail" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={chartPrimary} stopOpacity={isDark ? 0.34 : 0.26} />
                        <stop offset="60%" stopColor={chartPrimary} stopOpacity={0.07} />
                        <stop offset="100%" stopColor={chartPrimary} stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="saasOrderTrail" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={chartAccent} stopOpacity={isDark ? 0.34 : 0.28} />
                        <stop offset="65%" stopColor={chartAccent} stopOpacity={0.07} />
                        <stop offset="100%" stopColor={chartAccent} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartGrid} vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: chartTick }} axisLine={false} tickLine={false} />
                    <YAxis tickFormatter={formatAxisCompact} tick={{ fontSize: 11, fill: chartTick }} axisLine={false} tickLine={false} />
                    <Tooltip
                      formatter={(value: any, name: any) => [
                        name === 'Revenue' ? formatCurrency(Number(value), 'MYR') : value,
                        name,
                      ]}
                      contentStyle={tooltipStyle}
                    />
                    {trendMode === 'revenue' ? (
                      <Area
                        type="monotone"
                        dataKey="revenue"
                        name="Revenue"
                        stroke={chartPrimary}
                        strokeWidth={2.5}
                        fill="url(#saasRevTrail)"
                        dot={{ r: 3.5, fill: isDark ? '#0F172A' : '#FFFFFF', stroke: chartPrimary, strokeWidth: 2 }}
                        isAnimationActive={false}
                      />
                    ) : (
                      <>
                        <Area
                          type="monotone"
                          dataKey="newUsers"
                          name="New Users"
                          stroke={chartPrimary}
                          strokeWidth={2.5}
                          fill="url(#saasRevTrail)"
                          dot={{ r: 3.5, fill: isDark ? '#0F172A' : '#FFFFFF', stroke: chartPrimary, strokeWidth: 2 }}
                          isAnimationActive={false}
                        />
                        <Area
                          type="monotone"
                          dataKey="txCount"
                          name="Paid Orders"
                          stroke={chartAccent}
                          strokeWidth={2.25}
                          fill="url(#saasOrderTrail)"
                          dot={{ r: 3, fill: isDark ? '#0F172A' : '#FFFFFF', stroke: chartAccent, strokeWidth: 2 }}
                          isAnimationActive={false}
                        />
                      </>
                    )}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 7. 双栏高级图表：左侧用户角色/新增柱状图 + 右侧套餐订阅环形占比图（与 Dashboard 完全对标） */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
              <div className="ledger-card p-4 sm:p-5 xl:col-span-6 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display font-bold text-sm text-[#0F172A]">
                      {barMode === 'roles' ? 'Users By Role' : 'Monthly New User Signups'}
                    </h2>
                    <p className="text-[11px] text-[#64748B]">
                      {barMode === 'roles'
                        ? 'Account Distribution Across All 5 Roles'
                        : '6-Month Registered Account Growth'}
                    </p>
                  </div>
                  <div className="inline-flex rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setBarMode('roles')}
                      className={`px-2 py-1 rounded-md transition ${
                        barMode === 'roles' ? 'bg-[#111827] text-white' : 'text-[#64748B]'
                      }`}
                    >
                      By Role
                    </button>
                    <button
                      type="button"
                      onClick={() => setBarMode('signups')}
                      className={`px-2 py-1 rounded-md transition ${
                        barMode === 'signups' ? 'bg-[#111827] text-white' : 'text-[#64748B]'
                      }`}
                    >
                      Signups
                    </button>
                  </div>
                </div>
                <div className="h-[220px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={barMode === 'roles' ? roleData : trendData}
                      margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="saasRoleBarGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={chartPrimary} stopOpacity={0.95} />
                          <stop offset="100%" stopColor="#64748B" stopOpacity={0.5} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke={chartGrid} vertical={false} />
                      <XAxis
                        dataKey={barMode === 'roles' ? 'name' : 'label'}
                        tick={{ fontSize: 10, fill: chartTick }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fontSize: 11, fill: chartTick }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Bar
                        dataKey={barMode === 'roles' ? 'count' : 'newUsers'}
                        name={barMode === 'roles' ? 'Users' : 'New Signups'}
                        fill="url(#saasRoleBarGrad)"
                        radius={[8, 8, 2, 2]}
                        maxBarSize={36}
                        isAnimationActive={false}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="ledger-card p-4 sm:p-5 xl:col-span-6 space-y-3">
                <div>
                  <h2 className="font-display font-bold text-sm text-[#0F172A]">
                    {`Subscription Plan Distribution (${totalPlansCount} Plans)`}
                  </h2>
                  <p className="text-[11px] text-[#64748B]">
                    Synced With Plan &amp; AI Quotas · Subscribers &amp; Revenue By Plan Tier
                  </p>
                </div>
                {planDistribution.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                    <div className="sm:col-span-5 h-[200px] relative">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={chartPieSlices.length > 0 ? chartPieSlices : planDistribution}
                            dataKey="count"
                            nameKey="name"
                            innerRadius={52}
                            outerRadius={78}
                            paddingAngle={3}
                            isAnimationActive={false}
                          >
                            {(chartPieSlices.length > 0 ? chartPieSlices : planDistribution).map((entry: any) => {
                              const origIdx = planDistribution.findIndex((p: any) => p.name === entry.name);
                              const colorIdx = origIdx >= 0 ? origIdx : 0;
                              return <Cell key={entry.name} fill={pieColors[colorIdx % pieColors.length]} />;
                            })}
                          </Pie>
                          <Tooltip contentStyle={tooltipStyle} />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                        <span className="text-[10px] font-semibold uppercase text-[#64748B]">
                          {totalPlansCount} Plans
                        </span>
                        <span className="text-sm font-bold tabular-nums text-[#0F172A]">
                          {totalPlanUsers} Users
                        </span>
                      </div>
                    </div>
                    <div className="sm:col-span-7 space-y-2.5 text-xs">
                      {planDistribution.map((p: any, i: number) => (
                        <div key={p.id || p.name} className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-2 font-medium text-[#334155]">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: pieColors[i % pieColors.length] }}
                              />
                              <span>{p.name}</span>
                            </span>
                            <span className="font-semibold tabular-nums whitespace-nowrap text-[#0F172A]">
                              {p.count} Users · {formatCurrency(p.total, 'MYR')} ({p.pct}%)
                            </span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-[#F1F5F9] overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${p.pct}%`,
                                backgroundColor: pieColors[i % pieColors.length],
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[#64748B] py-12 text-center">
                    No Active Subscription Plans In Database Yet.
                  </p>
                )}
              </div>
            </div>

            {/* 8. 可折叠全平台最近营收与订阅交易明细表（含永远顺序编号 No） */}
            <div className="ledger-card overflow-hidden">
              <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 bg-gradient-to-r from-white to-[#F8FAFC]">
                <button
                  type="button"
                  onClick={() => setRecentExpanded((v) => !v)}
                  className="flex items-center gap-2 text-left"
                >
                  {recentExpanded ? (
                    <ChevronDown className="w-4 h-4 text-[#0F172A]" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-[#64748B]" />
                  )}
                  <div>
                    <h2 className="font-display font-bold text-sm text-[#0F172A]">
                      Recent Platform Revenue &amp; Transactions ({txPagination.total})
                    </h2>
                    <p className="text-[11px] text-[#64748B]">
                      Click Header To {recentExpanded ? 'Collapse' : 'Expand'} Table
                    </p>
                  </div>
                </button>
                <Link href="/admin/transactions" className="btn-secondary py-1.5 px-3 text-xs">
                  All Transactions
                </Link>
              </div>

              {recentExpanded && (
                <>
                  <div className="overflow-x-auto border-t border-[#E5E7EB]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E5E7EB]">
                        <tr>
                          <th className="px-4 py-3 font-semibold whitespace-nowrap">No</th>
                          <th className="px-4 py-3 font-semibold whitespace-nowrap">Receipt No</th>
                          <th className="px-4 py-3 font-semibold whitespace-nowrap">Subscriber</th>
                          <th className="px-4 py-3 font-semibold whitespace-nowrap">Plan</th>
                          <th className="px-4 py-3 font-semibold whitespace-nowrap">Payment Method</th>
                          <th className="px-4 py-3 font-semibold whitespace-nowrap">Paid Date</th>
                          <th className="px-4 py-3 font-semibold whitespace-nowrap">Status</th>
                          <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F5F9]">
                        {txRows.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="px-5 py-8 text-center text-[#64748B]">
                              No Platform Subscription Transactions Recorded Yet.
                            </td>
                          </tr>
                        ) : (
                          txRows.map((tx: any, idx: number) => (
                            <tr key={tx.id} className="hover:bg-[#F8FAFC]">
                              <td className="px-4 py-3 tabular-nums font-semibold text-[#64748B] whitespace-nowrap">
                                {(txPagination.page - 1) * txPagination.limit + idx + 1}
                              </td>
                              <td className="px-4 py-3 font-mono font-semibold text-[#0F172A] whitespace-nowrap">
                                {tx.receiptNo}
                              </td>
                              <td className="px-4 py-3">
                                <div className="font-semibold text-[#0F172A]">{tx.subscriberName}</div>
                                <div className="text-[11px] text-[#64748B]">{tx.subscriberEmail}</div>
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                <span className="font-semibold text-[#0F172A]">{tx.planName}</span>{' '}
                                <span className="text-[#64748B]">({tx.billingCycle})</span>
                              </td>
                              <td className="px-4 py-3 text-[#475569] whitespace-nowrap">
                                {tx.paymentMethod}
                              </td>
                              <td className="px-4 py-3 tabular-nums text-[#64748B] whitespace-nowrap">
                                {formatDateTime(tx.paidAt)}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                <span
                                  className="px-2.5 py-0.5 rounded-full font-semibold"
                                  style={
                                    isDark
                                      ? { background: 'rgba(16,185,129,0.2)', color: '#6EE7B7' }
                                      : { background: '#ECFDF5', color: '#065F46' }
                                  }
                                >
                                  {tx.status}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-right font-bold tabular-nums text-[#059669] whitespace-nowrap">
                                +{formatCurrency(tx.grandTotal, 'MYR')}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  <PaginationBar
                    page={txPagination.page}
                    totalPages={txPagination.totalPages}
                    totalItems={txPagination.total}
                    pageSize={txPagination.limit}
                    onPageChange={setPage}
                  />
                </>
              )}
            </div>

            {/* 9. 老板专属 SaaS Executive AI 商业经营顾问（与 Dashboard 底部 AI 助手同款设计） */}
            <div id="ai-chatbot-section" className="pb-20">
              <RobotChatbot3D
                mode="saas_executive"
                onQuotaUsed={refreshUser}
                onDataMutated={() => loadData(false)}
              />
            </div>
          </>
        )}
      </div>
      <FloatingAiJumpButton targetId="ai-chatbot-section" label="AI Assistant" />
    </AppShell>
  );
}
