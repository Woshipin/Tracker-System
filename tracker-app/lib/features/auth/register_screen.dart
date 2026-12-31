import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/alert_provider.dart';
import '../../core/providers/auth_provider.dart';
import '../../core/providers/language_provider.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/ledger_ui.dart';
import '../../shared/widgets/password_field.dart';
import '../../shared/widgets/preference_controls.dart';

/// Registration Screen mirroring frontend/src/app/register/page.tsx:
/// - User Name, Email, Password + live 5-rule strength badges
class RegisterScreen extends StatefulWidget {
  const RegisterScreen({super.key});

  @override
  State<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends State<RegisterScreen> {
  final _userCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _pwCtrl = TextEditingController();

  bool _submitting = false;
  final Map<String, String> _errors = {};

  @override
  void dispose() {
    _userCtrl.dispose();
    _emailCtrl.dispose();
    _pwCtrl.dispose();
    super.dispose();
  }

  List<({String label, bool ok})> get _pwChecks {
    final pw = _pwCtrl.text;
    return [
      (label: '8+ Chars', ok: pw.length >= 8),
      (label: 'Uppercase', ok: RegExp(r'[A-Z]').hasMatch(pw)),
      (label: 'Lowercase', ok: RegExp(r'[a-z]').hasMatch(pw)),
      (label: 'Number', ok: RegExp(r'[0-9]').hasMatch(pw)),
      (label: 'Symbol', ok: RegExp(r'[^A-Za-z0-9]').hasMatch(pw)),
    ];
  }

  bool _validate() {
    final next = <String, String>{};
    final cleanUser = _userCtrl.text.trim().replaceFirst(RegExp(r'^@'), '');
    if (cleanUser.isEmpty) {
      next['username'] = 'User Name Is Required.';
    } else if (!RegExp(r'^[a-zA-Z0-9_]{3,24}$').hasMatch(cleanUser)) {
      next['username'] = 'User Name Must Be 3–24 Letters, Numbers, Or Underscores.';
    }

    final email = _emailCtrl.text.trim();
    if (email.isEmpty) {
      next['email'] = 'Email Is Required.';
    } else if (!RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(email)) {
      next['email'] = 'Please Enter A Valid Email.';
    }

    final pw = _pwCtrl.text;
    if (pw.isEmpty) {
      next['password'] = 'Password Is Required.';
    } else if (pw.length < 8) {
      next['password'] = 'Password Must Be At Least 8 Characters.';
    } else if (!RegExp(r'[A-Z]').hasMatch(pw)) {
      next['password'] = 'Password Must Include At Least 1 Uppercase Letter.';
    } else if (!RegExp(r'[a-z]').hasMatch(pw)) {
      next['password'] = 'Password Must Include At Least 1 Lowercase Letter.';
    } else if (!RegExp(r'[0-9]').hasMatch(pw)) {
      next['password'] = 'Password Must Include At Least 1 Number.';
    } else if (!RegExp(r'[^A-Za-z0-9]').hasMatch(pw)) {
      next['password'] = 'Password Must Include At Least 1 Special Character (e.g. @, #, !).';
    }

    setState(() {
      _errors
        ..clear()
        ..addAll(next);
    });
    return next.isEmpty;
  }

  Future<void> _handleSubmit() async {
    if (_submitting || !_validate()) return;
    setState(() => _submitting = true);
    final auth = context.read<AuthProvider>();
    final alert = context.read<AlertProvider>();

    try {
      final cleanUser = _userCtrl.text.trim().replaceFirst(RegExp(r'^@'), '');
      final res = await ApiClient.instance.request(
        '/auth/register',
        method: 'POST',
        body: {
          'username': cleanUser,
          'fullName': cleanUser,
          'email': _emailCtrl.text.trim(),
          'password': _pwCtrl.text,
        },
        skipAuth: true,
      );
      await auth.setSessionFromPayload(res);
      await auth.refreshNotificationCount();
      if (!mounted) return;
      alert.showSuccess(
        'Account Created',
        'Welcome To Tracker System App! Your Workspace Is Ready.',
      );
      Navigator.of(context).pushNamedAndRemoveUntil(AppRoutes.dashboard, (_) => false);
    } catch (e) {
      alert.showError('Registration Failed', e.toString());
      if (mounted) setState(() => _submitting = false);
    }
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
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 14),
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 440),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Wrap(
                      alignment: WrapAlignment.spaceBetween,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      spacing: 8,
                      runSpacing: 8,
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
                                  style: AppTheme.body(color: p.ink, size: 11.5, weight: FontWeight.w700),
                                ),
                              ],
                            ),
                          ),
                        ),
                        const PreferenceControls(compact: true),
                      ],
                    ),
                    const SizedBox(height: 24),

                    LedgerCard(
                      padding: const EdgeInsets.all(22),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Align(
                            alignment: Alignment.centerLeft,
                            child: LedgerBadge(
                              text: 'Free Plan Included',
                              icon: LucideIcons.sparkles,
                            ),
                          ),
                          const SizedBox(height: 12),
                          Text(
                            t('Create Account'),
                            style: AppTheme.display(color: p.ink, size: 24, weight: FontWeight.w800),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            t('Enter your User Name, Email, and a strong password to get started.'),
                            style: AppTheme.body(color: p.inkMuted, size: 12.5, height: 1.45),
                          ),
                          const SizedBox(height: 18),

                          const LedgerFieldLabel('User Name *'),
                          TextField(
                            controller: _userCtrl,
                            onChanged: (_) => setState(() => _errors.remove('username')),
                            style: AppTheme.body(color: p.ink, size: 13.5),
                            decoration: InputDecoration(
                              hintText: 'e.g. pin1',
                              prefixIcon: Icon(LucideIcons.user, size: 16, color: p.inkMuted),
                              fillColor: _errors.containsKey('username') ? p.redBg : p.inputBg,
                              enabledBorder: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(10),
                                borderSide: BorderSide(
                                  color: _errors.containsKey('username') ? p.redSolid : p.inputBorder,
                                ),
                              ),
                            ),
                          ),
                          LedgerFieldError(_errors['username']),
                          const SizedBox(height: 14),

                          const LedgerFieldLabel('Email *'),
                          TextField(
                            controller: _emailCtrl,
                            keyboardType: TextInputType.emailAddress,
                            onChanged: (_) => setState(() => _errors.remove('email')),
                            style: AppTheme.body(color: p.ink, size: 13.5),
                            decoration: InputDecoration(
                              hintText: 'you@trackersystem.app',
                              prefixIcon: Icon(LucideIcons.mail, size: 16, color: p.inkMuted),
                              fillColor: _errors.containsKey('email') ? p.redBg : p.inputBg,
                              enabledBorder: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(10),
                                borderSide: BorderSide(
                                  color: _errors.containsKey('email') ? p.redSolid : p.inputBorder,
                                ),
                              ),
                            ),
                          ),
                          LedgerFieldError(_errors['email']),
                          const SizedBox(height: 14),

                          const LedgerFieldLabel('Password *'),
                          PasswordField(
                            controller: _pwCtrl,
                            hintText: 'Min 8 Chars (Upper, Lower, Number, Symbol)',
                            prefixIcon: LucideIcons.lock,
                            hasError: _errors.containsKey('password'),
                            onChanged: (_) => setState(() => _errors.remove('password')),
                          ),
                          LedgerFieldError(_errors['password']),
                          const SizedBox(height: 10),
                          Wrap(
                            spacing: 6,
                            runSpacing: 6,
                            children: _pwChecks.map((rule) {
                              return LedgerBadge(
                                text: rule.label,
                                icon: LucideIcons.check,
                                bg: rule.ok ? p.emeraldBg : p.surfaceSubtle,
                                fg: rule.ok ? p.emerald : p.inkMuted,
                                border: rule.ok ? p.emeraldBorder : p.border,
                              );
                            }).toList(),
                          ),
                          const SizedBox(height: 18),

                          LedgerButton(
                            label: 'Create Account',
                            trailingIcon: LucideIcons.arrowRight,
                            loading: _submitting,
                            loadingText: 'Creating Account...',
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
                                t('Already Have An Account?'),
                                style: AppTheme.body(color: p.inkMuted, size: 12),
                              ),
                              GestureDetector(
                                onTap: () => Navigator.of(context).pushReplacementNamed(AppRoutes.login),
                                child: Text(
                                  t('Sign In'),
                                  style: AppTheme.body(color: p.ink, size: 12.5, weight: FontWeight.w700),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
