import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import '../../core/providers/language_provider.dart';
import '../../core/providers/theme_provider.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';

/// Compact EN/中文/BM + Light/Dark toggle mirroring PreferenceControls.tsx.
class PreferenceControls extends StatelessWidget {
  final bool compact;

  const PreferenceControls({super.key, this.compact = false});

  static const _options = [
    (code: AppLanguage.en, label: 'EN'),
    (code: AppLanguage.zh, label: '中文'),
    (code: AppLanguage.ms, label: 'BM'),
  ];

  @override
  Widget build(BuildContext context) {
    final langProv = context.watch<LanguageProvider>();
    final themeProv = context.watch<ThemeProvider>();
    final p = context.palette;

    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          padding: const EdgeInsets.all(2),
          decoration: BoxDecoration(
            color: p.isDark ? const Color(0xFF162033) : const Color(0xFFF8FAFC),
            borderRadius: BorderRadius.circular(11),
            border: Border.all(color: p.inputBorder),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (!compact) ...[
                Padding(
                  padding: const EdgeInsets.only(left: 6, right: 4),
                  child: Icon(LucideIcons.globe, size: 13, color: p.inkMuted),
                ),
              ],
              ..._options.map((opt) {
                final active = langProv.lang == opt.code;
                return GestureDetector(
                  onTap: () => langProv.setLang(opt.code),
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 140),
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4.5),
                    decoration: BoxDecoration(
                      color: active
                          ? (p.isDark ? const Color(0xFFF8FAFC) : const Color(0xFF111827))
                          : Colors.transparent,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      opt.label,
                      style: AppTheme.body(
                        color: active
                            ? (p.isDark ? const Color(0xFF0F172A) : Colors.white)
                            : p.inkSecondary,
                        size: 11,
                        weight: FontWeight.w600,
                      ),
                    ),
                  ),
                );
              }),
            ],
          ),
        ),
        const SizedBox(width: 6),
        InkWell(
          borderRadius: BorderRadius.circular(11),
          onTap: () => themeProv.toggleTheme(),
          child: Container(
            padding: const EdgeInsets.all(7.5),
            decoration: BoxDecoration(
              color: p.isDark ? const Color(0xFF162033) : Colors.white,
              borderRadius: BorderRadius.circular(11),
              border: Border.all(color: p.inputBorder),
            ),
            child: Icon(
              themeProv.isDark ? LucideIcons.sun : LucideIcons.moon,
              size: 15,
              color: themeProv.isDark ? const Color(0xFFFBBF24) : const Color(0xFF334155),
            ),
          ),
        ),
      ],
    );
  }
}
