import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import '../../core/providers/language_provider.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';

/// Card container replicating `.ledger-card` from globals.css.
class LedgerCard extends StatelessWidget {
  final Widget child;
  final EdgeInsetsGeometry? padding;
  final Color? borderColor;
  final double borderWidth;
  final VoidCallback? onTap;

  const LedgerCard({
    super.key,
    required this.child,
    this.padding,
    this.borderColor,
    this.borderWidth = 1,
    this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final box = Container(
      padding: padding,
      decoration: p.cardDecoration(borderColor: borderColor, borderWidth: borderWidth),
      child: child,
    );
    if (onTap == null) return box;
    return Material(
      color: Colors.transparent,
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: onTap,
        child: box,
      ),
    );
  }
}

enum LedgerButtonVariant { primary, secondary, danger }

/// Button replicating `.btn-primary`, `.btn-secondary`, and `LoadingButton.tsx`.
class LedgerButton extends StatelessWidget {
  final String label;
  final IconData? icon;
  final IconData? trailingIcon;
  final VoidCallback? onPressed;
  final LedgerButtonVariant variant;
  final bool loading;
  final String? loadingText;
  final bool fullWidth;
  final EdgeInsetsGeometry? padding;
  final double fontSize;

  const LedgerButton({
    super.key,
    required this.label,
    this.icon,
    this.trailingIcon,
    this.onPressed,
    this.variant = LedgerButtonVariant.primary,
    this.loading = false,
    this.loadingText,
    this.fullWidth = false,
    this.padding,
    this.fontSize = 12.5,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = context.watch<LanguageProvider>().t;
    final disabled = onPressed == null || loading;

    late final LinearGradient? gradient;
    late final Color? solidColor;
    late final Color fg;
    late final Color borderColor;

    switch (variant) {
      case LedgerButtonVariant.primary:
        gradient = p.primaryButtonGradient;
        solidColor = null;
        fg = p.primaryButtonText;
        borderColor = p.primaryButtonBorder;
        break;
      case LedgerButtonVariant.secondary:
        gradient = p.secondaryButtonGradient;
        solidColor = null;
        fg = p.secondaryButtonText;
        borderColor = p.secondaryButtonBorder;
        break;
      case LedgerButtonVariant.danger:
        gradient = null;
        solidColor = p.redSolid;
        fg = Colors.white;
        borderColor = const Color(0xFFDC2626);
        break;
    }

    final displayLabel = loading ? t(loadingText ?? 'Processing...') : t(label);

    return Opacity(
      opacity: disabled ? 0.58 : 1.0,
      child: Material(
        color: Colors.transparent,
        borderRadius: BorderRadius.circular(10),
        child: InkWell(
          borderRadius: BorderRadius.circular(10),
          onTap: disabled ? null : onPressed,
          child: Container(
            width: fullWidth ? double.infinity : null,
            padding: padding ?? const EdgeInsets.symmetric(horizontal: 14, vertical: 9.5),
            decoration: BoxDecoration(
              gradient: gradient,
              color: solidColor,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: borderColor),
              boxShadow: variant == LedgerButtonVariant.primary
                  ? [
                      BoxShadow(
                        color: p.isDark
                            ? const Color(0x59000000)
                            : const Color(0x240F172A),
                        blurRadius: 8,
                        offset: const Offset(0, 2),
                      ),
                    ]
                  : null,
            ),
            child: Row(
              mainAxisSize: fullWidth ? MainAxisSize.max : MainAxisSize.min,
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                if (loading) ...[
                  SizedBox(
                    width: 14,
                    height: 14,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      valueColor: AlwaysStoppedAnimation<Color>(fg),
                    ),
                  ),
                  const SizedBox(width: 7),
                ] else if (icon != null) ...[
                  Icon(icon, size: 15, color: fg),
                  const SizedBox(width: 6),
                ],
                Flexible(
                  child: Text(
                    displayLabel,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: AppTheme.body(
                      color: fg,
                      size: fontSize,
                      weight: FontWeight.w600,
                    ),
                  ),
                ),
                if (!loading && trailingIcon != null) ...[
                  const SizedBox(width: 6),
                  Icon(trailingIcon, size: 15, color: fg),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Pill badge mirroring status tags across web pages.
class LedgerBadge extends StatelessWidget {
  final String text;
  final Color? bg;
  final Color? fg;
  final Color? border;
  final IconData? icon;

  const LedgerBadge({
    super.key,
    required this.text,
    this.bg,
    this.fg,
    this.border,
    this.icon,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = context.watch<LanguageProvider>().t;
    final resolvedFg = fg ?? p.inkSecondary;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: bg ?? p.surfaceElevated,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: border ?? p.border),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[
            Icon(icon, size: 11, color: resolvedFg),
            const SizedBox(width: 4),
          ],
          Flexible(
            child: Text(
              t(text),
              style: AppTheme.body(
                color: resolvedFg,
                size: 10.5,
                weight: FontWeight.w700,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class LedgerFieldLabel extends StatelessWidget {
  final String text;
  const LedgerFieldLabel(this.text, {super.key});

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = context.watch<LanguageProvider>().t;
    return Padding(
      padding: const EdgeInsets.only(bottom: 5),
      child: Text(
        t(text),
        style: AppTheme.body(
          color: p.inkSecondary,
          size: 12,
          weight: FontWeight.w600,
        ),
      ),
    );
  }
}

class LedgerFieldError extends StatelessWidget {
  final String? error;
  const LedgerFieldError(this.error, {super.key});

  @override
  Widget build(BuildContext context) {
    if (error == null || error!.isEmpty) return const SizedBox.shrink();
    final p = context.palette;
    final t = context.watch<LanguageProvider>().t;
    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Text(
        t(error!),
        style: AppTheme.body(color: p.red, size: 11.5, weight: FontWeight.w500),
      ),
    );
  }
}

/// Unified dropdown styled like the web's enhanced Any-Language select popover.
class LedgerDropdown<T> extends StatelessWidget {
  final T? value;
  final List<DropdownMenuItem<T>> items;
  final ValueChanged<T?>? onChanged;
  final String? hint;
  final bool enabled;
  final bool hasError;

  const LedgerDropdown({
    super.key,
    required this.value,
    required this.items,
    required this.onChanged,
    this.hint,
    this.enabled = true,
    this.hasError = false,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final safeValue = items.any((i) => i.value == value) ? value : null;

    return Container(
      decoration: BoxDecoration(
        color: enabled ? p.inputBg : p.surfaceSubtle,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(
          color: hasError ? p.redSolid : p.inputBorder,
          width: hasError ? 1.3 : 1,
        ),
      ),
      padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 2),
      child: DropdownButtonHideUnderline(
        child: DropdownButton<T>(
          value: safeValue,
          isExpanded: true,
          isDense: false,
          dropdownColor: p.surface,
          borderRadius: BorderRadius.circular(12),
          icon: Icon(LucideIcons.chevronDown, size: 16, color: p.inkMuted),
          style: AppTheme.body(color: p.ink, size: 12.5, weight: FontWeight.w500),
          hint: hint != null
              ? Text(hint!, style: AppTheme.body(color: p.inkMuted, size: 12.5))
              : null,
          items: items,
          onChanged: enabled ? onChanged : null,
        ),
      ),
    );
  }
}

/// Standardized date picker field matching HTML `<input type="date">`.
class LedgerDateField extends StatelessWidget {
  final String value;
  final ValueChanged<String> onChanged;
  final String placeholder;
  final bool enabled;
  final bool hasError;

  const LedgerDateField({
    super.key,
    required this.value,
    required this.onChanged,
    this.placeholder = 'YYYY-MM-DD',
    this.enabled = true,
    this.hasError = false,
  });

  Future<void> _pick(BuildContext context) async {
    if (!enabled) return;
    DateTime initial = DateTime.now();
    final parsed = DateTime.tryParse(value);
    if (parsed != null) initial = parsed;

    final picked = await showDatePicker(
      context: context,
      initialDate: initial,
      firstDate: DateTime(2020),
      lastDate: DateTime(2035),
    );
    if (picked != null) {
      final y = picked.year.toString().padLeft(4, '0');
      final m = picked.month.toString().padLeft(2, '0');
      final d = picked.day.toString().padLeft(2, '0');
      onChanged('$y-$m-$d');
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return InkWell(
      borderRadius: BorderRadius.circular(10),
      onTap: enabled ? () => _pick(context) : null,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 10),
        decoration: BoxDecoration(
          color: enabled ? p.inputBg : p.surfaceSubtle,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: hasError ? p.redSolid : p.inputBorder),
        ),
        child: Row(
          children: [
            Icon(LucideIcons.calendar, size: 14, color: p.inkMuted),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                value.isNotEmpty ? value : placeholder,
                style: AppTheme.mono(
                  color: value.isNotEmpty ? p.ink : p.inkMuted,
                  size: 12,
                  weight: FontWeight.w500,
                ),
              ),
            ),
            if (value.isNotEmpty && enabled)
              GestureDetector(
                onTap: () => onChanged(''),
                child: Icon(LucideIcons.x, size: 14, color: p.inkMuted),
              ),
          ],
        ),
      ),
    );
  }
}

/// Standardized modal dialog mirroring frontend/src/components/Modal.tsx.
Future<T?> showLedgerModal<T>({
  required BuildContext context,
  required String title,
  String? subtitle,
  required WidgetBuilder builder,
  double maxWidth = 640,
  bool fullScreen = false,
}) {
  return showDialog<T>(
    context: context,
    barrierColor: Colors.black.withValues(alpha: 0.55),
    builder: (dialogCtx) {
      final p = dialogCtx.palette;
      final t = dialogCtx.watch<LanguageProvider>().t;
      final mq = MediaQuery.of(dialogCtx);
      final targetWidth = fullScreen ? mq.size.width * 0.96 : maxWidth;
      final targetMaxHeight = fullScreen ? mq.size.height * 0.92 : mq.size.height * 0.88;

      return Dialog(
        insetPadding: EdgeInsets.symmetric(
          horizontal: fullScreen ? 8 : 14,
          vertical: fullScreen ? 16 : 24,
        ),
        backgroundColor: p.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: BorderSide(color: p.border),
        ),
        child: ConstrainedBox(
          constraints: BoxConstraints(
            maxWidth: targetWidth,
            maxHeight: targetMaxHeight,
          ),
          child: Column(
            mainAxisSize: fullScreen ? MainAxisSize.max : MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Container(
                padding: const EdgeInsets.fromLTRB(18, 14, 12, 14),
                decoration: BoxDecoration(
                  border: Border(bottom: BorderSide(color: p.border)),
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            t(title),
                            style: AppTheme.display(color: p.ink, size: 15.5, weight: FontWeight.w700),
                          ),
                          if (subtitle != null && subtitle.isNotEmpty) ...[
                            const SizedBox(height: 3),
                            Text(
                              t(subtitle),
                              style: AppTheme.body(color: p.inkMuted, size: 11.5),
                            ),
                          ],
                        ],
                      ),
                    ),
                    IconButton(
                      onPressed: () => Navigator.of(dialogCtx).pop(),
                      icon: Icon(LucideIcons.x, size: 18, color: p.inkMuted),
                      visualDensity: VisualDensity.compact,
                    ),
                  ],
                ),
              ),
              Flexible(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.all(18),
                  child: builder(dialogCtx),
                ),
              ),
            ],
          ),
        ),
      );
    },
  );
}

/// Delete confirmation modal mirroring ConfirmDeleteModal.tsx.
Future<bool> showConfirmDeleteDialog({
  required BuildContext context,
  String title = 'Confirm Deletion',
  required String message,
  String confirmLabel = 'Delete Record',
  Future<void> Function()? onConfirm,
}) async {
  bool confirmed = false;
  await showDialog<void>(
    context: context,
    barrierDismissible: false,
    builder: (ctx) {
      bool loading = false;
      return StatefulBuilder(
        builder: (ctx, setState) {
          final p = ctx.palette;
          final t = ctx.watch<LanguageProvider>().t;
          return Dialog(
            backgroundColor: p.surface,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(16),
              side: BorderSide(color: p.border),
            ),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Container(
                          width: 40,
                          height: 40,
                          decoration: BoxDecoration(
                            color: p.redBg,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: p.redBorder),
                          ),
                          child: Icon(LucideIcons.triangleAlert, color: p.redSolid, size: 20),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                t(title),
                                style: AppTheme.display(color: p.ink, size: 15.5, weight: FontWeight.w700),
                              ),
                              Text(
                                t('This Action Cannot Be Undone.'),
                                style: AppTheme.body(color: p.inkMuted, size: 11.5),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 14),
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: p.surfaceSubtle,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: p.border),
                      ),
                      child: Text(
                        message,
                        style: AppTheme.body(color: p.inkSecondary, size: 12.5, height: 1.45),
                      ),
                    ),
                    const SizedBox(height: 16),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.end,
                      children: [
                        LedgerButton(
                          label: 'Cancel',
                          variant: LedgerButtonVariant.secondary,
                          onPressed: loading ? null : () => Navigator.of(ctx).pop(),
                        ),
                        const SizedBox(width: 10),
                        LedgerButton(
                          label: confirmLabel,
                          variant: LedgerButtonVariant.danger,
                          loading: loading,
                          loadingText: 'Deleting...',
                          onPressed: () async {
                            if (onConfirm != null) {
                              setState(() => loading = true);
                              try {
                                await onConfirm();
                                confirmed = true;
                                if (ctx.mounted) Navigator.of(ctx).pop();
                              } catch (_) {
                                if (ctx.mounted) setState(() => loading = false);
                              }
                            } else {
                              confirmed = true;
                              Navigator.of(ctx).pop();
                            }
                          },
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          );
        },
      );
    },
  );
  return confirmed;
}
