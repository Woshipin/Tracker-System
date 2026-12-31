import 'package:fl_chart/fl_chart.dart';
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/alert_provider.dart';
import '../../core/providers/auth_provider.dart';
import '../../core/providers/language_provider.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/filter_bar.dart';
import '../../shared/widgets/ledger_ui.dart';
import '../../shared/widgets/pagination_bar.dart';
import '../../shared/widgets/robot_chatbot_3d.dart';

/// Dashboard screen mirroring frontend/src/app/dashboard/page.tsx:
/// - Default current month From ~ To + multi-select Category filter
/// - 4 KPI cards: Total Income, Total Expense, Active Budgets, Group Trips
/// - 6-Month Income vs Expense AreaChart (with Income vs Expense / Expense Only toggle)
/// - Monthly Income vs Expense BarChart
/// - Expense Category Mix Donut PieChart + horizontal progress bars
/// - Collapsible paginated Recent Ledger Activity
/// - Embedded Aria 3D Robot AI Chatbot (RBAC gated) + Floating jump button
class DashboardScreen extends StatefulWidget {
  const DashboardScreen({super.key});

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  final _scrollCtrl = ScrollController();
  final _aiSectionKey = GlobalKey();

  late String _startDate;
  late String _endDate;
  final Set<String> _selectedCategories = {};
  List<String> _allExpenseCategories = [];
  int _page = 1;

  bool _loading = true;
  bool _refreshing = false;
  Map<String, dynamic>? _summary;
  String _chartMode = 'combined'; // 'combined' | 'expense'
  bool _recentExpanded = true;

  @override
  void initState() {
    super.initState();
    final range = AppFormat.currentMonthDateRange();
    _startDate = range.from;
    _endDate = range.to;
    _loadCategories();
    _loadDashboard();
  }

  @override
  void dispose() {
    _scrollCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadCategories() async {
    try {
      final res = await ApiClient.instance.request('/master/categories?module=expense');
      final items = ((res['items'] as List?) ?? [])
          .whereType<Map>()
          .map((c) => c['name'].toString())
          .toList();
      if (mounted) setState(() => _allExpenseCategories = items);
    } catch (_) {}
  }

  Future<void> _loadDashboard({bool showToast = false}) async {
    final auth = context.read<AuthProvider>();
    if (!auth.canAccessPage('dashboard')) {
      setState(() => _loading = false);
      return;
    }
    if (showToast) setState(() => _refreshing = true);
    try {
      final params = <String, String>{
        'page': '$_page',
        'limit': '25',
      };
      if (_startDate.isNotEmpty) params['startDate'] = _startDate;
      if (_endDate.isNotEmpty) params['endDate'] = _endDate;
      if (_selectedCategories.isNotEmpty) {
        params['categories'] = _selectedCategories.join(',');
      }
      final qs = Uri(queryParameters: params).query;
      final data = await ApiClient.instance.request('/dashboard/summary?$qs');
      if (!mounted) return;
      setState(() => _summary = data);
      if (showToast) {
        context
            .read<AlertProvider>()
            .showSuccess('Dashboard Refreshed', 'Live Database Metrics Updated.');
      }
    } catch (e) {
      if (mounted) {
        context.read<AlertProvider>().showError('Dashboard Load Failed', e.toString());
      }
    } finally {
      if (mounted) {
        setState(() {
          _loading = false;
          _refreshing = false;
        });
      }
    }
  }

  Future<void> _openCategoryPicker() async {
    await showLedgerModal(
      context: context,
      title: 'Filter Expense Categories',
      maxWidth: 420,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            return Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                LedgerButton(
                  label: 'All Categories',
                  variant: _selectedCategories.isEmpty
                      ? LedgerButtonVariant.primary
                      : LedgerButtonVariant.secondary,
                  fullWidth: true,
                  onPressed: () {
                    setState(() {
                      _selectedCategories.clear();
                      _page = 1;
                    });
                    setModalState(() {});
                  },
                ),
                const SizedBox(height: 8),
                ..._allExpenseCategories.map((cat) {
                  final checked = _selectedCategories.contains(cat);
                  return CheckboxListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    value: checked,
                    title: Text(AppFormat.label(cat)),
                    onChanged: (_) {
                      setState(() {
                        if (checked) {
                          _selectedCategories.remove(cat);
                        } else {
                          _selectedCategories.add(cat);
                        }
                        _page = 1;
                      });
                      setModalState(() {});
                    },
                  );
                }),
                const SizedBox(height: 10),
                LedgerButton(
                  label: 'Apply',
                  fullWidth: true,
                  onPressed: () {
                    Navigator.of(ctx).pop();
                    _loadDashboard();
                  },
                ),
              ],
            );
          },
        );
      },
    );
  }

  void _jumpToAi() {
    final ctx = _aiSectionKey.currentContext;
    if (ctx != null) {
      Scrollable.ensureVisible(
        ctx,
        duration: const Duration(milliseconds: 350),
        curve: Curves.easeOut,
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final auth = context.watch<AuthProvider>();
    final t = context.watch<LanguageProvider>().t;
    final canUseAi = auth.canAccessPage('ai_analysis');

    final cur = (_summary?['currency'] ?? auth.user?.currency ?? 'MYR').toString();
    final kpis = _summary?['kpis'] is Map
        ? Map<String, dynamic>.from(_summary!['kpis'] as Map)
        : <String, dynamic>{};
    final trendData = ((_summary?['monthlyTrend'] as List?) ?? [])
        .whereType<Map>()
        .map((e) => Map<String, dynamic>.from(e))
        .toList();
    final rawCats = ((_summary?['categoryBreakdown'] as List?) ?? [])
        .whereType<Map>()
        .map((e) => Map<String, dynamic>.from(e))
        .toList();
    final totalCatSpend =
        rawCats.fold<double>(0, (s, c) => s + AppFormat.toDouble(c['total']));
    final recentRows = ((_summary?['recentActivity'] as List?) ?? [])
        .whereType<Map>()
        .map((e) => Map<String, dynamic>.from(e))
        .toList();
    final recentPag = _summary?['recentPagination'] is Map
        ? Map<String, dynamic>.from(_summary!['recentPagination'] as Map)
        : {'total': 0, 'page': 1, 'limit': 25, 'totalPages': 1};

    return AppShell(
      title: 'Dashboard',
      subtitle: 'Live PostgreSQL Income, Expense, Budgets & AI Financial Studio',
      currentRoute: AppRoutes.dashboard,
      requiredPageKey: 'dashboard',
      floatingActionButton: canUseAi
          ? FloatingActionButton.small(
              onPressed: _jumpToAi,
              backgroundColor: p.isDark ? Colors.white : const Color(0xFF111827),
              foregroundColor: p.isDark ? const Color(0xFF0F172A) : Colors.white,
              tooltip: 'Jump to AI Assistant',
              child: const Robot3DAvatar(size: 28),
            )
          : null,
      child: RefreshIndicator(
        onRefresh: () => _loadDashboard(showToast: true),
        child: ListView(
          controller: _scrollCtrl,
          padding: const EdgeInsets.all(14),
          children: [
            FilterBar(
              startDate: _startDate,
              onStartDateChanged: (v) {
                setState(() {
                  _startDate = v;
                  _page = 1;
                });
                _loadDashboard();
              },
              endDate: _endDate,
              onEndDateChanged: (v) {
                setState(() {
                  _endDate = v;
                  _page = 1;
                });
                _loadDashboard();
              },
              extraFilterSlot: LedgerButton(
                label: _selectedCategories.isEmpty
                    ? 'Category: All'
                    : _selectedCategories.length == 1
                        ? 'Category: ${_selectedCategories.first}'
                        : 'Categories (${_selectedCategories.length})',
                icon: LucideIcons.chevronDown,
                variant: LedgerButtonVariant.secondary,
                padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 8.5),
                fontSize: 12,
                onPressed: _openCategoryPicker,
              ),
              onReset: () {
                final range = AppFormat.currentMonthDateRange();
                setState(() {
                  _startDate = range.from;
                  _endDate = range.to;
                  _selectedCategories.clear();
                  _page = 1;
                });
                _loadDashboard();
              },
              onRefresh: () => _loadDashboard(showToast: true),
              refreshing: _refreshing,
            ),
            const SizedBox(height: 14),

            if (_loading)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 48),
                child: Center(child: CircularProgressIndicator()),
              )
            else ...[
              // 4 KPI Cards
              GridView.count(
                crossAxisCount: MediaQuery.of(context).size.width >= 680 ? 4 : 2,
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                crossAxisSpacing: 12,
                mainAxisSpacing: 12,
                childAspectRatio: 1.5,
                children: [
                  _kpiCard(
                    p: p,
                    label: t('Total Income'),
                    value: AppFormat.currency(kpis['totalIncome'], cur),
                    valueColor: p.emerald,
                    icon: LucideIcons.trendingUp,
                    iconColor: p.emerald,
                    footer: t('View Income Records'),
                    footerColor: p.emerald,
                    onTap: () => Navigator.of(context).pushReplacementNamed(AppRoutes.income),
                  ),
                  _kpiCard(
                    p: p,
                    label: t('Total Expense'),
                    value: AppFormat.currency(kpis['totalExpense'], cur),
                    valueColor: p.ink,
                    icon: LucideIcons.trendingDown,
                    iconColor: p.expenseChartColor,
                    footer: t('View Expense Tracker'),
                    footerColor: p.inkMuted,
                    onTap: () => Navigator.of(context).pushReplacementNamed(AppRoutes.expenses),
                  ),
                  _kpiCard(
                    p: p,
                    label: t('Active Budgets'),
                    value: AppFormat.currency(kpis['totalBudgetLimit'], cur),
                    valueColor: p.ink,
                    icon: LucideIcons.target,
                    iconColor: p.indigo,
                    footer:
                        '${kpis['activeBudgetsCount'] ?? 0} Budget(s) · ${kpis['budgetUsedPct'] ?? 0}% Used',
                    footerColor: p.indigo,
                    onTap: () => Navigator.of(context).pushReplacementNamed(AppRoutes.budgets),
                  ),
                  _kpiCard(
                    p: p,
                    label: t('Group Trips'),
                    value: AppFormat.currency(kpis['totalTripSpend'], cur),
                    valueColor: p.ink,
                    icon: LucideIcons.plane,
                    iconColor: p.sky,
                    footer: '${kpis['activeTripsCount'] ?? 0} Active Trip(s)',
                    footerColor: p.sky,
                    onTap: () => Navigator.of(context).pushReplacementNamed(AppRoutes.groups),
                  ),
                ],
              ),
              const SizedBox(height: 14),

              // 6-Month Income vs Expense AreaChart
              LedgerCard(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      alignment: WrapAlignment.spaceBetween,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              t('Income Vs Expense Trend'),
                              style: AppTheme.display(color: p.ink, size: 14.5, weight: FontWeight.w700),
                            ),
                            Text(
                              '6-Month Income vs Expense Comparison From PostgreSQL',
                              style: AppTheme.body(color: p.inkMuted, size: 11),
                            ),
                          ],
                        ),
                        Container(
                          padding: const EdgeInsets.all(2),
                          decoration: BoxDecoration(
                            color: p.surfaceSubtle,
                            borderRadius: BorderRadius.circular(9),
                            border: Border.all(color: p.border),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              _togglePill(p, 'combined', 'Income vs Expense'),
                              _togglePill(p, 'expense', 'Expense Only'),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 16),
                    SizedBox(
                      height: 220,
                      child: trendData.isEmpty
                          ? Center(
                              child: Text(
                                'No Trend Data Yet',
                                style: AppTheme.body(color: p.inkMuted, size: 12),
                              ),
                            )
                          : _buildAreaChart(p, trendData),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 14),

              // Monthly BarChart
              LedgerCard(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      t('Monthly Income Vs Expense'),
                      style: AppTheme.display(color: p.ink, size: 14.5, weight: FontWeight.w700),
                    ),
                    Text(
                      'Side-By-Side Monthly Income & Expense Bar Comparison',
                      style: AppTheme.body(color: p.inkMuted, size: 11),
                    ),
                    const SizedBox(height: 14),
                    SizedBox(
                      height: 210,
                      child: trendData.isEmpty
                          ? Center(
                              child: Text(
                                'No Monthly Bar Data Yet',
                                style: AppTheme.body(color: p.inkMuted, size: 12),
                              ),
                            )
                          : _buildBarChart(p, trendData),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 14),

              // Expense Category Mix Donut PieChart
              LedgerCard(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      t('Expense Category Mix'),
                      style: AppTheme.display(color: p.ink, size: 14.5, weight: FontWeight.w700),
                    ),
                    Text(
                      'Distribution & Share By Category',
                      style: AppTheme.body(color: p.inkMuted, size: 11),
                    ),
                    const SizedBox(height: 14),
                    if (rawCats.isEmpty)
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 28),
                        child: Center(
                          child: Text(
                            'No Expense Data In Database Yet.',
                            style: AppTheme.body(color: p.inkMuted, size: 12),
                          ),
                        ),
                      )
                    else ...[
                      SizedBox(
                        height: 190,
                        child: Stack(
                          alignment: Alignment.center,
                          children: [
                            PieChart(
                              PieChartData(
                                sectionsSpace: 2,
                                centerSpaceRadius: 52,
                                sections: rawCats.asMap().entries.map((e) {
                                  final val = AppFormat.toDouble(e.value['total']);
                                  return PieChartSectionData(
                                    value: val > 0 ? val : 0.01,
                                    color: p.pieColors[e.key % p.pieColors.length],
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
                                  'TOTAL',
                                  style: AppTheme.body(color: p.inkMuted, size: 10, weight: FontWeight.w700),
                                ),
                                Text(
                                  AppFormat.currency(kpis['totalExpense'], cur),
                                  style: AppTheme.mono(color: p.ink, size: 12, weight: FontWeight.w800),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 12),
                      ...rawCats.take(6).toList().asMap().entries.map((e) {
                        final c = e.value;
                        final tot = AppFormat.toDouble(c['total']);
                        final pct = totalCatSpend > 0 ? ((tot / totalCatSpend) * 100).round() : 0;
                        final color = p.pieColors[e.key % p.pieColors.length];
                        return Padding(
                          padding: const EdgeInsets.only(bottom: 10),
                          child: Column(
                            children: [
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  Row(
                                    children: [
                                      Container(
                                        width: 8,
                                        height: 8,
                                        decoration: BoxDecoration(color: color, shape: BoxShape.circle),
                                      ),
                                      const SizedBox(width: 8),
                                      Text(
                                        AppFormat.label(c['category']?.toString()),
                                        style: AppTheme.body(color: p.inkSecondary, size: 12, weight: FontWeight.w600),
                                      ),
                                    ],
                                  ),
                                  Text(
                                    '${AppFormat.currency(tot, cur)} ($pct%)',
                                    style: AppTheme.mono(color: p.ink, size: 12),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 4),
                              ClipRRect(
                                borderRadius: BorderRadius.circular(999),
                                child: LinearProgressIndicator(
                                  value: (pct / 100).clamp(0.0, 1.0),
                                  minHeight: 5,
                                  backgroundColor: p.surfaceElevated,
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

              // Collapsible Recent Ledger Activity
              LedgerCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    InkWell(
                      borderRadius: const BorderRadius.vertical(top: Radius.circular(14)),
                      onTap: () => setState(() => _recentExpanded = !_recentExpanded),
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Row(
                          children: [
                            Icon(
                              _recentExpanded ? LucideIcons.chevronDown : LucideIcons.chevronRight,
                              size: 16,
                              color: p.ink,
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'Recent Ledger Activity (${recentPag['total'] ?? 0})',
                                    style: AppTheme.display(color: p.ink, size: 14, weight: FontWeight.w700),
                                  ),
                                  Text(
                                    'Tap to ${_recentExpanded ? 'collapse' : 'expand'} records',
                                    style: AppTheme.body(color: p.inkMuted, size: 11),
                                  ),
                                ],
                              ),
                            ),
                            LedgerButton(
                              label: 'Expenses',
                              variant: LedgerButtonVariant.secondary,
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              fontSize: 11.5,
                              onPressed: () =>
                                  Navigator.of(context).pushReplacementNamed(AppRoutes.expenses),
                            ),
                          ],
                        ),
                      ),
                    ),
                    if (_recentExpanded) ...[
                      Divider(height: 1, color: p.border),
                      if (recentRows.isEmpty)
                        Padding(
                          padding: const EdgeInsets.all(24),
                          child: Text(
                            'No Ledger Activity Recorded Yet.',
                            textAlign: TextAlign.center,
                            style: AppTheme.body(color: p.inkMuted, size: 12),
                          ),
                        )
                      else
                        ...recentRows.asMap().entries.map((entry) {
                          final row = entry.value;
                          final isIncome = row['recordType'] == 'Income';
                          return Container(
                            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
                            decoration: BoxDecoration(
                              border: Border(bottom: BorderSide(color: p.borderSubtle)),
                            ),
                            child: Row(
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        AppFormat.label(row['title']?.toString()),
                                        style: AppTheme.body(color: p.ink, size: 13, weight: FontWeight.w700),
                                      ),
                                      const SizedBox(height: 3),
                                      Wrap(
                                        spacing: 6,
                                        crossAxisAlignment: WrapCrossAlignment.center,
                                        children: [
                                          Text(
                                            AppFormat.date(row['recordDate']?.toString()),
                                            style: AppTheme.mono(color: p.inkMuted, size: 11),
                                          ),
                                          LedgerBadge(
                                            text: isIncome ? 'Income' : 'Expense',
                                            bg: isIncome ? p.emeraldBg : p.redBg,
                                            fg: isIncome ? p.emerald : p.red,
                                            border: isIncome ? p.emeraldBorder : p.redBorder,
                                          ),
                                          Text(
                                            AppFormat.label(row['category']?.toString()),
                                            style: AppTheme.body(color: p.inkSecondary, size: 11),
                                          ),
                                        ],
                                      ),
                                    ],
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Text(
                                  '${isIncome ? '+' : '-'} ${AppFormat.currency(row['amount'], cur)}',
                                  style: AppTheme.mono(
                                    color: isIncome ? p.emerald : p.ink,
                                    size: 13,
                                    weight: FontWeight.w800,
                                  ),
                                ),
                              ],
                            ),
                          );
                        }),
                      PaginationBar(
                        page: AppFormat.toInt(recentPag['page'], 1),
                        totalPages: AppFormat.toInt(recentPag['totalPages'], 1),
                        totalItems: AppFormat.toInt(recentPag['total'], 0),
                        pageSize: AppFormat.toInt(recentPag['limit'], 25),
                        onPageChange: (next) {
                          setState(() => _page = next);
                          _loadDashboard();
                        },
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(height: 16),

              // Embedded Aria AI Chatbot (RBAC gated)
              Container(
                key: _aiSectionKey,
                padding: const EdgeInsets.only(bottom: 48),
                child: canUseAi
                    ? RobotChatbot3D(
                        onQuotaUsed: () => auth.refreshUser(),
                        onDataMutated: (_) => _loadDashboard(),
                      )
                    : LedgerCard(
                        padding: const EdgeInsets.all(18),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Icon(LucideIcons.lock, color: p.redSolid, size: 20),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Text(
                                    'AI Financial Analysis Locked',
                                    style: AppTheme.display(color: p.ink, size: 14.5, weight: FontWeight.w700),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 6),
                            Text(
                              'Upgrade Your Plan To Unlock AI Financial Analysis & Chatbot.',
                              style: AppTheme.body(color: p.inkMuted, size: 12),
                            ),
                            const SizedBox(height: 12),
                            LedgerButton(
                              label: 'View Subscription Plans',
                              trailingIcon: LucideIcons.arrowUpRight,
                              onPressed: () =>
                                  Navigator.of(context).pushReplacementNamed(AppRoutes.billing),
                            ),
                          ],
                        ),
                      ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _togglePill(AppPalette p, String mode, String label) {
    final active = _chartMode == mode;
    return GestureDetector(
      onTap: () => setState(() => _chartMode = mode),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
        decoration: BoxDecoration(
          color: active ? (p.isDark ? p.indigo : const Color(0xFF111827)) : Colors.transparent,
          borderRadius: BorderRadius.circular(7),
        ),
        child: Text(
          label,
          style: AppTheme.body(
            color: active ? Colors.white : p.inkMuted,
            size: 11,
            weight: FontWeight.w600,
          ),
        ),
      ),
    );
  }

  Widget _kpiCard({
    required AppPalette p,
    required String label,
    required String value,
    required Color valueColor,
    required IconData icon,
    required Color iconColor,
    required String footer,
    required Color footerColor,
    required VoidCallback onTap,
  }) {
    return LedgerCard(
      padding: const EdgeInsets.all(13),
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Expanded(
                child: Text(
                  label.toUpperCase(),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: AppTheme.body(color: p.inkMuted, size: 10, weight: FontWeight.w700),
                ),
              ),
              Icon(icon, size: 16, color: iconColor),
            ],
          ),
          Text(
            value,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: AppTheme.display(color: valueColor, size: 17.5, weight: FontWeight.w800),
          ),
          Row(
            children: [
              Expanded(
                child: Text(
                  footer,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: AppTheme.body(color: footerColor, size: 10.5, weight: FontWeight.w600),
                ),
              ),
              Icon(LucideIcons.arrowUpRight, size: 12, color: footerColor),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildAreaChart(AppPalette p, List<Map<String, dynamic>> data) {
    final incomeSpots = <FlSpot>[];
    final expenseSpots = <FlSpot>[];
    double maxY = 100;

    for (int i = 0; i < data.length; i++) {
      final inc = AppFormat.toDouble(data[i]['income']);
      final exp = AppFormat.toDouble(data[i]['expense']);
      incomeSpots.add(FlSpot(i.toDouble(), inc));
      expenseSpots.add(FlSpot(i.toDouble(), exp));
      if (inc > maxY) maxY = inc;
      if (exp > maxY) maxY = exp;
    }

    return LineChart(
      LineChartData(
        minY: 0,
        maxY: maxY * 1.15,
        gridData: FlGridData(
          show: true,
          drawVerticalLine: false,
          getDrawingHorizontalLine: (_) => FlLine(color: p.chartGrid, strokeWidth: 1, dashArray: [4, 4]),
        ),
        borderData: FlBorderData(show: false),
        titlesData: FlTitlesData(
          topTitles: const AxisTitles(sideTitles: SideTitles(showTitles: false)),
          rightTitles: const AxisTitles(sideTitles: SideTitles(showTitles: false)),
          leftTitles: AxisTitles(
            sideTitles: SideTitles(
              showTitles: true,
              reservedSize: 40,
              getTitlesWidget: (v, _) => Text(
                AppFormat.axisCompact(v),
                style: AppTheme.mono(color: p.chartTick, size: 10, weight: FontWeight.w500),
              ),
            ),
          ),
          bottomTitles: AxisTitles(
            sideTitles: SideTitles(
              showTitles: true,
              interval: 1,
              getTitlesWidget: (v, _) {
                final i = v.toInt();
                if (i < 0 || i >= data.length) return const SizedBox.shrink();
                return Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text(
                    (data[i]['label'] ?? '').toString(),
                    style: AppTheme.body(color: p.chartTick, size: 10),
                  ),
                );
              },
            ),
          ),
        ),
        lineBarsData: [
          if (_chartMode == 'combined')
            LineChartBarData(
              spots: incomeSpots,
              isCurved: true,
              color: p.emerald,
              barWidth: 2.5,
              belowBarData: BarAreaData(
                show: true,
                color: p.emerald.withValues(alpha: 0.16),
              ),
            ),
          LineChartBarData(
            spots: expenseSpots,
            isCurved: true,
            color: p.expenseChartColor,
            barWidth: 2.5,
            belowBarData: BarAreaData(
              show: true,
              color: p.expenseChartColor.withValues(alpha: 0.16),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildBarChart(AppPalette p, List<Map<String, dynamic>> data) {
    double maxY = 100;
    for (final d in data) {
      final inc = AppFormat.toDouble(d['income']);
      final exp = AppFormat.toDouble(d['expense']);
      if (inc > maxY) maxY = inc;
      if (exp > maxY) maxY = exp;
    }

    return BarChart(
      BarChartData(
        maxY: maxY * 1.15,
        gridData: FlGridData(
          show: true,
          drawVerticalLine: false,
          getDrawingHorizontalLine: (_) => FlLine(color: p.chartGrid, strokeWidth: 1, dashArray: [4, 4]),
        ),
        borderData: FlBorderData(show: false),
        titlesData: FlTitlesData(
          topTitles: const AxisTitles(sideTitles: SideTitles(showTitles: false)),
          rightTitles: const AxisTitles(sideTitles: SideTitles(showTitles: false)),
          leftTitles: AxisTitles(
            sideTitles: SideTitles(
              showTitles: true,
              reservedSize: 40,
              getTitlesWidget: (v, _) => Text(
                AppFormat.axisCompact(v),
                style: AppTheme.mono(color: p.chartTick, size: 10, weight: FontWeight.w500),
              ),
            ),
          ),
          bottomTitles: AxisTitles(
            sideTitles: SideTitles(
              showTitles: true,
              getTitlesWidget: (v, _) {
                final i = v.toInt();
                if (i < 0 || i >= data.length) return const SizedBox.shrink();
                return Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text(
                    (data[i]['label'] ?? '').toString(),
                    style: AppTheme.body(color: p.chartTick, size: 10),
                  ),
                );
              },
            ),
          ),
        ),
        barGroups: data.asMap().entries.map((e) {
          return BarChartGroupData(
            x: e.key,
            barsSpace: 4,
            barRods: [
              BarChartRodData(
                toY: AppFormat.toDouble(e.value['income']),
                color: p.emerald,
                width: 10,
                borderRadius: const BorderRadius.vertical(top: Radius.circular(4)),
              ),
              BarChartRodData(
                toY: AppFormat.toDouble(e.value['expense']),
                color: p.expenseChartColor,
                width: 10,
                borderRadius: const BorderRadius.vertical(top: Radius.circular(4)),
              ),
            ],
          );
        }).toList(),
      ),
    );
  }
}
