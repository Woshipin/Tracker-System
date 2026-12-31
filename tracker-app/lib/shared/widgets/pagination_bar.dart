import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';
import 'ledger_ui.dart';

/// Pagination footer replicating frontend/src/components/Pagination.tsx.
class PaginationBar extends StatelessWidget {
  final int page;
  final int totalPages;
  final int totalItems;
  final int pageSize;
  final ValueChanged<int> onPageChange;

  const PaginationBar({
    super.key,
    required this.page,
    required this.totalPages,
    required this.totalItems,
    this.pageSize = 25,
    required this.onPageChange,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final safeTotalPages = totalPages < 1 ? 1 : totalPages;
    final start = totalItems == 0 ? 0 : (page - 1) * pageSize + 1;
    final end = totalItems < page * pageSize ? totalItems : page * pageSize;

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
      decoration: BoxDecoration(
        color: p.surfaceSubtle,
        border: Border(top: BorderSide(color: p.border)),
        borderRadius: const BorderRadius.vertical(bottom: Radius.circular(14)),
      ),
      child: Wrap(
        spacing: 12,
        runSpacing: 8,
        alignment: WrapAlignment.spaceBetween,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          Text(
            'Showing $start–$end of $totalItems Records · Page $page / $safeTotalPages',
            style: AppTheme.mono(color: p.inkMuted, size: 11.5, weight: FontWeight.w500),
          ),
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              LedgerButton(
                label: 'Prev',
                icon: LucideIcons.chevronLeft,
                variant: LedgerButtonVariant.secondary,
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6.5),
                fontSize: 11.5,
                onPressed: page <= 1 ? null : () => onPageChange(page - 1),
              ),
              const SizedBox(width: 8),
              LedgerButton(
                label: 'Next',
                trailingIcon: LucideIcons.chevronRight,
                variant: LedgerButtonVariant.secondary,
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6.5),
                fontSize: 11.5,
                onPressed: page >= safeTotalPages ? null : () => onPageChange(page + 1),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
