import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import '../../core/providers/language_provider.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';
import 'ledger_ui.dart';

class FilterOptionItem {
  final String value;
  final String label;
  const FilterOptionItem({required this.value, required this.label});
}

/// Unified filter toolbar replicating frontend/src/components/FilterBar.tsx
/// (Search, From ~ To dates, Status/Category dropdown, Reset, Refresh, and bottom-left actions).
class FilterBar extends StatelessWidget {
  final TextEditingController? searchController;
  final ValueChanged<String>? onSearchChanged;
  final String searchPlaceholder;

  final String? startDate;
  final ValueChanged<String>? onStartDateChanged;
  final String? endDate;
  final ValueChanged<String>? onEndDateChanged;

  final String? status;
  final ValueChanged<String>? onStatusChanged;
  final String statusLabel;
  final List<FilterOptionItem>? statusOptions;

  final Widget? extraFilterSlot;
  final VoidCallback? onReset;
  final VoidCallback? onRefresh;
  final bool refreshing;
  final Widget? bottomLeftSlot;

  const FilterBar({
    super.key,
    this.searchController,
    this.onSearchChanged,
    this.searchPlaceholder = 'Search Records...',
    this.startDate,
    this.onStartDateChanged,
    this.endDate,
    this.onEndDateChanged,
    this.status,
    this.onStatusChanged,
    this.statusLabel = 'Status',
    this.statusOptions,
    this.extraFilterSlot,
    this.onReset,
    this.onRefresh,
    this.refreshing = false,
    this.bottomLeftSlot,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = context.watch<LanguageProvider>().t;

    return LedgerCard(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            spacing: 10,
            runSpacing: 10,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              if (onSearchChanged != null)
                SizedBox(
                  width: 240,
                  child: TextField(
                    controller: searchController,
                    onChanged: onSearchChanged,
                    style: AppTheme.body(color: p.ink, size: 12.5),
                    decoration: InputDecoration(
                      hintText: t(searchPlaceholder),
                      prefixIcon: Icon(LucideIcons.search, size: 15, color: p.inkMuted),
                      prefixIconConstraints: const BoxConstraints(minWidth: 36, minHeight: 36),
                      contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
                    ),
                  ),
                ),
              if (onStartDateChanged != null)
                SizedBox(
                  width: 175,
                  child: Row(
                    children: [
                      Text(
                        t('From'),
                        style: AppTheme.body(color: p.inkMuted, size: 11.5, weight: FontWeight.w600),
                      ),
                      const SizedBox(width: 6),
                      Expanded(
                        child: LedgerDateField(
                          value: startDate ?? '',
                          onChanged: onStartDateChanged!,
                        ),
                      ),
                    ],
                  ),
                ),
              if (onEndDateChanged != null)
                SizedBox(
                  width: 165,
                  child: Row(
                    children: [
                      Text(
                        t('To'),
                        style: AppTheme.body(color: p.inkMuted, size: 11.5, weight: FontWeight.w600),
                      ),
                      const SizedBox(width: 6),
                      Expanded(
                        child: LedgerDateField(
                          value: endDate ?? '',
                          onChanged: onEndDateChanged!,
                        ),
                      ),
                    ],
                  ),
                ),
              if (onStatusChanged != null && statusOptions != null && statusOptions!.isNotEmpty)
                SizedBox(
                  width: 175,
                  child: LedgerDropdown<String>(
                    value: status ?? statusOptions!.first.value,
                    items: statusOptions!
                        .map(
                          (o) => DropdownMenuItem<String>(
                            value: o.value,
                            child: Text(
                              '${t(statusLabel)}: ${t(o.label)}',
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                        )
                        .toList(),
                    onChanged: (v) {
                      if (v != null) onStatusChanged!(v);
                    },
                  ),
                ),
              ?extraFilterSlot,
              if (onReset != null)
                LedgerButton(
                  label: 'Reset',
                  icon: LucideIcons.rotateCcw,
                  variant: LedgerButtonVariant.secondary,
                  onPressed: onReset,
                  padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 8.5),
                  fontSize: 12,
                ),
              if (onRefresh != null)
                LedgerButton(
                  label: 'Refresh',
                  icon: LucideIcons.refreshCw,
                  variant: LedgerButtonVariant.secondary,
                  loading: refreshing,
                  loadingText: 'Refresh',
                  onPressed: onRefresh,
                  padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 8.5),
                  fontSize: 12,
                ),
            ],
          ),
          if (bottomLeftSlot != null) ...[
            const SizedBox(height: 12),
            Divider(height: 1, color: p.borderSubtle),
            const SizedBox(height: 12),
            bottomLeftSlot!,
          ],
        ],
      ),
    );
  }
}
