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
import '../../shared/widgets/ledger_ui.dart';

/// Reusable Master Data screen mirroring frontend/src/components/MasterDataManager.tsx:
/// Supports `categories`, `payment-methods`, `currencies`, and `lhdn-tags`.
class MasterDataScreen extends StatefulWidget {
  final String resource; // 'categories' | 'payment-methods' | 'currencies' | 'lhdn-tags'
  final String pageKey;
  final String route;
  final String title;
  final String subtitle;

  const MasterDataScreen({
    super.key,
    required this.resource,
    required this.pageKey,
    required this.route,
    required this.title,
    required this.subtitle,
  });

  @override
  State<MasterDataScreen> createState() => _MasterDataScreenState();
}

class _MasterDataScreenState extends State<MasterDataScreen> {
  List<Map<String, dynamic>> _items = [];
  bool _loading = true;
  bool _refreshing = false;

  final _searchCtrl = TextEditingController();
  Timer? _debounce;
  String _debouncedSearch = '';
  String _filterMode = 'all'; // 'all' | 'default' | 'custom'
  String _moduleFilter = 'all'; // 'all' | 'expense' | 'income' | 'friend'

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadItems(false));
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadItems(bool showToast) async {
    final auth = context.read<AuthProvider>();
    if (!auth.canAccessPage(widget.pageKey)) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    if (showToast && mounted) setState(() => _refreshing = true);
    try {
      final params = <String, String>{};
      if (_debouncedSearch.trim().isNotEmpty) params['search'] = _debouncedSearch.trim();
      if (_filterMode != 'all') params['filter'] = _filterMode;
      if (widget.resource == 'categories' && _moduleFilter != 'all') {
        params['module'] = _moduleFilter;
      }

      final qs = Uri(queryParameters: params).query;
      final res = await ApiClient.instance.get('/master/${widget.resource}?$qs');
      if (mounted) {
        setState(() {
          _items = (res['items'] as List? ?? []).cast<Map<String, dynamic>>();
        });
      }
      if (showToast && mounted) {
        context.read<AlertProvider>().showSuccess(
              '${widget.title} Refreshed',
              '${widget.title} Records Synced With Database.',
            );
      }
    } catch (err) {
      if (mounted) {
        context.read<AlertProvider>().showError('Failed To Load ${widget.title}', err.toString());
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
    _debounce = Timer(const Duration(milliseconds: 220), () {
      if (!mounted) return;
      setState(() => _debouncedSearch = val);
      _loadItems(false);
    });
  }

  void _openViewModal(Map<String, dynamic> item) {
    showLedgerModal(
      context: context,
      title: '${widget.title} Details',
      maxWidth: 440,
      builder: (ctx) {
        final p = ctx.palette;
        Widget row(String k, String v, {bool mono = false, bool bold = false}) => Padding(
              padding: const EdgeInsets.symmetric(vertical: 4.5),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(k, style: AppTheme.body(color: p.inkMuted, size: 12)),
                  const SizedBox(width: 10),
                  Flexible(
                    child: Text(
                      v,
                      textAlign: TextAlign.right,
                      style: mono
                          ? AppTheme.mono(color: p.ink, size: 12, weight: bold ? FontWeight.w700 : FontWeight.w500)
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
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: p.surfaceSubtle,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: p.border),
              ),
              child: Column(
                children: [
                  if (item['name'] != null) row('Name', AppFormat.label(item['name']), bold: true),
                  if (item['module'] != null) row('Module', AppFormat.label(item['module'])),
                  if (item['code'] != null)
                    row('Code / Symbol', '${item['code']} (${item['symbol'] ?? ''})', mono: true, bold: true),
                  if (item['tag_key'] != null) ...[
                    row('Tag Key', item['tag_key'].toString(), mono: true, bold: true),
                    row('Label', item['label']?.toString() ?? ''),
                    row(
                      'Annual Cap (MYR)',
                      AppFormat.currency(item['annual_cap_myr'], 'MYR'),
                      mono: true,
                      bold: true,
                    ),
                  ],
                  row('Type', item['is_system_default'] == true ? 'System Default' : 'Custom'),
                ],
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

  void _openFormModal({Map<String, dynamic>? editing}) {
    final isEdit = editing != null;
    final role = context.read<AuthProvider>().user?.role.toLowerCase() ?? '';
    final isAdmin = role == 'superadmin' || role == 'admin';

    final nameCtrl = TextEditingController(
      text: editing?['name'] != null ? AppFormat.label(editing!['name']) : '',
    );
    final codeCtrl = TextEditingController(text: editing?['code']?.toString() ?? '');
    final symbolCtrl = TextEditingController(text: editing?['symbol']?.toString() ?? '');
    final tagKeyCtrl = TextEditingController(text: editing?['tag_key']?.toString() ?? '');
    final labelCtrl = TextEditingController(text: editing?['label']?.toString() ?? '');
    final capCtrl = TextEditingController(
      text: editing != null ? AppFormat.toDouble(editing['annual_cap_myr']).toString() : '0',
    );

    String module = editing?['module']?.toString() ?? (_moduleFilter != 'all' ? _moduleFilter : 'expense');
    bool isSystemDefault = editing?['is_system_default'] == true;
    Map<String, String> errors = {};
    bool saving = false;

    showLedgerModal(
      context: context,
      title: isEdit ? 'Edit ${widget.title}' : 'Add ${widget.title}',
      maxWidth: 460,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            final p = ctx.palette;

            Future<void> handleSave() async {
              if (saving) return;
              final next = <String, String>{};
              if (widget.resource == 'categories' || widget.resource == 'payment-methods') {
                if (nameCtrl.text.trim().isEmpty) next['name'] = '${widget.title} Name Is Required.';
              } else if (widget.resource == 'currencies') {
                if (codeCtrl.text.trim().length < 2) next['code'] = 'Currency Code (e.g. MYR) Is Required.';
                if (nameCtrl.text.trim().isEmpty) next['name'] = 'Currency Name Is Required.';
              } else if (widget.resource == 'lhdn-tags') {
                if (tagKeyCtrl.text.trim().isEmpty) next['tag_key'] = 'Tag Key Is Required.';
                if (labelCtrl.text.trim().isEmpty) next['label'] = 'Tag Label Is Required.';
                if (AppFormat.toDouble(capCtrl.text) < 0) {
                  next['annual_cap_myr'] = 'Annual Cap Must Be 0 Or Positive.';
                }
              }
              setModalState(() => errors = next);
              if (next.isNotEmpty) return;

              setModalState(() => saving = true);
              try {
                Map<String, dynamic> body = {};
                if (widget.resource == 'categories') {
                  body = {
                    'name': nameCtrl.text.trim().toLowerCase(),
                    'module': module,
                    'is_system_default': isSystemDefault,
                  };
                } else if (widget.resource == 'payment-methods') {
                  body = {
                    'name': nameCtrl.text.trim().toLowerCase(),
                    'is_system_default': isSystemDefault,
                  };
                } else if (widget.resource == 'currencies') {
                  final codeUpper = codeCtrl.text.trim().toUpperCase();
                  body = {
                    'code': codeUpper,
                    'name': nameCtrl.text.trim().toLowerCase(),
                    'symbol': symbolCtrl.text.trim().isNotEmpty ? symbolCtrl.text.trim() : codeUpper,
                    'is_system_default': isSystemDefault,
                  };
                } else if (widget.resource == 'lhdn-tags') {
                  body = {
                    'tag_key': tagKeyCtrl.text.trim().toLowerCase(),
                    'label': labelCtrl.text.trim(),
                    'annual_cap_myr': AppFormat.toDouble(capCtrl.text),
                    'is_system_default': isSystemDefault,
                  };
                }

                final res = isEdit
                    ? await ApiClient.instance.put('/master/${widget.resource}/${editing['id']}', body: body)
                    : await ApiClient.instance.post('/master/${widget.resource}', body: body);

                if (ctx.mounted) Navigator.of(ctx).pop();
                if (mounted) {
                  context.read<AlertProvider>().showSuccess(
                        isEdit ? '${widget.title} Updated' : '${widget.title} Added',
                        res['message']?.toString() ?? 'Saved.',
                      );
                  await _loadItems(false);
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
                if (widget.resource == 'categories' || widget.resource == 'payment-methods') ...[
                  const LedgerFieldLabel('Name *'),
                  TextField(
                    controller: nameCtrl,
                    onChanged: (_) => setModalState(() => errors.remove('name')),
                    style: AppTheme.body(color: p.ink, size: 13),
                    decoration: InputDecoration(hintText: 'Enter ${widget.title} Name...'),
                  ),
                  LedgerFieldError(errors['name']),
                  if (widget.resource == 'categories') ...[
                    const SizedBox(height: 12),
                    const LedgerFieldLabel('Module *'),
                    LedgerDropdown<String>(
                      value: module,
                      items: const [
                        DropdownMenuItem(value: 'expense', child: Text('Expense')),
                        DropdownMenuItem(value: 'income', child: Text('Income')),
                        DropdownMenuItem(value: 'friend', child: Text('Friend')),
                      ],
                      onChanged: (v) {
                        if (v != null) setModalState(() => module = v);
                      },
                    ),
                  ],
                ],
                if (widget.resource == 'currencies') ...[
                  const LedgerFieldLabel('Currency Code *'),
                  TextField(
                    controller: codeCtrl,
                    textCapitalization: TextCapitalization.characters,
                    onChanged: (_) => setModalState(() => errors.remove('code')),
                    style: AppTheme.mono(color: p.ink, size: 13),
                    decoration: const InputDecoration(hintText: 'e.g. MYR, USD, SGD'),
                  ),
                  LedgerFieldError(errors['code']),
                  const SizedBox(height: 12),
                  const LedgerFieldLabel('Currency Name *'),
                  TextField(
                    controller: nameCtrl,
                    onChanged: (_) => setModalState(() => errors.remove('name')),
                    style: AppTheme.body(color: p.ink, size: 13),
                    decoration: const InputDecoration(hintText: 'e.g. Malaysian Ringgit'),
                  ),
                  LedgerFieldError(errors['name']),
                  const SizedBox(height: 12),
                  const LedgerFieldLabel('Symbol'),
                  TextField(
                    controller: symbolCtrl,
                    style: AppTheme.mono(color: p.ink, size: 13),
                    decoration: const InputDecoration(hintText: 'e.g. RM, \$'),
                  ),
                ],
                if (widget.resource == 'lhdn-tags') ...[
                  const LedgerFieldLabel('Tag Key *'),
                  TextField(
                    controller: tagKeyCtrl,
                    onChanged: (_) => setModalState(() => errors.remove('tag_key')),
                    style: AppTheme.mono(color: p.ink, size: 13),
                    decoration: const InputDecoration(hintText: 'e.g. lifestyle'),
                  ),
                  LedgerFieldError(errors['tag_key']),
                  const SizedBox(height: 12),
                  const LedgerFieldLabel('Label *'),
                  TextField(
                    controller: labelCtrl,
                    onChanged: (_) => setModalState(() => errors.remove('label')),
                    style: AppTheme.body(color: p.ink, size: 13),
                    decoration: const InputDecoration(hintText: 'e.g. Lifestyle (Books, Devices, Internet)'),
                  ),
                  LedgerFieldError(errors['label']),
                  const SizedBox(height: 12),
                  const LedgerFieldLabel('Annual Cap (MYR)'),
                  TextField(
                    controller: capCtrl,
                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                    onChanged: (_) => setModalState(() => errors.remove('annual_cap_myr')),
                    style: AppTheme.mono(color: p.ink, size: 13),
                  ),
                  LedgerFieldError(errors['annual_cap_myr']),
                ],
                if (isAdmin && !isEdit) ...[
                  const SizedBox(height: 10),
                  CheckboxListTile(
                    value: isSystemDefault,
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    controlAffinity: ListTileControlAffinity.leading,
                    title: Text(
                      'Mark as System Default (Visible to all users)',
                      style: AppTheme.body(color: p.inkSecondary, size: 12),
                    ),
                    onChanged: (v) => setModalState(() => isSystemDefault = v ?? false),
                  ),
                ],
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
                      label: isEdit ? 'Update' : 'Save',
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
      codeCtrl.dispose();
      symbolCtrl.dispose();
      tagKeyCtrl.dispose();
      labelCtrl.dispose();
      capCtrl.dispose();
    });
  }

  Future<void> _confirmDelete(Map<String, dynamic> item) async {
    final targetName = AppFormat.label(item['name'] ?? item['code'] ?? item['tag_key'] ?? '');
    await showConfirmDeleteDialog(
      context: context,
      title: 'Delete ${widget.title}',
      message: 'Permanently delete "$targetName"?',
      onConfirm: () async {
        final res = await ApiClient.instance.delete('/master/${widget.resource}/${item['id']}');
        if (mounted) {
          context.read<AlertProvider>().showSuccess(
                '${widget.title} Deleted',
                res['message']?.toString() ?? 'Deleted.',
              );
          await _loadItems(false);
        }
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = context.watch<LanguageProvider>().t;

    return AppShell(
      title: widget.title,
      subtitle: widget.subtitle,
      currentRoute: widget.route,
      requiredPageKey: widget.pageKey,
      child: RefreshIndicator(
        onRefresh: () => _loadItems(true),
        child: ListView(
          padding: const EdgeInsets.all(14),
          children: [
            LedgerCard(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Wrap(
                    spacing: 10,
                    runSpacing: 10,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      SizedBox(
                        width: 230,
                        child: TextField(
                          controller: _searchCtrl,
                          onChanged: _onSearchChanged,
                          style: AppTheme.body(color: p.ink, size: 12.5),
                          decoration: InputDecoration(
                            hintText: 'Search ${widget.title}...',
                            prefixIcon: Icon(LucideIcons.search, size: 15, color: p.inkMuted),
                          ),
                        ),
                      ),
                      if (widget.resource == 'categories')
                        SizedBox(
                          width: 160,
                          child: LedgerDropdown<String>(
                            value: _moduleFilter,
                            items: const [
                              DropdownMenuItem(value: 'all', child: Text('Module: All')),
                              DropdownMenuItem(value: 'expense', child: Text('Module: Expense')),
                              DropdownMenuItem(value: 'income', child: Text('Module: Income')),
                              DropdownMenuItem(value: 'friend', child: Text('Module: Friend')),
                            ],
                            onChanged: (v) {
                              if (v != null) {
                                setState(() => _moduleFilter = v);
                                _loadItems(false);
                              }
                            },
                          ),
                        ),
                      SizedBox(
                        width: 185,
                        child: LedgerDropdown<String>(
                          value: _filterMode,
                          items: const [
                            DropdownMenuItem(value: 'all', child: Text('Type: All')),
                            DropdownMenuItem(value: 'default', child: Text('System Default Only')),
                            DropdownMenuItem(value: 'custom', child: Text('Custom Only')),
                          ],
                          onChanged: (v) {
                            if (v != null) {
                              setState(() => _filterMode = v);
                              _loadItems(false);
                            }
                          },
                        ),
                      ),
                      LedgerButton(
                        label: 'Reset',
                        icon: LucideIcons.rotateCcw,
                        variant: LedgerButtonVariant.secondary,
                        onPressed: () {
                          _searchCtrl.clear();
                          setState(() {
                            _debouncedSearch = '';
                            _filterMode = 'all';
                            _moduleFilter = 'all';
                          });
                          _loadItems(false);
                        },
                      ),
                      LedgerButton(
                        label: 'Refresh',
                        icon: LucideIcons.refreshCw,
                        variant: LedgerButtonVariant.secondary,
                        loading: _refreshing,
                        loadingText: 'Refresh',
                        onPressed: () => _loadItems(true),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Divider(height: 1, color: p.borderSubtle),
                  const SizedBox(height: 12),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: LedgerButton(
                      label: 'Add ${widget.title}',
                      icon: LucideIcons.plus,
                      onPressed: () => _openFormModal(),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
            LedgerCard(
              child: _loading
                  ? Padding(
                      padding: const EdgeInsets.all(32),
                      child: Center(
                        child: Text('Loading ${widget.title}...', style: AppTheme.body(color: p.inkMuted, size: 13)),
                      ),
                    )
                  : _items.isEmpty
                      ? Padding(
                          padding: const EdgeInsets.all(32),
                          child: Center(
                            child: Text(t('No Records Found.'), style: AppTheme.body(color: p.inkMuted, size: 12.5)),
                          ),
                        )
                      : ListView.separated(
                          shrinkWrap: true,
                          physics: const NeverScrollableScrollPhysics(),
                          itemCount: _items.length,
                          separatorBuilder: (_, _) => Divider(height: 1, color: p.borderSubtle),
                          itemBuilder: (_, idx) {
                            final item = _items[idx];
                            final isDefault = item['is_system_default'] == true;
                            String primaryTitle = '';
                            String subtitleText = '';
                            if (widget.resource == 'currencies') {
                              primaryTitle = '${item['code']} (${item['symbol'] ?? ''})';
                              subtitleText = AppFormat.label(item['name']);
                            } else if (widget.resource == 'lhdn-tags') {
                              primaryTitle = item['label']?.toString() ?? '';
                              subtitleText =
                                  '${item['tag_key']} · Cap ${AppFormat.currency(item['annual_cap_myr'], 'MYR')}';
                            } else if (widget.resource == 'categories') {
                              primaryTitle = AppFormat.label(item['name']);
                              subtitleText = 'Module: ${AppFormat.label(item['module'] ?? 'expense')}';
                            } else {
                              primaryTitle = AppFormat.label(item['name']);
                            }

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
                                              '${idx + 1}. $primaryTitle',
                                              style: AppTheme.display(color: p.ink, size: 13.5, weight: FontWeight.w700),
                                            ),
                                            if (subtitleText.isNotEmpty) ...[
                                              const SizedBox(height: 3),
                                              Text(subtitleText, style: AppTheme.body(color: p.inkMuted, size: 11.5)),
                                            ],
                                          ],
                                        ),
                                      ),
                                      const SizedBox(width: 8),
                                      LedgerBadge(
                                        icon: isDefault ? LucideIcons.shieldCheck : null,
                                        text: isDefault ? 'System Default' : 'Custom',
                                        bg: isDefault ? p.skyBg : p.surfaceSubtle,
                                        fg: isDefault ? p.sky : p.inkSecondary,
                                        border: isDefault ? p.skyBorder : p.border,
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
                                        onPressed: () => _openViewModal(item),
                                      ),
                                      LedgerButton(
                                        label: 'Edit',
                                        icon: LucideIcons.pencil,
                                        variant: LedgerButtonVariant.secondary,
                                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                        fontSize: 11.5,
                                        onPressed: () => _openFormModal(editing: item),
                                      ),
                                      LedgerButton(
                                        label: 'Delete',
                                        icon: LucideIcons.trash2,
                                        variant: LedgerButtonVariant.danger,
                                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                        fontSize: 11.5,
                                        onPressed: () => _confirmDelete(item),
                                      ),
                                    ],
                                  ),
                                ],
                              ),
                            );
                          },
                        ),
            ),
          ],
        ),
      ),
    );
  }
}
