import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';

/// Password input with eye visibility toggle replicating PasswordInput.tsx.
class PasswordField extends StatefulWidget {
  final TextEditingController controller;
  final String? hintText;
  final IconData? prefixIcon;
  final bool hasError;
  final ValueChanged<String>? onChanged;
  final FocusNode? focusNode;
  final TextInputType? keyboardType;
  final int? maxLength;

  const PasswordField({
    super.key,
    required this.controller,
    this.hintText,
    this.prefixIcon,
    this.hasError = false,
    this.onChanged,
    this.focusNode,
    this.keyboardType,
    this.maxLength,
  });

  @override
  State<PasswordField> createState() => _PasswordFieldState();
}

class _PasswordFieldState extends State<PasswordField> {
  bool _visible = false;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return TextField(
      controller: widget.controller,
      focusNode: widget.focusNode,
      obscureText: !_visible,
      keyboardType: widget.keyboardType,
      maxLength: widget.maxLength,
      onChanged: widget.onChanged,
      style: AppTheme.body(color: p.ink, size: 13.5),
      decoration: InputDecoration(
        counterText: '',
        hintText: widget.hintText,
        prefixIcon: widget.prefixIcon != null
            ? Icon(widget.prefixIcon, size: 16, color: p.inkMuted)
            : null,
        suffixIcon: IconButton(
          onPressed: () => setState(() => _visible = !_visible),
          icon: Icon(
            _visible ? LucideIcons.eyeOff : LucideIcons.eye,
            size: 16,
            color: p.inkMuted,
          ),
        ),
        filled: true,
        fillColor: widget.hasError ? p.redBg : p.inputBg,
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(10),
          borderSide: BorderSide(color: widget.hasError ? p.redSolid : p.inputBorder),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(10),
          borderSide: BorderSide(
            color: widget.hasError ? p.redSolid : p.borderStrong,
            width: 1.5,
          ),
        ),
      ),
    );
  }
}
