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

/// Admin Plan & AI Quotas screen mirroring frontend/src/app/admin/plans/page.tsx:
/// - Unlimited decoupled subscription plans with per-plan Workspace Pages checkboxes
/// - Card view with pricing, AI quota, workspace page counts & feature list
class AdminPlansScreen extends StatefulWidget {
  const AdminPlansScreen({super.key});

  @override
  State<AdminPlansScreen> createState() => _AdminPlansScreenState();
}

class _AdminPlansScreenState extends State<AdminPlansScreen> {
  static const List<Map<String, String>> _fallbackWorkspacePages = [
    {'pageKey': 'dashboard', 'pageLabel': 'Dashboard'},
    {'pageKey': 'ai_analysis', 'pageLabel': 'AI Financial Analysis'},
    {'pageKey': 'expenses', 'pageLabel': 'Expense Tracker'},
    {'pageKey': 'income', 'pageLabel': 'Income Records'},
    {'pageKey': 'budgets', 'pageLabel': 'Budgets & Alerts'},
    {'pageKey': 'splits', 'pageLabel': 'Friend Splits & Tags'},
    {'pageKey': 'groups', 'pageLabel': 'Group Trips'},
    {'pageKey': 'friends', 'pageLabel': 'Friend Records'},
    {'pageKey': 'reports', 'pageLabel': 'Tax & Reports'},
    {'pageKey': 'notifications', 'pageLabel': 'Notifications'},
    {'pageKey': 'billing', 'pageLabel': 'Subscription Plans'},
    {'pageKey': 'payment_cards', 'pageLabel': 'My Payment Cards'},
    {'pageKey': 'transactions', 'pageLabel': 'Transactions'},
    {'pageKey': 'profile', 'pageLabel': 'Profile & Security'},
  ];

  static const List<String> _essentialPageKeys = [
    'dashboard',
    'expenses',
    'income',
    'notifications',
    'billing',
    'payment_cards',
    'transactions',
    'profile',
  ];

  List<Map<String, dynamic>> _plans = [];
  List<Map<String, String>> _workspacePages = _fallbackWorkspacePages;
  bool _loading = true;
  bool _refreshing = false;

  final _searchCtrl = TextEditingController();
  Timer? _debounce;
  String _debouncedSearch = '';
  String _statusFilter = 'All';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadPlans(false));
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadPlans(bool showToast) async {
    final auth = context.read<AuthProvider>();
    if (!auth.canAccessPage('admin_plans')) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    if (showToast && mounted) setState(() => _refreshing = true);
    try {
      final params = <String, String>{};
      if (_debouncedSearch.trim().isNotEmpty) params['search'] = _debouncedSearch.trim();
      if (_statusFilter != 'All') params['status'] = _statusFilter;
      final qs = Uri(queryParameters: params).query;

      final res = await ApiClient.instance.get('/plans?$qs');
      final loadedPlans = (res['plans'] as List? ?? []).cast<Map<String, dynamic>>();
      final rawPages = res['workspacePages'] as List?;

      if (mounted) {
        setState(() {
          _plans = loadedPlans;
          if (rawPages != null && rawPages.isNotEmpty) {
            _workspacePages = rawPages
                .map((e) => {
                      'pageKey': (e as Map)['pageKey'].toString(),
                      'pageLabel': e['pageLabel'].toString(),
                    })
                .toList();
          }
        });
      }
      if (showToast && mounted) {
        context.read<AlertProvider>().showSuccess('Plans Refreshed', 'Plan & AI Quotas Synced With Database.');
      }
    } catch (err) {
      if (mounted) context.read<AlertProvider>().showError('Failed To Load Plans', err.toString());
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
    _debounce = Timer(const Duration(milliseconds: 250), () {
      if (!mounted) return;
      setState(() => _debouncedSearch = val);
      _loadPlans(false);
    });
  }

  String _pageLabel(String key) {
    for (final w in _workspacePages) {
      if (w['pageKey'] == key) return w['pageLabel']!;
    }
    return key;
  }

  void _openViewModal(Map<String, dynamic> plan) {
    final allowedPages = (plan['allowedPages'] as List? ?? []).map((e) => e.toString()).toList();
    final features = (plan['features'] as List? ?? []).map((e) => e.toString()).toList();

    showLedgerModal(
      context: context,
      title: plan['name']?.toString() ?? 'Plan Details',
      subtitle: plan['mappedRoleLabel']?.toString() ?? 'Role: ${plan['mappedRole']}',
      maxWidth: 520,
      builder: (ctx) {
        final p = ctx.palette;
        Widget row(String k, String v, {bool mono = false}) => Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(k, style: AppTheme.body(color: p.inkMuted, size: 12)),
                  Text(
                    v,
                    style: mono
                        ? AppTheme.mono(color: p.ink, size: 12, weight: FontWeight.w700)
                        : AppTheme.body(color: p.ink, size: 12, weight: FontWeight.w700),
                  ),
                ],
              ),
            );
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if ((plan['tagline'] ?? '').toString().isNotEmpty) ...[
              Text(plan['tagline'].toString(), style: AppTheme.body(color: p.inkSecondary, size: 12)),
              const SizedBox(height: 10),
            ],
            row('Monthly Price', AppFormat.currency(plan['monthlyPrice'], 'MYR'), mono: true),
            row('Annual Price', AppFormat.currency(plan['annualPrice'], 'MYR'), mono: true),
            row(
              'AI Monthly Quota',
              plan['isUnlimitedAi'] == true ? 'Unlimited' : '${plan['aiMonthlyLimit']} / Month',
            ),
            row('Status', plan['isActive'] == true ? 'Active' : 'Inactive'),
            const SizedBox(height: 12),
            Divider(height: 1, color: p.border),
            const SizedBox(height: 10),
            Text(
              'Included Workspace Pages (${allowedPages.length}/${_workspacePages.length})',
              style: AppTheme.body(color: p.ink, size: 12, weight: FontWeight.w700),
            ),
            const SizedBox(height: 6),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: allowedPages.isEmpty
                  ? [Text('No Workspace Pages Enabled', style: AppTheme.body(color: p.inkMuted, size: 11.5))]
                  : allowedPages.map((k) => LedgerBadge(text: _pageLabel(k))).toList(),
            ),
            if (features.isNotEmpty) ...[
              const SizedBox(height: 12),
              Divider(height: 1, color: p.border),
              const SizedBox(height: 10),
              Text('Included Features', style: AppTheme.body(color: p.ink, size: 12, weight: FontWeight.w700)),
              const SizedBox(height: 6),
              ...features.map(
                (f) => Padding(
                  padding: const EdgeInsets.only(bottom: 4),
                  child: Text('• $f', style: AppTheme.body(color: p.inkSecondary, size: 12)),
                ),
              ),
            ],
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
    final nameCtrl = TextEditingController(text: editing?['name']?.toString() ?? '');
    final monthlyCtrl = TextEditingController(
      text: editing != null ? AppFormat.toDouble(editing['monthlyPrice']).toString() : '0',
    );
    final annualCtrl = TextEditingController(
      text: editing != null ? AppFormat.toDouble(editing['annualPrice']).toString() : '0',
    );
    final quotaCtrl = TextEditingController(
      text: editing != null ? AppFormat.toInt(editing['aiMonthlyLimit'], 50).toString() : '50',
    );
    final taglineCtrl = TextEditingController(text: editing?['tagline']?.toString() ?? '');
    final featuresCtrl = TextEditingController(
      text: editing?['features'] is List ? (editing!['features'] as List).join('\n') : '',
    );

    String mappedRole = editing?['mappedRole']?.toString() ?? 'custom';
    final allowedPages = Set<String>.from(
      editing?['allowedPages'] is List
          ? (editing!['allowedPages'] as List).map((e) => e.toString())
          : _workspacePages.map((w) => w['pageKey']!),
    );
    bool isActive = isEdit ? editing['isActive'] == true : true;
    bool recommended = isEdit ? editing['recommended'] == true : false;
    Map<String, String> errors = {};
    bool saving = false;

    showLedgerModal(
      context: context,
      title: isEdit ? 'Edit Subscription Plan' : 'Add New Subscription Plan',
      subtitle: 'Decoupled Architecture: Create Unlimited Plans Without Adding New Roles',
      fullScreen: true,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            final p = ctx.palette;

            Future<void> handleSave() async {
              if (saving) return;
              final next = <String, String>{};
              if (nameCtrl.text.trim().isEmpty) next['name'] = 'Plan Name Is Required.';
              final mVal = double.tryParse(monthlyCtrl.text.trim());
              if (mVal == null || mVal < 0) next['monthlyPrice'] = 'Enter A Valid Non-Negative Monthly Price.';
              final aVal = double.tryParse(annualCtrl.text.trim());
              if (aVal == null || aVal < 0) next['annualPrice'] = 'Enter A Valid Non-Negative Annual Price.';
              final qVal = int.tryParse(quotaCtrl.text.trim());
              if (qVal == null) next['aiMonthlyLimit'] = 'Enter An Integer (-1 For Unlimited).';

              setModalState(() => errors = next);
              if (next.isNotEmpty) return;

              setModalState(() => saving = true);
              try {
                final payload = {
                  'name': nameCtrl.text.trim(),
                  'mappedRole': mappedRole,
                  'monthlyPrice': mVal,
                  'annualPrice': aVal,
                  'aiMonthlyLimit': qVal,
                  'tagline': taglineCtrl.text.trim(),
                  'features': featuresCtrl.text
                      .split('\n')
                      .map((s) => s.trim())
                      .where((s) => s.isNotEmpty)
                      .toList(),
                  'allowedPages': allowedPages.toList(),
                  'isActive': isActive,
                  'recommended': recommended,
                };

                final res = isEdit
                    ? await ApiClient.instance.put('/plans/${editing['id']}', body: payload)
                    : await ApiClient.instance.post('/plans', body: payload);

                if (ctx.mounted) Navigator.of(ctx).pop();
                if (mounted) {
                  context.read<AlertProvider>().showSuccess(
                        isEdit ? 'Plan Updated' : 'Plan Created',
                        res['message']?.toString() ?? 'Saved.',
                      );
                  await _loadPlans(false);
                  if (mounted) {
                    final authProv = context.read<AuthProvider>();
                    await authProv.refreshUser();
                    await authProv.refreshNotificationCount();
                  }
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
                const LedgerFieldLabel('Plan Name *'),
                TextField(
                  controller: nameCtrl,
                  onChanged: (_) => setModalState(() => errors.remove('name')),
                  style: AppTheme.body(color: p.ink, size: 13),
                  decoration: const InputDecoration(hintText: 'e.g. Student Lite Plan, Enterprise Plan'),
                ),
                LedgerFieldError(errors['name']),
                const SizedBox(height: 12),
                const LedgerFieldLabel('Role Access Mode'),
                LedgerDropdown<String>(
                  value: mappedRole,
                  items: const [
                    DropdownMenuItem(value: 'custom', child: Text('Custom Plan (No New Role Needed)')),
                    DropdownMenuItem(value: 'normal_user', child: Text('Normal User (Default Tier)')),
                    DropdownMenuItem(value: 'premium_user', child: Text('Premium User (Default Tier)')),
                    DropdownMenuItem(value: 'luxury_user', child: Text('Luxury User (Default Tier)')),
                  ],
                  onChanged: (v) {
                    if (v != null) setModalState(() => mappedRole = v);
                  },
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('Monthly Price (RM) *'),
                          TextField(
                            controller: monthlyCtrl,
                            keyboardType: const TextInputType.numberWithOptions(decimal: true),
                            onChanged: (_) => setModalState(() => errors.remove('monthlyPrice')),
                            style: AppTheme.mono(color: p.ink, size: 13),
                          ),
                          LedgerFieldError(errors['monthlyPrice']),
                        ],
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('Annual Price (RM) *'),
                          TextField(
                            controller: annualCtrl,
                            keyboardType: const TextInputType.numberWithOptions(decimal: true),
                            onChanged: (_) => setModalState(() => errors.remove('annualPrice')),
                            style: AppTheme.mono(color: p.ink, size: 13),
                          ),
                          LedgerFieldError(errors['annualPrice']),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                const LedgerFieldLabel('Monthly AI Quota (-1 = Unlimited) *'),
                TextField(
                  controller: quotaCtrl,
                  keyboardType: const TextInputType.numberWithOptions(signed: true),
                  onChanged: (_) => setModalState(() => errors.remove('aiMonthlyLimit')),
                  style: AppTheme.mono(color: p.ink, size: 13),
                ),
                LedgerFieldError(errors['aiMonthlyLimit']),
                const SizedBox(height: 14),
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: p.surfaceSubtle,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: p.border),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Text(
                              'Included Workspace Pages (${allowedPages.length}/${_workspacePages.length})',
                              style: AppTheme.body(color: p.ink, size: 12, weight: FontWeight.w700),
                            ),
                          ),
                          Wrap(
                            spacing: 6,
                            children: [
                              LedgerButton(
                                label: 'Select All',
                                variant: LedgerButtonVariant.secondary,
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                                fontSize: 11,
                                onPressed: () => setModalState(() {
                                  allowedPages
                                    ..clear()
                                    ..addAll(_workspacePages.map((w) => w['pageKey']!));
                                }),
                              ),
                              LedgerButton(
                                label: 'Basic Only',
                                variant: LedgerButtonVariant.secondary,
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                                fontSize: 11,
                                onPressed: () => setModalState(() {
                                  allowedPages
                                    ..clear()
                                    ..addAll(_essentialPageKeys);
                                }),
                              ),
                            ],
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        children: _workspacePages.map((wp) {
                          final key = wp['pageKey']!;
                          final checked = allowedPages.contains(key);
                          return FilterChip(
                            selected: checked,
                            label: Text(wp['pageLabel']!),
                            onSelected: (sel) => setModalState(() {
                              if (sel) {
                                allowedPages.add(key);
                              } else {
                                allowedPages.remove(key);
                              }
                            }),
                          );
                        }).toList(),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                const LedgerFieldLabel('Tagline'),
                TextField(
                  controller: taglineCtrl,
                  maxLines: 2,
                  style: AppTheme.body(color: p.ink, size: 12.5),
                ),
                const SizedBox(height: 12),
                const LedgerFieldLabel('Features (One Per Line)'),
                TextField(
                  controller: featuresCtrl,
                  maxLines: 4,
                  style: AppTheme.body(color: p.ink, size: 12.5),
                ),
                const SizedBox(height: 10),
                CheckboxListTile(
                  value: isActive,
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  controlAffinity: ListTileControlAffinity.leading,
                  title: Text('Active Plan', style: AppTheme.body(color: p.ink, size: 12.5, weight: FontWeight.w600)),
                  onChanged: (v) => setModalState(() => isActive = v ?? true),
                ),
                CheckboxListTile(
                  value: recommended,
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  controlAffinity: ListTileControlAffinity.leading,
                  title: Text(
                    'Recommended Badge',
                    style: AppTheme.body(color: p.ink, size: 12.5, weight: FontWeight.w600),
                  ),
                  onChanged: (v) => setModalState(() => recommended = v ?? false),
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
                      label: isEdit ? 'Update Plan' : 'Create Plan',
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
      monthlyCtrl.dispose();
      annualCtrl.dispose();
      quotaCtrl.dispose();
      taglineCtrl.dispose();
      featuresCtrl.dispose();
    });
  }

  Future<void> _confirmDelete(Map<String, dynamic> plan) async {
    await showConfirmDeleteDialog(
      context: context,
      title: 'Delete Subscription Plan',
      message:
          'Are you sure you want to delete "${plan['name']}"? Existing subscriptions remain recorded in history.',
      onConfirm: () async {
        final res = await ApiClient.instance.delete('/plans/${plan['id']}');
        if (mounted) {
          context.read<AlertProvider>().showSuccess('Plan Deleted', res['message']?.toString() ?? 'Deleted.');
          await _loadPlans(false);
          if (mounted) await context.read<AuthProvider>().refreshNotificationCount();
        }
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final isSuperAdmin = context.watch<AuthProvider>().user?.role == 'superadmin';

    return AppShell(
      title: 'Plan & AI Quotas',
      subtitle: 'Manage Unlimited SaaS Plans, AI Monthly Quotas & Per-Plan Workspace Page Access',
      currentRoute: AppRoutes.adminPlans,
      requiredPageKey: 'admin_plans',
      child: RefreshIndicator(
        onRefresh: () => _loadPlans(true),
        child: ListView(
          padding: const EdgeInsets.all(14),
          children: [
            FilterBar(
              searchController: _searchCtrl,
              onSearchChanged: _onSearchChanged,
              searchPlaceholder: 'Search Plan Name Or Access Mode...',
              status: _statusFilter,
              onStatusChanged: (v) {
                setState(() => _statusFilter = v);
                _loadPlans(false);
              },
              statusOptions: const [
                FilterOptionItem(value: 'All', label: 'All'),
                FilterOptionItem(value: 'Active', label: 'Active'),
                FilterOptionItem(value: 'Inactive', label: 'Inactive'),
              ],
              onReset: () {
                _searchCtrl.clear();
                setState(() {
                  _debouncedSearch = '';
                  _statusFilter = 'All';
                });
                _loadPlans(false);
              },
              onRefresh: () => _loadPlans(true),
              refreshing: _refreshing,
              bottomLeftSlot: LedgerButton(
                label: 'Add Plan',
                icon: LucideIcons.plus,
                onPressed: () => _openFormModal(),
              ),
            ),
            const SizedBox(height: 14),
            if (_loading)
              LedgerCard(
                padding: const EdgeInsets.all(32),
                child: Center(
                  child: Text('Loading Plans...', style: AppTheme.body(color: p.inkMuted, size: 13)),
                ),
              )
            else if (_plans.isEmpty)
              LedgerCard(
                padding: const EdgeInsets.all(32),
                child: Column(
                  children: [
                    Icon(LucideIcons.layers, size: 28, color: p.inkMuted),
                    const SizedBox(height: 8),
                    Text('No Plans Found', style: AppTheme.display(color: p.ink, size: 14, weight: FontWeight.w700)),
                  ],
                ),
              )
            else
              ..._plans.map((pl) {
                final isRec = pl['recommended'] == true;
                final isActive = pl['isActive'] == true;
                final features = (pl['features'] as List? ?? []).map((e) => e.toString()).toList();

                return Padding(
                  padding: const EdgeInsets.only(bottom: 14),
                  child: LedgerCard(
                    padding: const EdgeInsets.all(16),
                    borderColor: isRec ? (p.isDark ? Colors.white : const Color(0xFF111827)) : null,
                    borderWidth: isRec ? 1.8 : 1,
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
                                    pl['name']?.toString() ?? '',
                                    style: AppTheme.display(color: p.ink, size: 15.5, weight: FontWeight.w800),
                                  ),
                                  Text(
                                    pl['mappedRoleLabel']?.toString() ??
                                        (pl['isCustomPlan'] == true
                                            ? 'Custom Plan (Decoupled)'
                                            : 'Role: ${pl['mappedRole']}'),
                                    style: AppTheme.mono(color: p.inkMuted, size: 11),
                                  ),
                                ],
                              ),
                            ),
                            Wrap(
                              spacing: 5,
                              children: [
                                if (isRec)
                                  LedgerBadge(
                                    text: 'Recommended',
                                    bg: p.isDark ? Colors.white : const Color(0xFF111827),
                                    fg: p.isDark ? const Color(0xFF0F172A) : Colors.white,
                                    border: Colors.transparent,
                                  ),
                                LedgerBadge(
                                  text: isActive ? 'Active' : 'Inactive',
                                  bg: isActive ? p.emeraldBg : p.surfaceSubtle,
                                  fg: isActive ? p.emerald : p.inkSecondary,
                                  border: isActive ? p.emeraldBorder : p.border,
                                ),
                              ],
                            ),
                          ],
                        ),
                        if ((pl['tagline'] ?? '').toString().isNotEmpty) ...[
                          const SizedBox(height: 6),
                          Text(pl['tagline'].toString(), style: AppTheme.body(color: p.inkMuted, size: 12)),
                        ],
                        const SizedBox(height: 10),
                        Container(
                          padding: const EdgeInsets.all(11),
                          decoration: BoxDecoration(
                            color: p.surfaceSubtle,
                            borderRadius: BorderRadius.circular(11),
                            border: Border.all(color: p.border),
                          ),
                          child: Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text('MONTHLY', style: AppTheme.body(color: p.inkMuted, size: 10, weight: FontWeight.w700)),
                                    Text(
                                      AppFormat.currency(pl['monthlyPrice'], 'MYR'),
                                      style: AppTheme.mono(color: p.ink, size: 15, weight: FontWeight.w800),
                                    ),
                                  ],
                                ),
                              ),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text('ANNUAL', style: AppTheme.body(color: p.inkMuted, size: 10, weight: FontWeight.w700)),
                                    Text(
                                      AppFormat.currency(pl['annualPrice'], 'MYR'),
                                      style: AppTheme.mono(color: p.ink, size: 15, weight: FontWeight.w800),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 10),
                        Wrap(
                          spacing: 6,
                          runSpacing: 6,
                          children: [
                            LedgerBadge(
                              icon: LucideIcons.sparkles,
                              text: pl['isUnlimitedAi'] == true
                                  ? 'AI Quota: Unlimited / Month'
                                  : 'AI Quota: ${pl['aiMonthlyLimit']} / Month',
                            ),
                            LedgerBadge(
                              icon: LucideIcons.shieldCheck,
                              text:
                                  '${pl['allowedPagesCount'] ?? _workspacePages.length} / ${pl['totalWorkspacePages'] ?? _workspacePages.length} Workspace Pages',
                            ),
                          ],
                        ),
                        if (features.isNotEmpty) ...[
                          const SizedBox(height: 10),
                          ...features.map(
                            (f) => Padding(
                              padding: const EdgeInsets.only(bottom: 4),
                              child: Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Icon(LucideIcons.check, size: 14, color: p.ink),
                                  const SizedBox(width: 6),
                                  Expanded(child: Text(f, style: AppTheme.body(color: p.inkSecondary, size: 12))),
                                ],
                              ),
                            ),
                          ),
                        ],
                        const SizedBox(height: 12),
                        Divider(height: 1, color: p.borderSubtle),
                        const SizedBox(height: 10),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            LedgerButton(
                              label: 'View',
                              icon: LucideIcons.eye,
                              variant: LedgerButtonVariant.secondary,
                              padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
                              fontSize: 11.5,
                              onPressed: () => _openViewModal(pl),
                            ),
                            LedgerButton(
                              label: 'Edit',
                              icon: LucideIcons.pencil,
                              padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
                              fontSize: 11.5,
                              onPressed: () => _openFormModal(editing: pl),
                            ),
                            if (isSuperAdmin)
                              LedgerButton(
                                label: 'Delete',
                                icon: LucideIcons.trash2,
                                variant: LedgerButtonVariant.danger,
                                padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
                                fontSize: 11.5,
                                onPressed: () => _confirmDelete(pl),
                              ),
                          ],
                        ),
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
}
