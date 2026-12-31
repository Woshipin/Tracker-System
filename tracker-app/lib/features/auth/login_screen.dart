import 'dart:async';
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/alert_provider.dart';
import '../../core/providers/auth_provider.dart';
import '../../core/providers/language_provider.dart';
import '../../core/providers/version_provider.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/ledger_ui.dart';
import '../../shared/widgets/password_field.dart';
import '../../shared/widgets/preference_controls.dart';

/// Login Screen mirroring frontend/src/app/login/page.tsx:
/// - Animated two-stage mobile experience:
///   Page 0: Full Web-parity Brand Hero Information (Enterprise UUID Ready, RBAC AI badge,
///           headline, subtitle, 4 Bento feature cards) with smooth entrance animation.
///   Page 1: Secure Workspace Login Form (no hardcoded password; Remember Me saves email only;
///           8-char password validation with red error borders).
/// - Entering the login page showcases Information first, then smoothly slides to the Login Form.
/// - Users can swipe horizontally anytime (or tap the Overview / Sign In pill switcher) to view
///   the Information page again or jump straight to Sign In.
class LoginScreen extends StatefulWidget {
  /// Whether to automatically animate from the Information page (0) to the Login Form (1)
  /// after the initial showcase delay. Defaults to true.
  final bool autoAdvanceToForm;

  const LoginScreen({super.key, this.autoAdvanceToForm = true});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> with SingleTickerProviderStateMixin {
  static const _rememberEmailKey = 'tracker_remember_email';

  final _identifierCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  late final PageController _pageController;
  late final AnimationController _introAnim;
  late final Animation<double> _heroFade;
  late final Animation<Offset> _heroSlide;
  late final Animation<double> _cardsFade;
  late final Animation<Offset> _cardsSlide;

  Timer? _autoAdvanceTimer;
  int _currentPage = 0;
  bool _userInteracted = false;

  bool _rememberMe = false;
  bool _submitting = false;
  String? _idError;
  String? _pwError;

  @override
  void initState() {
    super.initState();
    _pageController = PageController(initialPage: 0);
    _introAnim = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 850),
    );
    _heroFade = CurvedAnimation(
      parent: _introAnim,
      curve: const Interval(0.0, 0.65, curve: Curves.easeOutCubic),
    );
    _heroSlide = Tween<Offset>(
      begin: const Offset(0, 0.06),
      end: Offset.zero,
    ).animate(CurvedAnimation(
      parent: _introAnim,
      curve: const Interval(0.0, 0.65, curve: Curves.easeOutCubic),
    ));
    _cardsFade = CurvedAnimation(
      parent: _introAnim,
      curve: const Interval(0.28, 1.0, curve: Curves.easeOutCubic),
    );
    _cardsSlide = Tween<Offset>(
      begin: const Offset(0, 0.08),
      end: Offset.zero,
    ).animate(CurvedAnimation(
      parent: _introAnim,
      curve: const Interval(0.28, 1.0, curve: Curves.easeOutCubic),
    ));

    _introAnim.forward();
    _loadRememberedEmail();

    if (widget.autoAdvanceToForm) {
      _autoAdvanceTimer = Timer(const Duration(milliseconds: 2400), () {
        if (!mounted || _userInteracted || _currentPage != 0) return;
        _goToPage(1);
      });
    }
  }

  Future<void> _loadRememberedEmail() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getString(_rememberEmailKey);
    if (saved != null && saved.isNotEmpty && mounted) {
      setState(() {
        _identifierCtrl.text = saved;
        _rememberMe = true;
      });
    }
  }

  void _cancelAutoAdvance() {
    _userInteracted = true;
    _autoAdvanceTimer?.cancel();
    _autoAdvanceTimer = null;
  }

  void _goToPage(int index) {
    if (!_pageController.hasClients) return;
    _pageController.animateToPage(
      index,
      duration: const Duration(milliseconds: 580),
      curve: Curves.easeInOutCubic,
    );
  }

  @override
  void dispose() {
    _autoAdvanceTimer?.cancel();
    _pageController.dispose();
    _introAnim.dispose();
    _identifierCtrl.dispose();
    _passwordCtrl.dispose();
    super.dispose();
  }

  bool _validate() {
    String? idErr;
    String? pwErr;
    if (_identifierCtrl.text.trim().isEmpty) {
      idErr = 'User Name Or Email Is Required.';
    }
    if (_passwordCtrl.text.isEmpty) {
      pwErr = 'Password Is Required.';
    } else if (_passwordCtrl.text.length < 8) {
      pwErr = 'Password Must Be At Least 8 Characters.';
    }
    setState(() {
      _idError = idErr;
      _pwError = pwErr;
    });
    return idErr == null && pwErr == null;
  }

  Future<void> _handleSubmit() async {
    if (_submitting || !_validate()) return;
    setState(() => _submitting = true);
    final auth = context.read<AuthProvider>();
    final alert = context.read<AlertProvider>();

    try {
      final cleanId = _identifierCtrl.text.trim();
      final res = await ApiClient.instance.request(
        '/auth/login',
        method: 'POST',
        body: {'identifier': cleanId, 'email': cleanId, 'password': _passwordCtrl.text},
        skipAuth: true,
      );

      final prefs = await SharedPreferences.getInstance();
      if (_rememberMe) {
        final userMap = res['user'] is Map ? res['user'] as Map : null;
        await prefs.setString(_rememberEmailKey, userMap?['email']?.toString() ?? cleanId);
      } else {
        await prefs.remove(_rememberEmailKey);
      }

      await auth.setSessionFromPayload(res);
      await auth.refreshNotificationCount();
      if (!mounted) return;
      alert.showSuccess(
        'Signed In Successfully',
        'Welcome Back, ${auth.user?.fullName ?? cleanId}.',
      );
      Navigator.of(context).pushNamedAndRemoveUntil(AppRoutes.dashboard, (_) => false);
    } catch (e) {
      alert.showError(
        'Sign In Failed',
        e.toString().isNotEmpty
            ? e.toString()
            : 'Please Check Your User Name / Email And Password.',
      );
      if (mounted) setState(() => _submitting = false);
    }
  }

  void _openApiServerDialog() {
    final urlCtrl = TextEditingController(text: ApiClient.instance.activeApiBase);
    showLedgerModal(
      context: context,
      title: 'Backend API Endpoint',
      subtitle: 'Local-first (Android 10.0.2.2:5000 / localhost:5000) with Cloud Run auto-fallback.',
      maxWidth: 440,
      builder: (ctx) {
        final p = ctx.palette;
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const LedgerFieldLabel('API Base URL'),
            TextField(
              controller: urlCtrl,
              style: AppTheme.mono(color: p.ink, size: 12),
              decoration: const InputDecoration(hintText: 'http://10.0.2.2:5000/api'),
            ),
            const SizedBox(height: 14),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                LedgerButton(
                  label: 'Reset Default',
                  variant: LedgerButtonVariant.secondary,
                  onPressed: () async {
                    await ApiClient.instance.setCustomApiBase(null);
                    if (ctx.mounted) {
                      ctx.read<AlertProvider>().showSuccess(
                            'API Reset',
                            'Using ${ApiClient.instance.activeApiBase}',
                          );
                      Navigator.of(ctx).pop();
                    }
                  },
                ),
                const SizedBox(width: 8),
                LedgerButton(
                  label: 'Save',
                  onPressed: () async {
                    await ApiClient.instance.setCustomApiBase(urlCtrl.text);
                    if (ctx.mounted) {
                      ctx.read<AlertProvider>().showSuccess(
                            'API Updated',
                            'Active API: ${ApiClient.instance.activeApiBase}',
                          );
                      Navigator.of(ctx).pop();
                    }
                  },
                ),
              ],
            ),
          ],
        );
      },
    );
  }

  Widget _buildFeatureCard({
    required AppPalette p,
    required IconData icon,
    required Color iconBg,
    required String title,
    required String description,
  }) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: p.isDark
            ? const Color(0xFF111827).withValues(alpha: 0.85)
            : Colors.white.withValues(alpha: 0.92),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: p.border),
        boxShadow: [
          BoxShadow(
            color: p.isDark ? const Color(0x26000000) : const Color(0x0D0F172A),
            blurRadius: 12,
            offset: const Offset(0, 4),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 34,
            height: 34,
            decoration: BoxDecoration(
              color: p.isDark ? const Color(0xFF1E293B) : iconBg,
              borderRadius: BorderRadius.circular(10),
              border: p.isDark ? Border.all(color: const Color(0xFF334155)) : null,
            ),
            child: Icon(icon, size: 16, color: Colors.white),
          ),
          const SizedBox(height: 10),
          Text(
            title,
            style: AppTheme.display(color: p.ink, size: 13, weight: FontWeight.w700),
          ),
          const SizedBox(height: 4),
          Text(
            description,
            style: AppTheme.body(color: p.inkMuted, size: 11.5, height: 1.45),
          ),
        ],
      ),
    );
  }

  /// Page 0: Web-parity Brand Hero & 4 Bento Feature Cards
  Widget _buildInfoHeroPage(BuildContext context, AppPalette p, String Function(String) t) {
    final features = [
      (
        icon: LucideIcons.receipt,
        bg: const Color(0xFF0F172A),
        title: t('Line-Item OCR Ledger'),
        desc: t('Structured subtotal, tax, and line items stored cleanly in PostgreSQL.'),
      ),
      (
        icon: LucideIcons.users,
        bg: const Color(0xFF1E293B),
        title: t('Smart Friend Splits'),
        desc: t('Split whole receipts or specific items with instant alerts & 7-day overdue flags.'),
      ),
      (
        icon: LucideIcons.bot,
        bg: const Color(0xFF334155),
        title: t('Tuned AI Co-Pilot'),
        desc: t('Executes verified ledger actions under strict role-based permissions.'),
      ),
      (
        icon: LucideIcons.activity,
        bg: const Color(0xFF475569),
        title: t('Full Audit & Scale'),
        desc: t('Indexed for 1M+ records with complete Super Admin audit traceability.'),
      ),
    ];

    return NotificationListener<ScrollNotification>(
      onNotification: (n) {
        if (n is ScrollStartNotification && n.dragDetails != null) {
          _cancelAutoAdvance();
        }
        return false;
      },
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(18, 6, 18, 20),
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 520),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                FadeTransition(
                  opacity: _heroFade,
                  child: SlideTransition(
                    position: _heroSlide,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        // Brand Row + Enterprise UUID Ready badge
                        Wrap(
                          spacing: 10,
                          runSpacing: 10,
                          alignment: WrapAlignment.spaceBetween,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Container(
                                  width: 42,
                                  height: 42,
                                  decoration: BoxDecoration(
                                    borderRadius: BorderRadius.circular(14),
                                    gradient: const LinearGradient(
                                      colors: [
                                        Color(0xFF0F172A),
                                        Color(0xFF27272A),
                                        Color(0xFF52525B),
                                      ],
                                    ),
                                    border: Border.all(color: Colors.white.withValues(alpha: 0.16)),
                                    boxShadow: const [
                                      BoxShadow(
                                        color: Color(0x330F172A),
                                        blurRadius: 12,
                                        offset: Offset(0, 4),
                                      ),
                                    ],
                                  ),
                                  alignment: Alignment.center,
                                  child: Text(
                                    'TS',
                                    style: AppTheme.display(
                                      color: Colors.white,
                                      size: 14.5,
                                      weight: FontWeight.w800,
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 10),
                                Flexible(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        t('Tracker System App'),
                                        style: AppTheme.display(
                                          color: p.ink,
                                          size: 16,
                                          weight: FontWeight.w800,
                                        ),
                                      ),
                                      Text(
                                        t('Financial Control & AI Ledger Studio'),
                                        style: AppTheme.body(color: p.inkMuted, size: 11),
                                      ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                              decoration: BoxDecoration(
                                color: p.isDark
                                    ? const Color(0xFF111827).withValues(alpha: 0.9)
                                    : Colors.white.withValues(alpha: 0.92),
                                borderRadius: BorderRadius.circular(999),
                                border: Border.all(color: p.border),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Container(
                                    width: 7,
                                    height: 7,
                                    decoration: BoxDecoration(
                                      color: p.emeraldSolid,
                                      shape: BoxShape.circle,
                                    ),
                                  ),
                                  const SizedBox(width: 6),
                                  Text(
                                    t('Enterprise UUID Ready'),
                                    style: AppTheme.body(
                                      color: p.inkSecondary,
                                      size: 11,
                                      weight: FontWeight.w600,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 18),

                        // AI RBAC pill badge
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                          decoration: BoxDecoration(
                            color: p.isDark
                                ? const Color(0xFF111827).withValues(alpha: 0.9)
                                : Colors.white.withValues(alpha: 0.95),
                            borderRadius: BorderRadius.circular(999),
                            border: Border.all(color: p.border),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(LucideIcons.sparkles, size: 13.5, color: p.ink),
                              const SizedBox(width: 6),
                              Flexible(
                                child: Text(
                                  t('AI Assistant With Verified RBAC Function Calling'),
                                  style: AppTheme.body(
                                    color: p.ink,
                                    size: 11.5,
                                    weight: FontWeight.w600,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 14),

                        // Display Headline
                        Text(
                          t('Financial Clarity Engineered For Precision & Speed.'),
                          style: AppTheme.display(
                            color: p.ink,
                            size: 27,
                            weight: FontWeight.w800,
                          ),
                        ),
                        const SizedBox(height: 10),

                        // Subtitle
                        Text(
                          t('Manage itemized expenses and multi-product sales income, automate receipt OCR into PostgreSQL, split whole bills or individual line items with friends, and operate your ledger through a guarded AI co-pilot.'),
                          style: AppTheme.body(
                            color: p.inkSecondary,
                            size: 12.5,
                            height: 1.55,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 18),

                // 4 Bento Feature Cards (2x2 on >= 340px, 1-col on ultra narrow)
                FadeTransition(
                  opacity: _cardsFade,
                  child: SlideTransition(
                    position: _cardsSlide,
                    child: LayoutBuilder(
                      builder: (context, constraints) {
                        final twoCols = constraints.maxWidth >= 320;
                        if (!twoCols) {
                          return Column(
                            children: features
                                .map((f) => Padding(
                                      padding: const EdgeInsets.only(bottom: 10),
                                      child: _buildFeatureCard(
                                        p: p,
                                        icon: f.icon,
                                        iconBg: f.bg,
                                        title: f.title,
                                        description: f.desc,
                                      ),
                                    ))
                                .toList(),
                          );
                        }
                        return Column(
                          children: [
                            IntrinsicHeight(
                              child: Row(
                                crossAxisAlignment: CrossAxisAlignment.stretch,
                                children: [
                                  Expanded(
                                    child: _buildFeatureCard(
                                      p: p,
                                      icon: features[0].icon,
                                      iconBg: features[0].bg,
                                      title: features[0].title,
                                      description: features[0].desc,
                                    ),
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: _buildFeatureCard(
                                      p: p,
                                      icon: features[1].icon,
                                      iconBg: features[1].bg,
                                      title: features[1].title,
                                      description: features[1].desc,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(height: 10),
                            IntrinsicHeight(
                              child: Row(
                                crossAxisAlignment: CrossAxisAlignment.stretch,
                                children: [
                                  Expanded(
                                    child: _buildFeatureCard(
                                      p: p,
                                      icon: features[2].icon,
                                      iconBg: features[2].bg,
                                      title: features[2].title,
                                      description: features[2].desc,
                                    ),
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: _buildFeatureCard(
                                      p: p,
                                      icon: features[3].icon,
                                      iconBg: features[3].bg,
                                      title: features[3].title,
                                      description: features[3].desc,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        );
                      },
                    ),
                  ),
                ),
                const SizedBox(height: 20),

                // Primary CTA to Sign In + Footer
                LedgerButton(
                  label: 'Continue To Sign In',
                  trailingIcon: LucideIcons.arrowRight,
                  fullWidth: true,
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  fontSize: 13.5,
                  onPressed: () {
                    _cancelAutoAdvance();
                    _goToPage(1);
                  },
                ),
                const SizedBox(height: 14),
                Wrap(
                  alignment: WrapAlignment.spaceBetween,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  spacing: 12,
                  runSpacing: 6,
                  children: [
                    Text(
                      '© 2026 Tracker System App',
                      style: AppTheme.body(color: p.inkMuted, size: 11),
                    ),
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(LucideIcons.shieldCheck, size: 13, color: p.inkMuted),
                        const SizedBox(width: 4),
                        Flexible(
                          child: Text(
                            'JWT + Refresh  ·  1h Idle Protection',
                            style: AppTheme.body(color: p.inkMuted, size: 11),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  /// Page 1: Secure Workspace Sign In Form
  Widget _buildLoginFormPage(BuildContext context, AppPalette p, String Function(String) t) {
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(18, 6, 18, 20),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 440),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              // Brand emblem
              Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Container(
                    width: 42,
                    height: 42,
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(14),
                      gradient: const LinearGradient(
                        colors: [Color(0xFF0F172A), Color(0xFF27272A), Color(0xFF52525B)],
                      ),
                      boxShadow: const [
                        BoxShadow(
                          color: Color(0x330F172A),
                          blurRadius: 12,
                          offset: Offset(0, 4),
                        ),
                      ],
                    ),
                    alignment: Alignment.center,
                    child: Text(
                      'TS',
                      style: AppTheme.display(
                        color: Colors.white,
                        size: 15,
                        weight: FontWeight.w800,
                      ),
                    ),
                  ),
                  const SizedBox(width: 11),
                  Flexible(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          t('Tracker System App'),
                          style: AppTheme.display(
                            color: p.ink,
                            size: 17,
                            weight: FontWeight.w800,
                          ),
                        ),
                        Text(
                          t('Financial Control Studio'),
                          style: AppTheme.body(color: p.inkMuted, size: 11.5),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 18),

              // Login card
              LedgerCard(
                padding: const EdgeInsets.all(22),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Align(
                      alignment: Alignment.centerLeft,
                      child: LedgerBadge(
                        text: 'Secure Workspace Access',
                        icon: LucideIcons.lock,
                      ),
                    ),
                    const SizedBox(height: 12),
                    Text(
                      t('Welcome Back'),
                      style: AppTheme.display(
                        color: p.ink,
                        size: 24,
                        weight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      t('Sign in with your User Name or Email to access your live financial studio.'),
                      style: AppTheme.body(color: p.inkMuted, size: 12.5, height: 1.45),
                    ),
                    const SizedBox(height: 20),

                    const LedgerFieldLabel('User Name / Email *'),
                    TextField(
                      controller: _identifierCtrl,
                      keyboardType: TextInputType.emailAddress,
                      onChanged: (_) {
                        if (_idError != null) setState(() => _idError = null);
                      },
                      style: AppTheme.body(color: p.ink, size: 13.5),
                      decoration: InputDecoration(
                        hintText: t('Enter User Name Or Email'),
                        prefixIcon: Icon(LucideIcons.mail, size: 16, color: p.inkMuted),
                        fillColor: _idError != null ? p.redBg : p.inputBg,
                        enabledBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(10),
                          borderSide: BorderSide(
                            color: _idError != null ? p.redSolid : p.inputBorder,
                          ),
                        ),
                      ),
                    ),
                    LedgerFieldError(_idError),
                    const SizedBox(height: 14),

                    const LedgerFieldLabel('Password *'),
                    PasswordField(
                      controller: _passwordCtrl,
                      hintText: t('Enter Your Password (Min 8 Characters)'),
                      prefixIcon: LucideIcons.lock,
                      hasError: _pwError != null,
                      onChanged: (_) {
                        if (_pwError != null) setState(() => _pwError = null);
                      },
                    ),
                    LedgerFieldError(_pwError),
                    const SizedBox(height: 12),

                    Wrap(
                      alignment: WrapAlignment.spaceBetween,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      spacing: 8,
                      runSpacing: 6,
                      children: [
                        InkWell(
                          borderRadius: BorderRadius.circular(6),
                          onTap: () async {
                            final next = !_rememberMe;
                            setState(() => _rememberMe = next);
                            if (!next) {
                              final prefs = await SharedPreferences.getInstance();
                              await prefs.remove(_rememberEmailKey);
                            }
                          },
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              SizedBox(
                                width: 22,
                                height: 22,
                                child: Checkbox(
                                  value: _rememberMe,
                                  onChanged: (v) async {
                                    final next = v ?? false;
                                    setState(() => _rememberMe = next);
                                    if (!next) {
                                      final prefs = await SharedPreferences.getInstance();
                                      await prefs.remove(_rememberEmailKey);
                                    }
                                  },
                                ),
                              ),
                              const SizedBox(width: 6),
                              Flexible(
                                child: Text(
                                  t('Remember Me (Save Email)'),
                                  style: AppTheme.body(
                                    color: p.inkSecondary,
                                    size: 12,
                                    weight: FontWeight.w500,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                        TextButton(
                          onPressed: () =>
                              Navigator.of(context).pushNamed(AppRoutes.resetPassword),
                          style: TextButton.styleFrom(
                            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
                            minimumSize: Size.zero,
                            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                          ),
                          child: Text(
                            t('Forgot Password?'),
                            style: AppTheme.body(
                              color: p.inkSecondary,
                              size: 12,
                              weight: FontWeight.w700,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 16),

                    LedgerButton(
                      label: 'Sign In',
                      trailingIcon: LucideIcons.arrowRight,
                      loading: _submitting,
                      loadingText: 'Signing In...',
                      fullWidth: true,
                      padding: const EdgeInsets.symmetric(vertical: 12),
                      fontSize: 13.5,
                      onPressed: _handleSubmit,
                    ),
                    const SizedBox(height: 16),
                    Divider(height: 1, color: p.borderSubtle),
                    const SizedBox(height: 14),
                    Wrap(
                      alignment: WrapAlignment.center,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      spacing: 5,
                      runSpacing: 4,
                      children: [
                        Text(
                          t('New To Tracker System App?'),
                          style: AppTheme.body(color: p.inkMuted, size: 12),
                        ),
                        GestureDetector(
                          onTap: () => Navigator.of(context).pushNamed(AppRoutes.register),
                          child: Text(
                            t('Create Account'),
                            style: AppTheme.body(
                              color: p.ink,
                              size: 12.5,
                              weight: FontWeight.w700,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 14),

              // Swipe-back pill hint to view Brand Information again
              Center(
                child: InkWell(
                  borderRadius: BorderRadius.circular(999),
                  onTap: () {
                    _cancelAutoAdvance();
                    _goToPage(0);
                  },
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                    decoration: BoxDecoration(
                      color: p.surface.withValues(alpha: 0.75),
                      borderRadius: BorderRadius.circular(999),
                      border: Border.all(color: p.border),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(LucideIcons.arrowLeft, size: 13, color: p.inkMuted),
                        const SizedBox(width: 6),
                        Flexible(
                          child: Text(
                            t('Swipe or tap to view platform overview'),
                            style: AppTheme.body(color: p.inkMuted, size: 11, weight: FontWeight.w600),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 12),
              Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Icon(LucideIcons.shieldCheck, size: 14, color: p.inkMuted),
                  const SizedBox(width: 5),
                  Flexible(
                    child: Text(
                      'JWT + Refresh  ·  1h Idle Protection',
                      style: AppTheme.body(color: p.inkMuted, size: 11),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              // Version 1.0.1 section with Update icon on Login screen
              Consumer<VersionProvider?>(
                builder: (ctx, vp, _) {
                  final hasUpdate = vp?.hasUpdate ?? false;
                  final checking = vp?.checking ?? false;
                  final updating = vp?.updating ?? false;
                  final latest = vp?.latestVersion ?? VersionProvider.currentVersion;
                  return Center(
                    child: InkWell(
                      borderRadius: BorderRadius.circular(999),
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
                                    'Version ${vp.latestVersion} is ready. Tap again to update.',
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
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5.5),
                        decoration: BoxDecoration(
                          color: hasUpdate ? p.emeraldBg : p.surface.withValues(alpha: 0.7),
                          borderRadius: BorderRadius.circular(999),
                          border: Border.all(color: hasUpdate ? p.emerald : p.border),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              hasUpdate
                                  ? 'Version ${VersionProvider.currentVersion} → v$latest'
                                  : 'Version ${VersionProvider.currentVersion}',
                              style: AppTheme.mono(
                                color: hasUpdate ? p.emerald : p.inkMuted,
                                size: 11,
                                weight: FontWeight.w700,
                              ),
                            ),
                            const SizedBox(width: 6),
                            Icon(
                              hasUpdate ? LucideIcons.download : LucideIcons.refreshCw,
                              size: 12.5,
                              color: hasUpdate ? p.emerald : p.inkMuted,
                            ),
                          ],
                        ),
                      ),
                    ),
                  );
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = context.watch<LanguageProvider>().t;

    return Container(
      decoration: BoxDecoration(gradient: p.canvasGradient),
      child: Scaffold(
        backgroundColor: Colors.transparent,
        body: SafeArea(
          child: Column(
            children: [
              // Persistent Top Bar: Plans + Preferences + Server Endpoint
              Padding(
                padding: const EdgeInsets.fromLTRB(18, 12, 18, 8),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 520),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        alignment: WrapAlignment.spaceBetween,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          InkWell(
                            borderRadius: BorderRadius.circular(999),
                            onTap: () => Navigator.of(context).pushNamed(AppRoutes.plans),
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
                              decoration: BoxDecoration(
                                color: p.surface,
                                borderRadius: BorderRadius.circular(999),
                                border: Border.all(color: p.border),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(LucideIcons.crown, size: 14, color: p.amber),
                                  const SizedBox(width: 6),
                                  Text(
                                    t('Subscription Plans'),
                                    style: AppTheme.body(
                                      color: p.ink,
                                      size: 11.5,
                                      weight: FontWeight.w700,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                          Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              const PreferenceControls(compact: true),
                              const SizedBox(width: 6),
                              InkWell(
                                borderRadius: BorderRadius.circular(10),
                                onTap: _openApiServerDialog,
                                child: Container(
                                  padding: const EdgeInsets.all(7.5),
                                  decoration: BoxDecoration(
                                    color: p.surface,
                                    borderRadius: BorderRadius.circular(10),
                                    border: Border.all(color: p.inputBorder),
                                  ),
                                  child: Icon(LucideIcons.server, size: 15, color: p.inkMuted),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                      const SizedBox(height: 12),

                      // Interactive Overview <-> Sign In Segmented Pill Switcher
                      Center(
                        child: Container(
                          padding: const EdgeInsets.all(3),
                          decoration: BoxDecoration(
                            color: p.surface,
                            borderRadius: BorderRadius.circular(999),
                            border: Border.all(color: p.border),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              _StagePill(
                                label: t('Overview'),
                                icon: LucideIcons.sparkles,
                                active: _currentPage == 0,
                                onTap: () {
                                  _cancelAutoAdvance();
                                  _goToPage(0);
                                },
                              ),
                              const SizedBox(width: 4),
                              _StagePill(
                                label: t('Sign In'),
                                icon: LucideIcons.lock,
                                active: _currentPage == 1,
                                onTap: () {
                                  _cancelAutoAdvance();
                                  _goToPage(1);
                                },
                              ),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),

              // Swipeable PageView: Page 0 = Brand Information, Page 1 = Sign In Form
              Expanded(
                child: PageView(
                  controller: _pageController,
                  onPageChanged: (idx) {
                    if (idx != _currentPage) {
                      _cancelAutoAdvance();
                      setState(() => _currentPage = idx);
                    }
                  },
                  children: [
                    _buildInfoHeroPage(context, p, t),
                    _buildLoginFormPage(context, p, t),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _StagePill extends StatelessWidget {
  final String label;
  final IconData icon;
  final bool active;
  final VoidCallback onTap;

  const _StagePill({
    required this.label,
    required this.icon,
    required this.active,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final activeBg = p.isDark ? const Color(0xFFF8FAFC) : const Color(0xFF0F172A);
    final activeFg = p.isDark ? const Color(0xFF0F172A) : Colors.white;
    return GestureDetector(
      onTap: onTap,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 220),
        curve: Curves.easeOutCubic,
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
        decoration: BoxDecoration(
          color: active ? activeBg : Colors.transparent,
          borderRadius: BorderRadius.circular(999),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              icon,
              size: 13,
              color: active ? activeFg : p.inkMuted,
            ),
            const SizedBox(width: 5),
            Text(
              label,
              style: AppTheme.body(
                color: active ? activeFg : p.inkMuted,
                size: 11.5,
                weight: FontWeight.w700,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
