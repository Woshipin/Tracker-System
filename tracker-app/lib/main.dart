import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'core/network/api_client.dart';
import 'core/providers/alert_provider.dart';
import 'core/providers/auth_provider.dart';
import 'core/providers/fx_provider.dart';
import 'core/providers/language_provider.dart';
import 'core/providers/theme_provider.dart';
import 'core/providers/version_provider.dart';
import 'core/theme/app_colors.dart';
import 'core/theme/app_theme.dart';
import 'features/admin/admin_audit_screen.dart';
import 'features/admin/admin_overview_screen.dart';
import 'features/admin/admin_plans_screen.dart';
import 'features/admin/admin_roles_screen.dart';
import 'features/admin/admin_subscriptions_screen.dart';
import 'features/admin/admin_transactions_screen.dart';
import 'features/admin/admin_users_screen.dart';
import 'features/auth/login_screen.dart';
import 'features/auth/register_screen.dart';
import 'features/auth/reset_password_screen.dart';
import 'features/billing/billing_screen.dart';
import 'features/billing/payment_cards_screen.dart';
import 'features/billing/transactions_screen.dart';
import 'features/budgets/budgets_screen.dart';
import 'features/dashboard/dashboard_screen.dart';
import 'features/expenses/expenses_screen.dart';
import 'features/friends/friends_screen.dart';
import 'features/groups/groups_screen.dart';
import 'features/income/income_screen.dart';
import 'features/notifications/notifications_screen.dart';
import 'features/plans/subscription_plans_screen.dart';
import 'features/profile/profile_screen.dart';
import 'features/reports/reports_screen.dart';
import 'features/settings/exchange_rates_screen.dart';
import 'features/settings/master_data_screen.dart';
import 'features/splits/public_pay_screen.dart';
import 'features/splits/splits_screen.dart';
import 'shared/widgets/alert_overlay.dart';
import 'shared/widgets/app_shell.dart';
import 'shared/widgets/brand_loader.dart';
import 'shared/widgets/ledger_ui.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await ApiClient.instance.init();

  final themeProvider = ThemeProvider();
  final languageProvider = LanguageProvider();
  final alertProvider = AlertProvider();
  final authProvider = AuthProvider(alert: alertProvider);
  final fxProvider = FxProvider();
  final versionProvider = VersionProvider();

  await Future.wait([
    themeProvider.init(),
    languageProvider.init(),
  ]);

  // Restore existing JWT session & check latest app version in background
  authProvider.refreshUser();
  versionProvider.checkForUpdate();

  runApp(
    TrackerSystemApp(
      themeProvider: themeProvider,
      languageProvider: languageProvider,
      alertProvider: alertProvider,
      authProvider: authProvider,
      fxProvider: fxProvider,
      versionProvider: versionProvider,
    ),
  );
}

class TrackerSystemApp extends StatelessWidget {
  final ThemeProvider themeProvider;
  final LanguageProvider languageProvider;
  final AlertProvider alertProvider;
  final AuthProvider authProvider;
  final FxProvider fxProvider;
  final VersionProvider versionProvider;

  const TrackerSystemApp({
    super.key,
    required this.themeProvider,
    required this.languageProvider,
    required this.alertProvider,
    required this.authProvider,
    required this.fxProvider,
    required this.versionProvider,
  });

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        ChangeNotifierProvider.value(value: themeProvider),
        ChangeNotifierProvider.value(value: languageProvider),
        ChangeNotifierProvider.value(value: alertProvider),
        ChangeNotifierProvider.value(value: authProvider),
        ChangeNotifierProvider.value(value: fxProvider),
        ChangeNotifierProvider.value(value: versionProvider),
      ],
      child: Consumer<ThemeProvider>(
        builder: (context, themeProv, _) {
          return Listener(
            behavior: HitTestBehavior.translucent,
            onPointerDown: (_) => authProvider.recordUserActivity(),
            child: MaterialApp(
              title: 'Tracker System App',
              debugShowCheckedModeBanner: false,
              theme: AppTheme.build(Brightness.light),
              darkTheme: AppTheme.build(Brightness.dark),
              themeMode: themeProv.themeMode,
              builder: (context, child) => AlertOverlay(child: child ?? const SizedBox.shrink()),
              home: const _AppEntryGate(),
              onGenerateRoute: _generateRoute,
            ),
          );
        },
      ),
    );
  }

  static Route<dynamic> _generateRoute(RouteSettings settings) {
    final name = settings.name ?? '';

    // Handle public DuitNow QR Pay link `/pay/<token>`
    if (name.startsWith('${AppRoutes.publicPay}/')) {
      final token = name.substring('${AppRoutes.publicPay}/'.length);
      return MaterialPageRoute(
        settings: settings,
        builder: (_) => PublicPayScreen(token: token),
      );
    }

    Widget page;
    switch (name) {
      case AppRoutes.login:
        page = const LoginScreen();
        break;
      case AppRoutes.register:
        page = const RegisterScreen();
        break;
      case AppRoutes.resetPassword:
        page = const ResetPasswordScreen();
        break;
      case AppRoutes.plans:
        page = const SubscriptionPlansScreen();
        break;
      case AppRoutes.dashboard:
        page = const DashboardScreen();
        break;
      case AppRoutes.notifications:
        page = const NotificationsScreen();
        break;
      case AppRoutes.expenses:
        page = const ExpensesScreen();
        break;
      case AppRoutes.income:
        page = const IncomeScreen();
        break;
      case AppRoutes.budgets:
        page = const BudgetsScreen();
        break;
      case AppRoutes.reports:
        page = const ReportsScreen();
        break;
      case AppRoutes.groups:
        page = const GroupsScreen();
        break;
      case AppRoutes.splits:
        page = const SplitsScreen();
        break;
      case AppRoutes.friends:
        page = const FriendsScreen();
        break;
      case AppRoutes.billing:
        final args = settings.arguments;
        String? planId;
        String? cycle;
        if (args is Map) {
          planId = args['selectPlanId']?.toString();
          cycle = args['cycle']?.toString();
        }
        page = BillingScreen(initialPlanId: planId, initialCycle: cycle);
        break;
      case AppRoutes.paymentCards:
        page = const PaymentCardsScreen();
        break;
      case AppRoutes.transactions:
        page = const TransactionsScreen();
        break;
      case AppRoutes.profile:
        page = const ProfileScreen();
        break;
      case AppRoutes.categories:
        page = const MasterDataScreen(
          resource: 'categories',
          pageKey: 'categories',
          route: AppRoutes.categories,
          title: 'Category',
          subtitle: 'Manage Expense, Income & Friend Categories (System Default & Custom)',
        );
        break;
      case AppRoutes.paymentMethods:
        page = const MasterDataScreen(
          resource: 'payment-methods',
          pageKey: 'payment_methods',
          route: AppRoutes.paymentMethods,
          title: 'Payment Method',
          subtitle: 'Manage Supported Payment Methods Across Expenses, Income & Splits',
        );
        break;
      case AppRoutes.currencies:
        page = const MasterDataScreen(
          resource: 'currencies',
          pageKey: 'currencies',
          route: AppRoutes.currencies,
          title: 'Currency (Live FX)',
          subtitle: 'Manage Global Currencies Used For Multi-Currency Ledger & Live FX Conversion',
        );
        break;
      case AppRoutes.exchangeRates:
        page = const ExchangeRatesScreen();
        break;
      case AppRoutes.lhdnTags:
        page = const MasterDataScreen(
          resource: 'lhdn-tags',
          pageKey: 'lhdn_tags',
          route: AppRoutes.lhdnTags,
          title: 'Malaysia LHDN Tax Relief Tag',
          subtitle: 'Manage Statutory LHDN Tax Relief Categories & Annual Claim Caps (MYR)',
        );
        break;
      case AppRoutes.adminOverview:
        page = const AdminOverviewScreen();
        break;
      case AppRoutes.adminUsers:
        page = const AdminUsersScreen();
        break;
      case AppRoutes.adminPlans:
        page = const AdminPlansScreen();
        break;
      case AppRoutes.adminSubscriptions:
        page = const AdminSubscriptionsScreen();
        break;
      case AppRoutes.adminTransactions:
        page = const AdminTransactionsScreen();
        break;
      case AppRoutes.adminRoles:
        page = const AdminRolesScreen();
        break;
      case AppRoutes.adminAudit:
        page = const AdminAuditScreen();
        break;
      default:
        page = const _AppEntryGate();
    }

    return MaterialPageRoute(settings: settings, builder: (_) => page);
  }
}

class _AppEntryGate extends StatefulWidget {
  const _AppEntryGate();

  @override
  State<_AppEntryGate> createState() => _AppEntryGateState();
}

class _AppEntryGateState extends State<_AppEntryGate> {
  bool _minSplashDone = false;
  bool _updateDialogShown = false;

  @override
  void initState() {
    super.initState();
    // Show smooth Web-parity 3D metallic BrandLoader splash on app launch
    Future<void>.delayed(const Duration(milliseconds: 950), () {
      if (mounted) setState(() => _minSplashDone = true);
    });
  }

  void _maybePromptUpdate(VersionProvider versionProv) {
    if (_updateDialogShown || !versionProv.shouldShowStartupPrompt) return;
    _updateDialogShown = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      showLedgerModal(
        context: context,
        title: 'New App Version Available',
        subtitle: 'Version ${versionProv.latestVersion} is ready (Current: Version ${VersionProvider.currentVersion}).',
        maxWidth: 420,
        builder: (ctx) {
          final p = ctx.palette;
          return Consumer<VersionProvider>(
            builder: (_, vp, _) => Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (vp.releaseNotes.isNotEmpty) ...[
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: p.surfaceSubtle,
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: p.border),
                    ),
                    child: Text(
                      vp.releaseNotes,
                      style: AppTheme.body(color: p.inkSecondary, size: 12, height: 1.45),
                    ),
                  ),
                  const SizedBox(height: 12),
                ],
                if (vp.updating && vp.downloadProgress > 0) ...[
                  LinearProgressIndicator(
                    value: vp.downloadProgress,
                    minHeight: 6,
                    borderRadius: BorderRadius.circular(999),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Downloading v${vp.latestVersion}... ${(vp.downloadProgress * 100).round()}%',
                    style: AppTheme.mono(color: p.inkMuted, size: 11),
                  ),
                  const SizedBox(height: 12),
                ],
                Text(
                  'You can update now, or tap the Update icon in the Version ${VersionProvider.currentVersion} section anytime later.',
                  style: AppTheme.body(color: p.inkMuted, size: 11.5),
                ),
                const SizedBox(height: 16),
                Row(
                  mainAxisAlignment: MainAxisAlignment.end,
                  children: [
                    LedgerButton(
                      label: 'Later',
                      variant: LedgerButtonVariant.secondary,
                      onPressed: vp.updating
                          ? null
                          : () {
                              vp.dismissPromptForLater();
                              Navigator.of(ctx).pop();
                            },
                    ),
                    const SizedBox(width: 8),
                    LedgerButton(
                      label: 'Update Now',
                      icon: LucideIcons.download,
                      loading: vp.updating,
                      loadingText: 'Updating...',
                      onPressed: () async {
                        final res = await vp.startUpdate();
                        if (!ctx.mounted) return;
                        final alert = ctx.read<AlertProvider>();
                        if (res.ok) {
                          alert.showSuccess('App Update', res.message);
                          Navigator.of(ctx).pop();
                        } else {
                          alert.showError('Update Notice', res.message);
                        }
                      },
                    ),
                  ],
                ),
              ],
            ),
          );
        },
      );
    });
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final versionProv = context.watch<VersionProvider>();
    final isBooting = !_minSplashDone || auth.loading;

    if (!isBooting) {
      _maybePromptUpdate(versionProv);
    }

    return AnimatedSwitcher(
      duration: const Duration(milliseconds: 380),
      switchInCurve: Curves.easeOutCubic,
      switchOutCurve: Curves.easeInCubic,
      child: isBooting
          ? const BrandLoader(
              key: ValueKey('boot_loader'),
              label: 'Preparing Your Workspace...',
            )
          : auth.user != null
              ? const DashboardScreen(key: ValueKey('dashboard'))
              : const LoginScreen(key: ValueKey('login')),
    );
  }
}
