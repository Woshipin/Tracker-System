import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:tracker_app/core/providers/alert_provider.dart';
import 'package:tracker_app/core/providers/auth_provider.dart';
import 'package:tracker_app/core/providers/fx_provider.dart';
import 'package:tracker_app/core/providers/language_provider.dart';
import 'package:tracker_app/core/providers/theme_provider.dart';
import 'package:tracker_app/core/theme/app_theme.dart';
import 'package:tracker_app/features/auth/login_screen.dart';
import 'package:tracker_app/features/auth/register_screen.dart';
import 'package:tracker_app/features/auth/reset_password_screen.dart';
import 'package:tracker_app/shared/widgets/alert_overlay.dart';
import 'package:tracker_app/shared/widgets/app_shell.dart';
import 'package:tracker_app/shared/widgets/currency_converter_box.dart';
import 'package:tracker_app/shared/widgets/phone_input_field.dart';
import 'package:tracker_app/shared/widgets/realistic_credit_card.dart';

Widget _wrapWithProviders({
  required Widget child,
  ThemeProvider? theme,
  LanguageProvider? lang,
  AlertProvider? alert,
  AuthProvider? auth,
  FxProvider? fx,
}) {
  final t = theme ?? ThemeProvider();
  final l = lang ?? LanguageProvider();
  final al = alert ?? AlertProvider();
  final au = auth ?? AuthProvider(alert: al);
  final f = fx ?? (FxProvider()..seedRates(FxProvider.fallbackRates));

  return MultiProvider(
    providers: [
      ChangeNotifierProvider.value(value: t),
      ChangeNotifierProvider.value(value: l),
      ChangeNotifierProvider.value(value: al),
      ChangeNotifierProvider.value(value: au),
      ChangeNotifierProvider.value(value: f),
    ],
    child: Consumer<ThemeProvider>(
      builder: (_, tp, _) => MaterialApp(
        theme: AppTheme.build(Brightness.light),
        darkTheme: AppTheme.build(Brightness.dark),
        themeMode: tp.themeMode,
        builder: (_, c) => AlertOverlay(child: c ?? const SizedBox.shrink()),
        home: child,
      ),
    ),
  );
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUpAll(() {
    GoogleFonts.config.allowRuntimeFetching = false;
  });

  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  testWidgets('LoginScreen shows animated Brand Info first, transitions to Sign In form & supports swipe back',
      (tester) async {
    tester.view.physicalSize = const Size(360, 780);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    await tester.pumpWidget(_wrapWithProviders(child: const LoginScreen()));
    await tester.pump(const Duration(milliseconds: 900));

    // Page 0: Brand Information Hero & 4 Bento Feature Cards visible first
    expect(find.text('Financial Clarity Engineered For Precision & Speed.'), findsOneWidget);
    expect(find.text('Line-Item OCR Ledger'), findsOneWidget);
    expect(find.text('Smart Friend Splits'), findsOneWidget);
    expect(find.text('Tuned AI Co-Pilot'), findsOneWidget);
    expect(find.text('Full Audit & Scale'), findsOneWidget);

    // Language & Theme toggles are visible in persistent top bar
    expect(find.text('EN'), findsOneWidget);
    expect(find.text('中文'), findsOneWidget);
    expect(find.text('BM'), findsOneWidget);

    // Wait for auto-advance animation to transition smoothly to Page 1 (Login Form)
    await tester.pump(const Duration(milliseconds: 1700));
    await tester.pumpAndSettle();

    // Ensure no hardcoded passwords or emails exist on LoginScreen
    expect(find.text('Pin@776253'), findsNothing);
    expect(find.text('superadmin@gmail.com'), findsNothing);
    expect(find.text('Welcome Back'), findsOneWidget);

    // Tap Sign In button (bottom button on Login Form) with empty fields -> validation errors shown
    final signInBtn = find.text('Sign In').last;
    await tester.ensureVisible(signInBtn);
    await tester.tap(signInBtn);
    await tester.pump();

    expect(find.text('User Name Or Email Is Required.'), findsOneWidget);
    expect(find.text('Password Is Required.'), findsOneWidget);

    // Tap Overview pill (or swipe right) to return to Brand Information
    await tester.tap(find.text('Overview'));
    await tester.pumpAndSettle();
    expect(find.text('Financial Clarity Engineered For Precision & Speed.'), findsOneWidget);
  });

  testWidgets('RegisterScreen displays 5 password strength rules cleanly on mobile viewport', (tester) async {
    tester.view.physicalSize = const Size(375, 812);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    await tester.pumpWidget(_wrapWithProviders(child: const RegisterScreen()));
    await tester.pump();

    expect(find.text('8+ Chars'), findsOneWidget);
    expect(find.text('Uppercase'), findsOneWidget);
    expect(find.text('Lowercase'), findsOneWidget);
    expect(find.text('Number'), findsOneWidget);
    expect(find.text('Symbol'), findsOneWidget);
    expect(find.text('Free Plan Included'), findsOneWidget);
  });

  testWidgets('ResetPasswordScreen renders 2-step reset flow & validates email', (tester) async {
    await tester.pumpWidget(_wrapWithProviders(child: const ResetPasswordScreen()));
    await tester.pump();

    expect(find.text('Reset Password'), findsOneWidget);
    expect(find.text('Send Verification Code'), findsOneWidget);

    await tester.tap(find.text('Send Verification Code'));
    await tester.pump();
    expect(find.text('Please Enter A Valid Registered Email.'), findsOneWidget);
  });

  testWidgets('PhoneInputField renders flag + dial code and opens 18-country picker', (tester) async {
    final ctrl = TextEditingController();
    String selectedCode = '+60';
    addTearDown(ctrl.dispose);

    await tester.pumpWidget(
      _wrapWithProviders(
        child: StatefulBuilder(
          builder: (_, setState) => Scaffold(
            body: Padding(
              padding: const EdgeInsets.all(16),
              child: PhoneInputField(
                code: selectedCode,
                localController: ctrl,
                onCodeChanged: (c) => setState(() => selectedCode = c),
              ),
            ),
          ),
        ),
      ),
    );
    await tester.pump();
    expect(find.text('MY +60'), findsOneWidget);

    await tester.tap(find.text('MY +60'));
    await tester.pumpAndSettle();
    expect(find.text('Select Country Code'), findsOneWidget);
    expect(find.text('Singapore'), findsOneWidget);

    await tester.tap(find.text('Singapore'));
    await tester.pumpAndSettle();
    expect(selectedCode, '+65');
    expect(find.text('SG +65'), findsOneWidget);
  });

  testWidgets('RealisticCreditCard flips between front and back CVV view', (tester) async {
    await tester.pumpWidget(
      _wrapWithProviders(
        child: const Scaffold(
          body: RealisticCreditCard(
            cardNumber: '4242 4242 4242 4242',
            cardholderName: 'ALEX TAN',
            expiryDate: '09/29',
            cvv: '789',
            showBack: false,
          ),
        ),
      ),
    );
    await tester.pump();
    expect(find.text('ALEX TAN'), findsOneWidget);
    expect(find.text('09/29'), findsOneWidget);

    await tester.pumpWidget(
      _wrapWithProviders(
        child: const Scaffold(
          body: RealisticCreditCard(
            cardNumber: '4242 4242 4242 4242',
            cardholderName: 'ALEX TAN',
            expiryDate: '09/29',
            cvv: '789',
            showBack: true,
          ),
        ),
      ),
    );
    await tester.pump();
    expect(find.text('789'), findsOneWidget);
  });

  testWidgets('CurrencyConverterBox auto-converts immediately when toggled ON', (tester) async {
    CurrencyConversionValue? latest;
    await tester.pumpWidget(
      _wrapWithProviders(
        child: StatefulBuilder(
          builder: (_, setState) {
            return Scaffold(
              body: CurrencyConverterBox(
                sourceCurrency: 'USD',
                amount: 100,
                enabled: latest?.enabled ?? false,
                targetCurrency: latest?.targetCurrency ?? 'MYR',
                onChanged: (v) => setState(() => latest = v),
              ),
            );
          },
        ),
      ),
    );
    await tester.pump();
    expect(find.text('Keep Original'), findsOneWidget);

    await tester.tap(find.byType(Switch));
    await tester.pump();

    expect(latest, isNotNull);
    expect(latest!.enabled, isTrue);
    expect(latest!.targetCurrency, 'MYR');
    expect(latest!.convertedAmount, greaterThan(400));
    expect(find.text('Convert ON'), findsOneWidget);
  });

  testWidgets('AppShell enforces RBAC lock shield & renders drawer Account Card (Name/Email/Role)', (tester) async {
    final auth = AuthProvider();
    await auth.refreshUser();
    await auth.setSessionFromPayload({
      'user': {
        'id': 'u-1',
        'fullName': 'User Free',
        'username': 'userfree',
        'email': 'userfree@gmail.com',
        'role': 'normal_user',
        'roleLabel': 'Free Plan',
        'currency': 'MYR',
      },
      'allowedPages': [
        {'pageKey': 'dashboard', 'pageLabel': 'Dashboard', 'canAccess': true},
        {'pageKey': 'admin_audit', 'pageLabel': 'System Audit Logs', 'canAccess': false},
      ],
    });
    addTearDown(auth.dispose);

    await tester.pumpWidget(
      _wrapWithProviders(
        auth: auth,
        child: const AppShell(
          title: 'System Audit Logs',
          currentRoute: AppRoutes.adminAudit,
          requiredPageKey: 'admin_audit',
          child: Text('SECRET_AUDIT_CONTENT'),
        ),
      ),
    );
    await tester.pump();

    expect(find.text('SECRET_AUDIT_CONTENT'), findsNothing);
    expect(find.text('Page Access Restricted'), findsOneWidget);

    // Open drawer and verify bottom Account Card displays Name, Email & Role Name
    final scaffoldState = tester.state<ScaffoldState>(find.byType(Scaffold));
    scaffoldState.openDrawer();
    await tester.pumpAndSettle();

    expect(find.text('User Free'), findsOneWidget);
    expect(find.text('userfree@gmail.com'), findsOneWidget);
    expect(find.text('Free Plan'), findsOneWidget);
    // Verify exact Sidebar section order (scrolling drawer ListView for lower sections)
    expect(find.text('OVERVIEW'), findsOneWidget);
    expect(find.text('FINANCE'), findsOneWidget);
    final drawerScroll = find.descendant(of: find.byType(Drawer), matching: find.byType(Scrollable)).first;
    await tester.scrollUntilVisible(find.text('SOCIAL & TRIPS'), 180, scrollable: drawerScroll);
    expect(find.text('SOCIAL & TRIPS'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('PREFERENCES & SYSTEM'), 180, scrollable: drawerScroll);
    expect(find.text('PREFERENCES & SYSTEM'), findsOneWidget);

    await auth.clearSessionState();
  });

  testWidgets('AlertOverlay shows emerald success & crimson error toasts', (tester) async {
    final alert = AlertProvider();
    await tester.pumpWidget(
      _wrapWithProviders(
        alert: alert,
        child: const Scaffold(body: Center(child: Text('Main Content'))),
      ),
    );
    await tester.pump();

    alert.showSuccess('Saved', 'Record saved to database.');
    await tester.pump();
    expect(find.text('Saved'), findsOneWidget);
    expect(find.text('Record saved to database.'), findsOneWidget);

    alert.showError('Error', 'Validation failed.');
    await tester.pump();
    expect(find.text('Validation failed.'), findsOneWidget);

    for (final a in List.of(alert.alerts)) {
      alert.dismiss(a.id);
    }
    await tester.pump();
  });
}
