import 'dart:async';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/alert_provider.dart';
import '../../core/providers/auth_provider.dart';
import '../../core/providers/fx_provider.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../core/utils/image_utils.dart';
import '../../shared/widgets/ai_document_scan_modal.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/auto_schedule_modal.dart';
import '../../shared/widgets/currency_converter_box.dart';
import '../../shared/widgets/document_image_lightbox.dart';
import '../../shared/widgets/filter_bar.dart';
import '../../shared/widgets/friend_multi_select.dart';
import '../../shared/widgets/ledger_ui.dart';
import '../../shared/widgets/pagination_bar.dart';
import '../../shared/widgets/voice_quick_log_modal.dart';

/// Expense Tracker screen mirroring frontend/src/app/expenses/page.tsx:
/// - Full CRUD with Items Line (Qty, Unit Price, Tax, Total, Belongs To friend, Tax ON/OFF, Extra Charge ON/OFF)
/// - Extra Charge (Fixed or %), Tax (%) auto-calculating line items, Global Live FX auto-converter
/// - Document Image (Camera/Gallery upload, View Lightbox, Download) & large sectioned Notes
/// - 6-Section View Details modal, Split / Tag Friend modal, AI Document Scan, Voice Quick Log & Set Auto Expense
class ExpensesScreen extends StatefulWidget {
  const ExpensesScreen({super.key});

  @override
  State<ExpensesScreen> createState() => _ExpensesScreenState();
}

class _ExpensesScreenState extends State<ExpensesScreen> {
  final _searchCtrl = TextEditingController();
  StreamSubscription? _ledgerSub;

  List<Map<String, dynamic>> _expenses = [];
  int _page = 1;
  int _total = 0;
  int _totalPages = 1;
  int _limit = 25;

  List<String> _categories = ['dining', 'groceries', 'transport', 'shopping', 'utilities', 'other'];
  List<String> _paymentMethods = ['cash', 'card', 'duitnow', 'bank_transfer', 'e_wallet'];
  List<String> _currencies = ['MYR', 'USD', 'SGD', 'EUR', 'GBP', 'JPY', 'CNY', 'THB'];
  List<Map<String, dynamic>> _lhdnTags = [
    {'tag_key': 'none', 'label': 'None (Non-Deductible)', 'annual_cap_myr': 0},
  ];
  List<Map<String, dynamic>> _friendRecords = [];

  String _categoryFilter = 'all';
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
    _loadMasterOptions();
    _loadExpenses();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      context.read<FxProvider>().ensureLoaded();
      _ledgerSub = context.read<AuthProvider>().onLedgerUpdated.listen((mods) {
        if (mods.isEmpty || mods.contains('expenses')) _loadExpenses();
      });
    });
  }

  @override
  void dispose() {
    _ledgerSub?.cancel();
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadMasterOptions() async {
    try {
      final results = await Future.wait([
        ApiClient.instance.request('/master/expense-options').catchError((_) => <String, dynamic>{}),
        ApiClient.instance.request('/friends?limit=200').catchError((_) => <String, dynamic>{}),
      ]);
      if (!mounted) return;
      final opt = results[0];
      final fRes = results[1];
      setState(() {
        final cats = ((opt['categories'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => e['name'].toString())
            .toList();
        if (cats.isNotEmpty) _categories = cats;

        final pms = ((opt['payment_methods'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => e['name'].toString())
            .toList();
        if (pms.isNotEmpty) _paymentMethods = pms;

        final curs = ((opt['currencies'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => e['code'].toString().toUpperCase())
            .toList();
        if (curs.isNotEmpty) _currencies = curs;

        final tags = ((opt['lhdn_tax_tags'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
        if (tags.isNotEmpty) _lhdnTags = tags;

        _friendRecords = ((fRes['friends'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
      });
    } catch (_) {}
  }

  Future<void> _loadExpenses({bool showToast = false}) async {
    if (showToast) setState(() => _refreshing = true);
    try {
      final params = <String, String>{'page': '$_page', 'limit': '25'};
      if (_searchCtrl.text.trim().isNotEmpty) params['search'] = _searchCtrl.text.trim();
      if (_categoryFilter != 'all') params['category'] = _categoryFilter;
      if (_startDate.isNotEmpty) params['startDate'] = _startDate;
      if (_endDate.isNotEmpty) params['endDate'] = _endDate;
      final qs = Uri(queryParameters: params).query;
      final res = await ApiClient.instance.request('/expenses?$qs');
      if (!mounted) return;
      final pag = res['pagination'] is Map ? res['pagination'] as Map : {};
      setState(() {
        _expenses = ((res['expenses'] as List?) ?? [])
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
        _total = AppFormat.toInt(pag['total']);
        _totalPages = AppFormat.toInt(pag['total_pages'] ?? pag['totalPages'], 1);
        _limit = AppFormat.toInt(pag['limit'], 25);
      });
      if (showToast) {
        context
            .read<AlertProvider>()
            .showSuccess('Expenses Refreshed', 'Expense Records Synced With Database.');
      }
    } catch (e) {
      if (mounted) {
        context.read<AlertProvider>().showError('Failed To Load Expenses', e.toString());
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

  Future<void> _deleteExpense(Map<String, dynamic> exp) async {
    final ok = await showConfirmDeleteDialog(
      context: context,
      title: 'Delete Expense Record',
      message:
          'Permanently delete "${AppFormat.label(exp['items_name']?.toString())}" (${AppFormat.currency(exp['total_price'], (exp['currency'] ?? 'MYR').toString())})?',
      onConfirm: () async {
        await ApiClient.instance.request('/expenses/${exp['id']}', method: 'DELETE');
      },
    );
    if (ok && mounted) {
      context.read<AlertProvider>().showSuccess('Expense Deleted', 'Expense record removed.');
      await _loadExpenses();
      if (mounted) await context.read<AuthProvider>().refreshNotificationCount();
    }
  }

  void _openViewModal(Map<String, dynamic> exp) {
    final cur = (exp['currency'] ?? 'MYR').toString();
    final itemsLine = ((exp['items_line'] as List?) ?? [])
        .whereType<Map>()
        .map((e) => Map<String, dynamic>.from(e))
        .toList();
    final splits = ((exp['tagged_splits'] as List?) ?? [])
        .whereType<Map>()
        .map((e) => Map<String, dynamic>.from(e))
        .toList();
    final docImg = (exp['document_image'] ?? '').toString();
    final docBytes = AppImageUtils.decodeDataUrl(docImg);

    showLedgerModal(
      context: context,
      title: 'Expense Details',
      subtitle: AppFormat.label(exp['items_name']?.toString()),
      maxWidth: 640,
      builder: (ctx) {
        final p = ctx.palette;
        Widget kv(String k, String v, {bool bold = false, Color? vColor}) {
          return Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(k, style: AppTheme.body(color: p.inkMuted, size: 12)),
                const SizedBox(width: 12),
                Flexible(
                  child: Text(
                    v,
                    textAlign: TextAlign.right,
                    style: AppTheme.body(
                      color: vColor ?? p.ink,
                      size: 12,
                      weight: bold ? FontWeight.w700 : FontWeight.w500,
                    ),
                  ),
                ),
              ],
            ),
          );
        }

        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // Section 1: Expense Overview
            Text(
              '1. EXPENSE OVERVIEW',
              style: AppTheme.body(color: p.inkMuted, size: 11, weight: FontWeight.w800),
            ),
            const SizedBox(height: 6),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: p.surfaceSubtle,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: p.border),
              ),
              child: Column(
                children: [
                  kv('Item Name', AppFormat.label(exp['items_name']?.toString()), bold: true),
                  kv('Category', AppFormat.label(exp['category']?.toString())),
                  kv('Payment Method', AppFormat.label(exp['payment_method']?.toString())),
                  kv('Date', AppFormat.date(exp['date']?.toString())),
                  kv('Time', AppFormat.time(exp['time']?.toString())),
                  kv('Currency', cur),
                  kv('Base Amount (MYR)', 'RM ${AppFormat.toDouble(exp['base_amount_myr'] ?? exp['total_price']).toStringAsFixed(2)}'),
                  kv('LHDN Tax Relief Tag', AppFormat.label((exp['tax_relief_category'] ?? 'none').toString())),
                  kv('Entry Source', AppFormat.label(exp['entry_source']?.toString())),
                ],
              ),
            ),
            const SizedBox(height: 14),

            // Section 2: Document Image
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  '2. DOCUMENT IMAGE',
                  style: AppTheme.body(color: p.inkMuted, size: 11, weight: FontWeight.w800),
                ),
                if (docImg.isNotEmpty)
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      LedgerButton(
                        label: 'View',
                        icon: LucideIcons.eye,
                        variant: LedgerButtonVariant.secondary,
                        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                        fontSize: 11,
                        onPressed: () => showDocumentImageLightbox(
                          context: ctx,
                          src: docImg,
                          title: 'Document Image · ${AppFormat.label(exp['items_name']?.toString())}',
                          fileName: '${exp['items_name'] ?? 'expense'}-${exp['date'] ?? ''}',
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
                          docImg,
                          baseName: '${exp['items_name'] ?? 'expense'}-${exp['date'] ?? ''}',
                        ),
                      ),
                    ],
                  ),
              ],
            ),
            const SizedBox(height: 6),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: p.surfaceSubtle,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: p.border),
              ),
              child: docBytes != null
                  ? ClipRRect(
                      borderRadius: BorderRadius.circular(8),
                      child: Image.memory(docBytes, height: 180, fit: BoxFit.contain),
                    )
                  : Padding(
                      padding: const EdgeInsets.symmetric(vertical: 18),
                      child: Text(
                        'No Document Image Attached.',
                        textAlign: TextAlign.center,
                        style: AppTheme.body(color: p.inkMuted, size: 12),
                      ),
                    ),
            ),
            const SizedBox(height: 14),

            // Section 3: Notes
            Text(
              '3. NOTES',
              style: AppTheme.body(color: p.inkMuted, size: 11, weight: FontWeight.w800),
            ),
            const SizedBox(height: 6),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: p.surfaceSubtle,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: p.border),
              ),
              child: Text(
                (exp['notes']?.toString().trim().isNotEmpty ?? false)
                    ? exp['notes'].toString()
                    : '—',
                style: AppTheme.body(color: p.ink, size: 12, height: 1.5),
              ),
            ),
            const SizedBox(height: 14),

            // Section 4: Items Line
            Text(
              '4. ITEMS LINE (${itemsLine.length})',
              style: AppTheme.body(color: p.inkMuted, size: 11, weight: FontWeight.w800),
            ),
            const SizedBox(height: 6),
            if (itemsLine.isEmpty)
              Text('No Line Items Attached.', style: AppTheme.body(color: p.inkMuted, size: 12))
            else
              ...itemsLine.asMap().entries.map((entry) {
                final it = entry.value;
                return Container(
                  margin: const EdgeInsets.only(bottom: 6),
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: p.surfaceSubtle,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: p.border),
                  ),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '${entry.key + 1}. ${AppFormat.label(it['items_name']?.toString())}',
                              style: AppTheme.body(color: p.ink, size: 12.5, weight: FontWeight.w700),
                            ),
                            const SizedBox(height: 3),
                            Text(
                              'Qty ${it['quantity']} × ${AppFormat.currency(it['unit_price'] ?? it['original_price'], cur)}  ·  Tax ${AppFormat.currency(it['tax'], cur)}',
                              style: AppTheme.mono(color: p.inkMuted, size: 11),
                            ),
                            const SizedBox(height: 4),
                            Wrap(
                              spacing: 4,
                              runSpacing: 4,
                              children: [
                                LedgerBadge(
                                  text: it['apply_tax'] == false ? 'No Tax' : 'Tax ON',
                                  bg: it['apply_tax'] == false ? p.surfaceElevated : p.emeraldBg,
                                  fg: it['apply_tax'] == false ? p.inkMuted : p.emerald,
                                ),
                                LedgerBadge(
                                  text: it['apply_extra_charge'] == false ? 'No Extra' : 'Extra ON',
                                  bg: it['apply_extra_charge'] == false ? p.surfaceElevated : p.indigoBg,
                                  fg: it['apply_extra_charge'] == false ? p.inkMuted : p.indigo,
                                ),
                                if ((it['owner_name'] ?? '').toString().isNotEmpty)
                                  LedgerBadge(
                                    text: 'Split: ${it['owner_name']}',
                                    bg: p.amberBg,
                                    fg: p.amber,
                                    border: p.amberBorder,
                                  ),
                              ],
                            ),
                          ],
                        ),
                      ),
                      Text(
                        AppFormat.currency(it['total_price'], cur),
                        style: AppTheme.mono(color: p.ink, size: 12.5, weight: FontWeight.w800),
                      ),
                    ],
                  ),
                );
              }),
            const SizedBox(height: 14),

            // Section 5: Bill Summary
            Text(
              '5. BILL SUMMARY',
              style: AppTheme.body(color: p.inkMuted, size: 11, weight: FontWeight.w800),
            ),
            const SizedBox(height: 6),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: p.surfaceSubtle,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: p.border),
              ),
              child: Column(
                children: [
                  kv('Original Total Price', AppFormat.currency(exp['original_total_price'], cur)),
                  if (AppFormat.toDouble(exp['extra_charge_amount']) > 0)
                    kv('Extra Charge', AppFormat.currency(exp['extra_charge_amount'], cur)),
                  kv(
                    'Total Tax${AppFormat.toDouble(exp['tax_rate']) > 0 ? ' (${exp['tax_rate']}%)' : ''}',
                    AppFormat.currency(exp['total_tax'], cur),
                  ),
                  Divider(color: p.border),
                  kv('Bill Total Price ($cur)', AppFormat.currency(exp['total_price'], cur), bold: true),
                  if ((exp['converted_currency'] ?? '').toString().isNotEmpty &&
                      AppFormat.toDouble(exp['converted_total_price']) > 0)
                    kv(
                      'Converted Total (${exp['converted_currency']})',
                      AppFormat.currency(
                        exp['converted_total_price'],
                        exp['converted_currency'].toString(),
                      ),
                      bold: true,
                      vColor: p.sky,
                    ),
                ],
              ),
            ),

            // Section 6: Friend Splits & My Net Share
            if (splits.isNotEmpty) ...[
              const SizedBox(height: 14),
              Text(
                '6. FRIEND SPLITS & MY NET SHARE',
                style: AppTheme.body(color: p.indigo, size: 11, weight: FontWeight.w800),
              ),
              const SizedBox(height: 6),
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: p.indigoBg,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: p.indigoBorder),
                ),
                child: Column(
                  children: [
                    ...splits.map((sp) => Padding(
                          padding: const EdgeInsets.only(bottom: 6),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Row(
                                children: [
                                  Text(
                                    AppFormat.label(sp['friend_name']?.toString()),
                                    style: AppTheme.body(color: p.ink, size: 12, weight: FontWeight.w700),
                                  ),
                                  const SizedBox(width: 6),
                                  LedgerBadge(
                                    text: sp['status']?.toString().toLowerCase() == 'paid'
                                        ? 'Paid'
                                        : 'Pending',
                                    bg: sp['status']?.toString().toLowerCase() == 'paid'
                                        ? p.emeraldBg
                                        : p.amberBg,
                                    fg: sp['status']?.toString().toLowerCase() == 'paid'
                                        ? p.emerald
                                        : p.amber,
                                  ),
                                ],
                              ),
                              Text(
                                '− ${AppFormat.currency(sp['total_price'], cur)}',
                                style: AppTheme.mono(color: p.ink, size: 12),
                              ),
                            ],
                          ),
                        )),
                    Divider(color: p.indigoBorder),
                    kv('Total Split To Friends', AppFormat.currency(exp['tagged_total'], cur)),
                    kv(
                      'My Net Share',
                      AppFormat.currency(exp['net_my_expense'] ?? exp['total_price'], cur),
                      bold: true,
                      vColor: p.emerald,
                    ),
                  ],
                ),
              ),
            ],
            const SizedBox(height: 16),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                LedgerButton(
                  label: 'Split / Tag Friend',
                  icon: LucideIcons.users,
                  onPressed: () {
                    Navigator.of(ctx).pop();
                    _openSplitModal(exp);
                  },
                ),
                const SizedBox(width: 8),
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

  Future<void> _openSplitModal(Map<String, dynamic> exp) async {
    final cur = (exp['currency'] ?? 'MYR').toString();
    final itemsLine = ((exp['items_line'] as List?) ?? [])
        .whereType<Map>()
        .map((e) => Map<String, dynamic>.from(e))
        .toList();

    List<FriendOptionItem> friendOptions = _friendRecords
        .map((r) => FriendOptionItem(
              id: 'record:${r['id']}',
              label: '${AppFormat.label(r['friend_name']?.toString())} (${AppFormat.label(r['category']?.toString())}) · Friend Record',
            ))
        .toList();
    List<FriendOptionItem> selectedFriends = [];
    String splitMode = itemsLine.isNotEmpty ? 'items' : 'full';
    final checkedIds = <String, bool>{};
    bool includeOwner = false;
    String payMethod = (exp['payment_method'] ?? 'duitnow').toString();
    if (!_paymentMethods.contains(payMethod)) payMethod = _paymentMethods.first;
    bool tagging = false;
    String errMsg = '';

    await showLedgerModal(
      context: context,
      title: 'Friend Splits & Tags',
      subtitle: '${AppFormat.label(exp['items_name']?.toString())} · ${AppFormat.date(exp['date']?.toString())}',
      maxWidth: 560,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            final p = ctx.palette;

            double previewTotal = AppFormat.toDouble(exp['total_price']);
            if (splitMode == 'items') {
              final picked = itemsLine.where((it) => checkedIds[it['id']?.toString() ?? ''] == true).toList();
              previewTotal = picked.fold(0, (s, it) => s + AppFormat.toDouble(it['total_price']));
            }
            final divisor = (selectedFriends.length + (includeOwner ? 1 : 0)).clamp(1, 999);
            final perFriend = previewTotal / divisor;

            Future<void> searchUsers(String q) async {
              final base = _friendRecords
                  .map((r) => FriendOptionItem(
                        id: 'record:${r['id']}',
                        label: '${AppFormat.label(r['friend_name']?.toString())} (${AppFormat.label(r['category']?.toString())}) · Friend Record',
                      ))
                  .toList();
              if (q.trim().length >= 2) {
                try {
                  final res = await ApiClient.instance
                      .request('/users/friends/search?q=${Uri.encodeQueryComponent(q.trim())}');
                  final users = ((res['friends'] as List?) ?? []).whereType<Map>();
                  for (final u in users) {
                    base.insert(
                      0,
                      FriendOptionItem(
                        id: 'user:${u['id']}',
                        label: '${u['fullName']} (${u['email']}) · Registered Account',
                      ),
                    );
                  }
                } catch (_) {}
              }
              if (ctx.mounted) setModalState(() => friendOptions = base);
            }

            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    LedgerButton(
                      label: 'Pay Full Expense',
                      variant: splitMode == 'full'
                          ? LedgerButtonVariant.primary
                          : LedgerButtonVariant.secondary,
                      onPressed: () => setModalState(() {
                        splitMode = 'full';
                        errMsg = '';
                      }),
                    ),
                    LedgerButton(
                      label: 'Pay Selected Items',
                      icon: LucideIcons.squareCheck,
                      variant: splitMode == 'items'
                          ? LedgerButtonVariant.primary
                          : LedgerButtonVariant.secondary,
                      onPressed: itemsLine.isEmpty
                          ? null
                          : () => setModalState(() {
                                splitMode = 'items';
                                errMsg = '';
                              }),
                    ),
                  ],
                ),
                if (splitMode == 'items' && itemsLine.isNotEmpty) ...[
                  const SizedBox(height: 10),
                  ...itemsLine.map((it) {
                    final id = it['id']?.toString() ?? '';
                    final checked = checkedIds[id] == true;
                    return CheckboxListTile(
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      value: checked,
                      title: Text(
                        '${AppFormat.label(it['items_name']?.toString())} ×${it['quantity']}',
                        style: AppTheme.body(color: p.ink, size: 12.5, weight: FontWeight.w600),
                      ),
                      secondary: Text(
                        AppFormat.currency(it['total_price'], cur),
                        style: AppTheme.mono(color: p.ink, size: 12),
                      ),
                      onChanged: (v) => setModalState(() {
                        checkedIds[id] = v == true;
                        errMsg = '';
                      }),
                    );
                  }),
                ],
                const SizedBox(height: 10),
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: p.surfaceSubtle,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: p.border),
                  ),
                  child: Column(
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text('Original Total', style: AppTheme.body(color: p.inkMuted, size: 12)),
                          Text(AppFormat.currency(previewTotal, cur), style: AppTheme.mono(color: p.ink, size: 13)),
                        ],
                      ),
                      if (divisor > 1) ...[
                        const SizedBox(height: 6),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(
                              'Equal Split (÷ $divisor People)',
                              style: AppTheme.body(color: p.emerald, size: 12, weight: FontWeight.w700),
                            ),
                            Text(
                              '${AppFormat.currency(perFriend, cur)} / person',
                              style: AppTheme.mono(color: p.emerald, size: 13, weight: FontWeight.w800),
                            ),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                const LedgerFieldLabel('Select Friend(s) — Search & Multi-Select *'),
                FriendMultiSelect(
                  options: friendOptions,
                  selected: selectedFriends,
                  onChanged: (next) => setModalState(() {
                    selectedFriends = next;
                    errMsg = '';
                  }),
                  onSearchQueryChange: searchUsers,
                ),
                CheckboxListTile(
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  value: includeOwner,
                  title: Text(
                    'Include me in equal split (Total $divisor people)',
                    style: AppTheme.body(color: p.inkSecondary, size: 12),
                  ),
                  onChanged: (v) => setModalState(() => includeOwner = v == true),
                ),
                const LedgerFieldLabel('Payment Method'),
                LedgerDropdown<String>(
                  value: payMethod,
                  items: _paymentMethods
                      .map((pm) => DropdownMenuItem(value: pm, child: Text(AppFormat.label(pm))))
                      .toList(),
                  onChanged: (v) {
                    if (v != null) setModalState(() => payMethod = v);
                  },
                ),
                LedgerFieldError(errMsg),
                const SizedBox(height: 16),
                Row(
                  mainAxisAlignment: MainAxisAlignment.end,
                  children: [
                    LedgerButton(
                      label: 'Cancel',
                      variant: LedgerButtonVariant.secondary,
                      onPressed: () => Navigator.of(ctx).pop(),
                    ),
                    const SizedBox(width: 8),
                    LedgerButton(
                      label: 'Tag Friend (${AppFormat.currency(perFriend, cur)})',
                      loading: tagging,
                      loadingText: 'Tagging...',
                      onPressed: () async {
                        if (selectedFriends.isEmpty) {
                          setModalState(() => errMsg = 'Please select at least one friend.');
                          return;
                        }
                        final pickedIds = checkedIds.entries
                            .where((e) => e.value)
                            .map((e) => e.key)
                            .toList();
                        if (splitMode == 'items' && pickedIds.isEmpty) {
                          setModalState(() => errMsg = 'Select at least one line item or switch to Full Expense.');
                          return;
                        }
                        setModalState(() => tagging = true);
                        try {
                          final friendsPayload = selectedFriends.map((f) {
                            final parts = f.id.split(':');
                            return {
                              'friend_user_id': parts[0] == 'user' ? parts[1] : null,
                              'friend_record_id': parts[0] == 'record' ? parts[1] : null,
                            };
                          }).toList();
                          final res = await ApiClient.instance.request(
                            '/splits',
                            method: 'POST',
                            body: {
                              'expense_id': exp['id'],
                              'friends': friendsPayload,
                              'split_divisor': divisor,
                              'split_mode': splitMode,
                              'selected_item_ids': splitMode == 'items' ? pickedIds : [],
                              'payment_method': payMethod,
                              'status': 'unpaid',
                            },
                          );
                          if (ctx.mounted) Navigator.of(ctx).pop();
                          if (mounted) {
                            context.read<AlertProvider>().showSuccess(
                                  'Friend Split Created',
                                  res['message']?.toString() ?? 'Tagged.',
                                );
                            await _loadExpenses();
                            if (mounted) await context.read<AuthProvider>().refreshNotificationCount();
                          }
                        } catch (e) {
                          if (mounted) {
                            context.read<AlertProvider>().showError('Tag Friend Failed', e.toString());
                          }
                          if (ctx.mounted) setModalState(() => tagging = false);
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
    );
  }

  Future<void> _openFormModal({Map<String, dynamic>? editing, Map<String, dynamic>? prefill}) async {
    final auth = context.read<AuthProvider>();
    final fx = context.read<FxProvider>();
    final src = editing ?? prefill;
    final isEdit = editing != null;

    final nameCtrl = TextEditingController(text: AppFormat.label(src?['items_name']?.toString()) == '—' ? '' : (src?['items_name'] ?? '').toString());
    final subCtrl = TextEditingController(
        text: src != null && AppFormat.toDouble(src['original_total_price'] ?? src['total_price']) > 0
            ? AppFormat.toDouble(src['original_total_price'] ?? src['total_price']).toString()
            : '');
    final taxRateCtrl = TextEditingController(
        text: src != null && AppFormat.toDouble(src['tax_rate']) > 0 ? src['tax_rate'].toString() : '');
    final extraValCtrl = TextEditingController(
        text: src != null && AppFormat.toDouble(src['extra_charge_value']) > 0
            ? src['extra_charge_value'].toString()
            : '');
    final timeCtrl = TextEditingController(text: (src?['time'] ?? '').toString());
    final notesCtrl = TextEditingController(text: (src?['notes'] ?? '').toString());

    String category = (src?['category'] ?? _categories.first).toString();
    if (!_categories.contains(category)) category = _categories.first;
    String payMethod = (src?['payment_method'] ?? _paymentMethods.first).toString();
    if (!_paymentMethods.contains(payMethod)) payMethod = _paymentMethods.first;
    String date = (src?['date'] ?? AppFormat.todayIso()).toString();
    String currency = (src?['currency'] ?? auth.user?.currency ?? 'MYR').toString().toUpperCase();
    String lhdnTag = (src?['tax_relief_category'] ?? 'none').toString();
    String extraType = src?['extra_charge_type'] == 'percent' ? 'percent' : 'fixed';
    String docImage = (src?['document_image'] ?? '').toString();
    String entrySource = (src?['entry_source'] ?? (prefill != null ? 'voice_whatsapp' : 'manual')).toString();

    bool convertEnabled = (src?['converted_currency']?.toString().isNotEmpty ?? false) &&
        AppFormat.toDouble(src?['converted_total_price']) > 0;
    String convertedCurrency = (src?['converted_currency'] ?? '').toString();
    double convertedRate = AppFormat.toDouble(src?['converted_exchange_rate']);
    double convertedTotal = AppFormat.toDouble(src?['converted_total_price']);

    final rawLines = (src?['items_line'] as List?)?.whereType<Map>().toList() ?? [];
    final itemsLine = rawLines.isNotEmpty
        ? rawLines.map((it) {
            return <String, dynamic>{
              'items_name': (it['items_name'] ?? '').toString(),
              'quantity': AppFormat.toInt(it['quantity'], 1).clamp(1, 99999),
              'unit_price': AppFormat.toDouble(it['unit_price'] ?? it['original_price']),
              'original_price': AppFormat.toDouble(it['original_price'] ?? it['unit_price']),
              'tax': AppFormat.toDouble(it['tax']),
              'total_price': AppFormat.toDouble(it['total_price']),
              'apply_tax': it['apply_tax'] != false,
              'apply_extra_charge': it['apply_extra_charge'] != false,
              'owner_friend_id': (it['owner_friend_id'] ?? '').toString(),
              'owner_name': (it['owner_name'] ?? '').toString(),
            };
          }).toList()
        : <Map<String, dynamic>>[];

    bool saving = false;
    final picker = ImagePicker();
    final allCurrencyCodes = {..._currencies, ...fx.currencies}.toList();

    await showLedgerModal(
      context: context,
      title: isEdit ? 'Edit Expense Record' : 'Add New Expense',
      fullScreen: true,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            final p = ctx.palette;

            final validLines = itemsLine
                .where((it) => (it['items_name'] ?? '').toString().trim().isNotEmpty)
                .toList();
            final taxRateNum = double.tryParse(taxRateCtrl.text.trim()) ?? 0;

            void recalcAllLinesForTaxRate() {
              for (final it in itemsLine) {
                final qty = AppFormat.toInt(it['quantity'], 1).clamp(1, 99999);
                final unit = AppFormat.toDouble(it['unit_price']);
                it['original_price'] = unit;
                final sub = qty * unit;
                if (it['apply_tax'] == false) {
                  it['tax'] = 0.0;
                  it['total_price'] = double.parse(sub.toStringAsFixed(2));
                } else {
                  final tVal = taxRateNum > 0
                      ? double.parse(((sub * taxRateNum) / 100).toStringAsFixed(2))
                      : AppFormat.toDouble(it['tax']);
                  it['tax'] = tVal;
                  it['total_price'] = double.parse((sub + tVal).toStringAsFixed(2));
                }
              }
            }

            final computedOriginal = validLines.isNotEmpty
                ? double.parse(validLines
                    .fold<double>(
                        0,
                        (s, it) =>
                            s +
                            AppFormat.toInt(it['quantity'], 1) *
                                AppFormat.toDouble(it['original_price']))
                    .toStringAsFixed(2))
                : (double.tryParse(subCtrl.text.trim()) ?? 0);

            final taxableSub = validLines.isNotEmpty
                ? validLines
                    .where((it) => it['apply_tax'] != false)
                    .fold<double>(
                        0,
                        (s, it) =>
                            s +
                            AppFormat.toInt(it['quantity'], 1) *
                                AppFormat.toDouble(it['original_price']))
                : computedOriginal;

            final extraSub = validLines.isNotEmpty
                ? validLines
                    .where((it) => it['apply_extra_charge'] != false)
                    .fold<double>(
                        0,
                        (s, it) =>
                            s +
                            AppFormat.toInt(it['quantity'], 1) *
                                AppFormat.toDouble(it['original_price']))
                : computedOriginal;
            final hasAnyExtra = validLines.isEmpty ||
                validLines.any((it) => it['apply_extra_charge'] != false);
            final extraVal = (double.tryParse(extraValCtrl.text.trim()) ?? 0).clamp(0, 999999999);
            final computedExtra = !hasAnyExtra
                ? 0.0
                : extraType == 'percent'
                    ? double.parse(((extraSub * extraVal) / 100).toStringAsFixed(2))
                    : double.parse(extraVal.toStringAsFixed(2));

            final lineTaxSum = validLines
                .where((it) => it['apply_tax'] != false)
                .fold<double>(0, (s, it) => s + AppFormat.toDouble(it['tax']));
            final computedTax = validLines.isNotEmpty
                ? (lineTaxSum > 0
                    ? double.parse(lineTaxSum.toStringAsFixed(2))
                    : (taxRateNum > 0
                        ? double.parse(((taxableSub * taxRateNum) / 100).toStringAsFixed(2))
                        : 0.0))
                : (taxRateNum > 0
                    ? double.parse(((computedOriginal * taxRateNum) / 100).toStringAsFixed(2))
                    : 0.0);
            final computedGrandTotal =
                double.parse((computedOriginal + computedExtra + computedTax).toStringAsFixed(2));

            final docBytes = AppImageUtils.decodeDataUrl(docImage);

            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const LedgerFieldLabel('Items Name *'),
                TextField(
                  controller: nameCtrl,
                  style: AppTheme.body(color: p.ink, size: 13),
                  decoration: const InputDecoration(hintText: 'e.g. Sushi Zanmai Dinner'),
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('Category *'),
                          LedgerDropdown<String>(
                            value: category,
                            items: _categories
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
                          const LedgerFieldLabel('Payment Method *'),
                          LedgerDropdown<String>(
                            value: payMethod,
                            items: _paymentMethods
                                .map((pm) => DropdownMenuItem(value: pm, child: Text(AppFormat.label(pm))))
                                .toList(),
                            onChanged: (v) {
                              if (v != null) setModalState(() => payMethod = v);
                            },
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('Date *'),
                          LedgerDateField(
                            value: date,
                            onChanged: (v) => setModalState(() => date = v),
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
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('Currency (Live FX)'),
                          LedgerDropdown<String>(
                            value: currency,
                            items: allCurrencyCodes
                                .map((c) => DropdownMenuItem(value: c, child: Text(c)))
                                .toList(),
                            onChanged: (v) {
                              if (v != null) setModalState(() => currency = v);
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
                          const LedgerFieldLabel('LHDN Tax Relief Tag'),
                          LedgerDropdown<String>(
                            value: _lhdnTags.any((t) => t['tag_key'] == lhdnTag)
                                ? lhdnTag
                                : _lhdnTags.first['tag_key'].toString(),
                            items: _lhdnTags
                                .map((t) => DropdownMenuItem(
                                      value: t['tag_key'].toString(),
                                      child: Text(
                                        t['label'].toString(),
                                        overflow: TextOverflow.ellipsis,
                                      ),
                                    ))
                                .toList(),
                            onChanged: (v) {
                              if (v != null) setModalState(() => lhdnTag = v);
                            },
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 14),

                // Items Line Section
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
                              'Items Line (Optional — Qty · Unit Price · Tax · Split)',
                              style: AppTheme.body(color: p.ink, size: 12, weight: FontWeight.w700),
                            ),
                          ),
                          LedgerButton(
                            label: 'Add Item',
                            icon: LucideIcons.plus,
                            variant: LedgerButtonVariant.secondary,
                            padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 6),
                            fontSize: 11,
                            onPressed: () => setModalState(() {
                              itemsLine.add({
                                'items_name': '',
                                'quantity': 1,
                                'unit_price': 0.0,
                                'original_price': 0.0,
                                'tax': 0.0,
                                'total_price': 0.0,
                                'apply_tax': true,
                                'apply_extra_charge': true,
                                'owner_friend_id': '',
                                'owner_name': '',
                              });
                            }),
                          ),
                        ],
                      ),
                      if (itemsLine.isNotEmpty) ...[
                        const SizedBox(height: 10),
                        ...itemsLine.asMap().entries.map((entry) {
                          final idx = entry.key;
                          final it = entry.value;
                          final applyTax = it['apply_tax'] != false;
                          final applyExtra = it['apply_extra_charge'] != false;

                          return Container(
                            margin: const EdgeInsets.only(bottom: 10),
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
                                        style: AppTheme.body(color: p.ink, size: 12.5),
                                        decoration: const InputDecoration(
                                          labelText: 'Item Name',
                                          hintText: 'e.g. Food A',
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 6),
                                    IconButton(
                                      onPressed: () => setModalState(() => itemsLine.removeAt(idx)),
                                      icon: Icon(LucideIcons.trash2, size: 15, color: p.red),
                                      visualDensity: VisualDensity.compact,
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 8),
                                Row(
                                  children: [
                                    SizedBox(
                                      width: 68,
                                      child: TextFormField(
                                        initialValue: it['quantity'].toString(),
                                        keyboardType: TextInputType.number,
                                        onChanged: (v) => setModalState(() {
                                          it['quantity'] = (int.tryParse(v) ?? 1).clamp(1, 99999);
                                          recalcAllLinesForTaxRate();
                                        }),
                                        style: AppTheme.mono(color: p.ink, size: 12),
                                        decoration: const InputDecoration(labelText: 'Qty'),
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: TextFormField(
                                        initialValue: AppFormat.toDouble(it['unit_price']) > 0
                                            ? it['unit_price'].toString()
                                            : '',
                                        keyboardType:
                                            const TextInputType.numberWithOptions(decimal: true),
                                        onChanged: (v) => setModalState(() {
                                          it['unit_price'] = double.tryParse(v) ?? 0;
                                          it['original_price'] = it['unit_price'];
                                          recalcAllLinesForTaxRate();
                                        }),
                                        style: AppTheme.mono(color: p.ink, size: 12),
                                        decoration: const InputDecoration(labelText: 'Unit Price'),
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
                                        decoration: BoxDecoration(
                                          color: p.surfaceSubtle,
                                          borderRadius: BorderRadius.circular(10),
                                          border: Border.all(color: p.border),
                                        ),
                                        child: Text(
                                          'Total: ${AppFormat.toDouble(it['total_price']).toStringAsFixed(2)}',
                                          style: AppTheme.mono(color: p.ink, size: 11.5),
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 8),
                                LedgerDropdown<String>(
                                  value: (it['owner_friend_id'] ?? '').toString(),
                                  items: [
                                    const DropdownMenuItem(value: '', child: Text('Belongs To: Me (Self)')),
                                    ..._friendRecords.map((fr) => DropdownMenuItem(
                                          value: fr['id'].toString(),
                                          child: Text('Friend: ${fr['friend_name']}'),
                                        )),
                                  ],
                                  onChanged: (v) => setModalState(() {
                                    it['owner_friend_id'] = v ?? '';
                                    final found = _friendRecords.cast<Map<String, dynamic>?>().firstWhere(
                                          (f) => f?['id']?.toString() == v,
                                          orElse: () => null,
                                        );
                                    it['owner_name'] = found?['friend_name']?.toString() ?? '';
                                  }),
                                ),
                                const SizedBox(height: 8),
                                Wrap(
                                  spacing: 8,
                                  runSpacing: 6,
                                  children: [
                                    InkWell(
                                      borderRadius: BorderRadius.circular(999),
                                      onTap: () => setModalState(() {
                                        it['apply_tax'] = !applyTax;
                                        recalcAllLinesForTaxRate();
                                      }),
                                      child: LedgerBadge(
                                        text: applyTax
                                            ? 'Tax ON (+${AppFormat.currency(it['tax'], currency)})'
                                            : 'Tax OFF',
                                        bg: applyTax ? p.emeraldBg : p.surfaceElevated,
                                        fg: applyTax ? p.emerald : p.inkMuted,
                                        border: applyTax ? p.emeraldBorder : p.border,
                                      ),
                                    ),
                                    InkWell(
                                      borderRadius: BorderRadius.circular(999),
                                      onTap: () => setModalState(() {
                                        it['apply_extra_charge'] = !applyExtra;
                                      }),
                                      child: LedgerBadge(
                                        text: applyExtra ? 'Extra Charge ON' : 'Extra Charge OFF',
                                        bg: applyExtra ? p.indigoBg : p.surfaceElevated,
                                        fg: applyExtra ? p.indigo : p.inkMuted,
                                        border: applyExtra ? p.indigoBorder : p.border,
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          );
                        }),
                      ],
                    ],
                  ),
                ),
                const SizedBox(height: 14),

                // Subtotal, Extra Charge & Tax (%) Summary
                Container(
                  padding: const EdgeInsets.all(13),
                  decoration: BoxDecoration(
                    color: p.surfaceSubtle,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: p.border),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      LedgerFieldLabel(
                        'Subtotal ($currency) ${validLines.isEmpty ? '*' : '(Auto from Items)'}',
                      ),
                      if (validLines.isEmpty)
                        TextField(
                          controller: subCtrl,
                          keyboardType: const TextInputType.numberWithOptions(decimal: true),
                          onChanged: (_) => setModalState(() {}),
                          style: AppTheme.mono(color: p.ink, size: 13),
                          decoration: const InputDecoration(hintText: '0.00'),
                        )
                      else
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                          decoration: BoxDecoration(
                            color: p.surface,
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: p.border),
                          ),
                          child: Text(
                            AppFormat.currency(computedOriginal, currency),
                            style: AppTheme.mono(color: p.ink, size: 13),
                          ),
                        ),
                      const SizedBox(height: 10),
                      Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const LedgerFieldLabel('Extra Charge (Service/Delivery)'),
                                Row(
                                  children: [
                                    SizedBox(
                                      width: 78,
                                      child: LedgerDropdown<String>(
                                        value: extraType,
                                        items: [
                                          DropdownMenuItem(value: 'fixed', child: Text(currency)),
                                          const DropdownMenuItem(value: 'percent', child: Text('%')),
                                        ],
                                        onChanged: (v) {
                                          if (v != null) setModalState(() => extraType = v);
                                        },
                                      ),
                                    ),
                                    const SizedBox(width: 6),
                                    Expanded(
                                      child: TextField(
                                        controller: extraValCtrl,
                                        keyboardType:
                                            const TextInputType.numberWithOptions(decimal: true),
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
                          SizedBox(
                            width: 100,
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const LedgerFieldLabel('Tax (%)'),
                                TextField(
                                  controller: taxRateCtrl,
                                  keyboardType:
                                      const TextInputType.numberWithOptions(decimal: true),
                                  onChanged: (_) => setModalState(() {
                                    recalcAllLinesForTaxRate();
                                  }),
                                  style: AppTheme.mono(color: p.ink, size: 12.5),
                                  decoration: const InputDecoration(hintText: '0', suffixText: '%'),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 10),
                      Divider(color: p.border),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            'Tax: ${AppFormat.currency(computedTax, currency)} · Extra: ${AppFormat.currency(computedExtra, currency)}',
                            style: AppTheme.body(color: p.inkMuted, size: 11.5),
                          ),
                          Text(
                            'Total: ${AppFormat.currency(computedGrandTotal, currency)}',
                            style: AppTheme.mono(color: p.ink, size: 14, weight: FontWeight.w800),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),

                // Global Live FX Auto Converter
                CurrencyConverterBox(
                  sourceCurrency: currency,
                  amount: computedGrandTotal,
                  enabled: convertEnabled,
                  targetCurrency: convertedCurrency,
                  defaultTargetCurrency: auth.user?.currency ?? 'MYR',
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

                // Document Image attach / view / download
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const LedgerFieldLabel('Document Image'),
                    Wrap(
                      spacing: 6,
                      children: [
                        LedgerButton(
                          label: docImage.isEmpty ? 'Upload' : 'Replace',
                          icon: LucideIcons.upload,
                          variant: LedgerButtonVariant.secondary,
                          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                          fontSize: 11,
                          onPressed: () async {
                            final picked =
                                await picker.pickImage(source: ImageSource.gallery, imageQuality: 85);
                            if (picked == null) return;
                            final bytes = await picked.readAsBytes();
                            final dataUrl = await AppImageUtils.bytesToCompressedDataUrl(bytes);
                            if (ctx.mounted && dataUrl.isNotEmpty) {
                              setModalState(() => docImage = dataUrl);
                            }
                          },
                        ),
                        if (docImage.isNotEmpty) ...[
                          LedgerButton(
                            label: 'View',
                            icon: LucideIcons.eye,
                            variant: LedgerButtonVariant.secondary,
                            padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                            fontSize: 11,
                            onPressed: () => showDocumentImageLightbox(
                              context: ctx,
                              src: docImage,
                              title: 'Document Image',
                            ),
                          ),
                          LedgerButton(
                            label: 'Remove',
                            variant: LedgerButtonVariant.danger,
                            padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                            fontSize: 11,
                            onPressed: () => setModalState(() => docImage = ''),
                          ),
                        ],
                      ],
                    ),
                  ],
                ),
                if (docBytes != null) ...[
                  const SizedBox(height: 6),
                  ClipRRect(
                    borderRadius: BorderRadius.circular(10),
                    child: Image.memory(docBytes, height: 150, fit: BoxFit.contain),
                  ),
                ],
                const SizedBox(height: 12),

                const LedgerFieldLabel('Notes'),
                TextField(
                  controller: notesCtrl,
                  maxLines: 5,
                  style: AppTheme.body(color: p.ink, size: 12.5),
                  decoration: const InputDecoration(
                    hintText: 'Optional Notes (e.g. [Merchant Info], [Receipt Details])...',
                  ),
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
                      label: isEdit ? 'Update Expense' : 'Save Expense',
                      loading: saving,
                      loadingText: isEdit ? 'Updating...' : 'Saving...',
                      onPressed: () async {
                        final alert = context.read<AlertProvider>();
                        if (nameCtrl.text.trim().isEmpty) {
                          alert.showError('Please Check Your Expense Form', 'Please enter a name for this expense.');
                          return;
                        }
                        if (date.isEmpty) {
                          alert.showError('Please Check Your Expense Form', 'Please pick a date.');
                          return;
                        }
                        if (computedGrandTotal <= 0) {
                          alert.showError(
                            'Please Check Your Expense Form',
                            'Please enter a Subtotal greater than 0, or add at least one item in Items Line.',
                          );
                          return;
                        }

                        setModalState(() => saving = true);
                        try {
                          final payload = {
                            'items_name': nameCtrl.text.trim().toLowerCase(),
                            'category': category.toLowerCase(),
                            'date': date,
                            'time': timeCtrl.text.trim(),
                            'payment_method': payMethod.toLowerCase(),
                            'entry_source': entrySource.toLowerCase(),
                            'currency': currency,
                            'tax_relief_category': lhdnTag,
                            'original_total_price': computedOriginal,
                            'tax_rate': taxRateNum,
                            'total_tax': computedTax,
                            'extra_charge_type': extraType,
                            'extra_charge_value': extraVal,
                            'extra_charge_amount': computedExtra,
                            'total_price': computedGrandTotal,
                            'converted_currency': convertEnabled ? convertedCurrency : '',
                            'converted_exchange_rate': convertEnabled ? convertedRate : 0,
                            'converted_total_price': convertEnabled ? convertedTotal : 0,
                            'notes': notesCtrl.text.trim(),
                            'document_image': docImage,
                            'items_line': validLines
                                .map((it) => {
                                      'items_name': it['items_name'].toString().trim().toLowerCase(),
                                      'quantity': AppFormat.toInt(it['quantity'], 1).clamp(1, 99999),
                                      'unit_price': AppFormat.toDouble(it['unit_price']),
                                      'original_price': AppFormat.toDouble(it['original_price']),
                                      'tax': it['apply_tax'] == false ? 0 : AppFormat.toDouble(it['tax']),
                                      'total_price': AppFormat.toDouble(it['total_price']),
                                      'apply_tax': it['apply_tax'] != false,
                                      'apply_extra_charge': it['apply_extra_charge'] != false,
                                      'owner_friend_id': (it['owner_friend_id'] ?? '').toString().isNotEmpty
                                          ? it['owner_friend_id']
                                          : null,
                                      'owner_name': (it['owner_name'] ?? '').toString(),
                                    })
                                .toList(),
                          };
                          final res = isEdit
                              ? await ApiClient.instance
                                  .request('/expenses/${editing['id']}', method: 'PUT', body: payload)
                              : await ApiClient.instance
                                  .request('/expenses', method: 'POST', body: payload);
                          if (ctx.mounted) Navigator.of(ctx).pop();
                          if (mounted) {
                            alert.showSuccess(
                              isEdit ? 'Expense Updated' : 'Expense Added',
                              res['message']?.toString() ?? 'Saved.',
                            );
                            await _loadExpenses();
                            if (mounted) await context.read<AuthProvider>().refreshNotificationCount();
                          }
                        } catch (e) {
                          alert.showError('Save Failed', e.toString());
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
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final auth = context.watch<AuthProvider>();
    final cur = auth.user?.currency ?? 'MYR';

    return AppShell(
      title: 'Expense Tracker',
      subtitle: 'Full Expense Ledger With Items Line, AI Document Scan & Splits',
      currentRoute: AppRoutes.expenses,
      requiredPageKey: 'expenses',
      child: RefreshIndicator(
        onRefresh: () => _loadExpenses(showToast: true),
        child: ListView(
          padding: const EdgeInsets.all(14),
          children: [
            FilterBar(
              searchController: _searchCtrl,
              onSearchChanged: (_) {
                _page = 1;
                _loadExpenses();
              },
              searchPlaceholder: 'Search Items Name, Payment Method, Notes...',
              startDate: _startDate,
              onStartDateChanged: (v) {
                setState(() {
                  _startDate = v;
                  _page = 1;
                });
                _loadExpenses();
              },
              endDate: _endDate,
              onEndDateChanged: (v) {
                setState(() {
                  _endDate = v;
                  _page = 1;
                });
                _loadExpenses();
              },
              status: _categoryFilter,
              onStatusChanged: (v) {
                setState(() {
                  _categoryFilter = v;
                  _page = 1;
                });
                _loadExpenses();
              },
              statusLabel: 'Category',
              statusOptions: [
                const FilterOptionItem(value: 'all', label: 'All'),
                ..._categories.map((c) => FilterOptionItem(value: c, label: AppFormat.label(c))),
              ],
              onReset: () {
                setState(() {
                  _searchCtrl.clear();
                  _categoryFilter = 'all';
                  _startDate = '';
                  _endDate = '';
                  _page = 1;
                });
                _loadExpenses();
              },
              onRefresh: () => _loadExpenses(showToast: true),
              refreshing: _refreshing,
              bottomLeftSlot: Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  LedgerButton(
                    label: 'Add Expense',
                    icon: LucideIcons.plus,
                    onPressed: () => _openFormModal(),
                  ),
                  LedgerButton(
                    label: 'AI Document Scan',
                    icon: LucideIcons.camera,
                    variant: LedgerButtonVariant.secondary,
                    onPressed: () => showAiDocumentScanModal(
                      context: context,
                      mode: 'expense',
                      currency: cur,
                      categories: _categories,
                      paymentMethods: _paymentMethods,
                      onQuotaUpdated: () => auth.refreshUser(),
                      onSubmitted: () async {
                        await _loadExpenses();
                        await auth.refreshNotificationCount();
                      },
                    ),
                  ),
                  LedgerButton(
                    label: 'Voice / WhatsApp Log',
                    icon: LucideIcons.mic,
                    variant: LedgerButtonVariant.secondary,
                    onPressed: () => showVoiceQuickLogModal(
                      context: context,
                      entryType: 'expense',
                      onSaved: () {
                        _loadExpenses();
                        auth.refreshNotificationCount();
                      },
                      onFillForm: (parsed) => _openFormModal(prefill: parsed),
                    ),
                  ),
                  LedgerButton(
                    label: 'Set Auto Expense',
                    icon: LucideIcons.repeat,
                    variant: LedgerButtonVariant.secondary,
                    onPressed: () => showAutoScheduleModal(
                      context: context,
                      moduleType: 'expense',
                      onChanged: () {
                        _loadExpenses();
                        auth.refreshNotificationCount();
                      },
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),

            LedgerCard(
              child: _loading
                  ? const Padding(
                      padding: EdgeInsets.all(36),
                      child: Center(child: CircularProgressIndicator()),
                    )
                  : _expenses.isEmpty
                      ? Padding(
                          padding: const EdgeInsets.all(36),
                          child: Text(
                            'No Expense Records Found.',
                            textAlign: TextAlign.center,
                            style: AppTheme.body(color: p.inkMuted, size: 13),
                          ),
                        )
                      : Column(
                          children: [
                            ..._expenses.asMap().entries.map((entry) {
                              final idx = entry.key;
                              final exp = entry.value;
                              final expCur = (exp['currency'] ?? 'MYR').toString();
                              final lineCount = ((exp['items_line'] as List?) ?? []).length;
                              final taggedTot = AppFormat.toDouble(exp['tagged_total']);
                              final netShare = AppFormat.toDouble(exp['net_my_expense'] ?? exp['total_price']);

                              return Container(
                                padding: const EdgeInsets.all(14),
                                decoration: BoxDecoration(
                                  border: Border(bottom: BorderSide(color: p.borderSubtle)),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          '#${(_page - 1) * _limit + idx + 1}',
                                          style: AppTheme.mono(color: p.inkMuted, size: 11.5),
                                        ),
                                        const SizedBox(width: 8),
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment: CrossAxisAlignment.start,
                                            children: [
                                              Text(
                                                AppFormat.label(exp['items_name']?.toString()),
                                                style: AppTheme.display(
                                                  color: p.ink,
                                                  size: 14,
                                                  weight: FontWeight.w700,
                                                ),
                                              ),
                                              const SizedBox(height: 4),
                                              Wrap(
                                                spacing: 6,
                                                runSpacing: 4,
                                                children: [
                                                  LedgerBadge(text: AppFormat.label(exp['category']?.toString())),
                                                  LedgerBadge(text: AppFormat.label(exp['payment_method']?.toString())),
                                                  if (lineCount > 0) LedgerBadge(text: '$lineCount Item(s)'),
                                                  if ((exp['tax_relief_category'] ?? 'none') != 'none')
                                                    LedgerBadge(
                                                      text: 'LHDN: ${exp['tax_relief_category']}',
                                                      bg: p.emeraldBg,
                                                      fg: p.emerald,
                                                      border: p.emeraldBorder,
                                                    ),
                                                ],
                                              ),
                                            ],
                                          ),
                                        ),
                                        const SizedBox(width: 8),
                                        Column(
                                          crossAxisAlignment: CrossAxisAlignment.end,
                                          children: [
                                            Text(
                                              AppFormat.currency(
                                                taggedTot > 0 ? netShare : exp['total_price'],
                                                expCur,
                                              ),
                                              style: AppTheme.mono(
                                                color: p.ink,
                                                size: 14,
                                                weight: FontWeight.w800,
                                              ),
                                            ),
                                            if (taggedTot > 0)
                                              Text(
                                                'Bill: ${AppFormat.currency(exp['total_price'], expCur)}',
                                                style: AppTheme.body(color: p.inkMuted, size: 10.5),
                                              ),
                                            if ((exp['converted_currency'] ?? '').toString().isNotEmpty &&
                                                AppFormat.toDouble(exp['converted_total_price']) > 0)
                                              Text(
                                                '≈ ${AppFormat.currency(exp['converted_total_price'], exp['converted_currency'].toString())}',
                                                style: AppTheme.mono(color: p.sky, size: 10.5),
                                              ),
                                          ],
                                        ),
                                      ],
                                    ),
                                    const SizedBox(height: 8),
                                    Row(
                                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                      children: [
                                        Text(
                                          '${AppFormat.date(exp['date']?.toString())} · ${AppFormat.label(exp['entry_source']?.toString())}',
                                          style: AppTheme.mono(color: p.inkMuted, size: 11),
                                        ),
                                        Wrap(
                                          spacing: 6,
                                          children: [
                                            LedgerButton(
                                              label: 'Split',
                                              icon: LucideIcons.users,
                                              padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                                              fontSize: 11,
                                              onPressed: () => _openSplitModal(exp),
                                            ),
                                            LedgerButton(
                                              label: 'View',
                                              icon: LucideIcons.eye,
                                              variant: LedgerButtonVariant.secondary,
                                              padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                                              fontSize: 11,
                                              onPressed: () => _openViewModal(exp),
                                            ),
                                            InkWell(
                                              borderRadius: BorderRadius.circular(8),
                                              onTap: () => _openFormModal(editing: exp),
                                              child: Container(
                                                padding: const EdgeInsets.all(6),
                                                decoration: BoxDecoration(
                                                  color: p.surfaceSubtle,
                                                  borderRadius: BorderRadius.circular(8),
                                                  border: Border.all(color: p.border),
                                                ),
                                                child: Icon(LucideIcons.pencil, size: 14, color: p.inkSecondary),
                                              ),
                                            ),
                                            InkWell(
                                              borderRadius: BorderRadius.circular(8),
                                              onTap: () => _deleteExpense(exp),
                                              child: Container(
                                                padding: const EdgeInsets.all(6),
                                                decoration: BoxDecoration(
                                                  color: p.redBg,
                                                  borderRadius: BorderRadius.circular(8),
                                                  border: Border.all(color: p.redBorder),
                                                ),
                                                child: Icon(LucideIcons.trash2, size: 14, color: p.red),
                                              ),
                                            ),
                                          ],
                                        ),
                                      ],
                                    ),
                                  ],
                                ),
                              );
                            }),
                            PaginationBar(
                              page: _page,
                              totalPages: _totalPages,
                              totalItems: _total,
                              pageSize: _limit,
                              onPageChange: (next) {
                                setState(() => _page = next);
                                _loadExpenses();
                              },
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
