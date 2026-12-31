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
import '../../shared/widgets/ledger_ui.dart';
import '../../shared/widgets/password_field.dart';
import '../../shared/widgets/realistic_credit_card.dart';

/// My Subscription Plans screen mirroring frontend/src/app/billing/page.tsx:
/// - Active Plan overview card with Auto-Renew toggle & Browse Plans shortcut
/// - My Subscription Plan Records with instant Auto-Renew control
/// - Monthly / Annual Billing switcher & plan grid
/// - Secure Card Checkout modal with RealisticCreditCard live preview & CVV flip
class BillingScreen extends StatefulWidget {
  final String? initialPlanId;
  final String? initialCycle;

  const BillingScreen({super.key, this.initialPlanId, this.initialCycle});

  @override
  State<BillingScreen> createState() => _BillingScreenState();
}

class _BillingScreenState extends State<BillingScreen> {
  List<Map<String, dynamic>> _plans = [];
  Map<String, dynamic>? _subscription;
  List<Map<String, dynamic>> _subscriptions = [];
  List<Map<String, dynamic>> _cards = [];

  bool _loading = true;
  bool _refreshing = false;
  bool _togglingRenew = false;
  String _billingCycle = 'monthly'; // 'monthly' | 'annual'
  bool _handledInitialPlan = false;

  @override
  void initState() {
    super.initState();
    if (widget.initialCycle == 'annual' || widget.initialCycle == 'monthly') {
      _billingCycle = widget.initialCycle!;
    }
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadData(false));
  }

  Future<void> _loadData(bool showToast) async {
    final auth = context.read<AuthProvider>();
    if (!auth.canAccessPage('billing')) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    if (showToast && mounted) setState(() => _refreshing = true);
    try {
      final results = await Future.wait([
        ApiClient.instance.get('/plans?status=Active', skipAuth: true),
        ApiClient.instance.get('/subscriptions/me'),
      ]);
      final plansRes = results[0];
      final billRes = results[1];
      final loadedPlans = (plansRes['plans'] as List? ?? []).cast<Map<String, dynamic>>();

      if (mounted) {
        setState(() {
          _plans = loadedPlans;
          _subscription = billRes['subscription'] is Map
              ? Map<String, dynamic>.from(billRes['subscription'] as Map)
              : null;
          _subscriptions = (billRes['subscriptions'] as List? ?? []).cast<Map<String, dynamic>>();
          _cards = (billRes['cards'] as List? ?? []).cast<Map<String, dynamic>>();
        });
        if (!_handledInitialPlan && widget.initialPlanId != null && widget.initialPlanId!.isNotEmpty) {
          _handledInitialPlan = true;
          final matched = loadedPlans.cast<Map<String, dynamic>?>().firstWhere(
                (pl) => pl?['id']?.toString() == widget.initialPlanId,
                orElse: () => null,
              );
          if (matched != null) {
            WidgetsBinding.instance.addPostFrameCallback((_) {
              if (mounted) _openPaymentModal(matched);
            });
          }
        }
      }
      if (showToast && mounted) {
        context.read<AlertProvider>().showSuccess(
              'My Subscription Plans Refreshed',
              'Subscription Plan Records Synced With Database.',
            );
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

  Future<void> _toggleAutoRenew(bool enable, {String? targetSubId}) async {
    final subId = targetSubId ?? _subscription?['id']?.toString();
    if (subId == null || subId.isEmpty || _togglingRenew) return;
    setState(() => _togglingRenew = true);
    try {
      final res = await ApiClient.instance.patch(
        '/subscriptions/$subId/auto-renew',
        body: {'autoRenew': enable},
      );
      if (mounted) {
        context.read<AlertProvider>().showSuccess(
              'Auto-Subscription Updated',
              res['message']?.toString() ?? 'Updated.',
            );
        await _loadData(false);
      }
    } catch (err) {
      if (mounted) context.read<AlertProvider>().showError('Update Failed', err.toString());
    } finally {
      if (mounted) setState(() => _togglingRenew = false);
    }
  }

  void _openPaymentModal(Map<String, dynamic> plan) {
    final auth = context.read<AuthProvider>();
    final price = _billingCycle == 'annual'
        ? AppFormat.toDouble(plan['annualPrice'])
        : AppFormat.toDouble(plan['monthlyPrice']);
    final isPaidPlan = price > 0;

    String useSavedCardId = '';
    final holderCtrl = TextEditingController(text: auth.user?.fullName ?? '');
    final numberCtrl = TextEditingController();
    final expiryCtrl = TextEditingController();
    final cvvCtrl = TextEditingController();
    final cvvFocus = FocusNode();

    bool showBack = false;
    bool saveCard = true;
    bool termsAccepted = false;
    Map<String, String> errors = {};
    bool submitting = false;

    showLedgerModal(
      context: context,
      title: '${plan['name']} — ${AppFormat.currency(price, 'MYR')} ($_billingCycle)',
      subtitle: 'Secure Card Checkout',
      maxWidth: 620,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            cvvFocus.removeListener(() {});
            final p = ctx.palette;
            final savedCard = _cards.cast<Map<String, dynamic>?>().firstWhere(
                  (c) => c?['id']?.toString() == useSavedCardId,
                  orElse: () => null,
                );

            Future<void> handleCheckout() async {
              if (submitting) return;
              final nextErr = <String, String>{};
              if (isPaidPlan) {
                if (useSavedCardId.isEmpty) {
                  final holder = holderCtrl.text.trim();
                  final digits = numberCtrl.text.replaceAll(RegExp(r'\D'), '');
                  if (holder.isEmpty || !RegExp(r"^[a-zA-Z\s.'-]{2,80}$").hasMatch(holder)) {
                    nextErr['cardholderName'] = 'Enter A Valid Cardholder Name (Letters Only).';
                  }
                  if (!CardValidation.isValidCardFormat(digits)) {
                    nextErr['cardNumber'] = 'Card Number Must Be 13 To 19 Digits.';
                  }
                  if (!CardValidation.isExpiryValidAndNotExpired(expiryCtrl.text)) {
                    nextErr['expiryDate'] = 'Enter Valid Expiry (MM/YY, Not Expired, Within 10 Years).';
                  }
                  if (!RegExp(r'^\d{3,4}$').hasMatch(cvvCtrl.text.trim())) {
                    nextErr['cvv'] = 'Enter Valid 3 Or 4-Digit CVV.';
                  }
                }
                if (!termsAccepted) {
                  nextErr['termsAccepted'] = 'You Must Agree To The Payment Conditions.';
                }
              }
              setModalState(() => errors = nextErr);
              if (nextErr.isNotEmpty) return;

              setModalState(() => submitting = true);
              try {
                final res = await ApiClient.instance.post(
                  '/subscriptions/checkout',
                  body: {
                    'planId': plan['id'],
                    'billingCycle': _billingCycle,
                    'savedCardId': useSavedCardId.isNotEmpty ? useSavedCardId : null,
                    'cardholderName': holderCtrl.text.trim(),
                    'cardNumber': numberCtrl.text.replaceAll(RegExp(r'\s+'), ''),
                    'expiryDate': expiryCtrl.text.trim(),
                    'cvv': cvvCtrl.text.trim(),
                    'saveCard': isPaidPlan && useSavedCardId.isEmpty ? saveCard : false,
                    'termsAccepted': isPaidPlan ? termsAccepted : true,
                  },
                );
                if (ctx.mounted) Navigator.of(ctx).pop();
                if (mounted) {
                  context.read<AlertProvider>().showSuccess(
                        'Subscription Activated',
                        res['message']?.toString() ?? 'Activated.',
                      );
                  await context.read<AuthProvider>().refreshUser();
                  await _loadData(false);
                }
              } catch (err) {
                if (mounted) context.read<AlertProvider>().showError('Payment Failed', err.toString());
              } finally {
                if (ctx.mounted) setModalState(() => submitting = false);
              }
            }

            return Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (isPaidPlan) ...[
                  RealisticCreditCard(
                    cardNumber: savedCard != null ? savedCard['cardMasked'].toString() : numberCtrl.text,
                    cardholderName: savedCard != null
                        ? savedCard['cardholderName'].toString()
                        : (holderCtrl.text.isNotEmpty ? holderCtrl.text : 'CARDHOLDER NAME'),
                    expiryDate: savedCard != null
                        ? savedCard['expiryDate'].toString()
                        : (expiryCtrl.text.isNotEmpty ? expiryCtrl.text : 'MM/YY'),
                    brand: savedCard?['brand']?.toString(),
                    cvv: cvvCtrl.text,
                    showBack: showBack,
                    variant: plan['slug'] == 'luxury' ? CardSurfaceVariant.obsidian : CardSurfaceVariant.graphite,
                    compact: true,
                  ),
                  const SizedBox(height: 14),
                  if (_cards.isNotEmpty) ...[
                    const LedgerFieldLabel('Payment Card'),
                    LedgerDropdown<String>(
                      value: useSavedCardId,
                      items: [
                        const DropdownMenuItem(value: '', child: Text('Enter A New Payment Card')),
                        ..._cards.map(
                          (c) => DropdownMenuItem(
                            value: c['id'].toString(),
                            child: Text(
                              '${c['brand']} ${c['cardMasked']} (Exp ${c['expiryDate']})',
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                        ),
                      ],
                      onChanged: (v) => setModalState(() {
                        useSavedCardId = v ?? '';
                        errors = {};
                      }),
                    ),
                    const SizedBox(height: 12),
                  ],
                  if (useSavedCardId.isEmpty) ...[
                    const LedgerFieldLabel('Cardholder Name *'),
                    TextField(
                      controller: holderCtrl,
                      onTap: () => setModalState(() => showBack = false),
                      onChanged: (_) => setModalState(() => errors.remove('cardholderName')),
                      style: AppTheme.body(color: p.ink, size: 13),
                    ),
                    LedgerFieldError(errors['cardholderName']),
                    const SizedBox(height: 10),
                    const LedgerFieldLabel('Card Number *'),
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
                      decoration: const InputDecoration(hintText: '4242 4242 4242 4242'),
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
                                  focusNode: cvvFocus,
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
                    ),
                    const SizedBox(height: 10),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                      decoration: BoxDecoration(
                        color: p.surfaceSubtle,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: p.border),
                      ),
                      child: CheckboxListTile(
                        value: saveCard,
                        dense: true,
                        contentPadding: EdgeInsets.zero,
                        controlAffinity: ListTileControlAffinity.leading,
                        title: Text(
                          'Save Payment Card For Auto-Subscription',
                          style: AppTheme.body(color: p.ink, size: 12, weight: FontWeight.w700),
                        ),
                        subtitle: Text(
                          'Masked Card Details Are Vaulted And Auto-Renewed Each Cycle.',
                          style: AppTheme.body(color: p.inkMuted, size: 11),
                        ),
                        onChanged: (v) => setModalState(() => saveCard = v ?? true),
                      ),
                    ),
                  ],
                  const SizedBox(height: 10),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                    decoration: BoxDecoration(
                      color: errors['termsAccepted'] != null ? p.redBg : p.surfaceSubtle,
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(
                        color: errors['termsAccepted'] != null ? p.redSolid : p.borderStrong,
                      ),
                    ),
                    child: CheckboxListTile(
                      value: termsAccepted,
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      controlAffinity: ListTileControlAffinity.leading,
                      title: Text(
                        'I Agree To The Payment Conditions & Recurring Auto-Subscription Policy (${AppFormat.currency(price, 'MYR')} / $_billingCycle).',
                        style: AppTheme.body(color: p.ink, size: 11.5, weight: FontWeight.w600),
                      ),
                      onChanged: (v) => setModalState(() {
                        termsAccepted = v ?? false;
                        errors.remove('termsAccepted');
                      }),
                    ),
                  ),
                  LedgerFieldError(errors['termsAccepted']),
                ] else
                  Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: p.surfaceSubtle,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: p.border),
                    ),
                    child: Text(
                      'No Payment Card Required For Free Plan Activation.',
                      style: AppTheme.body(color: p.inkSecondary, size: 12.5),
                    ),
                  ),
                const SizedBox(height: 16),
                Row(
                  mainAxisAlignment: MainAxisAlignment.end,
                  children: [
                    LedgerButton(
                      label: 'Cancel',
                      variant: LedgerButtonVariant.secondary,
                      onPressed: submitting ? null : () => Navigator.of(ctx).pop(),
                    ),
                    const SizedBox(width: 8),
                    LedgerButton(
                      label: isPaidPlan
                          ? 'Pay ${AppFormat.currency(price, 'MYR')}'
                          : 'Activate ${plan['name']}',
                      icon: LucideIcons.fileCheck,
                      loading: submitting,
                      loadingText: 'Processing Payment...',
                      onPressed: handleCheckout,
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
      cvvFocus.dispose();
    });
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final auth = context.watch<AuthProvider>();
    final t = context.watch<LanguageProvider>().t;
    final currentRole = auth.user?.role ?? 'normal_user';

    return AppShell(
      title: 'My Subscription Plans',
      subtitle: 'View Your Subscription Plan Records, Toggle Auto-Renew & Manage Active Billing',
      currentRoute: AppRoutes.billing,
      requiredPageKey: 'billing',
      child: RefreshIndicator(
        onRefresh: () => _loadData(true),
        child: _loading
            ? Center(
                child: Padding(
                  padding: const EdgeInsets.all(32),
                  child: Text(
                    t('Loading My Subscription Plans...'),
                    style: AppTheme.body(color: p.inkMuted, size: 13),
                  ),
                ),
              )
            : ListView(
                padding: const EdgeInsets.all(14),
                children: [
                  // Active Plan Overview Card
                  LedgerCard(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'YOUR ACTIVE PLAN',
                          style: AppTheme.body(color: p.inkMuted, size: 10.5, weight: FontWeight.w700),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          _subscription != null
                              ? (_subscription!['planName']?.toString() ?? 'Free Plan')
                              : (auth.user?.roleLabel ?? 'Free Plan'),
                          style: AppTheme.display(color: p.ink, size: 18, weight: FontWeight.w800),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          _subscription != null
                              ? 'Cycle: ${_subscription!['billingCycle']} · Expires ${AppFormat.date(_subscription!['expiresAt'])} · Auto-Renew: ${_subscription!['autoRenew'] == true ? 'Enabled' : 'Disabled'}'
                              : 'Currently On Free Plan. Upgrade Anytime To Unlock More AI Credits.',
                          style: AppTheme.body(color: p.inkMuted, size: 12),
                        ),
                        const SizedBox(height: 12),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            LedgerButton(
                              label: 'Refresh',
                              icon: LucideIcons.refreshCw,
                              variant: LedgerButtonVariant.secondary,
                              loading: _refreshing,
                              loadingText: 'Refresh',
                              onPressed: () => _loadData(true),
                            ),
                            LedgerButton(
                              label: 'Browse Subscription Plans',
                              icon: LucideIcons.crown,
                              onPressed: () => Navigator.of(context).pushNamed(AppRoutes.plans),
                            ),
                            if (_subscription != null && AppFormat.toDouble(_subscription!['amount']) > 0)
                              LedgerButton(
                                label: _subscription!['autoRenew'] == true
                                    ? 'Disable Auto-Renew'
                                    : 'Enable Auto-Renew',
                                variant: LedgerButtonVariant.secondary,
                                loading: _togglingRenew,
                                onPressed: () => _toggleAutoRenew(!(_subscription!['autoRenew'] == true)),
                              ),
                          ],
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 14),

                  // My Subscription Plan Records
                  LedgerCard(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Padding(
                          padding: const EdgeInsets.all(14),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'My Subscription Plan Records',
                                style: AppTheme.display(color: p.ink, size: 14, weight: FontWeight.w700),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                'All your active and historical subscription plan records with instant Auto-Renew control.',
                                style: AppTheme.body(color: p.inkMuted, size: 11.5),
                              ),
                            ],
                          ),
                        ),
                        Divider(height: 1, color: p.border),
                        if (_subscriptions.isEmpty)
                          Padding(
                            padding: const EdgeInsets.all(24),
                            child: Text(
                              'No subscription plan records yet. Tap "Browse Subscription Plans" to choose a plan.',
                              textAlign: TextAlign.center,
                              style: AppTheme.body(color: p.inkMuted, size: 12),
                            ),
                          )
                        else
                          ListView.separated(
                            shrinkWrap: true,
                            physics: const NeverScrollableScrollPhysics(),
                            itemCount: _subscriptions.length,
                            separatorBuilder: (_, _) => Divider(height: 1, color: p.borderSubtle),
                            itemBuilder: (_, idx) {
                              final sub = _subscriptions[idx];
                              final isActive = sub['status'].toString().toLowerCase() == 'active';
                              final amount = AppFormat.toDouble(sub['amount']);
                              final autoRenew = sub['autoRenew'] == true;
                              return Padding(
                                padding: const EdgeInsets.all(14),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                      children: [
                                        Expanded(
                                          child: Text(
                                            '${idx + 1}. ${sub['planName']} (${sub['billingCycle']})',
                                            style: AppTheme.display(color: p.ink, size: 13.5, weight: FontWeight.w700),
                                          ),
                                        ),
                                        Text(
                                          AppFormat.currency(amount, 'MYR'),
                                          style: AppTheme.mono(color: p.ink, size: 13.5, weight: FontWeight.w800),
                                        ),
                                      ],
                                    ),
                                    const SizedBox(height: 6),
                                    Wrap(
                                      spacing: 8,
                                      runSpacing: 6,
                                      crossAxisAlignment: WrapCrossAlignment.center,
                                      children: [
                                        LedgerBadge(
                                          text: sub['status'].toString(),
                                          bg: isActive ? p.emeraldBg : p.surfaceSubtle,
                                          fg: isActive ? p.emerald : p.inkSecondary,
                                          border: isActive ? p.emeraldBorder : p.border,
                                        ),
                                        Text(
                                          'Expires: ${AppFormat.date(sub['expiresAt'])}',
                                          style: AppTheme.mono(color: p.inkMuted, size: 11),
                                        ),
                                        if ((sub['cardLast4'] ?? '').toString().isNotEmpty)
                                          Text(
                                            '${sub['cardBrand'] ?? 'Card'} •••• ${sub['cardLast4']}',
                                            style: AppTheme.mono(color: p.inkSecondary, size: 11),
                                          ),
                                      ],
                                    ),
                                    if (isActive && amount > 0) ...[
                                      const SizedBox(height: 10),
                                      LedgerButton(
                                        label: autoRenew ? 'Auto-Renew: ON' : 'Auto-Renew: OFF',
                                        variant: autoRenew ? LedgerButtonVariant.primary : LedgerButtonVariant.secondary,
                                        loading: _togglingRenew,
                                        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6.5),
                                        fontSize: 11.5,
                                        onPressed: () => _toggleAutoRenew(!autoRenew, targetSubId: sub['id'].toString()),
                                      ),
                                    ],
                                  ],
                                ),
                              );
                            },
                          ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 14),

                  // Monthly / Annual Billing Toggle
                  Center(
                    child: Container(
                      padding: const EdgeInsets.all(4),
                      decoration: BoxDecoration(
                        color: p.surface,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: p.borderStrong),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          for (final opt in [
                            ('monthly', 'Monthly Billing'),
                            ('annual', 'Annual Billing (Save ~17%)'),
                          ])
                            InkWell(
                              borderRadius: BorderRadius.circular(9),
                              onTap: () => setState(() => _billingCycle = opt.$1),
                              child: Container(
                                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                                decoration: BoxDecoration(
                                  color: _billingCycle == opt.$1
                                      ? (p.isDark ? Colors.white : const Color(0xFF111827))
                                      : Colors.transparent,
                                  borderRadius: BorderRadius.circular(9),
                                ),
                                child: Text(
                                  opt.$2,
                                  style: AppTheme.body(
                                    color: _billingCycle == opt.$1
                                        ? (p.isDark ? const Color(0xFF0F172A) : Colors.white)
                                        : p.inkMuted,
                                    size: 12,
                                    weight: FontWeight.w700,
                                  ),
                                ),
                              ),
                            ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 14),

                  // Plan Cards
                  ..._plans.map((plan) {
                    final price = _billingCycle == 'annual'
                        ? AppFormat.toDouble(plan['annualPrice'])
                        : AppFormat.toDouble(plan['monthlyPrice']);
                    final isCurrent = _subscription?['planId'] != null
                        ? _subscription!['planId'] == plan['id']
                        : (currentRole == 'normal_user' && plan['slug'] == 'free') ||
                            (currentRole == 'premium_user' && plan['slug'] == 'premium') ||
                            (currentRole == 'luxury_user' && plan['slug'] == 'luxury');
                    final isRec = (currentRole == 'premium_user' && plan['slug'] == 'luxury') ||
                        (currentRole == 'normal_user' && plan['slug'] == 'premium') ||
                        (currentRole != 'premium_user' &&
                            currentRole != 'normal_user' &&
                            plan['recommended'] == true);
                    final features = (plan['features'] as List? ?? []).map((e) => e.toString()).toList();

                    return Padding(
                      padding: const EdgeInsets.only(bottom: 12),
                      child: LedgerCard(
                        padding: const EdgeInsets.all(16),
                        borderColor: isRec ? (p.isDark ? Colors.white : const Color(0xFF111827)) : null,
                        borderWidth: isRec ? 1.8 : 1,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Expanded(
                                  child: Text(
                                    plan['name']?.toString() ?? '',
                                    style: AppTheme.display(color: p.ink, size: 16, weight: FontWeight.w800),
                                  ),
                                ),
                                if (isCurrent)
                                  LedgerBadge(
                                    text: 'Current',
                                    bg: p.emeraldBg,
                                    fg: p.emerald,
                                    border: p.emeraldBorder,
                                  )
                                else if (isRec)
                                  LedgerBadge(
                                    text: 'Recommended',
                                    bg: p.isDark ? Colors.white : const Color(0xFF111827),
                                    fg: p.isDark ? const Color(0xFF0F172A) : Colors.white,
                                    border: Colors.transparent,
                                  ),
                              ],
                            ),
                            if ((plan['tagline'] ?? '').toString().isNotEmpty) ...[
                              const SizedBox(height: 5),
                              Text(plan['tagline'].toString(), style: AppTheme.body(color: p.inkMuted, size: 12)),
                            ],
                            const SizedBox(height: 10),
                            Row(
                              crossAxisAlignment: CrossAxisAlignment.baseline,
                              textBaseline: TextBaseline.alphabetic,
                              children: [
                                Text(
                                  AppFormat.currency(price, 'MYR'),
                                  style: AppTheme.mono(color: p.ink, size: 22, weight: FontWeight.w800),
                                ),
                                const SizedBox(width: 5),
                                Text(
                                  _billingCycle == 'annual' ? '/ Year' : '/ Month',
                                  style: AppTheme.body(color: p.inkMuted, size: 12),
                                ),
                              ],
                            ),
                            const SizedBox(height: 10),
                            Wrap(
                              spacing: 6,
                              runSpacing: 6,
                              children: [
                                LedgerBadge(
                                  icon: LucideIcons.sparkles,
                                  text: plan['isUnlimitedAi'] == true
                                      ? 'Unlimited AI Credits'
                                      : '${plan['aiMonthlyLimit']} AI Scans / Mo',
                                ),
                                if (plan['allowedPagesCount'] != null && plan['totalWorkspacePages'] != null)
                                  LedgerBadge(
                                    icon: LucideIcons.shieldCheck,
                                    text: '${plan['allowedPagesCount']} / ${plan['totalWorkspacePages']} Workspace Pages',
                                  ),
                              ],
                            ),
                            if (features.isNotEmpty) ...[
                              const SizedBox(height: 12),
                              ...features.map(
                                (f) => Padding(
                                  padding: const EdgeInsets.only(bottom: 5),
                                  child: Row(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Icon(LucideIcons.check, size: 14, color: p.ink),
                                      const SizedBox(width: 7),
                                      Expanded(
                                        child: Text(f, style: AppTheme.body(color: p.inkSecondary, size: 12)),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            ],
                            const SizedBox(height: 14),
                            LedgerButton(
                              label: isCurrent ? 'Renew ${plan['name']}' : 'Choose ${plan['name']}',
                              variant: isRec ? LedgerButtonVariant.primary : LedgerButtonVariant.secondary,
                              fullWidth: true,
                              onPressed: () => _openPaymentModal(plan),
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
