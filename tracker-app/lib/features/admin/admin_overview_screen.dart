import 'dart:math' as math;
import 'package:fl_chart/fl_chart.dart';
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/alert_provider.dart';
import '../../core/providers/auth_provider.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/filter_bar.dart';
import '../../shared/widgets/ledger_ui.dart';
import '../../shared/widgets/pagination_bar.dart';
import '../../shared/widgets/robot_chatbot_3d.dart';

/// Admin SaaS Overview screen mirroring frontend/src/app/admin/overview/page.tsx:
/// - FilterBar (From ~ To default current month, Reset, Refresh)
/// - Executive SaaS Pulse banner + 4 core KPI cards
/// - 6-Month Platform Revenue / Users & Orders Area Chart (fl_chart)
/// - Users By Role / Monthly New Signups Bar Chart + Plan Distribution Donut Chart
/// - Collapsible Recent Platform Revenue & Transactions list with pagination
/// - Embedded Boss-Mode Aria SaaS Executive AI Advisor (`mode: 'saas_executive'`)
class AdminOverviewScreen extends StatefulWidget {
  const AdminOverviewScreen({super.key});

  @override
  State<AdminOverviewScreen> createState() => _AdminOverviewScreenState();
}

class _AdminOverviewScreenState extends State<AdminOverviewScreen> {
  final _scrollCtrl = ScrollController();
  final _aiSectionKey = GlobalKey();

  late String _startDate;
  late String _endDate;
  int _page = 1;

  Map<String, dynamic>? _data;
  bool _loading = true;
  bool _refreshing = false;
  String _trendMode = 'revenue'; // 'revenue' | 'orders'
  String _barMode = 'roles'; // 'roles' | 'signups'
  bool _recentExpanded = true;

  @override
  void initState() {
    super.initState();
    final range = AppFormat.currentMonthDateRange();
    _startDate = range.from;
    _endDate = range.to;
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadData(false));
  }

  @override
  void dispose() {
    _scrollCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadData(bool showToast) async {
    final auth = context.read<AuthProvider>();
    if (!auth.canAccessPage('admin_overview')) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    if (showToast && mounted) setState(() => _refreshing = true);
    try {
      final params = <String, String>{'page': '$_page', 'limit': '15'};
      if (_startDate.isNotEmpty) params['startDate'] = _startDate;
      if (_endDate.isNotEmpty) params['endDate'] = _endDate;
      final qs = Uri(queryParameters: params).query;

      final res = await ApiClient.instance.get('/subscriptions/admin/overview?$qs');
      if (mounted) setState(() => _data = res);
      if (showToast && mounted) {
        context.read<AlertProvider>().showSuccess(
              'SaaS Overview Refreshed',
              'Live Platform Metrics Synced With Database.',
            );
      }
    } catch (err) {
      if (err is ApiError && err.status == 403) return;
      if (mounted) context.read<AlertProvider>().showError('Overview Load Failed', err.toString());
    } finally {
      if (mounted) {
        setState(() {
          _loading = false;
          _refreshing = false;
        });
      }
    }
  }

  void _jumpToAi() {
    final ctx = _aiSectionKey.currentContext;
    if (ctx != null) {
      Scrollable.ensureVisible(ctx, duration: const Duration(milliseconds: 420), curve: Curves.easeOutCubic);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final auth = context.watch<AuthProvider>();

    final metrics = (_data?['overview'] as Map?) ?? {};
    final charts = (_data?['charts'] as Map?) ?? {};
    final trendData = (charts['revenueTrend'] as List? ?? []).cast<Map<String, dynamic>>();
    final roleData = (charts['roleDistribution'] as List? ?? []).cast<Map<String, dynamic>>();
    final rawPlanDist = (charts['planDistribution'] as List? ?? []).cast<Map<String, dynamic>>();

    final totalPlanUsers = rawPlanDist.fold<int>(0, (s, pl) => s + AppFormat.toInt(pl['count']));
    final planDist = rawPlanDist.map((pl) {
      final cnt = AppFormat.toInt(pl['count']);
      final pct = totalPlanUsers > 0 ? ((cnt / totalPlanUsers) * 100).round() : 0;
      return {...pl, 'pct': pct};
    }).toList();
    final totalPlansCount = AppFormat.toInt(metrics['totalPlansCount'], planDist.length);

    final txRows = (_data?['transactions'] as List? ?? []).cast<Map<String, dynamic>>();
    final txPag = (_data?['transactionsPagination'] as Map?) ?? {};
    final txTotal = AppFormat.toInt(txPag['total'], txRows.length);
    final txPage = AppFormat.toInt(txPag['page'], _page);
    final txLimit = AppFormat.toInt(txPag['limit'], 15);
    final txTotalPages = AppFormat.toInt(txPag['totalPages'], 1).clamp(1, 9999);

    final pieColors = p.pieColors;
    final chartPrimary = p.isDark ? const Color(0xFFF8FAFC) : const Color(0xFF111827);
    final chartAccent = p.isDark ? const Color(0xFF2DD4BF) : const Color(0xFF0F766E);

    Widget kpiCard({
      required String title,
      required String value,
      required String subtitle,
      required IconData icon,
      Color? iconColor,
      Color? subtitleColor,
      VoidCallback? onTap,
    }) {
      return LedgerCard(
        padding: const EdgeInsets.all(14),
        onTap: onTap,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Text(
                    title.toUpperCase(),
                    style: AppTheme.body(color: p.inkMuted, size: 10.5, weight: FontWeight.w700),
                  ),
                ),
                Icon(icon, size: 16, color: iconColor ?? p.ink),
              ],
            ),
            const SizedBox(height: 6),
            Text(value, style: AppTheme.mono(color: p.ink, size: 19, weight: FontWeight.w800)),
            const SizedBox(height: 4),
            Text(
              subtitle,
              style: AppTheme.body(color: subtitleColor ?? p.inkMuted, size: 11, weight: FontWeight.w600),
            ),
          ],
        ),
      );
    }

    return AppShell(
      title: 'SaaS Overview',
      subtitle: 'Platform-Wide Analytics Across All Users, Subscriptions, Revenue & AI Usage',
      currentRoute: AppRoutes.adminOverview,
      requiredPageKey: 'admin_overview',
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _jumpToAi,
        backgroundColor: p.isDark ? Colors.white : const Color(0xFF111827),
        foregroundColor: p.isDark ? const Color(0xFF0F172A) : Colors.white,
        icon: const Icon(LucideIcons.sparkles, size: 17),
        label: const Text('AI Assistant', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
      ),
      child: RefreshIndicator(
        onRefresh: () => _loadData(true),
        child: ListView(
          controller: _scrollCtrl,
          padding: const EdgeInsets.fromLTRB(14, 14, 14, 90),
          children: [
            FilterBar(
              startDate: _startDate,
              onStartDateChanged: (v) {
                setState(() {
                  _startDate = v;
                  _page = 1;
                });
                _loadData(false);
              },
              endDate: _endDate,
              onEndDateChanged: (v) {
                setState(() {
                  _endDate = v;
                  _page = 1;
                });
                _loadData(false);
              },
              onReset: () {
                setState(() {
                  _startDate = '';
                  _endDate = '';
                  _page = 1;
                });
                _loadData(false);
              },
              onRefresh: () => _loadData(true),
              refreshing: _refreshing,
            ),
            const SizedBox(height: 14),

            if (_loading)
              LedgerCard(
                padding: const EdgeInsets.all(36),
                child: const Center(child: CircularProgressIndicator(strokeWidth: 2.2)),
              )
            else ...[
              // Executive SaaS Pulse Banner
              LedgerCard(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Container(
                          width: 38,
                          height: 38,
                          decoration: BoxDecoration(
                            gradient: const LinearGradient(colors: [Color(0xFF111827), Color(0xFF3F3F46)]),
                            borderRadius: BorderRadius.circular(11),
                          ),
                          child: const Icon(LucideIcons.crown, size: 18, color: Colors.white),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Executive SaaS Pulse · MRR ${AppFormat.currency(metrics['mrr'], 'MYR')} · ARR ${AppFormat.currency(metrics['arr'], 'MYR')}',
                                style: AppTheme.display(color: p.ink, size: 13.5, weight: FontWeight.w800),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                'ARPU: ${AppFormat.currency(metrics['arpu'], 'MYR')} · Auto-Renew Cards: ${AppFormat.toInt(metrics['savedAutoRenewCards'])} · Conversion: ${metrics['paidConversionRate'] ?? 0}%',
                                style: AppTheme.body(color: p.inkMuted, size: 11),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        LedgerButton(
                          label: 'Manage Users',
                          trailingIcon: LucideIcons.arrowUpRight,
                          variant: LedgerButtonVariant.secondary,
                          padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
                          fontSize: 11.5,
                          onPressed: () => Navigator.of(context).pushReplacementNamed(AppRoutes.adminUsers),
                        ),
                        LedgerButton(
                          label: 'Plan & AI Quotas',
                          trailingIcon: LucideIcons.arrowUpRight,
                          padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
                          fontSize: 11.5,
                          onPressed: () => Navigator.of(context).pushReplacementNamed(AppRoutes.adminPlans),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 14),

              // 4 KPI Grid
              LayoutBuilder(
                builder: (context, constraints) {
                  final cols = constraints.maxWidth >= 900 ? 4 : (constraints.maxWidth >= 500 ? 2 : 1);
                  final width = (constraints.maxWidth - (cols - 1) * 10) / cols;
                  return Wrap(
                    spacing: 10,
                    runSpacing: 10,
                    children: [
                      SizedBox(
                        width: width,
                        child: kpiCard(
                          title: 'Total Revenue Earned',
                          value: AppFormat.currency(metrics['totalRevenue'], 'MYR'),
                          subtitle:
                              '${AppFormat.toInt(metrics['paidTransactionsCount'])} Paid Receipts · MRR ${AppFormat.currency(metrics['mrr'], 'MYR')}',
                          icon: LucideIcons.trendingUp,
                          iconColor: p.emerald,
                          subtitleColor: p.emerald,
                        ),
                      ),
                      SizedBox(
                        width: width,
                        child: kpiCard(
                          title: 'Paid Subscribers',
                          value: '${AppFormat.toInt(metrics['activePaidSubscribers'])}',
                          subtitle: 'Conversion Rate: ${metrics['paidConversionRate'] ?? 0}%',
                          icon: LucideIcons.layers,
                          iconColor: p.emerald,
                          subtitleColor: p.emerald,
                          onTap: () => Navigator.of(context).pushReplacementNamed(AppRoutes.adminSubscriptions),
                        ),
                      ),
                      SizedBox(
                        width: width,
                        child: kpiCard(
                          title: 'Total Platform Users',
                          value: '${AppFormat.toInt(metrics['totalUsers'])}',
                          subtitle:
                              '${AppFormat.toInt(metrics['activeUsers'])} Active · ${AppFormat.toInt(metrics['savedAutoRenewCards'])} Saved Cards',
                          icon: LucideIcons.users,
                          onTap: () => Navigator.of(context).pushReplacementNamed(AppRoutes.adminUsers),
                        ),
                      ),
                      SizedBox(
                        width: width,
                        child: kpiCard(
                          title: 'Platform AI Usage',
                          value: '${AppFormat.toInt(metrics['totalAiCalls'])}',
                          subtitle: 'All Platform AI Calls',
                          icon: LucideIcons.sparkles,
                          onTap: () => Navigator.of(context).pushReplacementNamed(AppRoutes.adminAudit),
                        ),
                      ),
                    ],
                  );
                },
              ),
              const SizedBox(height: 14),

              // 6-Month Revenue / Orders Area Chart
              LedgerCard(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Platform Subscription Revenue Trend',
                                style: AppTheme.display(color: p.ink, size: 14, weight: FontWeight.w700),
                              ),
                              Text(
                                '6-Month Revenue Collected (MYR) & Paid Orders From PostgreSQL',
                                style: AppTheme.body(color: p.inkMuted, size: 11),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 6,
                      children: [
                        LedgerButton(
                          label: 'Revenue (MYR)',
                          variant: _trendMode == 'revenue' ? LedgerButtonVariant.primary : LedgerButtonVariant.secondary,
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                          fontSize: 11,
                          onPressed: () => setState(() => _trendMode = 'revenue'),
                        ),
                        LedgerButton(
                          label: 'Users & Orders',
                          variant: _trendMode == 'orders' ? LedgerButtonVariant.primary : LedgerButtonVariant.secondary,
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                          fontSize: 11,
                          onPressed: () => setState(() => _trendMode = 'orders'),
                        ),
                      ],
                    ),
                    const SizedBox(height: 14),
                    SizedBox(
                      height: 220,
                      child: trendData.isEmpty
                          ? Center(child: Text('No trend data yet.', style: AppTheme.body(color: p.inkMuted, size: 12)))
                          : _buildTrendChart(trendData, p, chartPrimary, chartAccent),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 14),

              // Users By Role / Signups Bar Chart
              LedgerCard(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      _barMode == 'roles' ? 'Users By Role' : 'Monthly New User Signups',
                      style: AppTheme.display(color: p.ink, size: 14, weight: FontWeight.w700),
                    ),
                    Text(
                      _barMode == 'roles'
                          ? 'Account Distribution Across All 5 Roles'
                          : '6-Month Registered Account Growth',
                      style: AppTheme.body(color: p.inkMuted, size: 11),
                    ),
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 6,
                      children: [
                        LedgerButton(
                          label: 'By Role',
                          variant: _barMode == 'roles' ? LedgerButtonVariant.primary : LedgerButtonVariant.secondary,
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                          fontSize: 11,
                          onPressed: () => setState(() => _barMode = 'roles'),
                        ),
                        LedgerButton(
                          label: 'Signups',
                          variant: _barMode == 'signups' ? LedgerButtonVariant.primary : LedgerButtonVariant.secondary,
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                          fontSize: 11,
                          onPressed: () => setState(() => _barMode = 'signups'),
                        ),
                      ],
                    ),
                    const SizedBox(height: 14),
                    SizedBox(
                      height: 210,
                      child: _buildBarChart(_barMode == 'roles' ? roleData : trendData, p, chartPrimary),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 14),

              // Subscription Plan Distribution Donut Chart
              LedgerCard(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      'Subscription Plan Distribution ($totalPlansCount Plans)',
                      style: AppTheme.display(color: p.ink, size: 14, weight: FontWeight.w700),
                    ),
                    Text(
                      'Synced With Plan & AI Quotas · Subscribers & Revenue By Plan Tier',
                      style: AppTheme.body(color: p.inkMuted, size: 11),
                    ),
                    const SizedBox(height: 14),
                    if (planDist.isEmpty)
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 28),
                        child: Text(
                          'No Active Subscription Plans In Database Yet.',
                          textAlign: TextAlign.center,
                          style: AppTheme.body(color: p.inkMuted, size: 12),
                        ),
                      )
                    else ...[
                      SizedBox(
                        height: 185,
                        child: Stack(
                          alignment: Alignment.center,
                          children: [
                            PieChart(
                              PieChartData(
                                sectionsSpace: 2,
                                centerSpaceRadius: 48,
                                sections: planDist.asMap().entries.map((e) {
                                  final cnt = AppFormat.toDouble(e.value['count']);
                                  return PieChartSectionData(
                                    value: cnt > 0 ? cnt : 0.001,
                                    color: pieColors[e.key % pieColors.length],
                                    radius: 26,
                                    showTitle: false,
                                  );
                                }).toList(),
                              ),
                            ),
                            Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Text(
                                  '$totalPlansCount Plans',
                                  style: AppTheme.body(color: p.inkMuted, size: 10.5, weight: FontWeight.w600),
                                ),
                                Text(
                                  '$totalPlanUsers Users',
                                  style: AppTheme.mono(color: p.ink, size: 13.5, weight: FontWeight.w800),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 12),
                      ...planDist.asMap().entries.map((e) {
                        final idx = e.key;
                        final pl = e.value;
                        final color = pieColors[idx % pieColors.length];
                        final pct = AppFormat.toInt(pl['pct']);
                        return Padding(
                          padding: const EdgeInsets.only(bottom: 10),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  Expanded(
                                    child: Row(
                                      children: [
                                        Container(
                                          width: 10,
                                          height: 10,
                                          decoration: BoxDecoration(color: color, shape: BoxShape.circle),
                                        ),
                                        const SizedBox(width: 7),
                                        Expanded(
                                          child: Text(
                                            pl['name'].toString(),
                                            style: AppTheme.body(color: p.inkSecondary, size: 12, weight: FontWeight.w600),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                  Text(
                                    '${pl['count']} Users · ${AppFormat.currency(pl['total'], 'MYR')} ($pct%)',
                                    style: AppTheme.mono(color: p.ink, size: 11, weight: FontWeight.w700),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 4),
                              ClipRRect(
                                borderRadius: BorderRadius.circular(999),
                                child: LinearProgressIndicator(
                                  value: pct / 100.0,
                                  minHeight: 5,
                                  backgroundColor: p.borderSubtle,
                                  valueColor: AlwaysStoppedAnimation<Color>(color),
                                ),
                              ),
                            ],
                          ),
                        );
                      }),
                    ],
                  ],
                ),
              ),
              const SizedBox(height: 14),

              // Collapsible Recent Platform Revenue & Transactions
              LedgerCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    InkWell(
                      onTap: () => setState(() => _recentExpanded = !_recentExpanded),
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Row(
                          children: [
                            Icon(
                              _recentExpanded ? LucideIcons.chevronDown : LucideIcons.chevronRight,
                              size: 18,
                              color: p.ink,
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'Recent Platform Revenue & Transactions ($txTotal)',
                                    style: AppTheme.display(color: p.ink, size: 13.5, weight: FontWeight.w700),
                                  ),
                                  Text(
                                    'Tap Header To ${_recentExpanded ? 'Collapse' : 'Expand'} Table',
                                    style: AppTheme.body(color: p.inkMuted, size: 11),
                                  ),
                                ],
                              ),
                            ),
                            LedgerButton(
                              label: 'All Transactions',
                              variant: LedgerButtonVariant.secondary,
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              fontSize: 11,
                              onPressed: () => Navigator.of(context).pushReplacementNamed(AppRoutes.adminTransactions),
                            ),
                          ],
                        ),
                      ),
                    ),
                    if (_recentExpanded) ...[
                      Divider(height: 1, color: p.border),
                      if (txRows.isEmpty)
                        Padding(
                          padding: const EdgeInsets.all(24),
                          child: Text(
                            'No Platform Subscription Transactions Recorded Yet.',
                            textAlign: TextAlign.center,
                            style: AppTheme.body(color: p.inkMuted, size: 12),
                          ),
                        )
                      else ...[
                        ListView.separated(
                          shrinkWrap: true,
                          physics: const NeverScrollableScrollPhysics(),
                          itemCount: txRows.length,
                          separatorBuilder: (_, _) => Divider(height: 1, color: p.borderSubtle),
                          itemBuilder: (_, idx) {
                            final tx = txRows[idx];
                            final rowNo = (txPage - 1) * txLimit + idx + 1;
                            return Padding(
                              padding: const EdgeInsets.all(13),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                    children: [
                                      Expanded(
                                        child: Text(
                                          '$rowNo. ${tx['receiptNo']} · ${tx['subscriberName']}',
                                          style: AppTheme.display(color: p.ink, size: 13, weight: FontWeight.w700),
                                        ),
                                      ),
                                      Text(
                                        '+${AppFormat.currency(tx['grandTotal'], 'MYR')}',
                                        style: AppTheme.mono(color: p.emerald, size: 13, weight: FontWeight.w800),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 4),
                                  Wrap(
                                    spacing: 8,
                                    runSpacing: 4,
                                    crossAxisAlignment: WrapCrossAlignment.center,
                                    children: [
                                      LedgerBadge(
                                        text: tx['status']?.toString() ?? 'Paid',
                                        bg: p.emeraldBg,
                                        fg: p.emerald,
                                        border: p.emeraldBorder,
                                      ),
                                      Text(
                                        '${tx['planName']} (${tx['billingCycle']}) · ${tx['paymentMethod']}',
                                        style: AppTheme.body(color: p.inkSecondary, size: 11.5),
                                      ),
                                      Text(
                                        AppFormat.dateTime(tx['paidAt']),
                                        style: AppTheme.mono(color: p.inkMuted, size: 10.5),
                                      ),
                                    ],
                                  ),
                                ],
                              ),
                            );
                          },
                        ),
                        PaginationBar(
                          page: txPage,
                          totalPages: txTotalPages,
                          totalItems: txTotal,
                          pageSize: txLimit,
                          onPageChange: (next) {
                            setState(() => _page = next);
                            _loadData(false);
                          },
                        ),
                      ],
                    ],
                  ],
                ),
              ),
              const SizedBox(height: 16),

              // Embedded Boss-Mode Aria SaaS Executive AI Advisor
              Container(
                key: _aiSectionKey,
                child: RobotChatbot3D(
                  mode: 'saas_executive',
                  onQuotaUsed: () => auth.refreshUser(),
                  onDataMutated: (_) => _loadData(false),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildTrendChart(
    List<Map<String, dynamic>> data,
    AppPalette p,
    Color primary,
    Color accent,
  ) {
    double maxY = 10;
    for (final d in data) {
      if (_trendMode == 'revenue') {
        maxY = math.max(maxY, AppFormat.toDouble(d['revenue']));
      } else {
        maxY = math.max(maxY, AppFormat.toDouble(d['newUsers']));
        maxY = math.max(maxY, AppFormat.toDouble(d['txCount']));
      }
    }
    maxY = (maxY * 1.2).ceilToDouble();

    final bars = <LineChartBarData>[];
    if (_trendMode == 'revenue') {
      bars.add(
        LineChartBarData(
          isCurved: true,
          color: primary,
          barWidth: 2.5,
          dotData: const FlDotData(show: true),
          belowBarData: BarAreaData(
            show: true,
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [primary.withValues(alpha: 0.28), primary.withValues(alpha: 0.0)],
            ),
          ),
          spots: data
              .asMap()
              .entries
              .map((e) => FlSpot(e.key.toDouble(), AppFormat.toDouble(e.value['revenue'])))
              .toList(),
        ),
      );
    } else {
      bars.add(
        LineChartBarData(
          isCurved: true,
          color: primary,
          barWidth: 2.5,
          dotData: const FlDotData(show: true),
          belowBarData: BarAreaData(
            show: true,
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [primary.withValues(alpha: 0.22), primary.withValues(alpha: 0.0)],
            ),
          ),
          spots: data
              .asMap()
              .entries
              .map((e) => FlSpot(e.key.toDouble(), AppFormat.toDouble(e.value['newUsers'])))
              .toList(),
        ),
      );
      bars.add(
        LineChartBarData(
          isCurved: true,
          color: accent,
          barWidth: 2.2,
          dotData: const FlDotData(show: true),
          belowBarData: BarAreaData(
            show: true,
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [accent.withValues(alpha: 0.22), accent.withValues(alpha: 0.0)],
            ),
          ),
          spots: data
              .asMap()
              .entries
              .map((e) => FlSpot(e.key.toDouble(), AppFormat.toDouble(e.value['txCount'])))
              .toList(),
        ),
      );
    }

    return LineChart(
      LineChartData(
        minY: 0,
        maxY: maxY,
        gridData: FlGridData(
          show: true,
          drawVerticalLine: false,
          getDrawingHorizontalLine: (_) => FlLine(color: p.borderSubtle, strokeWidth: 1, dashArray: [4, 4]),
        ),
        borderData: FlBorderData(show: false),
        titlesData: FlTitlesData(
          topTitles: const AxisTitles(sideTitles: SideTitles(showTitles: false)),
          rightTitles: const AxisTitles(sideTitles: SideTitles(showTitles: false)),
          leftTitles: AxisTitles(
            sideTitles: SideTitles(
              showTitles: true,
              reservedSize: 40,
              getTitlesWidget: (val, _) => Text(
                AppFormat.axisCompact(val),
                style: AppTheme.mono(color: p.inkMuted, size: 10),
              ),
            ),
          ),
          bottomTitles: AxisTitles(
            sideTitles: SideTitles(
              showTitles: true,
              interval: 1,
              getTitlesWidget: (val, _) {
                final i = val.round();
                if (i < 0 || i >= data.length) return const SizedBox.shrink();
                return Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text(
                    data[i]['label']?.toString() ?? '',
                    style: AppTheme.body(color: p.inkMuted, size: 10),
                  ),
                );
              },
            ),
          ),
        ),
        lineBarsData: bars,
      ),
    );
  }

  Widget _buildBarChart(List<Map<String, dynamic>> data, AppPalette p, Color primary) {
    if (data.isEmpty) {
      return Center(child: Text('No chart data yet.', style: AppTheme.body(color: p.inkMuted, size: 12)));
    }
    final isRole = _barMode == 'roles';
    double maxY = 5;
    for (final d in data) {
      maxY = math.max(maxY, AppFormat.toDouble(isRole ? d['count'] : d['newUsers']));
    }
    maxY = (maxY * 1.25).ceilToDouble();

    return BarChart(
      BarChartData(
        maxY: maxY,
        gridData: FlGridData(
          show: true,
          drawVerticalLine: false,
          getDrawingHorizontalLine: (_) => FlLine(color: p.borderSubtle, strokeWidth: 1, dashArray: [4, 4]),
        ),
        borderData: FlBorderData(show: false),
        titlesData: FlTitlesData(
          topTitles: const AxisTitles(sideTitles: SideTitles(showTitles: false)),
          rightTitles: const AxisTitles(sideTitles: SideTitles(showTitles: false)),
          leftTitles: AxisTitles(
            sideTitles: SideTitles(
              showTitles: true,
              reservedSize: 32,
              getTitlesWidget: (v, _) => Text(
                v.toInt().toString(),
                style: AppTheme.mono(color: p.inkMuted, size: 10),
              ),
            ),
          ),
          bottomTitles: AxisTitles(
            sideTitles: SideTitles(
              showTitles: true,
              getTitlesWidget: (v, _) {
                final i = v.toInt();
                if (i < 0 || i >= data.length) return const SizedBox.shrink();
                final raw = (isRole ? data[i]['name'] : data[i]['label'])?.toString() ?? '';
                final short = raw.length > 8 ? '${raw.substring(0, 7)}…' : raw;
                return Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text(short, style: AppTheme.body(color: p.inkMuted, size: 9.5)),
                );
              },
            ),
          ),
        ),
        barGroups: data.asMap().entries.map((e) {
          final val = AppFormat.toDouble(isRole ? e.value['count'] : e.value['newUsers']);
          return BarChartGroupData(
            x: e.key,
            barRods: [
              BarChartRodData(
                toY: val,
                width: 22,
                borderRadius: const BorderRadius.vertical(top: Radius.circular(6)),
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  colors: [primary, const Color(0xFF64748B).withValues(alpha: 0.55)],
                ),
              ),
            ],
          );
        }).toList(),
      ),
    );
  }
}
