import 'dart:async';
import 'package:flutter/material.dart';

enum AlertVariant { success, error }

class AlertItem {
  final String id;
  final AlertVariant variant;
  final String title;
  final String message;

  const AlertItem({
    required this.id,
    required this.variant,
    required this.title,
    required this.message,
  });
}

/// Global toast alert stack mirroring frontend/src/components/AlertProvider.tsx.
class AlertProvider extends ChangeNotifier {
  final List<AlertItem> _alerts = [];
  final Map<String, Timer> _timers = {};

  List<AlertItem> get alerts => List.unmodifiable(_alerts);

  void showAlert(AlertVariant variant, String title, String message) {
    final id = '${DateTime.now().microsecondsSinceEpoch}-${_alerts.length}';
    final item = AlertItem(id: id, variant: variant, title: title, message: message);
    _alerts.insert(0, item);
    if (_alerts.length > 4) {
      final removed = _alerts.removeLast();
      _timers.remove(removed.id)?.cancel();
    }
    notifyListeners();

    _timers[id] = Timer(const Duration(milliseconds: 4600), () {
      dismiss(id);
    });
  }

  void showSuccess(String title, String message) {
    showAlert(AlertVariant.success, title, message);
  }

  void showError(String title, String message) {
    showAlert(AlertVariant.error, title, message);
  }

  void dismiss(String id) {
    _timers.remove(id)?.cancel();
    _alerts.removeWhere((a) => a.id == id);
    notifyListeners();
  }

  @override
  void dispose() {
    for (final timer in _timers.values) {
      timer.cancel();
    }
    _timers.clear();
    super.dispose();
  }
}
