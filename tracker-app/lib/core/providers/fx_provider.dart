import 'package:flutter/material.dart';
import '../network/api_client.dart';

/// Shared Global Live FX Rates cache mirroring useGlobalCurrencies in CurrencyConverterBox.tsx.
class FxProvider extends ChangeNotifier {
  static const List<String> popularCurrencies = [
    'MYR', 'USD', 'SGD', 'EUR', 'GBP', 'JPY', 'CNY', 'THB', 'AUD', 'IDR',
    'HKD', 'KRW', 'TWD', 'CAD', 'CHF', 'INR', 'PHP', 'VND', 'NZD', 'AED',
  ];

  static const Map<String, double> fallbackRates = {
    'MYR': 1.0,
    'USD': 0.225,
    'SGD': 0.302,
    'EUR': 0.208,
    'GBP': 0.178,
    'JPY': 34.8,
    'CNY': 1.63,
    'THB': 7.72,
    'AUD': 0.348,
    'IDR': 3620.0,
    'HKD': 1.75,
    'KRW': 318.0,
  };

  Map<String, double> _ratesFromMyr = Map<String, double>.from(fallbackRates);
  List<String> _currencies = _sortGlobalCurrencies(fallbackRates.keys.toList());
  String _source = 'local_reference';
  DateTime? _fetchedAt;
  bool _loading = false;
  bool _refreshing = false;

  Map<String, double> get ratesFromMyr => _ratesFromMyr;
  List<String> get currencies => _currencies;
  String get source => _source;
  DateTime? get fetchedAt => _fetchedAt;
  bool get loading => _loading;
  bool get refreshing => _refreshing;

  static List<String> _sortGlobalCurrencies(List<String> rawCodes) {
    final unique = rawCodes
        .map((c) => c.trim().toUpperCase())
        .where((c) => RegExp(r'^[A-Z]{3}$').hasMatch(c))
        .toSet();
    final popSet = popularCurrencies.toSet();
    final pinned = popularCurrencies.where(unique.contains).toList();
    final rest = unique.where((c) => !popSet.contains(c)).toList()..sort();
    return [...pinned, ...rest];
  }

  Future<void> ensureLoaded({bool forceRefresh = false}) async {
    if (!forceRefresh &&
        _fetchedAt != null &&
        DateTime.now().difference(_fetchedAt!) < const Duration(minutes: 10)) {
      return;
    }
    if (forceRefresh) {
      _refreshing = true;
    } else {
      _loading = true;
    }
    notifyListeners();

    try {
      final res = await ApiClient.instance.request(
        '/fx/rates?base=MYR${forceRefresh ? '&refresh=1' : ''}',
      );
      final rawRates = res['rates'];
      if (rawRates is Map && rawRates.isNotEmpty) {
        final merged = Map<String, double>.from(fallbackRates);
        rawRates.forEach((k, v) {
          final parsed = (v as num?)?.toDouble() ?? double.tryParse(v.toString());
          if (parsed != null && parsed > 0) {
            merged[k.toString().toUpperCase()] = parsed;
          }
        });
        merged['MYR'] = 1.0;
        _ratesFromMyr = merged;
        final rawSupported = res['supported_currencies'];
        final codes = rawSupported is List && rawSupported.isNotEmpty
            ? rawSupported.map((e) => e.toString()).toList()
            : merged.keys.toList();
        _currencies = _sortGlobalCurrencies(codes);
        _source = (res['source'] ?? 'live_fx').toString();
        _fetchedAt = DateTime.now();
      }
    } catch (_) {
      // keep fallback rates
    } finally {
      _loading = false;
      _refreshing = false;
      notifyListeners();
    }
  }

  void seedRates(Map<String, double> rates, {String source = 'cached'}) {
    _ratesFromMyr = Map<String, double>.from(rates)..['MYR'] = 1.0;
    _currencies = _sortGlobalCurrencies(_ratesFromMyr.keys.toList());
    _source = source;
    _fetchedAt = DateTime.now();
    notifyListeners();
  }

  double getRate(String from, String to) {
    final src = from.trim().toUpperCase();
    final dst = to.trim().toUpperCase();
    if (src == dst) return 1.0;
    final srcPerMyr = _ratesFromMyr[src] ?? 0;
    final dstPerMyr = _ratesFromMyr[dst] ?? 0;
    if (srcPerMyr <= 0 || dstPerMyr <= 0) return 1.0;
    return double.parse((dstPerMyr / srcPerMyr).toStringAsFixed(6));
  }

  double convertFromMyr(double myrAmount, String targetCurrency) {
    final code = targetCurrency.trim().toUpperCase();
    if (code == 'MYR') return myrAmount;
    final rate = _ratesFromMyr[code] ?? 0;
    if (rate <= 0) return myrAmount;
    return double.parse((myrAmount * rate).toStringAsFixed(2));
  }
}
