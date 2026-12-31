/// Global phone countries & validation matching frontend/src/components/PhoneInput.tsx.
class CountryDialOption {
  final String iso;
  final String code;
  final String name;
  final int minDigits;
  final int maxDigits;
  final String placeholder;

  const CountryDialOption({
    required this.iso,
    required this.code,
    required this.name,
    required this.minDigits,
    required this.maxDigits,
    required this.placeholder,
  });
}

const List<CountryDialOption> kGlobalPhoneCountries = [
  CountryDialOption(iso: 'MY', code: '+60', name: 'Malaysia', minDigits: 9, maxDigits: 10, placeholder: '12-345 6789'),
  CountryDialOption(iso: 'SG', code: '+65', name: 'Singapore', minDigits: 8, maxDigits: 8, placeholder: '8123 4567'),
  CountryDialOption(iso: 'CN', code: '+86', name: 'China', minDigits: 11, maxDigits: 11, placeholder: '138 0013 8000'),
  CountryDialOption(iso: 'ID', code: '+62', name: 'Indonesia', minDigits: 9, maxDigits: 12, placeholder: '812-3456-7890'),
  CountryDialOption(iso: 'TH', code: '+66', name: 'Thailand', minDigits: 9, maxDigits: 9, placeholder: '81 234 5678'),
  CountryDialOption(iso: 'US', code: '+1', name: 'United States', minDigits: 10, maxDigits: 10, placeholder: '415 555 0199'),
  CountryDialOption(iso: 'GB', code: '+44', name: 'United Kingdom', minDigits: 10, maxDigits: 10, placeholder: '7911 123456'),
  CountryDialOption(iso: 'AU', code: '+61', name: 'Australia', minDigits: 9, maxDigits: 9, placeholder: '412 345 678'),
  CountryDialOption(iso: 'JP', code: '+81', name: 'Japan', minDigits: 9, maxDigits: 10, placeholder: '90-1234-5678'),
  CountryDialOption(iso: 'KR', code: '+82', name: 'South Korea', minDigits: 9, maxDigits: 10, placeholder: '10-1234-5678'),
  CountryDialOption(iso: 'IN', code: '+91', name: 'India', minDigits: 10, maxDigits: 10, placeholder: '98765 43210'),
  CountryDialOption(iso: 'PH', code: '+63', name: 'Philippines', minDigits: 10, maxDigits: 10, placeholder: '917 123 4567'),
  CountryDialOption(iso: 'VN', code: '+84', name: 'Vietnam', minDigits: 9, maxDigits: 10, placeholder: '91 234 56 78'),
  CountryDialOption(iso: 'HK', code: '+852', name: 'Hong Kong', minDigits: 8, maxDigits: 8, placeholder: '9123 4567'),
  CountryDialOption(iso: 'TW', code: '+886', name: 'Taiwan', minDigits: 9, maxDigits: 9, placeholder: '912 345 678'),
  CountryDialOption(iso: 'AE', code: '+971', name: 'UAE', minDigits: 9, maxDigits: 9, placeholder: '50 123 4567'),
  CountryDialOption(iso: 'DE', code: '+49', name: 'Germany', minDigits: 10, maxDigits: 11, placeholder: '151 23456789'),
  CountryDialOption(iso: 'FR', code: '+33', name: 'France', minDigits: 9, maxDigits: 9, placeholder: '6 12 34 56 78'),
];

class PhoneValidation {
  static ({String code, String local}) splitPhoneValue(String? rawPhone) {
    final clean = (rawPhone ?? '').trim();
    if (clean.isEmpty) return (code: '+60', local: '');
    final sorted = [...kGlobalPhoneCountries]
      ..sort((a, b) => b.code.length.compareTo(a.code.length));
    for (final c in sorted) {
      if (clean.startsWith(c.code)) {
        return (code: c.code, local: clean.substring(c.code.length).trim());
      }
    }
    return (code: '+60', local: clean);
  }

  static String? validateGlobalPhone(String code, String localRaw) {
    final digits = localRaw.replaceAll(RegExp(r'\D'), '');
    if (digits.isEmpty) return null;
    final country = kGlobalPhoneCountries.cast<CountryDialOption?>().firstWhere(
          (c) => c?.code == code,
          orElse: () => null,
        );
    final normalizedDigits =
        digits.startsWith('0') && code != '+86' && code != '+81'
            ? digits.substring(1)
            : digits;
    if (country != null) {
      if (normalizedDigits.length < country.minDigits ||
          normalizedDigits.length > country.maxDigits) {
        final range = country.minDigits == country.maxDigits
            ? '${country.minDigits}'
            : '${country.minDigits}-${country.maxDigits}';
        return '${country.iso} (${country.code}) phone number must be $range digits.';
      }
    } else if (normalizedDigits.length < 7 || normalizedDigits.length > 15) {
      return 'Phone number must be between 7 and 15 digits.';
    }
    return null;
  }
}
