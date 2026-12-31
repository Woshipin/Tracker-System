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

/// System Audit Logs screen mirroring frontend/src/app/admin/audit/page.tsx:
/// - SuperAdmin-exclusive real-time PostgreSQL audit trail with Module & Action filters
/// - Full non-truncated details, View modal & SuperAdmin Delete
class AdminAuditScreen extends StatefulWidget {
  const AdminAuditScreen({super.key});

  @override
  State<AdminAuditScreen> createState() => _AdminAuditScreenState();
}

class _AdminAuditScreenState extends State<AdminAuditScreen> {
  static const List<String> _auditModules = [
    'All',
    'Authentication',
    'Profile',
    'Expenses',
    'Income',
    'Budgets & Alerts',
    'Recurring Bills',
    'Friend Splits',
    'Group Trips',
    'Friend Records',
    'Tax & Reports',
    'Notifications',
    'Plans',
    'Subscriptions',
    'Payment Cards',
    'SaaS Overview',
    'Users',
    'Roles',
    'AI Chat',
    'System',
  ];

  static const List<String> _auditActions = [
    'All',
    'Login',
    'Register',
    'Logout',
    'Refresh',
    'Created',
    'Updated',
    'Deleted',
    'Paid',
    'Reminder',
    'AI Scan',
    'AI Chat',
    'AI Analysis',
    'Subscribed',
    'Auto-Renew',
    'Permission',
    'Change Password',
    'Forgot Password',
    'Reset Password',
    'Note',
  ];

  List<Map<String, dynamic>> _logs = [];
  int _page = 1;
  int _totalPages = 1;
  int _totalItems = 0;
  final int _limit = 25;

  final _searchCtrl = TextEditingController();
  Timer? _debounce;
  String _debouncedSearch = '';
  String _moduleFilter = 'All';
  String _actionFilter = 'All';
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
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadLogs(false));
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadLogs(bool showToast) async {
    final auth = context.read<AuthProvider>();
    if (!auth.canAccessPage('admin_audit') || auth.user?.role != 'superadmin') {
      if (mounted) setState(() => _loading = false);
      return;
    }
    if (showToast && mounted) setState(() => _refreshing = true);
    try {
      final params = <String, String>{'page': '$_page', 'limit': '$_limit'};
      if (_debouncedSearch.trim().isNotEmpty) params['search'] = _debouncedSearch.trim();
      if (_moduleFilter != 'All') params['module'] = _moduleFilter;
      if (_actionFilter != 'All') params['action'] = _actionFilter;
      if (_startDate.isNotEmpty) params['startDate'] = _startDate;
      if (_endDate.isNotEmpty) params['endDate'] = _endDate;
      final qs = Uri(queryParameters: params).query;

      final res = await ApiClient.instance.get('/audit-logs?$qs');
      final list = (res['logs'] as List? ?? []).cast<Map<String, dynamic>>();
      final pag = (res['pagination'] as Map?) ?? {};

      if (mounted) {
        setState(() {
          _logs = list;
          _totalItems = AppFormat.toInt(pag['total'], list.length);
          _page = AppFormat.toInt(pag['page'], _page);
          _totalPages = AppFormat.toInt(pag['totalPages'], 1).clamp(1, 9999);
        });
      }
      if (showToast && mounted) {
        context.read<AlertProvider>().showSuccess('Audit Logs Refreshed', 'Real-Time Audit Trail Updated.');
      }
    } catch (err) {
      if (err is ApiError && err.status == 403) return;
      if (mounted) context.read<AlertProvider>().showError('Failed To Load Audit Logs', err.toString());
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
      _loadLogs(false);
    });
  }

  void _openViewModal(Map<String, dynamic> log) {
    showLedgerModal(
      context: context,
      title: 'Audit Log · ${log['logCode'] ?? ''}',
      subtitle: '${log['module'] ?? ''} · ${log['action'] ?? ''}',
      maxWidth: 520,
      builder: (ctx) {
        final p = ctx.palette;
        Widget row(String k, String v, {bool mono = false, bool bold = false}) => Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(k, style: AppTheme.body(color: p.inkMuted, size: 12)),
                  const SizedBox(width: 10),
                  Flexible(
                    child: Text(
                      v,
                      textAlign: TextAlign.right,
                      style: mono
                          ? AppTheme.mono(color: p.ink, size: 11.5, weight: bold ? FontWeight.w700 : FontWeight.w500)
                          : AppTheme.body(color: p.ink, size: 12, weight: bold ? FontWeight.w700 : FontWeight.w500),
                    ),
                  ),
                ],
              ),
            );
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            row('Record UUID', log['id']?.toString() ?? '-', mono: true),
            row('Log Code', log['logCode']?.toString() ?? '-', mono: true, bold: true),
            row('Actor', log['actor']?.toString() ?? '-', bold: true),
            row('Role', log['role']?.toString() ?? '-'),
            row('Module', log['module']?.toString() ?? '-', bold: true),
            row('Action', log['action']?.toString() ?? '-', bold: true),
            row('Target', log['target']?.toString() ?? '-', bold: true),
            row('Timestamp', AppFormat.dateTime(log['createdAt']), mono: true),
            const SizedBox(height: 10),
            Divider(height: 1, color: p.border),
            const SizedBox(height: 10),
            Text('Full Details', style: AppTheme.body(color: p.inkMuted, size: 11.5, weight: FontWeight.w700)),
            const SizedBox(height: 5),
            Container(
              padding: const EdgeInsets.all(11),
              decoration: BoxDecoration(
                color: p.surfaceSubtle,
                borderRadius: BorderRadius.circular(11),
                border: Border.all(color: p.border),
              ),
              child: Text(
                (log['details'] ?? '').toString().isNotEmpty ? log['details'].toString() : '—',
                style: AppTheme.body(color: p.ink, size: 12, height: 1.45),
              ),
            ),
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

  Future<void> _confirmDelete(Map<String, dynamic> log) async {
    await showConfirmDeleteDialog(
      context: context,
      title: 'Delete Audit Log',
      message: 'Permanently delete audit log "${log['logCode']}" (${log['action']})?',
      onConfirm: () async {
        final res = await ApiClient.instance.delete('/audit-logs/${log['id']}');
        if (mounted) {
          context.read<AlertProvider>().showSuccess('Audit Log Deleted', res['message']?.toString() ?? 'Deleted.');
          await _loadLogs(false);
        }
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final isSuper = context.watch<AuthProvider>().user?.role == 'superadmin';

    return AppShell(
      title: 'System Audit Logs',
      subtitle: 'Real-Time PostgreSQL Audit Trail Across Every Action In The System (Indexed For 1M+ Rows)',
      currentRoute: AppRoutes.adminAudit,
      requiredPageKey: 'admin_audit',
      child: RefreshIndicator(
        onRefresh: () => _loadLogs(true),
        child: ListView(
          padding: const EdgeInsets.all(14),
          children: [
            FilterBar(
              searchController: _searchCtrl,
              onSearchChanged: _onSearchChanged,
              searchPlaceholder: 'Search Actor, Target, Details, Log Code...',
              startDate: _startDate,
              onStartDateChanged: (v) {
                setState(() {
                  _startDate = v;
                  _page = 1;
                });
                _loadLogs(false);
              },
              endDate: _endDate,
              onEndDateChanged: (v) {
                setState(() {
                  _endDate = v;
                  _page = 1;
                });
                _loadLogs(false);
              },
              status: _moduleFilter,
              onStatusChanged: (v) {
                setState(() {
                  _moduleFilter = v;
                  _page = 1;
                });
                _loadLogs(false);
              },
              statusLabel: 'Module',
              statusOptions: _auditModules.map((m) => FilterOptionItem(value: m, label: m)).toList(),
              extraFilterSlot: SizedBox(
                width: 175,
                child: LedgerDropdown<String>(
                  value: _actionFilter,
                  items: _auditActions
                      .map((a) => DropdownMenuItem(value: a, child: Text('Action: $a', overflow: TextOverflow.ellipsis)))
                      .toList(),
                  onChanged: (v) {
                    if (v != null) {
                      setState(() {
                        _actionFilter = v;
                        _page = 1;
                      });
                      _loadLogs(false);
                    }
                  },
                ),
              ),
              onReset: () {
                _searchCtrl.clear();
                setState(() {
                  _debouncedSearch = '';
                  _moduleFilter = 'All';
                  _actionFilter = 'All';
                  _startDate = '';
                  _endDate = '';
                  _page = 1;
                });
                _loadLogs(false);
              },
              onRefresh: () => _loadLogs(true),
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
                        child: Text('Loading Audit Logs...', style: AppTheme.body(color: p.inkMuted, size: 13)),
                      ),
                    )
                  else if (_logs.isEmpty)
                    Padding(
                      padding: const EdgeInsets.all(32),
                      child: Center(
                        child: Text('No Audit Logs Found.', style: AppTheme.body(color: p.inkMuted, size: 12.5)),
                      ),
                    )
                  else ...[
                    ListView.separated(
                      shrinkWrap: true,
                      physics: const NeverScrollableScrollPhysics(),
                      itemCount: _logs.length,
                      separatorBuilder: (_, _) => Divider(height: 1, color: p.borderSubtle),
                      itemBuilder: (_, idx) {
                        final log = _logs[idx];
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
                                    child: Text(
                                      '$rowNo. ${log['logCode']} · ${log['target']}',
                                      style: AppTheme.display(color: p.ink, size: 13.5, weight: FontWeight.w700),
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  LedgerBadge(text: log['action']?.toString() ?? ''),
                                ],
                              ),
                              const SizedBox(height: 5),
                              Wrap(
                                spacing: 8,
                                runSpacing: 4,
                                children: [
                                  LedgerBadge(
                                    text: log['module']?.toString() ?? '',
                                    bg: p.skyBg,
                                    fg: p.sky,
                                    border: p.skyBorder,
                                  ),
                                  Text(
                                    '${log['actor']} (${log['role']})',
                                    style: AppTheme.body(color: p.inkSecondary, size: 11.5, weight: FontWeight.w600),
                                  ),
                                  Text(
                                    AppFormat.dateTime(log['createdAt']),
                                    style: AppTheme.mono(color: p.inkMuted, size: 11),
                                  ),
                                ],
                              ),
                              if ((log['details'] ?? '').toString().isNotEmpty) ...[
                                const SizedBox(height: 6),
                                Text(
                                  log['details'].toString(),
                                  style: AppTheme.body(color: p.inkMuted, size: 11.5, height: 1.4),
                                ),
                              ],
                              const SizedBox(height: 8),
                              Wrap(
                                spacing: 6,
                                runSpacing: 6,
                                children: [
                                  LedgerButton(
                                    label: 'View',
                                    icon: LucideIcons.eye,
                                    variant: LedgerButtonVariant.secondary,
                                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                    fontSize: 11.5,
                                    onPressed: () => _openViewModal(log),
                                  ),
                                  if (isSuper)
                                    LedgerButton(
                                      label: 'Delete',
                                      icon: LucideIcons.trash2,
                                      variant: LedgerButtonVariant.danger,
                                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                      fontSize: 11.5,
                                      onPressed: () => _confirmDelete(log),
                                    ),
                                ],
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
                        _loadLogs(false);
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
