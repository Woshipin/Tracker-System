import 'dart:async';
import 'dart:convert';
import 'dart:io' show Platform;
import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

class ApiError implements Exception {
  final String message;
  final int status;
  final String? code;

  const ApiError(this.message, this.status, [this.code]);

  @override
  String toString() => message;
}

/// Unified API Client mirroring frontend/src/lib/api.ts:
/// - Local-first URL resolution (Android emulator 10.0.2.2:5000/api, iOS/Web/Desktop localhost:5000/api)
///   with automatic fallback to Cloud Run production backend if local backend is offline.
/// - Automatic JWT Bearer header injection & deduplicated 401 Refresh Token renewal.
/// - Session idle timeout / revocation event stream.
/// - Multipart uploads, binary report downloads (.xlsx/.pdf), and SSE streaming for Aria AI Chat.
class ApiClient {
  static final ApiClient instance = ApiClient._internal();
  factory ApiClient() => instance;

  static const String _tokenKey = 'tracker_system_access_token';
  static const String _refreshKey = 'tracker_system_refresh_token';
  static const String _lastActivityKey = 'tracker_system_last_activity_at';
  static const String _customApiBaseKey = 'tracker_custom_api_base';

  static const String _envApiUrl = String.fromEnvironment('API_URL', defaultValue: '');
  static const String _fallbackApiBase = String.fromEnvironment(
    'FALLBACK_API_URL',
    defaultValue: 'https://tracker-system-backend-679746184691.us-central1.run.app/api',
  );

  late final Dio _dio;
  String _activeApiBase = _resolveDefaultPrimaryBase();
  String? _accessToken;
  String? _refreshToken;
  int _lastActivityMs = DateTime.now().millisecondsSinceEpoch;
  Future<String?>? _refreshInFlight;

  final StreamController<({String reason, String message})> _sessionExpiredController =
      StreamController.broadcast();

  Stream<({String reason, String message})> get onSessionExpired =>
      _sessionExpiredController.stream;

  String get activeApiBase => _activeApiBase;
  String? get accessToken => _accessToken;
  String? get refreshToken => _refreshToken;
  int get lastActivityMs => _lastActivityMs;

  ApiClient._internal() {
    _dio = Dio(
      BaseOptions(
        connectTimeout: const Duration(seconds: 15),
        receiveTimeout: const Duration(seconds: 90),
        sendTimeout: const Duration(seconds: 60),
        validateStatus: (status) => status != null && status < 600,
      ),
    );
  }

  static String _resolveDefaultPrimaryBase() {
    if (_envApiUrl.isNotEmpty) {
      return _envApiUrl.replaceAll(RegExp(r'/$'), '');
    }
    if (!kIsWeb) {
      try {
        if (Platform.isAndroid) {
          return 'http://10.0.2.2:5000/api';
        }
      } catch (_) {}
    }
    return 'http://localhost:5000/api';
  }

  Future<void> init() async {
    final prefs = await SharedPreferences.getInstance();
    _accessToken = prefs.getString(_tokenKey);
    _refreshToken = prefs.getString(_refreshKey);
    final rawLast = prefs.getInt(_lastActivityKey);
    if (rawLast != null && rawLast > 0) {
      _lastActivityMs = rawLast;
    } else {
      _lastActivityMs = DateTime.now().millisecondsSinceEpoch;
    }
    final customBase = prefs.getString(_customApiBaseKey);
    if (customBase != null && customBase.trim().isNotEmpty) {
      _activeApiBase = customBase.trim().replaceAll(RegExp(r'/$'), '');
    } else {
      _activeApiBase = _resolveDefaultPrimaryBase();
    }
  }

  Future<void> setCustomApiBase(String? url) async {
    final prefs = await SharedPreferences.getInstance();
    if (url == null || url.trim().isEmpty) {
      await prefs.remove(_customApiBaseKey);
      _activeApiBase = _resolveDefaultPrimaryBase();
    } else {
      final clean = url.trim().replaceAll(RegExp(r'/$'), '');
      await prefs.setString(_customApiBaseKey, clean);
      _activeApiBase = clean;
    }
  }

  Future<void> setStoredToken(String? token) async {
    _accessToken = token;
    final prefs = await SharedPreferences.getInstance();
    if (token != null && token.isNotEmpty) {
      await prefs.setString(_tokenKey, token);
    } else {
      await prefs.remove(_tokenKey);
    }
  }

  Future<void> setStoredRefreshToken(String? token) async {
    _refreshToken = token;
    final prefs = await SharedPreferences.getInstance();
    if (token != null && token.isNotEmpty) {
      await prefs.setString(_refreshKey, token);
    } else {
      await prefs.remove(_refreshKey);
    }
  }

  Future<int> touchLastActivity() async {
    _lastActivityMs = DateTime.now().millisecondsSinceEpoch;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setInt(_lastActivityKey, _lastActivityMs);
    return _lastActivityMs;
  }

  Future<void> clearLastActivity() async {
    _lastActivityMs = DateTime.now().millisecondsSinceEpoch;
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_lastActivityKey);
  }

  bool _isLocalTarget(String base) {
    return RegExp(r'^https?://(localhost|127\.0\.0\.1|10\.0\.2\.2)', caseSensitive: false)
        .hasMatch(base);
  }

  bool get isUsingLocal => _isLocalTarget(_activeApiBase);

  Future<Response<T>> _sendWithFallback<T>(
    String path, {
    required String method,
    dynamic data,
    Map<String, dynamic>? headers,
    ResponseType responseType = ResponseType.json,
  }) async {
    final isLocal = _isLocalTarget(_activeApiBase);
    final opts = Options(
      method: method,
      headers: headers,
      responseType: responseType,
      // Fast 3s connect probe for local backend so failover to production is near-instant
      sendTimeout: isLocal ? const Duration(seconds: 6) : const Duration(seconds: 60),
    );
    if (isLocal) {
      _dio.options.connectTimeout = const Duration(seconds: 3);
    } else {
      _dio.options.connectTimeout = const Duration(seconds: 15);
    }
    try {
      return await _dio.request<T>('$_activeApiBase$path', data: data, options: opts);
    } on DioException catch (err) {
      final isConnectivityErr = err.type == DioExceptionType.connectionError ||
          err.type == DioExceptionType.connectionTimeout ||
          err.type == DioExceptionType.unknown;
      if (isConnectivityErr &&
          isLocal &&
          _fallbackApiBase.isNotEmpty &&
          _fallbackApiBase != _activeApiBase) {
        _activeApiBase = _fallbackApiBase.replaceAll(RegExp(r'/$'), '');
        _dio.options.connectTimeout = const Duration(seconds: 15);
        return await _dio.request<T>(
          '$_activeApiBase$path',
          data: data,
          options: Options(
            method: method,
            headers: headers,
            responseType: responseType,
          ),
        );
      }
      throw ApiError(
        err.message ?? 'Network connection failed. Please check your internet or backend server.',
        err.response?.statusCode ?? 0,
        'NETWORK_ERROR',
      );
    }
  }

  Future<String?> _attemptTokenRefresh() async {
    if (_refreshInFlight != null) return _refreshInFlight;

    final completer = Completer<String?>();
    _refreshInFlight = completer.future;

    try {
      final res = await _sendWithFallback<dynamic>(
        '/auth/refresh',
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        data: _refreshToken != null ? {'refreshToken': _refreshToken} : {},
      );
      final map = _asMap(res.data);
      final newAccess = map['accessToken']?.toString();
      if ((res.statusCode ?? 500) >= 400 || newAccess == null || newAccess.isEmpty) {
        _sessionExpiredController.add((
          reason: map['code']?.toString() ?? 'SESSION_EXPIRED',
          message: map['error']?.toString() ?? 'Session Expired. Please Sign In Again.',
        ));
        completer.complete(null);
        return null;
      }
      await setStoredToken(newAccess);
      await touchLastActivity();
      completer.complete(newAccess);
      return newAccess;
    } catch (_) {
      completer.complete(null);
      return null;
    } finally {
      _refreshInFlight = null;
    }
  }

  Map<String, dynamic> _asMap(dynamic raw) {
    if (raw is Map<String, dynamic>) return raw;
    if (raw is Map) return Map<String, dynamic>.from(raw);
    if (raw is String && raw.isNotEmpty) {
      try {
        final decoded = jsonDecode(raw);
        if (decoded is Map) return Map<String, dynamic>.from(decoded);
      } catch (_) {}
    }
    return {};
  }

  Future<Map<String, dynamic>> request(
    String path, {
    String method = 'GET',
    dynamic body,
    bool isFormData = false,
    bool skipAuth = false,
    bool retried = false,
  }) async {
    final headers = <String, dynamic>{};
    if (!skipAuth && _accessToken != null && _accessToken!.isNotEmpty) {
      headers['Authorization'] = 'Bearer $_accessToken';
    }
    if (body != null && !isFormData) {
      headers['Content-Type'] = 'application/json';
    }

    final res = await _sendWithFallback<dynamic>(
      path,
      method: method,
      data: body,
      headers: headers,
    );

    final status = res.statusCode ?? 500;
    final data = _asMap(res.data);

    if (status == 401 &&
        !skipAuth &&
        !retried &&
        !path.startsWith('/auth/refresh') &&
        !path.startsWith('/auth/logout')) {
      final code = data['code']?.toString();
      if (code == 'SESSION_IDLE_TIMEOUT' || code == 'SESSION_REVOKED') {
        _sessionExpiredController.add((
          reason: code!,
          message: data['error']?.toString() ?? 'Session Expired.',
        ));
        throw ApiError(data['error']?.toString() ?? 'Session Expired.', 401, code);
      }
      final newToken = await _attemptTokenRefresh();
      if (newToken != null) {
        return request(
          path,
          method: method,
          body: body,
          isFormData: isFormData,
          skipAuth: skipAuth,
          retried: true,
        );
      }
    }

    if (status < 200 || status >= 300) {
      throw ApiError(
        data['error']?.toString() ?? 'Request Failed. Please Try Again.',
        status,
        data['code']?.toString(),
      );
    }

    return data;
  }

  Future<Map<String, dynamic>> get(String path, {bool skipAuth = false}) =>
      request(path, method: 'GET', skipAuth: skipAuth);

  Future<Map<String, dynamic>> post(
    String path, {
    dynamic body,
    bool isFormData = false,
    bool skipAuth = false,
  }) =>
      request(path, method: 'POST', body: body, isFormData: isFormData, skipAuth: skipAuth);

  Future<Map<String, dynamic>> put(
    String path, {
    dynamic body,
    bool skipAuth = false,
  }) =>
      request(path, method: 'PUT', body: body, skipAuth: skipAuth);

  Future<Map<String, dynamic>> patch(
    String path, {
    dynamic body,
    bool skipAuth = false,
  }) =>
      request(path, method: 'PATCH', body: body, skipAuth: skipAuth);

  Future<Map<String, dynamic>> delete(
    String path, {
    dynamic body,
    bool skipAuth = false,
  }) =>
      request(path, method: 'DELETE', body: body, skipAuth: skipAuth);

  Future<Uint8List> downloadBytes(String path) async {
    final headers = <String, dynamic>{};
    if (_accessToken != null && _accessToken!.isNotEmpty) {
      headers['Authorization'] = 'Bearer $_accessToken';
    }
    final res = await _sendWithFallback<List<int>>(
      path,
      method: 'GET',
      headers: headers,
      responseType: ResponseType.bytes,
    );
    final status = res.statusCode ?? 500;
    if (status < 200 || status >= 300) {
      throw ApiError('Failed to download report.', status);
    }
    return Uint8List.fromList(res.data ?? const []);
  }

  /// Streams Server-Sent Events (SSE) for real-time Aria AI Chat responses.
  Stream<({String event, Map<String, dynamic> data})> streamSse(
    String path, {
    required Map<String, dynamic> body,
  }) async* {
    final headers = <String, dynamic>{
      'Content-Type': 'application/json',
      'Accept': 'text/event-stream',
      if (_accessToken != null && _accessToken!.isNotEmpty)
        'Authorization': 'Bearer $_accessToken',
    };

    final res = await _sendWithFallback<ResponseBody>(
      path,
      method: 'POST',
      data: body,
      headers: headers,
      responseType: ResponseType.stream,
    );

    final status = res.statusCode ?? 500;
    if (status < 200 || status >= 300 || res.data == null) {
      throw ApiError('SSE stream unavailable', status);
    }

    String buffer = '';
    await for (final chunk in res.data!.stream) {
      buffer += utf8.decode(chunk, allowMalformed: true);
      final frames = buffer.split('\n\n');
      buffer = frames.removeLast();
      for (final frame in frames) {
        final evMatch = RegExp(r'event:\s*(\S+)').firstMatch(frame);
        final dataMatch = RegExp(r'data:\s*([\s\S]+)').firstMatch(frame);
        if (dataMatch == null) continue;
        final evType = evMatch?.group(1) ?? 'token';
        try {
          final parsed = jsonDecode(dataMatch.group(1)!.trim());
          if (parsed is Map) {
            yield (event: evType, data: Map<String, dynamic>.from(parsed));
          }
        } catch (_) {}
      }
    }
  }
}
