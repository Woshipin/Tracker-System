import 'dart:async';
import 'package:flutter/material.dart';
import '../models/auth_models.dart';
import '../network/api_client.dart';
import 'alert_provider.dart';

/// Global Auth state provider mirroring frontend/src/components/AuthProvider.tsx:
/// - JWT Access + Refresh Token session restore
/// - 1-hour inactivity auto-logout & 15-minute keep-alive refresh
/// - Live sidebar counts & unread notification polling
/// - DB-driven RBAC page access check (`canAccessPage`)
class AuthProvider extends ChangeNotifier {
  static const int idleTimeoutMs = 60 * 60 * 1000;

  final ApiClient _api = ApiClient.instance;
  final AlertProvider? alert;

  UserProfile? _user;
  List<PagePermission> _allowedPages = [];
  EffectivePlan? _effectivePlan;
  AiQuotaStatus? _aiQuota;
  ActiveSubscription? _activeSubscription;
  int _unreadNotifications = 0;
  Map<String, int> _sidebarCounts = {};
  bool _loading = true;
  bool _loggingOut = false;

  int _lastActivityWriteMs = DateTime.now().millisecondsSinceEpoch;
  Timer? _idleTimer;
  Timer? _keepAliveTimer;
  StreamSubscription? _expiredSub;

  // Global ledger update broadcast (used when Aria AI mutates records)
  final StreamController<List<String>> _ledgerUpdatedController = StreamController.broadcast();
  Stream<List<String>> get onLedgerUpdated => _ledgerUpdatedController.stream;

  AuthProvider({this.alert}) {
    _expiredSub = _api.onSessionExpired.listen((event) {
      clearSessionState();
      alert?.showError(
        'Session Expired',
        event.message.isNotEmpty
            ? event.message
            : 'Your Session Expired Due To Inactivity. Please Sign In Again.',
      );
    });
  }

  UserProfile? get user => _user;
  List<PagePermission> get allowedPages => _allowedPages;
  EffectivePlan? get effectivePlan => _effectivePlan;
  AiQuotaStatus? get aiQuota => _aiQuota;
  ActiveSubscription? get activeSubscription => _activeSubscription;
  int get unreadNotifications => _unreadNotifications;
  Map<String, int> get sidebarCounts => _sidebarCounts;
  bool get loading => _loading;

  String get currentPlanLabel {
    if (_activeSubscription != null && _activeSubscription!.planName.isNotEmpty) {
      return _activeSubscription!.planName;
    }
    if (_effectivePlan != null && _effectivePlan!.name.isNotEmpty) {
      return _effectivePlan!.name;
    }
    if (_aiQuota != null && _aiQuota!.planName.isNotEmpty) {
      return _aiQuota!.planName;
    }
    switch (_user?.role) {
      case 'luxury_user':
        return 'Luxury Plan';
      case 'premium_user':
        return 'Premium Plan';
      case 'normal_user':
        return 'Free Plan';
      default:
        return _user?.roleLabel ?? 'Free Plan';
    }
  }

  void notifyLedgerMutated(List<String> modules) {
    _ledgerUpdatedController.add(modules);
    refreshNotificationCount();
  }

  void recordUserActivity() {
    if (_user == null) return;
    final now = DateTime.now().millisecondsSinceEpoch;
    if (now - _lastActivityWriteMs >= 5000) {
      _lastActivityWriteMs = now;
      _api.touchLastActivity();
    }
  }

  Future<void> clearSessionState() async {
    _stopTimers();
    await _api.setStoredToken(null);
    await _api.setStoredRefreshToken(null);
    await _api.clearLastActivity();
    _user = null;
    _allowedPages = [];
    _effectivePlan = null;
    _aiQuota = null;
    _activeSubscription = null;
    _unreadNotifications = 0;
    _sidebarCounts = {};
    notifyListeners();
  }

  Future<void> setSessionFromPayload(Map<String, dynamic> payload) async {
    if (payload['accessToken'] != null) {
      await _api.setStoredToken(payload['accessToken'].toString());
    }
    if (payload['refreshToken'] != null) {
      await _api.setStoredRefreshToken(payload['refreshToken'].toString());
    }
    if (payload['user'] is Map) {
      _user = UserProfile.fromJson(Map<String, dynamic>.from(payload['user'] as Map));
      await _api.touchLastActivity();
      _startTimers();
    }
    if (payload['allowedPages'] is List) {
      _allowedPages = (payload['allowedPages'] as List)
          .whereType<Map>()
          .map((m) => PagePermission.fromJson(Map<String, dynamic>.from(m)))
          .toList();
    }
    if (payload.containsKey('effectivePlan')) {
      final raw = payload['effectivePlan'];
      _effectivePlan = raw is Map ? EffectivePlan.fromJson(Map<String, dynamic>.from(raw)) : null;
    }
    if (payload['aiQuota'] is Map) {
      _aiQuota = AiQuotaStatus.fromJson(Map<String, dynamic>.from(payload['aiQuota'] as Map));
    }
    final rawSub = payload['activeSubscription'];
    _activeSubscription =
        rawSub is Map ? ActiveSubscription.fromJson(Map<String, dynamic>.from(rawSub)) : null;
    notifyListeners();
  }

  Future<void> refreshNotificationCount() async {
    if (_api.accessToken == null || _api.accessToken!.isEmpty) return;
    try {
      final res = await _api.request('/dashboard/counts');
      final rawCounts = res['counts'];
      if (rawCounts is Map) {
        final mapped = <String, int>{};
        rawCounts.forEach((k, v) {
          mapped[k.toString()] = (v as num?)?.toInt() ?? int.tryParse(v.toString()) ?? 0;
        });
        _sidebarCounts = mapped;
        _unreadNotifications = mapped['notifications'] ?? 0;
        notifyListeners();
      }
    } catch (_) {
      // ignore silent polling errors
    }
  }

  Future<void> refreshUser() async {
    final token = _api.accessToken;
    final refresh = _api.refreshToken;
    if ((token == null || token.isEmpty) && (refresh == null || refresh.isEmpty)) {
      await clearSessionState();
      _loading = false;
      notifyListeners();
      return;
    }

    if (DateTime.now().millisecondsSinceEpoch - _api.lastActivityMs >= idleTimeoutMs) {
      await clearSessionState();
      _loading = false;
      notifyListeners();
      return;
    }

    try {
      final data = await _api.request('/auth/me');
      await setSessionFromPayload(data);
      await refreshNotificationCount();
    } catch (_) {
      await clearSessionState();
    } finally {
      _loading = false;
      notifyListeners();
    }
  }

  Future<void> logout([String reason = 'manual']) async {
    if (_loggingOut) return;
    _loggingOut = true;
    try {
      if (_api.accessToken != null && _api.accessToken!.isNotEmpty) {
        await _api.request('/auth/logout', method: 'POST', body: {'reason': reason});
      }
    } catch (_) {
      // clear local session regardless
    } finally {
      await clearSessionState();
      _loggingOut = false;
    }
  }

  bool canAccessPage(String pageKey) {
    if (_user == null) return false;
    if (_user!.role == 'superadmin') return true;
    for (final p in _allowedPages) {
      if (p.pageKey == pageKey) return p.canAccess;
    }
    return false;
  }

  void _startTimers() {
    _stopTimers();
    _idleTimer = Timer.periodic(const Duration(seconds: 15), (_) async {
      if (_user == null) return;
      final idleMs = DateTime.now().millisecondsSinceEpoch - _api.lastActivityMs;
      if (idleMs >= idleTimeoutMs) {
        await logout('idle_timeout');
        alert?.showError(
          'Auto Logged Out',
          'You Were Automatically Signed Out After 1 Hour Of Inactivity.',
        );
      }
    });

    _keepAliveTimer = Timer.periodic(const Duration(minutes: 15), (_) async {
      if (_user == null || _api.accessToken == null) return;
      final idleMs = DateTime.now().millisecondsSinceEpoch - _api.lastActivityMs;
      if (idleMs < idleTimeoutMs) {
        try {
          final res = await _api.request(
            '/auth/refresh',
            method: 'POST',
            body: _api.refreshToken != null ? {'refreshToken': _api.refreshToken} : {},
            skipAuth: true,
          );
          await setSessionFromPayload(res);
        } catch (_) {}
      }
    });
  }

  void _stopTimers() {
    _idleTimer?.cancel();
    _idleTimer = null;
    _keepAliveTimer?.cancel();
    _keepAliveTimer = null;
  }

  @override
  void dispose() {
    _stopTimers();
    _expiredSub?.cancel();
    _ledgerUpdatedController.close();
    super.dispose();
  }
}
