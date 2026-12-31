import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/alert_provider.dart';
import '../../core/providers/auth_provider.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/ledger_ui.dart';

/// Live Exchange Rates screen mirroring frontend/src/app/exchange-rates/page.tsx:
/// - Base Currency switcher & real-time online rates refresh (`?refresh=1`)
/// - Instant Live Multi-Currency Converter
/// - Searchable table of all 155+ global currencies with direct & inverse rates
class ExchangeRatesScreen extends StatefulWidget {
  const ExchangeRatesScreen({super.key});

  @override
  State<ExchangeRatesScreen> createState() => _ExchangeRatesScreenState();
}

class _ExchangeRatesScreenState extends State<ExchangeRatesScreen> {
  String _baseCurrency = 'MYR';
  Map<String, double> _rates = {'MYR': 1.0};
  Map<String, Map<String, String>> _currencyMeta = {};
  String _source = 'online';
  String _fetchedAt = '';
  bool _loading = true;
  bool _refreshing = false;

  final _calcAmountCtrl = TextEditingController(text: '100');
  String _calcFrom = 'USD';
  String _calcTo = 'MYR';
  final _searchCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadRates(true));
  }

  @override
  void dispose() {
    _calcAmountCtrl.dispose();
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadRates(bool forceOnlineRefresh) async {
    final auth = context.read<AuthProvider>();
    if (!auth.canAccessPage('exchange_rates')) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    if (forceOnlineRefresh && mounted) setState(() => _refreshing = true);
    try {
      final results = await Future.wait([
        ApiClient.instance.get(
          '/fx/rates?base=${Uri.encodeQueryComponent(_baseCurrency)}${forceOnlineRefresh ? '&refresh=1' : ''}',
        ),
        ApiClient.instance.get('/master/currencies').catchError((_) => <String, dynamic>{'items': []}),
      ]);
      final fxRes = results[0];
      final curRes = results[1];

      final nextRates = <String, double>{};
      if (fxRes['rates'] is Map) {
        (fxRes['rates'] as Map).forEach((k, v) {
          final val = AppFormat.toDouble(v);
          if (val > 0) nextRates[k.toString().toUpperCase()] = val;
        });
      }
      final nextMeta = <String, Map<String, String>>{};
      for (final raw in (curRes['items'] as List? ?? [])) {
        final m = raw as Map;
        final code = (m['code'] ?? '').toString().toUpperCase();
        if (code.isNotEmpty) {
          nextMeta[code] = {
            'name': AppFormat.label(m['name']),
            'symbol': (m['symbol'] ?? '').toString(),
          };
        }
      }

      if (mounted) {
        setState(() {
          if (nextRates.isNotEmpty) _rates = nextRates;
          _currencyMeta = nextMeta;
          _source = fxRes['source']?.toString() ?? 'online';
          _fetchedAt = fxRes['fetched_at']?.toString() ?? '';
          if (!_rates.containsKey(_calcFrom) && _rates.isNotEmpty) _calcFrom = _rates.keys.first;
          if (!_rates.containsKey(_calcTo) && _rates.isNotEmpty) _calcTo = _baseCurrency;
        });
      }
      if (forceOnlineRefresh && mounted && !_loading) {
        context.read<AlertProvider>().showSuccess(
              'Live Exchange Rates Updated',
              'Synced real-time online rates ($_source).',
            );
      }
    } catch (err) {
      if (mounted) {
        context.read<AlertProvider>().showError('Failed To Load Live Exchange Rates', err.toString());
      }
    } finally {
      if (mounted) {
        setState(() {
          _loading = false;
          _refreshing = false;
        });
      }
    }
  }

  String _currencyName(String code) {
    final meta = _currencyMeta[code.toUpperCase()];
    if (meta != null && (meta['name'] ?? '').isNotEmpty && meta['name']!.toUpperCase() != code.toUpperCase()) {
      return meta['name']!;
    }
    return code.toUpperCase();
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final sortedEntries = _rates.entries.toList()..sort((a, b) => a.key.compareTo(b.key));
    final codes = sortedEntries.isNotEmpty
        ? sortedEntries.map((e) => e.key).toList()
        : ['MYR', 'USD', 'SGD', 'EUR', 'GBP'];

    final q = _searchCtrl.text.trim().toLowerCase();
    final filtered = q.isEmpty
        ? sortedEntries
        : sortedEntries.where((e) {
            final name = _currencyName(e.key).toLowerCase();
            return e.key.toLowerCase().contains(q) || name.contains(q);
          }).toList();

    final fromRate = _rates[_calcFrom] ?? 1.0;
    final toRate = _rates[_calcTo] ?? 1.0;
    final amt = AppFormat.toDouble(_calcAmountCtrl.text);
    final convertedVal = fromRate > 0 ? (amt / fromRate) * toRate : 0.0;

    return AppShell(
      title: 'Live Exchange Rates',
      subtitle: 'Real-Time Online Currency Exchange Rates & Instant Multi-Currency Converter',
      currentRoute: AppRoutes.exchangeRates,
      requiredPageKey: 'exchange_rates',
      child: RefreshIndicator(
        onRefresh: () => _loadRates(true),
        child: ListView(
          padding: const EdgeInsets.all(14),
          children: [
            // Top Base Currency & Refresh Card
            LedgerCard(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Icon(LucideIcons.globe, size: 16, color: p.inkMuted),
                      const SizedBox(width: 8),
                      Text(
                        'Base Currency:',
                        style: AppTheme.body(color: p.inkSecondary, size: 12.5, weight: FontWeight.w700),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: LedgerDropdown<String>(
                          value: codes.contains(_baseCurrency) ? _baseCurrency : codes.first,
                          items: codes
                              .map((c) => DropdownMenuItem(
                                    value: c,
                                    child: Text('$c — ${_currencyName(c)}', overflow: TextOverflow.ellipsis),
                                  ))
                              .toList(),
                          onChanged: (v) {
                            if (v != null && v != _baseCurrency) {
                              setState(() => _baseCurrency = v);
                              _loadRates(true);
                            }
                          },
                        ),
                      ),
                    ],
                  ),
                  if (_fetchedAt.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    Text(
                      'Source: $_source · Synced At: ${AppFormat.dateTime(_fetchedAt)}',
                      style: AppTheme.body(color: p.inkMuted, size: 11.5),
                    ),
                  ],
                  const SizedBox(height: 10),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: LedgerButton(
                      label: 'Refresh Live Online Rates',
                      icon: LucideIcons.refreshCw,
                      loading: _refreshing,
                      loadingText: 'Syncing Online...',
                      onPressed: () => _loadRates(true),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),

            // Instant Live Converter
            LedgerCard(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Icon(LucideIcons.arrowLeftRight, size: 16, color: p.ink),
                      const SizedBox(width: 8),
                      Text(
                        'Instant Live Converter',
                        style: AppTheme.display(color: p.ink, size: 14, weight: FontWeight.w700),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const LedgerFieldLabel('Amount'),
                            TextField(
                              controller: _calcAmountCtrl,
                              keyboardType: const TextInputType.numberWithOptions(decimal: true),
                              onChanged: (_) => setState(() {}),
                              style: AppTheme.mono(color: p.ink, size: 13),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const LedgerFieldLabel('Converted Result'),
                            Container(
                              width: double.infinity,
                              padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 11),
                              decoration: BoxDecoration(
                                color: p.surfaceSubtle,
                                borderRadius: BorderRadius.circular(10),
                                border: Border.all(color: p.border),
                              ),
                              child: Text(
                                '$_calcTo ${convertedVal.toStringAsFixed(4)}',
                                style: AppTheme.mono(color: p.ink, size: 13, weight: FontWeight.w800),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const LedgerFieldLabel('From'),
                            LedgerDropdown<String>(
                              value: codes.contains(_calcFrom) ? _calcFrom : codes.first,
                              items: codes
                                  .map((c) => DropdownMenuItem(
                                        value: c,
                                        child: Text('$c — ${_currencyName(c)}', overflow: TextOverflow.ellipsis),
                                      ))
                                  .toList(),
                              onChanged: (v) {
                                if (v != null) setState(() => _calcFrom = v);
                              },
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const LedgerFieldLabel('To'),
                            LedgerDropdown<String>(
                              value: codes.contains(_calcTo) ? _calcTo : codes.first,
                              items: codes
                                  .map((c) => DropdownMenuItem(
                                        value: c,
                                        child: Text('$c — ${_currencyName(c)}', overflow: TextOverflow.ellipsis),
                                      ))
                                  .toList(),
                              onChanged: (v) {
                                if (v != null) setState(() => _calcTo = v);
                              },
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),

            // Global Searchable Exchange Rates List
            LedgerCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Padding(
                    padding: const EdgeInsets.all(14),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        TextField(
                          controller: _searchCtrl,
                          onChanged: (_) => setState(() {}),
                          style: AppTheme.body(color: p.ink, size: 12.5),
                          decoration: InputDecoration(
                            hintText: 'Search any global currency (e.g. USD, Euro, Yen, GBP, Ringgit)...',
                            prefixIcon: Icon(LucideIcons.search, size: 15, color: p.inkMuted),
                          ),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          'Showing ${filtered.length} / ${sortedEntries.length} Global Currencies',
                          style: AppTheme.mono(color: p.inkMuted, size: 11.5, weight: FontWeight.w600),
                        ),
                      ],
                    ),
                  ),
                  Divider(height: 1, color: p.border),
                  if (_loading)
                    Padding(
                      padding: const EdgeInsets.all(32),
                      child: Center(
                        child: Text(
                          'Loading Real-Time Online Exchange Rates...',
                          style: AppTheme.body(color: p.inkMuted, size: 13),
                        ),
                      ),
                    )
                  else
                    ListView.separated(
                      shrinkWrap: true,
                      physics: const NeverScrollableScrollPhysics(),
                      itemCount: filtered.length,
                      separatorBuilder: (_, _) => Divider(height: 1, color: p.borderSubtle),
                      itemBuilder: (_, idx) {
                        final e = filtered[idx];
                        final code = e.key;
                        final rate = e.value;
                        final inverse = rate > 0 ? 1.0 / rate : 0.0;
                        final symbol = _currencyMeta[code]?['symbol'] ?? '';

                        return Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
                          child: Row(
                            children: [
                              SizedBox(
                                width: 32,
                                child: Text(
                                  '${idx + 1}',
                                  style: AppTheme.mono(color: p.inkMuted, size: 11),
                                ),
                              ),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      symbol.isNotEmpty ? '$code ($symbol)' : code,
                                      style: AppTheme.display(color: p.ink, size: 13, weight: FontWeight.w700),
                                    ),
                                    Text(
                                      _currencyName(code),
                                      style: AppTheme.body(color: p.inkMuted, size: 11.5),
                                    ),
                                  ],
                                ),
                              ),
                              Column(
                                crossAxisAlignment: CrossAxisAlignment.end,
                                children: [
                                  Text(
                                    '1 $_baseCurrency = ${rate.toStringAsFixed(4)}',
                                    style: AppTheme.mono(color: p.ink, size: 12, weight: FontWeight.w700),
                                  ),
                                  Text(
                                    '1 $code = ${inverse.toStringAsFixed(4)} $_baseCurrency',
                                    style: AppTheme.mono(color: p.inkMuted, size: 10.5),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        );
                      },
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
