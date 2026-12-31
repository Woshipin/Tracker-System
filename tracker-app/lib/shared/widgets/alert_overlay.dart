import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import '../../core/providers/alert_provider.dart';
import '../../core/providers/language_provider.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';

/// Top-stacked global toast overlay replicating frontend/src/components/AlertProvider.tsx.
class AlertOverlay extends StatelessWidget {
  final Widget child;

  const AlertOverlay({super.key, required this.child});

  @override
  Widget build(BuildContext context) {
    final alertProv = context.watch<AlertProvider>();
    final langProv = context.watch<LanguageProvider>();
    final isDark = context.isDarkMode;

    return Stack(
      children: [
        child,
        if (alertProv.alerts.isNotEmpty)
          Positioned(
            top: MediaQuery.of(context).padding.top + 58,
            right: 12,
            left: 12,
            child: Align(
              alignment: Alignment.topRight,
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 400),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: alertProv.alerts.map((item) {
                    final isSuccess = item.variant == AlertVariant.success;
                    final bg = isDark
                        ? (isSuccess ? const Color(0xFF0B2920) : const Color(0xFF2E1114))
                        : (isSuccess ? const Color(0xFFECFDF5) : const Color(0xFFFEF2F2));
                    final border = isDark
                        ? (isSuccess ? const Color(0xFF059669) : const Color(0xFFDC2626))
                        : (isSuccess ? const Color(0xFF34D399) : const Color(0xFFF87171));
                    final leftAccent = isDark
                        ? (isSuccess ? const Color(0xFF34D399) : const Color(0xFFF87171))
                        : (isSuccess ? const Color(0xFF10B981) : const Color(0xFFEF4444));
                    final titleColor = isDark
                        ? (isSuccess ? const Color(0xFFECFDF5) : const Color(0xFFFEF2F2))
                        : (isSuccess ? const Color(0xFF065F46) : const Color(0xFF991B1B));
                    final msgColor = isDark
                        ? (isSuccess ? const Color(0xFFA7F3D0) : const Color(0xFFFECACA))
                        : (isSuccess ? const Color(0xFF047857) : const Color(0xFFB91C1C));

                    return Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Material(
                        color: Colors.transparent,
                        child: Container(
                          decoration: BoxDecoration(
                            color: bg,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: border),
                            boxShadow: const [
                              BoxShadow(
                                color: Color(0x33000000),
                                blurRadius: 16,
                                offset: Offset(0, 6),
                              ),
                            ],
                          ),
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(11),
                            child: Container(
                              decoration: BoxDecoration(
                                border: Border(left: BorderSide(color: leftAccent, width: 4)),
                              ),
                              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
                              child: Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Container(
                                    width: 26,
                                    height: 26,
                                    decoration: BoxDecoration(
                                      color: isSuccess
                                          ? const Color(0xFF10B981)
                                          : const Color(0xFFEF4444),
                                      shape: BoxShape.circle,
                                    ),
                                    child: Icon(
                                      isSuccess ? LucideIcons.circleCheck : LucideIcons.circleAlert,
                                      size: 15,
                                      color: Colors.white,
                                    ),
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          langProv.t(item.title),
                                          style: AppTheme.body(
                                            color: titleColor,
                                            size: 13,
                                            weight: FontWeight.w700,
                                          ),
                                        ),
                                        const SizedBox(height: 2),
                                        Text(
                                          langProv.t(item.message),
                                          style: AppTheme.body(
                                            color: msgColor,
                                            size: 11.5,
                                            height: 1.35,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                  GestureDetector(
                                    onTap: () => alertProv.dismiss(item.id),
                                    child: Padding(
                                      padding: const EdgeInsets.all(2),
                                      child: Icon(LucideIcons.x, size: 15, color: titleColor),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                    );
                  }).toList(),
                ),
              ),
            ),
          ),
      ],
    );
  }
}
