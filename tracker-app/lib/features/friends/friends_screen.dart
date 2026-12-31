import 'dart:async';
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
import '../../core/utils/phone_validation.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/filter_bar.dart';
import '../../shared/widgets/ledger_ui.dart';
import '../../shared/widgets/pagination_bar.dart';
import '../../shared/widgets/phone_input_field.dart';

/// Friend Records screen mirroring frontend/src/app/friends/page.tsx:
/// - Full Add, Edit, View, Delete with automatic Record Date & Record Time tracking
/// - Global PhoneInputField with painted country flags and international digit validation
/// - From ~ To date range (defaults to current month), search, Category & Status filters, pagination
class FriendsScreen extends StatefulWidget {
  const FriendsScreen({super.key});

  @override
  State<FriendsScreen> createState() => _FriendsScreenState();
}

class _FriendsScreenState extends State<FriendsScreen> {
  static const List<String> _friendStatuses = ['all', 'active', 'inactive', 'pending'];

  List<Map<String, dynamic>> _friends = [];
  List<String> _dbCategories = ['friend', 'family', 'colleague', 'other'];
  int _page = 1;
  int _totalPages = 1;
  int _totalItems = 0;
  final int _limit = 25;

  bool _loading = true;
  bool _refreshing = false;

  final _searchCtrl = TextEditingController();
  Timer? _debounce;
  String _debouncedSearch = '';
  String _categoryFilter = 'all';
  String _statusFilter = 'all';
  late String _startDate;
  late String _endDate;

  StreamSubscription<List<String>>? _ledgerSub;

  @override
  void initState() {
    super.initState();
    final range = AppFormat.currentMonthDateRange();
    _startDate = range.from;
    _endDate = range.to;

    WidgetsBinding.instance.addPostFrameCallback((_) {
      _loadCategories();
      _loadFriends(false);
      _ledgerSub = context.read<AuthProvider>().onLedgerUpdated.listen((modules) {
        if (modules.isEmpty || modules.contains('friends')) {
          _loadFriends(false);
        }
      });
    });
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _ledgerSub?.cancel();
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadCategories() async {
    try {
      final res = await ApiClient.instance.get('/master/categories?module=friend');
      final items = (res['items'] as List? ?? [])
          .map((e) => (e as Map)['name']?.toString() ?? '')
          .where((s) => s.isNotEmpty)
          .toList();
      if (items.isNotEmpty && mounted) {
        setState(() => _dbCategories = items);
      }
    } catch (_) {}
  }

  Future<void> _loadFriends(bool showToast) async {
    final auth = context.read<AuthProvider>();
    if (!auth.canAccessPage('friends')) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    if (showToast && mounted) setState(() => _refreshing = true);
    try {
      final params = <String, String>{
        'page': '$_page',
        'limit': '$_limit',
      };
      if (_debouncedSearch.trim().isNotEmpty) params['search'] = _debouncedSearch.trim();
      if (_categoryFilter != 'all') params['category'] = _categoryFilter;
      if (_statusFilter != 'all') params['status'] = _statusFilter;
      if (_startDate.isNotEmpty) params['startDate'] = _startDate;
      if (_endDate.isNotEmpty) params['endDate'] = _endDate;

      final qs = Uri(queryParameters: params).query;
      final res = await ApiClient.instance.get('/friends?$qs');
      final list = (res['friends'] as List? ?? []).cast<Map<String, dynamic>>();
      final pag = (res['pagination'] as Map?) ?? {};

      if (mounted) {
        setState(() {
          _friends = list;
          _totalItems = AppFormat.toInt(pag['total'], list.length);
          _page = AppFormat.toInt(pag['page'], _page);
          _totalPages = AppFormat.toInt(pag['total_pages'], 1).clamp(1, 9999);
        });
      }
      if (showToast && mounted) {
        context.read<AlertProvider>().showSuccess(
              'Friend Records Refreshed',
              'Friend Directory Synced With Database.',
            );
      }
    } catch (err) {
      if (mounted) {
        context.read<AlertProvider>().showError('Failed To Load Friend Records', err.toString());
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

  void _onSearchChanged(String val) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 300), () {
      if (!mounted) return;
      setState(() {
        _debouncedSearch = val;
        _page = 1;
      });
      _loadFriends(false);
    });
  }

  void _openViewModal(Map<String, dynamic> f) {
    showLedgerModal(
      context: context,
      title: 'Friend Record Details',
      maxWidth: 460,
      builder: (ctx) {
        final p = ctx.palette;
        Widget row(String label, String value, {bool bold = false, bool mono = false}) {
          return Padding(
            padding: const EdgeInsets.symmetric(vertical: 5),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(label, style: AppTheme.body(color: p.inkMuted, size: 12)),
                const SizedBox(width: 12),
                Flexible(
                  child: Text(
                    value,
                    textAlign: TextAlign.right,
                    style: mono
                        ? AppTheme.mono(color: p.ink, size: 12, weight: bold ? FontWeight.w700 : FontWeight.w500)
                        : AppTheme.body(color: p.ink, size: 12, weight: bold ? FontWeight.w700 : FontWeight.w500),
                  ),
                ),
              ],
            ),
          );
        }

        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            row('Friend Name', AppFormat.label(f['friend_name']), bold: true),
            row('Category', AppFormat.label(f['category'])),
            row('Status', AppFormat.label(f['status']), bold: true),
            row('Record Date', AppFormat.date(f['record_date']), mono: true),
            row('Record Time', AppFormat.time(f['record_time']), mono: true),
            if ((f['email'] ?? '').toString().isNotEmpty) row('Email', f['email'].toString()),
            if ((f['phone'] ?? '').toString().isNotEmpty) row('Phone', f['phone'].toString(), mono: true),
            if ((f['notes'] ?? '').toString().isNotEmpty) ...[
              const SizedBox(height: 8),
              Divider(height: 1, color: p.border),
              const SizedBox(height: 8),
              Text('Notes', style: AppTheme.body(color: p.inkMuted, size: 11.5, weight: FontWeight.w600)),
              const SizedBox(height: 4),
              Text(f['notes'].toString(), style: AppTheme.body(color: p.ink, size: 12.5, height: 1.45)),
            ],
            const SizedBox(height: 16),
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

  void _openFormModal({Map<String, dynamic>? editing}) {
    final isEdit = editing != null;
    final parsedPhone = PhoneValidation.splitPhoneValue(editing?['phone']?.toString());

    final nameCtrl = TextEditingController(
      text: isEdit ? AppFormat.label(editing['friend_name']) : '',
    );
    final emailCtrl = TextEditingController(text: editing?['email']?.toString() ?? '');
    final phoneLocalCtrl = TextEditingController(text: parsedPhone.local);
    final notesCtrl = TextEditingController(text: editing?['notes']?.toString() ?? '');

    String category = editing?['category']?.toString() ??
        (_dbCategories.isNotEmpty ? _dbCategories.first : 'friend');
    if (!_dbCategories.contains(category)) {
      _dbCategories = [..._dbCategories, category];
    }
    String status = editing?['status']?.toString() ?? 'active';
    String phoneCode = parsedPhone.code;
    bool saving = false;
    Map<String, String> errors = {};

    showLedgerModal(
      context: context,
      title: isEdit ? 'Edit Friend Record' : 'Add Friend Record',
      subtitle: 'Record Date & Record Time Update Automatically On Save',
      maxWidth: 540,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            final p = ctx.palette;

            Future<void> handleSave() async {
              if (saving) return;
              final nextErr = <String, String>{};
              final emailTrim = emailCtrl.text.trim();
              if (emailTrim.isNotEmpty && !RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(emailTrim)) {
                nextErr['email'] = 'Please Enter A Valid Email.';
              }
              final phoneErr = PhoneValidation.validateGlobalPhone(phoneCode, phoneLocalCtrl.text);
              if (phoneErr != null && phoneErr.isNotEmpty) {
                nextErr['phone'] = phoneErr;
              }
              setModalState(() => errors = nextErr);
              if (nextErr.isNotEmpty) return;

              setModalState(() => saving = true);
              try {
                final combinedPhone = phoneLocalCtrl.text.trim().isNotEmpty
                    ? '$phoneCode ${phoneLocalCtrl.text.trim()}'
                    : '';
                final payload = {
                  'friend_name': nameCtrl.text.trim().toLowerCase(),
                  'category': category.toLowerCase(),
                  'status': status.toLowerCase(),
                  'email': emailTrim.toLowerCase(),
                  'phone': combinedPhone,
                  'notes': notesCtrl.text.trim(),
                };
                final res = isEdit
                    ? await ApiClient.instance.put('/friends/${editing['id']}', body: payload)
                    : await ApiClient.instance.post('/friends', body: payload);

                if (ctx.mounted) Navigator.of(ctx).pop();
                if (mounted) {
                  context.read<AlertProvider>().showSuccess(
                        isEdit ? 'Friend Record Updated' : 'Friend Record Added',
                        res['message']?.toString() ?? 'Saved successfully.',
                      );
                  await _loadFriends(false);
                  if (mounted) await context.read<AuthProvider>().refreshNotificationCount();
                }
              } catch (err) {
                if (mounted) {
                  context.read<AlertProvider>().showError('Save Failed', err.toString());
                }
              } finally {
                if (ctx.mounted) setModalState(() => saving = false);
              }
            }

            return Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const LedgerFieldLabel('Friend Name (Optional)'),
                TextField(
                  controller: nameCtrl,
                  style: AppTheme.body(color: p.ink, size: 13),
                  decoration: const InputDecoration(hintText: 'e.g. Alex Tan'),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('Category *'),
                          LedgerDropdown<String>(
                            value: category,
                            items: _dbCategories
                                .map((c) => DropdownMenuItem(value: c, child: Text(AppFormat.label(c))))
                                .toList(),
                            onChanged: (v) {
                              if (v != null) setModalState(() => category = v);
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
                          const LedgerFieldLabel('Status *'),
                          LedgerDropdown<String>(
                            value: status,
                            items: _friendStatuses
                                .where((s) => s != 'all')
                                .map((s) => DropdownMenuItem(value: s, child: Text(AppFormat.label(s))))
                                .toList(),
                            onChanged: (v) {
                              if (v != null) setModalState(() => status = v);
                            },
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                const LedgerFieldLabel('Email (Optional)'),
                TextField(
                  controller: emailCtrl,
                  keyboardType: TextInputType.emailAddress,
                  onChanged: (_) => setModalState(() => errors.remove('email')),
                  style: AppTheme.body(color: p.ink, size: 13),
                  decoration: InputDecoration(
                    hintText: 'friend@example.com',
                    enabledBorder: errors['email'] != null
                        ? OutlineInputBorder(
                            borderRadius: BorderRadius.circular(10),
                            borderSide: BorderSide(color: p.redSolid),
                          )
                        : null,
                  ),
                ),
                LedgerFieldError(errors['email']),
                const SizedBox(height: 12),
                const LedgerFieldLabel('Phone Number (Optional)'),
                PhoneInputField(
                  code: phoneCode,
                  localController: phoneLocalCtrl,
                  onCodeChanged: (code) => setModalState(() {
                    phoneCode = code;
                    errors.remove('phone');
                  }),
                  onLocalChanged: (_) => setModalState(() => errors.remove('phone')),
                  error: errors['phone'],
                ),
                const SizedBox(height: 12),
                const LedgerFieldLabel('Notes'),
                TextField(
                  controller: notesCtrl,
                  maxLines: 3,
                  style: AppTheme.body(color: p.ink, size: 12.5),
                  decoration: const InputDecoration(hintText: 'Optional notes...'),
                ),
                const SizedBox(height: 18),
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
                      label: isEdit ? 'Update Friend Record' : 'Save Friend Record',
                      loading: saving,
                      loadingText: isEdit ? 'Updating...' : 'Saving...',
                      onPressed: handleSave,
                    ),
                  ],
                ),
              ],
            );
          },
        );
      },
    ).whenComplete(() {
      nameCtrl.dispose();
      emailCtrl.dispose();
      phoneLocalCtrl.dispose();
      notesCtrl.dispose();
    });
  }

  Future<void> _confirmDelete(Map<String, dynamic> f) async {
    await showConfirmDeleteDialog(
      context: context,
      title: 'Delete Friend Record',
      message: 'Permanently delete friend record "${AppFormat.label(f['friend_name'])}"?',
      onConfirm: () async {
        final res = await ApiClient.instance.delete('/friends/${f['id']}');
        if (mounted) {
          context.read<AlertProvider>().showSuccess(
                'Friend Record Deleted',
                res['message']?.toString() ?? 'Deleted.',
              );
          await _loadFriends(false);
          if (mounted) await context.read<AuthProvider>().refreshNotificationCount();
        }
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = context.watch<LanguageProvider>().t;

    return AppShell(
      title: 'Friend Records',
      subtitle: 'Manage Your Friend Directory With Automatic Add & Edit Date/Time Tracking',
      currentRoute: AppRoutes.friends,
      requiredPageKey: 'friends',
      child: RefreshIndicator(
        onRefresh: () => _loadFriends(true),
        child: ListView(
          padding: const EdgeInsets.all(14),
          children: [
            FilterBar(
              searchController: _searchCtrl,
              onSearchChanged: _onSearchChanged,
              searchPlaceholder: 'Search Friend Name, Email, Or Phone...',
              startDate: _startDate,
              onStartDateChanged: (v) {
                setState(() {
                  _startDate = v;
                  _page = 1;
                });
                _loadFriends(false);
              },
              endDate: _endDate,
              onEndDateChanged: (v) {
                setState(() {
                  _endDate = v;
                  _page = 1;
                });
                _loadFriends(false);
              },
              status: _statusFilter,
              onStatusChanged: (v) {
                setState(() {
                  _statusFilter = v;
                  _page = 1;
                });
                _loadFriends(false);
              },
              statusLabel: 'Status',
              statusOptions: _friendStatuses
                  .map((s) => FilterOptionItem(value: s, label: s == 'all' ? 'All' : AppFormat.label(s)))
                  .toList(),
              extraFilterSlot: SizedBox(
                width: 175,
                child: LedgerDropdown<String>(
                  value: _categoryFilter,
                  items: [
                    DropdownMenuItem(value: 'all', child: Text('${t('Category')}: ${t('All')}')),
                    ..._dbCategories.map(
                      (c) => DropdownMenuItem(
                        value: c,
                        child: Text('${t('Category')}: ${AppFormat.label(c)}', overflow: TextOverflow.ellipsis),
                      ),
                    ),
                  ],
                  onChanged: (v) {
                    if (v != null) {
                      setState(() {
                        _categoryFilter = v;
                        _page = 1;
                      });
                      _loadFriends(false);
                    }
                  },
                ),
              ),
              onReset: () {
                _searchCtrl.clear();
                setState(() {
                  _debouncedSearch = '';
                  _categoryFilter = 'all';
                  _statusFilter = 'all';
                  _startDate = '';
                  _endDate = '';
                  _page = 1;
                });
                _loadFriends(false);
              },
              onRefresh: () => _loadFriends(true),
              refreshing: _refreshing,
              bottomLeftSlot: Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  LedgerButton(
                    label: 'Add Friend Record',
                    icon: LucideIcons.plus,
                    onPressed: () => _openFormModal(),
                  ),
                ],
              ),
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
                        child: Text(
                          t('Loading Friend Records...'),
                          style: AppTheme.body(color: p.inkMuted, size: 13),
                        ),
                      ),
                    )
                  else if (_friends.isEmpty)
                    Padding(
                      padding: const EdgeInsets.all(36),
                      child: Column(
                        children: [
                          Icon(LucideIcons.userPlus, size: 28, color: p.inkMuted),
                          const SizedBox(height: 8),
                          Text(
                            t('No Friend Records Found.'),
                            style: AppTheme.body(color: p.inkMuted, size: 12.5),
                          ),
                        ],
                      ),
                    )
                  else ...[
                    ListView.separated(
                      shrinkWrap: true,
                      physics: const NeverScrollableScrollPhysics(),
                      itemCount: _friends.length,
                      separatorBuilder: (_, _) => Divider(height: 1, color: p.borderSubtle),
                      itemBuilder: (_, idx) {
                        final f = _friends[idx];
                        final rowNo = (_page - 1) * _limit + idx + 1;
                        final status = (f['status'] ?? 'active').toString().toLowerCase();
                        final statusBg = status == 'active'
                            ? p.emeraldBg
                            : status == 'pending'
                                ? p.amberBg
                                : p.surfaceSubtle;
                        final statusFg = status == 'active'
                            ? p.emerald
                            : status == 'pending'
                                ? p.amber
                                : p.inkSecondary;

                        return Padding(
                          padding: const EdgeInsets.all(14),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Container(
                                    width: 28,
                                    height: 28,
                                    alignment: Alignment.center,
                                    decoration: BoxDecoration(
                                      color: p.surfaceSubtle,
                                      borderRadius: BorderRadius.circular(8),
                                      border: Border.all(color: p.border),
                                    ),
                                    child: Text(
                                      '$rowNo',
                                      style: AppTheme.mono(color: p.inkMuted, size: 11, weight: FontWeight.w700),
                                    ),
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          AppFormat.label(f['friend_name']),
                                          style: AppTheme.display(color: p.ink, size: 14, weight: FontWeight.w700),
                                        ),
                                        const SizedBox(height: 4),
                                        Wrap(
                                          spacing: 6,
                                          runSpacing: 6,
                                          children: [
                                            LedgerBadge(text: AppFormat.label(f['category'])),
                                            LedgerBadge(
                                              text: AppFormat.label(status),
                                              bg: statusBg,
                                              fg: statusFg,
                                              border: statusFg.withValues(alpha: 0.3),
                                            ),
                                          ],
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 10),
                              Wrap(
                                spacing: 14,
                                runSpacing: 6,
                                children: [
                                  Text(
                                    '${t('Record Date')}: ${AppFormat.date(f['record_date'])}',
                                    style: AppTheme.mono(color: p.inkSecondary, size: 11.5),
                                  ),
                                  Text(
                                    '${t('Record Time')}: ${AppFormat.time(f['record_time'])}',
                                    style: AppTheme.mono(color: p.inkMuted, size: 11.5),
                                  ),
                                  if ((f['phone'] ?? '').toString().isNotEmpty)
                                    Text(
                                      f['phone'].toString(),
                                      style: AppTheme.mono(color: p.inkSecondary, size: 11.5),
                                    ),
                                  if ((f['email'] ?? '').toString().isNotEmpty)
                                    Text(
                                      f['email'].toString(),
                                      style: AppTheme.body(color: p.inkMuted, size: 11.5),
                                    ),
                                ],
                              ),
                              const SizedBox(height: 10),
                              Wrap(
                                spacing: 6,
                                runSpacing: 6,
                                children: [
                                  LedgerButton(
                                    label: 'View',
                                    icon: LucideIcons.eye,
                                    variant: LedgerButtonVariant.secondary,
                                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6.5),
                                    fontSize: 11.5,
                                    onPressed: () => _openViewModal(f),
                                  ),
                                  LedgerButton(
                                    label: 'Edit',
                                    icon: LucideIcons.pencil,
                                    variant: LedgerButtonVariant.secondary,
                                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6.5),
                                    fontSize: 11.5,
                                    onPressed: () => _openFormModal(editing: f),
                                  ),
                                  LedgerButton(
                                    label: 'Delete',
                                    icon: LucideIcons.trash2,
                                    variant: LedgerButtonVariant.danger,
                                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6.5),
                                    fontSize: 11.5,
                                    onPressed: () => _confirmDelete(f),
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
                        _loadFriends(false);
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
