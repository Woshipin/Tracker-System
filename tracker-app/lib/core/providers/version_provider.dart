import 'dart:io' show File, Platform;
import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';
import 'package:url_launcher/url_launcher.dart';
import '../network/api_client.dart';

/// Manages Mobile App version (`Version 1.0.1`) & automatic update detection / download.
/// - Checks `/api/system/version` against [currentVersion].
/// - Lets users either update immediately on prompt OR defer and tap the Update icon
///   inside the `Version 1.0.1` section later.
class VersionProvider extends ChangeNotifier {
  static const String currentVersion = '1.0.1';

  String _latestVersion = currentVersion;
  String _releaseNotes = '';
  String _androidDownloadUrl = '';
  String _iosDownloadUrl = '';
  bool _hasUpdate = false;
  bool _checking = false;
  bool _updating = false;
  double _downloadProgress = 0.0;
  bool _dismissedForSession = false;
  String? _statusMessage;

  String get latestVersion => _latestVersion;
  String get releaseNotes => _releaseNotes;
  String get downloadUrl {
    if (!kIsWeb) {
      try {
        if (Platform.isIOS) return _iosDownloadUrl;
      } catch (_) {}
    }
    return _androidDownloadUrl;
  }

  bool get hasUpdate => _hasUpdate;
  bool get checking => _checking;
  bool get updating => _updating;
  double get downloadProgress => _downloadProgress;
  bool get shouldShowStartupPrompt => _hasUpdate && !_dismissedForSession;
  String? get statusMessage => _statusMessage;

  /// Semantic version comparison: -1 if a < b, 0 if equal, 1 if a > b.
  static int compareSemver(String a, String b) {
    final pa = a
        .replaceFirst(RegExp(r'^v', caseSensitive: false), '')
        .split('.')
        .map((e) => int.tryParse(e.trim()) ?? 0)
        .toList();
    final pb = b
        .replaceFirst(RegExp(r'^v', caseSensitive: false), '')
        .split('.')
        .map((e) => int.tryParse(e.trim()) ?? 0)
        .toList();
    final len = pa.length > pb.length ? pa.length : pb.length;
    for (var i = 0; i < (len < 3 ? 3 : len); i++) {
      final va = i < pa.length ? pa[i] : 0;
      final vb = i < pb.length ? pb[i] : 0;
      if (va < vb) return -1;
      if (va > vb) return 1;
    }
    return 0;
  }

  void dismissPromptForLater() {
    _dismissedForSession = true;
    notifyListeners();
  }

  Future<bool> checkForUpdate({bool resetDismissed = false}) async {
    if (_checking) return _hasUpdate;
    _checking = true;
    if (resetDismissed) _dismissedForSession = false;
    notifyListeners();

    try {
      final res = await ApiClient.instance.get('/system/version', skipAuth: true);
      final mob = res['mobile'] is Map ? Map<String, dynamic>.from(res['mobile'] as Map) : {};
      final latest = (mob['latestVersion'] ?? currentVersion).toString().trim();
      _latestVersion = latest.isNotEmpty ? latest : currentVersion;
      _releaseNotes = (mob['releaseNotes'] ?? '').toString().trim();
      _androidDownloadUrl = (mob['androidDownloadUrl'] ?? '').toString().trim();
      _iosDownloadUrl = (mob['iosDownloadUrl'] ?? '').toString().trim();
      _hasUpdate = compareSemver(currentVersion, _latestVersion) < 0;
      _statusMessage = _hasUpdate
          ? 'Version $_latestVersion is available.'
          : 'You are on the latest version (Version $currentVersion).';
      return _hasUpdate;
    } catch (_) {
      _statusMessage = 'Version $currentVersion (offline check skipped).';
      return false;
    } finally {
      _checking = false;
      notifyListeners();
    }
  }

  /// Automatically downloads the latest APK (with live progress) or opens the official release installer URL.
  Future<({bool ok, String message})> startUpdate() async {
    if (_updating) {
      return (ok: false, message: 'Update is already in progress.');
    }
    final url = downloadUrl;
    if (url.isEmpty) {
      return (ok: false, message: 'No update package URL configured on server.');
    }

    _updating = true;
    _downloadProgress = 0.0;
    notifyListeners();

    try {
      final isDirectApk = !kIsWeb &&
          Platform.isAndroid &&
          url.toLowerCase().contains('.apk');

      if (isDirectApk) {
        final dir = await getTemporaryDirectory();
        final filePath = '${dir.path}/tracker-system-v$_latestVersion.apk';
        final dio = Dio();
        await dio.download(
          url,
          filePath,
          onReceiveProgress: (received, total) {
            if (total > 0) {
              _downloadProgress = (received / total).clamp(0.0, 1.0);
              notifyListeners();
            }
          },
        );
        final apkFile = File(filePath);
        if (await apkFile.exists()) {
          await SharePlus.instance.share(
            ShareParams(
              files: [XFile(filePath, mimeType: 'application/vnd.android.package-archive')],
              text: 'Install Tracker System App v$_latestVersion',
            ),
          );
          return (
            ok: true,
            message: 'Downloaded v$_latestVersion APK. Tap to complete installation.',
          );
        }
      }

      final uri = Uri.tryParse(url);
      if (uri != null && await canLaunchUrl(uri)) {
        await launchUrl(uri, mode: LaunchMode.externalApplication);
        return (
          ok: true,
          message: 'Opening Tracker System App v$_latestVersion installer...',
        );
      }
      return (ok: false, message: 'Unable to open update URL: $url');
    } catch (e) {
      return (ok: false, message: 'Update failed: $e');
    } finally {
      _updating = false;
      _downloadProgress = 0.0;
      notifyListeners();
    }
  }
}
