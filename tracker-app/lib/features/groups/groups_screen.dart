import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/alert_provider.dart';
import '../../core/providers/auth_provider.dart';
import '../../core/providers/fx_provider.dart';
import '../../core/providers/language_provider.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../core/utils/image_utils.dart';
import '../../shared/widgets/ai_document_scan_modal.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/currency_converter_box.dart';
import '../../shared/widgets/document_image_lightbox.dart';
import '../../shared/widgets/ledger_ui.dart';
import '../../shared/widgets/voice_quick_log_modal.dart';

/// Group Trips screen mirroring frontend/src/app/groups/page.tsx:
/// - Dual Currency View toggle (Both / Trip Currency / Personal)
/// - Round-trip From -> To dates, Total Trip Budget (synced to Budgets), Friend Records + Custom members
/// - Full Trip Expense logging synced with Expense Tracker (AI Document Scan, Voice Quick Log,
///   Items Line with Tax/Extra Charge toggles, Extra Charge, Tax %, Live FX auto-converter, Document Image)
/// - Section 1: Smart Debt Simplification (owner-gated Mark Paid + View Detail breakdown)
/// - Section 2: Trip Members & Balances (Repaid / Owes / To Receive + Add/Edit/Delete)
/// - Section 3: Shared Trip Expenses (Complete / Pending + payer-gated per-member Mark Paid)
class GroupsScreen extends StatefulWidget {
  const GroupsScreen({super.key});

  @override
  State<GroupsScreen> createState() => _GroupsScreenState();
}

class _GroupsScreenState extends State<GroupsScreen> {
  static const List<String> _tripExpenseCategories = [
    'travel',
    'hotel',
    'dining',
    'transport',
    'tickets',
    'shopping',
    'activities',
    'other',
  ];

  String _currencyView = 'both'; // 'both' | 'trip' | 'personal'
  List<Map<String, dynamic>> _groups = [];
  List<Map<String, dynamic>> _friends = [];
  List<String> _dbCategories = [];
  List<String> _dbPaymentMethods = ['cash', 'card', 'duitnow', 'bank_transfer', 'e_wallet'];
  List<Map<String, dynamic>> _dbLhdnTags = [];

  String _selectedId = '';
  final Map<String, bool> _expandedGroupIds = {};
  bool _loading = true;
  bool _refreshing = false;
  String? _settlingKey;

  // Per-group add member controls
  final Map<String, String> _pickedFriendByGroup = {};
  final Map<String, TextEditingController> _newMemberCtrls = {};
  bool _addingMember = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<FxProvider>().ensureLoaded();
      _loadInitialData();
    });
  }

  @override
  void dispose() {
    for (final c in _newMemberCtrls.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _loadInitialData() async {
    final auth = context.read<AuthProvider>();
    if (!auth.canAccessPage('groups')) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    await _loadGroups(false);
    try {
      final res = await ApiClient.instance.get('/friends?limit=200');
      if (mounted) {
        setState(() {
          _friends = (res['friends'] as List? ?? []).cast<Map<String, dynamic>>();
        });
      }
    } catch (_) {}
    try {
      final opt = await ApiClient.instance.get('/master/expense-options');
      if (mounted) {
        setState(() {
          final cats = (opt['categories'] as List? ?? [])
              .map((e) => (e as Map)['name']?.toString() ?? '')
              .where((s) => s.isNotEmpty)
              .toList();
          if (cats.isNotEmpty) _dbCategories = cats;
          final pms = (opt['payment_methods'] as List? ?? [])
              .map((e) => (e as Map)['name']?.toString() ?? '')
              .where((s) => s.isNotEmpty)
              .toList();
          if (pms.isNotEmpty) _dbPaymentMethods = pms;
          _dbLhdnTags = (opt['lhdn_tax_tags'] as List? ?? []).cast<Map<String, dynamic>>();
        });
      }
    } catch (_) {}
  }

  Future<void> _loadGroups(bool showToast) async {
    final auth = context.read<AuthProvider>();
    if (!auth.canAccessPage('groups')) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    if (showToast && mounted) setState(() => _refreshing = true);
    try {
      final res = await ApiClient.instance.get('/groups');
      final list = (res['groups'] as List? ?? []).cast<Map<String, dynamic>>();
      if (mounted) {
        setState(() {
          _groups = list;
          if (_selectedId.isEmpty || !list.any((g) => g['id']?.toString() == _selectedId)) {
            _selectedId = list.isNotEmpty ? list.first['id'].toString() : '';
          }
          if (_expandedGroupIds.isEmpty && list.isNotEmpty) {
            _expandedGroupIds[list.first['id'].toString()] = true;
          }
        });
      }
      if (showToast && mounted) {
        context.read<AlertProvider>().showSuccess(
              'Group Trips Refreshed',
              'Synced Trip Budgets, Members & Simplified Debts.',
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

  int? _calcTripDays(dynamic start, dynamic end) {
    final sStr = start?.toString() ?? '';
    final eStr = end?.toString() ?? '';
    if (sStr.isEmpty || eStr.isEmpty) return null;
    final s = DateTime.tryParse(sStr);
    final e = DateTime.tryParse(eStr);
    if (s == null || e == null || e.isBefore(s)) return null;
    return e.difference(s).inDays + 1;
  }

  String _formatTripMoney(dynamic myrAmount, String tripCurrency, FxProvider fx, String personalCurrency) {
    final myr = AppFormat.toDouble(myrAmount);
    final tripCur = tripCurrency.trim().isEmpty ? 'MYR' : tripCurrency.trim().toUpperCase();
    final tripVal = fx.convertFromMyr(myr, tripCur);
    final personalVal = fx.convertFromMyr(myr, personalCurrency);

    if (_currencyView == 'trip') {
      return AppFormat.currency(tripVal, tripCur);
    }
    if (_currencyView == 'personal') {
      return AppFormat.currency(personalVal, personalCurrency);
    }
    if (tripCur == personalCurrency) {
      return AppFormat.currency(tripVal, tripCur);
    }
    return '${AppFormat.currency(tripVal, tripCur)} (${AppFormat.currency(personalVal, personalCurrency)})';
  }

  double _getMemberShareMyr(Map<String, dynamic> ex, String memberId, List<Map<String, dynamic>> allMembers) {
    final baseMyr = AppFormat.toDouble(ex['base_amount_myr']);
    final amt = baseMyr > 0 ? baseMyr : AppFormat.toDouble(ex['amount']);
    final rawSplitIds = (ex['split_member_ids'] as List? ?? []).map((e) => e.toString()).toList();
    final splitIds = rawSplitIds.isNotEmpty
        ? rawSplitIds
        : allMembers.map((m) => m['id'].toString()).toList();
    if (!splitIds.contains(memberId)) return 0;
    if (ex['split_mode'] == 'custom' && ex['custom_splits'] is Map) {
      final cs = ex['custom_splits'] as Map;
      final sum = splitIds.fold<double>(
        0,
        (s, id) => s + AppFormat.toDouble(cs[id]).clamp(0, double.infinity),
      );
      if (sum > 0) {
        final mine = AppFormat.toDouble(cs[memberId]).clamp(0, double.infinity);
        return double.parse(((mine / sum) * amt).toStringAsFixed(2));
      }
    }
    return double.parse((amt / splitIds.length.clamp(1, 999)).toStringAsFixed(2));
  }

  void _shareWhatsApp(Map<String, dynamic> g, FxProvider fx, String personalCurrency) {
    final tripCur = (g['currency'] ?? 'MYR').toString();
    final start = g['trip_start_date']?.toString() ?? '';
    final end = g['trip_end_date']?.toString() ?? '';
    final dateRange = end.isNotEmpty ? '$start -> $end' : start;
    final budget = AppFormat.toDouble(g['total_budget']);
    final transfers = (g['simplified_transfers'] as List? ?? []).cast<Map<String, dynamic>>();

    final lines = <String>[
      'Group Trip Summary — ${g['group_name']} ($dateRange)',
      if (budget > 0) 'Trip Budget: ${_formatTripMoney(budget, tripCur, fx, personalCurrency)}',
      'Total Group Spend: ${_formatTripMoney(g['total_group_spend'], tripCur, fx, personalCurrency)}',
      '',
      if (transfers.isNotEmpty) ...[
        'Simplified Transfers (Min-Cash-Flow):',
        ...transfers.asMap().entries.map(
              (e) =>
                  '${e.key + 1}. ${e.value['from_member_name']} -> ${e.value['to_member_name']}: ${_formatTripMoney(e.value['amount'], tripCur, fx, personalCurrency)}',
            ),
      ] else
        'All group balances are 100% settled!',
    ];
    final uri = Uri.parse('https://wa.me/?text=${Uri.encodeQueryComponent(lines.join('\n'))}');
    launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  void _openTripFormModal({Map<String, dynamic>? editing}) {
    final isEdit = editing != null;
    final today = AppFormat.todayIso();
    final nameCtrl = TextEditingController(text: editing?['group_name']?.toString() ?? '');
    final descCtrl = TextEditingController(text: editing?['description']?.toString() ?? '');
    final budgetCtrl = TextEditingController(
      text: AppFormat.toDouble(editing?['total_budget']) > 0
          ? AppFormat.toDouble(editing?['total_budget']).toString()
          : '',
    );
    final customMemberCtrl = TextEditingController();

    String currency = (editing?['currency'] ?? 'MYR').toString().toUpperCase();
    String startDate = editing?['trip_start_date']?.toString() ?? today;
    String endDate = editing?['trip_end_date']?.toString() ?? startDate;
    final selectedFriendIds = <String>{};
    final customMembers = <Map<String, dynamic>>[];
    Map<String, String> errors = {};
    bool saving = false;

    final allCurrencies = context.read<FxProvider>().currencies;
    if (!allCurrencies.contains(currency)) currency = 'MYR';

    showLedgerModal(
      context: context,
      title: isEdit ? 'Edit Trip Details & Budget' : 'Create New Trip / Shared Group',
      maxWidth: 640,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            final p = ctx.palette;

            void addCustomDraft() {
              final n = customMemberCtrl.text.trim();
              if (n.isEmpty) return;
              if (!customMembers.any((m) => m['member_name'].toString().toLowerCase() == n.toLowerCase())) {
                setModalState(() {
                  customMembers.add({'member_name': n, 'email': '', 'friend_id': null});
                });
              }
              customMemberCtrl.clear();
            }

            Future<void> handleSave() async {
              if (saving) return;
              final nextErr = <String, String>{};
              if (nameCtrl.text.trim().isEmpty) nextErr['group_name'] = 'Trip Name Is Required.';
              if (endDate.isNotEmpty && startDate.isNotEmpty && endDate.compareTo(startDate) < 0) {
                nextErr['trip_end_date'] = 'Return Date (To) Cannot Be Earlier Than Departure Date (From).';
              }
              setModalState(() => errors = nextErr);
              if (nextErr.isNotEmpty) return;

              setModalState(() => saving = true);
              try {
                final budgetVal = AppFormat.toDouble(budgetCtrl.text);
                if (isEdit) {
                  final res = await ApiClient.instance.put(
                    '/groups/${editing['id']}',
                    body: {
                      'group_name': nameCtrl.text.trim(),
                      'description': descCtrl.text.trim(),
                      'currency': currency,
                      'total_budget': budgetVal,
                      'trip_start_date': startDate,
                      'trip_end_date': endDate.isNotEmpty ? endDate : null,
                    },
                  );
                  if (ctx.mounted) Navigator.of(ctx).pop();
                  if (mounted) {
                    context.read<AlertProvider>().showSuccess('Trip Updated', res['message']?.toString() ?? 'Updated.');
                  }
                } else {
                  final friendMembers = _friends
                      .where((f) => selectedFriendIds.contains(f['id'].toString()))
                      .map((f) => {
                            'member_name': f['friend_name'],
                            'email': f['email'] ?? '',
                            'friend_id': f['id'],
                          })
                      .toList();
                  final pendingTyped = customMemberCtrl.text.trim().isNotEmpty
                      ? [
                          {'member_name': customMemberCtrl.text.trim(), 'email': '', 'friend_id': null}
                        ]
                      : <Map<String, dynamic>>[];
                  final members = [...friendMembers, ...customMembers, ...pendingTyped];

                  final res = await ApiClient.instance.post(
                    '/groups',
                    body: {
                      'group_name': nameCtrl.text.trim(),
                      'description': descCtrl.text.trim(),
                      'currency': currency,
                      'total_budget': budgetVal,
                      'trip_start_date': startDate,
                      'trip_end_date': endDate.isNotEmpty ? endDate : null,
                      'members': members,
                    },
                  );
                  final createdId = (res['group'] as Map?)?['id']?.toString();
                  if (ctx.mounted) Navigator.of(ctx).pop();
                  if (mounted) {
                    if (createdId != null) {
                      setState(() {
                        _selectedId = createdId;
                        _expandedGroupIds[createdId] = true;
                      });
                    }
                    context.read<AlertProvider>().showSuccess(
                          'Trip Group Created',
                          res['message']?.toString() ?? 'Trip created.',
                        );
                  }
                }
                if (mounted) {
                  await _loadGroups(false);
                  if (mounted) await context.read<AuthProvider>().refreshNotificationCount();
                }
              } catch (err) {
                if (mounted) {
                  context.read<AlertProvider>().showError(isEdit ? 'Update Failed' : 'Create Failed', err.toString());
                }
              } finally {
                if (ctx.mounted) setModalState(() => saving = false);
              }
            }

            return Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const LedgerFieldLabel('Trip / Group Name *'),
                TextField(
                  controller: nameCtrl,
                  onChanged: (_) => setModalState(() => errors.remove('group_name')),
                  style: AppTheme.body(color: p.ink, size: 13),
                  decoration: const InputDecoration(hintText: 'e.g. Tokyo Trip 2026, Penang Roadtrip'),
                ),
                LedgerFieldError(errors['group_name']),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('Total Trip Budget (MYR)'),
                          TextField(
                            controller: budgetCtrl,
                            keyboardType: const TextInputType.numberWithOptions(decimal: true),
                            style: AppTheme.mono(color: p.ink, size: 13),
                            decoration: const InputDecoration(hintText: 'e.g. 5000.00'),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('Destination Currency'),
                          LedgerDropdown<String>(
                            value: currency,
                            items: allCurrencies
                                .map((c) => DropdownMenuItem(value: c, child: Text(c)))
                                .toList(),
                            onChanged: (v) {
                              if (v != null) setModalState(() => currency = v);
                            },
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('Departure Date (From) *'),
                          LedgerDateField(
                            value: startDate,
                            onChanged: (v) => setModalState(() => startDate = v),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('Return Date (To) *'),
                          LedgerDateField(
                            value: endDate,
                            hasError: errors['trip_end_date'] != null,
                            onChanged: (v) => setModalState(() {
                              endDate = v;
                              errors.remove('trip_end_date');
                            }),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                LedgerFieldError(errors['trip_end_date']),
                const SizedBox(height: 12),
                const LedgerFieldLabel('Trip Notes / Itinerary (Optional)'),
                TextField(
                  controller: descCtrl,
                  style: AppTheme.body(color: p.ink, size: 12.5),
                  decoration: const InputDecoration(hintText: 'e.g. Flight MH088, Shinjuku hotel, JR Pass...'),
                ),
                if (!isEdit) ...[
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
                        Text(
                          'Select Companions From Friend Records (You are added automatically)',
                          style: AppTheme.body(color: p.ink, size: 12, weight: FontWeight.w700),
                        ),
                        const SizedBox(height: 8),
                        if (_friends.isEmpty)
                          Text(
                            'No friends in Friend Records yet — add custom companions below.',
                            style: AppTheme.body(color: p.inkMuted, size: 11.5),
                          )
                        else
                          Wrap(
                            spacing: 6,
                            runSpacing: 6,
                            children: _friends.map((f) {
                              final fid = f['id'].toString();
                              final active = selectedFriendIds.contains(fid);
                              return FilterChip(
                                selected: active,
                                label: Text(AppFormat.label(f['friend_name'])),
                                onSelected: (sel) => setModalState(() {
                                  if (sel) {
                                    selectedFriendIds.add(fid);
                                  } else {
                                    selectedFriendIds.remove(fid);
                                  }
                                }),
                              );
                            }).toList(),
                          ),
                        const SizedBox(height: 10),
                        Divider(height: 1, color: p.border),
                        const SizedBox(height: 10),
                        const LedgerFieldLabel('Add Custom Companion (Not In Friend Records)'),
                        Row(
                          children: [
                            Expanded(
                              child: TextField(
                                controller: customMemberCtrl,
                                onSubmitted: (_) => addCustomDraft(),
                                style: AppTheme.body(color: p.ink, size: 12.5),
                                decoration: const InputDecoration(hintText: 'Type a name and tap Add...'),
                              ),
                            ),
                            const SizedBox(width: 8),
                            LedgerButton(
                              label: 'Add',
                              icon: LucideIcons.plus,
                              variant: LedgerButtonVariant.secondary,
                              onPressed: addCustomDraft,
                            ),
                          ],
                        ),
                        if (customMembers.isNotEmpty) ...[
                          const SizedBox(height: 8),
                          Wrap(
                            spacing: 6,
                            runSpacing: 6,
                            children: customMembers.asMap().entries.map((entry) {
                              return Chip(
                                label: Text(entry.value['member_name'].toString()),
                                onDeleted: () => setModalState(() => customMembers.removeAt(entry.key)),
                              );
                            }).toList(),
                          ),
                        ],
                      ],
                    ),
                  ),
                ],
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
                      label: isEdit ? 'Save Trip Changes' : 'Create Trip Group',
                      loading: saving,
                      loadingText: 'Saving...',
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
      descCtrl.dispose();
      budgetCtrl.dispose();
      customMemberCtrl.dispose();
    });
  }

  Future<void> _handleAddMember(Map<String, dynamic> g) async {
    if (_addingMember) return;
    final gid = g['id'].toString();
    final pickedFid = _pickedFriendByGroup[gid] ?? '';
    final customCtrl = _newMemberCtrls[gid];
    final customText = customCtrl?.text.trim() ?? '';

    Map<String, dynamic>? payload;
    if (pickedFid.isNotEmpty) {
      final f = _friends.cast<Map<String, dynamic>?>().firstWhere(
            (x) => x?['id']?.toString() == pickedFid,
            orElse: () => null,
          );
      if (f != null) {
        payload = {
          'member_name': f['friend_name'],
          'email': f['email'] ?? '',
          'friend_id': f['id'],
        };
      }
    } else if (customText.isNotEmpty) {
      payload = {'member_name': customText, 'email': '', 'friend_id': null};
    }
    if (payload == null) return;

    setState(() {
      _selectedId = gid;
      _addingMember = true;
    });
    try {
      final res = await ApiClient.instance.post('/groups/$gid/members', body: payload);
      customCtrl?.clear();
      _pickedFriendByGroup[gid] = '';
      if (mounted) {
        context.read<AlertProvider>().showSuccess('Member Added', res['message']?.toString() ?? 'Member added.');
        await _loadGroups(false);
      }
    } catch (err) {
      if (mounted) context.read<AlertProvider>().showError('Add Member Failed', err.toString());
    } finally {
      if (mounted) setState(() => _addingMember = false);
    }
  }

  void _openEditMemberModal(Map<String, dynamic> g, String memberId, String currentName) {
    final ctrl = TextEditingController(text: currentName);
    String err = '';
    bool saving = false;

    showLedgerModal(
      context: context,
      title: 'Edit Group Member',
      maxWidth: 400,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            final p = ctx.palette;
            return Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const LedgerFieldLabel('Member Name *'),
                TextField(
                  controller: ctrl,
                  onChanged: (_) => setModalState(() => err = ''),
                  style: AppTheme.body(color: p.ink, size: 13),
                ),
                LedgerFieldError(err.isEmpty ? null : err),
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
                      label: 'Save',
                      loading: saving,
                      loadingText: 'Saving...',
                      onPressed: () async {
                        if (ctrl.text.trim().isEmpty) {
                          setModalState(() => err = 'Member Name Is Required.');
                          return;
                        }
                        setModalState(() => saving = true);
                        try {
                          final res = await ApiClient.instance.put(
                            '/groups/${g['id']}/members/$memberId',
                            body: {'member_name': ctrl.text.trim()},
                          );
                          if (ctx.mounted) Navigator.of(ctx).pop();
                          if (mounted) {
                            context.read<AlertProvider>().showSuccess('Member Updated', res['message']?.toString() ?? 'Updated.');
                            await _loadGroups(false);
                          }
                        } catch (e) {
                          if (mounted) context.read<AlertProvider>().showError('Update Failed', e.toString());
                        } finally {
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
    ).whenComplete(ctrl.dispose);
  }

  Future<void> _confirmDeleteMember(Map<String, dynamic> g, String memberId, String name) async {
    await showConfirmDeleteDialog(
      context: context,
      title: 'Delete Group Member',
      message:
          'Remove member "$name" from this group? (Members with existing shared expenses cannot be deleted until those expenses are removed.)',
      onConfirm: () async {
        final res = await ApiClient.instance.delete('/groups/${g['id']}/members/$memberId');
        if (mounted) {
          context.read<AlertProvider>().showSuccess('Member Deleted', res['message']?.toString() ?? 'Removed.');
          await _loadGroups(false);
        }
      },
    );
  }

  Future<void> _confirmDeleteGroup(Map<String, dynamic> g) async {
    await showConfirmDeleteDialog(
      context: context,
      title: 'Delete Trip Group',
      message: 'Delete "${g['group_name']}" and all its shared expenses?',
      onConfirm: () async {
        final res = await ApiClient.instance.delete('/groups/${g['id']}');
        if (mounted) {
          context.read<AlertProvider>().showSuccess('Group Deleted', res['message']?.toString() ?? 'Deleted.');
          await _loadGroups(false);
          if (mounted) await context.read<AuthProvider>().refreshNotificationCount();
        }
      },
    );
  }

  Future<void> _confirmDeleteExpense(Map<String, dynamic> g, Map<String, dynamic> ex) async {
    await showConfirmDeleteDialog(
      context: context,
      title: 'Delete Shared Expense',
      message: 'Delete shared trip expense "${ex['title']}"?',
      onConfirm: () async {
        await ApiClient.instance.delete('/groups/${g['id']}/expenses/${ex['id']}');
        if (mounted) {
          context.read<AlertProvider>().showSuccess('Expense Deleted', 'Trip balances updated.');
          await _loadGroups(false);
        }
      },
    );
  }

  Future<void> _settleTransfer(String groupId, Map<String, dynamic> tr) async {
    if (_settlingKey != null) return;
    final key = '${tr['from_member_id']}-${tr['to_member_id']}';
    setState(() => _settlingKey = key);
    try {
      final res = await ApiClient.instance.post(
        '/groups/$groupId/settlements',
        body: {
          'from_member_id': tr['from_member_id'],
          'to_member_id': tr['to_member_id'],
          'amount': tr['amount'],
          'notes': 'Settled simplified transfer (${tr['from_member_name']} -> ${tr['to_member_name']})',
        },
      );
      if (mounted) {
        context.read<AlertProvider>().showSuccess('Transfer Settled', res['message']?.toString() ?? 'Settled.');
        await _loadGroups(false);
      }
    } catch (err) {
      if (mounted) context.read<AlertProvider>().showError('Settlement Failed', err.toString());
    } finally {
      if (mounted) setState(() => _settlingKey = null);
    }
  }

  void _openTripExpenseModal(
    Map<String, dynamic> group, {
    Map<String, dynamic>? editing,
    Map<String, dynamic>? prefillFromVoice,
  }) {
    final members = (group['members'] as List? ?? []).cast<Map<String, dynamic>>();
    final firstMemberId = members.isNotEmpty ? members.first['id'].toString() : '';
    final today = AppFormat.todayIso();
    final isEdit = editing != null;
    final src = editing ?? prefillFromVoice;

    final titleCtrl = TextEditingController(
      text: editing != null
          ? (editing['title']?.toString() ?? '')
          : (prefillFromVoice != null ? AppFormat.label(prefillFromVoice['items_name']) : ''),
    );
    final amountCtrl = TextEditingController(
      text: src != null
          ? (AppFormat.toDouble(src['original_total_price']) > 0
              ? AppFormat.toDouble(src['original_total_price']).toString()
              : (AppFormat.toDouble(src['amount'] ?? src['total_price']) > 0
                  ? AppFormat.toDouble(src['amount'] ?? src['total_price']).toString()
                  : ''))
          : '',
    );
    final timeCtrl = TextEditingController(
      text: editing?['expense_time']?.toString() ?? prefillFromVoice?['time']?.toString() ?? '',
    );
    final taxRateCtrl = TextEditingController(
      text: AppFormat.toDouble(editing?['tax_rate']) > 0 ? AppFormat.toDouble(editing?['tax_rate']).toString() : '',
    );
    final extraValCtrl = TextEditingController(
      text: AppFormat.toDouble(editing?['extra_charge_value']) > 0
          ? AppFormat.toDouble(editing?['extra_charge_value']).toString()
          : '',
    );
    final notesCtrl = TextEditingController(text: src?['notes']?.toString() ?? '');

    String category = src?['category']?.toString() ?? 'travel';
    if (!_tripExpenseCategories.contains(category)) category = 'travel';
    String paymentMethod = src?['payment_method']?.toString() ?? _dbPaymentMethods.first;
    if (!_dbPaymentMethods.contains(paymentMethod)) paymentMethod = _dbPaymentMethods.first;
    String currency = (src?['currency'] ?? group['currency'] ?? 'MYR').toString().toUpperCase();
    String fromDate = editing?['expense_date']?.toString() ??
        prefillFromVoice?['date']?.toString() ??
        group['trip_start_date']?.toString() ??
        today;
    String toDate = editing?['expense_end_date']?.toString() ?? '';
    String taxReliefCat = src?['tax_relief_category']?.toString() ?? 'none';
    String extraChargeType = editing?['extra_charge_type'] == 'percent' ? 'percent' : 'fixed';
    String documentImage = editing?['document_image']?.toString() ?? '';
    String entrySource = editing?['entry_source']?.toString() ??
        (prefillFromVoice != null ? 'voice_whatsapp' : 'trip_group');

    String paidByMemberId = editing?['paid_by_member_id']?.toString() ?? firstMemberId;
    String splitMode = editing?['split_mode'] == 'custom' ? 'custom' : 'equal';
    List<String> splitMemberIds = editing != null && editing['split_member_ids'] is List
        ? (editing['split_member_ids'] as List).map((e) => e.toString()).toList()
        : (firstMemberId.isNotEmpty ? [firstMemberId] : []);

    final Map<String, TextEditingController> customSplitCtrls = {};
    if (editing?['custom_splits'] is Map) {
      (editing!['custom_splits'] as Map).forEach((k, v) {
        customSplitCtrls[k.toString()] = TextEditingController(text: v?.toString() ?? '');
      });
    }

    final List<Map<String, dynamic>> itemsLine = [];
    if (src?['items_line'] is List) {
      for (final raw in (src!['items_line'] as List)) {
        final it = raw as Map;
        itemsLine.add({
          'items_name': (it['items_name'] ?? it['item_name'] ?? '').toString(),
          'quantity': AppFormat.toInt(it['quantity'], 1).clamp(1, 9999),
          'unit_price': AppFormat.toDouble(it['unit_price'] ?? it['original_price']),
          'original_price': AppFormat.toDouble(it['original_price'] ?? it['unit_price']),
          'tax': AppFormat.toDouble(it['tax']),
          'total_price': AppFormat.toDouble(it['total_price']),
          'apply_tax': it['apply_tax'] != false,
          'apply_extra_charge': it['apply_extra_charge'] != false,
        });
      }
    }

    bool convertEnabled = (editing?['converted_currency'] ?? '').toString().isNotEmpty &&
        AppFormat.toDouble(editing?['converted_total_price']) > 0;
    String convertedCurrency = editing?['converted_currency']?.toString() ?? '';
    double convertedRate = AppFormat.toDouble(editing?['converted_exchange_rate']);
    double convertedTotal = AppFormat.toDouble(editing?['converted_total_price']);

    Map<String, String> errors = {};
    bool saving = false;
    final allCurrencies = context.read<FxProvider>().currencies;
    if (!allCurrencies.contains(currency)) currency = 'MYR';
    final personalCurrency = (context.read<AuthProvider>().user?.currency ?? 'MYR').toUpperCase();

    showLedgerModal(
      context: context,
      title: isEdit ? 'Edit Shared Trip Expense' : 'Add Shared Trip Expense',
      fullScreen: true,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            final p = ctx.palette;

            final validLines =
                itemsLine.where((it) => (it['items_name'] ?? '').toString().trim().isNotEmpty).toList();
            final subtotal = validLines.isNotEmpty
                ? double.parse(validLines
                    .fold<double>(
                      0,
                      (s, it) =>
                          s +
                          AppFormat.toInt(it['quantity'], 1).clamp(1, 9999) *
                              AppFormat.toDouble(it['original_price']).clamp(0, double.infinity),
                    )
                    .toStringAsFixed(2))
                : AppFormat.toDouble(amountCtrl.text).clamp(0.0, double.infinity);

            final taxableSub = validLines.isNotEmpty
                ? validLines
                    .where((it) => it['apply_tax'] != false)
                    .fold<double>(
                      0,
                      (s, it) =>
                          s +
                          AppFormat.toInt(it['quantity'], 1).clamp(1, 9999) *
                              AppFormat.toDouble(it['original_price']).clamp(0, double.infinity),
                    )
                : subtotal;

            final extraSub = validLines.isNotEmpty
                ? validLines
                    .where((it) => it['apply_extra_charge'] != false)
                    .fold<double>(
                      0,
                      (s, it) =>
                          s +
                          AppFormat.toInt(it['quantity'], 1).clamp(1, 9999) *
                              AppFormat.toDouble(it['original_price']).clamp(0, double.infinity),
                    )
                : subtotal;

            final hasAnyExtra =
                validLines.isEmpty || validLines.any((it) => it['apply_extra_charge'] != false);
            final extraVal = AppFormat.toDouble(extraValCtrl.text).clamp(0.0, double.infinity);
            final computedExtra = !hasAnyExtra
                ? 0.0
                : extraChargeType == 'percent'
                    ? double.parse(((extraSub * extraVal) / 100).toStringAsFixed(2))
                    : double.parse(extraVal.toStringAsFixed(2));

            final taxRateNum = AppFormat.toDouble(taxRateCtrl.text).clamp(0.0, double.infinity);
            final lineTaxSum = double.parse(validLines
                .where((it) => it['apply_tax'] != false)
                .fold<double>(0, (s, it) => s + AppFormat.toDouble(it['tax']).clamp(0, double.infinity))
                .toStringAsFixed(2));
            final computedTax = validLines.isNotEmpty
                ? (lineTaxSum > 0
                    ? lineTaxSum
                    : (taxRateNum > 0 ? double.parse(((taxableSub * taxRateNum) / 100).toStringAsFixed(2)) : 0.0))
                : (taxRateNum > 0 ? double.parse(((subtotal * taxRateNum) / 100).toStringAsFixed(2)) : 0.0);

            final grandTotal = double.parse((subtotal + computedExtra + computedTax).toStringAsFixed(2));

            void recalcLineAt(int idx, {bool manualTax = false}) {
              final it = itemsLine[idx];
              final qty = AppFormat.toInt(it['quantity'], 1).clamp(1, 9999);
              final unit = AppFormat.toDouble(it['original_price']).clamp(0.0, double.infinity);
              final sub = qty * unit;
              final applyTax = it['apply_tax'] != false;
              final tax = !applyTax
                  ? 0.0
                  : manualTax
                      ? AppFormat.toDouble(it['tax']).clamp(0.0, double.infinity)
                      : (taxRateNum > 0
                          ? double.parse(((sub * taxRateNum) / 100).toStringAsFixed(2))
                          : AppFormat.toDouble(it['tax']).clamp(0.0, double.infinity));
              it['tax'] = tax;
              it['total_price'] = double.parse((sub + tax).toStringAsFixed(2));
            }

            Future<void> pickReceiptImage(ImageSource source) async {
              final picker = ImagePicker();
              final xf = await picker.pickImage(source: source);
              if (xf == null) return;
              final bytes = await xf.readAsBytes();
              final dataUrl = await AppImageUtils.bytesToCompressedDataUrl(bytes);
              if (ctx.mounted && dataUrl.isNotEmpty) {
                setModalState(() => documentImage = dataUrl);
              }
            }

            Future<void> handleSave() async {
              if (saving) return;
              final nextErr = <String, String>{};
              if (titleCtrl.text.trim().isEmpty) {
                nextErr['title'] = 'Please enter a title for this trip expense.';
              }
              if (grandTotal <= 0) {
                nextErr['amount'] = 'Please enter an amount greater than 0 (or add line items).';
              }
              if (paidByMemberId.isEmpty) {
                nextErr['paid_by'] = 'Please select who paid for this expense.';
              }
              if (splitMemberIds.isEmpty) {
                nextErr['split'] = 'Please select at least one member to split this expense.';
              }
              if (toDate.isNotEmpty && fromDate.isNotEmpty && toDate.compareTo(fromDate) < 0) {
                nextErr['to_date'] = 'The end date (To) cannot be earlier than the start date (From).';
              }

              final customSplitsNum = <String, double>{};
              if (splitMode == 'custom' && grandTotal > 0 && splitMemberIds.isNotEmpty) {
                double customSum = 0;
                for (final mid in splitMemberIds) {
                  final val = AppFormat.toDouble(customSplitCtrls[mid]?.text).clamp(0.0, double.infinity);
                  customSplitsNum[mid] = double.parse(val.toStringAsFixed(2));
                  customSum += val;
                }
                customSum = double.parse(customSum.toStringAsFixed(2));
                final diff = double.parse((customSum - grandTotal).toStringAsFixed(2));
                if (diff > 0.01) {
                  nextErr['split'] =
                      'Your custom split total (${AppFormat.currency(customSum, currency)}) exceeds the expense total (${AppFormat.currency(grandTotal, currency)}) by ${AppFormat.currency(diff, currency)}. Please reduce the split amounts so they match exactly.';
                } else if (diff < -0.01) {
                  nextErr['split'] =
                      'Your custom split total (${AppFormat.currency(customSum, currency)}) is less than the expense total (${AppFormat.currency(grandTotal, currency)}) by ${AppFormat.currency(diff.abs(), currency)}. Please assign the remaining amount so they match exactly.';
                }
              }

              setModalState(() => errors = nextErr);
              if (nextErr.isNotEmpty) {
                if (mounted) {
                  context.read<AlertProvider>().showError('Please Check Trip Expense', nextErr.values.first);
                }
                return;
              }

              setModalState(() => saving = true);
              try {
                final payload = {
                  'title': titleCtrl.text.trim(),
                  'category': category,
                  'payment_method': paymentMethod,
                  'amount': grandTotal,
                  'original_total_price': subtotal,
                  'tax_rate': taxRateNum,
                  'total_tax': computedTax,
                  'extra_charge_type': extraChargeType,
                  'extra_charge_value': extraVal,
                  'extra_charge_amount': computedExtra,
                  'currency': currency,
                  'expense_date': fromDate,
                  'expense_end_date': toDate.isNotEmpty ? toDate : null,
                  'expense_time': timeCtrl.text.trim(),
                  'tax_relief_category': taxReliefCat,
                  'document_image': documentImage,
                  'entry_source': entrySource,
                  'items_line': validLines
                      .map((it) => {
                            'items_name': it['items_name'].toString().trim().toLowerCase(),
                            'quantity': AppFormat.toInt(it['quantity'], 1).clamp(1, 9999),
                            'unit_price': AppFormat.toDouble(it['original_price']),
                            'original_price': AppFormat.toDouble(it['original_price']),
                            'tax': it['apply_tax'] == false ? 0 : AppFormat.toDouble(it['tax']),
                            'total_price': AppFormat.toDouble(it['total_price']),
                            'apply_tax': it['apply_tax'] != false,
                            'apply_extra_charge': it['apply_extra_charge'] != false,
                          })
                      .toList(),
                  'paid_by_member_id': paidByMemberId,
                  'split_mode': splitMode,
                  'custom_splits': customSplitsNum,
                  'split_member_ids': splitMemberIds,
                  'converted_currency': convertEnabled ? convertedCurrency : '',
                  'converted_exchange_rate': convertEnabled ? convertedRate : 0,
                  'converted_total_price': convertEnabled ? convertedTotal : 0,
                  'notes': notesCtrl.text.trim(),
                };

                final res = isEdit
                    ? await ApiClient.instance.put('/groups/${group['id']}/expenses/${editing['id']}', body: payload)
                    : await ApiClient.instance.post('/groups/${group['id']}/expenses', body: payload);

                if (ctx.mounted) Navigator.of(ctx).pop();
                if (mounted) {
                  context.read<AlertProvider>().showSuccess(
                        isEdit ? 'Trip Expense Updated' : 'Shared Expense Logged',
                        '${res['message'] ?? 'Saved'} (Synced to Expense Tracker)',
                      );
                  await _loadGroups(false);
                  if (mounted) await context.read<AuthProvider>().refreshNotificationCount();
                }
              } catch (err) {
                if (mounted) {
                  context.read<AlertProvider>().showError(
                        isEdit ? 'Update Expense Failed' : 'Add Expense Failed',
                        err.toString(),
                      );
                }
              } finally {
                if (ctx.mounted) setModalState(() => saving = false);
              }
            }

            final customAllocated = splitMemberIds.fold<double>(
              0,
              (s, id) => s + AppFormat.toDouble(customSplitCtrls[id]?.text).clamp(0.0, double.infinity),
            );
            final customDiff = double.parse((grandTotal - customAllocated).toStringAsFixed(2));
            final docBytes = AppImageUtils.decodeDataUrl(documentImage);

            return Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const LedgerFieldLabel('Expense Title *'),
                TextField(
                  controller: titleCtrl,
                  onChanged: (_) => setModalState(() => errors.remove('title')),
                  style: AppTheme.body(color: p.ink, size: 13),
                  decoration: const InputDecoration(
                    hintText: 'e.g. Shinjuku Hotel (3 Nights), Sushi Dinner, Car Rental',
                  ),
                ),
                LedgerFieldError(errors['title']),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('Category'),
                          LedgerDropdown<String>(
                            value: category,
                            items: _tripExpenseCategories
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
                          const LedgerFieldLabel('Currency (Live FX)'),
                          LedgerDropdown<String>(
                            value: currency,
                            items: allCurrencies.map((c) => DropdownMenuItem(value: c, child: Text(c))).toList(),
                            onChanged: (v) {
                              if (v != null) setModalState(() => currency = v);
                            },
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('From Date *'),
                          LedgerDateField(
                            value: fromDate,
                            onChanged: (v) => setModalState(() => fromDate = v),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('To Date (Optional)'),
                          LedgerDateField(
                            value: toDate,
                            hasError: errors['to_date'] != null,
                            onChanged: (v) => setModalState(() {
                              toDate = v;
                              errors.remove('to_date');
                            }),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                LedgerFieldError(errors['to_date']),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('Paid By *'),
                          LedgerDropdown<String>(
                            value: paidByMemberId,
                            items: members
                                .map((m) => DropdownMenuItem(
                                      value: m['id'].toString(),
                                      child: Text(m['member_name'].toString(), overflow: TextOverflow.ellipsis),
                                    ))
                                .toList(),
                            onChanged: (v) {
                              if (v != null) setModalState(() => paidByMemberId = v);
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
                          const LedgerFieldLabel('Split Method'),
                          LedgerDropdown<String>(
                            value: splitMode,
                            items: const [
                              DropdownMenuItem(value: 'equal', child: Text('Equal Split')),
                              DropdownMenuItem(value: 'custom', child: Text('Custom Amount')),
                            ],
                            onChanged: (v) {
                              if (v != null) setModalState(() => splitMode = v);
                            },
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Expanded(child: LedgerFieldLabel('Split Between *')),
                    Wrap(
                      spacing: 6,
                      children: [
                        TextButton(
                          onPressed: () => setModalState(
                            () => splitMemberIds = members.map((m) => m['id'].toString()).toList(),
                          ),
                          child: const Text('Select All', style: TextStyle(fontSize: 11.5)),
                        ),
                        TextButton(
                          onPressed: () => setModalState(
                            () => splitMemberIds = paidByMemberId.isNotEmpty ? [paidByMemberId] : [],
                          ),
                          child: const Text('Payer Only', style: TextStyle(fontSize: 11.5)),
                        ),
                      ],
                    ),
                  ],
                ),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: members.map((m) {
                    final mid = m['id'].toString();
                    final checked = splitMemberIds.contains(mid);
                    return FilterChip(
                      selected: checked,
                      label: Text(m['member_name'].toString()),
                      onSelected: (sel) => setModalState(() {
                        if (sel) {
                          if (!splitMemberIds.contains(mid)) splitMemberIds.add(mid);
                        } else {
                          splitMemberIds.remove(mid);
                        }
                        errors.remove('split');
                      }),
                    );
                  }).toList(),
                ),
                LedgerFieldError(errors['split']),
                if (splitMode == 'custom' && splitMemberIds.isNotEmpty) ...[
                  const SizedBox(height: 10),
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: p.indigoBg,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: p.indigoBorder),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(
                              'Each Member\'s Share ($currency)',
                              style: AppTheme.body(color: p.indigo, size: 11.5, weight: FontWeight.w700),
                            ),
                            Text(
                              '${customAllocated.toStringAsFixed(2)} / ${grandTotal.toStringAsFixed(2)} ${customDiff.abs() <= 0.01 ? '✓' : '(Rem: ${customDiff.toStringAsFixed(2)})'}',
                              style: AppTheme.mono(
                                color: customDiff.abs() <= 0.01 ? p.emerald : p.amber,
                                size: 11,
                                weight: FontWeight.w700,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        ...members.where((m) => splitMemberIds.contains(m['id'].toString())).map((m) {
                          final mid = m['id'].toString();
                          final ctrl = customSplitCtrls.putIfAbsent(mid, () => TextEditingController());
                          return Padding(
                            padding: const EdgeInsets.only(bottom: 7),
                            child: Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    m['member_name'].toString(),
                                    style: AppTheme.body(color: p.ink, size: 12, weight: FontWeight.w600),
                                  ),
                                ),
                                SizedBox(
                                  width: 105,
                                  child: TextField(
                                    controller: ctrl,
                                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                    textAlign: TextAlign.right,
                                    onChanged: (_) => setModalState(() => errors.remove('split')),
                                    style: AppTheme.mono(color: p.ink, size: 12),
                                    decoration: const InputDecoration(hintText: '0.00'),
                                  ),
                                ),
                                if (customDiff > 0.01) ...[
                                  const SizedBox(width: 6),
                                  InkWell(
                                    onTap: () {
                                      final cur = AppFormat.toDouble(ctrl.text).clamp(0.0, double.infinity);
                                      ctrl.text = (cur + customDiff).toStringAsFixed(2);
                                      setModalState(() => errors.remove('split'));
                                    },
                                    child: Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 6),
                                      decoration: BoxDecoration(
                                        color: p.indigo.withValues(alpha: 0.14),
                                        borderRadius: BorderRadius.circular(8),
                                      ),
                                      child: Text(
                                        '+Rest',
                                        style: AppTheme.body(color: p.indigo, size: 10.5, weight: FontWeight.w700),
                                      ),
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          );
                        }),
                      ],
                    ),
                  ),
                ],
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('Payment Method'),
                          LedgerDropdown<String>(
                            value: paymentMethod,
                            items: _dbPaymentMethods
                                .map((pm) => DropdownMenuItem(value: pm, child: Text(AppFormat.label(pm))))
                                .toList(),
                            onChanged: (v) {
                              if (v != null) setModalState(() => paymentMethod = v);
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
                          const LedgerFieldLabel('Time (Optional)'),
                          TextField(
                            controller: timeCtrl,
                            style: AppTheme.mono(color: p.ink, size: 12.5),
                            decoration: const InputDecoration(hintText: 'HH:MM:SS'),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                const LedgerFieldLabel('LHDN Tax Relief Tag'),
                LedgerDropdown<String>(
                  value: taxReliefCat,
                  items: _dbLhdnTags.isNotEmpty
                      ? _dbLhdnTags
                          .map((tag) => DropdownMenuItem(
                                value: tag['tag_key'].toString(),
                                child: Text(
                                  AppFormat.toDouble(tag['annual_cap_myr']) > 0
                                      ? '${tag['label']} (Cap RM ${AppFormat.toDouble(tag['annual_cap_myr']).toStringAsFixed(0)})'
                                      : tag['label'].toString(),
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ))
                          .toList()
                      : const [DropdownMenuItem(value: 'none', child: Text('None (Non-Deductible)'))],
                  onChanged: (v) {
                    if (v != null) setModalState(() => taxReliefCat = v);
                  },
                ),
                const SizedBox(height: 14),

                // Items Line Section (Distinct Indigo Container + Per-Item Tax & Extra Charge toggles)
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: p.indigoBg,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: p.indigoBorder),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Text(
                              'Items Line (Optional — Synced With Expense Tracker)',
                              style: AppTheme.body(color: p.ink, size: 12, weight: FontWeight.w700),
                            ),
                          ),
                          LedgerButton(
                            label: 'Add Line Item',
                            icon: LucideIcons.plus,
                            variant: LedgerButtonVariant.secondary,
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                            fontSize: 11,
                            onPressed: () {
                              setModalState(() {
                                itemsLine.add({
                                  'items_name': '',
                                  'quantity': 1,
                                  'unit_price': 0.0,
                                  'original_price': 0.0,
                                  'tax': 0.0,
                                  'total_price': 0.0,
                                  'apply_tax': true,
                                  'apply_extra_charge': true,
                                });
                              });
                            },
                          ),
                        ],
                      ),
                      if (itemsLine.isNotEmpty) const SizedBox(height: 10),
                      ...itemsLine.asMap().entries.map((entry) {
                        final idx = entry.key;
                        final it = entry.value;
                        final applyTax = it['apply_tax'] != false;
                        final applyExtra = it['apply_extra_charge'] != false;
                        return Container(
                          margin: const EdgeInsets.only(bottom: 8),
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: p.surface,
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: p.indigoBorder),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              Row(
                                children: [
                                  Expanded(
                                    child: TextFormField(
                                      initialValue: it['items_name'].toString(),
                                      onChanged: (v) => setModalState(() => it['items_name'] = v),
                                      style: AppTheme.body(color: p.ink, size: 12),
                                      decoration: const InputDecoration(
                                        labelText: 'Item Name',
                                        hintText: 'e.g. Ramen',
                                      ),
                                    ),
                                  ),
                                  const SizedBox(width: 6),
                                  IconButton(
                                    icon: Icon(LucideIcons.trash2, size: 16, color: p.redSolid),
                                    onPressed: () => setModalState(() => itemsLine.removeAt(idx)),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 8),
                              Row(
                                children: [
                                  Expanded(
                                    child: TextFormField(
                                      initialValue: it['quantity'].toString(),
                                      keyboardType: TextInputType.number,
                                      onChanged: (v) => setModalState(() {
                                        it['quantity'] = AppFormat.toInt(v, 1).clamp(1, 9999);
                                        recalcLineAt(idx);
                                      }),
                                      style: AppTheme.mono(color: p.ink, size: 12),
                                      decoration: const InputDecoration(labelText: 'Qty'),
                                    ),
                                  ),
                                  const SizedBox(width: 6),
                                  Expanded(
                                    child: TextFormField(
                                      initialValue: AppFormat.toDouble(it['original_price']) > 0
                                          ? AppFormat.toDouble(it['original_price']).toString()
                                          : '',
                                      keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                      onChanged: (v) => setModalState(() {
                                        final val = AppFormat.toDouble(v);
                                        it['unit_price'] = val;
                                        it['original_price'] = val;
                                        recalcLineAt(idx);
                                      }),
                                      style: AppTheme.mono(color: p.ink, size: 12),
                                      decoration: const InputDecoration(labelText: 'Unit Price'),
                                    ),
                                  ),
                                  const SizedBox(width: 6),
                                  Expanded(
                                    child: TextFormField(
                                      key: ValueKey('tax_${idx}_${applyTax}_${it['tax']}'),
                                      initialValue: applyTax ? AppFormat.toDouble(it['tax']).toStringAsFixed(2) : '0',
                                      enabled: applyTax,
                                      keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                      onChanged: (v) => setModalState(() {
                                        it['tax'] = AppFormat.toDouble(v);
                                        recalcLineAt(idx, manualTax: true);
                                      }),
                                      style: AppTheme.mono(color: p.ink, size: 12),
                                      decoration: const InputDecoration(labelText: 'Tax'),
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 8),
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  Wrap(
                                    spacing: 6,
                                    children: [
                                      InkWell(
                                        onTap: () => setModalState(() {
                                          it['apply_tax'] = !applyTax;
                                          recalcLineAt(idx);
                                        }),
                                        child: LedgerBadge(
                                          text: 'Tax ${applyTax ? 'ON' : 'OFF'}',
                                          bg: applyTax ? p.emeraldBg : p.surfaceSubtle,
                                          fg: applyTax ? p.emerald : p.inkMuted,
                                          border: applyTax ? p.emeraldBorder : p.border,
                                        ),
                                      ),
                                      InkWell(
                                        onTap: () => setModalState(() => it['apply_extra_charge'] = !applyExtra),
                                        child: LedgerBadge(
                                          text: 'Extra ${applyExtra ? 'ON' : 'OFF'}',
                                          bg: applyExtra ? p.indigoBg : p.surfaceSubtle,
                                          fg: applyExtra ? p.indigo : p.inkMuted,
                                          border: applyExtra ? p.indigoBorder : p.border,
                                        ),
                                      ),
                                    ],
                                  ),
                                  Text(
                                    'Total: ${AppFormat.toDouble(it['total_price']).toStringAsFixed(2)}',
                                    style: AppTheme.mono(color: p.ink, size: 12, weight: FontWeight.w700),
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

                // Unified Totals Box: Subtotal + Extra Charge + Tax (%) + Total
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: p.surfaceSubtle,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: p.border),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      LedgerFieldLabel(
                        'Subtotal ($currency) ${validLines.isEmpty ? '*' : '(From Items)'}',
                      ),
                      if (validLines.isEmpty)
                        TextField(
                          controller: amountCtrl,
                          keyboardType: const TextInputType.numberWithOptions(decimal: true),
                          onChanged: (_) => setModalState(() => errors.remove('amount')),
                          style: AppTheme.mono(color: p.ink, size: 13),
                          decoration: const InputDecoration(hintText: '0.00'),
                        )
                      else
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 10),
                          decoration: BoxDecoration(
                            color: p.surface,
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: p.border),
                          ),
                          child: Text(
                            AppFormat.currency(subtotal, currency),
                            style: AppTheme.mono(color: p.ink, size: 13, weight: FontWeight.w700),
                          ),
                        ),
                      LedgerFieldError(errors['amount']),
                      const SizedBox(height: 10),
                      Row(
                        children: [
                          Expanded(
                            flex: 3,
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const LedgerFieldLabel('Extra Charge'),
                                Row(
                                  children: [
                                    SizedBox(
                                      width: 78,
                                      child: LedgerDropdown<String>(
                                        value: extraChargeType,
                                        items: [
                                          DropdownMenuItem(value: 'fixed', child: Text(currency)),
                                          const DropdownMenuItem(value: 'percent', child: Text('%')),
                                        ],
                                        onChanged: (v) {
                                          if (v != null) setModalState(() => extraChargeType = v);
                                        },
                                      ),
                                    ),
                                    const SizedBox(width: 6),
                                    Expanded(
                                      child: TextField(
                                        controller: extraValCtrl,
                                        keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                        onChanged: (_) => setModalState(() {}),
                                        style: AppTheme.mono(color: p.ink, size: 12.5),
                                        decoration: const InputDecoration(hintText: '0'),
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            flex: 2,
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const LedgerFieldLabel('Tax (%)'),
                                TextField(
                                  controller: taxRateCtrl,
                                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                  onChanged: (_) => setModalState(() {
                                    for (var i = 0; i < itemsLine.length; i++) {
                                      recalcLineAt(i);
                                    }
                                  }),
                                  style: AppTheme.mono(color: p.ink, size: 12.5),
                                  decoration: const InputDecoration(hintText: '0'),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 10),
                      Divider(height: 1, color: p.border),
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 12,
                        runSpacing: 4,
                        alignment: WrapAlignment.spaceBetween,
                        children: [
                          Text(
                            'Extra: ${AppFormat.currency(computedExtra, currency)} · Tax: ${AppFormat.currency(computedTax, currency)}',
                            style: AppTheme.mono(color: p.inkMuted, size: 11),
                          ),
                          Text(
                            'Total: ${AppFormat.currency(grandTotal, currency)}',
                            style: AppTheme.mono(color: p.ink, size: 14, weight: FontWeight.w800),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),

                // Global Auto-Converting Currency Converter
                CurrencyConverterBox(
                  sourceCurrency: currency,
                  amount: grandTotal,
                  enabled: convertEnabled,
                  targetCurrency: convertedCurrency,
                  defaultTargetCurrency: (group['currency'] ?? personalCurrency).toString(),
                  onChanged: (next) {
                    setModalState(() {
                      convertEnabled = next.enabled;
                      convertedCurrency = next.targetCurrency;
                      convertedRate = next.rate;
                      convertedTotal = next.convertedAmount;
                    });
                  },
                ),
                const SizedBox(height: 12),

                // Document Image Upload / Preview
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const LedgerFieldLabel('Document Image (Optional)'),
                    Wrap(
                      spacing: 6,
                      children: [
                        LedgerButton(
                          label: 'Gallery',
                          icon: LucideIcons.upload,
                          variant: LedgerButtonVariant.secondary,
                          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 6),
                          fontSize: 11,
                          onPressed: () => pickReceiptImage(ImageSource.gallery),
                        ),
                        LedgerButton(
                          label: 'Camera',
                          icon: LucideIcons.camera,
                          variant: LedgerButtonVariant.secondary,
                          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 6),
                          fontSize: 11,
                          onPressed: () => pickReceiptImage(ImageSource.camera),
                        ),
                      ],
                    ),
                  ],
                ),
                if (docBytes != null) ...[
                  const SizedBox(height: 8),
                  Container(
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: p.surfaceSubtle,
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: p.border),
                    ),
                    child: Column(
                      children: [
                        Image.memory(docBytes, height: 150, fit: BoxFit.contain),
                        const SizedBox(height: 6),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.end,
                          children: [
                            LedgerButton(
                              label: 'View',
                              icon: LucideIcons.eye,
                              variant: LedgerButtonVariant.secondary,
                              padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                              fontSize: 11,
                              onPressed: () => showDocumentImageLightbox(
                                context: context,
                                src: documentImage,
                                title: 'Trip Receipt · ${titleCtrl.text.isNotEmpty ? titleCtrl.text : 'Expense'}',
                                fileName: 'trip-expense-$fromDate',
                              ),
                            ),
                            const SizedBox(width: 6),
                            LedgerButton(
                              label: 'Download',
                              icon: LucideIcons.download,
                              variant: LedgerButtonVariant.secondary,
                              padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                              fontSize: 11,
                              onPressed: () => AppImageUtils.downloadOrShareDataUrl(
                                documentImage,
                                baseName: 'trip-expense-$fromDate',
                              ),
                            ),
                            const SizedBox(width: 6),
                            LedgerButton(
                              label: 'Remove',
                              variant: LedgerButtonVariant.danger,
                              padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                              fontSize: 11,
                              onPressed: () => setModalState(() => documentImage = ''),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ],
                const SizedBox(height: 12),

                const LedgerFieldLabel('Notes'),
                TextField(
                  controller: notesCtrl,
                  maxLines: 3,
                  style: AppTheme.body(color: p.ink, size: 12.5, height: 1.45),
                  decoration: const InputDecoration(hintText: 'Optional receipt or booking details...'),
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
                      label: isEdit ? 'Update Trip Expense' : 'Save & Simplify Debts',
                      loading: saving,
                      loadingText: isEdit ? 'Updating...' : 'Calculating...',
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
      titleCtrl.dispose();
      amountCtrl.dispose();
      timeCtrl.dispose();
      taxRateCtrl.dispose();
      extraValCtrl.dispose();
      notesCtrl.dispose();
      for (final c in customSplitCtrls.values) {
        c.dispose();
      }
    });
  }

  void _openViewExpenseModal(Map<String, dynamic> group, Map<String, dynamic> initialExpense) {
    Map<String, dynamic> currentGroup = group;
    Map<String, dynamic> ex = initialExpense;
    String? markingKey;

    showLedgerModal(
      context: context,
      title: 'Shared Expense Details',
      maxWidth: 560,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            final p = ctx.palette;
            final fx = ctx.watch<FxProvider>();
            final currentUserId = ctx.read<AuthProvider>().user?.id;
            final personalCur = (ctx.read<AuthProvider>().user?.currency ?? 'MYR').toUpperCase();
            final tripCur = (currentGroup['currency'] ?? 'MYR').toString();
            final allMembers = (currentGroup['members'] as List? ?? []).cast<Map<String, dynamic>>();

            final rawStatuses = ex['member_payment_statuses'];
            final List<Map<String, dynamic>> memberStatuses = rawStatuses is List && rawStatuses.isNotEmpty
                ? rawStatuses.cast<Map<String, dynamic>>()
                : allMembers
                    .where((m) => (ex['split_member_ids'] as List? ?? []).contains(m['id']))
                    .map((m) => {
                          'member_id': m['id'],
                          'member_name': m['member_name'],
                          'share_amount_myr': _getMemberShareMyr(ex, m['id'].toString(), allMembers),
                          'is_payer': m['id'] == ex['paid_by_member_id'],
                          'status': m['id'] == ex['paid_by_member_id'] ? 'paid' : 'pending',
                        })
                    .toList();

            final isComplete =
                ex['expense_status'] == 'complete' || memberStatuses.every((s) => s['status'] == 'paid');
            final isPayerOwner =
                ex['paid_by_user_id'] != null && ex['paid_by_user_id'].toString() == currentUserId;
            final docImg = ex['document_image']?.toString() ?? '';
            final docBytes = AppImageUtils.decodeDataUrl(docImg);

            Future<void> markMemberPaid(String memberId) async {
              final key = '${ex['id']}:$memberId';
              if (markingKey != null) return;
              setModalState(() => markingKey = key);
              try {
                final res = await ApiClient.instance.post(
                  '/groups/${currentGroup['id']}/expenses/${ex['id']}/mark-paid',
                  body: {'member_id': memberId},
                );
                if (mounted) {
                  context.read<AlertProvider>().showSuccess(
                        'Marked As Paid',
                        res['message']?.toString() ?? 'Updated.',
                      );
                  await _loadGroups(false);
                }
                if (res['group'] is Map && ctx.mounted) {
                  final nextGroup = (res['group'] as Map).cast<String, dynamic>();
                  final nextEx = (nextGroup['expenses'] as List? ?? [])
                      .cast<Map<String, dynamic>>()
                      .firstWhere((e) => e['id'] == ex['id'], orElse: () => ex);
                  setModalState(() {
                    currentGroup = nextGroup;
                    ex = nextEx;
                  });
                }
              } catch (err) {
                if (mounted) context.read<AlertProvider>().showError('Mark Paid Failed', err.toString());
              } finally {
                if (ctx.mounted) setModalState(() => markingKey = null);
              }
            }

            return Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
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
                          Expanded(
                            child: Text(
                              ex['title']?.toString() ?? '',
                              style: AppTheme.display(color: p.ink, size: 15, weight: FontWeight.w700),
                            ),
                          ),
                          const SizedBox(width: 8),
                          LedgerBadge(
                            text: isComplete ? 'Complete' : 'Pending',
                            bg: isComplete ? p.emeraldBg : p.amberBg,
                            fg: isComplete ? p.emerald : p.amber,
                            border: isComplete ? p.emeraldBorder : p.amberBorder,
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 14,
                        runSpacing: 6,
                        children: [
                          Text(
                            'Category: ${AppFormat.label(ex['category'] ?? 'travel')}',
                            style: AppTheme.body(color: p.inkSecondary, size: 12),
                          ),
                          Text(
                            'Paid By: ${ex['paid_by_name'] ?? '-'}',
                            style: AppTheme.body(color: p.inkSecondary, size: 12, weight: FontWeight.w600),
                          ),
                          Text(
                            'Date: ${AppFormat.date(ex['expense_date'])}${(ex['expense_end_date'] ?? '').toString().isNotEmpty && ex['expense_end_date'] != ex['expense_date'] ? ' → ${AppFormat.date(ex['expense_end_date'])}' : ''}',
                            style: AppTheme.mono(color: p.inkMuted, size: 11.5),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Text(
                        'Original Total: ${AppFormat.currency(ex['amount'], (ex['currency'] ?? 'MYR').toString())}',
                        style: AppTheme.mono(color: p.ink, size: 13, weight: FontWeight.w700),
                      ),
                      if ((ex['converted_currency'] ?? '').toString().isNotEmpty &&
                          AppFormat.toDouble(ex['converted_total_price']) > 0) ...[
                        const SizedBox(height: 6),
                        Container(
                          padding: const EdgeInsets.all(9),
                          decoration: BoxDecoration(
                            color: p.skyBg,
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: p.skyBorder),
                          ),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                'Converted (${ex['converted_currency']})',
                                style: AppTheme.body(color: p.sky, size: 11.5, weight: FontWeight.w700),
                              ),
                              Text(
                                AppFormat.currency(
                                  ex['converted_total_price'], ex['converted_currency'].toString(),
                                ),
                                style: AppTheme.mono(color: p.sky, size: 13, weight: FontWeight.w800),
                              ),
                            ],
                          ),
                        ),
                      ],
                      const SizedBox(height: 6),
                      Text(
                        'Settlement Amount: ${_formatTripMoney(ex['base_amount_myr'], tripCur, fx, personalCur)}',
                        style: AppTheme.mono(color: p.indigo, size: 12.5, weight: FontWeight.w700),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
                Text(
                  'Per-Member Share & Payment Status (${ex['split_mode'] == 'custom' ? 'Custom Amount' : 'Equal Split'})',
                  style: AppTheme.display(color: p.ink, size: 13, weight: FontWeight.w700),
                ),
                const SizedBox(height: 8),
                Container(
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: p.border),
                  ),
                  child: Column(
                    children: memberStatuses.asMap().entries.map((entry) {
                      final i = entry.key;
                      final ms = entry.value;
                      final isPayer = ms['is_payer'] == true;
                      final isPaid = ms['status'] == 'paid' || isPayer;
                      final mid = ms['member_id'].toString();
                      final busyKey = '${ex['id']}:$mid';
                      final shareMyr = AppFormat.toDouble(
                        ms['share_amount_myr'] ?? _getMemberShareMyr(ex, mid, allMembers),
                      );
                      return Container(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                        decoration: BoxDecoration(
                          border: i > 0 ? Border(top: BorderSide(color: p.borderSubtle)) : null,
                        ),
                        child: Row(
                          children: [
                            Expanded(
                              child: Wrap(
                                spacing: 6,
                                runSpacing: 4,
                                crossAxisAlignment: WrapCrossAlignment.center,
                                children: [
                                  Text(
                                    ms['member_name'].toString(),
                                    style: AppTheme.body(color: p.ink, size: 12.5, weight: FontWeight.w600),
                                  ),
                                  LedgerBadge(
                                    text: isPayer ? 'Paid (Payer)' : (isPaid ? 'Paid' : 'Pending'),
                                    bg: isPaid ? p.emeraldBg : p.amberBg,
                                    fg: isPaid ? p.emerald : p.amber,
                                    border: isPaid ? p.emeraldBorder : p.amberBorder,
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: 8),
                            Column(
                              crossAxisAlignment: CrossAxisAlignment.end,
                              children: [
                                Text(
                                  _formatTripMoney(shareMyr, tripCur, fx, personalCur),
                                  style: AppTheme.mono(color: p.ink, size: 12, weight: FontWeight.w700),
                                ),
                                if (!isPaid && isPayerOwner) ...[
                                  const SizedBox(height: 4),
                                  LedgerButton(
                                    label: 'Mark Paid',
                                    icon: LucideIcons.circleCheck,
                                    loading: markingKey == busyKey,
                                    loadingText: 'Saving...',
                                    padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                                    fontSize: 11,
                                    onPressed: () => markMemberPaid(mid),
                                  ),
                                ],
                              ],
                            ),
                          ],
                        ),
                      );
                    }).toList(),
                  ),
                ),
                if (docBytes != null) ...[
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: p.surfaceSubtle,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: p.border),
                    ),
                    child: Column(
                      children: [
                        Image.memory(docBytes, height: 150, fit: BoxFit.contain),
                        const SizedBox(height: 8),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.end,
                          children: [
                            LedgerButton(
                              label: 'View',
                              icon: LucideIcons.eye,
                              variant: LedgerButtonVariant.secondary,
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              fontSize: 11,
                              onPressed: () => showDocumentImageLightbox(
                                context: context,
                                src: docImg,
                                title: 'Trip Receipt · ${ex['title']}',
                                fileName: 'trip-receipt',
                              ),
                            ),
                            const SizedBox(width: 6),
                            LedgerButton(
                              label: 'Download',
                              icon: LucideIcons.download,
                              variant: LedgerButtonVariant.secondary,
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              fontSize: 11,
                              onPressed: () => AppImageUtils.downloadOrShareDataUrl(docImg, baseName: 'trip-receipt'),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ],
                if ((ex['notes'] ?? '').toString().isNotEmpty) ...[
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.all(11),
                    decoration: BoxDecoration(
                      color: p.surfaceSubtle,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: p.border),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('NOTES', style: AppTheme.body(color: p.inkMuted, size: 10.5, weight: FontWeight.w700)),
                        const SizedBox(height: 4),
                        Text(ex['notes'].toString(), style: AppTheme.body(color: p.inkSecondary, size: 12, height: 1.45)),
                      ],
                    ),
                  ),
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
      },
    );
  }

  void _openBreakdownModal(
    Map<String, dynamic> g,
    String title,
    String memberId, {
    String? peerMemberId,
  }) {
    final allMembers = (g['members'] as List? ?? []).cast<Map<String, dynamic>>();
    final allExpenses = (g['expenses'] as List? ?? []).cast<Map<String, dynamic>>();
    final tripCur = (g['currency'] ?? 'MYR').toString();

    final related = allExpenses.where((ex) {
      final splitIds = (ex['split_member_ids'] as List? ?? []).map((e) => e.toString()).toList();
      final inSplit = splitIds.contains(memberId);
      final isPayer = ex['paid_by_member_id']?.toString() == memberId;
      if (peerMemberId == null) return inSplit || isPayer;
      final peerInSplit = splitIds.contains(peerMemberId);
      final peerIsPayer = ex['paid_by_member_id']?.toString() == peerMemberId;
      return (peerIsPayer && inSplit) || (isPayer && peerInSplit);
    }).toList();

    final listToShow = related.isNotEmpty
        ? related
        : allExpenses
            .where((ex) =>
                (ex['split_member_ids'] as List? ?? []).map((e) => e.toString()).contains(memberId) ||
                ex['paid_by_member_id']?.toString() == memberId)
            .toList();

    showLedgerModal(
      context: context,
      title: title,
      maxWidth: 620,
      builder: (ctx) {
        final p = ctx.palette;
        final fx = ctx.watch<FxProvider>();
        final personalCur = (ctx.read<AuthProvider>().user?.currency ?? 'MYR').toUpperCase();
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (listToShow.isEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 24),
                child: Text(
                  'No shared expenses recorded for this member yet.',
                  textAlign: TextAlign.center,
                  style: AppTheme.body(color: p.inkMuted, size: 12.5),
                ),
              )
            else
              Container(
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: p.border),
                ),
                child: Column(
                  children: listToShow.asMap().entries.map((entry) {
                    final idx = entry.key;
                    final ex = entry.value;
                    final myShareMyr = _getMemberShareMyr(ex, memberId, allMembers);
                    return Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        border: idx > 0 ? Border(top: BorderSide(color: p.borderSubtle)) : null,
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Expanded(
                                child: Text(
                                  ex['title']?.toString() ?? '',
                                  style: AppTheme.body(color: p.ink, size: 12.5, weight: FontWeight.w700),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Text(
                                'Share: ${_formatTripMoney(myShareMyr, tripCur, fx, personalCur)}',
                                style: AppTheme.mono(color: p.indigo, size: 12, weight: FontWeight.w700),
                              ),
                            ],
                          ),
                          const SizedBox(height: 4),
                          Text(
                            '${AppFormat.date(ex['expense_date'])} · Paid by ${ex['paid_by_name']} (${AppFormat.currency(ex['amount'], (ex['currency'] ?? 'MYR').toString())}) · ${AppFormat.label(ex['category'] ?? 'travel')}',
                            style: AppTheme.body(color: p.inkMuted, size: 11.5),
                          ),
                          if ((ex['notes'] ?? '').toString().isNotEmpty) ...[
                            const SizedBox(height: 3),
                            Text('Note: ${ex['notes']}', style: AppTheme.body(color: p.inkSecondary, size: 11)),
                          ],
                        ],
                      ),
                    );
                  }).toList(),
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

  void _openAiScanForGroup(Map<String, dynamic> group) {
    final members = (group['members'] as List? ?? []).cast<Map<String, dynamic>>();
    final today = AppFormat.todayIso();
    showAiDocumentScanModal(
      context: context,
      mode: 'expense',
      currency: (group['currency'] ?? 'MYR').toString(),
      categories: _dbCategories.isNotEmpty ? _dbCategories : _tripExpenseCategories,
      paymentMethods: _dbPaymentMethods,
      onQuotaUpdated: () => context.read<AuthProvider>().refreshUser(),
      onSubmitted: () async {
        await _loadGroups(false);
        if (mounted) await context.read<AuthProvider>().refreshNotificationCount();
      },
      onSubmitExpenseOverride: (payload) async {
        if (members.isEmpty) {
          throw Exception('Please add at least one member to this trip first.');
        }
        final firstMemberId = members.first['id'].toString();
        await ApiClient.instance.post(
          '/groups/${group['id']}/expenses',
          body: {
            'title': payload['items_name'] ?? 'Scanned Trip Expense',
            'category': payload['category'] ?? 'travel',
            'payment_method': payload['payment_method'] ?? 'cash',
            'amount': AppFormat.toDouble(payload['total_price']),
            'original_total_price': AppFormat.toDouble(payload['original_total_price'] ?? payload['total_price']),
            'tax_rate': AppFormat.toDouble(payload['tax_rate']),
            'total_tax': AppFormat.toDouble(payload['total_tax']),
            'extra_charge_type': payload['extra_charge_type'] ?? 'fixed',
            'extra_charge_value': AppFormat.toDouble(payload['extra_charge_value']),
            'extra_charge_amount': AppFormat.toDouble(payload['extra_charge_amount']),
            'currency': payload['currency'] ?? group['currency'] ?? 'MYR',
            'expense_date': payload['date'] ?? today,
            'expense_time': payload['time'] ?? '',
            'tax_relief_category': payload['tax_relief_category'] ?? 'none',
            'document_image': payload['document_image'] ?? '',
            'entry_source': 'ai_scan',
            'items_line': payload['items_line'] ?? [],
            'paid_by_member_id': firstMemberId,
            'split_mode': 'equal',
            'split_member_ids': [firstMemberId],
            'notes': payload['notes'] ?? '',
          },
        );
      },
    );
  }

  void _openVoiceForGroup(Map<String, dynamic> group) {
    showVoiceQuickLogModal(
      context: context,
      entryType: 'expense',
      onSaved: () async {
        await _loadGroups(false);
        if (mounted) await context.read<AuthProvider>().refreshNotificationCount();
      },
      onFillForm: (parsed) {
        _openTripExpenseModal(group, prefillFromVoice: parsed);
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final auth = context.watch<AuthProvider>();
    final fx = context.watch<FxProvider>();
    final t = context.watch<LanguageProvider>().t;
    final personalCur = (auth.user?.currency ?? 'MYR').toUpperCase();
    final activeGroup = _groups.cast<Map<String, dynamic>?>().firstWhere(
          (g) => g?['id']?.toString() == _selectedId,
          orElse: () => _groups.isNotEmpty ? _groups.first : null,
        );

    return AppShell(
      title: 'Group Trips',
      subtitle: 'Trip Budget, Round-Trip Dates (From -> To), Friend Records Picker & Smart Debt Simplification',
      currentRoute: AppRoutes.groups,
      requiredPageKey: 'groups',
      child: RefreshIndicator(
        onRefresh: () => _loadGroups(true),
        child: ListView(
          padding: const EdgeInsets.all(14),
          children: [
            // Top Action & Dual Currency View Switcher
            LedgerCard(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      LedgerButton(
                        label: 'New Trip Group',
                        icon: LucideIcons.plus,
                        onPressed: () => _openTripFormModal(),
                      ),
                      LedgerButton(
                        label: 'Refresh',
                        icon: LucideIcons.refreshCw,
                        variant: LedgerButtonVariant.secondary,
                        loading: _refreshing,
                        loadingText: 'Refresh',
                        onPressed: () => _loadGroups(true),
                      ),
                      if (activeGroup != null)
                        LedgerButton(
                          label: 'Share Plan On WhatsApp',
                          icon: LucideIcons.share2,
                          variant: LedgerButtonVariant.secondary,
                          onPressed: () => _shareWhatsApp(activeGroup, fx, personalCur),
                        ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Container(
                    padding: const EdgeInsets.all(5),
                    decoration: BoxDecoration(
                      color: p.surfaceSubtle,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: p.border),
                    ),
                    child: Wrap(
                      spacing: 4,
                      runSpacing: 4,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 6),
                          child: Icon(LucideIcons.coins, size: 15, color: p.inkMuted),
                        ),
                        for (final opt in [
                          ('both', 'Both (Trip + $personalCur)'),
                          ('trip', 'Trip Currency'),
                          ('personal', 'Personal ($personalCur)'),
                        ])
                          InkWell(
                            borderRadius: BorderRadius.circular(8),
                            onTap: () => setState(() => _currencyView = opt.$1),
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              decoration: BoxDecoration(
                                color: _currencyView == opt.$1
                                    ? (p.isDark ? p.indigoSolid : const Color(0xFF0F172A))
                                    : Colors.transparent,
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Text(
                                opt.$2,
                                style: AppTheme.body(
                                  color: _currencyView == opt.$1 ? Colors.white : p.inkSecondary,
                                  size: 11.5,
                                  weight: FontWeight.w600,
                                ),
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),

            if (_loading)
              LedgerCard(
                padding: const EdgeInsets.all(36),
                child: Center(
                  child: Text(t('Loading Group Trips...'), style: AppTheme.body(color: p.inkMuted, size: 13)),
                ),
              )
            else if (_groups.isEmpty)
              LedgerCard(
                padding: const EdgeInsets.all(32),
                child: Column(
                  children: [
                    Icon(LucideIcons.plane, size: 36, color: p.inkMuted),
                    const SizedBox(height: 10),
                    Text('No Trip Groups Yet', style: AppTheme.display(color: p.ink, size: 15, weight: FontWeight.w700)),
                    const SizedBox(height: 6),
                    Text(
                      'Create a trip with From/To dates, Total Trip Budget, and pick friends directly from your Friend Records (or add custom companions).',
                      textAlign: TextAlign.center,
                      style: AppTheme.body(color: p.inkMuted, size: 12),
                    ),
                    const SizedBox(height: 14),
                    LedgerButton(
                      label: 'Create First Trip',
                      icon: LucideIcons.plus,
                      onPressed: () => _openTripFormModal(),
                    ),
                  ],
                ),
              )
            else
              ..._groups.map((g) {
                final gid = g['id'].toString();
                final isOpen = _expandedGroupIds[gid] == true;
                final tripCur = (g['currency'] ?? 'MYR').toString();
                final tripDays = _calcTripDays(g['trip_start_date'], g['trip_end_date']);
                final totalBudget = AppFormat.toDouble(g['total_budget']);
                final totalSpend = AppFormat.toDouble(g['total_group_spend']);
                final hasBudget = totalBudget > 0;
                final budgetPct = hasBudget ? AppFormat.toDouble(g['budget_used_pct']).clamp(0.0, 100.0) : 0.0;
                final isOverBudget = hasBudget && totalSpend > totalBudget;
                final members = (g['members'] as List? ?? []).cast<Map<String, dynamic>>();
                final balances = (g['member_balances'] as List? ?? []).cast<Map<String, dynamic>>();
                final transfers = (g['simplified_transfers'] as List? ?? []).cast<Map<String, dynamic>>();
                final expenses = (g['expenses'] as List? ?? []).cast<Map<String, dynamic>>();
                final transfersSaved = AppFormat.toInt(g['transfers_saved']);
                final addCtrl = _newMemberCtrls.putIfAbsent(gid, () => TextEditingController());
                final pickedFid = _pickedFriendByGroup[gid] ?? '';

                return Padding(
                  padding: const EdgeInsets.only(bottom: 14),
                  child: LedgerCard(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        // Collapsible Trip Header
                        InkWell(
                          borderRadius: BorderRadius.circular(14),
                          onTap: () {
                            setState(() {
                              _selectedId = gid;
                              _expandedGroupIds[gid] = !isOpen;
                            });
                          },
                          child: Padding(
                            padding: const EdgeInsets.all(14),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Container(
                                      width: 40,
                                      height: 40,
                                      decoration: BoxDecoration(
                                        color: p.indigoBg,
                                        borderRadius: BorderRadius.circular(11),
                                        border: Border.all(color: p.indigoBorder),
                                      ),
                                      child: Icon(LucideIcons.plane, size: 18, color: p.indigo),
                                    ),
                                    const SizedBox(width: 10),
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
                                                g['group_name']?.toString() ?? '',
                                                style: AppTheme.display(color: p.ink, size: 15, weight: FontWeight.w700),
                                              ),
                                              LedgerBadge(text: tripCur),
                                              if (tripDays != null)
                                                LedgerBadge(
                                                  text: '$tripDays ${tripDays == 1 ? 'Day' : 'Days'}',
                                                  bg: p.indigoBg,
                                                  fg: p.indigo,
                                                  border: p.indigoBorder,
                                                ),
                                            ],
                                          ),
                                          const SizedBox(height: 4),
                                          Text(
                                            '${AppFormat.date(g['trip_start_date'])}${(g['trip_end_date'] ?? '').toString().isNotEmpty ? ' → ${AppFormat.date(g['trip_end_date'])}' : ''} · ${members.length} members · ${expenses.length} expenses',
                                            style: AppTheme.body(color: p.inkMuted, size: 11.5),
                                          ),
                                        ],
                                      ),
                                    ),
                                    Icon(
                                      isOpen ? LucideIcons.chevronUp : LucideIcons.chevronDown,
                                      size: 18,
                                      color: p.inkMuted,
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 10),
                                Row(
                                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                  children: [
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            hasBudget ? 'SPENT / BUDGET' : 'TOTAL SPEND',
                                            style: AppTheme.body(color: p.inkMuted, size: 10, weight: FontWeight.w700),
                                          ),
                                          Text(
                                            '${_formatTripMoney(totalSpend, tripCur, fx, personalCur)}${hasBudget ? ' / ${_formatTripMoney(totalBudget, tripCur, fx, personalCur)}' : ''}',
                                            style: AppTheme.mono(
                                              color: isOverBudget ? p.red : p.ink,
                                              size: 13.5,
                                              weight: FontWeight.w800,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                    Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        IconButton(
                                          onPressed: () => _openTripFormModal(editing: g),
                                          icon: Icon(LucideIcons.pencil, size: 16, color: p.inkSecondary),
                                          tooltip: 'Edit Trip',
                                        ),
                                        IconButton(
                                          onPressed: () => _confirmDeleteGroup(g),
                                          icon: Icon(LucideIcons.trash2, size: 16, color: p.redSolid),
                                          tooltip: 'Delete Trip',
                                        ),
                                      ],
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          ),
                        ),

                        // Expanded Body
                        if (isOpen)
                          Container(
                            padding: const EdgeInsets.all(14),
                            decoration: BoxDecoration(
                              color: p.surfaceSubtle,
                              border: Border(top: BorderSide(color: p.border)),
                              borderRadius: const BorderRadius.vertical(bottom: Radius.circular(14)),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                // Budget Overview & Quick Logging Toolbar
                                LedgerCard(
                                  padding: const EdgeInsets.all(13),
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Row(
                                        children: [
                                          Icon(LucideIcons.wallet, size: 16, color: p.indigo),
                                          const SizedBox(width: 7),
                                          Text(
                                            'Trip Budget Overview',
                                            style: AppTheme.display(color: p.ink, size: 13.5, weight: FontWeight.w700),
                                          ),
                                        ],
                                      ),
                                      const SizedBox(height: 5),
                                      Text(
                                        hasBudget
                                            ? (isOverBudget
                                                ? 'Over Budget by ${_formatTripMoney(AppFormat.toDouble(g['budget_remaining']).abs(), tripCur, fx, personalCur)}'
                                                : 'Remaining: ${_formatTripMoney(g['budget_remaining'], tripCur, fx, personalCur)} (${g['budget_used_pct'] ?? 0}% used)')
                                            : 'No total budget set yet (tap Edit to set one).',
                                        style: AppTheme.body(
                                          color: isOverBudget ? p.red : (hasBudget ? p.emerald : p.inkMuted),
                                          size: 12,
                                          weight: FontWeight.w600,
                                        ),
                                      ),
                                      if (hasBudget) ...[
                                        const SizedBox(height: 8),
                                        ClipRRect(
                                          borderRadius: BorderRadius.circular(999),
                                          child: LinearProgressIndicator(
                                            value: budgetPct / 100.0,
                                            minHeight: 7,
                                            backgroundColor: p.border,
                                            valueColor: AlwaysStoppedAnimation<Color>(
                                              isOverBudget
                                                  ? p.redSolid
                                                  : (budgetPct >= 80 ? p.amberSolid : p.emeraldSolid),
                                            ),
                                          ),
                                        ),
                                      ],
                                      if ((g['description'] ?? '').toString().isNotEmpty) ...[
                                        const SizedBox(height: 6),
                                        Text(g['description'].toString(), style: AppTheme.body(color: p.inkMuted, size: 11.5)),
                                      ],
                                      const SizedBox(height: 12),
                                      Wrap(
                                        spacing: 6,
                                        runSpacing: 6,
                                        children: [
                                          LedgerButton(
                                            label: 'Add Trip Expense',
                                            icon: LucideIcons.plus,
                                            padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7.5),
                                            fontSize: 11.5,
                                            onPressed: () => _openTripExpenseModal(g),
                                          ),
                                          LedgerButton(
                                            label: 'AI Document Scan',
                                            icon: LucideIcons.camera,
                                            variant: LedgerButtonVariant.secondary,
                                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7.5),
                                            fontSize: 11.5,
                                            onPressed: () => _openAiScanForGroup(g),
                                          ),
                                          LedgerButton(
                                            label: 'Voice / WhatsApp Log',
                                            icon: LucideIcons.mic,
                                            variant: LedgerButtonVariant.secondary,
                                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7.5),
                                            fontSize: 11.5,
                                            onPressed: () => _openVoiceForGroup(g),
                                          ),
                                          LedgerButton(
                                            label: 'WhatsApp',
                                            icon: LucideIcons.share2,
                                            variant: LedgerButtonVariant.secondary,
                                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7.5),
                                            fontSize: 11.5,
                                            onPressed: () => _shareWhatsApp(g, fx, personalCur),
                                          ),
                                        ],
                                      ),
                                    ],
                                  ),
                                ),
                                const SizedBox(height: 12),

                                // Section 1: Smart Debt Simplification
                                LedgerCard(
                                  padding: const EdgeInsets.all(13),
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.stretch,
                                    children: [
                                      Wrap(
                                        spacing: 8,
                                        runSpacing: 6,
                                        alignment: WrapAlignment.spaceBetween,
                                        crossAxisAlignment: WrapCrossAlignment.center,
                                        children: [
                                          Row(
                                            mainAxisSize: MainAxisSize.min,
                                            children: [
                                              Icon(LucideIcons.sparkles, size: 15, color: p.amberSolid),
                                              const SizedBox(width: 6),
                                              Text(
                                                '1. Who Pays Whom (Smart Debt Simplification)',
                                                style: AppTheme.display(color: p.ink, size: 13, weight: FontWeight.w700),
                                              ),
                                            ],
                                          ),
                                          if (transfersSaved > 0)
                                            LedgerBadge(
                                              text: 'Saved $transfersSaved Extra Transfer(s)',
                                              bg: p.emeraldBg,
                                              fg: p.emerald,
                                              border: p.emeraldBorder,
                                            ),
                                        ],
                                      ),
                                      const SizedBox(height: 10),
                                      if (transfers.isEmpty)
                                        Container(
                                          padding: const EdgeInsets.all(11),
                                          decoration: BoxDecoration(
                                            color: p.emeraldBg,
                                            borderRadius: BorderRadius.circular(10),
                                            border: Border.all(color: p.emeraldBorder),
                                          ),
                                          child: Row(
                                            children: [
                                              Icon(LucideIcons.circleCheck, size: 15, color: p.emerald),
                                              const SizedBox(width: 8),
                                              Expanded(
                                                child: Text(
                                                  'Everyone in this trip is completely settled!',
                                                  style: AppTheme.body(color: p.emerald, size: 12, weight: FontWeight.w600),
                                                ),
                                              ),
                                            ],
                                          ),
                                        )
                                      else
                                        ...transfers.map((tr) {
                                          final tKey = '${tr['from_member_id']}-${tr['to_member_id']}';
                                          final isReceiverOwner =
                                              tr['to_user_id'] != null && tr['to_user_id'].toString() == auth.user?.id;
                                          return Container(
                                            margin: const EdgeInsets.only(bottom: 8),
                                            padding: const EdgeInsets.all(11),
                                            decoration: BoxDecoration(
                                              color: p.surfaceSubtle,
                                              borderRadius: BorderRadius.circular(10),
                                              border: Border.all(color: p.border),
                                            ),
                                            child: Column(
                                              crossAxisAlignment: CrossAxisAlignment.start,
                                              children: [
                                                Wrap(
                                                  spacing: 6,
                                                  crossAxisAlignment: WrapCrossAlignment.center,
                                                  children: [
                                                    Text(
                                                      tr['from_member_name'].toString(),
                                                      style: AppTheme.body(color: p.red, size: 12.5, weight: FontWeight.w700),
                                                    ),
                                                    Icon(LucideIcons.arrowRight, size: 14, color: p.inkMuted),
                                                    Text(
                                                      tr['to_member_name'].toString(),
                                                      style: AppTheme.body(color: p.emerald, size: 12.5, weight: FontWeight.w700),
                                                    ),
                                                    Text(
                                                      '· ${_formatTripMoney(tr['amount'], tripCur, fx, personalCur)}',
                                                      style: AppTheme.mono(color: p.ink, size: 13, weight: FontWeight.w800),
                                                    ),
                                                  ],
                                                ),
                                                const SizedBox(height: 8),
                                                Wrap(
                                                  spacing: 6,
                                                  runSpacing: 6,
                                                  children: [
                                                    LedgerButton(
                                                      label: 'View Detail',
                                                      icon: LucideIcons.eye,
                                                      variant: LedgerButtonVariant.secondary,
                                                      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 6),
                                                      fontSize: 11,
                                                      onPressed: () => _openBreakdownModal(
                                                        g,
                                                        '${tr['from_member_name']} → ${tr['to_member_name']} Breakdown',
                                                        tr['from_member_id'].toString(),
                                                        peerMemberId: tr['to_member_id'].toString(),
                                                      ),
                                                    ),
                                                    if (isReceiverOwner)
                                                      LedgerButton(
                                                        label: 'Mark Paid',
                                                        loading: _settlingKey == tKey,
                                                        loadingText: 'Settling...',
                                                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                                        fontSize: 11,
                                                        onPressed: () => _settleTransfer(gid, tr),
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
                                const SizedBox(height: 12),

                                // Section 2: Trip Members & Balances
                                LedgerCard(
                                  padding: const EdgeInsets.all(13),
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.stretch,
                                    children: [
                                      Row(
                                        children: [
                                          Icon(LucideIcons.users, size: 15, color: p.ink),
                                          const SizedBox(width: 6),
                                          Text(
                                            '2. Trip Members & Balances (${members.length})',
                                            style: AppTheme.display(color: p.ink, size: 13, weight: FontWeight.w700),
                                          ),
                                        ],
                                      ),
                                      const SizedBox(height: 10),
                                      Wrap(
                                        spacing: 8,
                                        runSpacing: 8,
                                        crossAxisAlignment: WrapCrossAlignment.center,
                                        children: [
                                          if (_friends.isNotEmpty)
                                            SizedBox(
                                              width: 210,
                                              child: LedgerDropdown<String>(
                                                value: pickedFid,
                                                items: [
                                                  const DropdownMenuItem(
                                                    value: '',
                                                    child: Text('Pick From Friend Records...'),
                                                  ),
                                                  ..._friends.map(
                                                    (f) => DropdownMenuItem(
                                                      value: f['id'].toString(),
                                                      child: Text(
                                                        AppFormat.label(f['friend_name']),
                                                        overflow: TextOverflow.ellipsis,
                                                      ),
                                                    ),
                                                  ),
                                                ],
                                                onChanged: (v) => setState(() {
                                                  _pickedFriendByGroup[gid] = v ?? '';
                                                  if ((v ?? '').isNotEmpty) addCtrl.clear();
                                                }),
                                              ),
                                            ),
                                          SizedBox(
                                            width: 175,
                                            child: TextField(
                                              controller: addCtrl,
                                              onChanged: (v) {
                                                if (v.isNotEmpty && (_pickedFriendByGroup[gid] ?? '').isNotEmpty) {
                                                  setState(() => _pickedFriendByGroup[gid] = '');
                                                }
                                              },
                                              style: AppTheme.body(color: p.ink, size: 12),
                                              decoration: const InputDecoration(hintText: 'Or custom member...'),
                                            ),
                                          ),
                                          LedgerButton(
                                            label: 'Add',
                                            icon: LucideIcons.userPlus,
                                            variant: LedgerButtonVariant.secondary,
                                            loading: _addingMember && _selectedId == gid,
                                            onPressed: () => _handleAddMember(g),
                                          ),
                                        ],
                                      ),
                                      const SizedBox(height: 12),
                                      ...balances.map((mb) {
                                        final toReceive = AppFormat.toDouble(mb['to_receive']);
                                        final totalOwed = AppFormat.toDouble(mb['total_owed']);
                                        final totalRepaid = AppFormat.toDouble(mb['total_repaid']);
                                        return Container(
                                          margin: const EdgeInsets.only(bottom: 8),
                                          padding: const EdgeInsets.all(11),
                                          decoration: BoxDecoration(
                                            color: p.surfaceSubtle,
                                            borderRadius: BorderRadius.circular(11),
                                            border: Border.all(color: p.border),
                                          ),
                                          child: Column(
                                            crossAxisAlignment: CrossAxisAlignment.start,
                                            children: [
                                              Row(
                                                children: [
                                                  Expanded(
                                                    child: Text(
                                                      mb['member_name'].toString(),
                                                      style: AppTheme.display(color: p.ink, size: 13, weight: FontWeight.w700),
                                                    ),
                                                  ),
                                                  IconButton(
                                                    visualDensity: VisualDensity.compact,
                                                    icon: Icon(LucideIcons.pencil, size: 14, color: p.inkMuted),
                                                    onPressed: () => _openEditMemberModal(
                                                      g,
                                                      mb['member_id'].toString(),
                                                      mb['member_name'].toString(),
                                                    ),
                                                  ),
                                                  IconButton(
                                                    visualDensity: VisualDensity.compact,
                                                    icon: Icon(LucideIcons.trash2, size: 14, color: p.redSolid),
                                                    onPressed: () => _confirmDeleteMember(
                                                      g,
                                                      mb['member_id'].toString(),
                                                      mb['member_name'].toString(),
                                                    ),
                                                  ),
                                                ],
                                              ),
                                              Text(
                                                'Paid (Fronted): ${_formatTripMoney(mb['total_paid'], tripCur, fx, personalCur)} · Share: ${_formatTripMoney(mb['total_share'], tripCur, fx, personalCur)}',
                                                style: AppTheme.body(color: p.inkMuted, size: 11),
                                              ),
                                              const SizedBox(height: 6),
                                              Row(
                                                children: [
                                                  Expanded(
                                                    child: Container(
                                                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                                                      decoration: BoxDecoration(
                                                        color: p.emeraldBg,
                                                        borderRadius: BorderRadius.circular(8),
                                                        border: Border.all(color: p.emeraldBorder),
                                                      ),
                                                      child: Column(
                                                        crossAxisAlignment: CrossAxisAlignment.start,
                                                        children: [
                                                          Text('Repaid (已还)', style: AppTheme.body(color: p.inkMuted, size: 10)),
                                                          Text(
                                                            _formatTripMoney(totalRepaid, tripCur, fx, personalCur),
                                                            style: AppTheme.mono(color: p.emerald, size: 11.5, weight: FontWeight.w700),
                                                          ),
                                                        ],
                                                      ),
                                                    ),
                                                  ),
                                                  const SizedBox(width: 6),
                                                  Expanded(
                                                    child: Container(
                                                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                                                      decoration: BoxDecoration(
                                                        color: p.redBg,
                                                        borderRadius: BorderRadius.circular(8),
                                                        border: Border.all(color: p.redBorder),
                                                      ),
                                                      child: Column(
                                                        crossAxisAlignment: CrossAxisAlignment.start,
                                                        children: [
                                                          Text('Owes (欠款)', style: AppTheme.body(color: p.inkMuted, size: 10)),
                                                          Text(
                                                            _formatTripMoney(totalOwed, tripCur, fx, personalCur),
                                                            style: AppTheme.mono(
                                                              color: totalOwed > 0.01 ? p.red : p.inkMuted,
                                                              size: 11.5,
                                                              weight: FontWeight.w700,
                                                            ),
                                                          ),
                                                        ],
                                                      ),
                                                    ),
                                                  ),
                                                ],
                                              ),
                                              const SizedBox(height: 7),
                                              Row(
                                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                                children: [
                                                  Flexible(
                                                    child: Text(
                                                      toReceive > 0.01
                                                          ? 'To Receive +${_formatTripMoney(toReceive, tripCur, fx, personalCur)}'
                                                          : totalOwed > 0.01
                                                              ? 'Owes ${_formatTripMoney(totalOwed, tripCur, fx, personalCur)}'
                                                              : 'Settled (${_formatTripMoney(0, tripCur, fx, personalCur)})',
                                                      style: AppTheme.mono(
                                                        color: toReceive > 0.01
                                                            ? p.emerald
                                                            : (totalOwed > 0.01 ? p.red : p.inkMuted),
                                                        size: 11.5,
                                                        weight: FontWeight.w700,
                                                      ),
                                                    ),
                                                  ),
                                                  TextButton(
                                                    onPressed: () => _openBreakdownModal(
                                                      g,
                                                      "${mb['member_name']}'s Trip Expense Detail",
                                                      mb['member_id'].toString(),
                                                    ),
                                                    child: Text(
                                                      'View Detail',
                                                      style: AppTheme.body(color: p.indigo, size: 11.5, weight: FontWeight.w700),
                                                    ),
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
                                const SizedBox(height: 12),

                                // Section 3: Shared Trip Expenses
                                LedgerCard(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.stretch,
                                    children: [
                                      Padding(
                                        padding: const EdgeInsets.all(13),
                                        child: Row(
                                          children: [
                                            Icon(LucideIcons.receipt, size: 15, color: p.ink),
                                            const SizedBox(width: 6),
                                            Text(
                                              '3. Shared Trip Expenses (${expenses.length})',
                                              style: AppTheme.display(color: p.ink, size: 13, weight: FontWeight.w700),
                                            ),
                                          ],
                                        ),
                                      ),
                                      Divider(height: 1, color: p.border),
                                      if (expenses.isEmpty)
                                        Padding(
                                          padding: const EdgeInsets.all(24),
                                          child: Text(
                                            'No shared expenses logged in this trip yet. Tap "Add Trip Expense" above!',
                                            textAlign: TextAlign.center,
                                            style: AppTheme.body(color: p.inkMuted, size: 12),
                                          ),
                                        )
                                      else
                                        ListView.separated(
                                          shrinkWrap: true,
                                          physics: const NeverScrollableScrollPhysics(),
                                          itemCount: expenses.length,
                                          separatorBuilder: (_, _) => Divider(height: 1, color: p.borderSubtle),
                                          itemBuilder: (_, idx) {
                                            final ex = expenses[idx];
                                            final isComplete = ex['expense_status'] == 'complete';
                                            final splitCount = (ex['split_member_ids'] as List? ?? []).length;
                                            return Padding(
                                              padding: const EdgeInsets.all(12),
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
                                                              '${idx + 1}. ${ex['title']}',
                                                              style: AppTheme.display(
                                                                color: p.ink,
                                                                size: 13,
                                                                weight: FontWeight.w700,
                                                              ),
                                                            ),
                                                            const SizedBox(height: 3),
                                                            Text(
                                                              '${AppFormat.date(ex['expense_date'])}${(ex['expense_end_date'] ?? '').toString().isNotEmpty && ex['expense_end_date'] != ex['expense_date'] ? ' → ${AppFormat.date(ex['expense_end_date'])}' : ''} · Paid by ${ex['paid_by_name']}',
                                                              style: AppTheme.body(color: p.inkMuted, size: 11.5),
                                                            ),
                                                          ],
                                                        ),
                                                      ),
                                                      const SizedBox(width: 8),
                                                      LedgerBadge(
                                                        text: isComplete ? 'Complete' : 'Pending',
                                                        bg: isComplete ? p.emeraldBg : p.amberBg,
                                                        fg: isComplete ? p.emerald : p.amber,
                                                        border: isComplete ? p.emeraldBorder : p.amberBorder,
                                                      ),
                                                    ],
                                                  ),
                                                  const SizedBox(height: 6),
                                                  Wrap(
                                                    spacing: 10,
                                                    runSpacing: 4,
                                                    children: [
                                                      Text(
                                                        'Paid: ${AppFormat.currency(ex['amount'], (ex['currency'] ?? 'MYR').toString())}',
                                                        style: AppTheme.mono(color: p.inkSecondary, size: 11.5),
                                                      ),
                                                      Text(
                                                        'Settlement: ${_formatTripMoney(ex['base_amount_myr'], tripCur, fx, personalCur)}',
                                                        style: AppTheme.mono(color: p.ink, size: 11.5, weight: FontWeight.w700),
                                                      ),
                                                      Text(
                                                        '$splitCount people (${ex['split_mode'] == 'custom' ? 'Custom' : 'Equal'})',
                                                        style: AppTheme.body(color: p.inkMuted, size: 11.5),
                                                      ),
                                                    ],
                                                  ),
                                                  const SizedBox(height: 8),
                                                  Wrap(
                                                    spacing: 6,
                                                    runSpacing: 6,
                                                    children: [
                                                      LedgerButton(
                                                        label: 'View',
                                                        icon: LucideIcons.eye,
                                                        variant: LedgerButtonVariant.secondary,
                                                        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5.5),
                                                        fontSize: 11,
                                                        onPressed: () => _openViewExpenseModal(g, ex),
                                                      ),
                                                      LedgerButton(
                                                        label: 'Edit',
                                                        icon: LucideIcons.pencil,
                                                        variant: LedgerButtonVariant.secondary,
                                                        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5.5),
                                                        fontSize: 11,
                                                        onPressed: () => _openTripExpenseModal(g, editing: ex),
                                                      ),
                                                      LedgerButton(
                                                        label: 'Delete',
                                                        icon: LucideIcons.trash2,
                                                        variant: LedgerButtonVariant.danger,
                                                        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5.5),
                                                        fontSize: 11,
                                                        onPressed: () => _confirmDeleteExpense(g, ex),
                                                      ),
                                                    ],
                                                  ),
                                                ],
                                              ),
                                            );
                                          },
                                        ),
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
              }),
          ],
        ),
      ),
    );
  }
}
