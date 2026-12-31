import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'app_colors.dart';

/// Typography & ThemeData builder replicating Inter + Plus Jakarta Sans + JetBrains Mono
/// from frontend/src/app/layout.tsx & globals.css.
class AppTheme {
  static TextStyle display({
    required Color color,
    double size = 16,
    FontWeight weight = FontWeight.w700,
    double? height,
  }) {
    return GoogleFonts.plusJakartaSans(
      color: color,
      fontSize: size,
      fontWeight: weight,
      letterSpacing: -0.02 * size,
      height: height,
    );
  }

  static TextStyle body({
    required Color color,
    double size = 13,
    FontWeight weight = FontWeight.w400,
    double? height,
  }) {
    return GoogleFonts.inter(
      color: color,
      fontSize: size,
      fontWeight: weight,
      height: height,
    );
  }

  static TextStyle mono({
    required Color color,
    double size = 12,
    FontWeight weight = FontWeight.w600,
  }) {
    return GoogleFonts.jetBrainsMono(
      color: color,
      fontSize: size,
      fontWeight: weight,
      fontFeatures: const [FontFeature.tabularFigures()],
    );
  }

  static ThemeData build(Brightness brightness) {
    final isDark = brightness == Brightness.dark;
    final p = AppPalette(isDark: isDark);

    final baseTextTheme = GoogleFonts.interTextTheme(
      isDark ? ThemeData.dark().textTheme : ThemeData.light().textTheme,
    ).apply(
      bodyColor: p.ink,
      displayColor: p.ink,
    );

    return ThemeData(
      useMaterial3: true,
      brightness: brightness,
      scaffoldBackgroundColor: p.canvasMid,
      colorScheme: ColorScheme(
        brightness: brightness,
        primary: isDark ? const Color(0xFFF8FAFC) : const Color(0xFF111827),
        onPrimary: isDark ? const Color(0xFF0F172A) : const Color(0xFFFFFFFF),
        secondary: p.indigo,
        onSecondary: Colors.white,
        error: p.redSolid,
        onError: Colors.white,
        surface: p.surface,
        onSurface: p.ink,
      ),
      textTheme: baseTextTheme.copyWith(
        headlineLarge: display(color: p.ink, size: 26, weight: FontWeight.w800),
        headlineMedium: display(color: p.ink, size: 20, weight: FontWeight.w800),
        headlineSmall: display(color: p.ink, size: 17, weight: FontWeight.w700),
        titleLarge: display(color: p.ink, size: 16, weight: FontWeight.w700),
        titleMedium: display(color: p.ink, size: 14, weight: FontWeight.w700),
        bodyLarge: body(color: p.ink, size: 14),
        bodyMedium: body(color: p.inkSecondary, size: 13),
        bodySmall: body(color: p.inkMuted, size: 12),
      ),
      dividerColor: p.border,
      cardColor: p.surface,
      appBarTheme: AppBarTheme(
        backgroundColor: p.surface,
        foregroundColor: p.ink,
        elevation: 0,
        scrolledUnderElevation: 0,
        surfaceTintColor: Colors.transparent,
        titleTextStyle: display(color: p.ink, size: 16, weight: FontWeight.w700),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: p.inputBg,
        isDense: true,
        contentPadding: const EdgeInsets.symmetric(horizontal: 13, vertical: 11),
        hintStyle: body(color: p.inkMuted, size: 13),
        labelStyle: body(color: p.inkSecondary, size: 12, weight: FontWeight.w600),
        errorStyle: body(color: p.red, size: 11.5, weight: FontWeight.w500),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(10),
          borderSide: BorderSide(color: p.inputBorder),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(10),
          borderSide: BorderSide(color: p.inputBorder),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(10),
          borderSide: BorderSide(
            color: isDark ? const Color(0xFF94A3B8) : const Color(0xFF334155),
            width: 1.5,
          ),
        ),
        errorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(10),
          borderSide: BorderSide(color: p.redSolid, width: 1.2),
        ),
        focusedErrorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(10),
          borderSide: BorderSide(color: p.redSolid, width: 1.5),
        ),
      ),
      checkboxTheme: CheckboxThemeData(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
        side: BorderSide(color: p.borderStrong, width: 1.5),
        fillColor: WidgetStateProperty.resolveWith((states) {
          if (states.contains(WidgetState.selected)) {
            return isDark ? const Color(0xFF38BDF8) : const Color(0xFF111827);
          }
          return Colors.transparent;
        }),
        checkColor: WidgetStateProperty.all(isDark ? const Color(0xFF0F172A) : Colors.white),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: p.surface,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: BorderSide(color: p.border),
        ),
      ),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: p.surface,
        surfaceTintColor: Colors.transparent,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
        ),
      ),
      popupMenuTheme: PopupMenuThemeData(
        color: p.surface,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(12),
          side: BorderSide(color: p.borderStrong),
        ),
      ),
    );
  }
}
