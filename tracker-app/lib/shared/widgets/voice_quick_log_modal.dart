import 'dart:async';
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:speech_to_text/speech_to_text.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/alert_provider.dart';
import '../../core/providers/language_provider.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import 'ledger_ui.dart';

/// Real-time multilingual Voice & WhatsApp Quick Log modal replicating VoiceQuickLogModal.tsx:
/// - Manual Start/Stop voice; auto-stops after 10 seconds of silence or when modal closes
/// - Live words appear immediately in editable text box
/// - Automatically triggers Preview Parse when recording finishes; buttons disabled while loading
Future<void> showVoiceQuickLogModal({
  required BuildContext context,
  String entryType = 'expense', // 'expense' | 'income'
  VoidCallback? onSaved,
  ValueChanged<Map<String, dynamic>>? onFillForm,
}) {
  return showLedgerModal(
    context: context,
    title: entryType == 'income'
        ? 'Voice & WhatsApp Quick Income Log'
        : 'Voice & WhatsApp Quick Expense Log',
    maxWidth: 560,
    builder: (ctx) => _VoiceQuickLogBody(
      entryType: entryType,
      onSaved: onSaved,
      onFillForm: onFillForm,
    ),
  );
}

class _VoiceQuickLogBody extends StatefulWidget {
  final String entryType;
  final VoidCallback? onSaved;
  final ValueChanged<Map<String, dynamic>>? onFillForm;

  const _VoiceQuickLogBody({
    required this.entryType,
    this.onSaved,
    this.onFillForm,
  });

  @override
  State<_VoiceQuickLogBody> createState() => _VoiceQuickLogBodyState();
}

class _VoiceQuickLogBodyState extends State<_VoiceQuickLogBody> {
  static const _voiceLangOptions = [
    (value: 'auto', label: 'Auto (Any Language)'),
    (value: 'zh_CN', label: '中文 (普通话)'),
    (value: 'yue_HK', label: '粵語 (Cantonese)'),
    (value: 'en_MY', label: 'English'),
    (value: 'ms_MY', label: 'Bahasa Melayu'),
    (value: 'ja_JP', label: '日本語'),
    (value: 'ko_KR', label: '한국어'),
    (value: 'ta_MY', label: 'தமிழ் (Tamil)'),
    (value: 'th_TH', label: 'ภาษาไทย'),
  ];

  final _textCtrl = TextEditingController();
  final SpeechToText _speech = SpeechToText();

  String _voiceLang = 'auto';
  bool _speechReady = false;
  bool _listening = false;
  bool _parsing = false;
  bool _saving = false;
  int _recordSeconds = 0;
  String _textError = '';
  Map<String, dynamic>? _preview;

  Timer? _tickTimer;
  DateTime _lastVoiceAt = DateTime.now();
  String _prefixBeforeRec = '';

  bool get _isLocked => _listening || _parsing || _saving;

  @override
  void initState() {
    super.initState();
    _initSpeech();
  }

  Future<void> _initSpeech() async {
    try {
      final ok = await _speech.initialize(
        onStatus: (status) {
          if (status == 'done' || status == 'notListening') {
            if (_listening && mounted) {
              _stopVoice(runAutoPreview: true);
            }
          }
        },
      );
      if (mounted) setState(() => _speechReady = ok);
    } catch (_) {}
  }

  @override
  void dispose() {
    _tickTimer?.cancel();
    _speech.stop();
    _textCtrl.dispose();
    super.dispose();
  }

  Future<void> _toggleVoice() async {
    if (_parsing || _saving) return;
    if (_listening) {
      await _stopVoice(runAutoPreview: true);
      return;
    }
    if (!_speechReady) {
      context.read<AlertProvider>().showError(
            'Voice Unavailable',
            'Microphone speech recognition is not available on this device. You can type or paste text below.',
          );
      return;
    }

    _prefixBeforeRec = _textCtrl.text.trim();
    _lastVoiceAt = DateTime.now();
    setState(() {
      _listening = true;
      _recordSeconds = 0;
      _textError = '';
    });

    final appLang = context.read<LanguageProvider>().langCode;
    final resolvedLocale = _voiceLang == 'auto'
        ? (appLang == 'zh' ? 'zh_CN' : appLang == 'ms' ? 'ms_MY' : 'en_MY')
        : _voiceLang;

    _tickTimer?.cancel();
    _tickTimer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted) return;
      setState(() => _recordSeconds++);
      if (DateTime.now().difference(_lastVoiceAt).inSeconds >= 10) {
        _stopVoice(runAutoPreview: _textCtrl.text.trim().isNotEmpty);
      }
    });

    await _speech.listen(
      listenOptions: SpeechListenOptions(
        localeId: resolvedLocale,
        partialResults: true,
        cancelOnError: false,
      ),
      onResult: (res) {
        if (!mounted) return;
        final words = res.recognizedWords.trim();
        if (words.isNotEmpty) {
          _lastVoiceAt = DateTime.now();
          final combined = _prefixBeforeRec.isEmpty ? words : '$_prefixBeforeRec $words';
          setState(() {
            _textCtrl.text = combined;
            _textError = '';
          });
        }
      },
    );
  }

  Future<void> _stopVoice({required bool runAutoPreview}) async {
    _tickTimer?.cancel();
    _tickTimer = null;
    try {
      await _speech.stop();
    } catch (_) {}
    if (!mounted) return;
    setState(() => _listening = false);
    if (runAutoPreview && _textCtrl.text.trim().isNotEmpty) {
      await _handleParse(autoSave: false, showToast: false);
    }
  }

  Future<void> _handleParse({required bool autoSave, bool showToast = true}) async {
    final clean = _textCtrl.text.trim();
    if (clean.isEmpty) {
      setState(() => _textError = 'Please Speak Or Paste A Transaction Message First.');
      return;
    }
    setState(() {
      _textError = '';
      if (autoSave) {
        _saving = true;
      } else {
        _parsing = true;
      }
    });

    try {
      final endpoint =
          widget.entryType == 'income' ? '/income/quick-parse' : '/expenses/quick-parse';
      final res = await ApiClient.instance.request(
        endpoint,
        method: 'POST',
        body: {'text': clean, 'entry_type': widget.entryType, 'auto_save': autoSave},
      );
      if (!mounted) return;
      final parsed = res['parsed'] is Map
          ? Map<String, dynamic>.from(res['parsed'] as Map)
          : null;
      setState(() => _preview = parsed);

      if (autoSave) {
        context.read<AlertProvider>().showSuccess(
              'Quick Record Saved',
              res['message']?.toString() ?? 'Saved.',
            );
        widget.onSaved?.call();
        Navigator.of(context).pop();
      } else if (showToast) {
        context.read<AlertProvider>().showSuccess(
              'Parsed Successfully',
              'Review The AI-Optimized Details Below And Save.',
            );
      }
    } catch (e) {
      if (mounted && showToast) {
        context.read<AlertProvider>().showError('Quick Parse Failed', e.toString());
      }
    } finally {
      if (mounted) {
        setState(() {
          _parsing = false;
          _saving = false;
        });
      }
    }
  }

  String _formatTimer(int sec) =>
      '${sec ~/ 60}:${(sec % 60).toString().padLeft(2, '0')}';

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final samples = widget.entryType == 'income'
        ? [
            'Sold 2 Mechanical Keyboards RM 440',
            'Freelance UI Design USD 180',
            '客户转账买产品 RM 320',
          ]
        : [
            'Nasi Lemak Lunch RM 15.50 DuitNow',
            'Grab Ride To KLCC RM 22.80 Card',
            '买电脑书籍 RM 128 刷卡',
            'Clinic Health Checkup RM 180 DuitNow',
          ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: p.surfaceSubtle,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: p.border),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(LucideIcons.messageSquareText, size: 16, color: p.ink),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  'Words appear in real time as you speak in any language. Edit freely, then click Preview Parse or Parse & Save Now — AI optimizes and saves in your language!',
                  style: AppTheme.body(color: p.inkSecondary, size: 12, height: 1.4),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            SizedBox(
              width: 210,
              child: LedgerDropdown<String>(
                value: _voiceLang,
                enabled: !_isLocked,
                items: _voiceLangOptions
                    .map((o) => DropdownMenuItem(value: o.value, child: Text(o.label)))
                    .toList(),
                onChanged: (v) {
                  if (v != null) setState(() => _voiceLang = v);
                },
              ),
            ),
            LedgerButton(
              label: _listening ? 'Stop (${_formatTimer(_recordSeconds)})' : 'Start Voice',
              icon: _listening ? LucideIcons.micOff : LucideIcons.mic,
              variant: _listening ? LedgerButtonVariant.danger : LedgerButtonVariant.primary,
              onPressed: (_parsing || _saving) ? null : _toggleVoice,
            ),
          ],
        ),
        if (_listening) ...[
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: p.redBg,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: p.redBorder),
            ),
            child: Text(
              'Listening... Click Stop when done (auto-stops after 10s without voice) · ${_formatTimer(_recordSeconds)}',
              style: AppTheme.body(color: p.red, size: 11.5, weight: FontWeight.w600),
            ),
          ),
        ],
        const SizedBox(height: 10),
        const LedgerFieldLabel('Voice Transcript Or WhatsApp Note *'),
        TextField(
          controller: _textCtrl,
          maxLines: 3,
          onChanged: (_) {
            if (_textError.isNotEmpty) setState(() => _textError = '');
          },
          style: AppTheme.body(color: p.ink, size: 13.5),
          decoration: InputDecoration(
            hintText: 'Speak in any language or type e.g. "我吃鸡饭 RM 12 用 DuitNow"',
          ),
        ),
        LedgerFieldError(_textError),
        const SizedBox(height: 10),
        Wrap(
          spacing: 6,
          runSpacing: 6,
          children: samples.map((s) {
            return InkWell(
              borderRadius: BorderRadius.circular(999),
              onTap: _isLocked
                  ? null
                  : () => setState(() {
                        _textCtrl.text = s;
                        _textError = '';
                      }),
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                decoration: BoxDecoration(
                  color: p.surfaceElevated,
                  borderRadius: BorderRadius.circular(999),
                  border: Border.all(color: p.border),
                ),
                child: Text(s, style: AppTheme.body(color: p.inkSecondary, size: 11)),
              ),
            );
          }).toList(),
        ),
        if (_parsing) ...[
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: p.skyBg,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: p.skyBorder),
            ),
            child: Row(
              children: [
                SizedBox(
                  width: 15,
                  height: 15,
                  child: CircularProgressIndicator(strokeWidth: 2, color: p.sky),
                ),
                const SizedBox(width: 10),
                Text(
                  'AI is optimizing & generating preview...',
                  style: AppTheme.body(color: p.sky, size: 12, weight: FontWeight.w600),
                ),
              ],
            ),
          ),
        ],
        if (!_parsing && _preview != null) ...[
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(13),
            decoration: BoxDecoration(
              color: p.surfaceSubtle,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: p.emeraldBorder),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Row(
                      children: [
                        Icon(LucideIcons.circleCheck, size: 15, color: p.emerald),
                        const SizedBox(width: 6),
                        Text(
                          'Smart Parsed Preview',
                          style: AppTheme.body(
                            color: p.emerald,
                            size: 12.5,
                            weight: FontWeight.w700,
                          ),
                        ),
                      ],
                    ),
                    Text(
                      AppFormat.currency(
                        _preview!['total_price'] ?? _preview!['total_amount'],
                        (_preview!['currency'] ?? 'MYR').toString(),
                      ),
                      style: AppTheme.mono(color: p.ink, size: 13.5, weight: FontWeight.w800),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  'Name: ${AppFormat.label((_preview!['items_name'] ?? _preview!['income_name'])?.toString())}',
                  style: AppTheme.body(color: p.ink, size: 12, weight: FontWeight.w600),
                ),
                Text(
                  'Category: ${AppFormat.label(_preview!['category']?.toString())}  ·  Payment: ${AppFormat.label(_preview!['payment_method']?.toString())}',
                  style: AppTheme.body(color: p.inkSecondary, size: 11.5),
                ),
              ],
            ),
          ),
        ],
        const SizedBox(height: 16),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          alignment: WrapAlignment.end,
          children: [
            LedgerButton(
              label: 'Cancel',
              variant: LedgerButtonVariant.secondary,
              onPressed: () => Navigator.of(context).pop(),
            ),
            LedgerButton(
              label: 'Preview Parse',
              icon: LucideIcons.sparkles,
              variant: LedgerButtonVariant.secondary,
              loading: _parsing,
              loadingText: 'Parsing...',
              onPressed: _isLocked ? null : () => _handleParse(autoSave: false),
            ),
            if (_preview != null && widget.onFillForm != null)
              LedgerButton(
                label: 'Edit In Form',
                trailingIcon: LucideIcons.arrowRight,
                variant: LedgerButtonVariant.secondary,
                onPressed: _isLocked
                    ? null
                    : () {
                        widget.onFillForm!(_preview!);
                        Navigator.of(context).pop();
                      },
              ),
            LedgerButton(
              label: 'Parse & Save Now',
              icon: LucideIcons.circleCheck,
              loading: _saving,
              loadingText: 'Saving...',
              onPressed: _isLocked ? null : () => _handleParse(autoSave: true),
            ),
          ],
        ),
      ],
    );
  }
}
