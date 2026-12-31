import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';

class FriendOptionItem {
  final String id; // user:<uuid> or record:<uuid>
  final String label;
  const FriendOptionItem({required this.id, required this.label});
}

/// Searchable multi-select friend picker mirroring FriendMultiSelect.tsx.
class FriendMultiSelect extends StatefulWidget {
  final List<FriendOptionItem> options;
  final List<FriendOptionItem> selected;
  final ValueChanged<List<FriendOptionItem>> onChanged;
  final ValueChanged<String>? onSearchQueryChange;
  final String placeholder;
  final bool hasError;

  const FriendMultiSelect({
    super.key,
    required this.options,
    required this.selected,
    required this.onChanged,
    this.onSearchQueryChange,
    this.placeholder = 'Search & select 1 or more friends...',
    this.hasError = false,
  });

  @override
  State<FriendMultiSelect> createState() => _FriendMultiSelectState();
}

class _FriendMultiSelectState extends State<FriendMultiSelect> {
  final _searchCtrl = TextEditingController();
  bool _open = false;

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  void _toggle(FriendOptionItem opt) {
    final exists = widget.selected.any((s) => s.id == opt.id);
    if (exists) {
      widget.onChanged(widget.selected.where((s) => s.id != opt.id).toList());
    } else {
      widget.onChanged([...widget.selected, opt]);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final q = _searchCtrl.text.trim().toLowerCase();
    final filtered = q.isEmpty
        ? widget.options
        : widget.options.where((o) => o.label.toLowerCase().contains(q)).toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
          decoration: BoxDecoration(
            color: widget.hasError ? p.redBg : p.inputBg,
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: widget.hasError ? p.redSolid : p.inputBorder),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (widget.selected.isNotEmpty) ...[
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: widget.selected.map((item) {
                    final shortName = item.label.split(' · ').first;
                    return Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                      decoration: BoxDecoration(
                        color: p.isDark ? p.surfaceHover : const Color(0xFF0F172A),
                        borderRadius: BorderRadius.circular(999),
                        border: Border.all(color: p.borderStrong),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            shortName,
                            style: AppTheme.body(
                              color: Colors.white,
                              size: 11,
                              weight: FontWeight.w600,
                            ),
                          ),
                          const SizedBox(width: 4),
                          GestureDetector(
                            onTap: () => widget.onChanged(
                              widget.selected.where((s) => s.id != item.id).toList(),
                            ),
                            child: const Icon(LucideIcons.x, size: 12, color: Colors.white),
                          ),
                        ],
                      ),
                    );
                  }).toList(),
                ),
                const SizedBox(height: 6),
              ],
              Row(
                children: [
                  Icon(LucideIcons.search, size: 14, color: p.inkMuted),
                  const SizedBox(width: 8),
                  Expanded(
                    child: TextField(
                      controller: _searchCtrl,
                      onTap: () => setState(() => _open = true),
                      onChanged: (v) {
                        setState(() => _open = true);
                        widget.onSearchQueryChange?.call(v);
                      },
                      style: AppTheme.body(color: p.ink, size: 12.5),
                      decoration: InputDecoration(
                        isDense: true,
                        filled: false,
                        border: InputBorder.none,
                        enabledBorder: InputBorder.none,
                        focusedBorder: InputBorder.none,
                        contentPadding: EdgeInsets.zero,
                        hintText: widget.selected.isEmpty
                            ? widget.placeholder
                            : 'Add another friend...',
                      ),
                    ),
                  ),
                  GestureDetector(
                    onTap: () => setState(() => _open = !_open),
                    child: Icon(
                      _open ? LucideIcons.chevronUp : LucideIcons.chevronDown,
                      size: 16,
                      color: p.inkMuted,
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
        if (_open) ...[
          const SizedBox(height: 6),
          Container(
            constraints: const BoxConstraints(maxHeight: 200),
            decoration: BoxDecoration(
              color: p.surface,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: p.borderStrong),
              boxShadow: const [
                BoxShadow(color: Color(0x26000000), blurRadius: 12, offset: Offset(0, 4)),
              ],
            ),
            child: filtered.isEmpty
                ? Padding(
                    padding: const EdgeInsets.all(14),
                    child: Text(
                      'No matching friends. Type 2+ chars to search registered accounts.',
                      textAlign: TextAlign.center,
                      style: AppTheme.body(color: p.inkMuted, size: 11.5),
                    ),
                  )
                : ListView.builder(
                    shrinkWrap: true,
                    padding: const EdgeInsets.all(6),
                    itemCount: filtered.length,
                    itemBuilder: (_, idx) {
                      final opt = filtered[idx];
                      final isSelected = widget.selected.any((s) => s.id == opt.id);
                      return InkWell(
                        borderRadius: BorderRadius.circular(8),
                        onTap: () => _toggle(opt),
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                          decoration: BoxDecoration(
                            color: isSelected ? p.surfaceHover : Colors.transparent,
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Row(
                            children: [
                              Expanded(
                                child: Text(
                                  opt.label,
                                  style: AppTheme.body(
                                    color: p.ink,
                                    size: 12,
                                    weight: isSelected ? FontWeight.w700 : FontWeight.w400,
                                  ),
                                ),
                              ),
                              if (isSelected)
                                Icon(LucideIcons.check, size: 14, color: p.sky),
                            ],
                          ),
                        ),
                      );
                    },
                  ),
          ),
        ],
      ],
    );
  }
}
