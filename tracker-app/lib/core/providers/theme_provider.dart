import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Persisted Light / Dark ThemeMode provider (defaults to Dark Mode, matching web ThemeProvider).
class ThemeProvider extends ChangeNotifier {
  static const String storageKey = 'tracker_theme_mode';

  ThemeMode _themeMode = ThemeMode.dark;
  bool _redAlertBorderEnabled = true;

  ThemeMode get themeMode => _themeMode;
  bool get isDark => _themeMode == ThemeMode.dark;
  bool get redAlertBorderEnabled => _redAlertBorderEnabled;

  Future<void> init() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getString(storageKey);
    if (saved == 'light') {
      _themeMode = ThemeMode.light;
    } else {
      _themeMode = ThemeMode.dark;
    }
    _redAlertBorderEnabled = prefs.getString('tracker_notif_red_border') != '0';
    notifyListeners();
  }

  Future<void> setTheme(ThemeMode mode) async {
    _themeMode = mode;
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(storageKey, mode == ThemeMode.dark ? 'dark' : 'light');
  }

  Future<void> toggleTheme() async {
    await setTheme(isDark ? ThemeMode.light : ThemeMode.dark);
  }

  Future<void> setRedAlertBorderEnabled(bool enabled) async {
    _redAlertBorderEnabled = enabled;
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('tracker_notif_red_border', enabled ? '1' : '0');
  }
}
