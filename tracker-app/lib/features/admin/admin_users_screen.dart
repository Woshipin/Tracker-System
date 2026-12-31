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
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/filter_bar.dart';
import '../../shared/widgets/ledger_ui.dart';
import '../../shared/widgets/pagination_bar.dart';
import '../../shared/widgets/password_field.dart';

/// Admin User Management screen mirroring frontend/src/app/admin/users/page.tsx:
/// - Full CRUD (Add, View, Edit, Delete) with Role, Status & Assigned Plan
/// - Server-side pagination, search, role & status filters
class AdminUsersScreen extends StatefulWidget {
  const AdminUsersScreen({super.key});

  @override
  State<AdminUsersScreen> createState() => _AdminUsersScreenState();
}

class _AdminUsersScreenState extends State<AdminUsersScreen> {
  List<Map<String, dynamic>> _users = [];
  List<Map<String, dynamic>> _plans = [];
  int _page = 1;
  int _totalPages = 1;
  int _totalItems = 0;
  final int _limit = 25;

  final _searchCtrl = TextEditingController();
  Timer? _debounce;
  String _debouncedSearch = '';
  String _roleFilter = 'All';
  String _statusFilter = 'All';
  bool _loading = true;
  bool _refreshing = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadUsers(false));
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadUsers(bool showToast) async {
    final auth = context.read<AuthProvider>();
    if (!auth.canAccessPage('admin_users')) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    if (showToast && mounted) setState(() => _refreshing = true);
    try {
      final params = <String, String>{'page': '$_page', 'limit': '$_limit'};
      if (_debouncedSearch.trim().isNotEmpty) params['search'] = _debouncedSearch.trim();
      if (_roleFilter != 'All') params['role'] = _roleFilter;
      if (_statusFilter != 'All') params['status'] = _statusFilter;
      final qs = Uri(queryParameters: params).query;

      final results = await Future.wait([
        ApiClient.instance.get('/users?$qs'),
        ApiClient.instance.get('/plans').catchError((_) => <String, dynamic>{'plans': []}),
      ]);
      final res = results[0];
      final plansRes = results[1];
      final list = (res['users'] as List? ?? []).cast<Map<String, dynamic>>();
      final pag = (res['pagination'] as Map?) ?? {};

      if (mounted) {
        setState(() {
          _users = list;
          _plans = (plansRes['plans'] as List? ?? []).cast<Map<String, dynamic>>();
          _totalItems = AppFormat.toInt(pag['total'], list.length);
          _page = AppFormat.toInt(pag['page'], _page);
          _totalPages = AppFormat.toInt(pag['totalPages'], 1).clamp(1, 9999);
        });
      }
      if (showToast && mounted) {
        context.read<AlertProvider>().showSuccess('Users Refreshed', 'User Directory Synced With Database.');
      }
    } catch (err) {
      if (err is ApiError && err.status == 403) return;
      if (mounted) context.read<AlertProvider>().showError('Failed To Load Users', err.toString());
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
      _loadUsers(false);
    });
  }

  void _openViewModal(Map<String, dynamic> u) {
    showLedgerModal(
      context: context,
      title: 'User Profile Details',
      maxWidth: 460,
      builder: (ctx) {
        final p = ctx.palette;
        Widget row(String k, String v, {bool mono = false, bool bold = false}) => Padding(
              padding: const EdgeInsets.symmetric(vertical: 4.5),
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
            row('UUID', u['id']?.toString() ?? '-', mono: true),
            row('Name', u['fullName']?.toString() ?? '-', bold: true),
            row('Email', u['email']?.toString() ?? '-'),
            row('Role', u['roleLabel']?.toString() ?? '-'),
            row('Active Plan', u['activePlanName']?.toString() ?? '-'),
            row('AI Used (Mo)', '${u['aiUsedThisMonth'] ?? 0}', mono: true),
            row('Status', u['status']?.toString() ?? '-', bold: true),
            row('Joined', AppFormat.dateTime(u['createdAt']), mono: true),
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

  void _openFormModal({Map<String, dynamic>? editing}) {
    final isEdit = editing != null;
    final isSuperAdmin = context.read<AuthProvider>().user?.role == 'superadmin';

    final nameCtrl = TextEditingController(text: editing?['fullName']?.toString() ?? '');
    final usernameCtrl = TextEditingController(text: editing?['username']?.toString() ?? '');
    final emailCtrl = TextEditingController(text: editing?['email']?.toString() ?? '');
    final passCtrl = TextEditingController();
    final phoneCtrl = TextEditingController(text: editing?['phone']?.toString() ?? '');

    String role = editing?['role']?.toString() ?? 'normal_user';
    String status = editing?['status']?.toString() ?? 'Active';
    String assignedPlanId = editing?['activePlanId']?.toString() ?? '';
    if (assignedPlanId.isNotEmpty && !_plans.any((pl) => pl['id'].toString() == assignedPlanId)) {
      assignedPlanId = '';
    }
    Map<String, String> errors = {};
    bool saving = false;

    showLedgerModal(
      context: context,
      title: isEdit ? 'Edit User Account' : 'Add New User Account',
      maxWidth: 520,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            final p = ctx.palette;

            Future<void> handleSave() async {
              if (saving) return;
              final next = <String, String>{};
              if (nameCtrl.text.trim().isEmpty) next['fullName'] = 'Name Is Required.';
              final emailTrim = emailCtrl.text.trim();
              if (emailTrim.isEmpty) {
                next['email'] = 'Email Is Required.';
              } else if (!RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(emailTrim)) {
                next['email'] = 'Please Enter A Valid Email.';
              }
              if (!isEdit && passCtrl.text.length < 8) {
                next['password'] = 'Password Must Be At Least 8 Characters.';
              }
              setModalState(() => errors = next);
              if (next.isNotEmpty) return;

              setModalState(() => saving = true);
              try {
                final res = isEdit
                    ? await ApiClient.instance.patch(
                        '/users/${editing['id']}',
                        body: {
                          'fullName': nameCtrl.text.trim(),
                          'email': emailTrim,
                          'role': role,
                          'status': status,
                          'phone': phoneCtrl.text.trim(),
                          if (assignedPlanId.isNotEmpty) 'assignedPlanId': assignedPlanId,
                        },
                      )
                    : await ApiClient.instance.post(
                        '/users',
                        body: {
                          'fullName': nameCtrl.text.trim(),
                          'username': usernameCtrl.text.trim(),
                          'email': emailTrim,
                          'password': passCtrl.text,
                          'role': role,
                          'status': status,
                          'phone': phoneCtrl.text.trim(),
                          if (assignedPlanId.isNotEmpty) 'assignedPlanId': assignedPlanId,
                        },
                      );

                if (ctx.mounted) Navigator.of(ctx).pop();
                if (mounted) {
                  context.read<AlertProvider>().showSuccess(
                        isEdit ? 'User Updated' : 'User Created',
                        res['message']?.toString() ?? 'Saved.',
                      );
                  await _loadUsers(false);
                  if (mounted) await context.read<AuthProvider>().refreshNotificationCount();
                }
              } catch (err) {
                if (mounted) context.read<AlertProvider>().showError('Save Failed', err.toString());
              } finally {
                if (ctx.mounted) setModalState(() => saving = false);
              }
            }

            return Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const LedgerFieldLabel('Name *'),
                TextField(
                  controller: nameCtrl,
                  onChanged: (_) => setModalState(() => errors.remove('fullName')),
                  style: AppTheme.body(color: p.ink, size: 13),
                  decoration: const InputDecoration(hintText: 'Full Name'),
                ),
                LedgerFieldError(errors['fullName']),
                const SizedBox(height: 12),
                const LedgerFieldLabel('Email *'),
                TextField(
                  controller: emailCtrl,
                  keyboardType: TextInputType.emailAddress,
                  onChanged: (_) => setModalState(() => errors.remove('email')),
                  style: AppTheme.body(color: p.ink, size: 13),
                  decoration: const InputDecoration(hintText: 'user@trackersystem.app'),
                ),
                LedgerFieldError(errors['email']),
                if (!isEdit) ...[
                  const SizedBox(height: 12),
                  const LedgerFieldLabel('Username (Optional)'),
                  TextField(
                    controller: usernameCtrl,
                    style: AppTheme.mono(color: p.ink, size: 13),
                    decoration: const InputDecoration(hintText: 'Auto-generated if empty'),
                  ),
                  const SizedBox(height: 12),
                  const LedgerFieldLabel('Password *'),
                  PasswordField(
                    controller: passCtrl,
                    hintText: 'Min 8 Characters',
                    hasError: errors['password'] != null,
                    onChanged: (_) => setModalState(() => errors.remove('password')),
                  ),
                  LedgerFieldError(errors['password']),
                ],
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('Role'),
                          LedgerDropdown<String>(
                            value: role,
                            items: [
                              if (isSuperAdmin) const DropdownMenuItem(value: 'superadmin', child: Text('Super Admin')),
                              const DropdownMenuItem(value: 'admin', child: Text('Admin')),
                              const DropdownMenuItem(value: 'luxury_user', child: Text('Luxury User')),
                              const DropdownMenuItem(value: 'premium_user', child: Text('Premium User')),
                              const DropdownMenuItem(value: 'normal_user', child: Text('Normal User')),
                            ],
                            onChanged: (v) {
                              if (v != null) setModalState(() => role = v);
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
                          const LedgerFieldLabel('Status'),
                          LedgerDropdown<String>(
                            value: status,
                            items: const [
                              DropdownMenuItem(value: 'Active', child: Text('Active')),
                              DropdownMenuItem(value: 'Suspended', child: Text('Suspended')),
                            ],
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
                const LedgerFieldLabel('Assigned Plan (Optional)'),
                LedgerDropdown<String>(
                  value: assignedPlanId,
                  items: [
                    const DropdownMenuItem(value: '', child: Text('Keep Current / Default For Role')),
                    ..._plans.map(
                      (pl) => DropdownMenuItem(
                        value: pl['id'].toString(),
                        child: Text(
                          '${pl['name']} (${pl['isUnlimitedAi'] == true ? 'Unlimited AI' : '${pl['aiMonthlyLimit']} AI/mo'})',
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ),
                  ],
                  onChanged: (v) => setModalState(() => assignedPlanId = v ?? ''),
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
                      label: isEdit ? 'Update User' : 'Create User',
                      loading: saving,
                      loadingText: isEdit ? 'Updating...' : 'Creating...',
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
      usernameCtrl.dispose();
      emailCtrl.dispose();
      passCtrl.dispose();
      phoneCtrl.dispose();
    });
  }

  Future<void> _confirmDelete(Map<String, dynamic> u) async {
    await showConfirmDeleteDialog(
      context: context,
      title: 'Delete User Account',
      message: 'Permanently delete user "${u['fullName']}" (${u['email']})?',
      onConfirm: () async {
        final res = await ApiClient.instance.delete('/users/${u['id']}');
        if (mounted) {
          context.read<AlertProvider>().showSuccess('User Deleted', res['message']?.toString() ?? 'Deleted.');
          await _loadUsers(false);
          if (mounted) await context.read<AuthProvider>().refreshNotificationCount();
        }
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final auth = context.watch<AuthProvider>();
    final t = context.watch<LanguageProvider>().t;
    final isSuperAdmin = auth.user?.role == 'superadmin';

    return AppShell(
      title: 'User Management',
      subtitle: 'Full User CRUD Directory (Add, View, Edit, Delete) With Role & Active Plan Tracking',
      currentRoute: AppRoutes.adminUsers,
      requiredPageKey: 'admin_users',
      child: RefreshIndicator(
        onRefresh: () => _loadUsers(true),
        child: ListView(
          padding: const EdgeInsets.all(14),
          children: [
            FilterBar(
              searchController: _searchCtrl,
              onSearchChanged: _onSearchChanged,
              searchPlaceholder: 'Search Name, @username, Or Email...',
              status: _statusFilter,
              onStatusChanged: (v) {
                setState(() {
                  _statusFilter = v;
                  _page = 1;
                });
                _loadUsers(false);
              },
              statusOptions: const [
                FilterOptionItem(value: 'All', label: 'All'),
                FilterOptionItem(value: 'Active', label: 'Active'),
                FilterOptionItem(value: 'Suspended', label: 'Suspended'),
              ],
              extraFilterSlot: SizedBox(
                width: 175,
                child: LedgerDropdown<String>(
                  value: _roleFilter,
                  items: const [
                    DropdownMenuItem(value: 'All', child: Text('Role: All')),
                    DropdownMenuItem(value: 'superadmin', child: Text('Super Admin')),
                    DropdownMenuItem(value: 'admin', child: Text('Admin')),
                    DropdownMenuItem(value: 'luxury_user', child: Text('Luxury User')),
                    DropdownMenuItem(value: 'premium_user', child: Text('Premium User')),
                    DropdownMenuItem(value: 'normal_user', child: Text('Normal User')),
                  ],
                  onChanged: (v) {
                    if (v != null) {
                      setState(() {
                        _roleFilter = v;
                        _page = 1;
                      });
                      _loadUsers(false);
                    }
                  },
                ),
              ),
              onReset: () {
                _searchCtrl.clear();
                setState(() {
                  _debouncedSearch = '';
                  _roleFilter = 'All';
                  _statusFilter = 'All';
                  _page = 1;
                });
                _loadUsers(false);
              },
              onRefresh: () => _loadUsers(true),
              refreshing: _refreshing,
              bottomLeftSlot: LedgerButton(
                label: 'Add User',
                icon: LucideIcons.plus,
                onPressed: () => _openFormModal(),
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
                        child: Text(t('Loading Users...'), style: AppTheme.body(color: p.inkMuted, size: 13)),
                      ),
                    )
                  else if (_users.isEmpty)
                    Padding(
                      padding: const EdgeInsets.all(32),
                      child: Center(
                        child: Text('No User Accounts Found.', style: AppTheme.body(color: p.inkMuted, size: 12.5)),
                      ),
                    )
                  else ...[
                    ListView.separated(
                      shrinkWrap: true,
                      physics: const NeverScrollableScrollPhysics(),
                      itemCount: _users.length,
                      separatorBuilder: (_, _) => Divider(height: 1, color: p.borderSubtle),
                      itemBuilder: (_, idx) {
                        final u = _users[idx];
                        final rowNo = (_page - 1) * _limit + idx + 1;
                        final isActive = u['status'] == 'Active';
                        final canEdit = isSuperAdmin || u['role'] != 'superadmin';
                        final canDelete = isSuperAdmin && u['id'] != auth.user?.id;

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
                                          '$rowNo. ${u['fullName']}',
                                          style: AppTheme.display(color: p.ink, size: 14, weight: FontWeight.w700),
                                        ),
                                        const SizedBox(height: 2),
                                        Text(
                                          u['email']?.toString() ?? '',
                                          style: AppTheme.body(color: p.inkMuted, size: 11.5),
                                        ),
                                      ],
                                    ),
                                  ),
                                  LedgerBadge(
                                    text: u['status']?.toString() ?? 'Active',
                                    bg: isActive ? p.emeraldBg : p.redBg,
                                    fg: isActive ? p.emerald : p.red,
                                    border: isActive ? p.emeraldBorder : p.redBorder,
                                  ),
                                ],
                              ),
                              const SizedBox(height: 8),
                              Wrap(
                                spacing: 6,
                                runSpacing: 6,
                                crossAxisAlignment: WrapCrossAlignment.center,
                                children: [
                                  LedgerBadge(text: u['roleLabel']?.toString() ?? 'User'),
                                  LedgerBadge(
                                    text: u['activePlanName']?.toString() ?? 'Free Plan',
                                    bg: p.skyBg,
                                    fg: p.sky,
                                    border: p.skyBorder,
                                  ),
                                  Text(
                                    'AI Used (Mo): ${u['aiUsedThisMonth'] ?? 0}',
                                    style: AppTheme.mono(color: p.inkSecondary, size: 11.5, weight: FontWeight.w600),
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
                                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                    fontSize: 11.5,
                                    onPressed: () => _openViewModal(u),
                                  ),
                                  LedgerButton(
                                    label: 'Edit',
                                    icon: LucideIcons.pencil,
                                    variant: LedgerButtonVariant.secondary,
                                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                    fontSize: 11.5,
                                    onPressed: canEdit ? () => _openFormModal(editing: u) : null,
                                  ),
                                  if (canDelete)
                                    LedgerButton(
                                      label: 'Delete',
                                      icon: LucideIcons.trash2,
                                      variant: LedgerButtonVariant.danger,
                                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                      fontSize: 11.5,
                                      onPressed: () => _confirmDelete(u),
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
                        _loadUsers(false);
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
