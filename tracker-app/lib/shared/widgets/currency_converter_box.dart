import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import '../../core/providers/fx_provider.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';
import 'ledger_ui.dart';

class CurrencyConversionValue {
  final bool enabled;
  final String targetCurrency;
  final double rate;
  final double convertedAmount;

  const CurrencyConversionValue({
    required this.enabled,
    required this.targetCurrency,
    required this.rate,
    required this.convertedAmount,
  });
}

/// Auto-converting Global Live FX converter replicating CurrencyConverterBox.tsx.
/// No Apply button: toggling Convert ON immediately calculates and propagates converted values.
class CurrencyConverterBox extends StatefulWidget {
  final String sourceCurrency;
  final double amount;
  final bool enabled;
  final String targetCurrency;
  final String defaultTargetCurrency;
  final ValueChanged<CurrencyConversionValue> onChanged;

  const CurrencyConverterBox({
    super.key,
    required this.sourceCurrency,
    required this.amount,
    required this.enabled,
    required this.targetCurrency,
    this.defaultTargetCurrency = 'MYR',
    required this.onChanged,
  });

  @override
  State<CurrencyConverterBox> createState() => _CurrencyConverterBoxState();
}

class _CurrencyConverterBoxState extends State<CurrencyConverterBox> {
  String _lastEmittedKey = '';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) context.read<FxProvider>().ensureLoaded();
    });
  }

  String _resolveTarget(String cleanSrc) {
    final t = widget.targetCurrency.trim().toUpperCase();
    if (t.isNotEmpty && t != cleanSrc) return t;
    final def = widget.defaultTargetCurrency.trim().toUpperCase();
    if (def.isNotEmpty && def != cleanSrc) return def;
    return cleanSrc == 'MYR' ? 'USD' : 'MYR';
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final fx = context.watch<FxProvider>();
    final cleanSrc = widget.sourceCurrency.trim().isEmpty
        ? 'MYR'
        : widget.sourceCurrency.trim().toUpperCase();
    final resolvedTarget = _resolveTarget(cleanSrc);
    final liveRate = fx.getRate(cleanSrc, resolvedTarget);
    final safeAmount = widget.amount.isFinite && widget.amount > 0 ? widget.amount : 0.0;
    final convertedTotal = double.parse((safeAmount * liveRate).toStringAsFixed(2));

    if (widget.enabled) {
      final emitKey = '$cleanSrc|$resolvedTarget|$liveRate|$convertedTotal';
      if (emitKey != _lastEmittedKey) {
        _lastEmittedKey = emitKey;
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted && widget.enabled) {
            widget.onChanged(CurrencyConversionValue(
              enabled: true,
              targetCurrency: resolvedTarget,
              rate: liveRate,
              convertedAmount: convertedTotal,
            ));
          }
        });
      }
    } else {
      _lastEmittedKey = '';
    }

    final targetOptions = fx.currencies.where((c) => c != cleanSrc).toList();
    if (!targetOptions.contains(resolvedTarget)) {
      targetOptions.insert(0, resolvedTarget);
    }

    return Container(
      padding: const EdgeInsets.all(13),
      decoration: BoxDecoration(
        color: p.skyBg,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: p.skyBorder),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(LucideIcons.globe, size: 16, color: p.sky),
              const SizedBox(width: 8),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Convert Total Price To Another Currency (Optional)',
                      style: AppTheme.body(color: p.ink, size: 12, weight: FontWeight.w700),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      widget.enabled
                          ? 'Auto-calculating converted Total Price in real time. Both original & converted prices will be saved.'
                          : 'Keeping original currency ($cleanSrc). Turn on Convert to also record converted Total Price.',
                      style: AppTheme.body(color: p.inkMuted, size: 11),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Column(
                children: [
                  Switch.adaptive(
                    value: widget.enabled,
                    activeTrackColor: p.sky,
                    onChanged: (next) {
                      if (next) {
                        widget.onChanged(CurrencyConversionValue(
                          enabled: true,
                          targetCurrency: resolvedTarget,
                          rate: liveRate,
                          convertedAmount: convertedTotal,
                        ));
                      } else {
                        widget.onChanged(const CurrencyConversionValue(
                          enabled: false,
                          targetCurrency: '',
                          rate: 0,
                          convertedAmount: 0,
                        ));
                      }
                    },
                  ),
                  Text(
                    widget.enabled ? 'Convert ON' : 'Keep Original',
                    style: AppTheme.body(color: p.inkSecondary, size: 10, weight: FontWeight.w600),
                  ),
                ],
              ),
            ],
          ),
          if (widget.enabled) ...[
            const SizedBox(height: 10),
            Divider(height: 1, color: p.skyBorder),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      LedgerFieldLabel('Original Total ($cleanSrc)'),
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
                        decoration: BoxDecoration(
                          color: p.surface,
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: p.border),
                        ),
                        child: Text(
                          '$cleanSrc ${safeAmount.toStringAsFixed(2)}',
                          style: AppTheme.mono(color: p.ink, size: 12),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const LedgerFieldLabel('Convert To'),
                      LedgerDropdown<String>(
                        value: resolvedTarget,
                        items: targetOptions
                            .map((c) => DropdownMenuItem<String>(value: c, child: Text(c)))
                            .toList(),
                        onChanged: (nextDst) {
                          if (nextDst == null) return;
                          final nextRate = fx.getRate(cleanSrc, nextDst);
                          widget.onChanged(CurrencyConversionValue(
                            enabled: true,
                            targetCurrency: nextDst,
                            rate: nextRate,
                            convertedAmount:
                                double.parse((safeAmount * nextRate).toStringAsFixed(2)),
                          ));
                        },
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 9),
              decoration: BoxDecoration(
                color: p.surface,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: p.skyBorder),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    'Converted Total ($resolvedTarget)',
                    style: AppTheme.body(color: p.sky, size: 11.5, weight: FontWeight.w700),
                  ),
                  Text(
                    '$resolvedTarget ${convertedTotal.toStringAsFixed(2)}',
                    style: AppTheme.mono(color: p.sky, size: 13.5, weight: FontWeight.w800),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 8),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Flexible(
                  child: Text(
                    'Live Rate: 1 $cleanSrc = $liveRate $resolvedTarget',
                    style: AppTheme.mono(color: p.inkSecondary, size: 11),
                  ),
                ),
                TextButton.icon(
                  onPressed: fx.refreshing ? null : () => fx.ensureLoaded(forceRefresh: true),
                  icon: Icon(LucideIcons.refreshCw, size: 12, color: p.sky),
                  label: Text(
                    fx.refreshing ? 'Refreshing...' : 'Refresh Rate',
                    style: AppTheme.body(color: p.sky, size: 11, weight: FontWeight.w600),
                  ),
                  style: TextButton.styleFrom(
                    visualDensity: VisualDensity.compact,
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}
