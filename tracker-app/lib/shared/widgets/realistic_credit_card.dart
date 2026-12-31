import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/card_validation.dart';

enum CardSurfaceVariant { obsidian, platinum, graphite }

/// Metallic realistic credit card widget replicating RealisticCreditCard.tsx.
class RealisticCreditCard extends StatelessWidget {
  final String cardNumber;
  final String cardholderName;
  final String expiryDate;
  final String? brand;
  final String cvv;
  final bool showBack;
  final CardSurfaceVariant variant;
  final bool compact;

  const RealisticCreditCard({
    super.key,
    this.cardNumber = '',
    this.cardholderName = 'CARDHOLDER NAME',
    this.expiryDate = 'MM/YY',
    this.brand,
    this.cvv = '',
    this.showBack = false,
    this.variant = CardSurfaceVariant.obsidian,
    this.compact = false,
  });

  String _formatCardDisplay(String raw) {
    if (raw.trim().isEmpty) return '••••  ••••  ••••  ••••';
    if (raw.contains('•')) return raw;
    final digits = raw.replaceAll(RegExp(r'\D'), '');
    final clipped = digits.length > 16 ? digits.substring(0, 16) : digits;
    final padded = clipped.padRight(16, '•');
    final buf = StringBuffer();
    for (int i = 0; i < padded.length; i++) {
      if (i > 0 && i % 4 == 0) buf.write('  ');
      buf.write(padded[i]);
    }
    return buf.toString();
  }

  @override
  Widget build(BuildContext context) {
    final resolvedBrand =
        (brand != null && brand!.isNotEmpty) ? brand! : CardValidation.detectCardBrand(cardNumber);
    final isLight = variant == CardSurfaceVariant.platinum;
    final fg = isLight ? const Color(0xFF0F172A) : const Color(0xFFF8FAFC);

    final gradient = switch (variant) {
      CardSurfaceVariant.obsidian => const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [Color(0xFF0F172A), Color(0xFF1E293B), Color(0xFF334155), Color(0xFF0F172A)],
        ),
      CardSurfaceVariant.platinum => const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [Color(0xFFF8FAFC), Color(0xFFE2E8F0), Color(0xFFCBD5E1), Color(0xFFF1F5F9)],
        ),
      CardSurfaceVariant.graphite => const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [Color(0xFF18181B), Color(0xFF27272A), Color(0xFF3F3F46), Color(0xFF18181B)],
        ),
    };

    return Container(
      constraints: BoxConstraints(minHeight: compact ? 168 : 196),
      decoration: BoxDecoration(
        gradient: gradient,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: isLight
              ? const Color(0x5994A3B8)
              : Colors.white.withValues(alpha: 0.14),
        ),
        boxShadow: [
          BoxShadow(
            color: isLight ? const Color(0x40475569) : const Color(0x730F172A),
            blurRadius: 24,
            offset: const Offset(0, 12),
            spreadRadius: -6,
          ),
        ],
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(15),
        child: Stack(
          children: [
            Positioned(
              top: -60,
              right: -60,
              child: Container(
                width: 170,
                height: 170,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  gradient: RadialGradient(
                    colors: [
                      Colors.white.withValues(alpha: isLight ? 0.5 : 0.2),
                      Colors.transparent,
                    ],
                  ),
                ),
              ),
            ),
            Padding(
              padding: EdgeInsets.all(compact ? 16 : 20),
              child: showBack
                  ? Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Container(
                          height: 36,
                          color: const Color(0xFF09090B),
                          margin: const EdgeInsets.only(top: 4),
                        ),
                        const SizedBox(height: 16),
                        Text(
                          'AUTHORIZED SIGNATURE · SECURITY CODE',
                          style: AppTheme.body(
                            color: fg.withValues(alpha: 0.7),
                            size: 9.5,
                            weight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: 6),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                          decoration: BoxDecoration(
                            color: Colors.white.withValues(alpha: 0.92),
                            borderRadius: BorderRadius.circular(6),
                          ),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                'Tracker System App Verified',
                                style: AppTheme.body(
                                  color: const Color(0x990F172A),
                                  size: 11,
                                ),
                              ),
                              Text(
                                cvv.isEmpty ? '•••' : cvv.substring(0, cvv.length.clamp(0, 4)),
                                style: AppTheme.mono(
                                  color: const Color(0xFF0F172A),
                                  size: 13.5,
                                  weight: FontWeight.w700,
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 12),
                        Text(
                          'Encrypted Vault · Raw Card Number & CVV Are Never Stored On Server',
                          style: AppTheme.body(color: fg.withValues(alpha: 0.62), size: 9.5),
                        ),
                      ],
                    )
                  : Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Row(
                              children: [
                                Container(
                                  width: 38,
                                  height: 26,
                                  decoration: BoxDecoration(
                                    borderRadius: BorderRadius.circular(6),
                                    gradient: const LinearGradient(
                                      colors: [
                                        Color(0xFFFDE68A),
                                        Color(0xFFD4AF37),
                                        Color(0xFFB48A25),
                                      ],
                                    ),
                                    border: Border.all(
                                      color: const Color(0xB3B48A25),
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 10),
                                Transform.rotate(
                                  angle: 1.5708,
                                  child: Icon(
                                    LucideIcons.wifi,
                                    size: 16,
                                    color: fg.withValues(alpha: 0.72),
                                  ),
                                ),
                              ],
                            ),
                            if (resolvedBrand == 'Mastercard')
                              SizedBox(
                                width: 38,
                                height: 22,
                                child: Stack(
                                  children: [
                                    Positioned(
                                      left: 0,
                                      child: Container(
                                        width: 22,
                                        height: 22,
                                        decoration: const BoxDecoration(
                                          color: Color(0xE6EB001B),
                                          shape: BoxShape.circle,
                                        ),
                                      ),
                                    ),
                                    Positioned(
                                      left: 14,
                                      child: Container(
                                        width: 22,
                                        height: 22,
                                        decoration: const BoxDecoration(
                                          color: Color(0xE6F79E1B),
                                          shape: BoxShape.circle,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              )
                            else
                              Text(
                                resolvedBrand.toUpperCase(),
                                style: AppTheme.display(
                                  color: fg,
                                  size: 14.5,
                                  weight: FontWeight.w800,
                                ).copyWith(fontStyle: FontStyle.italic),
                              ),
                          ],
                        ),
                        const SizedBox(height: 22),
                        Text(
                          _formatCardDisplay(cardNumber),
                          style: AppTheme.mono(
                            color: fg,
                            size: compact ? 14.5 : 17,
                            weight: FontWeight.w600,
                          ).copyWith(letterSpacing: 1.6),
                        ),
                        const SizedBox(height: 22),
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'CARD HOLDER',
                                    style: AppTheme.body(
                                      color: fg.withValues(alpha: 0.6),
                                      size: 9.5,
                                      weight: FontWeight.w600,
                                    ),
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    cardholderName.trim().isEmpty
                                        ? 'CARDHOLDER NAME'
                                        : cardholderName.trim().toUpperCase(),
                                    style: AppTheme.body(
                                      color: fg,
                                      size: 12.5,
                                      weight: FontWeight.w700,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: 12),
                            Column(
                              crossAxisAlignment: CrossAxisAlignment.end,
                              children: [
                                Text(
                                  'VALID THRU',
                                  style: AppTheme.body(
                                    color: fg.withValues(alpha: 0.6),
                                    size: 9.5,
                                    weight: FontWeight.w600,
                                  ),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  expiryDate.trim().isEmpty ? 'MM/YY' : expiryDate.trim(),
                                  style: AppTheme.mono(color: fg, size: 12.5),
                                ),
                              ],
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
