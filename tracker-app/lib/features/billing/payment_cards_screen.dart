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
import '../../core/utils/card_validation.dart';
import '../../core/utils/formatters.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/filter_bar.dart';
import '../../shared/widgets/ledger_ui.dart';
import '../../shared/widgets/password_field.dart';
import '../../shared/widgets/realistic_credit_card.dart';

/// My Payment Cards screen mirroring frontend/src/app/payment-cards/page.tsx:
/// - FilterBar (Search, From ~ To dates, Brand, Auto-Renew, Reset, Refresh)
/// - RealisticCreditCard grid (Obsidian / Platinum / Graphite metallic surfaces)
/// - Add / Edit modal with live card preview & CVV flip + CardValidation rules
/// - View Details & Delete confirmation modals
class PaymentCardsScreen extends StatefulWidget {
  const PaymentCardsScreen({super.key});

  @override
  State<PaymentCardsScreen> createState() => _PaymentCardsScreenState();
}

class _PaymentCardsScreenState extends State<PaymentCardsScreen> {
  List<Map<String, dynamic>> _cards = [];
  bool _loading = true;
  bool _refreshing = false;

  final _searchCtrl = TextEditingController();
  Timer? _debounce;
  String _debouncedSearch = '';
  String _brandFilter = 'All';
  String _autoRenewFilter = 'All';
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
      _loadCards(false);
      _ledgerSub = context.read<AuthProvider>().onLedgerUpdated.listen((modules) {
        if (modules.isEmpty || modules.contains('payment_cards')) {
          _loadCards(false);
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

  Future<void> _loadCards(bool showToast) async {
    final auth = context.read<AuthProvider>();
    if (!auth.canAccessPage('payment_cards')) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    if (showToast && mounted) setState(() => _refreshing = true);
    try {
      final params = <String, String>{};
      if (_debouncedSearch.trim().isNotEmpty) params['search'] = _debouncedSearch.trim();
      if (_brandFilter != 'All') params['brand'] = _brandFilter;
      if (_autoRenewFilter != 'All') params['autoRenew'] = _autoRenewFilter;
      if (_startDate.isNotEmpty) params['startDate'] = _startDate;
      if (_endDate.isNotEmpty) params['endDate'] = _endDate;

      final qs = Uri(queryParameters: params).query;
      final res = await ApiClient.instance.get('/subscriptions/cards?$qs');
      if (mounted) {
        setState(() {
          _cards = (res['cards'] as List? ?? []).cast<Map<String, dynamic>>();
        });
      }
      if (showToast && mounted) {
        context.read<AlertProvider>().showSuccess('Payment Cards Refreshed', 'Saved Cards Synced With Database.');
      }
    } catch (err) {
      if (mounted) context.read<AlertProvider>().showError('Failed To Load Payment Cards', err.toString());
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
      setState(() => _debouncedSearch = val);
      _loadCards(false);
    });
  }

  void _openViewCardModal(Map<String, dynamic> c) {
    showLedgerModal(
      context: context,
      title: 'Payment Card Details',
      maxWidth: 460,
      builder: (ctx) {
        final p = ctx.palette;
        Widget row(String k, String v, {bool mono = false, Color? color}) => Padding(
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
                      style: mono
                          ? AppTheme.mono(color: color ?? p.ink, size: 12, weight: FontWeight.w600)
                          : AppTheme.body(color: color ?? p.ink, size: 12, weight: FontWeight.w600),
                    ),
                  ),
                ],
              ),
            );

        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            RealisticCreditCard(
              cardNumber: c['cardMasked']?.toString() ?? '',
              cardholderName: c['cardholderName']?.toString() ?? '',
              expiryDate: c['expiryDate']?.toString() ?? '',
              brand: c['brand']?.toString(),
              variant: CardSurfaceVariant.obsidian,
              compact: true,
            ),
            const SizedBox(height: 14),
            row('Cardholder Name', c['cardholderName']?.toString() ?? ''),
            row('Card Brand', c['brand']?.toString() ?? ''),
            row('Masked Number', c['cardMasked']?.toString() ?? '', mono: true),
            row('Expiry Date', c['expiryDate']?.toString() ?? '', mono: true),
            row('Default Card', c['isDefault'] == true ? 'Yes' : 'No'),
            row(
              'Auto-Renewal Consent',
              c['autoRenewConsent'] == true ? 'Enabled' : 'Disabled',
              color: c['autoRenewConsent'] == true ? p.emerald : p.inkMuted,
            ),
            row('Saved Timestamp', AppFormat.dateTime(c['createdAt']), mono: true),
            const SizedBox(height: 16),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                LedgerButton(
                  label: 'Edit',
                  icon: LucideIcons.pencil,
                  variant: LedgerButtonVariant.secondary,
                  onPressed: () {
                    Navigator.of(ctx).pop();
                    _openFormModal(editing: c);
                  },
                ),
                const SizedBox(width: 8),
                LedgerButton(
                  label: 'Close',
                  onPressed: () => Navigator.of(ctx).pop(),
                ),
              ],
            ),
          ],
        );
      },
    );
  }

  void _openFormModal({Map<String, dynamic>? editing}) {
    final isEdit = editing != null;
    final holderCtrl = TextEditingController(text: editing?['cardholderName']?.toString() ?? '');
    final numberCtrl = TextEditingController();
    final expiryCtrl = TextEditingController(text: editing?['expiryDate']?.toString() ?? '');
    final cvvCtrl = TextEditingController();

    bool isDefault = isEdit ? editing['isDefault'] == true : _cards.isEmpty;
    bool autoRenewConsent = isEdit ? editing['autoRenewConsent'] == true : true;
    bool showBack = false;
    Map<String, String> errors = {};
    bool saving = false;

    showLedgerModal(
      context: context,
      title: isEdit ? 'Edit Payment Card' : 'Add Payment Card',
      maxWidth: 520,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            final p = ctx.palette;
            final digits = numberCtrl.text.replaceAll(RegExp(r'\D'), '');
            final previewBrand = digits.isNotEmpty
                ? CardValidation.detectCardBrand(digits)
                : (editing?['brand']?.toString() ?? 'Visa');
            final previewNumber = numberCtrl.text.trim().isNotEmpty
                ? numberCtrl.text
                : (editing?['cardMasked']?.toString() ?? '•••• •••• •••• ••••');

            Future<void> handleSave() async {
              if (saving) return;
              final nextErr = <String, String>{};
              final holder = holderCtrl.text.trim();
              if (holder.isEmpty || !RegExp(r"^[a-zA-Z\s.'-]{2,80}$").hasMatch(holder)) {
                nextErr['cardholderName'] = 'Enter A Valid Cardholder Name (Letters Only).';
              }
              if (!isEdit) {
                if (!CardValidation.isValidCardFormat(digits)) {
                  nextErr['cardNumber'] = 'Card Number Must Be 13 To 19 Digits.';
                }
                if (!RegExp(r'^\d{3,4}$').hasMatch(cvvCtrl.text.trim())) {
                  nextErr['cvv'] = 'CVV Must Be 3 Or 4 Digits.';
                }
              } else if (numberCtrl.text.trim().isNotEmpty && !CardValidation.isValidCardFormat(digits)) {
                nextErr['cardNumber'] = 'Replacement Card Number Must Be 13 To 19 Digits.';
              }
              if (!CardValidation.isExpiryValidAndNotExpired(expiryCtrl.text)) {
                nextErr['expiryDate'] = 'Expiry Must Be Valid MM/YY, Not Expired, And Within 10 Years.';
              }

              setModalState(() => errors = nextErr);
              if (nextErr.isNotEmpty) return;

              setModalState(() => saving = true);
              try {
                final payload = <String, dynamic>{
                  'cardholderName': holder,
                  'expiryDate': expiryCtrl.text.trim(),
                  'isDefault': isDefault,
                  'autoRenewConsent': autoRenewConsent,
                };
                if (!isEdit) {
                  payload['cardNumber'] = digits;
                  payload['cvv'] = cvvCtrl.text.trim();
                } else if (digits.isNotEmpty) {
                  payload['cardNumber'] = digits;
                }

                final res = isEdit
                    ? await ApiClient.instance.put('/subscriptions/cards/${editing['id']}', body: payload)
                    : await ApiClient.instance.post('/subscriptions/cards', body: payload);

                if (ctx.mounted) Navigator.of(ctx).pop();
                if (mounted) {
                  context.read<AlertProvider>().showSuccess(
                        isEdit ? 'Payment Card Updated' : 'Payment Card Added',
                        res['message']?.toString() ?? 'Saved.',
                      );
                  await _loadCards(false);
                  if (mounted) await context.read<AuthProvider>().refreshNotificationCount();
                }
              } catch (err) {
                if (mounted) {
                  context.read<AlertProvider>().showError(
                        isEdit ? 'Update Failed' : 'Add Card Failed',
                        err.toString(),
                      );
                }
              } finally {
                if (ctx.mounted) setModalState(() => saving = false);
              }
            }

            return Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                RealisticCreditCard(
                  cardNumber: previewNumber,
                  cardholderName: holderCtrl.text.isNotEmpty ? holderCtrl.text : 'CARDHOLDER NAME',
                  expiryDate: expiryCtrl.text.isNotEmpty ? expiryCtrl.text : 'MM/YY',
                  cvv: cvvCtrl.text,
                  brand: previewBrand,
                  showBack: showBack,
                  variant: CardSurfaceVariant.obsidian,
                  compact: true,
                ),
                const SizedBox(height: 14),
                const LedgerFieldLabel('Cardholder Name *'),
                TextField(
                  controller: holderCtrl,
                  onTap: () => setModalState(() => showBack = false),
                  onChanged: (_) => setModalState(() => errors.remove('cardholderName')),
                  style: AppTheme.body(color: p.ink, size: 13),
                  decoration: const InputDecoration(hintText: 'e.g. Alex Tan'),
                ),
                LedgerFieldError(errors['cardholderName']),
                const SizedBox(height: 10),
                LedgerFieldLabel(isEdit ? 'Replace Card Number (Optional)' : 'Card Number *'),
                TextField(
                  controller: numberCtrl,
                  keyboardType: TextInputType.number,
                  onTap: () => setModalState(() => showBack = false),
                  onChanged: (val) {
                    final formatted = CardValidation.formatCardNumberInput(val);
                    if (formatted != val) {
                      numberCtrl.value = TextEditingValue(
                        text: formatted,
                        selection: TextSelection.collapsed(offset: formatted.length),
                      );
                    }
                    setModalState(() => errors.remove('cardNumber'));
                  },
                  style: AppTheme.mono(color: p.ink, size: 13),
                  decoration: InputDecoration(
                    hintText: isEdit
                        ? 'Current: ${editing['cardMasked']} (Leave Empty To Keep)'
                        : '4242 4242 4242 4242',
                  ),
                ),
                LedgerFieldError(errors['cardNumber']),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('Expiry Date (MM/YY) *'),
                          TextField(
                            controller: expiryCtrl,
                            keyboardType: TextInputType.number,
                            onTap: () => setModalState(() => showBack = false),
                            onChanged: (val) {
                              final formatted = CardValidation.formatExpiryInput(val);
                              if (formatted != val) {
                                expiryCtrl.value = TextEditingValue(
                                  text: formatted,
                                  selection: TextSelection.collapsed(offset: formatted.length),
                                );
                              }
                              setModalState(() => errors.remove('expiryDate'));
                            },
                            style: AppTheme.mono(color: p.ink, size: 13),
                            decoration: const InputDecoration(hintText: '09/29'),
                          ),
                          LedgerFieldError(errors['expiryDate']),
                        ],
                      ),
                    ),
                    if (!isEdit) ...[
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const LedgerFieldLabel('CVV *'),
                            Focus(
                              onFocusChange: (focused) => setModalState(() => showBack = focused),
                              child: PasswordField(
                                controller: cvvCtrl,
                                keyboardType: TextInputType.number,
                                maxLength: 4,
                                hintText: '123',
                                hasError: errors['cvv'] != null,
                                onChanged: (val) {
                                  final clean = CardValidation.formatCvvInput(val);
                                  if (clean != val) {
                                    cvvCtrl.value = TextEditingValue(
                                      text: clean,
                                      selection: TextSelection.collapsed(offset: clean.length),
                                    );
                                  }
                                  setModalState(() => errors.remove('cvv'));
                                },
                              ),
                            ),
                            LedgerFieldError(errors['cvv']),
                          ],
                        ),
                      ),
                    ],
                  ],
                ),
                const SizedBox(height: 12),
                CheckboxListTile(
                  value: isDefault,
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  controlAffinity: ListTileControlAffinity.leading,
                  title: Text('Set As Default Card', style: AppTheme.body(color: p.ink, size: 12.5, weight: FontWeight.w600)),
                  onChanged: (v) => setModalState(() => isDefault = v ?? false),
                ),
                CheckboxListTile(
                  value: autoRenewConsent,
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  controlAffinity: ListTileControlAffinity.leading,
                  title: Text('Allow Auto-Renewal', style: AppTheme.body(color: p.ink, size: 12.5, weight: FontWeight.w600)),
                  onChanged: (v) => setModalState(() => autoRenewConsent = v ?? false),
                ),
                const SizedBox(height: 14),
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
                      label: isEdit ? 'Update Card' : 'Save Card',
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
      holderCtrl.dispose();
      numberCtrl.dispose();
      expiryCtrl.dispose();
      cvvCtrl.dispose();
    });
  }

  Future<void> _confirmDelete(Map<String, dynamic> c) async {
    await showConfirmDeleteDialog(
      context: context,
      title: 'Delete Saved Payment Card',
      message:
          'Delete ${c['brand']} ${c['cardMasked']}? Any linked automatic subscription renewal will be paused.',
      confirmLabel: 'Delete Card',
      onConfirm: () async {
        final res = await ApiClient.instance.delete('/subscriptions/cards/${c['id']}');
        if (mounted) {
          context.read<AlertProvider>().showSuccess(
                'Payment Card Deleted',
                res['message']?.toString() ?? 'Deleted.',
              );
          await _loadCards(false);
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
      title: 'My Payment Cards',
      subtitle: 'Add, View, Edit & Delete Your Saved Auto-Subscription Payment Cards',
      currentRoute: AppRoutes.paymentCards,
      requiredPageKey: 'payment_cards',
      child: RefreshIndicator(
        onRefresh: () => _loadCards(true),
        child: ListView(
          padding: const EdgeInsets.all(14),
          children: [
            FilterBar(
              searchController: _searchCtrl,
              onSearchChanged: _onSearchChanged,
              searchPlaceholder: 'Search Cardholder Or Last 4 Digits...',
              startDate: _startDate,
              onStartDateChanged: (v) {
                setState(() => _startDate = v);
                _loadCards(false);
              },
              endDate: _endDate,
              onEndDateChanged: (v) {
                setState(() => _endDate = v);
                _loadCards(false);
              },
              status: _brandFilter,
              onStatusChanged: (v) {
                setState(() => _brandFilter = v);
                _loadCards(false);
              },
              statusLabel: 'Brand',
              statusOptions: const [
                FilterOptionItem(value: 'All', label: 'All'),
                FilterOptionItem(value: 'Visa', label: 'Visa'),
                FilterOptionItem(value: 'Mastercard', label: 'Mastercard'),
                FilterOptionItem(value: 'American Express', label: 'Amex'),
                FilterOptionItem(value: 'UnionPay', label: 'UnionPay'),
              ],
              extraFilterSlot: SizedBox(
                width: 175,
                child: LedgerDropdown<String>(
                  value: _autoRenewFilter,
                  items: const [
                    DropdownMenuItem(value: 'All', child: Text('Auto-Renew: All')),
                    DropdownMenuItem(value: 'on', child: Text('Auto-Renewal On')),
                    DropdownMenuItem(value: 'off', child: Text('Manual Only')),
                  ],
                  onChanged: (v) {
                    if (v != null) {
                      setState(() => _autoRenewFilter = v);
                      _loadCards(false);
                    }
                  },
                ),
              ),
              onReset: () {
                _searchCtrl.clear();
                setState(() {
                  _debouncedSearch = '';
                  _brandFilter = 'All';
                  _autoRenewFilter = 'All';
                  _startDate = '';
                  _endDate = '';
                });
                _loadCards(false);
              },
              onRefresh: () => _loadCards(true),
              refreshing: _refreshing,
              bottomLeftSlot: LedgerButton(
                label: 'Add Payment Card',
                icon: LucideIcons.plus,
                onPressed: () => _openFormModal(),
              ),
            ),
            const SizedBox(height: 14),
            if (_loading)
              LedgerCard(
                padding: const EdgeInsets.all(32),
                child: Center(
                  child: Text(t('Loading Payment Cards...'), style: AppTheme.body(color: p.inkMuted, size: 13)),
                ),
              )
            else if (_cards.isEmpty)
              LedgerCard(
                padding: const EdgeInsets.all(32),
                child: Column(
                  children: [
                    Icon(LucideIcons.creditCard, size: 32, color: p.inkMuted),
                    const SizedBox(height: 8),
                    Text('No Saved Payment Cards', style: AppTheme.display(color: p.ink, size: 15, weight: FontWeight.w700)),
                    const SizedBox(height: 5),
                    Text(
                      'Add a payment card below for fast subscription checkout and automated renewals. Full card numbers and CVV are never stored.',
                      textAlign: TextAlign.center,
                      style: AppTheme.body(color: p.inkMuted, size: 12),
                    ),
                    const SizedBox(height: 14),
                    LedgerButton(
                      label: 'Add Your First Card',
                      icon: LucideIcons.plus,
                      onPressed: () => _openFormModal(),
                    ),
                  ],
                ),
              )
            else
              ..._cards.asMap().entries.map((entry) {
                final idx = entry.key;
                final c = entry.value;
                final variant = idx % 3 == 1
                    ? CardSurfaceVariant.platinum
                    : idx % 3 == 2
                        ? CardSurfaceVariant.graphite
                        : CardSurfaceVariant.obsidian;
                return Padding(
                  padding: const EdgeInsets.only(bottom: 14),
                  child: LedgerCard(
                    padding: const EdgeInsets.all(14),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        RealisticCreditCard(
                          cardNumber: c['cardMasked']?.toString() ?? '',
                          cardholderName: c['cardholderName']?.toString() ?? '',
                          expiryDate: c['expiryDate']?.toString() ?? '',
                          brand: c['brand']?.toString(),
                          variant: variant,
                          compact: true,
                        ),
                        const SizedBox(height: 12),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          alignment: WrapAlignment.spaceBetween,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            Wrap(
                              spacing: 6,
                              crossAxisAlignment: WrapCrossAlignment.center,
                              children: [
                                if (c['isDefault'] == true)
                                  LedgerBadge(
                                    icon: LucideIcons.star,
                                    text: 'Default',
                                    bg: p.isDark ? Colors.white : const Color(0xFF111827),
                                    fg: p.isDark ? const Color(0xFF0F172A) : Colors.white,
                                    border: Colors.transparent,
                                  ),
                                Text(
                                  c['autoRenewConsent'] == true ? 'Auto-Renewal On' : 'Manual Only',
                                  style: AppTheme.body(
                                    color: c['autoRenewConsent'] == true ? p.emerald : p.inkMuted,
                                    size: 11.5,
                                    weight: FontWeight.w700,
                                  ),
                                ),
                              ],
                            ),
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
                                  onPressed: () => _openViewCardModal(c),
                                ),
                                LedgerButton(
                                  label: 'Edit',
                                  icon: LucideIcons.pencil,
                                  variant: LedgerButtonVariant.secondary,
                                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6.5),
                                  fontSize: 11.5,
                                  onPressed: () => _openFormModal(editing: c),
                                ),
                                LedgerButton(
                                  label: 'Delete',
                                  icon: LucideIcons.trash2,
                                  variant: LedgerButtonVariant.danger,
                                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6.5),
                                  fontSize: 11.5,
                                  onPressed: () => _confirmDelete(c),
                                ),
                              ],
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
