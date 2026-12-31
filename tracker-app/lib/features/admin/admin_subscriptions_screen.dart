import 'dart:async';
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

/// Admin All Subscriptions screen mirroring frontend/src/app/admin/subscriptions/page.tsx.
class AdminSubscriptionsScreen extends StatefulWidget {
  const AdminSubscriptionsScreen({super.key});

  @override
  State<AdminSubscriptionsScreen> createState() => _AdminSubscriptionsScreenState();
}

class _AdminSubscriptionsScreenState extends State<AdminSubscriptionsScreen> {
  List<Map<String, dynamic>> _subscriptions = [];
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
    if (!auth.canAccessPage('admin_subscriptions')) {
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
      final list = (res['subscriptions'] as List? ?? []).cast<Map<String, dynamic>>();
      final pag = (res['subscriptionsPagination'] as Map?) ?? {};

      if (mounted) {
        setState(() {
          _subscriptions = list;
          _totalItems = AppFormat.toInt(pag['total'], list.length);
          _page = AppFormat.toInt(pag['page'], _page);
          _totalPages = AppFormat.toInt(pag['totalPages'], 1).clamp(1, 9999);
        });
      }
      if (showToast && mounted) {
        context.read<AlertProvider>().showSuccess('Subscriptions Refreshed', 'Subscription Registry Synced.');
      }
    } catch (err) {
      if (err is ApiError && err.status == 403) return;
      if (mounted) context.read<AlertProvider>().showError('Failed To Load Subscriptions', err.toString());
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

  void _openViewModal(Map<String, dynamic> s) {
    showLedgerModal(
      context: context,
      title: 'Subscription Record',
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
                          ? AppTheme.mono(color: p.ink, size: 12, weight: FontWeight.w600)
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
            row('Subscriber', s['fullName']?.toString() ?? '-'),
            row('Email', s['email']?.toString() ?? '-'),
            row('Plan', s['planName']?.toString() ?? '-'),
            row('Amount', '${AppFormat.currency(s['amount'], 'MYR')} (${s['billingCycle']})', mono: true),
            row(
              'Saved Card',
              (s['cardMasked'] ?? '').toString().isNotEmpty ? '${s['cardBrand']} ${s['cardMasked']}' : 'None',
              mono: true,
            ),
            row('Expires', AppFormat.date(s['expiresAt']), mono: true),
            const SizedBox(height: 14),
            Align(
              alignment: Alignment.centerRight,
              child: LedgerButton(
                label: 'Close',
                variant: LedgerButtonVariant.secondary,
                onPressed: () => Navigator.of(ctx).pop(),
              ),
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
      title: 'All Subscriptions',
      subtitle: 'Platform-Wide Subscription Registry Across Every Registered User',
      currentRoute: AppRoutes.adminSubscriptions,
      requiredPageKey: 'admin_subscriptions',
      child: RefreshIndicator(
        onRefresh: () => _loadData(true),
        child: ListView(
          padding: const EdgeInsets.all(14),
          children: [
            FilterBar(
              searchController: _searchCtrl,
              onSearchChanged: _onSearchChanged,
              searchPlaceholder: 'Search User, Email, Or Plan...',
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
                FilterOptionItem(value: 'Active', label: 'Active'),
                FilterOptionItem(value: 'Superseded', label: 'Superseded'),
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
                        child: Text('Loading Subscriptions...', style: AppTheme.body(color: p.inkMuted, size: 13)),
                      ),
                    )
                  else if (_subscriptions.isEmpty)
                    Padding(
                      padding: const EdgeInsets.all(32),
                      child: Center(
                        child: Text(
                          'No Subscription Records Found.',
                          style: AppTheme.body(color: p.inkMuted, size: 12.5),
                        ),
                      ),
                    )
                  else ...[
                    ListView.separated(
                      shrinkWrap: true,
                      physics: const NeverScrollableScrollPhysics(),
                      itemCount: _subscriptions.length,
                      separatorBuilder: (_, _) => Divider(height: 1, color: p.borderSubtle),
                      itemBuilder: (_, idx) {
                        final s = _subscriptions[idx];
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
                                          '$rowNo. ${s['fullName']}',
                                          style: AppTheme.display(color: p.ink, size: 13.5, weight: FontWeight.w700),
                                        ),
                                        Text(
                                          s['email']?.toString() ?? '',
                                          style: AppTheme.body(color: p.inkMuted, size: 11.5),
                                        ),
                                      ],
                                    ),
                                  ),
                                  LedgerBadge(
                                    text: s['status']?.toString() ?? 'Active',
                                    bg: p.emeraldBg,
                                    fg: p.emerald,
                                    border: p.emeraldBorder,
                                  ),
                                ],
                              ),
                              const SizedBox(height: 8),
                              Wrap(
                                spacing: 10,
                                runSpacing: 4,
                                children: [
                                  Text(
                                    '${s['planName']} · ${AppFormat.currency(s['amount'], 'MYR')} (${s['billingCycle']})',
                                    style: AppTheme.mono(color: p.ink, size: 12, weight: FontWeight.w700),
                                  ),
                                  Text(
                                    s['autoRenew'] == true
                                        ? 'Auto-Renew: ${s['cardBrand']} •••• ${s['cardLast4']}'
                                        : 'Auto-Renew: Off',
                                    style: AppTheme.body(
                                      color: s['autoRenew'] == true ? p.emerald : p.inkMuted,
                                      size: 11.5,
                                      weight: FontWeight.w600,
                                    ),
                                  ),
                                  Text(
                                    'Expires: ${AppFormat.date(s['expiresAt'])}',
                                    style: AppTheme.mono(color: p.inkMuted, size: 11),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 8),
                              LedgerButton(
                                label: 'View',
                                icon: LucideIcons.eye,
                                variant: LedgerButtonVariant.secondary,
                                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                fontSize: 11.5,
                                onPressed: () => _openViewModal(s),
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
