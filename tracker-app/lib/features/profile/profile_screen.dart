import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/alert_provider.dart';
import '../../core/providers/auth_provider.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/phone_validation.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/ledger_ui.dart';
import '../../shared/widgets/password_field.dart';
import '../../shared/widgets/phone_input_field.dart';

/// Profile & Security screen mirroring frontend/src/app/profile/page.tsx:
/// - Identity header card with initials avatar, Role & Plan badges, Refresh & Edit buttons
/// - View/Edit Personal Information form (Full Name, Username, Email, Global PhoneInputField, DuitNow ID, Preferred Currency)
/// - Security & Password change panel with 4-rule strength validation
/// - Optional Backend Server Endpoint switcher for mobile local/LAN/Cloud Run testing
class ProfileScreen extends StatefulWidget {
  const ProfileScreen({super.key});

  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  static const _preferredCurrencies = [
    ('MYR', 'MYR — Malaysian Ringgit (RM)'),
    ('USD', 'USD — US Dollar (\$)'),
    ('SGD', 'SGD — Singapore Dollar (S\$)'),
    ('EUR', 'EUR — Euro (€)'),
    ('GBP', 'GBP — British Pound (£)'),
    ('JPY', 'JPY — Japanese Yen (¥)'),
  ];

  bool _editingProfile = false;
  bool _refreshing = false;
  bool _savingProfile = false;
  bool _savingPass = false;

  final _fullNameCtrl = TextEditingController();
  final _usernameCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _phoneLocalCtrl = TextEditingController();
  final _duitnowCtrl = TextEditingController();
  String _phoneCode = '+60';
  String _currency = 'MYR';
  Map<String, String> _profileErrors = {};

  final _currentPassCtrl = TextEditingController();
  final _newPassCtrl = TextEditingController();
  Map<String, String> _passErrors = {};

  final _apiUrlCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _apiUrlCtrl.text = ApiClient.instance.activeApiBase;
    WidgetsBinding.instance.addPostFrameCallback((_) => _syncFromUser());
  }

  @override
  void dispose() {
    _fullNameCtrl.dispose();
    _usernameCtrl.dispose();
    _emailCtrl.dispose();
    _phoneLocalCtrl.dispose();
    _duitnowCtrl.dispose();
    _currentPassCtrl.dispose();
    _newPassCtrl.dispose();
    _apiUrlCtrl.dispose();
    super.dispose();
  }

  void _syncFromUser() {
    final user = context.read<AuthProvider>().user;
    if (user == null) return;
    final parsed = PhoneValidation.splitPhoneValue(user.phone);
    setState(() {
      _fullNameCtrl.text = user.fullName;
      _usernameCtrl.text = user.username;
      _emailCtrl.text = user.email;
      _phoneCode = parsed.code;
      _phoneLocalCtrl.text = parsed.local;
      _duitnowCtrl.text = user.duitnowId;
      _currency = _preferredCurrencies.any((c) => c.$1 == user.currency) ? user.currency : 'MYR';
      _profileErrors = {};
    });
  }

  Future<void> _handleRefresh() async {
    final auth = context.read<AuthProvider>();
    if (!auth.canAccessPage('profile') || _refreshing) return;
    setState(() => _refreshing = true);
    try {
      await auth.refreshUser();
      _syncFromUser();
      if (mounted) {
        context.read<AlertProvider>().showSuccess('Profile Refreshed', 'Account Information Synced With Database.');
      }
    } catch (err) {
      if (mounted) context.read<AlertProvider>().showError('Refresh Failed', err.toString());
    } finally {
      if (mounted) setState(() => _refreshing = false);
    }
  }

  Future<void> _handleSaveProfile() async {
    if (_savingProfile) return;
    final next = <String, String>{};
    if (_fullNameCtrl.text.trim().isEmpty) next['fullName'] = 'Full Name Is Required.';
    if (_usernameCtrl.text.trim().isEmpty) next['username'] = 'Username Is Required.';
    final emailTrim = _emailCtrl.text.trim();
    if (emailTrim.isEmpty) {
      next['email'] = 'Email Is Required.';
    } else if (!RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(emailTrim)) {
      next['email'] = 'Please Enter A Valid Email.';
    }
    final phoneErr = PhoneValidation.validateGlobalPhone(_phoneCode, _phoneLocalCtrl.text);
    if (phoneErr != null && phoneErr.isNotEmpty) next['phone'] = phoneErr;

    setState(() => _profileErrors = next);
    if (next.isNotEmpty) return;

    final combinedPhone =
        _phoneLocalCtrl.text.trim().isNotEmpty ? '$_phoneCode ${_phoneLocalCtrl.text.trim()}' : '';
    setState(() => _savingProfile = true);
    try {
      final res = await ApiClient.instance.patch(
        '/auth/profile',
        body: {
          'fullName': _fullNameCtrl.text.trim(),
          'username': _usernameCtrl.text.trim(),
          'email': emailTrim,
          'phone': combinedPhone,
          'duitnowId': _duitnowCtrl.text.trim(),
          'currency': _currency,
        },
      );
      if (mounted) {
        final authProv = context.read<AuthProvider>();
        final alertProv = context.read<AlertProvider>();
        await authProv.setSessionFromPayload(res);
        if (!mounted) return;
        setState(() => _editingProfile = false);
        alertProv.showSuccess(
          'Profile Updated',
          res['message']?.toString() ?? 'Profile updated successfully.',
        );
      }
    } catch (err) {
      if (mounted) context.read<AlertProvider>().showError('Profile Update Failed', err.toString());
    } finally {
      if (mounted) setState(() => _savingProfile = false);
    }
  }

  Future<void> _handleChangePassword() async {
    if (_savingPass) return;
    final next = <String, String>{};
    final cur = _currentPassCtrl.text;
    final nw = _newPassCtrl.text;
    if (cur.isEmpty) next['currentPassword'] = 'Current Password Is Required.';
    if (nw.length < 8) {
      next['newPassword'] = 'New Password Must Be At Least 8 Characters.';
    } else if (!RegExp(r'[A-Z]').hasMatch(nw) ||
        !RegExp(r'[a-z]').hasMatch(nw) ||
        !RegExp(r'[0-9]').hasMatch(nw) ||
        !RegExp(r'[^A-Za-z0-9]').hasMatch(nw)) {
      next['newPassword'] = 'New Password Must Include Uppercase, Lowercase, Number, And Symbol.';
    }
    setState(() => _passErrors = next);
    if (next.isNotEmpty) return;

    setState(() => _savingPass = true);
    try {
      final res = await ApiClient.instance.patch(
        '/auth/change-password',
        body: {'currentPassword': cur, 'newPassword': nw},
      );
      _currentPassCtrl.clear();
      _newPassCtrl.clear();
      if (mounted) {
        context.read<AlertProvider>().showSuccess(
              'Password Changed',
              res['message']?.toString() ?? 'Password updated.',
            );
      }
    } catch (err) {
      if (mounted) context.read<AlertProvider>().showError('Password Update Failed', err.toString());
    } finally {
      if (mounted) setState(() => _savingPass = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final auth = context.watch<AuthProvider>();
    final user = auth.user;

    final initials = (user?.fullName ?? 'TS')
        .split(' ')
        .where((s) => s.isNotEmpty)
        .map((s) => s[0])
        .join()
        .toUpperCase();
    final safeInitials = initials.length >= 2 ? initials.substring(0, 2) : (initials.isEmpty ? 'TS' : initials);

    return AppShell(
      title: 'Profile & Security',
      subtitle: 'View, Edit & Update Your Personal Identity, Currency & Account Security',
      currentRoute: AppRoutes.profile,
      requiredPageKey: 'profile',
      child: RefreshIndicator(
        onRefresh: _handleRefresh,
        child: ListView(
          padding: const EdgeInsets.all(14),
          children: [
            // Identity Header Card
            LedgerCard(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(
                        width: 58,
                        height: 58,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          gradient: const LinearGradient(
                            begin: Alignment.topLeft,
                            end: Alignment.bottomRight,
                            colors: [Color(0xFF111827), Color(0xFF27272A), Color(0xFF52525B)],
                          ),
                          borderRadius: BorderRadius.circular(16),
                        ),
                        child: Text(
                          safeInitials,
                          style: AppTheme.display(color: Colors.white, size: 19, weight: FontWeight.w800),
                        ),
                      ),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              user?.fullName ?? '',
                              style: AppTheme.display(color: p.ink, size: 18, weight: FontWeight.w800),
                            ),
                            const SizedBox(height: 5),
                            Wrap(
                              spacing: 6,
                              runSpacing: 6,
                              children: [
                                LedgerBadge(text: user?.roleLabel ?? 'User'),
                                LedgerBadge(
                                  text: auth.currentPlanLabel,
                                  bg: p.isDark ? Colors.white : const Color(0xFF111827),
                                  fg: p.isDark ? const Color(0xFF0F172A) : Colors.white,
                                  border: Colors.transparent,
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Wrap(
                    spacing: 14,
                    runSpacing: 6,
                    children: [
                      Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(LucideIcons.mail, size: 13.5, color: p.inkMuted),
                          const SizedBox(width: 5),
                          Text(user?.email ?? '', style: AppTheme.body(color: p.inkMuted, size: 12)),
                        ],
                      ),
                      Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(LucideIcons.userCheck, size: 13.5, color: p.inkMuted),
                          const SizedBox(width: 5),
                          Text('@${user?.username ?? ''}', style: AppTheme.mono(color: p.inkMuted, size: 12)),
                        ],
                      ),
                      if ((user?.phone ?? '').isNotEmpty)
                        Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(LucideIcons.phone, size: 13.5, color: p.inkMuted),
                            const SizedBox(width: 5),
                            Text(user!.phone, style: AppTheme.mono(color: p.inkMuted, size: 12)),
                          ],
                        ),
                      Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(LucideIcons.globe, size: 13.5, color: p.inkMuted),
                          const SizedBox(width: 5),
                          Text(user?.currency ?? 'MYR', style: AppTheme.mono(color: p.inkMuted, size: 12)),
                        ],
                      ),
                    ],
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
                        onPressed: _handleRefresh,
                      ),
                      if (!_editingProfile)
                        LedgerButton(
                          label: 'Edit Profile',
                          icon: LucideIcons.pencil,
                          onPressed: () => setState(() => _editingProfile = true),
                        ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),

            // Personal Information Form
            LedgerCard(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Personal Information',
                              style: AppTheme.display(color: p.ink, size: 15, weight: FontWeight.w700),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              _editingProfile
                                  ? 'Edit Your Details Below And Tap Update Profile.'
                                  : 'Tap "Edit Profile" To Modify Your Account Details.',
                              style: AppTheme.body(color: p.inkMuted, size: 11.5),
                            ),
                          ],
                        ),
                      ),
                      if (!_editingProfile)
                        LedgerButton(
                          label: 'Edit',
                          icon: LucideIcons.pencil,
                          variant: LedgerButtonVariant.secondary,
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6.5),
                          fontSize: 11.5,
                          onPressed: () => setState(() => _editingProfile = true),
                        ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Divider(height: 1, color: p.border),
                  const SizedBox(height: 12),
                  const LedgerFieldLabel('Full Name *'),
                  TextField(
                    controller: _fullNameCtrl,
                    enabled: _editingProfile,
                    onChanged: (_) => setState(() => _profileErrors.remove('fullName')),
                    style: AppTheme.body(color: p.ink, size: 13),
                  ),
                  LedgerFieldError(_profileErrors['fullName']),
                  const SizedBox(height: 12),
                  const LedgerFieldLabel('Username *'),
                  TextField(
                    controller: _usernameCtrl,
                    enabled: _editingProfile,
                    onChanged: (_) => setState(() => _profileErrors.remove('username')),
                    style: AppTheme.mono(color: p.ink, size: 13),
                  ),
                  LedgerFieldError(_profileErrors['username']),
                  const SizedBox(height: 12),
                  const LedgerFieldLabel('Email *'),
                  TextField(
                    controller: _emailCtrl,
                    enabled: _editingProfile,
                    keyboardType: TextInputType.emailAddress,
                    onChanged: (_) => setState(() => _profileErrors.remove('email')),
                    style: AppTheme.body(color: p.ink, size: 13),
                  ),
                  LedgerFieldError(_profileErrors['email']),
                  const SizedBox(height: 12),
                  const LedgerFieldLabel('Phone Number'),
                  PhoneInputField(
                    code: _phoneCode,
                    localController: _phoneLocalCtrl,
                    enabled: _editingProfile,
                    onCodeChanged: (code) => setState(() {
                      _phoneCode = code;
                      _profileErrors.remove('phone');
                    }),
                    onLocalChanged: (_) => setState(() => _profileErrors.remove('phone')),
                    error: _profileErrors['phone'],
                  ),
                  const SizedBox(height: 12),
                  const LedgerFieldLabel('DuitNow ID (Phone / Proxy For QR Splits)'),
                  TextField(
                    controller: _duitnowCtrl,
                    enabled: _editingProfile,
                    style: AppTheme.mono(color: p.ink, size: 13),
                    decoration: const InputDecoration(hintText: '+60 12-776 2531'),
                  ),
                  const SizedBox(height: 12),
                  const LedgerFieldLabel('Preferred Currency'),
                  LedgerDropdown<String>(
                    value: _currency,
                    enabled: _editingProfile,
                    items: _preferredCurrencies
                        .map((c) => DropdownMenuItem(value: c.$1, child: Text(c.$2)))
                        .toList(),
                    onChanged: (v) {
                      if (v != null) setState(() => _currency = v);
                    },
                  ),
                  if (_editingProfile) ...[
                    const SizedBox(height: 16),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.end,
                      children: [
                        LedgerButton(
                          label: 'Cancel',
                          icon: LucideIcons.x,
                          variant: LedgerButtonVariant.secondary,
                          onPressed: _savingProfile
                              ? null
                              : () {
                                  _syncFromUser();
                                  setState(() => _editingProfile = false);
                                },
                        ),
                        const SizedBox(width: 8),
                        LedgerButton(
                          label: 'Update Profile',
                          icon: LucideIcons.save,
                          loading: _savingProfile,
                          loadingText: 'Updating...',
                          onPressed: _handleSaveProfile,
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
            const SizedBox(height: 14),

            // Security & Password Panel
            LedgerCard(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Icon(LucideIcons.shield, size: 17, color: p.ink),
                      const SizedBox(width: 8),
                      Text(
                        'Security & Password',
                        style: AppTheme.display(color: p.ink, size: 15, weight: FontWeight.w700),
                      ),
                    ],
                  ),
                  const SizedBox(height: 3),
                  Text(
                    'Auto Logout Triggers Automatically After 1 Hour Of Inactivity.',
                    style: AppTheme.body(color: p.inkMuted, size: 11.5),
                  ),
                  const SizedBox(height: 12),
                  Divider(height: 1, color: p.border),
                  const SizedBox(height: 12),
                  const LedgerFieldLabel('Current Password *'),
                  PasswordField(
                    controller: _currentPassCtrl,
                    hintText: 'Enter Current Password',
                    hasError: _passErrors['currentPassword'] != null,
                    onChanged: (_) => setState(() => _passErrors.remove('currentPassword')),
                  ),
                  LedgerFieldError(_passErrors['currentPassword']),
                  const SizedBox(height: 12),
                  const LedgerFieldLabel('New Password *'),
                  PasswordField(
                    controller: _newPassCtrl,
                    hintText: 'Min 8 Chars (Upper, Lower, Number, Symbol)',
                    hasError: _passErrors['newPassword'] != null,
                    onChanged: (_) => setState(() => _passErrors.remove('newPassword')),
                  ),
                  LedgerFieldError(_passErrors['newPassword']),
                  const SizedBox(height: 16),
                  LedgerButton(
                    label: 'Update Password',
                    fullWidth: true,
                    loading: _savingPass,
                    loadingText: 'Updating Password...',
                    onPressed: _handleChangePassword,
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),

            // Mobile Backend Endpoint Configuration (Local-First / Cloud Run)
            LedgerCard(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Icon(LucideIcons.server, size: 15, color: p.inkMuted),
                      const SizedBox(width: 8),
                      Text(
                        'Backend API Endpoint (Local-First)',
                        style: AppTheme.display(color: p.ink, size: 13.5, weight: FontWeight.w700),
                      ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'Active: ${ApiClient.instance.activeApiBase}',
                    style: AppTheme.mono(color: p.inkMuted, size: 11),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: _apiUrlCtrl,
                    style: AppTheme.mono(color: p.ink, size: 12),
                    decoration: const InputDecoration(hintText: 'http://192.168.x.x:5000/api'),
                  ),
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      LedgerButton(
                        label: 'Save Endpoint',
                        variant: LedgerButtonVariant.secondary,
                        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
                        fontSize: 11.5,
                        onPressed: () async {
                          final alertProv = context.read<AlertProvider>();
                          await ApiClient.instance.setCustomApiBase(_apiUrlCtrl.text.trim());
                          if (!mounted) return;
                          setState(() {});
                          alertProv.showSuccess(
                            'API Endpoint Saved',
                            'Using ${ApiClient.instance.activeApiBase}',
                          );
                        },
                      ),
                      LedgerButton(
                        label: 'Reset Local-First',
                        variant: LedgerButtonVariant.secondary,
                        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
                        fontSize: 11.5,
                        onPressed: () async {
                          final alertProv = context.read<AlertProvider>();
                          await ApiClient.instance.setCustomApiBase(null);
                          _apiUrlCtrl.text = ApiClient.instance.activeApiBase;
                          if (!mounted) return;
                          setState(() {});
                          alertProv.showSuccess(
                            'Endpoint Reset',
                            'Restored Local-First default (${ApiClient.instance.activeApiBase}).',
                          );
                        },
                      ),
                    ],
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
