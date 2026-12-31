import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:tracker_app/core/i18n/translations_data.dart';
import 'package:tracker_app/core/models/auth_models.dart';
import 'package:tracker_app/core/providers/auth_provider.dart';
import 'package:tracker_app/core/providers/fx_provider.dart';
import 'package:tracker_app/core/providers/language_provider.dart';
import 'package:tracker_app/core/providers/theme_provider.dart';
import 'package:tracker_app/core/utils/card_validation.dart';
import 'package:tracker_app/core/utils/formatters.dart';
import 'package:tracker_app/core/utils/phone_validation.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  group('AppFormat Parity Tests', () {
    test('formats currencies accurately matching web format.ts', () {
      expect(AppFormat.currency(1234.5, 'MYR'), 'RM 1,234.50');
      expect(AppFormat.currency(99, 'USD'), '\$ 99.00');
      expect(AppFormat.currency(50.25, 'SGD'), 'S\$ 50.25');
      expect(AppFormat.currency(1500, 'JPY'), '¥ 1,500.00');
      expect(AppFormat.currency('42.1', 'EUR'), '€ 42.10');
      expect(AppFormat.currency(10, 'THB'), 'THB 10.00');
    });

    test('formats ISO dates, times, labels, and axis compact numbers', () {
      expect(AppFormat.date('2026-08-15'), '15 Aug 2026');
      expect(AppFormat.date(null), '—');
      expect(AppFormat.time('14:35:22.123'), '14:35:22');
      expect(AppFormat.label('  dining  '), 'dining');
      expect(AppFormat.label(''), '—');
      expect(AppFormat.axisCompact(2000), '2k');
      expect(AppFormat.axisCompact(2500), '2.5k');
      expect(AppFormat.axisCompact(750), '750');
      final range = AppFormat.currentMonthDateRange();
      expect(range.from.endsWith('-01'), isTrue);
      expect(range.to.length, 10);
    });
  });

  group('CardValidation Parity Tests', () {
    test('detects card brands and formats numbers cleanly', () {
      expect(CardValidation.detectCardBrand('4242424242424242'), 'Visa');
      expect(CardValidation.detectCardBrand('5424123412341234'), 'Mastercard');
      expect(CardValidation.detectCardBrand('378282246310005'), 'American Express');
      expect(CardValidation.detectCardBrand('6221260000000000'), 'UnionPay');
      expect(CardValidation.formatCardNumberInput('4242424242424242'), '4242 4242 4242 4242');
      expect(CardValidation.formatCardNumberInput('378282246310005'), '3782 822463 10005');
      expect(CardValidation.isValidCardFormat('4242424242424242'), isTrue);
      expect(CardValidation.isValidCardFormat('12345'), isFalse);
    });

    test('validates expiry date format and 10-year non-expired window', () {
      final nextYear = (DateTime.now().year + 2) % 100;
      final yy = nextYear.toString().padLeft(2, '0');
      expect(CardValidation.formatExpiryInput('09$yy'), '09/$yy');
      expect(CardValidation.isExpiryValidAndNotExpired('09/$yy'), isTrue);
      expect(CardValidation.isExpiryValidAndNotExpired('01/20'), isFalse);
      expect(CardValidation.isExpiryValidAndNotExpired('13/$yy'), isFalse);
      expect(CardValidation.formatCvvInput('12345'), '1234');
    });
  });

  group('Global Phone Validation Tests', () {
    test('includes all 18 global countries and validates national lengths', () {
      expect(kGlobalPhoneCountries.length, 18);
      expect(PhoneValidation.validateGlobalPhone('+60', '123456789'), isNull);
      expect(PhoneValidation.validateGlobalPhone('+60', '123'), isNotNull);
      expect(PhoneValidation.validateGlobalPhone('+65', '81234567'), isNull);
      expect(PhoneValidation.validateGlobalPhone('+1', '4155552671'), isNull);
      expect(PhoneValidation.validateGlobalPhone('+86', '13800138000'), isNull);
      expect(PhoneValidation.validateGlobalPhone('+60', ''), isNull); // optional empty allowed
    });

    test('splits combined phone numbers accurately', () {
      final my = PhoneValidation.splitPhoneValue('+60 12-776 2531');
      expect(my.code, '+60');
      expect(my.local, '12-776 2531');
      final sg = PhoneValidation.splitPhoneValue('+65 91234567');
      expect(sg.code, '+65');
      expect(sg.local, '91234567');
    });
  });

  group('Trilingual Translations & Theme Persistence Tests', () {
    test('loads 700+ web translations and handles dynamic patterns', () async {
      expect(kTranslationsMap.length, greaterThan(700));
      final lang = LanguageProvider();
      await lang.init();
      expect(lang.lang, AppLanguage.en);

      await lang.setLang(AppLanguage.zh);
      expect(lang.t('Dashboard'), isNot('Dashboard'));
      expect(lang.t('AI Left: 3/5'), '剩余 AI：3/5');
      expect(lang.t('Saved Conversations (4)'), '已保存对话 (4)');
      expect(lang.t('Choose Premium Plan'), '选择 Premium Plan');

      await lang.setLang(AppLanguage.ms);
      expect(lang.t('AI Left: 3/5'), 'Baki AI: 3/5');
      expect(lang.t('Renew Luxury Plan'), 'Perbaharui Luxury Plan');
    });

    test('ThemeProvider defaults to dark mode matching web and persists toggle', () async {
      final theme = ThemeProvider();
      await theme.init();
      expect(theme.isDark, isTrue);

      await theme.toggleTheme();
      expect(theme.isDark, isFalse);

      final theme2 = ThemeProvider();
      await theme2.init();
      expect(theme2.isDark, isFalse);
    });
  });

  group('FX Conversion & RBAC Auth Models Tests', () {
    test('FxProvider computes direct and cross-currency rates accurately', () {
      final fx = FxProvider();
      expect(fx.currencies.length, greaterThanOrEqualTo(12));
      expect(fx.getRate('MYR', 'MYR'), 1.0);
      expect(fx.convertFromMyr(100, 'MYR'), 100.0);
      expect(fx.getRate('USD', 'MYR'), greaterThan(3.0));
      expect(fx.getRate('MYR', 'JPY'), greaterThan(20.0));
    });

    test('AuthProvider enforces DB-driven RBAC with Super Admin unrestricted access', () async {
      final auth = AuthProvider();
      await auth.setSessionFromPayload({
        'user': {
          'id': 'u-free-1',
          'fullName': 'User Free',
          'username': 'userfree',
          'email': 'userfree@gmail.com',
          'role': 'normal_user',
          'roleLabel': 'Free Plan',
          'currency': 'MYR',
        },
        'allowedPages': [
          {'pageKey': 'dashboard', 'pageLabel': 'Dashboard', 'canAccess': true},
          {'pageKey': 'expenses', 'pageLabel': 'Expense Tracker', 'canAccess': true},
          {'pageKey': 'admin_audit', 'pageLabel': 'System Audit Logs', 'canAccess': false},
        ],
      });
      expect(auth.canAccessPage('dashboard'), isTrue);
      expect(auth.canAccessPage('expenses'), isTrue);
      expect(auth.canAccessPage('admin_audit'), isFalse);
      expect(auth.canAccessPage('admin_users'), isFalse);

      await auth.setSessionFromPayload({
        'user': {
          'id': 'u-super-1',
          'fullName': 'Super Admin',
          'username': 'superadmin',
          'email': 'superadmin@gmail.com',
          'role': 'superadmin',
          'roleLabel': 'Super Admin',
          'currency': 'MYR',
        },
        'allowedPages': [],
      });
      expect(auth.canAccessPage('admin_audit'), isTrue);
      expect(auth.canAccessPage('any_page'), isTrue);
      expect(UserProfile.fromJson({'id': '1', 'fullName': 'Test'}).currency, 'MYR');
    });
  });
}
