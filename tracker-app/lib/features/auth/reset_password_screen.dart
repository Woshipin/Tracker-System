import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/alert_provider.dart';
import '../../core/providers/language_provider.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/ledger_ui.dart';
import '../../shared/widgets/password_field.dart';
import '../../shared/widgets/preference_controls.dart';

/// 2-Step Password Reset Screen mirroring frontend/src/app/reset-password/page.tsx.
class ResetPasswordScreen extends StatefulWidget {
  const ResetPasswordScreen({super.key});

  @override
  State<ResetPasswordScreen> createState() => _ResetPasswordScreenState();
}

class _ResetPasswordScreenState extends State<ResetPasswordScreen> {
  final _emailCtrl = TextEditingController();
  final _codeCtrl = TextEditingController();
  final _pwCtrl = TextEditingController();

  int _step = 1;
  bool _submitting = false;
  String _devCodeHint = '';
  bool _emailSentReal = false;
  final Map<String, String> _errors = {};

  @override
  void dispose() {
    _emailCtrl.dispose();
    _codeCtrl.dispose();
    _pwCtrl.dispose();
    super.dispose();
  }

  Future<void> _requestCode() async {
    if (_submitting) return;
    final email = _emailCtrl.text.trim();
    if (email.isEmpty || !RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(email)) {
      setState(() => _errors['email'] = 'Please Enter A Valid Registered Email.');
      return;
    }
    setState(() {
      _errors.clear();
      _submitting = true;
    });
    final alert = context.read<AlertProvider>();

    try {
      final res = await ApiClient.instance.request(
        '/auth/forgot-password',
        method: 'POST',
        body: {'email': email},
        skipAuth: true,
      );
      if (!mounted) return;
      final devCode = res['devVerificationCode']?.toString() ?? '';
      setState(() {
        _devCodeHint = devCode;
        _codeCtrl.text = devCode;
        _emailSentReal = res['emailSent'] == true;
        _step = 2;
      });
      alert.showSuccess(
        'Verification Code Sent',
        _emailSentReal
            ? 'A 6-Digit Verification Code has been sent to $email.'
            : (res['message']?.toString() ?? 'Check Your Email Or Local Code Below.'),
      );
    } catch (e) {
      alert.showError('Reset Request Failed', e.toString());
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  Future<void> _confirmReset() async {
    if (_submitting) return;
    final next = <String, String>{};
    final code = _codeCtrl.text.trim();
    final pw = _pwCtrl.text;
    if (code.length < 6) next['code'] = 'Please Enter The 6-Digit Verification Code.';
    if (pw.length < 8) {
      next['newPassword'] = 'New Password Must Be At Least 8 Characters.';
    } else if (!RegExp(r'[A-Z]').hasMatch(pw) ||
        !RegExp(r'[a-z]').hasMatch(pw) ||
        !RegExp(r'[0-9]').hasMatch(pw) ||
        !RegExp(r'[^A-Za-z0-9]').hasMatch(pw)) {
      next['newPassword'] = 'Password Must Include Uppercase, Lowercase, Number, And Symbol.';
    }
    setState(() {
      _errors
        ..clear()
        ..addAll(next);
    });
    if (next.isNotEmpty) return;

    setState(() => _submitting = true);
    final alert = context.read<AlertProvider>();

    try {
      final res = await ApiClient.instance.request(
        '/auth/reset-password',
        method: 'POST',
        body: {'email': _emailCtrl.text.trim(), 'code': code, 'newPassword': pw},
        skipAuth: true,
      );
      alert.showSuccess('Password Reset Complete', res['message']?.toString() ?? 'Password updated.');
      if (mounted) Navigator.of(context).pushReplacementNamed(AppRoutes.login);
    } catch (e) {
      alert.showError('Password Reset Failed', e.toString());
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
                    const Align(
                      alignment: Alignment.centerRight,
                      child: PreferenceControls(compact: true),
                    ),
                    const SizedBox(height: 28),
                    LedgerCard(
                      padding: const EdgeInsets.all(22),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Row(
                            children: [
                              Container(
                                width: 42,
                                height: 42,
                                decoration: BoxDecoration(
                                  color: p.surfaceSubtle,
                                  borderRadius: BorderRadius.circular(12),
                                  border: Border.all(color: p.border),
                                ),
                                child: Icon(LucideIcons.keyRound, size: 20, color: p.ink),
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      t('Reset Password'),
                                      style: AppTheme.display(color: p.ink, size: 19, weight: FontWeight.w800),
                                    ),
                                    Text(
                                      t(_step == 1
                                          ? 'Request A 6-Digit Verification Code For Your Account.'
                                          : 'Enter The Verification Code And Your New Strong Password.'),
                                      style: AppTheme.body(color: p.inkMuted, size: 12),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 20),

                          if (_step == 1) ...[
                            const LedgerFieldLabel('Email *'),
                            TextField(
                              controller: _emailCtrl,
                              keyboardType: TextInputType.emailAddress,
                              onChanged: (_) => setState(() => _errors.remove('email')),
                              style: AppTheme.body(color: p.ink, size: 13.5),
                              decoration: InputDecoration(
                                hintText: 'Enter Your Registered Email',
                                prefixIcon: Icon(LucideIcons.mail, size: 16, color: p.inkMuted),
                              ),
                            ),
                            LedgerFieldError(_errors['email']),
                            const SizedBox(height: 16),
                            LedgerButton(
                              label: 'Send Verification Code',
                              loading: _submitting,
                              loadingText: 'Generating Code...',
                              fullWidth: true,
                              padding: const EdgeInsets.symmetric(vertical: 12),
                              onPressed: _requestCode,
                            ),
                          ] else ...[
                            if (_emailSentReal)
                              Container(
                                margin: const EdgeInsets.only(bottom: 12),
                                padding: const EdgeInsets.all(11),
                                decoration: BoxDecoration(
                                  color: p.emeraldBg,
                                  borderRadius: BorderRadius.circular(10),
                                  border: Border.all(color: p.emeraldBorder),
                                ),
                                child: Text(
                                  'Verification code sent to ${_emailCtrl.text.trim()}. Please check your inbox.',
                                  style: AppTheme.body(color: p.emerald, size: 12, weight: FontWeight.w600),
                                ),
                              ),
                            if (_devCodeHint.isNotEmpty)
                              Container(
                                margin: const EdgeInsets.only(bottom: 12),
                                padding: const EdgeInsets.all(11),
                                decoration: BoxDecoration(
                                  color: p.surfaceSubtle,
                                  borderRadius: BorderRadius.circular(10),
                                  border: Border.all(color: p.borderStrong),
                                ),
                                child: Text(
                                  'Local Dev Code: $_devCodeHint',
                                  style: AppTheme.mono(color: p.ink, size: 13, weight: FontWeight.w700),
                                ),
                              ),
                            const LedgerFieldLabel('6-Digit Verification Code *'),
                            TextField(
                              controller: _codeCtrl,
                              keyboardType: TextInputType.number,
                              maxLength: 6,
                              onChanged: (_) => setState(() => _errors.remove('code')),
                              style: AppTheme.mono(color: p.ink, size: 15, weight: FontWeight.w700),
                              decoration: const InputDecoration(
                                counterText: '',
                                hintText: 'Enter 6-Digit Code',
                              ),
                            ),
                            LedgerFieldError(_errors['code']),
                            const SizedBox(height: 14),
                            const LedgerFieldLabel('New Password *'),
                            PasswordField(
                              controller: _pwCtrl,
                              hintText: 'Min 8 Chars (Upper, Lower, Number, Symbol)',
                              prefixIcon: LucideIcons.lock,
                              hasError: _errors.containsKey('newPassword'),
                              onChanged: (_) => setState(() => _errors.remove('newPassword')),
                            ),
                            LedgerFieldError(_errors['newPassword']),
                            const SizedBox(height: 16),
                            LedgerButton(
                              label: 'Confirm Password Reset',
                              loading: _submitting,
                              loadingText: 'Updating Password...',
                              fullWidth: true,
                              padding: const EdgeInsets.symmetric(vertical: 12),
                              onPressed: _confirmReset,
                            ),
                          ],

                          const SizedBox(height: 16),
                          Center(
                            child: TextButton.icon(
                              onPressed: () => Navigator.of(context).pushReplacementNamed(AppRoutes.login),
                              icon: Icon(LucideIcons.arrowLeft, size: 14, color: p.inkMuted),
                              label: Text(
                                t('Back To Sign In'),
                                style: AppTheme.body(color: p.inkMuted, size: 12.5, weight: FontWeight.w600),
                              ),
                            ),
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
