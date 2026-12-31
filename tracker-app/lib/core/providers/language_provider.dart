import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../i18n/translations_data.dart';

enum AppLanguage { en, zh, ms }

/// Global trilingual translation provider (English / 简体中文 / Bahasa Melayu),
/// 100% synced with frontend/src/lib/translations.ts & LanguageProvider.tsx.
class LanguageProvider extends ChangeNotifier {
  static const String storageKey = 'tracker_app_language';

  AppLanguage _lang = AppLanguage.en;

  AppLanguage get lang => _lang;

  String get langCode {
    switch (_lang) {
      case AppLanguage.zh:
        return 'zh';
      case AppLanguage.ms:
        return 'ms';
      case AppLanguage.en:
        return 'en';
    }
  }

  Future<void> init() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getString(storageKey);
    if (saved == 'zh') {
      _lang = AppLanguage.zh;
    } else if (saved == 'ms') {
      _lang = AppLanguage.ms;
    } else {
      _lang = AppLanguage.en;
    }
    notifyListeners();
  }

  Future<void> setLang(AppLanguage next) async {
    if (_lang == next) return;
    _lang = next;
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(storageKey, langCode);
  }

  String t(String raw) {
    if (_lang == AppLanguage.en || raw.trim().isEmpty) return raw;
    final trimmed = raw.trim();
    final exact = kTranslationsMap[trimmed];
    if (exact != null) {
      final translated = exact[langCode];
      if (translated != null && translated.isNotEmpty) return translated;
    }

    // Dynamic pattern fallbacks matching web translateText
    final aiLeftMatch = RegExp(r'^AI Left:\s*(\d+)/(\d+)$').firstMatch(trimmed);
    if (aiLeftMatch != null) {
      final a = aiLeftMatch.group(1);
      final b = aiLeftMatch.group(2);
      return _lang == AppLanguage.zh ? '剩余 AI：$a/$b' : 'Baki AI: $a/$b';
    }

    final savedConvMatch = RegExp(r'^Saved Conversations \((\d+)\)$').firstMatch(trimmed);
    if (savedConvMatch != null) {
      final n = savedConvMatch.group(1);
      return _lang == AppLanguage.zh ? '已保存对话 ($n)' : 'Perbualan Disimpan ($n)';
    }

    final choosePlanMatch = RegExp(r'^Choose (.+)$').firstMatch(trimmed);
    if (choosePlanMatch != null) {
      final name = choosePlanMatch.group(1);
      return _lang == AppLanguage.zh ? '选择 $name' : 'Pilih $name';
    }

    final renewPlanMatch = RegExp(r'^Renew (.+)$').firstMatch(trimmed);
    if (renewPlanMatch != null) {
      final name = renewPlanMatch.group(1);
      return _lang == AppLanguage.zh ? '续费 $name' : 'Perbaharui $name';
    }

    final welcomeMatch = RegExp(r'^Welcome Back,\s*(.+)\.$').firstMatch(trimmed);
    if (welcomeMatch != null) {
      final name = welcomeMatch.group(1);
      return _lang == AppLanguage.zh ? '欢迎回来，$name。' : 'Selamat Kembali, $name.';
    }

    return raw;
  }
}
