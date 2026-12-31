/// Payment card formatting & validation matching frontend/src/lib/cardValidation.ts.
class CardValidation {
  static String detectCardBrand(String raw) {
    final clean = raw.replaceAll(RegExp(r'\D'), '');
    if (RegExp(r'^4').hasMatch(clean)) return 'Visa';
    if (RegExp(r'^(5[1-5]|2[2-7])').hasMatch(clean)) return 'Mastercard';
    if (RegExp(r'^3[47]').hasMatch(clean)) return 'American Express';
    if (RegExp(r'^62').hasMatch(clean)) return 'UnionPay';
    return 'Visa';
  }

  static String formatCardNumberInput(String raw) {
    final digits = raw.replaceAll(RegExp(r'\D'), '');
    final clipped = digits.length > 19 ? digits.substring(0, 19) : digits;
    if (RegExp(r'^3[47]').hasMatch(clipped)) {
      final parts = <String>[];
      if (clipped.isNotEmpty) {
        parts.add(clipped.substring(0, clipped.length.clamp(0, 4)));
      }
      if (clipped.length > 4) {
        parts.add(clipped.substring(4, clipped.length.clamp(4, 10)));
      }
      if (clipped.length > 10) {
        parts.add(clipped.substring(10, clipped.length.clamp(10, 15)));
      }
      return parts.join(' ');
    }
    final buf = StringBuffer();
    for (int i = 0; i < clipped.length; i++) {
      if (i > 0 && i % 4 == 0) buf.write(' ');
      buf.write(clipped[i]);
    }
    return buf.toString();
  }

  static String formatExpiryInput(String raw) {
    final digits = raw.replaceAll(RegExp(r'\D'), '');
    final clipped = digits.length > 4 ? digits.substring(0, 4) : digits;
    if (clipped.length >= 2) {
      int mm = int.tryParse(clipped.substring(0, 2)) ?? 1;
      if (mm > 12) mm = 12;
      if (mm == 0) mm = 1;
      final mmStr = mm.toString().padLeft(2, '0');
      return clipped.length >= 3 ? '$mmStr/${clipped.substring(2)}' : mmStr;
    }
    return clipped;
  }

  static String formatCvvInput(String raw) {
    final digits = raw.replaceAll(RegExp(r'\D'), '');
    return digits.length > 4 ? digits.substring(0, 4) : digits;
  }

  static bool isValidCardFormat(String digits) {
    final clean = digits.replaceAll(RegExp(r'\D'), '');
    return RegExp(r'^\d{13,19}$').hasMatch(clean);
  }

  static bool isExpiryValidAndNotExpired(String expiry) {
    final m = RegExp(r'^(0[1-9]|1[0-2])/(\d{2})$').firstMatch(expiry.trim());
    if (m == null) return false;
    final expMonth = int.parse(m.group(1)!);
    final expYear = 2000 + int.parse(m.group(2)!);
    final now = DateTime.now();
    final notExpired =
        expYear > now.year || (expYear == now.year && expMonth >= now.month);
    final withinMaxWindow = expYear <= now.year + 10;
    return notExpired && withinMaxWindow;
  }
}
