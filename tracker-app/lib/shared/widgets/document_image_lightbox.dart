import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/image_utils.dart';
import 'ledger_ui.dart';

/// Full-screen document image lightbox with pinch-to-zoom and Download/Share button,
/// replicating frontend/src/components/DocumentImageLightbox.tsx.
Future<void> showDocumentImageLightbox({
  required BuildContext context,
  required String src,
  String title = 'Document Image',
  String fileName = 'document',
}) {
  final bytes = AppImageUtils.decodeDataUrl(src);

  return showLedgerModal(
    context: context,
    title: title,
    maxWidth: 720,
    builder: (ctx) {
      final p = ctx.palette;
      return Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            constraints: BoxConstraints(maxHeight: MediaQuery.of(ctx).size.height * 0.6),
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: p.surfaceSubtle,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: p.border),
            ),
            child: bytes != null
                ? InteractiveViewer(
                    minScale: 0.5,
                    maxScale: 4.0,
                    child: Image.memory(bytes, fit: BoxFit.contain),
                  )
                : Padding(
                    padding: const EdgeInsets.symmetric(vertical: 40),
                    child: Text(
                      'No image available.',
                      textAlign: TextAlign.center,
                      style: AppTheme.body(color: p.inkMuted, size: 12.5),
                    ),
                  ),
          ),
          const SizedBox(height: 14),
          Row(
            mainAxisAlignment: MainAxisAlignment.end,
            children: [
              if (src.isNotEmpty) ...[
                LedgerButton(
                  label: 'Download',
                  icon: LucideIcons.download,
                  onPressed: () async {
                    await AppImageUtils.downloadOrShareDataUrl(src, baseName: fileName);
                  },
                ),
                const SizedBox(width: 8),
              ],
              LedgerButton(
                label: 'Close',
                variant: LedgerButtonVariant.secondary,
                onPressed: () => Navigator.of(ctx).pop(),
              ),
            ],
          ),
        ],
      );
    },
  );
}
