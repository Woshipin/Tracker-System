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
import '../../shared/widgets/ledger_ui.dart';
import '../../shared/widgets/pagination_bar.dart';

/// Income Records screen mirroring frontend/src/app/income/page.tsx:
/// - No Items Line (matching web update)
/// - Full CRUD with Global Live FX auto-converter, Document Image (Upload/View/Download), sectioned Notes
/// - AI Document Scan & Set Auto Income modal
class IncomeScreen extends StatefulWidget {
  const IncomeScreen({super.key});

  @override
  State<IncomeScreen> createState() => _IncomeScreenState();
}

class _IncomeScreenState extends State<IncomeScreen> {
  final _searchCtrl = TextEditingController();
  StreamSubscription? _ledgerSub;

  List<Map<String, dynamic>> _records = [];
  List<String> _categories = ['sales', 'salary', 'freelance', 'investment', 'rental', 'bonus', 'other'];
  int _page = 1;
  int _total = 0;
  int _totalPages = 1;
  int _limit = 25;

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
    _loadCategories();
    _loadIncome();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      context.read<FxProvider>().ensureLoaded();
      _ledgerSub = context.read<AuthProvider>().onLedgerUpdated.listen((mods) {
        if (mods.isEmpty || mods.contains('income')) _loadIncome();
      });
    });
  }

  @override
  void dispose() {
    _ledgerSub?.cancel();
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadCategories() async {
    try {
      final res = await ApiClient.instance.request('/master/categories?module=income');
      final list = ((res['items'] as List?) ?? [])
          .whereType<Map>()
          .map((e) => e['name'].toString())
          .toList();
      if (mounted && list.isNotEmpty) setState(() => _categories = list);
    } catch (_) {}
  }

  Future<void> _loadIncome({bool showToast = false}) async {
    if (showToast) setState(() => _refreshing = true);
    try {
      final params = <String, String>{'page': '$_page', 'limit': '25'};
      if (_searchCtrl.text.trim().isNotEmpty) params['search'] = _searchCtrl.text.trim();
      if (_categoryFilter != 'all') params['category'] = _categoryFilter;
      if (_startDate.isNotEmpty) params['startDate'] = _startDate;
      if (_endDate.isNotEmpty) params['endDate'] = _endDate;
      final qs = Uri(queryParameters: params).query;
      final res = await ApiClient.instance.request('/income?$qs');
      if (!mounted) return;
      final pag = res['pagination'] is Map ? res['pagination'] as Map : {};
      setState(() {
        _records = ((res['income'] as List?) ?? [])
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
            .showSuccess('Income Refreshed', 'Income Records Synced With Database.');
      }
    } catch (e) {
      if (mounted) {
        context.read<AlertProvider>().showError('Failed To Load Income', e.toString());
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

  Future<void> _deleteIncome(Map<String, dynamic> rec) async {
    final ok = await showConfirmDeleteDialog(
      context: context,
      title: 'Delete Income Record',
      message:
          'Permanently delete "${AppFormat.label(rec['income_name']?.toString())}" (${AppFormat.currency(rec['total_amount'], (rec['currency'] ?? 'MYR').toString())})?',
      onConfirm: () async {
        await ApiClient.instance.request('/income/${rec['id']}', method: 'DELETE');
      },
    );
    if (ok && mounted) {
      context.read<AlertProvider>().showSuccess('Income Deleted', 'Income record removed.');
      await _loadIncome();
      if (mounted) await context.read<AuthProvider>().refreshNotificationCount();
    }
  }

  void _openViewModal(Map<String, dynamic> r) {
    final cur = (r['currency'] ?? 'MYR').toString();
    final docImg = (r['document_image'] ?? '').toString();
    final docBytes = AppImageUtils.decodeDataUrl(docImg);

    showLedgerModal(
      context: context,
      title: 'Income Details',
      subtitle: AppFormat.label(r['income_name']?.toString()),
      maxWidth: 560,
      builder: (ctx) {
        final p = ctx.palette;
        Widget kv(String k, String v, {bool bold = false, Color? vColor}) => Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(k, style: AppTheme.body(color: p.inkMuted, size: 12)),
                  const SizedBox(width: 10),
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

        return Column(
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
                  kv('Income Name', AppFormat.label(r['income_name']?.toString()), bold: true),
                  kv('Category', AppFormat.label(r['category']?.toString())),
                  kv('Reference', (r['reference']?.toString().isNotEmpty ?? false) ? r['reference'].toString().toUpperCase() : '—'),
                  kv('Date', AppFormat.date(r['date']?.toString())),
                  kv('Time', AppFormat.time(r['time']?.toString())),
                  kv('Currency', cur),
                  kv('Base Amount (MYR)', 'RM ${AppFormat.toDouble(r['base_amount_myr'] ?? r['total_amount']).toStringAsFixed(2)}'),
                  kv('Entry Source', AppFormat.label((r['entry_source'] ?? r['source'] ?? 'manual').toString())),
                ],
              ),
            ),
            const SizedBox(height: 12),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const LedgerFieldLabel('Document Image'),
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
                          title: 'Document Image · ${AppFormat.label(r['income_name']?.toString())}',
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
                          baseName: '${r['income_name'] ?? 'income'}-${r['date'] ?? ''}',
                        ),
                      ),
                    ],
                  ),
              ],
            ),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: p.surfaceSubtle,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: p.border),
              ),
              child: docBytes != null
                  ? Image.memory(docBytes, height: 170, fit: BoxFit.contain)
                  : Padding(
                      padding: const EdgeInsets.symmetric(vertical: 16),
                      child: Text(
                        'No Document Image Attached.',
                        textAlign: TextAlign.center,
                        style: AppTheme.body(color: p.inkMuted, size: 12),
                      ),
                    ),
            ),
            const SizedBox(height: 12),
            const LedgerFieldLabel('Notes'),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: p.surfaceSubtle,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: p.border),
              ),
              child: Text(
                (r['notes']?.toString().trim().isNotEmpty ?? false) ? r['notes'].toString() : '—',
                style: AppTheme.body(color: p.ink, size: 12, height: 1.5),
              ),
            ),
            const SizedBox(height: 12),
            Divider(color: p.border),
            kv(
              'Total Amount ($cur)',
              '+ ${AppFormat.currency(r['total_amount'], cur)}',
              bold: true,
              vColor: p.emerald,
            ),
            if ((r['converted_currency'] ?? '').toString().isNotEmpty &&
                AppFormat.toDouble(r['converted_total_price']) > 0)
              kv(
                'Converted Total (${r['converted_currency']})',
                '+ ${AppFormat.currency(r['converted_total_price'], r['converted_currency'].toString())}',
                bold: true,
                vColor: p.sky,
              ),
            const SizedBox(height: 12),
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

  Future<void> _openFormModal({Map<String, dynamic>? editing}) async {
    final auth = context.read<AuthProvider>();
    final fx = context.read<FxProvider>();
    final isEdit = editing != null;

    final nameCtrl = TextEditingController(text: (editing?['income_name'] ?? '').toString());
    final refCtrl = TextEditingController(text: (editing?['reference'] ?? '').toString().toUpperCase());
    final amtCtrl = TextEditingController(
        text: editing != null ? AppFormat.toDouble(editing['total_amount']).toString() : '');
    final timeCtrl = TextEditingController(
        text: (editing?['time'] ?? AppFormat.nowTimeIso()).toString());
    final notesCtrl = TextEditingController(text: (editing?['notes'] ?? '').toString());

    String category = (editing?['category'] ?? _categories.first).toString();
    if (!_categories.contains(category)) category = _categories.first;
    String date = (editing?['date'] ?? AppFormat.todayIso()).toString();
    String currency = (editing?['currency'] ?? auth.user?.currency ?? 'MYR').toString().toUpperCase();
    String docImage = (editing?['document_image'] ?? '').toString();

    bool convertEnabled = (editing?['converted_currency']?.toString().isNotEmpty ?? false) &&
        AppFormat.toDouble(editing?['converted_total_price']) > 0;
    String convertedCurrency = (editing?['converted_currency'] ?? '').toString();
    double convertedRate = AppFormat.toDouble(editing?['converted_exchange_rate']);
    double convertedTotal = AppFormat.toDouble(editing?['converted_total_price']);

    bool saving = false;
    final picker = ImagePicker();

    await showLedgerModal(
      context: context,
      title: isEdit ? 'Edit Income Record' : 'Add New Income',
      fullScreen: true,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            final p = ctx.palette;
            final amtVal = double.tryParse(amtCtrl.text.trim()) ?? 0;
            final docBytes = AppImageUtils.decodeDataUrl(docImage);

            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const LedgerFieldLabel('Income Name *'),
                TextField(
                  controller: nameCtrl,
                  style: AppTheme.body(color: p.ink, size: 13),
                  decoration: const InputDecoration(hintText: 'e.g. Monthly Salary, Product Sales'),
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
                          const LedgerFieldLabel('Reference'),
                          TextField(
                            controller: refCtrl,
                            style: AppTheme.mono(color: p.ink, size: 12.5),
                            decoration: const InputDecoration(hintText: 'REF-2026-001'),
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
                          const LedgerFieldLabel('Time *'),
                          TextField(
                            controller: timeCtrl,
                            style: AppTheme.mono(color: p.ink, size: 12.5),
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
                            value: fx.currencies.contains(currency) ? currency : 'MYR',
                            items: fx.currencies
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
                          LedgerFieldLabel('Total Amount ($currency) *'),
                          TextField(
                            controller: amtCtrl,
                            keyboardType: const TextInputType.numberWithOptions(decimal: true),
                            onChanged: (_) => setModalState(() {}),
                            style: AppTheme.mono(color: p.ink, size: 13),
                            decoration: const InputDecoration(hintText: '0.00'),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),

                CurrencyConverterBox(
                  sourceCurrency: currency,
                  amount: amtVal,
                  enabled: convertEnabled,
                  targetCurrency: convertedCurrency,
                  defaultTargetCurrency: auth.user?.currency ?? 'MYR',
                  onChanged: (next) => setModalState(() {
                    convertEnabled = next.enabled;
                    convertedCurrency = next.targetCurrency;
                    convertedRate = next.rate;
                    convertedTotal = next.convertedAmount;
                  }),
                ),
                const SizedBox(height: 12),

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
                        if (docImage.isNotEmpty)
                          LedgerButton(
                            label: 'Remove',
                            variant: LedgerButtonVariant.danger,
                            padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                            fontSize: 11,
                            onPressed: () => setModalState(() => docImage = ''),
                          ),
                      ],
                    ),
                  ],
                ),
                if (docBytes != null) ...[
                  const SizedBox(height: 6),
                  Image.memory(docBytes, height: 150, fit: BoxFit.contain),
                ],
                const SizedBox(height: 12),

                const LedgerFieldLabel('Notes'),
                TextField(
                  controller: notesCtrl,
                  maxLines: 5,
                  style: AppTheme.body(color: p.ink, size: 12.5),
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
                      label: isEdit ? 'Update Income' : 'Save Income',
                      loading: saving,
                      loadingText: 'Saving...',
                      onPressed: () async {
                        final alert = context.read<AlertProvider>();
                        if (nameCtrl.text.trim().isEmpty || date.isEmpty || amtVal <= 0) {
                          alert.showError(
                            'Invalid Form',
                            'Income Name, Date, and a positive Total Amount are required.',
                          );
                          return;
                        }
                        setModalState(() => saving = true);
                        try {
                          final payload = {
                            'income_name': nameCtrl.text.trim().toLowerCase(),
                            'category': category.toLowerCase(),
                            'reference': refCtrl.text.trim().toLowerCase(),
                            'date': date,
                            'time': timeCtrl.text.trim().isNotEmpty
                                ? timeCtrl.text.trim()
                                : AppFormat.nowTimeIso(),
                            'currency': currency,
                            'original_total_price': amtVal,
                            'total_tax': 0,
                            'total_amount': amtVal,
                            'converted_currency': convertEnabled ? convertedCurrency : '',
                            'converted_exchange_rate': convertEnabled ? convertedRate : 0,
                            'converted_total_price': convertEnabled ? convertedTotal : 0,
                            'notes': notesCtrl.text.trim(),
                            'document_image': docImage,
                          };
                          final res = isEdit
                              ? await ApiClient.instance
                                  .request('/income/${editing['id']}', method: 'PUT', body: payload)
                              : await ApiClient.instance
                                  .request('/income', method: 'POST', body: payload);
                          if (ctx.mounted) Navigator.of(ctx).pop();
                          if (mounted) {
                            alert.showSuccess(
                              isEdit ? 'Income Updated' : 'Income Added',
                              res['message']?.toString() ?? 'Saved.',
                            );
                            await _loadIncome();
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
      title: 'Income Records',
      subtitle: 'Track Salary, Sales & Freelance Income With AI Document Scan',
      currentRoute: AppRoutes.income,
      requiredPageKey: 'income',
      child: RefreshIndicator(
        onRefresh: () => _loadIncome(showToast: true),
        child: ListView(
          padding: const EdgeInsets.all(14),
          children: [
            FilterBar(
              searchController: _searchCtrl,
              onSearchChanged: (_) {
                _page = 1;
                _loadIncome();
              },
              searchPlaceholder: 'Search Income Name Or Reference...',
              startDate: _startDate,
              onStartDateChanged: (v) {
                setState(() {
                  _startDate = v;
                  _page = 1;
                });
                _loadIncome();
              },
              endDate: _endDate,
              onEndDateChanged: (v) {
                setState(() {
                  _endDate = v;
                  _page = 1;
                });
                _loadIncome();
              },
              status: _categoryFilter,
              onStatusChanged: (v) {
                setState(() {
                  _categoryFilter = v;
                  _page = 1;
                });
                _loadIncome();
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
                _loadIncome();
              },
              onRefresh: () => _loadIncome(showToast: true),
              refreshing: _refreshing,
              bottomLeftSlot: Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  LedgerButton(
                    label: 'Add Income',
                    icon: LucideIcons.plus,
                    onPressed: () => _openFormModal(),
                  ),
                  LedgerButton(
                    label: 'AI Document Scan',
                    icon: LucideIcons.camera,
                    variant: LedgerButtonVariant.secondary,
                    onPressed: () => showAiDocumentScanModal(
                      context: context,
                      mode: 'income',
                      currency: cur,
                      categories: _categories,
                      onQuotaUpdated: () => auth.refreshUser(),
                      onSubmitted: () async {
                        await _loadIncome();
                        await auth.refreshNotificationCount();
                      },
                    ),
                  ),
                  LedgerButton(
                    label: 'Set Auto Income',
                    icon: LucideIcons.repeat,
                    variant: LedgerButtonVariant.secondary,
                    onPressed: () => showAutoScheduleModal(
                      context: context,
                      moduleType: 'income',
                      onChanged: () {
                        _loadIncome();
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
                  : _records.isEmpty
                      ? Padding(
                          padding: const EdgeInsets.all(36),
                          child: Text(
                            'No Income Records Found.',
                            textAlign: TextAlign.center,
                            style: AppTheme.body(color: p.inkMuted, size: 13),
                          ),
                        )
                      : Column(
                          children: [
                            ..._records.asMap().entries.map((entry) {
                              final idx = entry.key;
                              final r = entry.value;
                              final rCur = (r['currency'] ?? 'MYR').toString();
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
                                                AppFormat.label(r['income_name']?.toString()),
                                                style: AppTheme.display(
                                                  color: p.ink,
                                                  size: 14,
                                                  weight: FontWeight.w700,
                                                ),
                                              ),
                                              const SizedBox(height: 4),
                                              Wrap(
                                                spacing: 6,
                                                children: [
                                                  LedgerBadge(text: AppFormat.label(r['category']?.toString())),
                                                  if ((r['reference'] ?? '').toString().isNotEmpty)
                                                    LedgerBadge(text: r['reference'].toString().toUpperCase()),
                                                ],
                                              ),
                                            ],
                                          ),
                                        ),
                                        Column(
                                          crossAxisAlignment: CrossAxisAlignment.end,
                                          children: [
                                            Text(
                                              '+ ${AppFormat.currency(r['total_amount'], rCur)}',
                                              style: AppTheme.mono(
                                                color: p.emerald,
                                                size: 14,
                                                weight: FontWeight.w800,
                                              ),
                                            ),
                                            if ((r['converted_currency'] ?? '').toString().isNotEmpty &&
                                                AppFormat.toDouble(r['converted_total_price']) > 0)
                                              Text(
                                                '≈ ${AppFormat.currency(r['converted_total_price'], r['converted_currency'].toString())}',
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
                                          '${AppFormat.date(r['date']?.toString())} · ${AppFormat.time(r['time']?.toString())}',
                                          style: AppTheme.mono(color: p.inkMuted, size: 11),
                                        ),
                                        Row(
                                          mainAxisSize: MainAxisSize.min,
                                          children: [
                                            LedgerButton(
                                              label: 'View',
                                              icon: LucideIcons.eye,
                                              variant: LedgerButtonVariant.secondary,
                                              padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                                              fontSize: 11,
                                              onPressed: () => _openViewModal(r),
                                            ),
                                            const SizedBox(width: 6),
                                            InkWell(
                                              borderRadius: BorderRadius.circular(8),
                                              onTap: () => _openFormModal(editing: r),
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
                                            const SizedBox(width: 6),
                                            InkWell(
                                              borderRadius: BorderRadius.circular(8),
                                              onTap: () => _deleteIncome(r),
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
                                _loadIncome();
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
