import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:speech_to_text/speech_to_text.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/alert_provider.dart';
import '../../core/providers/auth_provider.dart';
import '../../core/providers/language_provider.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';
import 'ledger_ui.dart';

/// 3D metallic SVG-equivalent Aria Robot Avatar matching Robot3DAvatar in RobotChatbot3D.tsx.
class Robot3DAvatar extends StatelessWidget {
  final double size;
  const Robot3DAvatar({super.key, this.size = 40});

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: size,
      height: size,
      child: CustomPaint(painter: _RobotAvatarPainter()),
    );
  }
}

class _RobotAvatarPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final s = size.width / 80.0;
    canvas.save();
    canvas.scale(s, s);

    // Shadow
    canvas.drawOval(
      Rect.fromCenter(center: const Offset(40, 73), width: 36, height: 8),
      Paint()..color = const Color(0x1F0F172A),
    );
    // Antenna stem
    canvas.drawRRect(
      RRect.fromRectAndRadius(const Rect.fromLTWH(38, 8, 4, 10), const Radius.circular(2)),
      Paint()..color = const Color(0xFF64748B),
    );
    // Antenna glow orb
    canvas.drawCircle(
      const Offset(40, 7),
      4,
      Paint()..color = const Color(0xFF14B8A6),
    );
    // Ears
    final earPaint = Paint()..color = const Color(0xFF475569);
    canvas.drawRRect(
      RRect.fromRectAndRadius(const Rect.fromLTWH(9, 34, 7, 16), const Radius.circular(3.5)),
      earPaint,
    );
    canvas.drawRRect(
      RRect.fromRectAndRadius(const Rect.fromLTWH(64, 34, 7, 16), const Radius.circular(3.5)),
      earPaint,
    );
    // Head shell
    final headRect = const Rect.fromLTWH(14, 16, 52, 42);
    canvas.drawRRect(
      RRect.fromRectAndRadius(headRect, const Radius.circular(16)),
      Paint()
        ..shader = const RadialGradient(
          center: Alignment(-0.3, -0.4),
          radius: 0.9,
          colors: [Color(0xFFFFFFFF), Color(0xFFE2E8F0), Color(0xFF94A3B8)],
        ).createShader(headRect),
    );
    canvas.drawRRect(
      RRect.fromRectAndRadius(headRect, const Radius.circular(16)),
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.5
        ..color = const Color(0xFFCBD5E1),
    );
    // Visor
    final visorRect = const Rect.fromLTWH(21, 27, 38, 21);
    canvas.drawRRect(
      RRect.fromRectAndRadius(visorRect, const Radius.circular(9)),
      Paint()
        ..shader = const LinearGradient(
          colors: [Color(0xFF0F172A), Color(0xFF1E293B), Color(0xFF334155)],
        ).createShader(visorRect),
    );
    // Glowing cyan eyes
    final eyePaint = Paint()..color = const Color(0xFF2DD4BF);
    canvas.drawCircle(const Offset(32, 37.5), 4.2, eyePaint);
    canvas.drawCircle(const Offset(48, 37.5), 4.2, eyePaint);
    final glint = Paint()..color = Colors.white;
    canvas.drawCircle(const Offset(30.8, 36), 1.2, glint);
    canvas.drawCircle(const Offset(46.8, 36), 1.2, glint);
    // Smile
    final smile = Path()
      ..moveTo(36, 43)
      ..quadraticBezierTo(40, 45.8, 44, 43);
    canvas.drawPath(
      smile,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.6
        ..strokeCap = StrokeCap.round
        ..color = const Color(0xFF5EEAD4),
    );
    // Neck
    canvas.drawRRect(
      RRect.fromRectAndRadius(const Rect.fromLTWH(28, 58, 24, 7), const Radius.circular(3.5)),
      Paint()..color = const Color(0xFF334155),
    );
    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

/// Full Aria 3D Robot AI Financial Chatbot matching frontend/src/components/RobotChatbot3D.tsx:
/// - Personal Ledger Mode (SSE live stream + RBAC Function Calling) & Boss SaaS Executive Mode
/// - PostgreSQL saved sessions (create, switch, delete)
/// - 👍/👎 feedback flywheel
/// - Run Full AI Analysis / Run Executive AI Analysis
/// - Free device microphone speech-to-text input
class RobotChatbot3D extends StatefulWidget {
  final VoidCallback? onQuotaUsed;
  final ValueChanged<List<String>>? onDataMutated;
  final bool compact;
  final String mode; // 'personal' | 'saas_executive'

  const RobotChatbot3D({
    super.key,
    this.onQuotaUsed,
    this.onDataMutated,
    this.compact = false,
    this.mode = 'personal',
  });

  @override
  State<RobotChatbot3D> createState() => _RobotChatbot3DState();
}

class _RobotChatbot3DState extends State<RobotChatbot3D> {
  final _inputCtrl = TextEditingController();
  final _scrollCtrl = ScrollController();
  final SpeechToText _speech = SpeechToText();

  List<Map<String, dynamic>> _sessions = [];
  String _activeId = '';
  bool _loadingSessions = true;
  String _openingGreeting = '';
  List<Map<String, dynamic>> _lastExecutedTools = [];
  String _inputError = '';
  bool _sending = false;
  bool _analyzing = false;
  String _feedbackBusyId = '';
  final Map<String, String> _localFeedback = {};

  String _pendingUserMsg = '';
  String _streamingReply = '';
  String _streamStatus = '';

  bool _listening = false;
  bool _speechReady = false;
  bool _showSessionsBar = false;

  bool get _isBossMode => widget.mode == 'saas_executive';

  @override
  void initState() {
    super.initState();
    _initSpeech();
    _loadGreeting();
    _loadSessions();
  }

  Future<void> _initSpeech() async {
    try {
      final ok = await _speech.initialize();
      if (mounted) setState(() => _speechReady = ok);
    } catch (_) {}
  }

  @override
  void dispose() {
    _speech.stop();
    _inputCtrl.dispose();
    _scrollCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadGreeting() async {
    final auth = context.read<AuthProvider>();
    final lang = context.read<LanguageProvider>().langCode;
    final name = auth.user?.fullName ?? 'Friend';

    if (_isBossMode) {
      if (!mounted) return;
      setState(() {
        if (lang == 'zh') {
          _openingGreeting =
              '你好 $name 老板！我是小追 (Aria)，你的 Tracker System SaaS 经营 AI 顾问 ✨ 想查看全平台总营收、注册用户与角色分布、各套餐订阅转化率或 AI 调用情况吗？直接问我，或者点击右上角一键生成经营分析报告！';
        } else if (lang == 'ms') {
          _openingGreeting =
              'Hai Bos $name! Saya Aria, Penasihat AI Eksekutif SaaS anda ✨ Ingin semak jumlah hasil langganan, bilangan pengguna, kadar penukaran pelan atau penggunaan AI platform?';
        } else {
          _openingGreeting =
              "Hi $name! I'm Aria, your SaaS Executive AI Business Advisor ✨ Ask me about total revenue earned, registered users, paid plan subscribers, MRR/ARR, or click Run Executive AI Analysis!";
        }
      });
      return;
    }

    try {
      final res = await ApiClient.instance.request('/dashboard/ai-chat/greeting?lang=$lang');
      if (mounted && (res['greeting']?.toString().isNotEmpty ?? false)) {
        setState(() => _openingGreeting = res['greeting'].toString());
        return;
      }
    } catch (_) {}

    if (!mounted) return;
    setState(() {
      if (lang == 'zh') {
        _openingGreeting = '你好 $name！我是小追 (Aria)，你的 Tracker System 专属智能财务助手 ✨ 今天能为你做什么呢？';
      } else if (lang == 'ms') {
        _openingGreeting = 'Hai $name! Saya Aria, pembantu kewangan pintar Tracker System anda ✨ Apa yang boleh saya bantu hari ini?';
      } else {
        _openingGreeting = "Hi $name! I'm Aria, your friendly Tracker System AI financial assistant ✨ What can I help you with today?";
      }
    });
  }

  Future<void> _loadSessions() async {
    setState(() => _loadingSessions = true);
    try {
      final res = await ApiClient.instance.request('/dashboard/ai-chat/sessions');
      final raw = (res['sessions'] as List?) ?? [];
      final list = raw.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
      if (!mounted) return;
      setState(() {
        _sessions = list;
        if (_activeId.isEmpty || !list.any((s) => s['id']?.toString() == _activeId)) {
          _activeId = list.isNotEmpty ? (list.first['id']?.toString() ?? '') : '';
        }
      });
      _scrollToBottom();
    } catch (e) {
      if (mounted) {
        context.read<AlertProvider>().showError('AI Chat Load Failed', e.toString());
      }
    } finally {
      if (mounted) setState(() => _loadingSessions = false);
    }
  }

  Map<String, dynamic>? get _activeSession {
    if (_sessions.isEmpty) return null;
    return _sessions.firstWhere(
      (s) => s['id']?.toString() == _activeId,
      orElse: () => _sessions.first,
    );
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scrollCtrl.hasClients) {
        _scrollCtrl.animateTo(
          _scrollCtrl.position.maxScrollExtent,
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOut,
        );
      }
    });
  }

  Future<void> _createNewConversation() async {
    final lang = context.read<LanguageProvider>().langCode;
    try {
      final res = await ApiClient.instance.request(
        '/dashboard/ai-chat/sessions',
        method: 'POST',
        body: {'title': 'New Conversation', 'lang': lang},
      );
      if (res['session'] is Map && mounted) {
        final s = Map<String, dynamic>.from(res['session'] as Map);
        setState(() {
          _sessions.insert(0, s);
          _activeId = s['id']?.toString() ?? '';
          _lastExecutedTools = [];
        });
        context
            .read<AlertProvider>()
            .showSuccess('New Conversation', 'New AI Chat Session Created In Database.');
      }
    } catch (e) {
      if (mounted) {
        context.read<AlertProvider>().showError('Create Conversation Failed', e.toString());
      }
    }
  }

  Future<void> _deleteSession(String id) async {
    try {
      await ApiClient.instance.request('/dashboard/ai-chat/sessions/$id', method: 'DELETE');
      if (mounted) {
        context
            .read<AlertProvider>()
            .showSuccess('Conversation Deleted', 'AI Chat Session Deleted From Database.');
      }
      await _loadSessions();
    } catch (e) {
      if (mounted) {
        context.read<AlertProvider>().showError('Delete Failed', e.toString());
      }
    }
  }

  Future<void> _submitFeedback(String messageId, String rating) async {
    if (messageId.isEmpty || _feedbackBusyId == messageId) return;
    setState(() => _feedbackBusyId = messageId);
    try {
      await ApiClient.instance.request(
        '/dashboard/ai-chat/feedback',
        method: 'POST',
        body: {'messageId': messageId, 'rating': rating},
      );
      if (!mounted) return;
      setState(() => _localFeedback[messageId] = rating);
      context
          .read<AlertProvider>()
          .showSuccess('Feedback Saved', 'Feedback Recorded. Thank You For Helping Aria Improve!');
    } catch (e) {
      if (mounted) {
        context.read<AlertProvider>().showError('Feedback Failed', e.toString());
      }
    } finally {
      if (mounted) setState(() => _feedbackBusyId = '');
    }
  }

  Future<void> _toggleVoice() async {
    if (!_speechReady) return;
    if (_listening) {
      await _speech.stop();
      if (mounted) setState(() => _listening = false);
      return;
    }
    final lang = context.read<LanguageProvider>().langCode;
    final localeId = lang == 'zh' ? 'zh_CN' : lang == 'ms' ? 'ms_MY' : 'en_MY';
    setState(() => _listening = true);
    await _speech.listen(
      listenOptions: SpeechListenOptions(localeId: localeId),
      onResult: (result) {
        if (mounted) {
          setState(() {
            _inputCtrl.text = result.recognizedWords;
            _inputError = '';
          });
        }
      },
    );
  }

  Future<void> _sendMessage() async {
    if (_sending) return;
    final text = _inputCtrl.text.trim();
    if (text.isEmpty) {
      setState(() => _inputError = 'Please Enter A Message Before Sending.');
      return;
    }

    setState(() {
      _inputError = '';
      _inputCtrl.clear();
      _sending = true;
      _pendingUserMsg = text;
      _streamingReply = '';
      _streamStatus = _isBossMode
          ? 'Analyzing live PostgreSQL platform revenue & subscribers...'
          : 'Connecting live SSE stream...';
      _lastExecutedTools = [];
    });
    _scrollToBottom();

    Map<String, dynamic>? donePayload;

    if (_isBossMode) {
      try {
        donePayload = await ApiClient.instance.request(
          '/subscriptions/admin/ai-chat',
          method: 'POST',
          body: {'session_id': _activeSession?['id'], 'message': text},
        );
      } catch (e) {
        if (mounted) {
          context.read<AlertProvider>().showError('SaaS AI Advisor Unavailable', e.toString());
          setState(() {
            _pendingUserMsg = '';
            _streamingReply = '';
            _streamStatus = '';
            _sending = false;
          });
        }
        return;
      }
    } else {
      try {
        await for (final ev in ApiClient.instance.streamSse(
          '/dashboard/ai-chat/stream',
          body: {'session_id': _activeSession?['id'], 'message': text},
        )) {
          if (!mounted) break;
          if (ev.event == 'status' && ev.data['label'] != null) {
            setState(() => _streamStatus = ev.data['label'].toString());
          } else if (ev.event == 'tool') {
            setState(() => _lastExecutedTools.add(ev.data));
          } else if (ev.event == 'token' && ev.data['delta'] != null) {
            setState(() {
              _streamStatus = '';
              _streamingReply += ev.data['delta'].toString();
            });
            _scrollToBottom();
          } else if (ev.event == 'done') {
            donePayload = ev.data;
          } else if (ev.event == 'error') {
            throw Exception(ev.data['error'] ?? 'Stream error');
          }
        }
      } catch (_) {
        // Fallback to standard POST
        try {
          donePayload = await ApiClient.instance.request(
            '/dashboard/ai-chat',
            method: 'POST',
            body: {'session_id': _activeSession?['id'], 'message': text},
          );
        } catch (e) {
          if (mounted) {
            context.read<AlertProvider>().showError('AI Chat Unavailable', e.toString());
            setState(() {
              _pendingUserMsg = '';
              _streamingReply = '';
              _streamStatus = '';
              _sending = false;
            });
          }
          return;
        }
      }
    }

    if (!mounted) return;
    setState(() {
      _pendingUserMsg = '';
      _streamingReply = '';
      _streamStatus = '';
      if (donePayload?['executedTools'] is List) {
        _lastExecutedTools = (donePayload!['executedTools'] as List)
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
      }
    });
    await _loadSessions();
    if (donePayload?['sessionId'] != null && mounted) {
      setState(() => _activeId = donePayload!['sessionId'].toString());
    }
    if (donePayload?['mutatedModules'] is List && (donePayload!['mutatedModules'] as List).isNotEmpty) {
      final mods = (donePayload['mutatedModules'] as List).map((e) => e.toString()).toList();
      widget.onDataMutated?.call(mods);
      if (mounted) {
        context.read<AuthProvider>().notifyLedgerMutated(mods);
        context.read<AlertProvider>().showSuccess(
              'AI Action Completed',
              'Updated ${mods.join(', ')} In PostgreSQL Database.',
            );
      }
    }
    widget.onQuotaUsed?.call();
    if (mounted) setState(() => _sending = false);
  }

  Future<void> _runFullAnalysis() async {
    if (_analyzing) return;
    setState(() => _analyzing = true);
    try {
      final endpoint = _isBossMode ? '/subscriptions/admin/ai-analysis' : '/dashboard/ai-analysis';
      final res = await ApiClient.instance.request(
        endpoint,
        method: 'POST',
        body: {'session_id': _activeSession?['id']},
      );
      await _loadSessions();
      if (res['sessionId'] != null && mounted) {
        setState(() => _activeId = res['sessionId'].toString());
      }
      if (mounted) {
        context
            .read<AlertProvider>()
            .showSuccess('AI Analysis Complete', res['message']?.toString() ?? 'Completed.');
      }
      widget.onQuotaUsed?.call();
    } catch (e) {
      if (mounted) {
        context.read<AlertProvider>().showError('AI Analysis Unavailable', e.toString());
      }
    } finally {
      if (mounted) setState(() => _analyzing = false);
    }
  }

  Widget _buildRichText(String raw, Color color) {
    final cleaned = raw.replaceAll(RegExp(r'\n?`?\[CONFIRM_DELETE:[^\]]+\]`?'), '').trim();
    final spans = <TextSpan>[];
    final regex = RegExp(r'\*\*([^*]+)\*\*');
    int last = 0;
    for (final m in regex.allMatches(cleaned)) {
      if (m.start > last) {
        spans.add(TextSpan(text: cleaned.substring(last, m.start)));
      }
      spans.add(TextSpan(
        text: m.group(1),
        style: const TextStyle(fontWeight: FontWeight.w700),
      ));
      last = m.end;
    }
    if (last < cleaned.length) {
      spans.add(TextSpan(text: cleaned.substring(last)));
    }
    return RichText(
      text: TextSpan(
        style: AppTheme.body(color: color, size: 13, height: 1.5),
        children: spans,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = context.watch<LanguageProvider>().t;
    final active = _activeSession;
    final messages = (active?['messages'] as List?)
            ?.whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList() ??
        [];

    return LedgerCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Header
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: p.surfaceSubtle,
              border: Border(bottom: BorderSide(color: p.border)),
              borderRadius: const BorderRadius.vertical(top: Radius.circular(14)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    const Robot3DAvatar(size: 40),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            _isBossMode
                                ? t('小追 (Aria) · SaaS Executive AI Advisor')
                                : t('小追 (Aria) · AI Financial Assistant'),
                            style: AppTheme.display(color: p.ink, size: 14, weight: FontWeight.w700),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            _isBossMode
                                ? 'Boss Business Analytics · Live DB'
                                : 'SSE Live · RBAC Function Calling',
                            style: AppTheme.body(color: p.inkMuted, size: 11),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    LedgerButton(
                      label: 'History (${_sessions.length})',
                      icon: LucideIcons.messageSquare,
                      variant: LedgerButtonVariant.secondary,
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                      fontSize: 11.5,
                      onPressed: () => setState(() => _showSessionsBar = !_showSessionsBar),
                    ),
                    LedgerButton(
                      label: 'New',
                      icon: LucideIcons.plus,
                      variant: LedgerButtonVariant.secondary,
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                      fontSize: 11.5,
                      onPressed: _createNewConversation,
                    ),
                    LedgerButton(
                      label: _isBossMode ? 'Run Executive AI Analysis' : 'Run Full AI Analysis',
                      icon: LucideIcons.sparkles,
                      loading: _analyzing,
                      loadingText: 'Analyzing...',
                      padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
                      fontSize: 11.5,
                      onPressed: _runFullAnalysis,
                    ),
                  ],
                ),
              ],
            ),
          ),

          // Collapsible saved conversations list
          if (_showSessionsBar)
            Container(
              constraints: const BoxConstraints(maxHeight: 165),
              decoration: BoxDecoration(
                color: p.surfaceSubtle,
                border: Border(bottom: BorderSide(color: p.border)),
              ),
              child: ListView.builder(
                padding: const EdgeInsets.all(8),
                itemCount: _sessions.length,
                itemBuilder: (_, idx) {
                  final s = _sessions[idx];
                  final id = s['id']?.toString() ?? '';
                  final isActive = id == active?['id']?.toString();
                  return InkWell(
                    borderRadius: BorderRadius.circular(8),
                    onTap: () => setState(() {
                      _activeId = id;
                      _lastExecutedTools = [];
                      _showSessionsBar = false;
                    }),
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                      margin: const EdgeInsets.only(bottom: 4),
                      decoration: BoxDecoration(
                        color: isActive
                            ? (p.isDark ? p.surfaceHover : const Color(0xFF111827))
                            : Colors.transparent,
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            LucideIcons.messageSquare,
                            size: 13,
                            color: isActive ? Colors.white : p.inkMuted,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              (s['title'] ?? 'Conversation').toString(),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: AppTheme.body(
                                color: isActive ? Colors.white : p.ink,
                                size: 12,
                                weight: FontWeight.w600,
                              ),
                            ),
                          ),
                          if (_sessions.length > 1)
                            GestureDetector(
                              onTap: () => _deleteSession(id),
                              child: Icon(
                                LucideIcons.trash2,
                                size: 13,
                                color: isActive ? const Color(0xFFFCA5A5) : p.red,
                              ),
                            ),
                        ],
                      ),
                    ),
                  );
                },
              ),
            ),

          // Messages area
          Container(
            height: widget.compact ? 340 : 380,
            color: p.surface,
            child: ListView(
              controller: _scrollCtrl,
              padding: const EdgeInsets.all(14),
              children: [
                if (_openingGreeting.isNotEmpty)
                  _buildBubble(
                    isUser: false,
                    text: _openingGreeting,
                    p: p,
                  ),
                if (_loadingSessions && active == null)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 28),
                    child: Text(
                      'Loading Saved AI Conversations From Database...',
                      textAlign: TextAlign.center,
                      style: AppTheme.body(color: p.inkMuted, size: 12),
                    ),
                  )
                else
                  ...messages.asMap().entries.map((entry) {
                    final idx = entry.key;
                    final msg = entry.value;
                    final content = (msg['content'] ?? '').toString();
                    final isUser = msg['role'] == 'user';
                    final isStoredGreeting = idx == 0 &&
                        !isUser &&
                        _openingGreeting.isNotEmpty &&
                        (content.contains('我是小追') ||
                            content.contains("I'm Aria") ||
                            content.contains('Saya Aria'));
                    if (isStoredGreeting) return const SizedBox.shrink();
                    final msgId = (msg['id'] ?? '').toString();
                    final rating = _localFeedback[msgId] ?? msg['feedback_rating']?.toString();
                    return _buildBubble(
                      isUser: isUser,
                      text: content,
                      p: p,
                      messageId: !isUser && idx > 0 ? msgId : null,
                      rating: rating,
                    );
                  }),
                if (_pendingUserMsg.isNotEmpty)
                  _buildBubble(isUser: true, text: _pendingUserMsg, p: p),
                if (_streamingReply.isNotEmpty || _streamStatus.isNotEmpty)
                  _buildBubble(
                    isUser: false,
                    text: _streamingReply.isNotEmpty ? _streamingReply : _streamStatus,
                    p: p,
                    isStatusOnly: _streamingReply.isEmpty,
                  ),
                if (_lastExecutedTools.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(left: 40, top: 6),
                    child: Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: _lastExecutedTools.map((tool) {
                        final ok = tool['ok'] == true;
                        final denied = tool['permissionDenied'] == true;
                        final name = (tool['name'] ?? 'tool').toString();
                        return LedgerBadge(
                          text: ok
                              ? 'Executed: $name'
                              : denied
                                  ? 'Blocked (RBAC): $name'
                                  : 'Failed: $name',
                          icon: ok ? LucideIcons.circleCheck : LucideIcons.shieldAlert,
                          bg: ok ? p.emeraldBg : p.redBg,
                          fg: ok ? p.emerald : p.red,
                          border: ok ? p.emeraldBorder : p.redBorder,
                        );
                      }).toList(),
                    ),
                  ),
              ],
            ),
          ),

          // Composer
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: p.surfaceSubtle,
              border: Border(top: BorderSide(color: p.border)),
              borderRadius: const BorderRadius.vertical(bottom: Radius.circular(14)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    if (_speechReady) ...[
                      IconButton(
                        onPressed: _toggleVoice,
                        icon: Icon(
                          _listening ? LucideIcons.micOff : LucideIcons.mic,
                          size: 18,
                          color: _listening ? p.redSolid : p.inkSecondary,
                        ),
                        style: IconButton.styleFrom(
                          backgroundColor: _listening ? p.redBg : p.surface,
                          side: BorderSide(color: _listening ? p.redSolid : p.border),
                        ),
                      ),
                      const SizedBox(width: 6),
                    ],
                    Expanded(
                      child: TextField(
                        controller: _inputCtrl,
                        onSubmitted: (_) => _sendMessage(),
                        onChanged: (_) {
                          if (_inputError.isNotEmpty) setState(() => _inputError = '');
                        },
                        style: AppTheme.body(color: p.ink, size: 13),
                        decoration: InputDecoration(
                          hintText: _isBossMode
                              ? 'Ask about platform revenue, MRR, subscribers...'
                              : 'Ask Aria or type "Add RM 15 lunch"...',
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    LedgerButton(
                      label: 'Send',
                      icon: LucideIcons.send,
                      loading: _sending,
                      loadingText: '...',
                      onPressed: _sendMessage,
                      padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 10),
                    ),
                  ],
                ),
                LedgerFieldError(_inputError),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildBubble({
    required bool isUser,
    required String text,
    required AppPalette p,
    String? messageId,
    String? rating,
    bool isStatusOnly = false,
  }) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: isUser ? MainAxisAlignment.end : MainAxisAlignment.start,
        children: [
          if (!isUser) ...[
            const Robot3DAvatar(size: 32),
            const SizedBox(width: 8),
          ],
          Flexible(
            child: Column(
              crossAxisAlignment: isUser ? CrossAxisAlignment.end : CrossAxisAlignment.start,
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 10),
                  decoration: BoxDecoration(
                    gradient: isUser
                        ? const LinearGradient(colors: [Color(0xFF111827), Color(0xFF334155)])
                        : null,
                    color: isUser ? null : p.surfaceSubtle,
                    borderRadius: BorderRadius.only(
                      topLeft: Radius.circular(isUser ? 16 : 4),
                      topRight: Radius.circular(isUser ? 4 : 16),
                      bottomLeft: const Radius.circular(16),
                      bottomRight: const Radius.circular(16),
                    ),
                    border: isUser ? null : Border.all(color: p.border),
                  ),
                  child: isStatusOnly
                      ? Text(text, style: AppTheme.body(color: p.inkMuted, size: 12))
                      : _buildRichText(text, isUser ? Colors.white : p.ink),
                ),
                if (messageId != null && messageId.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      _feedbackBtn(
                        p: p,
                        icon: LucideIcons.thumbsUp,
                        label: 'Helpful',
                        active: rating == 'up',
                        positive: true,
                        onTap: () => _submitFeedback(messageId, 'up'),
                      ),
                      const SizedBox(width: 6),
                      _feedbackBtn(
                        p: p,
                        icon: LucideIcons.thumbsDown,
                        label: 'Needs Work',
                        active: rating == 'down',
                        positive: false,
                        onTap: () => _submitFeedback(messageId, 'down'),
                      ),
                    ],
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _feedbackBtn({
    required AppPalette p,
    required IconData icon,
    required String label,
    required bool active,
    required bool positive,
    required VoidCallback onTap,
  }) {
    final fg = active ? (positive ? p.emerald : p.red) : p.inkMuted;
    final bg = active ? (positive ? p.emeraldBg : p.redBg) : Colors.transparent;
    return InkWell(
      borderRadius: BorderRadius.circular(6),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(6),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 11, color: fg),
            const SizedBox(width: 4),
            Text(label, style: AppTheme.body(color: fg, size: 10.5, weight: FontWeight.w600)),
          ],
        ),
      ),
    );
  }
}
