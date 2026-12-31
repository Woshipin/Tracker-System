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
import '../../core/utils/image_utils.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/ledger_ui.dart';

/// Tax & Reports screen mirroring frontend/src/app/reports/page.tsx:
/// - Unified From ~ To date range auto-deriving YA assessment year
/// - 4 KPI Cards (LHDN Claimable Relief, Est. Tax Savings, Annual Income MYR, Annual Net Cash Flow MYR)
/// - Malaysia LHDN Personal Tax Relief Tracker with statutory cap progress bars
/// - JWT-authenticated Excel (.xlsx) & LHDN PDF statement export & share/save
class ReportsScreen extends StatefulWidget {
  const ReportsScreen({super.key});

  @override
  State<ReportsScreen> createState() => _ReportsScreenState();
}

class _ReportsScreenState extends State<ReportsScreen> {
  late String _startDate;
  late String _endDate;
  Map<String, dynamic>? _report;
  bool _loading = true;
  bool _refreshing = false;
  bool _exportingXlsx = false;
  bool _exportingPdf = false;

  String get _year {
    final fallback = '${DateTime.now().year}-01-01';
    final src = _startDate.isNotEmpty ? _startDate : (_endDate.isNotEmpty ? _endDate : fallback);
    return src.length >= 4 ? src.substring(0, 4) : '${DateTime.now().year}';
  }

  @override
  void initState() {
    super.initState();
    final range = AppFormat.currentMonthDateRange();
    _startDate = range.from;
    _endDate = range.to;
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadData(false));
  }

  Future<void> _loadData(bool showToast) async {
    final auth = context.read<AuthProvider>();
    if (!auth.canAccessPage('reports')) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    if (showToast && mounted) setState(() => _refreshing = true);
    try {
      final res = await ApiClient.instance.get(
        '/reports/tax-summary?year=${Uri.encodeQueryComponent(_year)}',
      );
      if (mounted) setState(() => _report = res);
      if (showToast && mounted) {
        context.read<AlertProvider>().showSuccess(
              'Reports Refreshed',
              'Synced LHDN Tax Totals & Live FX Rates.',
            );
      }
    } catch (err) {
      if (mounted) context.read<AlertProvider>().showError('Load Failed', err.toString());
    } finally {
      if (mounted) {
        setState(() {
          _loading = false;
          _refreshing = false;
        });
      }
    }
  }

  Future<void> _handleDownload(String type) async {
    if (type == 'xlsx' && _exportingXlsx) return;
    if (type == 'pdf' && _exportingPdf) return;
    setState(() {
      if (type == 'xlsx') {
        _exportingXlsx = true;
      } else {
        _exportingPdf = true;
      }
    });
    try {
      final bytes = await ApiClient.instance.downloadBytes(
        '/reports/export/$type?year=${Uri.encodeQueryComponent(_year)}',
      );
      final fileName = type == 'xlsx'
          ? 'tracker-system-financial-lhdn-$_year.xlsx'
          : 'tracker-system-lhdn-statement-$_year.pdf';
      final mime = type == 'xlsx'
          ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          : 'application/pdf';
      await AppImageUtils.saveAndShareBytes(bytes: bytes, fileName: fileName, mimeType: mime);
      if (mounted) {
        context.read<AlertProvider>().showSuccess(
              'Export Downloaded',
              '${type.toUpperCase()} Report For YA $_year Ready.',
            );
      }
    } catch (err) {
      if (mounted) context.read<AlertProvider>().showError('Export Failed', err.toString());
    } finally {
      if (mounted) {
        setState(() {
          _exportingXlsx = false;
          _exportingPdf = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = context.watch<LanguageProvider>().t;
    final totals = (_report?['totals'] as Map?) ?? {};
    final breakdown = (_report?['lhdn_breakdown'] as List? ?? []).cast<Map<String, dynamic>>();

    Widget kpiCard(String label, String value, String sub, {Color? valueColor}) {
      return LedgerCard(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              label.toUpperCase(),
              style: AppTheme.body(color: p.inkMuted, size: 10.5, weight: FontWeight.w700),
            ),
            const SizedBox(height: 6),
            Text(
              value,
              style: AppTheme.mono(color: valueColor ?? p.ink, size: 20, weight: FontWeight.w800),
            ),
            const SizedBox(height: 4),
            Text(sub, style: AppTheme.body(color: p.inkMuted, size: 11.5)),
          ],
        ),
      );
    }

    return AppShell(
      title: 'Tax & Reports',
      subtitle: 'Malaysia LHDN Tax Relief Tracker, Excel (.xlsx) & PDF Statement Export + Live Multi-Currency FX',
      currentRoute: AppRoutes.reports,
      requiredPageKey: 'reports',
      child: RefreshIndicator(
        onRefresh: () => _loadData(true),
        child: ListView(
          padding: const EdgeInsets.all(14),
          children: [
            // Date Range & Export Toolbar
            LedgerCard(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Wrap(
                    spacing: 10,
                    runSpacing: 10,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      SizedBox(
                        width: 170,
                        child: Row(
                          children: [
                            Text(t('From'), style: AppTheme.body(color: p.inkMuted, size: 11.5, weight: FontWeight.w600)),
                            const SizedBox(width: 6),
                            Expanded(
                              child: LedgerDateField(
                                value: _startDate,
                                onChanged: (v) {
                                  final prevYear = _year;
                                  setState(() => _startDate = v);
                                  if (_year != prevYear) _loadData(false);
                                },
                              ),
                            ),
                          ],
                        ),
                      ),
                      SizedBox(
                        width: 160,
                        child: Row(
                          children: [
                            Text(t('To'), style: AppTheme.body(color: p.inkMuted, size: 11.5, weight: FontWeight.w600)),
                            const SizedBox(width: 6),
                            Expanded(
                              child: LedgerDateField(
                                value: _endDate,
                                onChanged: (v) {
                                  final prevYear = _year;
                                  setState(() => _endDate = v);
                                  if (_year != prevYear) _loadData(false);
                                },
                              ),
                            ),
                          ],
                        ),
                      ),
                      LedgerBadge(text: 'YA $_year'),
                      LedgerButton(
                        label: 'Refresh',
                        icon: LucideIcons.refreshCw,
                        variant: LedgerButtonVariant.secondary,
                        loading: _refreshing,
                        loadingText: 'Refresh',
                        onPressed: () => _loadData(true),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Divider(height: 1, color: p.borderSubtle),
                  const SizedBox(height: 12),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      LedgerButton(
                        label: 'Export Excel (.xlsx)',
                        icon: LucideIcons.fileSpreadsheet,
                        loading: _exportingXlsx,
                        loadingText: 'Generating...',
                        onPressed: () => _handleDownload('xlsx'),
                      ),
                      LedgerButton(
                        label: 'Export LHDN PDF',
                        icon: LucideIcons.fileText,
                        variant: LedgerButtonVariant.secondary,
                        loading: _exportingPdf,
                        loadingText: 'Generating...',
                        onPressed: () => _handleDownload('pdf'),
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
                final cols = constraints.maxWidth >= 900 ? 4 : (constraints.maxWidth >= 520 ? 2 : 1);
                final width = (constraints.maxWidth - (cols - 1) * 10) / cols;
                return Wrap(
                  spacing: 10,
                  runSpacing: 10,
                  children: [
                    SizedBox(
                      width: width,
                      child: kpiCard(
                        'LHDN Claimable Relief (YA $_year)',
                        AppFormat.currency(totals['total_claimable_relief_myr'], 'MYR'),
                        '${AppFormat.toInt(totals['tagged_receipts_count'])} Tax-Tagged Receipts',
                        valueColor: p.emerald,
                      ),
                    ),
                    SizedBox(
                      width: width,
                      child: kpiCard(
                        'Est. Tax Savings (11% Bracket)',
                        AppFormat.currency(totals['estimated_tax_savings_myr'], 'MYR'),
                        'Based On Claimable Relief',
                      ),
                    ),
                    SizedBox(
                      width: width,
                      child: kpiCard(
                        'Annual Income (MYR)',
                        AppFormat.currency(totals['total_income_myr'], 'MYR'),
                        'Auto FX Converted To MYR',
                      ),
                    ),
                    SizedBox(
                      width: width,
                      child: kpiCard(
                        'Annual Net Cash Flow (MYR)',
                        AppFormat.currency(totals['net_cashflow_myr'], 'MYR'),
                        'Expenses: ${AppFormat.currency(totals['total_expense_myr'], 'MYR')}',
                      ),
                    ),
                  ],
                );
              },
            ),
            const SizedBox(height: 14),

            // Malaysia LHDN Personal Tax Relief Tracker
            LedgerCard(
              padding: const EdgeInsets.all(16),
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
                            Row(
                              children: [
                                Icon(LucideIcons.shieldCheck, size: 17, color: p.emerald),
                                const SizedBox(width: 7),
                                Expanded(
                                  child: Text(
                                    'Malaysia LHDN Personal Tax Relief Tracker (YA $_year)',
                                    style: AppTheme.display(color: p.ink, size: 14.5, weight: FontWeight.w700),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 4),
                            Text(
                              'Tag eligible receipts in Expense Tracker to automatically track statutory LHDN relief caps.',
                              style: AppTheme.body(color: p.inkMuted, size: 12),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: LedgerButton(
                      label: 'Download Tax Summary PDF',
                      icon: LucideIcons.download,
                      variant: LedgerButtonVariant.secondary,
                      loading: _exportingPdf,
                      loadingText: 'Generating...',
                      onPressed: () => _handleDownload('pdf'),
                    ),
                  ),
                  const SizedBox(height: 14),
                  if (_loading)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 28),
                      child: Center(
                        child: Text(
                          'Calculating LHDN Reliefs...',
                          style: AppTheme.body(color: p.inkMuted, size: 12.5),
                        ),
                      ),
                    )
                  else if (breakdown.isEmpty)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 24),
                      child: Center(
                        child: Text(
                          'No LHDN tax relief tags configured yet.',
                          style: AppTheme.body(color: p.inkMuted, size: 12.5),
                        ),
                      ),
                    )
                  else
                    Column(
                      children: breakdown.map((item) {
                        final pct = AppFormat.toDouble(item['utilization_pct']).clamp(0.0, 100.0);
                        return Container(
                          margin: const EdgeInsets.only(bottom: 10),
                          padding: const EdgeInsets.all(13),
                          decoration: BoxDecoration(
                            color: p.surfaceSubtle,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: p.border),
                          ),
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
                                          item['label']?.toString() ?? '',
                                          style: AppTheme.body(color: p.ink, size: 12.5, weight: FontWeight.w700),
                                        ),
                                        const SizedBox(height: 2),
                                        Text(
                                          '${AppFormat.toInt(item['receipt_count'])} receipt(s) · Remaining Cap: ${AppFormat.currency(item['remaining_cap_myr'], 'MYR')}',
                                          style: AppTheme.body(color: p.inkMuted, size: 11),
                                        ),
                                      ],
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  Column(
                                    crossAxisAlignment: CrossAxisAlignment.end,
                                    children: [
                                      Text(
                                        AppFormat.currency(item['claimable_myr'], 'MYR'),
                                        style: AppTheme.mono(color: p.ink, size: 12.5, weight: FontWeight.w700),
                                      ),
                                      Text(
                                        '/ ${AppFormat.currency(item['annual_cap_myr'], 'MYR')}',
                                        style: AppTheme.mono(color: p.inkMuted, size: 10.5),
                                      ),
                                    ],
                                  ),
                                ],
                              ),
                              const SizedBox(height: 8),
                              ClipRRect(
                                borderRadius: BorderRadius.circular(999),
                                child: LinearProgressIndicator(
                                  value: pct / 100.0,
                                  minHeight: 7,
                                  backgroundColor: p.border,
                                  valueColor: AlwaysStoppedAnimation<Color>(p.emeraldSolid),
                                ),
                              ),
                            ],
                          ),
                        );
                      }).toList(),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
