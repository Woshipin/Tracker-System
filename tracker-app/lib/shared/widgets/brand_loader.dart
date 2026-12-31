import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../core/providers/language_provider.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';

/// 3D metallic floating BrandLoader mirroring frontend/src/components/BrandLoader.tsx:
/// - Outer rotating orbital ring with luminous platinum dot (`loader-orbit`)
/// - 3D perspective-tilted floating metallic monolith tile (`loader-tile-3d`) with TS graphite core
/// - Synchronized pulsing ground contact shadow (`loader-shadow`)
/// - Sweeping metallic gradient shimmer progress bar (`btn-loading-bar`)
class BrandLoader extends StatefulWidget {
  final String label;
  final bool compact;

  const BrandLoader({
    super.key,
    this.label = 'Preparing Workspace...',
    this.compact = false,
  });

  @override
  State<BrandLoader> createState() => _BrandLoaderState();
}

class _BrandLoaderState extends State<BrandLoader> with TickerProviderStateMixin {
  late final AnimationController _floatCtrl;
  late final AnimationController _orbitCtrl;
  late final AnimationController _sweepCtrl;

  @override
  void initState() {
    super.initState();
    _floatCtrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 2400),
    )..repeat(reverse: true);
    _orbitCtrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 3600),
    )..repeat();
    _sweepCtrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1400),
    )..repeat();
  }

  @override
  void dispose() {
    _floatCtrl.dispose();
    _orbitCtrl.dispose();
    _sweepCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = context.watch<LanguageProvider>().t;

    final content = Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          SizedBox(
            width: 108,
            height: 112,
            child: Stack(
              alignment: Alignment.center,
              children: [
                // 1. Ground contact shadow synced with 3D float height
                Positioned(
                  bottom: 2,
                  child: AnimatedBuilder(
                    animation: _floatCtrl,
                    builder: (_, _) {
                      final eased = Curves.easeInOut.transform(_floatCtrl.value);
                      final scale = 1.0 - (0.28 * eased);
                      final opacity = 0.28 - (0.12 * eased);
                      return Transform.scale(
                        scaleX: scale,
                        scaleY: scale,
                        child: Container(
                          width: 54,
                          height: 11,
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(999),
                            gradient: RadialGradient(
                              colors: [
                                (p.isDark ? Colors.black : const Color(0xFF0F172A))
                                    .withValues(alpha: opacity),
                                Colors.transparent,
                              ],
                            ),
                          ),
                        ),
                      );
                    },
                  ),
                ),

                // 2. Outer rotating orbit ring + luminous orbital dot
                AnimatedBuilder(
                  animation: _orbitCtrl,
                  builder: (_, _) {
                    final angle = _orbitCtrl.value * 2 * math.pi;
                    return Transform.rotate(
                      angle: angle,
                      child: SizedBox(
                        width: 96,
                        height: 96,
                        child: Stack(
                          alignment: Alignment.center,
                          children: [
                            Container(
                              width: 94,
                              height: 94,
                              decoration: BoxDecoration(
                                shape: BoxShape.circle,
                                border: Border.all(
                                  color: p.borderStrong.withValues(alpha: p.isDark ? 0.55 : 0.75),
                                  width: 1.3,
                                ),
                              ),
                            ),
                            Positioned(
                              top: 0,
                              child: Container(
                                width: 7,
                                height: 7,
                                decoration: BoxDecoration(
                                  shape: BoxShape.circle,
                                  color: p.isDark ? const Color(0xFFE2E8F0) : const Color(0xFF0F172A),
                                  boxShadow: [
                                    BoxShadow(
                                      color: (p.isDark ? Colors.white : const Color(0xFF0F172A))
                                          .withValues(alpha: 0.45),
                                      blurRadius: 6,
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                ),

                // 3. 3D floating & subtly tilting metallic monolith tile
                AnimatedBuilder(
                  animation: _floatCtrl,
                  builder: (_, child) {
                    final eased = Curves.easeInOut.transform(_floatCtrl.value);
                    final dy = -9.0 * eased;
                    final tiltX = 0.14 * (0.5 - eased);
                    final tiltY = 0.18 * math.sin(_floatCtrl.value * math.pi);
                    final matrix = Matrix4.identity()
                      ..setEntry(3, 2, 0.0016)
                      ..rotateX(tiltX)
                      ..rotateY(tiltY);
                    return Transform.translate(
                      offset: Offset(0, dy - 2),
                      child: Transform(
                        alignment: Alignment.center,
                        transform: matrix,
                        child: child,
                      ),
                    );
                  },
                  child: Container(
                    width: 64,
                    height: 64,
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(17),
                      gradient: const LinearGradient(
                        begin: Alignment.topLeft,
                        end: Alignment.bottomRight,
                        colors: [Color(0xFFFFFFFF), Color(0xFFF1F5F9), Color(0xFFCBD5E1)],
                      ),
                      border: Border.all(
                        color: const Color(0xFF94A3B8).withValues(alpha: 0.5),
                        width: 1,
                      ),
                      boxShadow: const [
                        BoxShadow(
                          color: Color(0x3D0F172A),
                          blurRadius: 24,
                          offset: Offset(0, 12),
                        ),
                      ],
                    ),
                    child: Center(
                      child: Container(
                        width: 44,
                        height: 44,
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(12),
                          gradient: const LinearGradient(
                            begin: Alignment.topLeft,
                            end: Alignment.bottomRight,
                            colors: [Color(0xFF0F172A), Color(0xFF27272A), Color(0xFF52525B)],
                          ),
                          boxShadow: const [
                            BoxShadow(
                              color: Color(0x450F172A),
                              blurRadius: 8,
                              offset: Offset(0, 4),
                            ),
                          ],
                        ),
                        alignment: Alignment.center,
                        child: Text(
                          'TS',
                          style: AppTheme.display(
                            color: Colors.white,
                            size: 15,
                            weight: FontWeight.w800,
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          Text(
            t('Tracker System App'),
            style: AppTheme.display(color: p.ink, size: 14.5, weight: FontWeight.w700),
          ),
          const SizedBox(height: 10),

          // 4. Sweeping metallic shimmer progress bar (matching Web btn-loading-bar)
          SizedBox(
            width: 164,
            height: 4,
            child: ClipRRect(
              borderRadius: BorderRadius.circular(999),
              child: Container(
                color: p.isDark ? const Color(0xFF1E293B) : const Color(0xFFE2E8F0),
                child: AnimatedBuilder(
                  animation: _sweepCtrl,
                  builder: (_, _) {
                    final offsetX = -1.0 + (_sweepCtrl.value * 2.4);
                    return FractionalTranslation(
                      translation: Offset(offsetX, 0),
                      child: FractionallySizedBox(
                        widthFactor: 0.55,
                        alignment: Alignment.centerLeft,
                        child: Container(
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(999),
                            gradient: LinearGradient(
                              colors: p.isDark
                                  ? [
                                      Colors.transparent,
                                      const Color(0xFFF8FAFC),
                                      const Color(0xFF94A3B8),
                                      Colors.transparent,
                                    ]
                                  : [
                                      Colors.transparent,
                                      const Color(0xFF0F172A),
                                      const Color(0xFF64748B),
                                      Colors.transparent,
                                    ],
                            ),
                          ),
                        ),
                      ),
                    );
                  },
                ),
              ),
            ),
          ),
          const SizedBox(height: 10),
          Text(
            t(widget.label),
            style: AppTheme.body(color: p.inkMuted, size: 11.5, weight: FontWeight.w500),
          ),
        ],
      ),
    );

    if (widget.compact) {
      return Padding(padding: const EdgeInsets.symmetric(vertical: 48), child: content);
    }

    return Container(
      decoration: BoxDecoration(gradient: p.canvasGradient),
      child: Scaffold(backgroundColor: Colors.transparent, body: content),
    );
  }
}
