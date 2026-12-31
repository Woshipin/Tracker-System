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
import '../../shared/widgets/preference_controls.dart';

/// Public & Logged-in Subscription Plans comparison page mirroring frontend/src/app/plans/page.tsx.
class SubscriptionPlansScreen extends StatefulWidget {
  const SubscriptionPlansScreen({super.key});

  @override
  State<SubscriptionPlansScreen> createState() => _SubscriptionPlansScreenState();
}

class _SubscriptionPlansScreenState extends State<SubscriptionPlansScreen> {
  List<Map<String, dynamic>> _plans = [];
  bool _loading = true;
  bool _refreshing = false;
  String _cycle = 'monthly'; // 'monthly' | 'annual'

  @override
  void initState() {
    super.initState();
    _loadPlans();
  }

  Future<void> _loadPlans({bool showToast = false}) async {
    if (showToast) setState(() => _refreshing = true);
    try {
      final res = await ApiClient.instance.request('/plans?status=Active', skipAuth: true);
      final list = ((res['plans'] as List?) ?? [])
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
      if (!mounted) return;
      setState(() => _plans = list);
      if (showToast) {
        context
            .read<AlertProvider>()
            .showSuccess('Plans Refreshed', 'Subscription Plans Synced With Database.');
      }
    } catch (e) {
      if (mounted) {
        context.read<AlertProvider>().showError('Load Plans Failed', e.toString());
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

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final auth = context.watch<AuthProvider>();
    final t = context.watch<LanguageProvider>().t;
    final user = auth.user;

    return Container(
      decoration: BoxDecoration(gradient: p.canvasGradient),
      child: Scaffold(
        backgroundColor: Colors.transparent,
        appBar: AppBar(
          backgroundColor: p.surface.withValues(alpha: 0.96),
          bottom: PreferredSize(
            preferredSize: const Size.fromHeight(1),
            child: Divider(height: 1, color: p.border),
          ),
          leading: IconButton(
            onPressed: () {
              if (Navigator.of(context).canPop()) {
                Navigator.of(context).pop();
              } else {
                Navigator.of(context).pushReplacementNamed(
                  user != null ? AppRoutes.dashboard : AppRoutes.login,
                );
              }
            },
            icon: Icon(LucideIcons.arrowLeft, size: 19, color: p.ink),
          ),
          title: Row(
            children: [
              Icon(LucideIcons.crown, size: 17, color: p.amber),
              const SizedBox(width: 7),
              Expanded(
                child: Text(
                  t('Subscription Plans'),
                  style: AppTheme.display(color: p.ink, size: 15.5, weight: FontWeight.w700),
                ),
              ),
            ],
          ),
          actions: const [
            Padding(
              padding: EdgeInsets.only(right: 10),
              child: Center(child: PreferenceControls(compact: true)),
            ),
          ],
        ),
        body: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            LedgerCard(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  LedgerBadge(
                    text: user != null
                        ? 'Active Plan: ${auth.currentPlanLabel}'
                        : 'Flexible Personal & Executive Plans',
                    icon: LucideIcons.sparkles,
                  ),
                  const SizedBox(height: 10),
                  Text(
                    t('Choose The Right Plan For Your Financial Studio'),
                    style: AppTheme.display(color: p.ink, size: 19, weight: FontWeight.w800),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    t('Upgrade anytime with instant role & AI quota activation, or switch between Monthly and Annual billing.'),
                    style: AppTheme.body(color: p.inkMuted, size: 12.5, height: 1.4),
                  ),
                  const SizedBox(height: 14),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Container(
                        padding: const EdgeInsets.all(3),
                        decoration: BoxDecoration(
                          color: p.surfaceElevated,
                          borderRadius: BorderRadius.circular(11),
                          border: Border.all(color: p.border),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            _cycleBtn(p, 'monthly', 'Monthly Billing'),
                            _cycleBtn(p, 'annual', 'Annual (Save ~17%)'),
                          ],
                        ),
                      ),
                      LedgerButton(
                        label: 'Refresh',
                        icon: LucideIcons.refreshCw,
                        variant: LedgerButtonVariant.secondary,
                        loading: _refreshing,
                        onPressed: () => _loadPlans(showToast: true),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),

            if (_loading)
              const Padding(
                padding: EdgeInsets.all(40),
                child: Center(child: CircularProgressIndicator()),
              )
            else
              ..._plans.map((pl) {
                final id = pl['id']?.toString() ?? '';
                final name = (pl['name'] ?? '').toString();
                final monthly = AppFormat.toDouble(pl['monthlyPrice']);
                final annual = AppFormat.toDouble(pl['annualPrice']);
                final displayPrice = _cycle == 'annual' ? annual / 12 : monthly;
                final isUnlimited = pl['isUnlimitedAi'] == true;
                final recommended = pl['recommended'] == true;
                final isCurrent = user != null &&
                    (auth.activeSubscription?.planId == id ||
                        auth.activeSubscription?.planName.toLowerCase() == name.toLowerCase());
                final features = ((pl['features'] as List?) ?? []).map((e) => e.toString()).toList();

                return Padding(
                  padding: const EdgeInsets.only(bottom: 14),
                  child: LedgerCard(
                    padding: const EdgeInsets.all(18),
                    borderColor: recommended ? p.ink : p.border,
                    borderWidth: recommended ? 1.8 : 1,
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
                                    name,
                                    style: AppTheme.display(color: p.ink, size: 17, weight: FontWeight.w800),
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    (pl['tagline'] ?? '').toString(),
                                    style: AppTheme.body(color: p.inkMuted, size: 12),
                                  ),
                                ],
                              ),
                            ),
                            if (isCurrent)
                              LedgerBadge(
                                text: 'Current',
                                bg: p.emeraldBg,
                                fg: p.emerald,
                                border: p.emeraldBorder,
                              )
                            else if (recommended)
                              LedgerBadge(
                                text: 'Recommended',
                                bg: p.isDark ? Colors.white : const Color(0xFF111827),
                                fg: p.isDark ? const Color(0xFF0F172A) : Colors.white,
                              ),
                          ],
                        ),
                        const SizedBox(height: 14),
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.baseline,
                          textBaseline: TextBaseline.alphabetic,
                          children: [
                            Text(
                              AppFormat.currency(displayPrice, 'MYR'),
                              style: AppTheme.display(color: p.ink, size: 28, weight: FontWeight.w800),
                            ),
                            const SizedBox(width: 4),
                            Text('/ Month', style: AppTheme.body(color: p.inkMuted, size: 12)),
                          ],
                        ),
                        if (_cycle == 'annual' && annual > 0) ...[
                          const SizedBox(height: 3),
                          Text(
                            'Billed Annually: ${AppFormat.currency(annual, 'MYR')} / Year',
                            style: AppTheme.body(color: p.emerald, size: 11.5, weight: FontWeight.w600),
                          ),
                        ],
                        const SizedBox(height: 12),
                        Wrap(
                          spacing: 6,
                          runSpacing: 6,
                          children: [
                            LedgerBadge(
                              text: isUnlimited
                                  ? 'Unlimited AI Credits'
                                  : '${pl['aiMonthlyLimit'] ?? 0} AI Scans / Mo',
                              icon: LucideIcons.sparkles,
                            ),
                            LedgerBadge(
                              text:
                                  '${pl['allowedPagesCount'] ?? 0} / ${pl['totalWorkspacePages'] ?? 20} Workspace Pages',
                              icon: LucideIcons.shieldCheck,
                            ),
                          ],
                        ),
                        const SizedBox(height: 14),
                        ...features.map((f) => Padding(
                              padding: const EdgeInsets.only(bottom: 7),
                              child: Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Icon(LucideIcons.check, size: 14, color: p.emerald),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: Text(f, style: AppTheme.body(color: p.inkSecondary, size: 12.5)),
                                  ),
                                ],
                              ),
                            )),
                        const SizedBox(height: 12),
                        LedgerButton(
                          label: user != null
                              ? (isCurrent ? 'Renew $name' : 'Choose $name')
                              : 'Get Started With $name',
                          variant: recommended
                              ? LedgerButtonVariant.primary
                              : LedgerButtonVariant.secondary,
                          fullWidth: true,
                          onPressed: () {
                            if (user != null) {
                              Navigator.of(context).pushReplacementNamed(
                                AppRoutes.billing,
                                arguments: {'selectPlanId': id, 'cycle': _cycle},
                              );
                            } else {
                              Navigator.of(context).pushReplacementNamed(AppRoutes.register);
                            }
                          },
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

  Widget _cycleBtn(AppPalette p, String key, String label) {
    final active = _cycle == key;
    return GestureDetector(
      onTap: () => setState(() => _cycle = key),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
        decoration: BoxDecoration(
          color: active ? p.surface : Colors.transparent,
          borderRadius: BorderRadius.circular(8),
        ),
        child: Text(
          label,
          style: AppTheme.body(
            color: active ? p.ink : p.inkMuted,
            size: 11.5,
            weight: FontWeight.w700,
          ),
        ),
      ),
    );
  }
}
