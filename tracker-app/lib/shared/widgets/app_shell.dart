import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import '../../core/providers/alert_provider.dart';
import '../../core/providers/auth_provider.dart';
import '../../core/providers/language_provider.dart';
import '../../core/providers/theme_provider.dart';
import '../../core/providers/version_provider.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';
import 'brand_loader.dart';
import 'ledger_ui.dart';
import 'preference_controls.dart';
import 'robot_chatbot_3d.dart';

class AppNavItem {
  final String route;
  final String label;
  final String pageKey;
  final IconData icon;
  final bool isReminder;

  const AppNavItem({
    required this.route,
    required this.label,
    required this.pageKey,
    required this.icon,
    this.isReminder = false,
  });
}

/// Exact Sidebar sections & item ordering mirrored 100% from frontend/src/components/AppShell.tsx.
class AppRoutes {
  static const login = '/login';
  static const register = '/register';
  static const resetPassword = '/reset-password';
  static const plans = '/plans';
  static const publicPay = '/pay';

  static const dashboard = '/dashboard';
  static const notifications = '/notifications';
  static const expenses = '/expenses';
  static const income = '/income';
  static const budgets = '/budgets';
  static const reports = '/reports';
  static const groups = '/groups';
  static const splits = '/splits';
  static const friends = '/friends';
  static const billing = '/billing';
  static const paymentCards = '/payment-cards';
  static const transactions = '/transactions';
  static const profile = '/profile';
  static const categories = '/categories';
  static const paymentMethods = '/payment-methods';
  static const currencies = '/currencies';
  static const exchangeRates = '/exchange-rates';
  static const lhdnTags = '/lhdn-tags';

  static const adminOverview = '/admin/overview';
  static const adminUsers = '/admin/users';
  static const adminPlans = '/admin/plans';
  static const adminSubscriptions = '/admin/subscriptions';
  static const adminTransactions = '/admin/transactions';
  static const adminRoles = '/admin/roles';
  static const adminAudit = '/admin/audit';
}

const List<AppNavItem> kOverviewNav = [
  AppNavItem(route: AppRoutes.dashboard, label: 'Dashboard', pageKey: 'dashboard', icon: LucideIcons.layoutDashboard),
  AppNavItem(route: AppRoutes.notifications, label: 'Notifications', pageKey: 'notifications', icon: LucideIcons.bell, isReminder: true),
];

const List<AppNavItem> kFinanceNav = [
  AppNavItem(route: AppRoutes.expenses, label: 'Expense Tracker', pageKey: 'expenses', icon: LucideIcons.receipt),
  AppNavItem(route: AppRoutes.income, label: 'Income Records', pageKey: 'income', icon: LucideIcons.wallet),
  AppNavItem(route: AppRoutes.budgets, label: 'Budgets & Alerts', pageKey: 'budgets', icon: LucideIcons.target),
  AppNavItem(route: AppRoutes.reports, label: 'Tax & Reports', pageKey: 'reports', icon: LucideIcons.fileSpreadsheet),
];

const List<AppNavItem> kSocialTripsNav = [
  AppNavItem(route: AppRoutes.groups, label: 'Group Trips', pageKey: 'groups', icon: LucideIcons.plane),
];

const List<AppNavItem> kFriendsNav = [
  AppNavItem(route: AppRoutes.splits, label: 'Friend Splits & Tags', pageKey: 'splits', icon: LucideIcons.users),
  AppNavItem(route: AppRoutes.friends, label: 'Friend Records', pageKey: 'friends', icon: LucideIcons.userPlus),
];

const List<AppNavItem> kBillingNav = [
  AppNavItem(route: AppRoutes.billing, label: 'My Subscription Plans', pageKey: 'billing', icon: LucideIcons.layers),
  AppNavItem(route: AppRoutes.paymentCards, label: 'My Payment Cards', pageKey: 'payment_cards', icon: LucideIcons.creditCard),
  AppNavItem(route: AppRoutes.transactions, label: 'Transactions', pageKey: 'transactions', icon: LucideIcons.receiptText),
];

const AppNavItem kProfileNav = AppNavItem(
  route: AppRoutes.profile,
  label: 'Profile & Security',
  pageKey: 'profile',
  icon: LucideIcons.circleUserRound,
);

const List<AppNavItem> kSettingNav = [
  AppNavItem(route: AppRoutes.categories, label: 'Category', pageKey: 'categories', icon: LucideIcons.tags),
  AppNavItem(route: AppRoutes.paymentMethods, label: 'Payment Method', pageKey: 'payment_methods', icon: LucideIcons.walletCards),
  AppNavItem(route: AppRoutes.currencies, label: 'Currency (Live FX)', pageKey: 'currencies', icon: LucideIcons.coins),
  AppNavItem(route: AppRoutes.exchangeRates, label: 'Live Exchange Rates', pageKey: 'exchange_rates', icon: LucideIcons.globe),
  AppNavItem(route: AppRoutes.lhdnTags, label: 'Malaysia LHDN Tax Relief Tag', pageKey: 'lhdn_tags', icon: LucideIcons.landmark),
];

const List<AppNavItem> kAdminNav = [
  AppNavItem(route: AppRoutes.adminOverview, label: 'SaaS Overview', pageKey: 'admin_overview', icon: LucideIcons.layoutGrid),
  AppNavItem(route: AppRoutes.adminUsers, label: 'User Management', pageKey: 'admin_users', icon: LucideIcons.usersRound),
  AppNavItem(route: AppRoutes.adminPlans, label: 'Plan & AI Quotas', pageKey: 'admin_plans', icon: LucideIcons.slidersHorizontal),
  AppNavItem(route: AppRoutes.adminSubscriptions, label: 'All Subscriptions', pageKey: 'admin_subscriptions', icon: LucideIcons.layers),
  AppNavItem(route: AppRoutes.adminTransactions, label: 'All Transactions', pageKey: 'admin_transactions', icon: LucideIcons.receiptText),
  AppNavItem(route: AppRoutes.adminRoles, label: 'Role & Access Settings', pageKey: 'admin_roles', icon: LucideIcons.shieldCheck),
  AppNavItem(route: AppRoutes.adminAudit, label: 'System Audit Logs', pageKey: 'admin_audit', icon: LucideIcons.activity),
];

/// Persistent application frame replicating AppShell.tsx:
/// - Top bar with Hamburger menu, Page Title/Subtitle, Subscription Plans, 3D AI Assistant, Notification Bell
/// - Sectioned Drawer (Overview, Finance, Social & Trips + Friends dropdown, Preferences & System: Billing & Plans -> Profile & Security -> Setting dropdown, Administration) + Bottom Account Card (Name, Email, Role Name, Sign Out)
/// - 5-tab Mobile Bottom Navigation Bar (Dashboard, Expense, Income, Splits, Admin/Friends)
/// - RBAC Page Lock Shield when user lacks `requiredPageKey`
class AppShell extends StatefulWidget {
  final String title;
  final String? subtitle;
  final String currentRoute;
  final String? requiredPageKey;
  final Widget child;
  final Widget? floatingActionButton;

  const AppShell({
    super.key,
    required this.title,
    this.subtitle,
    required this.currentRoute,
    this.requiredPageKey,
    required this.child,
    this.floatingActionButton,
  });

  @override
  State<AppShell> createState() => _AppShellState();
}

class _AppShellState extends State<AppShell> {
  final _scaffoldKey = GlobalKey<ScaffoldState>();

  late bool _friendsOpen;
  late bool _billingOpen;
  late bool _settingOpen;

  @override
  void initState() {
    super.initState();
    _friendsOpen = kFriendsNav.any((i) => i.route == widget.currentRoute);
    _billingOpen = kBillingNav.any((i) => i.route == widget.currentRoute);
    _settingOpen = kSettingNav.any((i) => i.route == widget.currentRoute);
  }

  void _navigateTo(String route) {
    if (route == widget.currentRoute) return;
    Navigator.of(context).pushReplacementNamed(route);
  }

  void _openAiModal() {
    showLedgerModal(
      context: context,
      title: '小追 (Aria) · Tracker System AI Assistant',
      fullScreen: true,
      builder: (_) => const RobotChatbot3D(compact: true),
    );
  }

  Future<void> _handleLogout() async {
    final auth = context.read<AuthProvider>();
    final alert = context.read<AlertProvider>();
    await auth.logout('manual');
    alert.showSuccess('Signed Out', 'You Have Been Safely Signed Out Of Tracker System App.');
    if (mounted) {
      Navigator.of(context).pushNamedAndRemoveUntil(AppRoutes.login, (_) => false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final auth = context.watch<AuthProvider>();
    final themeProv = context.watch<ThemeProvider>();
    final t = context.watch<LanguageProvider>().t;

    if (auth.loading) {
      return const BrandLoader(label: 'Preparing Your Workspace...');
    }
    final user = auth.user;
    if (user == null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) {
          Navigator.of(context).pushNamedAndRemoveUntil(AppRoutes.login, (_) => false);
        }
      });
      return const BrandLoader(label: 'Redirecting To Sign In...');
    }

    final visibleAdminItems = kAdminNav.where((item) {
      if (user.isSuperAdmin) return true;
      if (!user.isAdminRole) return false;
      return auth.canAccessPage(item.pageKey);
    }).toList();

    final hasAccess = widget.requiredPageKey == null || auth.canAccessPage(widget.requiredPageKey!);

    final bottomTabs = [
      (route: AppRoutes.dashboard, label: 'Dashboard', icon: LucideIcons.layoutDashboard),
      (route: AppRoutes.expenses, label: 'Expense', icon: LucideIcons.receipt),
      (route: AppRoutes.income, label: 'Income', icon: LucideIcons.wallet),
      (route: AppRoutes.splits, label: 'Splits', icon: LucideIcons.users),
      visibleAdminItems.isNotEmpty
          ? (route: AppRoutes.adminOverview, label: 'Admin', icon: LucideIcons.shieldCheck)
          : (route: AppRoutes.friends, label: 'Friends', icon: LucideIcons.userPlus),
    ];

    return Listener(
      onPointerDown: (_) => auth.recordUserActivity(),
      child: Container(
        decoration: BoxDecoration(gradient: p.canvasGradient),
        child: Scaffold(
          key: _scaffoldKey,
          backgroundColor: Colors.transparent,
          drawer: _buildDrawer(context, p, auth, themeProv, visibleAdminItems),
          floatingActionButton: widget.floatingActionButton,
          appBar: AppBar(
            backgroundColor: p.surface.withValues(alpha: 0.96),
            surfaceTintColor: Colors.transparent,
            elevation: 0,
            bottom: PreferredSize(
              preferredSize: const Size.fromHeight(1),
              child: Divider(height: 1, color: p.border),
            ),
            leading: IconButton(
              icon: Icon(LucideIcons.menu, size: 20, color: p.inkSecondary),
              onPressed: () => _scaffoldKey.currentState?.openDrawer(),
              tooltip: 'Open Navigation Menu',
            ),
            titleSpacing: 0,
            title: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  t(widget.title),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: AppTheme.display(color: p.ink, size: 15.5, weight: FontWeight.w700),
                ),
                if (widget.subtitle != null && widget.subtitle!.isNotEmpty)
                  Text(
                    t(widget.subtitle!),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: AppTheme.body(color: p.inkMuted, size: 10.5),
                  ),
              ],
            ),
            actions: [
              // Subscription Plans crown button
              IconButton(
                tooltip: t('Subscription Plans'),
                onPressed: () => Navigator.of(context).pushNamed(AppRoutes.plans),
                icon: Container(
                  padding: const EdgeInsets.all(6),
                  decoration: BoxDecoration(
                    color: p.surfaceSubtle,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: p.border),
                  ),
                  child: Icon(LucideIcons.crown, size: 16, color: p.amber),
                ),
              ),
              // 3D AI Assistant quick trigger
              if (auth.canAccessPage('ai_analysis'))
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 9),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(999),
                    onTap: _openAiModal,
                    child: Container(
                      padding: const EdgeInsets.fromLTRB(5, 3, 10, 3),
                      decoration: BoxDecoration(
                        gradient: p.primaryButtonGradient,
                        borderRadius: BorderRadius.circular(999),
                        border: Border.all(color: p.primaryButtonBorder),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Robot3DAvatar(size: 22),
                          const SizedBox(width: 4),
                          Text(
                            'AI',
                            style: AppTheme.body(
                              color: p.primaryButtonText,
                              size: 11,
                              weight: FontWeight.w700,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              // Notifications bell with unread badge
              Padding(
                padding: const EdgeInsets.only(right: 8, left: 4),
                child: InkWell(
                  borderRadius: BorderRadius.circular(10),
                  onTap: () => _navigateTo(AppRoutes.notifications),
                  child: Stack(
                    clipBehavior: Clip.none,
                    children: [
                      Container(
                        padding: const EdgeInsets.all(7.5),
                        decoration: BoxDecoration(
                          color: auth.unreadNotifications > 0 ? p.redBg : p.surfaceSubtle,
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(
                            color: auth.unreadNotifications > 0 ? p.redBorder : p.border,
                          ),
                        ),
                        child: Icon(
                          LucideIcons.bell,
                          size: 16,
                          color: auth.unreadNotifications > 0 ? p.red : p.inkSecondary,
                        ),
                      ),
                      if (auth.unreadNotifications > 0)
                        Positioned(
                          top: -4,
                          right: -4,
                          child: Container(
                            constraints: const BoxConstraints(minWidth: 17),
                            height: 17,
                            padding: const EdgeInsets.symmetric(horizontal: 4),
                            decoration: BoxDecoration(
                              color: p.redSolid,
                              borderRadius: BorderRadius.circular(999),
                            ),
                            alignment: Alignment.center,
                            child: Text(
                              auth.unreadNotifications > 9 ? '9+' : '${auth.unreadNotifications}',
                              style: AppTheme.mono(color: Colors.white, size: 9.5, weight: FontWeight.w700),
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            ],
          ),
          body: hasAccess
              ? widget.child
              : Center(
                  child: Padding(
                    padding: const EdgeInsets.all(20),
                    child: LedgerCard(
                      padding: const EdgeInsets.all(24),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Container(
                            width: 48,
                            height: 48,
                            decoration: BoxDecoration(
                              color: p.redBg,
                              borderRadius: BorderRadius.circular(14),
                              border: Border.all(color: p.redBorder),
                            ),
                            child: Icon(LucideIcons.lock, color: p.redSolid, size: 22),
                          ),
                          const SizedBox(height: 14),
                          Text(
                            t('Page Access Restricted'),
                            style: AppTheme.display(color: p.ink, size: 17, weight: FontWeight.w700),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            '${t(widget.title)} is not included in your current plan (${auth.currentPlanLabel}) or role.',
                            textAlign: TextAlign.center,
                            style: AppTheme.body(color: p.inkMuted, size: 12.5, height: 1.45),
                          ),
                          const SizedBox(height: 16),
                          Wrap(
                            spacing: 10,
                            children: [
                              LedgerButton(
                                label: 'View Subscription Plans',
                                icon: LucideIcons.crown,
                                onPressed: () => Navigator.of(context).pushNamed(AppRoutes.plans),
                              ),
                              LedgerButton(
                                label: 'Dashboard',
                                variant: LedgerButtonVariant.secondary,
                                onPressed: () => _navigateTo(AppRoutes.dashboard),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
          bottomNavigationBar: Container(
            decoration: BoxDecoration(
              color: p.surface,
              border: Border(top: BorderSide(color: p.border)),
            ),
            child: SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
                child: Row(
                  children: bottomTabs.map((tab) {
                    final active = widget.currentRoute == tab.route ||
                        (tab.route == AppRoutes.adminOverview &&
                            widget.currentRoute.startsWith('/admin'));
                    return Expanded(
                      child: InkWell(
                        borderRadius: BorderRadius.circular(11),
                        onTap: () => _navigateTo(tab.route),
                        child: Container(
                          padding: const EdgeInsets.symmetric(vertical: 6),
                          decoration: BoxDecoration(
                            color: active
                                ? (p.isDark ? p.surfaceHover : const Color(0xFF111827))
                                : Colors.transparent,
                            borderRadius: BorderRadius.circular(11),
                          ),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(
                                tab.icon,
                                size: 18,
                                color: active ? Colors.white : p.inkMuted,
                              ),
                              const SizedBox(height: 3),
                              Text(
                                t(tab.label),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: AppTheme.body(
                                  color: active ? Colors.white : p.inkMuted,
                                  size: 10,
                                  weight: FontWeight.w600,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    );
                  }).toList(),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildDrawer(
    BuildContext context,
    AppPalette p,
    AuthProvider auth,
    ThemeProvider themeProv,
    List<AppNavItem> visibleAdminItems,
  ) {
    final t = context.watch<LanguageProvider>().t;
    final user = auth.user!;

    return Drawer(
      width: 292,
      backgroundColor: p.surface,
      child: SafeArea(
        child: Column(
          children: [
            // Brand header
            Container(
              padding: const EdgeInsets.fromLTRB(16, 14, 10, 12),
              decoration: BoxDecoration(border: Border(bottom: BorderSide(color: p.border))),
              child: Row(
                children: [
                  Container(
                    width: 34,
                    height: 34,
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(10),
                      gradient: const LinearGradient(
                        colors: [Color(0xFF111827), Color(0xFF27272A), Color(0xFF52525B)],
                      ),
                    ),
                    alignment: Alignment.center,
                    child: Text(
                      'TS',
                      style: AppTheme.display(color: Colors.white, size: 12, weight: FontWeight.w800),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          t('Tracker System App'),
                          style: AppTheme.display(color: p.ink, size: 13.5, weight: FontWeight.w700),
                        ),
                        Text(
                          t('Financial Control Studio'),
                          style: AppTheme.body(color: p.inkMuted, size: 10.5),
                        ),
                      ],
                    ),
                  ),
                  IconButton(
                    onPressed: () => Navigator.of(context).pop(),
                    icon: Icon(LucideIcons.x, size: 18, color: p.inkMuted),
                  ),
                ],
              ),
            ),

            // Preference Controls inside drawer
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 12, 14, 6),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const PreferenceControls(compact: true),
                  if (auth.aiQuota != null)
                    LedgerBadge(
                      text: auth.aiQuota!.isUnlimited
                          ? 'AI: ∞'
                          : 'AI: ${auth.aiQuota!.remaining}/${auth.aiQuota!.limit}',
                      icon: LucideIcons.sparkles,
                    ),
                ],
              ),
            ),

            // Scrollable sections
            Expanded(
              child: ListView(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                children: [
                  _sectionLabel(p, 'OVERVIEW'),
                  ...kOverviewNav.map((i) => _drawerItem(p, auth, themeProv, i)),

                  _sectionDivider(p),
                  _sectionLabel(p, 'FINANCE'),
                  ...kFinanceNav.map((i) => _drawerItem(p, auth, themeProv, i)),

                  _sectionDivider(p),
                  _sectionLabel(p, 'SOCIAL & TRIPS'),
                  ...kSocialTripsNav.map((i) => _drawerItem(p, auth, themeProv, i)),
                  _drawerGroup(
                    p: p,
                    auth: auth,
                    themeProv: themeProv,
                    label: 'Friends',
                    icon: LucideIcons.users,
                    items: kFriendsNav,
                    isOpen: _friendsOpen,
                    onToggle: () => setState(() => _friendsOpen = !_friendsOpen),
                  ),

                  _sectionDivider(p),
                  _sectionLabel(p, 'PREFERENCES & SYSTEM'),
                  // Exact requested order: Billing & Plans -> Profile & Security -> Setting
                  _drawerGroup(
                    p: p,
                    auth: auth,
                    themeProv: themeProv,
                    label: 'Billing & Plans',
                    icon: LucideIcons.creditCard,
                    items: kBillingNav,
                    isOpen: _billingOpen,
                    onToggle: () => setState(() => _billingOpen = !_billingOpen),
                  ),
                  _drawerItem(p, auth, themeProv, kProfileNav),
                  _drawerGroup(
                    p: p,
                    auth: auth,
                    themeProv: themeProv,
                    label: 'Setting',
                    icon: LucideIcons.settings,
                    items: kSettingNav,
                    isOpen: _settingOpen,
                    onToggle: () => setState(() => _settingOpen = !_settingOpen),
                  ),

                  if (visibleAdminItems.isNotEmpty) ...[
                    _sectionDivider(p),
                    _sectionLabel(p, 'ADMINISTRATION'),
                    ...visibleAdminItems.map((i) => _drawerItem(p, auth, themeProv, i)),
                  ],
                ],
              ),
            ),

            // Bottom Account Card: Account Name, Email & Role Name + Sign Out
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: p.surfaceSubtle,
                border: Border(top: BorderSide(color: p.border)),
              ),
              child: Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: p.surface,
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
                          child: InkWell(
                            onTap: () {
                              Navigator.of(context).pop();
                              _navigateTo(AppRoutes.profile);
                            },
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  user.fullName,
                                  style: AppTheme.body(
                                    color: p.ink,
                                    size: 12.5,
                                    weight: FontWeight.w700,
                                  ),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  user.email,
                                  style: AppTheme.body(color: p.inkMuted, size: 11),
                                ),
                              ],
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        InkWell(
                          borderRadius: BorderRadius.circular(8),
                          onTap: () {
                            Navigator.of(context).pop();
                            _handleLogout();
                          },
                          child: Container(
                            padding: const EdgeInsets.all(7),
                            decoration: BoxDecoration(
                              color: p.redBg,
                              borderRadius: BorderRadius.circular(8),
                              border: Border.all(color: p.redBorder),
                            ),
                            child: Icon(LucideIcons.logOut, size: 15, color: p.red),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Divider(height: 1, color: p.borderSubtle),
                    const SizedBox(height: 8),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3.5),
                      decoration: BoxDecoration(
                        color: p.isDark ? p.surfaceHover : const Color(0xFF111827),
                        borderRadius: BorderRadius.circular(6),
                        border: Border.all(color: p.borderStrong),
                      ),
                      child: Text(
                        user.roleLabel,
                        style: AppTheme.body(
                          color: Colors.white,
                          size: 10.5,
                          weight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            // Version 1.0.1 section with dedicated Update icon button
            Consumer<VersionProvider?>(
              builder: (ctx, vp, _) {
                final hasUpdate = vp?.hasUpdate ?? false;
                final checking = vp?.checking ?? false;
                final updating = vp?.updating ?? false;
                final latest = vp?.latestVersion ?? VersionProvider.currentVersion;
                return Padding(
                  padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                    decoration: BoxDecoration(
                      color: p.surfaceSubtle,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(
                        color: hasUpdate ? p.emerald : p.border,
                      ),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Version ${VersionProvider.currentVersion}',
                                style: AppTheme.mono(
                                  color: p.ink,
                                  size: 11.5,
                                  weight: FontWeight.w700,
                                ),
                              ),
                              if (hasUpdate)
                                Text(
                                  'v$latest Available · Tap to update',
                                  style: AppTheme.body(
                                    color: p.emerald,
                                    size: 10.5,
                                    weight: FontWeight.w600,
                                  ),
                                ),
                            ],
                          ),
                        ),
                        InkWell(
                          borderRadius: BorderRadius.circular(9),
                          onTap: (vp == null || checking || updating)
                              ? null
                              : () async {
                                  final alert = ctx.read<AlertProvider>();
                                  if (vp.hasUpdate) {
                                    final res = await vp.startUpdate();
                                    if (res.ok) {
                                      alert.showSuccess('App Update', res.message);
                                    } else {
                                      alert.showError('Update Notice', res.message);
                                    }
                                  } else {
                                    final found = await vp.checkForUpdate(resetDismissed: true);
                                    if (found) {
                                      alert.showSuccess(
                                        'New Version Available',
                                        'Version ${vp.latestVersion} is ready. Tap the update icon to install.',
                                      );
                                    } else {
                                      alert.showSuccess(
                                        'Up To Date',
                                        'You are running the latest Version ${VersionProvider.currentVersion}.',
                                      );
                                    }
                                  }
                                },
                          child: Container(
                            padding: const EdgeInsets.all(7),
                            decoration: BoxDecoration(
                              color: hasUpdate ? p.emeraldSolid : p.surface,
                              borderRadius: BorderRadius.circular(9),
                              border: Border.all(
                                color: hasUpdate ? p.emeraldSolid : p.borderStrong,
                              ),
                            ),
                            child: (checking || updating)
                                ? SizedBox(
                                    width: 14,
                                    height: 14,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                      color: hasUpdate ? Colors.white : p.ink,
                                    ),
                                  )
                                : Icon(
                                    hasUpdate ? LucideIcons.download : LucideIcons.refreshCw,
                                    size: 14,
                                    color: hasUpdate ? Colors.white : p.inkSecondary,
                                  ),
                          ),
                        ),
                      ],
                    ),
                  ),
                );
              },
            ),
          ],
        ),
      ),
    );
  }

  Widget _sectionLabel(AppPalette p, String text) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(10, 4, 10, 6),
      child: Text(
        text,
        style: AppTheme.body(color: p.inkMuted, size: 10, weight: FontWeight.w800)
            .copyWith(letterSpacing: 1.1),
      ),
    );
  }

  Widget _sectionDivider(AppPalette p) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Divider(height: 1, color: p.borderSubtle),
      );

  Widget _drawerItem(
    AppPalette p,
    AuthProvider auth,
    ThemeProvider themeProv,
    AppNavItem item, {
    bool isSubItem = false,
  }) {
    final t = context.watch<LanguageProvider>().t;
    final active = widget.currentRoute == item.route;
    final allowed = auth.canAccessPage(item.pageKey);
    final count = auth.sidebarCounts[item.pageKey] ?? 0;
    final notifCount = item.isReminder
        ? (auth.unreadNotifications > count ? auth.unreadNotifications : count)
        : count;
    final hasAlert = item.isReminder && themeProv.redAlertBorderEnabled && notifCount > 0;

    return Padding(
      padding: const EdgeInsets.only(bottom: 3),
      child: InkWell(
        borderRadius: BorderRadius.circular(11),
        onTap: () {
          Navigator.of(context).pop();
          if (!allowed) {
            context.read<AlertProvider>().showError(
                  'Page Access Restricted',
                  '${item.label} Is Not Included In Your Current Plan (${auth.currentPlanLabel}) Or Role.',
                );
            return;
          }
          _navigateTo(item.route);
        },
        child: Container(
          padding: EdgeInsets.symmetric(horizontal: 10, vertical: isSubItem ? 7.5 : 9),
          decoration: BoxDecoration(
            gradient: active
                ? (p.isDark
                    ? const LinearGradient(colors: [Color(0xFF24344F), Color(0xFF1B273D)])
                    : const LinearGradient(colors: [Color(0xFF111827), Color(0xFF334155)]))
                : null,
            color: active ? null : (hasAlert ? p.redBg : Colors.transparent),
            borderRadius: BorderRadius.circular(11),
            border: Border.all(
              color: active
                  ? (hasAlert ? p.redSolid : Colors.transparent)
                  : (hasAlert ? p.redSolid : Colors.transparent),
            ),
          ),
          child: Row(
            children: [
              Icon(
                item.icon,
                size: isSubItem ? 15 : 16.5,
                color: !allowed
                    ? p.inkMuted
                    : active
                        ? Colors.white
                        : (hasAlert ? p.red : p.inkSecondary),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  t(item.label),
                  style: AppTheme.body(
                    color: !allowed
                        ? p.inkMuted
                        : active
                            ? Colors.white
                            : (hasAlert ? p.red : p.inkSecondary),
                    size: isSubItem ? 12 : 13,
                    weight: active ? FontWeight.w700 : FontWeight.w500,
                  ),
                ),
              ),
              if (!allowed)
                Icon(LucideIcons.lock, size: 12, color: p.inkMuted)
              else if (notifCount > 0)
                Container(
                  constraints: const BoxConstraints(minWidth: 20),
                  height: 18,
                  padding: const EdgeInsets.symmetric(horizontal: 6),
                  decoration: BoxDecoration(
                    color: item.isReminder
                        ? p.redSolid
                        : (active ? Colors.white : p.surfaceElevated),
                    borderRadius: BorderRadius.circular(999),
                  ),
                  alignment: Alignment.center,
                  child: Text(
                    notifCount > 99 ? '99+' : '$notifCount',
                    style: AppTheme.mono(
                      color: item.isReminder
                          ? Colors.white
                          : (active ? const Color(0xFF0F172A) : p.inkSecondary),
                      size: 10,
                      weight: FontWeight.w700,
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _drawerGroup({
    required AppPalette p,
    required AuthProvider auth,
    required ThemeProvider themeProv,
    required String label,
    required IconData icon,
    required List<AppNavItem> items,
    required bool isOpen,
    required VoidCallback onToggle,
  }) {
    final t = context.watch<LanguageProvider>().t;
    final hasActiveChild = items.any((c) => c.route == widget.currentRoute);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.only(bottom: 3),
          child: InkWell(
            borderRadius: BorderRadius.circular(11),
            onTap: onToggle,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
              decoration: BoxDecoration(
                color: hasActiveChild ? p.surfaceHover : Colors.transparent,
                borderRadius: BorderRadius.circular(11),
                border: Border.all(
                  color: hasActiveChild ? p.border : Colors.transparent,
                ),
              ),
              child: Row(
                children: [
                  Icon(icon, size: 16.5, color: hasActiveChild ? p.ink : p.inkSecondary),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      t(label),
                      style: AppTheme.body(
                        color: hasActiveChild ? p.ink : p.inkSecondary,
                        size: 13,
                        weight: hasActiveChild ? FontWeight.w700 : FontWeight.w500,
                      ),
                    ),
                  ),
                  Icon(
                    isOpen ? LucideIcons.chevronUp : LucideIcons.chevronDown,
                    size: 14,
                    color: p.inkMuted,
                  ),
                ],
              ),
            ),
          ),
        ),
        if (isOpen)
          Container(
            margin: const EdgeInsets.only(left: 16, bottom: 4),
            padding: const EdgeInsets.only(left: 10),
            decoration: BoxDecoration(
              border: Border(left: BorderSide(color: p.border, width: 1.5)),
            ),
            child: Column(
              children: items
                  .map((child) => _drawerItem(p, auth, themeProv, child, isSubItem: true))
                  .toList(),
            ),
          ),
      ],
    );
  }
}
