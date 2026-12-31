import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/phone_validation.dart';
import 'ledger_ui.dart';

/// Global phone input with painted national flags + ISO code + dial code + global digit validation,
/// replicating frontend/src/components/PhoneInput.tsx.
class PhoneInputField extends StatelessWidget {
  final String code;
  final TextEditingController localController;
  final ValueChanged<String> onCodeChanged;
  final ValueChanged<String>? onLocalChanged;
  final bool enabled;
  final String? error;

  const PhoneInputField({
    super.key,
    required this.code,
    required this.localController,
    required this.onCodeChanged,
    this.onLocalChanged,
    this.enabled = true,
    this.error,
  });

  CountryDialOption get _active => kGlobalPhoneCountries.firstWhere(
        (c) => c.code == code,
        orElse: () => kGlobalPhoneCountries.first,
      );

  Future<void> _openCountryPicker(BuildContext context) async {
    if (!enabled) return;
    final p = context.palette;
    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: p.surface,
      isScrollControlled: true,
      builder: (ctx) {
        return SafeArea(
          child: SizedBox(
            height: MediaQuery.of(ctx).size.height * 0.62,
            child: Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 14, 12, 10),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        'Select Country Code',
                        style: AppTheme.display(color: p.ink, size: 15, weight: FontWeight.w700),
                      ),
                      IconButton(
                        onPressed: () => Navigator.of(ctx).pop(),
                        icon: Icon(LucideIcons.x, size: 18, color: p.inkMuted),
                      ),
                    ],
                  ),
                ),
                Divider(height: 1, color: p.border),
                Expanded(
                  child: ListView.builder(
                    padding: const EdgeInsets.all(10),
                    itemCount: kGlobalPhoneCountries.length,
                    itemBuilder: (_, idx) {
                      final c = kGlobalPhoneCountries[idx];
                      final selected = c.code == code;
                      return InkWell(
                        borderRadius: BorderRadius.circular(10),
                        onTap: () {
                          onCodeChanged(c.code);
                          Navigator.of(ctx).pop();
                        },
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                          decoration: BoxDecoration(
                            color: selected
                                ? (p.isDark ? Colors.white : const Color(0xFF111827))
                                : Colors.transparent,
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: Row(
                            children: [
                              CountryFlagWidget(iso: c.iso),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Text(
                                  c.name,
                                  style: AppTheme.body(
                                    color: selected
                                        ? (p.isDark ? const Color(0xFF0F172A) : Colors.white)
                                        : p.ink,
                                    size: 13,
                                    weight: selected ? FontWeight.w700 : FontWeight.w500,
                                  ),
                                ),
                              ),
                              Text(
                                '${c.iso} ${c.code}',
                                style: AppTheme.mono(
                                  color: selected
                                      ? (p.isDark ? const Color(0xFF0F172A) : Colors.white)
                                      : p.inkMuted,
                                  size: 11.5,
                                ),
                              ),
                            ],
                          ),
                        ),
                      );
                    },
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final active = _active;
    final hasErr = error != null && error!.isNotEmpty;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            InkWell(
              borderRadius: BorderRadius.circular(10),
              onTap: enabled ? () => _openCountryPicker(context) : null,
              child: Container(
                height: 42,
                padding: const EdgeInsets.symmetric(horizontal: 9),
                decoration: BoxDecoration(
                  color: enabled ? p.inputBg : p.surfaceSubtle,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: p.inputBorder),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    CountryFlagWidget(iso: active.iso),
                    const SizedBox(width: 6),
                    Text(
                      '${active.iso} ${active.code}',
                      style: AppTheme.body(color: p.ink, size: 12, weight: FontWeight.w700),
                    ),
                    const SizedBox(width: 3),
                    Icon(LucideIcons.chevronDown, size: 13, color: p.inkMuted),
                  ],
                ),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: TextField(
                controller: localController,
                enabled: enabled,
                keyboardType: TextInputType.phone,
                onChanged: (v) {
                  final cleaned = v.replaceAll(RegExp(r'[^\d\s-]'), '');
                  if (cleaned != v) {
                    localController.value = TextEditingValue(
                      text: cleaned,
                      selection: TextSelection.collapsed(offset: cleaned.length),
                    );
                  }
                  onLocalChanged?.call(cleaned);
                },
                style: AppTheme.body(color: p.ink, size: 13),
                decoration: InputDecoration(
                  hintText: active.placeholder,
                  filled: true,
                  fillColor: hasErr ? p.redBg : (enabled ? p.inputBg : p.surfaceSubtle),
                  enabledBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(10),
                    borderSide: BorderSide(color: hasErr ? p.redSolid : p.inputBorder),
                  ),
                ),
              ),
            ),
          ],
        ),
        LedgerFieldError(error),
      ],
    );
  }
}

/// Crisp vector-painted national flag badges matching CountryFlagSvg in PhoneInput.tsx.
class CountryFlagWidget extends StatelessWidget {
  final String iso;
  const CountryFlagWidget({super.key, required this.iso});

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(2.5),
      child: Container(
        width: 22,
        height: 15,
        decoration: BoxDecoration(
          border: Border.all(color: Colors.black.withValues(alpha: 0.14), width: 0.6),
        ),
        child: CustomPaint(painter: _FlagPainter(iso)),
      ),
    );
  }
}

class _FlagPainter extends CustomPainter {
  final String iso;
  _FlagPainter(this.iso);

  @override
  void paint(Canvas canvas, Size s) {
    final w = s.width;
    final h = s.height;
    final p = Paint();

    void rect(double x, double y, double rw, double rh, Color c) {
      p.color = c;
      canvas.drawRect(Rect.fromLTWH(x, y, rw, rh), p);
    }

    switch (iso) {
      case 'MY':
        rect(0, 0, w, h, Colors.white);
        for (int i = 0; i < 7; i++) {
          rect(0, i * (h / 7), w, h / 14, const Color(0xFFCC0001));
        }
        rect(0, 0, w * 0.5, h * 0.56, const Color(0xFF010066));
        p.color = const Color(0xFFFFCC00);
        canvas.drawCircle(Offset(w * 0.22, h * 0.28), h * 0.16, p);
        p.color = const Color(0xFF010066);
        canvas.drawCircle(Offset(w * 0.26, h * 0.28), h * 0.13, p);
        break;
      case 'SG':
        rect(0, 0, w, h / 2, const Color(0xFFEF3340));
        rect(0, h / 2, w, h / 2, Colors.white);
        p.color = Colors.white;
        canvas.drawCircle(Offset(w * 0.22, h * 0.25), h * 0.15, p);
        p.color = const Color(0xFFEF3340);
        canvas.drawCircle(Offset(w * 0.26, h * 0.25), h * 0.13, p);
        break;
      case 'CN':
        rect(0, 0, w, h, const Color(0xFFDE2910));
        p.color = const Color(0xFFFFDE00);
        canvas.drawCircle(Offset(w * 0.22, h * 0.3), h * 0.16, p);
        break;
      case 'ID':
        rect(0, 0, w, h / 2, const Color(0xFFCE1126));
        rect(0, h / 2, w, h / 2, Colors.white);
        break;
      case 'TH':
        rect(0, 0, w, h, const Color(0xFFA51931));
        rect(0, h * 0.17, w, h * 0.66, const Color(0xFFF4F5F8));
        rect(0, h * 0.33, w, h * 0.34, const Color(0xFF2D2A4A));
        break;
      case 'US':
        rect(0, 0, w, h, Colors.white);
        for (int i = 0; i < 7; i++) {
          rect(0, i * (h / 7), w, h / 14, const Color(0xFFB22234));
        }
        rect(0, 0, w * 0.44, h * 0.55, const Color(0xFF3C3B6E));
        break;
      case 'GB':
        rect(0, 0, w, h, const Color(0xFF012169));
        rect(w * 0.4, 0, w * 0.2, h, Colors.white);
        rect(0, h * 0.36, w, h * 0.28, Colors.white);
        rect(w * 0.44, 0, w * 0.12, h, const Color(0xFFC8102E));
        rect(0, h * 0.42, w, h * 0.16, const Color(0xFFC8102E));
        break;
      case 'AU':
        rect(0, 0, w, h, const Color(0xFF00008B));
        rect(0, 0, w * 0.48, h * 0.52, const Color(0xFF012169));
        rect(w * 0.2, 0, w * 0.08, h * 0.52, Colors.white);
        rect(0, h * 0.2, w * 0.48, h * 0.12, Colors.white);
        rect(w * 0.22, 0, w * 0.04, h * 0.52, const Color(0xFFC8102E));
        rect(0, h * 0.23, w * 0.48, h * 0.06, const Color(0xFFC8102E));
        break;
      case 'JP':
        rect(0, 0, w, h, Colors.white);
        p.color = const Color(0xFFBC002D);
        canvas.drawCircle(Offset(w / 2, h / 2), h * 0.26, p);
        break;
      case 'KR':
        rect(0, 0, w, h, Colors.white);
        p.color = const Color(0xFFCD2E3A);
        canvas.drawCircle(Offset(w / 2, h * 0.44), h * 0.22, p);
        p.color = const Color(0xFF0047A0);
        canvas.drawCircle(Offset(w / 2, h * 0.56), h * 0.18, p);
        break;
      case 'IN':
        rect(0, 0, w, h / 3, const Color(0xFFFF9933));
        rect(0, h / 3, w, h / 3, Colors.white);
        rect(0, h * 2 / 3, w, h / 3, const Color(0xFF138808));
        p.color = const Color(0xFF000080);
        canvas.drawCircle(Offset(w / 2, h / 2), h * 0.11, p);
        break;
      case 'PH':
        rect(0, 0, w, h / 2, const Color(0xFF0038A8));
        rect(0, h / 2, w, h / 2, const Color(0xFFCE1126));
        final path = Path()
          ..moveTo(0, 0)
          ..lineTo(w * 0.42, h / 2)
          ..lineTo(0, h)
          ..close();
        p.color = Colors.white;
        canvas.drawPath(path, p);
        break;
      case 'VN':
        rect(0, 0, w, h, const Color(0xFFDA251D));
        p.color = const Color(0xFFFFFF00);
        canvas.drawCircle(Offset(w / 2, h / 2), h * 0.2, p);
        break;
      case 'HK':
        rect(0, 0, w, h, const Color(0xFFDE2910));
        p.color = Colors.white;
        canvas.drawCircle(Offset(w / 2, h / 2), h * 0.2, p);
        break;
      case 'TW':
        rect(0, 0, w, h, const Color(0xFFFE0000));
        rect(0, 0, w / 2, h / 2, const Color(0xFF000095));
        p.color = Colors.white;
        canvas.drawCircle(Offset(w * 0.25, h * 0.25), h * 0.14, p);
        break;
      case 'AE':
        rect(0, 0, w, h / 3, const Color(0xFF00732F));
        rect(0, h / 3, w, h / 3, Colors.white);
        rect(0, h * 2 / 3, w, h / 3, Colors.black);
        rect(0, 0, w * 0.25, h, const Color(0xFFFF0000));
        break;
      case 'DE':
        rect(0, 0, w, h / 3, Colors.black);
        rect(0, h / 3, w, h / 3, const Color(0xFFDD0000));
        rect(0, h * 2 / 3, w, h / 3, const Color(0xFFFFCE00));
        break;
      case 'FR':
        rect(0, 0, w / 3, h, const Color(0xFF002395));
        rect(w / 3, 0, w / 3, h, Colors.white);
        rect(w * 2 / 3, 0, w / 3, h, const Color(0xFFED2939));
        break;
      default:
        rect(0, 0, w, h, const Color(0xFF334155));
    }
  }

  @override
  bool shouldRepaint(covariant _FlagPainter oldDelegate) => oldDelegate.iso != iso;
}
