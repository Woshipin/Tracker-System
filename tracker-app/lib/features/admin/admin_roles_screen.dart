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
import '../../shared/widgets/ledger_ui.dart';

/// Role & Access Settings screen mirroring frontend/src/app/admin/roles/page.tsx:
/// 1. Plan Pages, Functions & AI Quotas (collapsible per-plan controls)
/// 2. System Roles & Page Visibility Matrix (Super Admin always full; Admin restricted from admin_audit)
/// 3. Account AI Usage Quotas override
class AdminRolesScreen extends StatefulWidget {
  const AdminRolesScreen({super.key});

  @override
  State<AdminRolesScreen> createState() => _AdminRolesScreenState();
}

class _AdminRolesScreenState extends State<AdminRolesScreen> {
  Map<String, dynamic>? _matrix;
  List<Map<String, dynamic>> _plans = [];
  List<Map<String, String>> _workspacePages = [];
  List<Map<String, String>> _systemFunctions = [];
  List<Map<String, dynamic>> _accounts = [];
  String _billingMonth = '';

  final Map<String, bool> _openSections = {'plans': true, 'roles': false, 'accounts': false};
  final Map<String, bool> _openPlanIds = {};

  final _planSearchCtrl = TextEditingController();
  final _accountSearchCtrl = TextEditingController();
  final Map<String, TextEditingController> _planLimitCtrls = {};
  final Map<String, bool> _planUnlimitedFlags = {};
  final Map<String, TextEditingController> _accountOverrideCtrls = {};

  bool _loading = true;
  bool _refreshing = false;
  String? _updatingKey;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadData(false));
  }

  @override
  void dispose() {
    _planSearchCtrl.dispose();
    _accountSearchCtrl.dispose();
    for (final c in _planLimitCtrls.values) {
      c.dispose();
    }
    for (final c in _accountOverrideCtrls.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _loadData(bool showToast) async {
    final auth = context.read<AuthProvider>();
    if (!auth.canAccessPage('admin_roles')) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    if (showToast && mounted) setState(() => _refreshing = true);
    try {
      final results = await Future.wait([
        ApiClient.instance.get('/roles/matrix'),
        ApiClient.instance.get('/plans'),
        ApiClient.instance
            .get('/users/ai-quotas')
            .catchError((_) => <String, dynamic>{'accounts': [], 'billingMonth': ''}),
      ]);
      final matrixRes = results[0];
      final plansRes = results[1];
      final accRes = results[2];

      final loadedPlans = (plansRes['plans'] as List? ?? []).cast<Map<String, dynamic>>();
      final loadedAccounts = (accRes['accounts'] as List? ?? []).cast<Map<String, dynamic>>();

      for (final pl in loadedPlans) {
        final pid = pl['id'].toString();
        final unlimited = pl['isUnlimitedAi'] == true;
        _planUnlimitedFlags[pid] = unlimited;
        final ctrl = _planLimitCtrls.putIfAbsent(pid, () => TextEditingController());
        ctrl.text = unlimited ? '100' : '${pl['aiMonthlyLimit'] ?? 5}';
      }
      if (_openPlanIds.isEmpty && loadedPlans.isNotEmpty) {
        _openPlanIds[loadedPlans.first['id'].toString()] = true;
      }

      for (final acc in loadedAccounts) {
        final aid = acc['id'].toString();
        final ctrl = _accountOverrideCtrls.putIfAbsent(aid, () => TextEditingController());
        ctrl.text = acc['aiQuotaOverride'] == null ? '' : '${acc['aiQuotaOverride']}';
      }

      if (mounted) {
        setState(() {
          _matrix = matrixRes;
          _plans = loadedPlans;
          _workspacePages = (plansRes['workspacePages'] as List? ?? [])
              .map((e) => {'pageKey': (e as Map)['pageKey'].toString(), 'pageLabel': e['pageLabel'].toString()})
              .toList();
          _systemFunctions = (plansRes['systemFunctions'] as List? ?? [])
              .map((e) => {
                    'functionKey': (e as Map)['functionKey'].toString(),
                    'functionLabel': e['functionLabel'].toString(),
                  })
              .toList();
          _accounts = loadedAccounts;
          _billingMonth = accRes['billingMonth']?.toString() ?? '';
        });
      }
      if (showToast && mounted) {
        context.read<AlertProvider>().showSuccess(
              'Settings Refreshed',
              'Roles, Plan Functions & AI Quotas Synced.',
            );
      }
    } catch (err) {
      if (err is ApiError && err.status == 403) return;
      if (mounted) {
        context.read<AlertProvider>().showError('Failed To Load Role & Access Settings', err.toString());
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

  Future<void> _toggleRole(String roleKey, String pageKey, bool currentVal) async {
    final userRole = context.read<AuthProvider>().user?.role;
    final isSuper = userRole == 'superadmin';
    final canEdit = isSuper || userRole == 'admin';
    if (!canEdit || _updatingKey != null || roleKey == 'superadmin') return;
    if (!isSuper && pageKey == 'admin_audit') return;

    final cellKey = 'role:$roleKey:$pageKey';
    setState(() => _updatingKey = cellKey);
    try {
      final res = await ApiClient.instance.put(
        '/roles/matrix',
        body: {'roleKey': roleKey, 'pageKey': pageKey, 'canAccess': !currentVal},
      );
      if (mounted) {
        setState(() => _matrix = {'roles': res['roles'], 'pages': res['pages']});
        context.read<AlertProvider>().showSuccess('Role Access Updated', res['message']?.toString() ?? 'Updated.');
        await context.read<AuthProvider>().refreshUser();
      }
    } catch (err) {
      if (mounted) context.read<AlertProvider>().showError('Update Failed', err.toString());
    } finally {
      if (mounted) setState(() => _updatingKey = null);
    }
  }

  Future<void> _togglePlanPage(String planId, String pageKey, bool currentVal) async {
    if (_updatingKey != null) return;
    setState(() => _updatingKey = 'plan-page:$planId:$pageKey');
    try {
      final res = await ApiClient.instance.patch(
        '/plans/$planId/pages',
        body: {'pageKey': pageKey, 'canAccess': !currentVal},
      );
      if (res['plan'] is Map && mounted) {
        final updated = Map<String, dynamic>.from(res['plan'] as Map);
        setState(() => _plans = _plans.map((pl) => pl['id'].toString() == planId ? updated : pl).toList());
      }
      if (mounted) {
        context.read<AlertProvider>().showSuccess('Plan Page Updated', res['message']?.toString() ?? 'Updated.');
        await context.read<AuthProvider>().refreshUser();
      }
    } catch (err) {
      if (mounted) context.read<AlertProvider>().showError('Update Failed', err.toString());
    } finally {
      if (mounted) setState(() => _updatingKey = null);
    }
  }

  Future<void> _togglePlanFunction(String planId, String fnKey, bool currentVal) async {
    if (_updatingKey != null) return;
    setState(() => _updatingKey = 'plan-fn:$planId:$fnKey');
    try {
      final res = await ApiClient.instance.patch(
        '/plans/$planId/functions',
        body: {'functionKey': fnKey, 'canAccess': !currentVal},
      );
      if (res['plan'] is Map && mounted) {
        final updated = Map<String, dynamic>.from(res['plan'] as Map);
        setState(() => _plans = _plans.map((pl) => pl['id'].toString() == planId ? updated : pl).toList());
      }
      if (mounted) {
        context.read<AlertProvider>().showSuccess('Plan Function Updated', res['message']?.toString() ?? 'Updated.');
        await context.read<AuthProvider>().refreshUser();
      }
    } catch (err) {
      if (mounted) context.read<AlertProvider>().showError('Update Failed', err.toString());
    } finally {
      if (mounted) setState(() => _updatingKey = null);
    }
  }

  Future<void> _savePlanQuota(String planId) async {
    if (_updatingKey != null) return;
    final unlimited = _planUnlimitedFlags[planId] == true;
    final limitText = _planLimitCtrls[planId]?.text.trim() ?? '0';
    final nextLimit = unlimited ? -1 : int.tryParse(limitText);
    if (nextLimit == null || (!unlimited && nextLimit < 0)) {
      context.read<AlertProvider>().showError(
            'Invalid Quota',
            'AI Monthly Limit must be 0 or higher, or select Unlimited.',
          );
      return;
    }
    setState(() => _updatingKey = 'plan-quota:$planId');
    try {
      final res = await ApiClient.instance.patch(
        '/plans/$planId/quota',
        body: {'aiMonthlyLimit': nextLimit},
      );
      if (mounted) {
        context.read<AlertProvider>().showSuccess('Plan AI Quota Updated', res['message']?.toString() ?? 'Updated.');
        await _loadData(false);
        if (mounted) await context.read<AuthProvider>().refreshUser();
      }
    } catch (err) {
      if (mounted) context.read<AlertProvider>().showError('Update Failed', err.toString());
    } finally {
      if (mounted) setState(() => _updatingKey = null);
    }
  }

  Future<void> _saveAccountQuota(Map<String, dynamic> acc, {String? overrideVal}) async {
    if (_updatingKey != null || acc['role'] == 'superadmin') return;
    final aid = acc['id'].toString();
    final raw = (overrideVal ?? _accountOverrideCtrls[aid]?.text ?? '').trim();
    final int? payloadVal = raw.isEmpty ? null : int.tryParse(raw);
    if (raw.isNotEmpty && (payloadVal == null || payloadVal < -1)) {
      context.read<AlertProvider>().showError(
            'Invalid Limit',
            'Enter 0+, -1 (Unlimited), or leave blank for Plan Default.',
          );
      return;
    }
    setState(() => _updatingKey = 'acc-quota:$aid');
    try {
      final res = await ApiClient.instance.patch(
        '/users/$aid/ai-quota',
        body: {'aiQuotaOverride': payloadVal},
      );
      if (mounted) {
        context.read<AlertProvider>().showSuccess('Account AI Quota Saved', res['message']?.toString() ?? 'Saved.');
        await _loadData(false);
        if (mounted) await context.read<AuthProvider>().refreshUser();
      }
    } catch (err) {
      if (mounted) context.read<AlertProvider>().showError('Save Failed', err.toString());
    } finally {
      if (mounted) setState(() => _updatingKey = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final auth = context.watch<AuthProvider>();
    final isSuper = auth.user?.role == 'superadmin';
    final canEdit = isSuper || auth.user?.role == 'admin';

    final planQ = _planSearchCtrl.text.trim().toLowerCase();
    final filteredPlans = planQ.isEmpty
        ? _plans
        : _plans.where((pl) {
            final n = (pl['name'] ?? '').toString().toLowerCase();
            final r = (pl['mappedRoleLabel'] ?? pl['mappedRole'] ?? '').toString().toLowerCase();
            return n.contains(planQ) || r.contains(planQ);
          }).toList();

    final accQ = _accountSearchCtrl.text.trim().toLowerCase();
    final filteredAccounts = accQ.isEmpty
        ? _accounts
        : _accounts.where((a) {
            return (a['fullName'] ?? '').toString().toLowerCase().contains(accQ) ||
                (a['email'] ?? '').toString().toLowerCase().contains(accQ) ||
                (a['role'] ?? '').toString().toLowerCase().contains(accQ) ||
                (a['planName'] ?? '').toString().toLowerCase().contains(accQ);
          }).toList();

    Widget sectionHeader({
      required String keyName,
      required IconData icon,
      required String title,
      required String subtitle,
    }) {
      final open = _openSections[keyName] == true;
      return InkWell(
        onTap: () => setState(() => _openSections[keyName] = !open),
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Row(
            children: [
              Container(
                width: 36,
                height: 36,
                decoration: BoxDecoration(
                  color: p.surfaceSubtle,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: p.border),
                ),
                child: Icon(icon, size: 17, color: p.ink),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title, style: AppTheme.display(color: p.ink, size: 14, weight: FontWeight.w700)),
                    const SizedBox(height: 2),
                    Text(subtitle, style: AppTheme.body(color: p.inkMuted, size: 11.5)),
                  ],
                ),
              ),
              Icon(open ? LucideIcons.chevronUp : LucideIcons.chevronDown, size: 18, color: p.inkMuted),
            ],
          ),
        ),
      );
    }

    return AppShell(
      title: 'Role & Access Settings',
      subtitle: 'Configure Plan Pages, Page Functions, System Roles & Per-Account AI Usage Limits (Super Admin Always Full Access)',
      currentRoute: AppRoutes.adminRoles,
      requiredPageKey: 'admin_roles',
      child: RefreshIndicator(
        onRefresh: () => _loadData(true),
        child: ListView(
          padding: const EdgeInsets.all(14),
          children: [
            // Banner + Refresh
            LedgerCard(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Icon(LucideIcons.shieldCheck, size: 17, color: p.emerald),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          'Super Admin has unrestricted access to all pages, functions & unlimited AI. Controls below apply to Plan Users & Admin.',
                          style: AppTheme.body(color: p.inkSecondary, size: 12),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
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
            ),
            const SizedBox(height: 14),

            // Section 1: Plan Pages, Functions & AI Quotas
            LedgerCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  sectionHeader(
                    keyName: 'plans',
                    icon: LucideIcons.layers,
                    title: '1. Plan Pages, Functions & AI Quotas (${_plans.length})',
                    subtitle: 'Expand any plan to configure Workspace Pages, Page Functions & Monthly AI Quota.',
                  ),
                  if (_openSections['plans'] == true)
                    Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: p.surfaceSubtle,
                        border: Border(top: BorderSide(color: p.border)),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          TextField(
                            controller: _planSearchCtrl,
                            onChanged: (_) => setState(() {}),
                            style: AppTheme.body(color: p.ink, size: 12.5),
                            decoration: InputDecoration(
                              hintText: 'Search Plan Name...',
                              prefixIcon: Icon(LucideIcons.search, size: 15, color: p.inkMuted),
                            ),
                          ),
                          const SizedBox(height: 12),
                          if (_loading)
                            Padding(
                              padding: const EdgeInsets.all(24),
                              child: Center(
                                child: Text('Loading Plans...', style: AppTheme.body(color: p.inkMuted, size: 12.5)),
                              ),
                            )
                          else
                            ...filteredPlans.asMap().entries.map((entry) {
                              final idx = entry.key;
                              final pl = entry.value;
                              final pid = pl['id'].toString();
                              final isOpen = _openPlanIds[pid] == true;
                              final allowedPageSet =
                                  (pl['allowedPages'] as List? ?? []).map((e) => e.toString()).toSet();
                              final allowedFnSet =
                                  (pl['allowedFunctions'] as List? ?? []).map((e) => e.toString()).toSet();
                              final isUnlim = _planUnlimitedFlags[pid] == true;
                              final limitCtrl = _planLimitCtrls.putIfAbsent(pid, () => TextEditingController());

                              return Padding(
                                padding: const EdgeInsets.only(bottom: 10),
                                child: LedgerCard(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.stretch,
                                    children: [
                                      InkWell(
                                        onTap: () => setState(() => _openPlanIds[pid] = !isOpen),
                                        child: Padding(
                                          padding: const EdgeInsets.all(14),
                                          child: Column(
                                            crossAxisAlignment: CrossAxisAlignment.start,
                                            children: [
                                              Row(
                                                children: [
                                                  Container(
                                                    width: 26,
                                                    height: 26,
                                                    alignment: Alignment.center,
                                                    decoration: BoxDecoration(
                                                      color: p.isDark ? Colors.white : const Color(0xFF111827),
                                                      borderRadius: BorderRadius.circular(7),
                                                    ),
                                                    child: Text(
                                                      '${idx + 1}',
                                                      style: AppTheme.mono(
                                                        color: p.isDark ? const Color(0xFF0F172A) : Colors.white,
                                                        size: 11,
                                                        weight: FontWeight.w700,
                                                      ),
                                                    ),
                                                  ),
                                                  const SizedBox(width: 10),
                                                  Expanded(
                                                    child: Column(
                                                      crossAxisAlignment: CrossAxisAlignment.start,
                                                      children: [
                                                        Text(
                                                          pl['name']?.toString() ?? '',
                                                          style: AppTheme.display(
                                                            color: p.ink,
                                                            size: 14,
                                                            weight: FontWeight.w700,
                                                          ),
                                                        ),
                                                        const SizedBox(height: 2),
                                                        Text(
                                                          '${pl['mappedRoleLabel'] ?? pl['mappedRole'] ?? ''} · ${AppFormat.currency(pl['monthlyPrice'], 'MYR')}/mo · ${pl['isUnlimitedAi'] == true ? 'Unlimited AI' : '${pl['aiMonthlyLimit']} AI/mo'}',
                                                          style: AppTheme.body(color: p.inkMuted, size: 11),
                                                        ),
                                                      ],
                                                    ),
                                                  ),
                                                  Icon(
                                                    isOpen ? LucideIcons.chevronUp : LucideIcons.chevronDown,
                                                    size: 17,
                                                    color: p.inkMuted,
                                                  ),
                                                ],
                                              ),
                                              const SizedBox(height: 10),
                                              Wrap(
                                                spacing: 8,
                                                runSpacing: 6,
                                                children: [
                                                  LedgerBadge(
                                                    text: '${allowedPageSet.length}/${_workspacePages.length} Pages',
                                                    bg: p.surfaceSubtle,
                                                    fg: p.inkSecondary,
                                                    border: p.border,
                                                  ),
                                                  LedgerBadge(
                                                    text: '${allowedFnSet.length}/${_systemFunctions.length} Functions',
                                                    bg: p.emeraldBg,
                                                    fg: p.emerald,
                                                    border: p.emeraldBorder,
                                                  ),
                                                ],
                                              ),
                                            ],
                                          ),
                                        ),
                                      ),
                                      if (isOpen)
                                        Container(
                                          padding: const EdgeInsets.all(14),
                                          decoration: BoxDecoration(border: Border(top: BorderSide(color: p.border))),
                                          child: Column(
                                            crossAxisAlignment: CrossAxisAlignment.stretch,
                                            children: [
                                              // A. Monthly AI Limit (Web-parity card)
                                              Container(
                                                padding: const EdgeInsets.all(13),
                                                decoration: BoxDecoration(
                                                  color: p.surfaceSubtle,
                                                  borderRadius: BorderRadius.circular(12),
                                                  border: Border.all(color: p.border),
                                                ),
                                                child: Column(
                                                  crossAxisAlignment: CrossAxisAlignment.start,
                                                  children: [
                                                    Row(
                                                      crossAxisAlignment: CrossAxisAlignment.start,
                                                      children: [
                                                        Padding(
                                                          padding: const EdgeInsets.only(top: 1),
                                                          child: Icon(LucideIcons.sparkles, size: 16, color: p.emerald),
                                                        ),
                                                        const SizedBox(width: 8),
                                                        Expanded(
                                                          child: Column(
                                                            crossAxisAlignment: CrossAxisAlignment.start,
                                                            children: [
                                                              Text(
                                                                'Plan Monthly AI Usage Limit',
                                                                style: AppTheme.body(
                                                                  color: p.ink,
                                                                  size: 12.5,
                                                                  weight: FontWeight.w700,
                                                                ),
                                                              ),
                                                              const SizedBox(height: 2),
                                                              Text(
                                                                'Default AI scans & AI Assistant calls per month for subscribers on ${pl['name'] ?? ''}.',
                                                                style: AppTheme.body(color: p.inkMuted, size: 11),
                                                              ),
                                                            ],
                                                          ),
                                                        ),
                                                      ],
                                                    ),
                                                    const SizedBox(height: 10),
                                                    Wrap(
                                                      spacing: 8,
                                                      runSpacing: 8,
                                                      crossAxisAlignment: WrapCrossAlignment.center,
                                                      children: [
                                                        InkWell(
                                                          borderRadius: BorderRadius.circular(6),
                                                          onTap: canEdit
                                                              ? () => setState(
                                                                    () => _planUnlimitedFlags[pid] = !isUnlim,
                                                                  )
                                                              : null,
                                                          child: Row(
                                                            mainAxisSize: MainAxisSize.min,
                                                            children: [
                                                              SizedBox(
                                                                width: 22,
                                                                height: 22,
                                                                child: Checkbox(
                                                                  value: isUnlim,
                                                                  onChanged: canEdit
                                                                      ? (v) => setState(
                                                                            () => _planUnlimitedFlags[pid] = v ?? false,
                                                                          )
                                                                      : null,
                                                                ),
                                                              ),
                                                              const SizedBox(width: 6),
                                                              Text(
                                                                'Unlimited',
                                                                style: AppTheme.body(
                                                                  color: p.inkSecondary,
                                                                  size: 12,
                                                                  weight: FontWeight.w600,
                                                                ),
                                                              ),
                                                            ],
                                                          ),
                                                        ),
                                                        if (!isUnlim)
                                                          SizedBox(
                                                            width: 90,
                                                            child: TextField(
                                                              controller: limitCtrl,
                                                              enabled: canEdit,
                                                              keyboardType: TextInputType.number,
                                                              style: AppTheme.mono(color: p.ink, size: 12.5),
                                                            ),
                                                          ),
                                                        LedgerButton(
                                                          label: 'Save Quota',
                                                          icon: LucideIcons.save,
                                                          loading: _updatingKey == 'plan-quota:$pid',
                                                          padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 8),
                                                          fontSize: 11.5,
                                                          onPressed: canEdit ? () => _savePlanQuota(pid) : null,
                                                        ),
                                                      ],
                                                    ),
                                                  ],
                                                ),
                                              ),
                                              const SizedBox(height: 16),

                                              // B. Allowed Page Functions (Web-parity emerald bordered checkbox cards)
                                              Row(
                                                children: [
                                                  Icon(LucideIcons.slidersHorizontal, size: 14, color: p.ink),
                                                  const SizedBox(width: 6),
                                                  Expanded(
                                                    child: Text(
                                                      'Allowed Page Functions (${allowedFnSet.length} / ${_systemFunctions.length})',
                                                      style: AppTheme.body(
                                                        color: p.ink,
                                                        size: 12.5,
                                                        weight: FontWeight.w700,
                                                      ),
                                                    ),
                                                  ),
                                                ],
                                              ),
                                              const SizedBox(height: 8),
                                              _buildPermissionGrid(
                                                items: _systemFunctions
                                                    .map((fn) => (
                                                          key: fn['functionKey']!,
                                                          label: fn['functionLabel']!,
                                                          checked: allowedFnSet.contains(fn['functionKey']!),
                                                          busy: _updatingKey == 'plan-fn:$pid:${fn['functionKey']!}',
                                                        ))
                                                    .toList(),
                                                isEmerald: true,
                                                canEdit: canEdit && _updatingKey == null,
                                                minTwoColWidth: 440,
                                                onToggle: (key, checked) => _togglePlanFunction(pid, key, checked),
                                              ),
                                              const SizedBox(height: 16),

                                              // C. Allowed Workspace Pages (Web-parity obsidian/silver bordered checkbox cards)
                                              Row(
                                                children: [
                                                  Icon(LucideIcons.layers, size: 14, color: p.ink),
                                                  const SizedBox(width: 6),
                                                  Expanded(
                                                    child: Text(
                                                      'Allowed Workspace Pages (${allowedPageSet.length} / ${_workspacePages.length})',
                                                      style: AppTheme.body(
                                                        color: p.ink,
                                                        size: 12.5,
                                                        weight: FontWeight.w700,
                                                      ),
                                                    ),
                                                  ),
                                                ],
                                              ),
                                              const SizedBox(height: 8),
                                              _buildPermissionGrid(
                                                items: _workspacePages
                                                    .map((wp) => (
                                                          key: wp['pageKey']!,
                                                          label: wp['pageLabel']!,
                                                          checked: allowedPageSet.contains(wp['pageKey']!),
                                                          busy: _updatingKey == 'plan-page:$pid:${wp['pageKey']!}',
                                                        ))
                                                    .toList(),
                                                isEmerald: false,
                                                canEdit: canEdit && _updatingKey == null,
                                                minTwoColWidth: 330,
                                                onToggle: (key, checked) => _togglePlanPage(pid, key, checked),
                                              ),
                                            ],
                                          ),
                                        ),
                                    ],
                                  ),
                                ),
                              );
                            }),
                        ],
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 14),

            // Section 2: System Roles & Page Visibility Matrix
            LedgerCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  sectionHeader(
                    keyName: 'roles',
                    icon: LucideIcons.shieldCheck,
                    title: '2. System Roles & Page Visibility Matrix',
                    subtitle: 'Configure page visibility for Admin & Plan roles. Super Admin is permanently unlocked.',
                  ),
                  if (_openSections['roles'] == true)
                    Container(
                      decoration: BoxDecoration(border: Border(top: BorderSide(color: p.border))),
                      child: _matrix == null
                          ? Padding(
                              padding: const EdgeInsets.all(24),
                              child: Center(
                                child: Text('Loading Access Matrix...', style: AppTheme.body(color: p.inkMuted, size: 12.5)),
                              ),
                            )
                          : SingleChildScrollView(
                              scrollDirection: Axis.horizontal,
                              child: DataTable(
                                headingRowColor: WidgetStateProperty.all(p.surfaceSubtle),
                                columns: [
                                  const DataColumn(label: Text('No')),
                                  const DataColumn(label: Text('System / Admin Page')),
                                  ...(_matrix!['roles'] as List? ?? []).map(
                                    (r) => DataColumn(
                                      label: Text(
                                        '${(r as Map)['label']}${r['key'] == 'superadmin' ? ' (Full)' : ''}',
                                      ),
                                    ),
                                  ),
                                ],
                                rows: (_matrix!['pages'] as List? ?? []).asMap().entries.map((entry) {
                                  final idx = entry.key;
                                  final pg = entry.value as Map;
                                  final perms = (pg['permissions'] as Map?) ?? {};
                                  return DataRow(
                                    cells: [
                                      DataCell(Text('${idx + 1}', style: AppTheme.mono(color: p.inkMuted, size: 11.5))),
                                      DataCell(
                                        Row(
                                          mainAxisSize: MainAxisSize.min,
                                          children: [
                                            Text(
                                              pg['pageLabel'].toString(),
                                              style: AppTheme.body(color: p.ink, size: 12, weight: FontWeight.w600),
                                            ),
                                            if (pg['isAdminPage'] == true) ...[
                                              const SizedBox(width: 6),
                                              LedgerBadge(
                                                text: 'Admin',
                                                bg: p.isDark ? Colors.white : const Color(0xFF111827),
                                                fg: p.isDark ? const Color(0xFF0F172A) : Colors.white,
                                                border: Colors.transparent,
                                              ),
                                            ],
                                          ],
                                        ),
                                      ),
                                      ...(_matrix!['roles'] as List? ?? []).map((r) {
                                        final roleKey = (r as Map)['key'].toString();
                                        final pageKey = pg['pageKey'].toString();
                                        final isSuperCol = roleKey == 'superadmin';
                                        final isAuditLocked = !isSuper && pageKey == 'admin_audit';
                                        final checked = isSuperCol ? true : perms[roleKey] == true;
                                        return DataCell(
                                          Checkbox(
                                            value: checked,
                                            onChanged: (!canEdit || isSuperCol || isAuditLocked || _updatingKey != null)
                                                ? null
                                                : (_) => _toggleRole(roleKey, pageKey, checked),
                                          ),
                                        );
                                      }),
                                    ],
                                  );
                                }).toList(),
                              ),
                            ),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 14),

            // Section 3: Account AI Usage Quotas
            LedgerCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  sectionHeader(
                    keyName: 'accounts',
                    icon: LucideIcons.cpu,
                    title: '3. Account AI Usage Quotas (${_accounts.length})',
                    subtitle:
                        'Override monthly AI usage count (${_billingMonth.isNotEmpty ? _billingMonth : 'Current Month'}). Blank = Plan default; -1 = Unlimited.',
                  ),
                  if (_openSections['accounts'] == true)
                    Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: p.surfaceSubtle,
                        border: Border(top: BorderSide(color: p.border)),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          TextField(
                            controller: _accountSearchCtrl,
                            onChanged: (_) => setState(() {}),
                            style: AppTheme.body(color: p.ink, size: 12.5),
                            decoration: InputDecoration(
                              hintText: 'Search Account Name, Email Or Plan...',
                              prefixIcon: Icon(LucideIcons.search, size: 15, color: p.inkMuted),
                            ),
                          ),
                          const SizedBox(height: 12),
                          if (filteredAccounts.isEmpty)
                            Padding(
                              padding: const EdgeInsets.all(20),
                              child: Text(
                                'No matching accounts found.',
                                textAlign: TextAlign.center,
                                style: AppTheme.body(color: p.inkMuted, size: 12),
                              ),
                            )
                          else
                            ...filteredAccounts.map((acc) {
                              final aid = acc['id'].toString();
                              final isSuperAcc = acc['role'] == 'superadmin';
                              final effLimit = AppFormat.toInt(acc['effectiveLimit']);
                              final planLimit = AppFormat.toInt(acc['planAiLimit']);
                              final ctrl = _accountOverrideCtrls.putIfAbsent(aid, () => TextEditingController());

                              return Padding(
                                padding: const EdgeInsets.only(bottom: 10),
                                child: LedgerCard(
                                  padding: const EdgeInsets.all(13),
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
                                                  acc['fullName'].toString(),
                                                  style: AppTheme.display(color: p.ink, size: 13.5, weight: FontWeight.w700),
                                                ),
                                                Text(
                                                  acc['email'].toString(),
                                                  style: AppTheme.body(color: p.inkMuted, size: 11),
                                                ),
                                                const SizedBox(height: 5),
                                                Wrap(
                                                  spacing: 6,
                                                  children: [
                                                    LedgerBadge(text: AppFormat.label(acc['role'])),
                                                    LedgerBadge(
                                                      text: acc['planName'].toString(),
                                                      bg: p.skyBg,
                                                      fg: p.sky,
                                                      border: p.skyBorder,
                                                    ),
                                                  ],
                                                ),
                                              ],
                                            ),
                                          ),
                                          Column(
                                            crossAxisAlignment: CrossAxisAlignment.end,
                                            children: [
                                              Text(
                                                'USED / LIMIT',
                                                style: AppTheme.body(color: p.inkMuted, size: 9.5, weight: FontWeight.w700),
                                              ),
                                              Text(
                                                '${acc['usedThisMonth']} / ${effLimit < 0 ? 'Unlimited' : effLimit}',
                                                style: AppTheme.mono(color: p.ink, size: 13, weight: FontWeight.w800),
                                              ),
                                            ],
                                          ),
                                        ],
                                      ),
                                      const SizedBox(height: 10),
                                      if (isSuperAcc)
                                        Container(
                                          padding: const EdgeInsets.all(9),
                                          decoration: BoxDecoration(
                                            color: p.emeraldBg,
                                            borderRadius: BorderRadius.circular(9),
                                            border: Border.all(color: p.emeraldBorder),
                                          ),
                                          child: Row(
                                            children: [
                                              Icon(LucideIcons.lock, size: 13.5, color: p.emerald),
                                              const SizedBox(width: 6),
                                              Expanded(
                                                child: Text(
                                                  'Super Admin Always Unlimited (Protected)',
                                                  style: AppTheme.body(color: p.emerald, size: 11.5, weight: FontWeight.w700),
                                                ),
                                              ),
                                            ],
                                          ),
                                        )
                                      else
                                        Row(
                                          children: [
                                            Expanded(
                                              child: TextField(
                                                controller: ctrl,
                                                enabled: canEdit && _updatingKey == null,
                                                keyboardType: const TextInputType.numberWithOptions(signed: true),
                                                style: AppTheme.mono(color: p.ink, size: 12),
                                                decoration: InputDecoration(
                                                  hintText: planLimit < 0
                                                      ? 'Plan Default (Unlimited)'
                                                      : 'Plan Default ($planLimit)',
                                                ),
                                              ),
                                            ),
                                            const SizedBox(width: 6),
                                            LedgerButton(
                                              label: 'Save',
                                              icon: LucideIcons.save,
                                              loading: _updatingKey == 'acc-quota:$aid',
                                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                              fontSize: 11.5,
                                              onPressed: canEdit ? () => _saveAccountQuota(acc) : null,
                                            ),
                                            if (acc['aiQuotaOverride'] != null) ...[
                                              const SizedBox(width: 6),
                                              LedgerButton(
                                                label: 'Reset',
                                                variant: LedgerButtonVariant.secondary,
                                                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 8),
                                                fontSize: 11.5,
                                                onPressed: canEdit
                                                    ? () => _saveAccountQuota(acc, overrideVal: '')
                                                    : null,
                                              ),
                                            ],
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
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// Responsive grid of Web-parity rectangular bordered checkbox cards
  /// (Emerald theme for Allowed Page Functions; Obsidian/Silver theme for Allowed Workspace Pages)
  Widget _buildPermissionGrid({
    required List<({String key, String label, bool checked, bool busy})> items,
    required bool isEmerald,
    required bool canEdit,
    required double minTwoColWidth,
    required void Function(String key, bool checked) onToggle,
  }) {
    return LayoutBuilder(
      builder: (context, constraints) {
        final w = constraints.maxWidth;
        final cols = w >= 880
            ? 4
            : w >= 620
                ? 3
                : w >= minTwoColWidth
                    ? 2
                    : 1;
        const gap = 8.0;
        final itemWidth = (w - gap * (cols - 1)) / cols;

        return Wrap(
          spacing: gap,
          runSpacing: gap,
          children: items.map((item) {
            return SizedBox(
              width: itemWidth,
              child: _PermissionToggleTile(
                label: item.label,
                checked: item.checked,
                busy: item.busy,
                enabled: canEdit && !item.busy,
                isEmerald: isEmerald,
                onTap: () => onToggle(item.key, item.checked),
              ),
            );
          }).toList(),
        );
      },
    );
  }
}

class _PermissionToggleTile extends StatelessWidget {
  final String label;
  final bool checked;
  final bool busy;
  final bool enabled;
  final bool isEmerald;
  final VoidCallback onTap;

  const _PermissionToggleTile({
    required this.label,
    required this.checked,
    required this.busy,
    required this.enabled,
    required this.isEmerald,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    // Exact Web parity colors (Light & Dark)
    final Color bg;
    final Color border;
    final Color textColor;
    final Color boxBg;
    final Color boxBorder;
    final Color checkColor;

    if (checked) {
      if (isEmerald) {
        bg = p.isDark ? const Color(0xFF064E3B).withValues(alpha: 0.28) : const Color(0xFFECFDF5);
        border = const Color(0xFF10B981);
        textColor = p.isDark ? const Color(0xFF6EE7B7) : const Color(0xFF065F46);
        boxBg = const Color(0xFF059669);
        boxBorder = const Color(0xFF10B981);
        checkColor = Colors.white;
      } else {
        bg = p.isDark ? const Color(0xFF1E293B) : const Color(0xFFF8FAFC);
        border = p.isDark ? const Color(0xFF60A5FA).withValues(alpha: 0.7) : const Color(0xFF111827);
        textColor = p.ink;
        boxBg = p.isDark ? const Color(0xFF0F172A) : const Color(0xFF111827);
        boxBorder = p.isDark ? const Color(0xFF94A3B8) : const Color(0xFF111827);
        checkColor = Colors.white;
      }
    } else {
      bg = Colors.transparent;
      border = p.border;
      textColor = p.inkMuted;
      boxBg = Colors.transparent;
      boxBorder = p.inputBorder;
      checkColor = Colors.transparent;
    }

    return Opacity(
      opacity: (!enabled || busy) ? 0.6 : 1.0,
      child: Material(
        color: bg,
        borderRadius: BorderRadius.circular(9),
        child: InkWell(
          borderRadius: BorderRadius.circular(9),
          onTap: enabled ? onTap : null,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 9),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(9),
              border: Border.all(color: border),
            ),
            child: Row(
              children: [
                AnimatedContainer(
                  duration: const Duration(milliseconds: 160),
                  width: 16,
                  height: 16,
                  decoration: BoxDecoration(
                    color: boxBg,
                    borderRadius: BorderRadius.circular(4),
                    border: Border.all(color: boxBorder, width: 1.4),
                  ),
                  child: checked
                      ? Icon(LucideIcons.check, size: 11, color: checkColor)
                      : null,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    label,
                    style: AppTheme.body(
                      color: textColor,
                      size: 12,
                      weight: checked ? FontWeight.w600 : FontWeight.w500,
                      height: 1.25,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
