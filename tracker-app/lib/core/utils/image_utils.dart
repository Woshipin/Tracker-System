import 'dart:convert';
import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:image/image.dart' as img;
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';

/// Adaptive receipt image compression matching frontend/src/lib/imageUtils.ts
/// (Keeps receipts sharp while targeting ~60-110 KB for Neon Postgres storage).
class AppImageUtils {
  static const int maxDataUrlChars = 150000;

  static Future<String> bytesToCompressedDataUrl(
    Uint8List bytes, {
    String fallbackMime = 'image/jpeg',
  }) async {
    if (bytes.isEmpty) return '';
    try {
      final decoded = img.decodeImage(bytes);
      if (decoded == null) {
        return 'data:$fallbackMime;base64,${base64Encode(bytes)}';
      }

      const attempts = [
        (dim: 960, q: 68),
        (dim: 960, q: 56),
        (dim: 800, q: 50),
        (dim: 680, q: 45),
      ];

      String best = 'data:$fallbackMime;base64,${base64Encode(bytes)}';
      for (final step in attempts) {
        final maxSide = decoded.width > decoded.height ? decoded.width : decoded.height;
        final resized = maxSide > step.dim
            ? img.copyResize(
                decoded,
                width: decoded.width >= decoded.height ? step.dim : null,
                height: decoded.height > decoded.width ? step.dim : null,
                interpolation: img.Interpolation.linear,
              )
            : decoded;
        final jpgBytes = Uint8List.fromList(img.encodeJpg(resized, quality: step.q));
        final candidate = 'data:image/jpeg;base64,${base64Encode(jpgBytes)}';
        if (candidate.length < best.length) {
          best = candidate;
        }
        if (best.length <= maxDataUrlChars) {
          return best;
        }
      }
      return best;
    } catch (_) {
      return 'data:$fallbackMime;base64,${base64Encode(bytes)}';
    }
  }

  static Uint8List? decodeDataUrl(String? src) {
    if (src == null || src.isEmpty) return null;
    try {
      final idx = src.indexOf('base64,');
      final raw = idx >= 0 ? src.substring(idx + 7) : src;
      return base64Decode(raw);
    } catch (_) {
      return null;
    }
  }

  static Future<String?> saveAndShareBytes({
    required Uint8List bytes,
    required String fileName,
    String? mimeType,
  }) async {
    if (kIsWeb) return null;
    final dir = await getTemporaryDirectory();
    final safeName = fileName.replaceAll(RegExp(r'[^a-zA-Z0-9._-]+'), '_');
    final file = File('${dir.path}/$safeName');
    await file.writeAsBytes(bytes, flush: true);
    await SharePlus.instance.share(
      ShareParams(
        files: [XFile(file.path, mimeType: mimeType)],
        subject: safeName,
      ),
    );
    return file.path;
  }

  static Future<String?> downloadOrShareDataUrl(
    String dataUrl, {
    String baseName = 'document',
  }) async {
    final bytes = decodeDataUrl(dataUrl);
    if (bytes == null) return null;
    final mimeMatch = RegExp(r'^data:image/([a-zA-Z0-9+.-]+);base64,').firstMatch(dataUrl);
    final rawExt = (mimeMatch?.group(1) ?? 'jpg').toLowerCase();
    final ext = rawExt == 'jpeg' ? 'jpg' : rawExt;
    return saveAndShareBytes(
      bytes: bytes,
      fileName: '$baseName.$ext',
      mimeType: 'image/$rawExt',
    );
  }
}
