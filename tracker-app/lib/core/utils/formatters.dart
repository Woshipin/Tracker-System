import 'package:intl/intl.dart';

/// Exact formatting utilities matching frontend/src/lib/format.ts
class AppFormat {
  static String currencySymbol(String currency) {
    switch (currency.toUpperCase()) {
      case 'MYR':
        return 'RM ';
      case 'USD':
        return '\$ ';
      case 'SGD':
        return 'S\$ ';
      case 'EUR':
        return '€ ';
      case 'GBP':
        return '£ ';
      case 'JPY':
      case 'CNY':
        return '¥ ';
      default:
        return '${currency.toUpperCase()} ';
    }
  }

  static String currency(dynamic amount, [String currency = 'MYR']) {
    final num val = amount is num
        ? amount
        : double.tryParse(amount?.toString() ?? '0') ?? 0;
    final formatted = NumberFormat('#,##0.00', 'en_US').format(val);
    return '${currencySymbol(currency)}$formatted';
  }

  static String date(String? dateStr) {
    if (dateStr == null || dateStr.trim().isEmpty) return '—';
    final raw = dateStr.trim();
    final isoMatch = RegExp(r'^(\d{4})-(\d{2})-(\d{2})').firstMatch(raw);
    DateTime? dt;
    if (isoMatch != null) {
      dt = DateTime(
        int.parse(isoMatch.group(1)!),
        int.parse(isoMatch.group(2)!),
        int.parse(isoMatch.group(3)!),
      );
    } else {
      dt = DateTime.tryParse(raw);
    }
    if (dt == null) return raw.length >= 10 ? raw.substring(0, 10) : raw;
    return DateFormat('dd MMM yyyy').format(dt);
  }

  static String dateTime(String? dateStr) {
    if (dateStr == null || dateStr.trim().isEmpty) return '—';
    final dt = DateTime.tryParse(dateStr.trim());
    if (dt == null) return dateStr;
    return DateFormat('dd MMM yyyy, HH:mm').format(dt.toLocal());
  }

  static String time(String? timeStr) {
    if (timeStr == null || timeStr.trim().isEmpty) return '—';
    final clean = timeStr.trim();
    return clean.length > 8 ? clean.substring(0, 8) : clean;
  }

  static String label(String? raw) {
    if (raw == null) return '—';
    final trimmed = raw.trim();
    return trimmed.isNotEmpty ? trimmed : '—';
  }

  static ({String from, String to}) currentMonthDateRange() {
    final now = DateTime.now();
    final y = now.year;
    final m = now.month;
    final lastDay = DateTime(y, m + 1, 0).day;
    final mm = m.toString().padLeft(2, '0');
    final dd = lastDay.toString().padLeft(2, '0');
    return (from: '$y-$mm-01', to: '$y-$mm-$dd');
  }

  static String todayIso() {
    return DateFormat('yyyy-MM-dd').format(DateTime.now());
  }

  static String nowTimeIso() {
    return DateFormat('HH:mm:ss').format(DateTime.now());
  }

  static String axisCompact(double val) {
    if (val >= 1000) {
      final k = val / 1000;
      return k % 1 == 0 ? '${k.toInt()}k' : '${k.toStringAsFixed(1)}k';
    }
    return val.toInt().toString();
  }

  static double toDouble(dynamic v, [double fallback = 0]) {
    if (v == null) return fallback;
    if (v is num) return v.toDouble();
    return double.tryParse(v.toString()) ?? fallback;
  }

  static int toInt(dynamic v, [int fallback = 0]) {
    if (v == null) return fallback;
    if (v is int) return v;
    if (v is num) return v.toInt();
    return int.tryParse(v.toString()) ?? fallback;
  }
}
