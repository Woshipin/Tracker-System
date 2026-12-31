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
import '../../shared/widgets/auto_schedule_modal.dart';
import '../../shared/widgets/filter_bar.dart';
import '../../shared/widgets/ledger_ui.dart';

/// Budgets & Alerts screen mirroring frontend/src/app/budgets/page.tsx:
/// - 4 KPI cards: Total Income, Spent So Far, Remaining, Over Budget
/// - Daily / Monthly / Yearly limits with Green / Yellow / Red 2px border & progress bars
/// - Strips legacy "trip:" prefix from budget card titles (e.g. "Malaysia Trip")
/// - Income cap enforcement with Custom Budget Mode override & Set Auto Budget modal
class BudgetsScreen extends StatefulWidget {
  const BudgetsScreen({super.key});

  @override
  State<BudgetsScreen> createState() => _BudgetsScreenState();
}

class _BudgetsScreenState extends State<BudgetsScreen> {
  String _periodFilter = 'all';
  late String _fromDate;
  late String _toDate;
  List<String> _categories = [
    'all',
    'dining',
    'groceries',
    'transport',
    'utilities',
    'shopping',
    'health',
    'entertainment',
    'travel',
    'education',
    'other',
  ];
  List<Map<String, dynamic>> _budgets = [];
  Map<String, dynamic> _summary = {
    'total_budget': 0,
    'total_spent': 0,
    'total_remaining': 0,
    'total_over_budget': 0,
    'overall_used_pct': 0,
    'alerts_count': 0,
    'total_income': 0,
    'income_remaining_for_budget': 0,
  };
  bool _loading = true;
  bool _refreshing = false;

  @override
  void initState() {
    super.initState();
    final range = AppFormat.currentMonthDateRange();
    _fromDate = range.from;
    _toDate = range.to;
    _loadCategories();
    _loadBudgets();
  }

  Future<void> _loadCategories() async {
    try {
      final res = await ApiClient.instance.request('/master/categories?module=expense');
      final list = ((res['items'] as List?) ?? [])
          .whereType<Map>()
          .map((e) => e['name'].toString())
          .toList();
      if (mounted && list.isNotEmpty) {
        setState(() => _categories = ['all', ...list.where((x) => x != 'all')]);
      }
    } catch (_) {}
  }

  Future<void> _loadBudgets({bool showToast = false}) async {
    if (showToast) setState(() => _refreshing = true);
    try {
      final params = <String, String>{};
      if (_periodFilter != 'all') params['period_type'] = _periodFilter;
      if (_fromDate.isNotEmpty) params['start_date'] = _fromDate;
      if (_toDate.isNotEmpty) params['end_date'] = _toDate;
      final qs = Uri(queryParameters: params).query;
      final res = await ApiClient.instance.request('/budgets?$qs');
      if (!mounted) return;
      setState(() {
        _budgets = ((res['budgets'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
        if (res['summary'] is Map) {
          _summary = {..._summary, ...Map<String, dynamic>.from(res['summary'] as Map)};
        }
      });
      await context.read<AuthProvider>().refreshNotificationCount();
      if (showToast && mounted) {
        context
            .read<AlertProvider>()
            .showSuccess('Budgets Refreshed', 'Live Budget Progress & Alerts Synced.');
      }
    } catch (e) {
      if (mounted) {
        context.read<AlertProvider>().showError('Failed To Load Budgets', e.toString());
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

  String _defaultPeriodValue(String periodType) {
    final now = DateTime.now();
    final y = now.year.toString();
    final m = now.month.toString().padLeft(2, '0');
    final d = now.day.toString().padLeft(2, '0');
    if (periodType == 'daily') return '$y-$m-$d';
    if (periodType == 'yearly') return y;
    return '$y-$m';
  }

  Future<void> _openFormModal({Map<String, dynamic>? editing}) async {
    final isEdit = editing != null;
    String category = (editing?['category'] ?? (_categories.contains('dining') ? 'dining' : 'all')).toString();
    if (!_categories.contains(category)) _categories.add(category);
    String periodType = (editing?['period_type'] ?? (_periodFilter == 'all' ? 'monthly' : _periodFilter)).toString();
    final periodCtrl = TextEditingController(
        text: (editing?['budget_month'] ?? _defaultPeriodValue(periodType)).toString());
    final limitCtrl = TextEditingController(
        text: editing != null ? AppFormat.toDouble(editing['monthly_limit']).toString() : '');
    final pctCtrl = TextEditingController(
        text: (editing?['alert_threshold_pct'] ?? 80).toString());
    final notesCtrl = TextEditingController(text: (editing?['notes'] ?? '').toString());
    bool isCustomOverride = editing?['is_custom_override'] == true;
    bool saving = false;

    await showLedgerModal(
      context: context,
      title: isEdit ? 'Edit Budget Limit' : 'Set Budget Limit',
      maxWidth: 520,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            final p = ctx.palette;
            final totalIncome = AppFormat.toDouble(_summary['total_income']);

            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const LedgerFieldLabel('Category *'),
                LedgerDropdown<String>(
                  value: category,
                  items: _categories
                      .map((c) => DropdownMenuItem(
                            value: c,
                            child: Text(c == 'all' ? 'All Categories Total' : AppFormat.label(c)),
                          ))
                      .toList(),
                  onChanged: (v) {
                    if (v != null) setModalState(() => category = v);
                  },
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('Period Type *'),
                          LedgerDropdown<String>(
                            value: periodType,
                            items: const [
                              DropdownMenuItem(value: 'daily', child: Text('Daily')),
                              DropdownMenuItem(value: 'monthly', child: Text('Monthly')),
                              DropdownMenuItem(value: 'yearly', child: Text('Yearly')),
                            ],
                            onChanged: (v) {
                              if (v != null) {
                                setModalState(() {
                                  periodType = v;
                                  periodCtrl.text = _defaultPeriodValue(v);
                                });
                              }
                            },
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          LedgerFieldLabel(periodType == 'daily'
                              ? 'Target Date *'
                              : periodType == 'yearly'
                                  ? 'Target Year *'
                                  : 'Target Month (YYYY-MM) *'),
                          TextField(
                            controller: periodCtrl,
                            style: AppTheme.mono(color: p.ink, size: 12.5),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('Limit Amount (MYR) *'),
                          TextField(
                            controller: limitCtrl,
                            keyboardType: const TextInputType.numberWithOptions(decimal: true),
                            style: AppTheme.mono(color: p.ink, size: 13),
                            decoration: const InputDecoration(hintText: 'e.g. 800.00'),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 10),
                    SizedBox(
                      width: 130,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('Red Alert (%) *'),
                          TextField(
                            controller: pctCtrl,
                            keyboardType: TextInputType.number,
                            style: AppTheme.mono(color: p.ink, size: 13),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                const LedgerFieldLabel('Notes'),
                TextField(controller: notesCtrl, style: AppTheme.body(color: p.ink, size: 12.5)),
                const SizedBox(height: 10),
                Container(
                  padding: const EdgeInsets.all(11),
                  decoration: BoxDecoration(
                    color: p.amberBg,
                    borderRadius: BorderRadius.circular(11),
                    border: Border.all(color: p.amberBorder),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      CheckboxListTile(
                        dense: true,
                        contentPadding: EdgeInsets.zero,
                        value: isCustomOverride,
                        title: Text(
                          'Custom Budget Mode (Allow Exceeding Total Income)',
                          style: AppTheme.body(color: p.amber, size: 12, weight: FontWeight.w700),
                        ),
                        onChanged: (v) => setModalState(() => isCustomOverride = v == true),
                      ),
                      Text(
                        'Current Total Income: ${AppFormat.currency(totalIncome)}. Leave unchecked to stay within Total Income.',
                        style: AppTheme.body(color: p.inkSecondary, size: 11),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 16),
                Row(
                  mainAxisAlignment: MainAxisAlignment.end,
                  children: [
                    LedgerButton(
                      label: 'Cancel',
                      variant: LedgerButtonVariant.secondary,
                      onPressed: saving ? null : () => Navigator.of(ctx).pop(),
                    ),
                    const SizedBox(width: 8),
                    LedgerButton(
                      label: isEdit ? 'Update Budget' : 'Save Budget',
                      loading: saving,
                      loadingText: 'Saving...',
                      onPressed: () async {
                        final alert = context.read<AlertProvider>();
                        final numLimit = double.tryParse(limitCtrl.text.trim()) ?? 0;
                        final pct = int.tryParse(pctCtrl.text.trim()) ?? 80;
                        if (numLimit <= 0) {
                          alert.showError('Invalid Limit', 'Budget Limit Must Be Greater Than 0.');
                          return;
                        }
                        if (pct < 10 || pct > 100) {
                          alert.showError('Invalid Threshold', 'Alert Threshold Must Be Between 10% And 100%.');
                          return;
                        }
                        if (!isCustomOverride && totalIncome > 0 && numLimit > totalIncome) {
                          alert.showError(
                            'Exceeds Total Income',
                            'Limit exceeds Total Income (${AppFormat.currency(totalIncome)}). Enable Custom Budget Mode to proceed.',
                          );
                          return;
                        }
                        setModalState(() => saving = true);
                        try {
                          final payload = {
                            'category': category,
                            'period_type': periodType,
                            'budget_month': periodCtrl.text.trim(),
                            'monthly_limit': numLimit,
                            'alert_threshold_pct': pct,
                            'is_custom_override': isCustomOverride,
                            'notes': notesCtrl.text.trim(),
                          };
                          final res = isEdit
                              ? await ApiClient.instance
                                  .request('/budgets/${editing['id']}', method: 'PUT', body: payload)
                              : await ApiClient.instance
                                  .request('/budgets', method: 'POST', body: payload);
                          if (ctx.mounted) Navigator.of(ctx).pop();
                          if (mounted) {
                            alert.showSuccess(
                              isEdit ? 'Budget Updated' : 'Budget Saved',
                              res['message']?.toString() ?? 'Saved.',
                            );
                            await _loadBudgets();
                          }
                        } catch (e) {
                          alert.showError('Save Budget Failed', e.toString());
                          if (ctx.mounted) setModalState(() => saving = false);
                        }
                      },
                    ),
                  ],
                ),
              ],
            );
          },
        );
      },
    );
  }

  Future<void> _deleteBudget(Map<String, dynamic> b) async {
    final ok = await showConfirmDeleteDialog(
      context: context,
      title: 'Delete Budget Limit',
      message:
          'Delete the ${AppFormat.label(b['category']?.toString())} (${b['period_type']}) budget for ${b['budget_month']}?',
      onConfirm: () async {
        await ApiClient.instance.request('/budgets/${b['id']}', method: 'DELETE');
      },
    );
    if (ok && mounted) {
      context.read<AlertProvider>().showSuccess('Budget Deleted', 'Budget removed.');
      await _loadBudgets();
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final totalIncome = AppFormat.toDouble(_summary['total_income']);
    final totalBudget = AppFormat.toDouble(_summary['total_budget']);
    final totalSpent = AppFormat.toDouble(_summary['total_spent']);
    final totalRemaining = AppFormat.toDouble(_summary['total_remaining']).clamp(0, double.infinity);
    final totalOver = AppFormat.toDouble(_summary['total_over_budget']);

    return AppShell(
      title: 'Budgets & Alerts',
      subtitle: 'Daily, Monthly & Yearly Limits With Live Pace Alerts',
      currentRoute: AppRoutes.budgets,
      requiredPageKey: 'budgets',
      child: RefreshIndicator(
        onRefresh: () => _loadBudgets(showToast: true),
        child: ListView(
          padding: const EdgeInsets.all(14),
          children: [
            FilterBar(
              startDate: _fromDate,
              onStartDateChanged: (v) {
                setState(() => _fromDate = v);
                _loadBudgets();
              },
              endDate: _toDate,
              onEndDateChanged: (v) {
                setState(() => _toDate = v);
                _loadBudgets();
              },
              status: _periodFilter,
              onStatusChanged: (v) {
                setState(() => _periodFilter = v);
                _loadBudgets();
              },
              statusLabel: 'Period',
              statusOptions: const [
                FilterOptionItem(value: 'all', label: 'All'),
                FilterOptionItem(value: 'daily', label: 'Daily'),
                FilterOptionItem(value: 'monthly', label: 'Monthly'),
                FilterOptionItem(value: 'yearly', label: 'Yearly'),
              ],
              onReset: () {
                final range = AppFormat.currentMonthDateRange();
                setState(() {
                  _periodFilter = 'all';
                  _fromDate = range.from;
                  _toDate = range.to;
                });
                _loadBudgets();
              },
              onRefresh: () => _loadBudgets(showToast: true),
              refreshing: _refreshing,
              bottomLeftSlot: Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  LedgerButton(
                    label: 'Set Budget Limit',
                    icon: LucideIcons.plus,
                    onPressed: () => _openFormModal(),
                  ),
                  LedgerButton(
                    label: 'Set Auto Budget',
                    icon: LucideIcons.repeat,
                    variant: LedgerButtonVariant.secondary,
                    onPressed: () => showAutoScheduleModal(
                      context: context,
                      moduleType: 'budget',
                      totalIncome: totalIncome,
                      allocatedBudget: totalBudget,
                      onChanged: () => _loadBudgets(),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),

            // 4 KPI Cards: Total Income / Spent So Far / Remaining / Over Budget
            GridView.count(
              crossAxisCount: 2,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              crossAxisSpacing: 10,
              mainAxisSpacing: 10,
              childAspectRatio: 1.65,
              children: [
                _kpi(p, 'TOTAL INCOME', AppFormat.currency(totalIncome), p.emerald,
                    'Planned: ${AppFormat.currency(totalBudget)}'),
                _kpi(p, 'SPENT SO FAR', AppFormat.currency(totalSpent), p.ink,
                    '${_summary['overall_used_pct'] ?? 0}% Of Planned'),
                _kpi(p, 'REMAINING', AppFormat.currency(totalRemaining), p.emerald,
                    'Left Within Budget'),
                _kpi(p, 'OVER BUDGET', AppFormat.currency(totalOver),
                    totalOver > 0 ? p.red : p.emerald,
                    totalOver > 0 ? '${_summary['alerts_count'] ?? 0} Exceeded' : 'Within Limit'),
              ],
            ),
            const SizedBox(height: 14),

            if (_loading)
              const Padding(
                padding: EdgeInsets.all(36),
                child: Center(child: CircularProgressIndicator()),
              )
            else if (_budgets.isEmpty)
              LedgerCard(
                padding: const EdgeInsets.all(32),
                child: Column(
                  children: [
                    Icon(LucideIcons.target, size: 36, color: p.inkMuted),
                    const SizedBox(height: 10),
                    Text(
                      'No Budget Limits Configured',
                      style: AppTheme.display(color: p.ink, size: 15, weight: FontWeight.w700),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'Set Daily, Monthly, or Yearly spending limits to receive Green / Yellow / Red pace alerts.',
                      textAlign: TextAlign.center,
                      style: AppTheme.body(color: p.inkMuted, size: 12),
                    ),
                  ],
                ),
              )
            else
              ..._budgets.map((b) {
                final pace = (b['pace_status'] ?? 'on_track').toString();
                final isRed = pace == 'exceeded' || pace == 'pace_warning';
                final isYellow = pace == 'approaching';
                final statusColor = isRed ? p.redSolid : (isYellow ? p.amber : p.emerald);
                final usedPct = AppFormat.toDouble(b['used_pct']).clamp(0, 100);
                final rawCat = (b['category'] ?? '').toString();
                final title = rawCat == 'all'
                    ? 'All Categories Total'
                    : AppFormat.label(rawCat.replaceFirst(RegExp(r'^trip:\s*', caseSensitive: false), ''));
                final spent = AppFormat.toDouble(b['spent_amount']);
                final limit = AppFormat.toDouble(b['monthly_limit']);

                return Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: LedgerCard(
                    padding: const EdgeInsets.all(15),
                    borderColor: statusColor,
                    borderWidth: 1.8,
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
                                  Wrap(
                                    spacing: 6,
                                    runSpacing: 4,
                                    crossAxisAlignment: WrapCrossAlignment.center,
                                    children: [
                                      Text(
                                        title,
                                        style: AppTheme.display(
                                          color: p.ink,
                                          size: 15,
                                          weight: FontWeight.w800,
                                        ),
                                      ),
                                      LedgerBadge(text: '${b['period_type']} · ${b['budget_month']}'),
                                      LedgerBadge(
                                        text: pace == 'exceeded'
                                            ? 'Limit Exceeded'
                                            : isRed
                                                ? 'Near Limit'
                                                : isYellow
                                                    ? 'Midway'
                                                    : 'Safe',
                                        bg: isRed ? p.redBg : (isYellow ? p.amberBg : p.emeraldBg),
                                        fg: isRed ? p.red : (isYellow ? p.amber : p.emerald),
                                        border: isRed
                                            ? p.redBorder
                                            : (isYellow ? p.amberBorder : p.emeraldBorder),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 3),
                                  Text(
                                    'Alert At: ${b['alert_threshold_pct']}% · ${b['days_remaining']} day(s) left',
                                    style: AppTheme.body(color: p.inkMuted, size: 11.5),
                                  ),
                                ],
                              ),
                            ),
                            Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                InkWell(
                                  borderRadius: BorderRadius.circular(8),
                                  onTap: () => _openFormModal(editing: b),
                                  child: Container(
                                    padding: const EdgeInsets.all(6),
                                    decoration: BoxDecoration(
                                      color: p.surfaceSubtle,
                                      borderRadius: BorderRadius.circular(8),
                                      border: Border.all(color: p.border),
                                    ),
                                    child: Icon(LucideIcons.pencil, size: 14, color: p.inkSecondary),
                                  ),
                                ),
                                const SizedBox(width: 6),
                                InkWell(
                                  borderRadius: BorderRadius.circular(8),
                                  onTap: () => _deleteBudget(b),
                                  child: Container(
                                    padding: const EdgeInsets.all(6),
                                    decoration: BoxDecoration(
                                      color: p.redBg,
                                      borderRadius: BorderRadius.circular(8),
                                      border: Border.all(color: p.redBorder),
                                    ),
                                    child: Icon(LucideIcons.trash2, size: 14, color: p.red),
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ),
                        const SizedBox(height: 12),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(
                              AppFormat.currency(spent),
                              style: AppTheme.mono(color: p.ink, size: 13.5, weight: FontWeight.w800),
                            ),
                            Text(
                              '/ ${AppFormat.currency(limit)} (${b['used_pct']}%)',
                              style: AppTheme.mono(color: p.inkMuted, size: 12),
                            ),
                          ],
                        ),
                        const SizedBox(height: 6),
                        ClipRRect(
                          borderRadius: BorderRadius.circular(999),
                          child: LinearProgressIndicator(
                            value: (usedPct / 100).clamp(0.0, 1.0),
                            minHeight: 8,
                            backgroundColor: p.surfaceElevated,
                            valueColor: AlwaysStoppedAnimation<Color>(statusColor),
                          ),
                        ),
                        const SizedBox(height: 10),
                        Row(
                          children: [
                            Expanded(
                              child: Container(
                                padding: const EdgeInsets.all(9),
                                decoration: BoxDecoration(
                                  color: p.surfaceSubtle,
                                  borderRadius: BorderRadius.circular(10),
                                  border: Border.all(color: p.border),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text('Projected End', style: AppTheme.body(color: p.inkMuted, size: 10.5)),
                                    Text(
                                      AppFormat.currency(b['projected_total']),
                                      style: AppTheme.mono(color: p.ink, size: 12.5, weight: FontWeight.w700),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Container(
                                padding: const EdgeInsets.all(9),
                                decoration: BoxDecoration(
                                  color: p.surfaceSubtle,
                                  borderRadius: BorderRadius.circular(10),
                                  border: Border.all(color: p.border),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text('Safe Daily Spend', style: AppTheme.body(color: p.inkMuted, size: 10.5)),
                                    Text(
                                      '${AppFormat.currency(b['daily_safe_spend'])}/day',
                                      style: AppTheme.mono(color: p.ink, size: 12.5, weight: FontWeight.w700),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ],
                        ),
                        if (spent > limit) ...[
                          const SizedBox(height: 8),
                          Container(
                            padding: const EdgeInsets.all(9),
                            decoration: BoxDecoration(
                              color: p.redBg,
                              borderRadius: BorderRadius.circular(9),
                              border: Border.all(color: p.redBorder),
                            ),
                            child: Text(
                              'Exceeded limit by ${AppFormat.currency(spent - limit)}! Notification alert sent.',
                              style: AppTheme.body(color: p.red, size: 11.5, weight: FontWeight.w600),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                );
              }),
          ],
        ),
      ),
    );
  }

  Widget _kpi(AppPalette p, String label, String val, Color valColor, String sub) {
    return LedgerCard(
      padding: const EdgeInsets.all(13),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label, style: AppTheme.body(color: p.inkMuted, size: 10, weight: FontWeight.w700)),
          Text(
            val,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: AppTheme.display(color: valColor, size: 17, weight: FontWeight.w800),
          ),
          Text(
            sub,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: AppTheme.body(color: p.inkMuted, size: 10.5),
          ),
        ],
      ),
    );
  }
}
