import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/alert_provider.dart';
import '../../core/providers/auth_provider.dart';
import '../../core/providers/theme_provider.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/filter_bar.dart';
import '../../shared/widgets/ledger_ui.dart';
import '../../shared/widgets/pagination_bar.dart';

/// Notifications screen mirroring frontend/src/app/notifications/page.tsx:
/// - Red-bordered Overdue Friend Splits (7+ Days) with owner-gated Remind / Mark Paid
/// - Red Alert Border toggle, Mark All Read, Select All Read & Bulk Delete
/// - Paginated list with Unread highlight, single Read & Delete, and Detail modal
class NotificationsScreen extends StatefulWidget {
  const NotificationsScreen({super.key});

  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  final _searchCtrl = TextEditingController();

  List<Map<String, dynamic>> _items = [];
  List<Map<String, dynamic>> _overdueSplits = [];
  int _unreadCount = 0;
  int _page = 1;
  int _total = 0;
  int _totalPages = 1;
  int _limit = 25;

  late String _startDate;
  late String _endDate;
  String _status = 'All';

  bool _loading = true;
  bool _refreshing = false;
  bool _markingAll = false;
  String? _busySplitId;
  final Set<String> _selectedReadIds = {};
  bool _unreadSectionOpen = true;
  bool _readSectionOpen = true;

  ({String label, Color bg, Color fg, Color border}) _categoryTag(
    Map<String, dynamic> n,
    AppPalette p,
  ) {
    final type = (n['type'] ?? '').toString().toLowerCase();
    final title = (n['title'] ?? '').toString().toLowerCase();
    if (type == 'split_tagged') {
      return (label: 'Friend Tagged You', bg: p.amberBg, fg: p.amber, border: p.amberBorder);
    }
    if (type == 'split_paid') {
      return (label: 'Friend Paid', bg: p.emeraldBg, fg: p.emerald, border: p.emeraldBorder);
    }
    if (type.contains('budget') || title.contains('budget')) {
      return (label: 'Budget Alert', bg: p.redBg, fg: p.red, border: p.redBorder);
    }
    if (type.contains('trip') || title.contains('trip')) {
      return (label: 'Trip Split', bg: p.indigoBg, fg: p.indigo, border: p.indigoBorder);
    }
    if (type.contains('split') || title.contains('split')) {
      return (label: 'Friend Split', bg: p.skyBg, fg: p.sky, border: p.skyBorder);
    }
    return (label: 'System', bg: p.surfaceSubtle, fg: p.inkSecondary, border: p.border);
  }

  Widget _buildNotificationTile(Map<String, dynamic> n, AppPalette p) {
    final id = n['id'].toString();
    final isRead = n['isRead'] == true;
    final checked = _selectedReadIds.contains(id);
    final tag = _categoryTag(n, p);

    return Container(
      padding: const EdgeInsets.all(13),
      decoration: BoxDecoration(
        color: isRead ? Colors.transparent : p.skyBg,
        border: Border(
          bottom: BorderSide(color: p.borderSubtle),
          left: isRead ? BorderSide.none : BorderSide(color: p.sky, width: 3.5),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SizedBox(
                width: 24,
                height: 24,
                child: Checkbox(
                  value: checked,
                  onChanged: !isRead
                      ? null
                      : (v) {
                          setState(() {
                            if (v == true) {
                              _selectedReadIds.add(id);
                            } else {
                              _selectedReadIds.remove(id);
                            }
                          });
                        },
                ),
              ),
              const SizedBox(width: 8),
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
                          (n['title'] ?? '').toString(),
                          style: AppTheme.body(
                            color: p.ink,
                            size: 13,
                            weight: FontWeight.w700,
                          ),
                        ),
                        if (!isRead)
                          LedgerBadge(
                            text: 'Unread',
                            bg: p.redSolid,
                            fg: Colors.white,
                            border: p.redSolid,
                          ),
                        LedgerBadge(
                          text: tag.label,
                          bg: tag.bg,
                          fg: tag.fg,
                          border: tag.border,
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      (n['message'] ?? '').toString(),
                      style: AppTheme.body(
                        color: p.inkSecondary,
                        size: 12,
                        height: 1.4,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      AppFormat.dateTime(n['createdAt']?.toString()),
                      style: AppTheme.mono(color: p.inkMuted, size: 10.5),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            mainAxisAlignment: MainAxisAlignment.end,
            children: [
              LedgerButton(
                label: 'View',
                icon: LucideIcons.eye,
                variant: LedgerButtonVariant.secondary,
                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                fontSize: 11,
                onPressed: () => _openNotifDetail(n),
              ),
              if (!isRead) ...[
                const SizedBox(width: 6),
                LedgerButton(
                  label: 'Read',
                  icon: LucideIcons.check,
                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                  fontSize: 11,
                  onPressed: () => _markOneRead(id),
                ),
              ],
              if (isRead) ...[
                const SizedBox(width: 6),
                LedgerButton(
                  label: 'Delete',
                  icon: LucideIcons.trash2,
                  variant: LedgerButtonVariant.danger,
                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                  fontSize: 11,
                  onPressed: () => _deleteIds([id]),
                ),
              ],
            ],
          ),
        ],
      ),
    );
  }

  @override
  void initState() {
    super.initState();
    final range = AppFormat.currentMonthDateRange();
    _startDate = range.from;
    _endDate = range.to;
    _loadNotifications();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadNotifications({bool showToast = false}) async {
    if (showToast) setState(() => _refreshing = true);
    try {
      final params = <String, String>{'page': '$_page', 'limit': '25'};
      if (_searchCtrl.text.trim().isNotEmpty) params['search'] = _searchCtrl.text.trim();
      if (_status != 'All') params['status'] = _status;
      if (_startDate.isNotEmpty) params['startDate'] = _startDate;
      if (_endDate.isNotEmpty) params['endDate'] = _endDate;
      final qs = Uri(queryParameters: params).query;
      final res = await ApiClient.instance.request('/notifications?$qs');
      if (!mounted) return;
      final pag = res['pagination'] is Map ? res['pagination'] as Map : {};
      setState(() {
        _items = ((res['notifications'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
        _overdueSplits = ((res['overdue_splits'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
        _unreadCount = AppFormat.toInt(res['unreadCount']);
        _total = AppFormat.toInt(pag['total']);
        _totalPages = AppFormat.toInt(pag['totalPages'], 1);
        _limit = AppFormat.toInt(pag['limit'], 25);
        _selectedReadIds.clear();
      });
      if (showToast) {
        context
            .read<AlertProvider>()
            .showSuccess('Notifications Refreshed', 'Latest Notifications Loaded.');
      }
    } catch (e) {
      if (mounted) {
        context.read<AlertProvider>().showError('Failed To Load Notifications', e.toString());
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

  Future<void> _markOneRead(String id) async {
    try {
      final res = await ApiClient.instance.request('/notifications/$id/read', method: 'PATCH');
      if (mounted) {
        context
            .read<AlertProvider>()
            .showSuccess('Marked As Read', res['message']?.toString() ?? 'Marked read.');
        await _loadNotifications();
        if (mounted) await context.read<AuthProvider>().refreshNotificationCount();
      }
    } catch (e) {
      if (mounted) context.read<AlertProvider>().showError('Update Failed', e.toString());
    }
  }

  Future<void> _markAllRead() async {
    if (_markingAll) return;
    setState(() => _markingAll = true);
    try {
      final res = await ApiClient.instance.request('/notifications/read-all', method: 'PATCH');
      if (mounted) {
        context
            .read<AlertProvider>()
            .showSuccess('All Caught Up', res['message']?.toString() ?? 'All read.');
        await _loadNotifications();
        if (mounted) await context.read<AuthProvider>().refreshNotificationCount();
      }
    } catch (e) {
      if (mounted) context.read<AlertProvider>().showError('Update Failed', e.toString());
    } finally {
      if (mounted) setState(() => _markingAll = false);
    }
  }

  Future<void> _deleteIds(List<String> ids) async {
    if (ids.isEmpty) return;
    final ok = await showConfirmDeleteDialog(
      context: context,
      title: ids.length > 1 ? 'Delete Read Notifications' : 'Delete Read Notification',
      message:
          'Permanently delete ${ids.length} read notification(s)? Unread notifications are protected.',
      onConfirm: () async {
        if (ids.length == 1) {
          await ApiClient.instance.request('/notifications/${ids.first}', method: 'DELETE');
        } else {
          await ApiClient.instance.request(
            '/notifications/bulk-delete',
            method: 'POST',
            body: {'ids': ids},
          );
        }
      },
    );
    if (ok && mounted) {
      context.read<AlertProvider>().showSuccess('Deleted', 'Notification(s) deleted.');
      await _loadNotifications();
      if (mounted) await context.read<AuthProvider>().refreshNotificationCount();
    }
  }

  Future<void> _overdueRemind(String splitId) async {
    setState(() => _busySplitId = splitId);
    try {
      final res = await ApiClient.instance.request('/splits/$splitId/remind', method: 'POST');
      if (mounted) {
        context
            .read<AlertProvider>()
            .showSuccess('Reminder Sent', res['message']?.toString() ?? 'Sent.');
      }
    } catch (e) {
      if (mounted) context.read<AlertProvider>().showError('Reminder Failed', e.toString());
    } finally {
      if (mounted) setState(() => _busySplitId = null);
    }
  }

  Future<void> _overduePay(String splitId) async {
    setState(() => _busySplitId = splitId);
    try {
      final res = await ApiClient.instance.request(
        '/splits/$splitId/pay',
        method: 'POST',
        body: {'payment_note': 'Settled From Overdue Alert'},
      );
      if (mounted) {
        context.read<AlertProvider>().showSuccess('Split Paid', res['message']?.toString() ?? 'Paid.');
        await _loadNotifications();
        if (mounted) await context.read<AuthProvider>().refreshNotificationCount();
      }
    } catch (e) {
      if (mounted) context.read<AlertProvider>().showError('Update Failed', e.toString());
    } finally {
      if (mounted) setState(() => _busySplitId = null);
    }
  }

  void _openNotifDetail(Map<String, dynamic> n) {
    showLedgerModal(
      context: context,
      title: 'Notification Details',
      maxWidth: 440,
      builder: (ctx) {
        final p = ctx.palette;
        final isRead = n['isRead'] == true;
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              (n['title'] ?? '').toString(),
              style: AppTheme.display(color: p.ink, size: 15, weight: FontWeight.w700),
            ),
            const SizedBox(height: 8),
            Text(
              (n['message'] ?? '').toString(),
              style: AppTheme.body(color: p.inkSecondary, size: 13, height: 1.5),
            ),
            const SizedBox(height: 12),
            Text(
              'Timestamp: ${AppFormat.dateTime(n['createdAt']?.toString())}',
              style: AppTheme.mono(color: p.inkMuted, size: 11.5),
            ),
            const SizedBox(height: 4),
            Text(
              'Status: ${isRead ? 'Read' : 'Unread'}',
              style: AppTheme.body(color: p.inkSecondary, size: 12, weight: FontWeight.w600),
            ),
            const SizedBox(height: 16),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                if (!isRead) ...[
                  LedgerButton(
                    label: 'Mark As Read',
                    onPressed: () async {
                      Navigator.of(ctx).pop();
                      await _markOneRead(n['id'].toString());
                    },
                  ),
                  const SizedBox(width: 8),
                ],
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
    final auth = context.watch<AuthProvider>();
    final themeProv = context.watch<ThemeProvider>();
    final readItems = _items.where((n) => n['isRead'] == true).toList();
    final allReadSelected = readItems.isNotEmpty && _selectedReadIds.length == readItems.length;

    return AppShell(
      title: 'Notifications',
      subtitle: 'Friend Tag Requests, Payment Alerts & Overdue 7+ Days Splits',
      currentRoute: AppRoutes.notifications,
      requiredPageKey: 'notifications',
      child: RefreshIndicator(
        onRefresh: () => _loadNotifications(showToast: true),
        child: ListView(
          padding: const EdgeInsets.all(14),
          children: [
            if (_overdueSplits.isNotEmpty) ...[
              Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: p.redBg,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: p.redSolid, width: 1.8),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Icon(LucideIcons.triangleAlert, size: 18, color: p.redSolid),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            'Overdue Friend Splits (Unpaid 7+ Days · ${_overdueSplits.length})',
                            style: AppTheme.display(color: p.red, size: 14, weight: FontWeight.w800),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    ..._overdueSplits.map((sp) {
                      final spId = sp['id'].toString();
                      final ownerId = sp['owner_user_id']?.toString();
                      final isOwner = ownerId == null || ownerId.isEmpty || ownerId == auth.user?.id;
                      return Container(
                        margin: const EdgeInsets.only(bottom: 8),
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: p.surface,
                          borderRadius: BorderRadius.circular(11),
                          border: Border.all(color: p.redBorder),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '${AppFormat.label(sp['friend_name']?.toString())} — ${AppFormat.label(sp['items_name']?.toString())}',
                              style: AppTheme.body(color: p.ink, size: 13, weight: FontWeight.w700),
                            ),
                            const SizedBox(height: 3),
                            Text(
                              'Unpaid · Overdue ${sp['days_overdue']} Days · ${AppFormat.currency(sp['total_price'], (sp['currency'] ?? 'MYR').toString())}',
                              style: AppTheme.body(color: p.red, size: 12, weight: FontWeight.w600),
                            ),
                            const SizedBox(height: 8),
                            if (isOwner)
                              Wrap(
                                spacing: 8,
                                runSpacing: 6,
                                children: [
                                  LedgerButton(
                                    label: 'Remind Friend',
                                    icon: LucideIcons.bellRing,
                                    variant: LedgerButtonVariant.secondary,
                                    loading: _busySplitId == spId,
                                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                    fontSize: 11.5,
                                    onPressed: () => _overdueRemind(spId),
                                  ),
                                  LedgerButton(
                                    label: 'Mark Paid',
                                    icon: LucideIcons.circleCheck,
                                    loading: _busySplitId == spId,
                                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                    fontSize: 11.5,
                                    onPressed: () => _overduePay(spId),
                                  ),
                                ],
                              ),
                          ],
                        ),
                      );
                    }),
                  ],
                ),
              ),
              const SizedBox(height: 14),
            ],

            FilterBar(
              searchController: _searchCtrl,
              onSearchChanged: (_) {
                _page = 1;
                _loadNotifications();
              },
              searchPlaceholder: 'Search Notification Title Or Message...',
              startDate: _startDate,
              onStartDateChanged: (v) {
                setState(() {
                  _startDate = v;
                  _page = 1;
                });
                _loadNotifications();
              },
              endDate: _endDate,
              onEndDateChanged: (v) {
                setState(() {
                  _endDate = v;
                  _page = 1;
                });
                _loadNotifications();
              },
              status: _status,
              onStatusChanged: (v) {
                setState(() {
                  _status = v;
                  _page = 1;
                });
                _loadNotifications();
              },
              statusOptions: const [
                FilterOptionItem(value: 'All', label: 'All'),
                FilterOptionItem(value: 'Unread', label: 'Unread'),
                FilterOptionItem(value: 'Read', label: 'Read'),
              ],
              onReset: () {
                setState(() {
                  _searchCtrl.clear();
                  _startDate = '';
                  _endDate = '';
                  _status = 'All';
                  _page = 1;
                });
                _loadNotifications();
              },
              onRefresh: () => _loadNotifications(showToast: true),
              refreshing: _refreshing,
              bottomLeftSlot: Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  LedgerButton(
                    label: themeProv.redAlertBorderEnabled
                        ? 'Red Alert Border: ON'
                        : 'Red Alert Border: OFF',
                    icon: themeProv.redAlertBorderEnabled ? LucideIcons.bellRing : LucideIcons.bellOff,
                    variant: LedgerButtonVariant.secondary,
                    onPressed: () {
                      themeProv.setRedAlertBorderEnabled(!themeProv.redAlertBorderEnabled);
                    },
                  ),
                  if (_unreadCount > 0)
                    LedgerButton(
                      label: 'Mark All Read ($_unreadCount)',
                      icon: LucideIcons.checkCheck,
                      variant: LedgerButtonVariant.secondary,
                      loading: _markingAll,
                      onPressed: _markAllRead,
                    ),
                  if (readItems.isNotEmpty)
                    LedgerButton(
                      label: allReadSelected
                          ? 'Unselect Read'
                          : 'Select All Read (${readItems.length})',
                      variant: LedgerButtonVariant.secondary,
                      onPressed: () {
                        setState(() {
                          if (allReadSelected) {
                            _selectedReadIds.clear();
                          } else {
                            _selectedReadIds
                              ..clear()
                              ..addAll(readItems.map((e) => e['id'].toString()));
                          }
                        });
                      },
                    ),
                  if (_selectedReadIds.isNotEmpty)
                    LedgerButton(
                      label: 'Delete Selected (${_selectedReadIds.length})',
                      icon: LucideIcons.trash2,
                      variant: LedgerButtonVariant.danger,
                      onPressed: () => _deleteIds(_selectedReadIds.toList()),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 14),

            if (_loading)
              const LedgerCard(
                child: Padding(
                  padding: EdgeInsets.all(32),
                  child: Center(child: CircularProgressIndicator()),
                ),
              )
            else if (_items.isEmpty)
              LedgerCard(
                child: Padding(
                  padding: const EdgeInsets.all(36),
                  child: Column(
                    children: [
                      Icon(LucideIcons.bell, size: 28, color: p.inkMuted),
                      const SizedBox(height: 8),
                      Text(
                        'No Notifications Found',
                        style: AppTheme.body(color: p.inkMuted, size: 13),
                      ),
                    ],
                  ),
                ),
              )
            else ...[
              // Section 1: Unread Notifications
              if (_items.any((n) => n['isRead'] != true)) ...[
                Builder(
                  builder: (_) {
                    final unreadList = _items.where((n) => n['isRead'] != true).toList();
                    return LedgerCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          InkWell(
                            onTap: () => setState(() => _unreadSectionOpen = !_unreadSectionOpen),
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                              decoration: BoxDecoration(
                                color: p.skyBg,
                                border: Border(bottom: BorderSide(color: p.border)),
                              ),
                              child: Row(
                                children: [
                                  Container(
                                    width: 32,
                                    height: 32,
                                    decoration: BoxDecoration(
                                      color: p.sky.withValues(alpha: 0.16),
                                      borderRadius: BorderRadius.circular(9),
                                      border: Border.all(color: p.skyBorder),
                                    ),
                                    child: Icon(LucideIcons.bellRing, size: 15, color: p.sky),
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Row(
                                          children: [
                                            Flexible(
                                              child: Text(
                                                'Unread Notifications',
                                                style: AppTheme.display(
                                                  color: p.ink,
                                                  size: 13.5,
                                                  weight: FontWeight.w700,
                                                ),
                                              ),
                                            ),
                                            const SizedBox(width: 6),
                                            LedgerBadge(
                                              text: '${unreadList.length}',
                                              bg: p.redSolid,
                                              fg: Colors.white,
                                              border: p.redSolid,
                                            ),
                                          ],
                                        ),
                                        const SizedBox(height: 2),
                                        Text(
                                          'Action required & new alerts on this page',
                                          style: AppTheme.body(color: p.inkMuted, size: 11),
                                        ),
                                      ],
                                    ),
                                  ),
                                  Icon(
                                    _unreadSectionOpen
                                        ? LucideIcons.chevronUp
                                        : LucideIcons.chevronDown,
                                    size: 17,
                                    color: p.inkMuted,
                                  ),
                                ],
                              ),
                            ),
                          ),
                          if (_unreadSectionOpen)
                            ...unreadList.map((n) => _buildNotificationTile(n, p)),
                        ],
                      ),
                    );
                  },
                ),
                const SizedBox(height: 14),
              ],

              // Section 2: Read Notifications
              if (readItems.isNotEmpty) ...[
                LedgerCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      InkWell(
                        onTap: () => setState(() => _readSectionOpen = !_readSectionOpen),
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                          decoration: BoxDecoration(
                            color: p.surfaceSubtle,
                            border: Border(bottom: BorderSide(color: p.border)),
                          ),
                          child: Row(
                            children: [
                              Container(
                                width: 32,
                                height: 32,
                                decoration: BoxDecoration(
                                  color: p.emeraldBg,
                                  borderRadius: BorderRadius.circular(9),
                                  border: Border.all(color: p.emeraldBorder),
                                ),
                                child: Icon(LucideIcons.circleCheck, size: 15, color: p.emerald),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      children: [
                                        Flexible(
                                          child: Text(
                                            'Read Notifications',
                                            style: AppTheme.display(
                                              color: p.ink,
                                              size: 13.5,
                                              weight: FontWeight.w700,
                                            ),
                                          ),
                                        ),
                                        const SizedBox(width: 6),
                                        LedgerBadge(text: '${readItems.length}'),
                                      ],
                                    ),
                                    const SizedBox(height: 2),
                                    Text(
                                      'Reviewed history · Select items to bulk delete',
                                      style: AppTheme.body(color: p.inkMuted, size: 11),
                                    ),
                                  ],
                                ),
                              ),
                              Icon(
                                _readSectionOpen
                                    ? LucideIcons.chevronUp
                                    : LucideIcons.chevronDown,
                                size: 17,
                                color: p.inkMuted,
                              ),
                            ],
                          ),
                        ),
                      ),
                      if (_readSectionOpen)
                        ...readItems.map((n) => _buildNotificationTile(n, p)),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
              ],

              LedgerCard(
                child: PaginationBar(
                  page: _page,
                  totalPages: _totalPages,
                  totalItems: _total,
                  pageSize: _limit,
                  onPageChange: (next) {
                    setState(() => _page = next);
                    _loadNotifications();
                  },
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
