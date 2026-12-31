import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:share_plus/share_plus.dart';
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

/// Admin All Transactions screen mirroring frontend/src/app/admin/transactions/page.tsx.
class AdminTransactionsScreen extends StatefulWidget {
  const AdminTransactionsScreen({super.key});

  @override
  State<AdminTransactionsScreen> createState() => _AdminTransactionsScreenState();
}

class _AdminTransactionsScreenState extends State<AdminTransactionsScreen> {
  List<Map<String, dynamic>> _transactions = [];
  int _page = 1;
  int _totalPages = 1;
  int _totalItems = 0;
  final int _limit = 25;

  final _searchCtrl = TextEditingController();
  Timer? _debounce;
  String _debouncedSearch = '';
  String _status = 'All';
  late String _startDate;
  late String _endDate;
  bool _loading = true;
  bool _refreshing = false;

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
    _debounce?.cancel();
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadData(bool showToast) async {
    final auth = context.read<AuthProvider>();
    if (!auth.canAccessPage('admin_transactions')) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    if (showToast && mounted) setState(() => _refreshing = true);
    try {
      final params = <String, String>{'page': '$_page', 'limit': '$_limit'};
      if (_debouncedSearch.trim().isNotEmpty) params['search'] = _debouncedSearch.trim();
      if (_status != 'All') params['status'] = _status;
      if (_startDate.isNotEmpty) params['startDate'] = _startDate;
      if (_endDate.isNotEmpty) params['endDate'] = _endDate;
      final qs = Uri(queryParameters: params).query;

      final res = await ApiClient.instance.get('/subscriptions/admin/overview?$qs');
      final list = (res['transactions'] as List? ?? []).cast<Map<String, dynamic>>();
      final pag = (res['transactionsPagination'] as Map?) ?? {};

      if (mounted) {
        setState(() {
          _transactions = list;
          _totalItems = AppFormat.toInt(pag['total'], list.length);
          _page = AppFormat.toInt(pag['page'], _page);
          _totalPages = AppFormat.toInt(pag['totalPages'], 1).clamp(1, 9999);
        });
      }
      if (showToast && mounted) {
        context.read<AlertProvider>().showSuccess('Transactions Refreshed', 'Platform Payment Ledger Synced.');
      }
    } catch (err) {
      if (err is ApiError && err.status == 403) return;
      if (mounted) context.read<AlertProvider>().showError('Failed To Load Transactions', err.toString());
    } finally {
      if (mounted) {
        setState(() {
          _loading = false;
          _refreshing = false;
        });
      }
    }
  }

  void _onSearchChanged(String val) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 300), () {
      if (!mounted) return;
      setState(() {
        _debouncedSearch = val;
        _page = 1;
      });
      _loadData(false);
    });
  }

  void _openReceiptModal(Map<String, dynamic> tx) {
    final text = [
      'Tracker System App — Official Receipt',
      'Receipt No: ${tx['receiptNo']}',
      'Subscriber: ${tx['subscriberName']} (${tx['subscriberEmail']})',
      'Plan: ${tx['planName']}',
      'Payment Method: ${tx['paymentMethod']}',
      'Paid Date: ${AppFormat.dateTime(tx['paidAt'])}',
      'Total Paid: ${AppFormat.currency(tx['grandTotal'], 'MYR')}',
    ].join('\n');

    showLedgerModal(
      context: context,
      title: 'Official Receipt',
      subtitle: 'Tracker System App',
      maxWidth: 440,
      builder: (ctx) {
        final p = ctx.palette;
        Widget row(String k, String v, {bool mono = false}) => Padding(
              padding: const EdgeInsets.symmetric(vertical: 4.5),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(k, style: AppTheme.body(color: p.inkMuted, size: 12)),
                  const SizedBox(width: 10),
                  Flexible(
                    child: Text(
                      v,
                      textAlign: TextAlign.right,
                      style: mono
                          ? AppTheme.mono(color: p.ink, size: 12, weight: FontWeight.w700)
                          : AppTheme.body(color: p.ink, size: 12, weight: FontWeight.w600),
                    ),
                  ),
                ],
              ),
            );
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            row('Receipt No', tx['receiptNo']?.toString() ?? '-', mono: true),
            row('Subscriber', tx['subscriberName']?.toString() ?? '-'),
            row('Email', tx['subscriberEmail']?.toString() ?? '-'),
            row('Plan', tx['planName']?.toString() ?? '-'),
            row('Payment Method', tx['paymentMethod']?.toString() ?? '-'),
            const SizedBox(height: 8),
            Divider(height: 1, color: p.border),
            const SizedBox(height: 8),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text('Total Paid', style: AppTheme.display(color: p.ink, size: 14, weight: FontWeight.w800)),
                Text(
                  AppFormat.currency(tx['grandTotal'], 'MYR'),
                  style: AppTheme.mono(color: p.ink, size: 15, weight: FontWeight.w800),
                ),
              ],
            ),
            const SizedBox(height: 14),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              alignment: WrapAlignment.end,
              children: [
                LedgerButton(
                  label: 'Copy',
                  icon: LucideIcons.copy,
                  variant: LedgerButtonVariant.secondary,
                  onPressed: () async {
                    await Clipboard.setData(ClipboardData(text: text));
                    if (mounted) {
                      context.read<AlertProvider>().showSuccess('Copied', 'Receipt copied to clipboard.');
                    }
                  },
                ),
                LedgerButton(
                  label: 'Share Receipt',
                  icon: LucideIcons.share2,
                  onPressed: () => SharePlus.instance.share(ShareParams(text: text)),
                ),
                LedgerButton(
                  label: 'Close',
                  variant: LedgerButtonVariant.secondary,
                  onPressed: () => Navigator.of(ctx).pop(),
                ),
              ],
            ),
          ],
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    return AppShell(
      title: 'All Transactions',
      subtitle: 'Complete Platform Payment Ledger & Receipts Across Every Subscriber',
      currentRoute: AppRoutes.adminTransactions,
      requiredPageKey: 'admin_transactions',
      child: RefreshIndicator(
        onRefresh: () => _loadData(true),
        child: ListView(
          padding: const EdgeInsets.all(14),
          children: [
            FilterBar(
              searchController: _searchCtrl,
              onSearchChanged: _onSearchChanged,
              searchPlaceholder: 'Search Receipt, User, Email, Or Plan...',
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
              status: _status,
              onStatusChanged: (v) {
                setState(() {
                  _status = v;
                  _page = 1;
                });
                _loadData(false);
              },
              statusOptions: const [
                FilterOptionItem(value: 'All', label: 'All'),
                FilterOptionItem(value: 'Paid', label: 'Paid'),
              ],
              onReset: () {
                _searchCtrl.clear();
                setState(() {
                  _debouncedSearch = '';
                  _status = 'All';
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
            LedgerCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (_loading)
                    Padding(
                      padding: const EdgeInsets.all(32),
                      child: Center(
                        child: Text('Loading Transactions...', style: AppTheme.body(color: p.inkMuted, size: 13)),
                      ),
                    )
                  else if (_transactions.isEmpty)
                    Padding(
                      padding: const EdgeInsets.all(32),
                      child: Center(
                        child: Text(
                          'No Transaction Records Found.',
                          style: AppTheme.body(color: p.inkMuted, size: 12.5),
                        ),
                      ),
                    )
                  else ...[
                    ListView.separated(
                      shrinkWrap: true,
                      physics: const NeverScrollableScrollPhysics(),
                      itemCount: _transactions.length,
                      separatorBuilder: (_, _) => Divider(height: 1, color: p.borderSubtle),
                      itemBuilder: (_, idx) {
                        final tx = _transactions[idx];
                        final rowNo = (_page - 1) * _limit + idx + 1;
                        return Padding(
                          padding: const EdgeInsets.all(14),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          '$rowNo. ${tx['receiptNo']}',
                                          style: AppTheme.mono(color: p.ink, size: 13, weight: FontWeight.w700),
                                        ),
                                        Text(
                                          '${tx['subscriberName']} · ${tx['subscriberEmail']}',
                                          style: AppTheme.body(color: p.inkMuted, size: 11.5),
                                        ),
                                      ],
                                    ),
                                  ),
                                  Text(
                                    AppFormat.currency(tx['grandTotal'], 'MYR'),
                                    style: AppTheme.mono(color: p.ink, size: 14, weight: FontWeight.w800),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 6),
                              Wrap(
                                spacing: 8,
                                runSpacing: 4,
                                children: [
                                  LedgerBadge(text: tx['planName']?.toString() ?? ''),
                                  Text(
                                    tx['paymentMethod']?.toString() ?? '',
                                    style: AppTheme.body(color: p.inkSecondary, size: 11.5),
                                  ),
                                  Text(
                                    AppFormat.dateTime(tx['paidAt']),
                                    style: AppTheme.mono(color: p.inkMuted, size: 11),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 8),
                              LedgerButton(
                                label: 'View Receipt',
                                icon: LucideIcons.eye,
                                variant: LedgerButtonVariant.secondary,
                                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                fontSize: 11.5,
                                onPressed: () => _openReceiptModal(tx),
                              ),
                            ],
                          ),
                        );
                      },
                    ),
                    PaginationBar(
                      page: _page,
                      totalPages: _totalPages,
                      totalItems: _totalItems,
                      pageSize: _limit,
                      onPageChange: (next) {
                        setState(() => _page = next);
                        _loadData(false);
                      },
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
