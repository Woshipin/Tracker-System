import 'package:flutter/material.dart';

/// Exact design color tokens mirrored from frontend/src/app/globals.css
/// (Light Metallic Silver & Obsidian Platinum Dark Mode).
class AppPalette {
  final bool isDark;

  const AppPalette({required this.isDark});

  // Canvas background gradient
  Color get canvasTop => isDark ? const Color(0xFF070B14) : const Color(0xFFFFFFFF);
  Color get canvasMid => isDark ? const Color(0xFF0B1120) : const Color(0xFFF8FAFC);
  Color get canvasBottom => isDark ? const Color(0xFF0F172A) : const Color(0xFFF1F4F8);

  LinearGradient get canvasGradient => LinearGradient(
        begin: Alignment.topCenter,
        end: Alignment.bottomCenter,
        stops: const [0.0, 0.52, 1.0],
        colors: [canvasTop, canvasMid, canvasBottom],
      );

  // Surfaces & cards
  Color get surface => isDark ? const Color(0xFF111827) : const Color(0xFFFFFFFF);
  Color get surfaceCardTop => isDark ? const Color(0xFF131C2E) : const Color(0xFFFFFFFF);
  Color get surfaceCardBottom => isDark ? const Color(0xFF101827) : const Color(0xFFFFFFFF);
  Color get surfaceSubtle => isDark ? const Color(0xFF0D1526) : const Color(0xFFF8FAFC);
  Color get surfaceElevated => isDark ? const Color(0xFF162033) : const Color(0xFFF1F5F9);
  Color get surfaceHover => isDark ? const Color(0xFF1E293B) : const Color(0xFFF1F5F9);
  Color get inputBg => isDark ? const Color(0xFF0B1324) : const Color(0xFFFFFFFF);

  // Borders
  Color get border => isDark ? const Color(0xFF243045) : const Color(0xFFE4E7EC);
  Color get borderSubtle => isDark ? const Color(0xFF1E293B) : const Color(0xFFF1F5F9);
  Color get borderStrong => isDark ? const Color(0xFF334155) : const Color(0xFFCBD5E1);
  Color get inputBorder => isDark ? const Color(0xFF334155) : const Color(0xFFD5DAE2);

  // Ink / Typography
  Color get ink => isDark ? const Color(0xFFF8FAFC) : const Color(0xFF0F172A);
  Color get inkSecondary => isDark ? const Color(0xFFCBD5E1) : const Color(0xFF475569);
  Color get inkMuted => isDark ? const Color(0xFF94A3B8) : const Color(0xFF64748B);

  // Primary button
  LinearGradient get primaryButtonGradient => isDark
      ? const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          stops: [0.0, 0.58, 1.0],
          colors: [Color(0xFFF8FAFC), Color(0xFFE2E8F0), Color(0xFFCBD5E1)],
        )
      : const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          stops: [0.0, 0.55, 1.0],
          colors: [Color(0xFF111827), Color(0xFF27272A), Color(0xFF3F3F46)],
        );

  Color get primaryButtonText => isDark ? const Color(0xFF0F172A) : const Color(0xFFFFFFFF);
  Color get primaryButtonBorder => isDark ? const Color(0xFFE2E8F0) : const Color(0xFF1F2937);

  // Secondary button
  LinearGradient get secondaryButtonGradient => isDark
      ? const LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [Color(0xFF1E293B), Color(0xFF162033)],
        )
      : const LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [Color(0xFFFFFFFF), Color(0xFFF3F4F6)],
        );

  Color get secondaryButtonText => isDark ? const Color(0xFFF1F5F9) : const Color(0xFF111827);
  Color get secondaryButtonBorder => isDark ? const Color(0xFF334155) : const Color(0xFFD1D5DB);

  // Semantic colors
  Color get emerald => isDark ? const Color(0xFF34D399) : const Color(0xFF059669);
  Color get emeraldSolid => const Color(0xFF10B981);
  Color get emeraldBg => isDark ? const Color(0x4D065F46) : const Color(0xFFECFDF5);
  Color get emeraldBorder => isDark ? const Color(0x7334D399) : const Color(0xFFA7F3D0);

  Color get red => isDark ? const Color(0xFFF87171) : const Color(0xFFDC2626);
  Color get redSolid => const Color(0xFFEF4444);
  Color get redBg => isDark ? const Color(0x477F1D1D) : const Color(0xFFFEF2F2);
  Color get redBorder => isDark ? const Color(0x8CF87171) : const Color(0xFFFECACA);

  Color get amber => isDark ? const Color(0xFFFBBF24) : const Color(0xFFD97706);
  Color get amberSolid => const Color(0xFFF59E0B);
  Color get amberBg => isDark ? const Color(0x4792400E) : const Color(0xFFFFFBEB);
  Color get amberBorder => isDark ? const Color(0x73FBBF24) : const Color(0xFFFDE68A);

  Color get indigo => isDark ? const Color(0xFF818CF8) : const Color(0xFF4F46E5);
  Color get indigoSolid => const Color(0xFF4F46E5);
  Color get indigoBg => isDark ? const Color(0x331E1B4B) : const Color(0xFFEEF2FF);
  Color get indigoBorder => isDark ? const Color(0x664F46E5) : const Color(0xFFC7D2FE);

  Color get sky => isDark ? const Color(0xFF38BDF8) : const Color(0xFF0284C7);
  Color get skyBg => isDark ? const Color(0x33082F49) : const Color(0xFFF0F9FF);
  Color get skyBorder => isDark ? const Color(0x80075985) : const Color(0xFFBAE6FD);

  Color get chartGrid => isDark ? const Color(0xFF1E293B) : const Color(0xFFEEF2F6);
  Color get chartTick => isDark ? const Color(0xFF94A3B8) : const Color(0xFF64748B);
  Color get expenseChartColor => isDark ? const Color(0xFFFB7185) : const Color(0xFFE11D48);

  List<Color> get pieColors => isDark
      ? const [
          Color(0xFFF8FAFC),
          Color(0xFF38BDF8),
          Color(0xFF2DD4BF),
          Color(0xFFA78BFA),
          Color(0xFF94A3B8),
          Color(0xFF60A5FA),
          Color(0xFFCBD5E1),
        ]
      : const [
          Color(0xFF0F172A),
          Color(0xFF334155),
          Color(0xFF64748B),
          Color(0xFF0F766E),
          Color(0xFF475569),
          Color(0xFF94A3B8),
          Color(0xFFCBD5E1),
        ];

  BoxDecoration cardDecoration({Color? borderColor, double borderWidth = 1}) {
    return BoxDecoration(
      gradient: isDark
          ? LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [surfaceCardTop, surfaceCardBottom],
            )
          : null,
      color: isDark ? null : surface,
      borderRadius: BorderRadius.circular(14),
      border: Border.all(color: borderColor ?? border, width: borderWidth),
      boxShadow: isDark
          ? const [
              BoxShadow(
                color: Color(0xA6000000),
                blurRadius: 20,
                offset: Offset(0, 8),
                spreadRadius: -8,
              ),
            ]
          : const [
              BoxShadow(
                color: Color(0x140F172A),
                blurRadius: 10,
                offset: Offset(0, 2),
                spreadRadius: -3,
              ),
            ],
    );
  }
}

extension PaletteContext on BuildContext {
  AppPalette get palette => AppPalette(isDark: Theme.of(this).brightness == Brightness.dark);
  bool get isDarkMode => Theme.of(this).brightness == Brightness.dark;
}
