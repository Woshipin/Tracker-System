import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/alert_provider.dart';
import '../../core/providers/auth_provider.dart';
import '../../core/providers/language_provider.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../core/utils/image_utils.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/filter_bar.dart';
import '../../shared/widgets/friend_multi_select.dart';
import '../../shared/widgets/ledger_ui.dart';
import '../../shared/widgets/pagination_bar.dart';

/// Friend Splits & Tags screen mirroring frontend/src/app/splits/page.tsx:
/// - 7+ day Overdue Unpaid Friend Splits red alert banner with View / Remind / Mark Paid
/// - Tabs: Friends Owe Me & Tagged To Me
/// - Add Split modal supporting Full Expense, Custom Exact Amounts, and Selected Line Items
/// - DuitNow EMVCo QR & Shareable Payment Link modal (Copy Link, WhatsApp Remind, Open In-App Pay Page)
/// - Full Edit, View, Mark Paid / Pay & Notify, Remind, and Delete
class SplitsScreen extends StatefulWidget {
  const SplitsScreen({super.key});

  @override
  State<SplitsScreen> createState() => _SplitsScreenState();
}

class _SplitsScreenState extends State<SplitsScreen> {
  static const List<String> _paymentMethods = [
    'cash',
    'card',
    'duitnow',
    'bank_transfer',
    'e_wallet',
    'other',
  ];

  String _tab = 'owed_to_me'; // 'owed_to_me' | 'tagged_to_me'
  List<Map<String, dynamic>> _splits = [];
  List<Map<String, dynamic>> _overdueSplits = [];
  int _owedCount = 0;
  int _taggedCount = 0;
  int _page = 1;
  int _totalPages = 1;
  int _totalItems = 0;
  final int _limit = 25;

  bool _loading = true;
  bool _refreshing = false;
  String? _busyId;
  String? _highlightedId;

  final _searchCtrl = TextEditingController();
  Timer? _debounce;
  String _debouncedSearch = '';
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
      _loadSplits(false);
      _ledgerSub = context.read<AuthProvider>().onLedgerUpdated.listen((modules) {
        if (modules.isEmpty || modules.contains('splits')) {
          _loadSplits(false);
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

  Future<void> _loadSplits(bool showToast) async {
    final auth = context.read<AuthProvider>();
    if (!auth.canAccessPage('splits')) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    if (showToast && mounted) setState(() => _refreshing = true);
    try {
      final params = <String, String>{
        'tab': _tab,
        'page': '$_page',
        'limit': '$_limit',
      };
      if (_debouncedSearch.trim().isNotEmpty) params['search'] = _debouncedSearch.trim();
      if (_statusFilter != 'all') params['status'] = _statusFilter;
      if (_startDate.isNotEmpty) params['startDate'] = _startDate;
      if (_endDate.isNotEmpty) params['endDate'] = _endDate;

      final qs = Uri(queryParameters: params).query;
      final res = await ApiClient.instance.get('/splits?$qs');
      final list = (res['splits'] as List? ?? []).cast<Map<String, dynamic>>();
      final overdue = (res['overdue_splits'] as List? ?? []).cast<Map<String, dynamic>>();
      final counts = (res['counts'] as Map?) ?? {};
      final pag = (res['pagination'] as Map?) ?? {};

      if (mounted) {
        setState(() {
          _splits = list;
          _overdueSplits = overdue;
          _owedCount = AppFormat.toInt(counts['owed_to_me']);
          _taggedCount = AppFormat.toInt(counts['tagged_to_me']);
          _totalItems = AppFormat.toInt(pag['total'], list.length);
          _page = AppFormat.toInt(pag['page'], _page);
          _totalPages = AppFormat.toInt(pag['total_pages'], 1).clamp(1, 9999);
        });
      }
      if (showToast && mounted) {
        context.read<AlertProvider>().showSuccess('Friend Splits Refreshed', 'Latest Split Records Loaded.');
      }
    } catch (err) {
      if (mounted) {
        context.read<AlertProvider>().showError('Failed To Load Friend Splits', err.toString());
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
      _loadSplits(false);
    });
  }

  Future<void> _handlePaySplit(String splitId) async {
    if (_busyId != null) return;
    setState(() => _busyId = splitId);
    try {
      final res = await ApiClient.instance.post(
        '/splits/$splitId/pay',
        body: {'payment_note': 'Paid Via Tracker System App'},
      );
      if (mounted) {
        context.read<AlertProvider>().showSuccess(
              'Payment Confirmed & Notified',
              res['message']?.toString() ?? 'Marked as paid.',
            );
        await _loadSplits(false);
        if (mounted) await context.read<AuthProvider>().refreshNotificationCount();
      }
    } catch (err) {
      if (mounted) context.read<AlertProvider>().showError('Payment Update Failed', err.toString());
    } finally {
      if (mounted) setState(() => _busyId = null);
    }
  }

  Future<void> _handleRemind(String splitId) async {
    if (_busyId != null) return;
    setState(() => _busyId = splitId);
    try {
      final res = await ApiClient.instance.post('/splits/$splitId/remind');
      if (mounted) {
        context.read<AlertProvider>().showSuccess(
              'Reminder Sent',
              res['message']?.toString() ?? 'Payment reminder sent.',
            );
      }
    } catch (err) {
      if (mounted) context.read<AlertProvider>().showError('Reminder Failed', err.toString());
    } finally {
      if (mounted) setState(() => _busyId = null);
    }
  }

  Future<void> _openShareQrModal(String splitId) async {
    Map<String, dynamic>? qrKit;
    String? errorMsg;
    bool loading = true;

    showLedgerModal(
      context: context,
      title: 'DuitNow QR & Shareable Payment Link',
      maxWidth: 460,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            if (loading && qrKit == null && errorMsg == null) {
              ApiClient.instance.get('/splits/$splitId/share-qr').then((res) {
                if (ctx.mounted) {
                  setModalState(() {
                    qrKit = res;
                    loading = false;
                  });
                }
              }).catchError((err) {
                if (ctx.mounted) {
                  setModalState(() {
                    errorMsg = err.toString();
                    loading = false;
                  });
                }
              });
            }

            final p = ctx.palette;
            if (loading) {
              return Padding(
                padding: const EdgeInsets.symmetric(vertical: 36),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const CircularProgressIndicator(strokeWidth: 2.2),
                    const SizedBox(height: 12),
                    Text(
                      'Generating DuitNow EMVCo QR Code...',
                      style: AppTheme.body(color: p.inkMuted, size: 12),
                    ),
                  ],
                ),
              );
            }
            if (errorMsg != null || qrKit == null) {
              return Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(errorMsg ?? 'DuitNow QR Failed', style: AppTheme.body(color: p.red, size: 12.5)),
                  const SizedBox(height: 12),
                  LedgerButton(
                    label: 'Close',
                    variant: LedgerButtonVariant.secondary,
                    onPressed: () => Navigator.of(ctx).pop(),
                  ),
                ],
              );
            }

            final split = (qrKit!['split'] as Map?) ?? {};
            final qrBytes = AppImageUtils.decodeDataUrl(qrKit!['qr_data_url']?.toString());
            final shareUrl = qrKit!['share_url']?.toString() ?? '';
            final whatsappUrl = qrKit!['whatsapp_url']?.toString() ?? '';
            final shareToken = qrKit!['share_token']?.toString() ??
                (shareUrl.contains('/pay/') ? shareUrl.split('/pay/').last.split('?').first : '');

            return Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.center,
              children: [
                Text(
                  '${AppFormat.label(split['friend_name'])} · ${AppFormat.label(split['items_name'])}',
                  textAlign: TextAlign.center,
                  style: AppTheme.display(color: p.ink, size: 14, weight: FontWeight.w700),
                ),
                const SizedBox(height: 4),
                Text(
                  AppFormat.currency(split['total_price'], (split['currency'] ?? 'MYR').toString()),
                  style: AppTheme.mono(color: p.ink, size: 22, weight: FontWeight.w800),
                ),
                const SizedBox(height: 4),
                Text(
                  'DuitNow ID: ${qrKit!['duitnow_id'] ?? '-'} · Ref: ${qrKit!['reference'] ?? '-'}',
                  textAlign: TextAlign.center,
                  style: AppTheme.mono(color: p.inkMuted, size: 11),
                ),
                const SizedBox(height: 14),
                if (qrBytes != null)
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: p.borderStrong),
                    ),
                    child: Image.memory(qrBytes, width: 200, height: 200, fit: BoxFit.contain),
                  ),
                const SizedBox(height: 12),
                if (shareUrl.isNotEmpty)
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: p.surfaceSubtle,
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: p.border),
                    ),
                    child: SelectableText(
                      shareUrl,
                      style: AppTheme.mono(color: p.inkSecondary, size: 11),
                    ),
                  ),
                const SizedBox(height: 14),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  alignment: WrapAlignment.center,
                  children: [
                    LedgerButton(
                      label: 'Copy Pay Link',
                      icon: LucideIcons.copy,
                      variant: LedgerButtonVariant.secondary,
                      onPressed: shareUrl.isEmpty
                          ? null
                          : () async {
                              await Clipboard.setData(ClipboardData(text: shareUrl));
                              if (mounted) {
                                context.read<AlertProvider>().showSuccess(
                                      'Link Copied',
                                      'Public DuitNow Payment Link Copied To Clipboard.',
                                    );
                              }
                            },
                    ),
                    LedgerButton(
                      label: 'WhatsApp Remind',
                      icon: LucideIcons.share2,
                      onPressed: whatsappUrl.isEmpty
                          ? null
                          : () => launchUrl(Uri.parse(whatsappUrl), mode: LaunchMode.externalApplication),
                    ),
                    LedgerButton(
                      label: 'Open Page',
                      icon: LucideIcons.externalLink,
                      variant: LedgerButtonVariant.secondary,
                      onPressed: () {
                        Navigator.of(ctx).pop();
                        if (shareToken.isNotEmpty) {
                          Navigator.of(context).pushNamed('${AppRoutes.publicPay}/$shareToken');
                        } else if (shareUrl.isNotEmpty) {
                          launchUrl(Uri.parse(shareUrl), mode: LaunchMode.externalApplication);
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

  void _openViewSplitModal(Map<String, dynamic> sp) {
    final currency = (sp['currency'] ?? 'MYR').toString();
    final itemsLine = (sp['items_line'] as List? ?? []).cast<Map<String, dynamic>>();
    final divisor = AppFormat.toInt(sp['split_divisor'], 1);

    showLedgerModal(
      context: context,
      title: 'Friend Split Details',
      subtitle: '${AppFormat.label(sp['friend_name'])} · ${AppFormat.label(sp['items_name'])}',
      maxWidth: 640,
      builder: (ctx) {
        final p = ctx.palette;
        Widget metaRow(String k, String v, {bool bold = false}) => Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(k, style: AppTheme.body(color: p.inkMuted, size: 12)),
                  const SizedBox(width: 10),
                  Flexible(
                    child: Text(
                      v,
                      textAlign: TextAlign.right,
                      style: AppTheme.body(color: p.ink, size: 12, weight: bold ? FontWeight.w700 : FontWeight.w500),
                    ),
                  ),
                ],
              ),
            );

        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: p.surfaceSubtle,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: p.border),
              ),
              child: Column(
                children: [
                  metaRow('Friend Name', AppFormat.label(sp['friend_name']), bold: true),
                  metaRow('Category', AppFormat.label(sp['category'])),
                  metaRow('Payment Date & Time', '${AppFormat.date(sp['payment_date'])} · ${AppFormat.time(sp['time'])}'),
                  metaRow('Payment Method', AppFormat.label(sp['payment_method'])),
                  metaRow('Status', AppFormat.label(sp['status']), bold: true),
                  metaRow(
                    'Split Mode',
                    sp['split_mode'] == 'full'
                        ? 'Full Expense'
                        : sp['split_mode'] == 'custom'
                            ? 'Custom Amount'
                            : 'Selected Items Line',
                  ),
                ],
              ),
            ),
            if (itemsLine.isNotEmpty) ...[
              const SizedBox(height: 14),
              Text('Items Line', style: AppTheme.display(color: p.ink, size: 13, weight: FontWeight.w700)),
              const SizedBox(height: 6),
              Container(
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: p.border),
                ),
                child: Column(
                  children: itemsLine.asMap().entries.map((entry) {
                    final idx = entry.key;
                    final it = entry.value;
                    return Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        border: idx > 0 ? Border(top: BorderSide(color: p.borderSubtle)) : null,
                      ),
                      child: Row(
                        children: [
                          Text('${idx + 1}.', style: AppTheme.mono(color: p.inkMuted, size: 11.5)),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  AppFormat.label(it['items_name']),
                                  style: AppTheme.body(color: p.ink, size: 12, weight: FontWeight.w600),
                                ),
                                Text(
                                  'Qty ${it['quantity']} · Unit ${AppFormat.currency(it['original_price'], currency)} · Tax ${AppFormat.currency(it['tax'], currency)}',
                                  style: AppTheme.mono(color: p.inkMuted, size: 10.5),
                                ),
                              ],
                            ),
                          ),
                          Text(
                            AppFormat.currency(it['total_price'], currency),
                            style: AppTheme.mono(color: p.ink, size: 12, weight: FontWeight.w700),
                          ),
                        ],
                      ),
                    );
                  }).toList(),
                ),
              ),
            ],
            const SizedBox(height: 14),
            Divider(height: 1, color: p.border),
            const SizedBox(height: 10),
            metaRow('Original Total Price', AppFormat.currency(sp['original_total_price'], currency)),
            metaRow('Total Tax', AppFormat.currency(sp['total_tax'], currency)),
            metaRow('Total Price (Friend Share)', AppFormat.currency(sp['total_price'], currency), bold: true),
            if (divisor > 1)
              metaRow(
                'Original Unsplit Price (÷ $divisor)',
                AppFormat.currency(sp['unsplit_total_price'] ?? sp['total_price'], currency),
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

  Future<void> _openAddSplitModal() async {
    List<Map<String, dynamic>> myExpenses = [];
    List<FriendOptionItem> friendOptions = [];
    List<FriendOptionItem> selectedFriends = [];
    bool includeOwner = false;
    String selectedExpId = '';
    String splitMode = 'full'; // 'full' | 'items' | 'custom'
    final Map<String, TextEditingController> customCtrls = {};
    final Map<String, bool> checkedItemIds = {};
    String payMethod = 'duitnow';
    String status = 'unpaid';
    Map<String, String> errors = {};
    bool creating = false;
    bool initialized = false;

    Future<List<FriendOptionItem>> fetchFriends(String query) async {
      try {
        final cleanQ = query.trim();
        final results = await Future.wait([
          cleanQ.length >= 2
              ? ApiClient.instance.get('/users/friends/search?q=${Uri.encodeQueryComponent(cleanQ)}')
              : Future.value(<String, dynamic>{'friends': []}),
          ApiClient.instance.get('/friends?limit=100'),
        ]);
        final opts = <FriendOptionItem>[];
        for (final u in (results[0]['friends'] as List? ?? [])) {
          final m = u as Map;
          opts.add(FriendOptionItem(
            id: 'user:${m['id']}',
            label: '${m['fullName']} (${m['email']}) · Registered Account',
          ));
        }
        for (final r in (results[1]['friends'] as List? ?? [])) {
          final m = r as Map;
          opts.add(FriendOptionItem(
            id: 'record:${m['id']}',
            label: '${AppFormat.label(m['friend_name'])} (${AppFormat.label(m['category'])}) · Friend Record',
          ));
        }
        return opts;
      } catch (_) {
        return friendOptions;
      }
    }

    await showLedgerModal(
      context: context,
      title: 'Add Friend Split',
      subtitle: 'Split Full Expense Or Select Specific Line Items',
      maxWidth: 620,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            if (!initialized) {
              initialized = true;
              Future.wait([
                ApiClient.instance.get('/expenses?limit=100'),
                fetchFriends(''),
              ]).then((res) {
                if (!ctx.mounted) return;
                setModalState(() {
                  myExpenses = ((res[0] as Map)['expenses'] as List? ?? []).cast<Map<String, dynamic>>();
                  friendOptions = res[1] as List<FriendOptionItem>;
                });
              }).catchError((_) {});
            }

            final p = ctx.palette;
            final pickedExp = myExpenses.cast<Map<String, dynamic>?>().firstWhere(
                  (e) => e?['id']?.toString() == selectedExpId,
                  orElse: () => null,
                );
            final expCur = (pickedExp?['currency'] ?? 'MYR').toString();
            final expLines = (pickedExp?['items_line'] as List? ?? []).cast<Map<String, dynamic>>();

            double unsplitTotal = 0;
            if (pickedExp != null) {
              if (splitMode == 'full' || splitMode == 'custom') {
                unsplitTotal = AppFormat.toDouble(pickedExp['total_price']);
              } else {
                unsplitTotal = expLines
                    .where((it) => checkedItemIds[it['id']?.toString() ?? ''] == true)
                    .fold<double>(0, (s, it) => s + AppFormat.toDouble(it['total_price']));
              }
            }
            unsplitTotal = double.parse(unsplitTotal.toStringAsFixed(2));
            final divisor = splitMode == 'custom' ? 1 : (selectedFriends.length + (includeOwner ? 1 : 0)).clamp(1, 999);
            final perFriend = double.parse((unsplitTotal / divisor).toStringAsFixed(2));
            final customAssigned = double.parse(selectedFriends
                .fold<double>(0, (s, f) => s + AppFormat.toDouble(customCtrls[f.id]?.text).clamp(0, double.infinity))
                .toStringAsFixed(2));
            final ownerRemaining = double.parse((unsplitTotal - customAssigned).clamp(0, double.infinity).toStringAsFixed(2));

            Future<void> handleCreate() async {
              if (creating) return;
              final nextErr = <String, String>{};
              if (selectedExpId.isEmpty) nextErr['expense'] = 'Please Select An Expense Record.';
              if (selectedFriends.isEmpty) nextErr['friend'] = 'Please Select At Least One Friend.';
              final pickedItemIds = checkedItemIds.entries.where((e) => e.value).map((e) => e.key).toList();
              if (splitMode == 'items' && pickedItemIds.isEmpty) {
                nextErr['items'] = 'Please Select At Least One Line Item Or Choose Full Expense.';
              }
              if (splitMode == 'custom' && selectedFriends.isNotEmpty) {
                final hasInvalid = selectedFriends.any((f) => AppFormat.toDouble(customCtrls[f.id]?.text) <= 0);
                if (hasInvalid) {
                  nextErr['custom'] = 'Please Enter A Positive Amount (> 0) For Every Selected Friend.';
                } else if (pickedExp != null && customAssigned > AppFormat.toDouble(pickedExp['total_price']) + 0.01) {
                  nextErr['custom'] =
                      'Total Custom Split (${AppFormat.currency(customAssigned, expCur)}) Exceeds Bill Total (${AppFormat.currency(pickedExp['total_price'], expCur)}).';
                }
              }
              setModalState(() => errors = nextErr);
              if (nextErr.isNotEmpty) return;

              final friendsPayload = selectedFriends.map((f) {
                final parts = f.id.split(':');
                final kind = parts.first;
                final id = parts.length > 1 ? parts[1] : '';
                return <String, dynamic>{
                  'friend_user_id': kind == 'user' ? id : null,
                  'friend_record_id': kind == 'record' ? id : null,
                  if (splitMode == 'custom')
                    'amount': double.parse(AppFormat.toDouble(customCtrls[f.id]?.text).toStringAsFixed(2)),
                };
              }).toList();

              setModalState(() => creating = true);
              try {
                final res = await ApiClient.instance.post(
                  '/splits',
                  body: {
                    'expense_id': selectedExpId,
                    'friends': friendsPayload,
                    'split_divisor': divisor,
                    'split_mode': splitMode,
                    'selected_item_ids': splitMode == 'items' ? pickedItemIds : [],
                    'payment_method': payMethod,
                    'status': status,
                  },
                );
                if (ctx.mounted) Navigator.of(ctx).pop();
                if (mounted) {
                  context.read<AlertProvider>().showSuccess(
                        'Friend Split Created',
                        res['message']?.toString() ?? 'Split created.',
                      );
                  await _loadSplits(false);
                  if (mounted) await context.read<AuthProvider>().refreshNotificationCount();
                }
              } catch (err) {
                if (mounted) context.read<AlertProvider>().showError('Create Split Failed', err.toString());
              } finally {
                if (ctx.mounted) setModalState(() => creating = false);
              }
            }

            return Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const LedgerFieldLabel('Select Expense Record *'),
                LedgerDropdown<String>(
                  value: selectedExpId,
                  hasError: errors['expense'] != null,
                  items: [
                    const DropdownMenuItem(value: '', child: Text('— Select Expense —')),
                    ...myExpenses.map(
                      (ex) => DropdownMenuItem(
                        value: ex['id'].toString(),
                        child: Text(
                          '${AppFormat.label(ex['items_name'])} (${AppFormat.date(ex['date'])}) · ${AppFormat.currency(ex['total_price'], (ex['currency'] ?? 'MYR').toString())}',
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ),
                  ],
                  onChanged: (v) {
                    setModalState(() {
                      selectedExpId = v ?? '';
                      checkedItemIds.clear();
                      errors.remove('expense');
                      errors.remove('items');
                    });
                  },
                ),
                LedgerFieldError(errors['expense']),
                if (pickedExp != null) ...[
                  const SizedBox(height: 12),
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
                        Wrap(
                          spacing: 6,
                          runSpacing: 6,
                          children: [
                            LedgerButton(
                              label: 'Full Expense (${AppFormat.currency(pickedExp['total_price'], expCur)})',
                              variant: splitMode == 'full' ? LedgerButtonVariant.primary : LedgerButtonVariant.secondary,
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                              fontSize: 11.5,
                              onPressed: () => setModalState(() {
                                splitMode = 'full';
                                errors.remove('custom');
                                errors.remove('items');
                              }),
                            ),
                            LedgerButton(
                              label: 'Custom Amounts',
                              variant: splitMode == 'custom' ? LedgerButtonVariant.primary : LedgerButtonVariant.secondary,
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                              fontSize: 11.5,
                              onPressed: () => setModalState(() {
                                splitMode = 'custom';
                                errors.remove('custom');
                                errors.remove('items');
                              }),
                            ),
                            LedgerButton(
                              label: 'Select Items Line (${expLines.length})',
                              variant: splitMode == 'items' ? LedgerButtonVariant.primary : LedgerButtonVariant.secondary,
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                              fontSize: 11.5,
                              onPressed: expLines.isEmpty
                                  ? null
                                  : () => setModalState(() {
                                        splitMode = 'items';
                                        errors.remove('custom');
                                        errors.remove('items');
                                      }),
                            ),
                          ],
                        ),
                        if (splitMode == 'items') ...[
                          const SizedBox(height: 10),
                          ...expLines.map((it) {
                            final id = it['id']?.toString() ?? '';
                            final checked = checkedItemIds[id] == true;
                            return CheckboxListTile(
                              value: checked,
                              dense: true,
                              contentPadding: EdgeInsets.zero,
                              controlAffinity: ListTileControlAffinity.leading,
                              title: Text(
                                '${AppFormat.label(it['items_name'])} ×${it['quantity']}',
                                style: AppTheme.body(color: p.ink, size: 12, weight: FontWeight.w600),
                              ),
                              secondary: Text(
                                AppFormat.currency(it['total_price'], expCur),
                                style: AppTheme.mono(color: p.ink, size: 12, weight: FontWeight.w700),
                              ),
                              onChanged: (v) => setModalState(() {
                                checkedItemIds[id] = v ?? false;
                                errors.remove('items');
                              }),
                            );
                          }),
                        ],
                        LedgerFieldError(errors['items']),
                      ],
                    ),
                  ),
                ],
                const SizedBox(height: 12),
                const LedgerFieldLabel('Select Friend(s) — Search & Multi-Select *'),
                FriendMultiSelect(
                  options: friendOptions,
                  selected: selectedFriends,
                  hasError: errors['friend'] != null,
                  onSearchQueryChange: (q) async {
                    final next = await fetchFriends(q);
                    if (ctx.mounted) setModalState(() => friendOptions = next);
                  },
                  onChanged: (next) {
                    setModalState(() {
                      selectedFriends = next;
                      for (final f in next) {
                        customCtrls.putIfAbsent(f.id, () => TextEditingController());
                      }
                      errors.remove('friend');
                    });
                  },
                ),
                LedgerFieldError(errors['friend']),
                if (splitMode != 'custom')
                  CheckboxListTile(
                    value: includeOwner,
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    controlAffinity: ListTileControlAffinity.leading,
                    title: Text(
                      'Include me in equal split (÷ $divisor)',
                      style: AppTheme.body(color: p.inkSecondary, size: 12),
                    ),
                    onChanged: (v) => setModalState(() => includeOwner = v ?? false),
                  )
                else if (selectedFriends.isNotEmpty) ...[
                  const SizedBox(height: 10),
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
                        Text(
                          'Enter Exact Share For Each Friend ($expCur)',
                          style: AppTheme.body(color: p.inkSecondary, size: 11.5, weight: FontWeight.w700),
                        ),
                        const SizedBox(height: 8),
                        ...selectedFriends.map((f) {
                          final ctrl = customCtrls.putIfAbsent(f.id, () => TextEditingController());
                          return Padding(
                            padding: const EdgeInsets.only(bottom: 8),
                            child: Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    f.label.split(' · ').first,
                                    style: AppTheme.body(color: p.ink, size: 12, weight: FontWeight.w600),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                SizedBox(
                                  width: 115,
                                  child: TextField(
                                    controller: ctrl,
                                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                    textAlign: TextAlign.right,
                                    onChanged: (_) => setModalState(() => errors.remove('custom')),
                                    style: AppTheme.mono(color: p.ink, size: 12.5),
                                    decoration: const InputDecoration(hintText: '0.00'),
                                  ),
                                ),
                              ],
                            ),
                          );
                        }),
                        LedgerFieldError(errors['custom']),
                      ],
                    ),
                  ),
                ],
                if (pickedExp != null) ...[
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
                            Text('Original Unsplit Total', style: AppTheme.body(color: p.inkMuted, size: 12)),
                            Text(
                              AppFormat.currency(unsplitTotal, expCur),
                              style: AppTheme.mono(color: p.ink, size: 12, weight: FontWeight.w600),
                            ),
                          ],
                        ),
                        if (splitMode == 'custom') ...[
                          const SizedBox(height: 4),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                'Friends Total (${selectedFriends.length})',
                                style: AppTheme.body(color: p.emerald, size: 12, weight: FontWeight.w700),
                              ),
                              Text(
                                AppFormat.currency(customAssigned, expCur),
                                style: AppTheme.mono(color: p.emerald, size: 12, weight: FontWeight.w700),
                              ),
                            ],
                          ),
                          const SizedBox(height: 4),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text('Your Share (Remaining)', style: AppTheme.body(color: p.inkSecondary, size: 12)),
                              Text(
                                AppFormat.currency(ownerRemaining, expCur),
                                style: AppTheme.mono(color: p.ink, size: 12, weight: FontWeight.w600),
                              ),
                            ],
                          ),
                        ] else if (divisor > 1) ...[
                          const SizedBox(height: 4),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                'Equal Split (÷ $divisor) Per Friend',
                                style: AppTheme.body(color: p.emerald, size: 12, weight: FontWeight.w700),
                              ),
                              Text(
                                AppFormat.currency(perFriend, expCur),
                                style: AppTheme.mono(color: p.emerald, size: 12, weight: FontWeight.w700),
                              ),
                            ],
                          ),
                        ],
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
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('Status'),
                          LedgerDropdown<String>(
                            value: status,
                            items: const [
                              DropdownMenuItem(value: 'unpaid', child: Text('Unpaid')),
                              DropdownMenuItem(value: 'paid', child: Text('Paid')),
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
                const SizedBox(height: 18),
                Row(
                  mainAxisAlignment: MainAxisAlignment.end,
                  children: [
                    LedgerButton(
                      label: 'Cancel',
                      variant: LedgerButtonVariant.secondary,
                      onPressed: creating ? null : () => Navigator.of(ctx).pop(),
                    ),
                    const SizedBox(width: 8),
                    LedgerButton(
                      label: 'Create Friend Split',
                      loading: creating,
                      loadingText: 'Saving...',
                      onPressed: handleCreate,
                    ),
                  ],
                ),
              ],
            );
          },
        );
      },
    );

    for (final c in customCtrls.values) {
      c.dispose();
    }
  }

  void _openEditSplitModal(Map<String, dynamic> sp) {
    String payDate = sp['payment_date']?.toString() ?? AppFormat.todayIso();
    final timeCtrl = TextEditingController(text: sp['time']?.toString() ?? '00:00:00');
    final noteCtrl = TextEditingController(text: sp['payment_note']?.toString() ?? '');
    String payMethod = sp['payment_method']?.toString() ?? 'cash';
    if (!_paymentMethods.contains(payMethod)) payMethod = 'other';
    String status = sp['status']?.toString() ?? 'unpaid';
    bool saving = false;

    showLedgerModal(
      context: context,
      title: 'Edit Friend Split',
      maxWidth: 460,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            final p = ctx.palette;
            return Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('Payment Date'),
                          LedgerDateField(
                            value: payDate,
                            onChanged: (v) => setModalState(() => payDate = v),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('Time'),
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
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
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
                              DropdownMenuItem(value: 'unpaid', child: Text('Unpaid')),
                              DropdownMenuItem(value: 'paid', child: Text('Paid')),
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
                const LedgerFieldLabel('Payment Note'),
                TextField(
                  controller: noteCtrl,
                  style: AppTheme.body(color: p.ink, size: 12.5),
                  decoration: const InputDecoration(hintText: 'Optional payment reference...'),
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
                      label: 'Update Split',
                      loading: saving,
                      loadingText: 'Updating...',
                      onPressed: () async {
                        if (saving) return;
                        setModalState(() => saving = true);
                        try {
                          final res = await ApiClient.instance.put(
                            '/splits/${sp['id']}',
                            body: {
                              'payment_date': payDate,
                              'time': timeCtrl.text.trim(),
                              'payment_method': payMethod,
                              'status': status,
                              'payment_note': noteCtrl.text.trim(),
                            },
                          );
                          if (ctx.mounted) Navigator.of(ctx).pop();
                          if (mounted) {
                            context.read<AlertProvider>().showSuccess(
                                  'Friend Split Updated',
                                  res['message']?.toString() ?? 'Updated.',
                                );
                            await _loadSplits(false);
                            if (mounted) await context.read<AuthProvider>().refreshNotificationCount();
                          }
                        } catch (err) {
                          if (mounted) context.read<AlertProvider>().showError('Update Failed', err.toString());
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
    ).whenComplete(() {
      timeCtrl.dispose();
      noteCtrl.dispose();
    });
  }

  Future<void> _confirmDeleteSplit(Map<String, dynamic> sp) async {
    await showConfirmDeleteDialog(
      context: context,
      title: 'Delete Friend Split',
      message:
          'Remove split record for "${AppFormat.label(sp['friend_name'])}" (${AppFormat.currency(sp['total_price'], (sp['currency'] ?? 'MYR').toString())})?',
      onConfirm: () async {
        final res = await ApiClient.instance.delete('/splits/${sp['id']}');
        if (mounted) {
          context.read<AlertProvider>().showSuccess('Split Removed', res['message']?.toString() ?? 'Removed.');
          await _loadSplits(false);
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
      title: 'Friend Splits & Tags',
      subtitle: 'Full Expense Or Selected Line-Item Splits With Payment Status & Overdue Tracking',
      currentRoute: AppRoutes.splits,
      requiredPageKey: 'splits',
      child: RefreshIndicator(
        onRefresh: () => _loadSplits(true),
        child: ListView(
          padding: const EdgeInsets.all(14),
          children: [
            // 7+ Day Overdue Unpaid Friend Splits Alert Box
            if (_overdueSplits.isNotEmpty) ...[
              Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: p.redBg,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: p.redSolid, width: 2),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Icon(LucideIcons.triangleAlert, size: 17, color: p.redSolid),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            'Overdue Unpaid Friend Splits (Tagged Over 1 Week Ago · ${_overdueSplits.length})',
                            style: AppTheme.display(color: p.red, size: 13.5, weight: FontWeight.w700),
                          ),
                        ),
                        LedgerBadge(
                          text: 'Action Required',
                          bg: p.redSolid,
                          fg: Colors.white,
                          border: p.redSolid,
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    ..._overdueSplits.map((sp) {
                      final spId = sp['id'].toString();
                      final cur = (sp['currency'] ?? 'MYR').toString();
                      return Container(
                        margin: const EdgeInsets.only(bottom: 8),
                        padding: const EdgeInsets.all(11),
                        decoration: BoxDecoration(
                          color: p.surface,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: p.redBorder),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '${AppFormat.label(sp['friend_name'])} · ${AppFormat.label(sp['items_name'])}',
                              style: AppTheme.body(color: p.ink, size: 12.5, weight: FontWeight.w700),
                            ),
                            const SizedBox(height: 3),
                            Text(
                              'Unpaid For ${sp['days_overdue']} Days · ${AppFormat.currency(sp['total_price'], cur)} (${AppFormat.label(sp['payment_method'])})',
                              style: AppTheme.body(color: p.red, size: 11.5, weight: FontWeight.w600),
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
                                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                  fontSize: 11.5,
                                  onPressed: () {
                                    setState(() => _highlightedId = spId);
                                    _openViewSplitModal(sp);
                                  },
                                ),
                                LedgerButton(
                                  label: 'Remind',
                                  icon: LucideIcons.bellRing,
                                  variant: LedgerButtonVariant.secondary,
                                  loading: _busyId == spId,
                                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                  fontSize: 11.5,
                                  onPressed: () => _handleRemind(spId),
                                ),
                                LedgerButton(
                                  label: 'Mark Paid',
                                  icon: LucideIcons.circleCheck,
                                  loading: _busyId == spId,
                                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                  fontSize: 11.5,
                                  onPressed: () => _handlePaySplit(spId),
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
              onSearchChanged: _onSearchChanged,
              searchPlaceholder: 'Search Friend Name, Items Name, Payment Method...',
              startDate: _startDate,
              onStartDateChanged: (v) {
                setState(() {
                  _startDate = v;
                  _page = 1;
                });
                _loadSplits(false);
              },
              endDate: _endDate,
              onEndDateChanged: (v) {
                setState(() {
                  _endDate = v;
                  _page = 1;
                });
                _loadSplits(false);
              },
              status: _statusFilter,
              onStatusChanged: (v) {
                setState(() {
                  _statusFilter = v;
                  _page = 1;
                });
                _loadSplits(false);
              },
              statusLabel: 'Status',
              statusOptions: const [
                FilterOptionItem(value: 'all', label: 'All'),
                FilterOptionItem(value: 'unpaid', label: 'Unpaid'),
                FilterOptionItem(value: 'paid', label: 'Paid'),
              ],
              onReset: () {
                _searchCtrl.clear();
                setState(() {
                  _debouncedSearch = '';
                  _statusFilter = 'all';
                  _startDate = '';
                  _endDate = '';
                  _page = 1;
                });
                _loadSplits(false);
              },
              onRefresh: () => _loadSplits(true),
              refreshing: _refreshing,
              bottomLeftSlot: Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  LedgerButton(
                    label: 'Add Friend Split',
                    icon: LucideIcons.plus,
                    onPressed: _openAddSplitModal,
                  ),
                  LedgerButton(
                    label: '${t('Friends Owe Me')} ($_owedCount)',
                    variant: _tab == 'owed_to_me' ? LedgerButtonVariant.primary : LedgerButtonVariant.secondary,
                    onPressed: () {
                      setState(() {
                        _tab = 'owed_to_me';
                        _page = 1;
                      });
                      _loadSplits(false);
                    },
                  ),
                  LedgerButton(
                    label: '${t('Tagged To Me')} ($_taggedCount)',
                    variant: _tab == 'tagged_to_me' ? LedgerButtonVariant.primary : LedgerButtonVariant.secondary,
                    onPressed: () {
                      setState(() {
                        _tab = 'tagged_to_me';
                        _page = 1;
                      });
                      _loadSplits(false);
                    },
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
                        child: Text(t('Loading Friend Splits...'), style: AppTheme.body(color: p.inkMuted, size: 13)),
                      ),
                    )
                  else if (_splits.isEmpty)
                    Padding(
                      padding: const EdgeInsets.all(36),
                      child: Column(
                        children: [
                          Icon(LucideIcons.users, size: 28, color: p.inkMuted),
                          const SizedBox(height: 8),
                          Text(t('No Split Records Found.'), style: AppTheme.body(color: p.inkMuted, size: 12.5)),
                        ],
                      ),
                    )
                  else ...[
                    ListView.separated(
                      shrinkWrap: true,
                      physics: const NeverScrollableScrollPhysics(),
                      itemCount: _splits.length,
                      separatorBuilder: (_, _) => Divider(height: 1, color: p.borderSubtle),
                      itemBuilder: (_, idx) {
                        final sp = _splits[idx];
                        final spId = sp['id'].toString();
                        final rowNo = (_page - 1) * _limit + idx + 1;
                        final cur = (sp['currency'] ?? 'MYR').toString();
                        final isPaid = sp['status'] == 'paid';
                        final divisor = AppFormat.toInt(sp['split_divisor'], 1);
                        final isHighlighted = _highlightedId == spId;
                        final displayPerson = _tab == 'owed_to_me'
                            ? AppFormat.label(sp['friend_name'])
                            : AppFormat.label(sp['owner_name'] ?? sp['friend_name']);
                        final itemsCount = (sp['items_line'] as List? ?? []).length;

                        return Container(
                          color: isHighlighted ? p.amberBg : Colors.transparent,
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
                                          '$displayPerson · ${AppFormat.label(sp['items_name'])}',
                                          style: AppTheme.display(color: p.ink, size: 13.5, weight: FontWeight.w700),
                                        ),
                                        const SizedBox(height: 3),
                                        Text(
                                          sp['split_mode'] == 'full'
                                              ? 'Full Expense'
                                              : sp['split_mode'] == 'custom'
                                                  ? 'Custom Amount'
                                                  : '$itemsCount Selected Item(s)',
                                          style: AppTheme.body(color: p.inkMuted, size: 11.5),
                                        ),
                                      ],
                                    ),
                                  ),
                                  Column(
                                    crossAxisAlignment: CrossAxisAlignment.end,
                                    children: [
                                      Text(
                                        AppFormat.currency(sp['total_price'], cur),
                                        style: AppTheme.mono(color: p.ink, size: 14, weight: FontWeight.w800),
                                      ),
                                      if (divisor > 1)
                                        Text(
                                          '1/$divisor of ${AppFormat.currency(sp['unsplit_total_price'] ?? sp['total_price'], cur)}',
                                          style: AppTheme.mono(color: p.inkMuted, size: 10),
                                        ),
                                    ],
                                  ),
                                ],
                              ),
                              const SizedBox(height: 8),
                              Wrap(
                                spacing: 6,
                                runSpacing: 6,
                                crossAxisAlignment: WrapCrossAlignment.center,
                                children: [
                                  LedgerBadge(text: AppFormat.label(sp['category'])),
                                  LedgerBadge(
                                    text: AppFormat.label(sp['status']),
                                    bg: isPaid ? p.emeraldBg : p.redBg,
                                    fg: isPaid ? p.emerald : p.red,
                                    border: isPaid ? p.emeraldBorder : p.redBorder,
                                  ),
                                  Text(
                                    '${AppFormat.date(sp['payment_date'])} ${AppFormat.time(sp['time'])}',
                                    style: AppTheme.mono(color: p.inkMuted, size: 11),
                                  ),
                                  Text(
                                    '· ${AppFormat.label(sp['payment_method'])}',
                                    style: AppTheme.body(color: p.inkSecondary, size: 11.5),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 10),
                              Wrap(
                                spacing: 6,
                                runSpacing: 6,
                                children: [
                                  LedgerButton(
                                    label: 'DuitNow QR',
                                    icon: LucideIcons.qrCode,
                                    variant: LedgerButtonVariant.secondary,
                                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6.5),
                                    fontSize: 11.5,
                                    onPressed: () => _openShareQrModal(spId),
                                  ),
                                  LedgerButton(
                                    label: 'View',
                                    icon: LucideIcons.eye,
                                    variant: LedgerButtonVariant.secondary,
                                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6.5),
                                    fontSize: 11.5,
                                    onPressed: () => _openViewSplitModal(sp),
                                  ),
                                  if (!isPaid && _tab == 'owed_to_me')
                                    LedgerButton(
                                      label: 'Remind',
                                      icon: LucideIcons.bellRing,
                                      variant: LedgerButtonVariant.secondary,
                                      loading: _busyId == spId,
                                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6.5),
                                      fontSize: 11.5,
                                      onPressed: () => _handleRemind(spId),
                                    ),
                                  if (!isPaid)
                                    LedgerButton(
                                      label: _tab == 'tagged_to_me' ? 'Pay & Notify' : 'Mark Paid',
                                      icon: LucideIcons.circleCheck,
                                      loading: _busyId == spId,
                                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6.5),
                                      fontSize: 11.5,
                                      onPressed: () => _handlePaySplit(spId),
                                    ),
                                  if (_tab == 'owed_to_me') ...[
                                    LedgerButton(
                                      label: 'Edit',
                                      icon: LucideIcons.pencil,
                                      variant: LedgerButtonVariant.secondary,
                                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6.5),
                                      fontSize: 11.5,
                                      onPressed: () => _openEditSplitModal(sp),
                                    ),
                                    LedgerButton(
                                      label: 'Delete',
                                      icon: LucideIcons.trash2,
                                      variant: LedgerButtonVariant.danger,
                                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6.5),
                                      fontSize: 11.5,
                                      onPressed: () => _confirmDeleteSplit(sp),
                                    ),
                                  ],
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
                        _loadSplits(false);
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
