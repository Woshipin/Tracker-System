import 'dart:async';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/alert_provider.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../core/utils/image_utils.dart';
import 'ledger_ui.dart';

/// Unified AI Document Scan Modal (Expense & Income) replicating AiDocumentScanModal.tsx:
/// - Upload from Camera, Gallery, or Files (JPG/PNG/WebP/PDF)
/// - Live scanning progress bar & disabled controls while scanning
/// - Editable preview cards with Items Line, per-item Tax/Extra Charge toggles, Notes & Delete
/// - Batch Submit to PostgreSQL (supports custom override callback for Group Trips)
Future<void> showAiDocumentScanModal({
  required BuildContext context,
  required String mode, // 'expense' | 'income'
  required String currency,
  required List<String> categories,
  List<String> paymentMethods = const ['cash', 'card', 'duitnow', 'bank_transfer', 'e_wallet'],
  required Future<void> Function() onQuotaUpdated,
  required Future<void> Function() onSubmitted,
  Future<void> Function(Map<String, dynamic> payload)? onSubmitExpenseOverride,
}) {
  return showLedgerModal(
    context: context,
    title: 'AI Document Scan',
    subtitle: mode == 'expense'
        ? 'Upload receipt or invoice image(s), review & edit extracted expense data, then submit to database.'
        : 'Upload payslip, sales receipt, or transfer slip image(s), review & edit extracted income data, then submit.',
    fullScreen: true,
    builder: (ctx) => _AiDocumentScanBody(
      mode: mode,
      currency: currency,
      categories: categories.isNotEmpty
          ? categories
          : (mode == 'expense'
              ? const ['dining', 'groceries', 'transport', 'shopping', 'utilities', 'other']
              : const ['salary', 'sales', 'freelance', 'investment', 'other']),
      paymentMethods: paymentMethods.isNotEmpty
          ? paymentMethods
          : const ['cash', 'card', 'duitnow', 'bank_transfer', 'e_wallet'],
      onQuotaUpdated: onQuotaUpdated,
      onSubmitted: onSubmitted,
      onSubmitExpenseOverride: onSubmitExpenseOverride,
    ),
  );
}

class _ScanDraft {
  String id;
  String name;
  String category;
  String reference;
  String date;
  String time;
  String paymentMethod;
  String currency;
  String taxReliefCategory;
  double originalTotalPrice;
  double taxRate;
  double totalTax;
  String extraChargeType; // 'fixed' | 'percent'
  double extraChargeValue;
  double extraChargeAmount;
  double totalPrice;
  String notes;
  String documentImage;
  List<Map<String, dynamic>> itemsLine;
  bool expanded = true;

  _ScanDraft({
    required this.id,
    required this.name,
    required this.category,
    this.reference = '',
    required this.date,
    this.time = '',
    this.paymentMethod = 'cash',
    required this.currency,
    this.taxReliefCategory = 'none',
    this.originalTotalPrice = 0,
    this.taxRate = 0,
    this.totalTax = 0,
    this.extraChargeType = 'fixed',
    this.extraChargeValue = 0,
    this.extraChargeAmount = 0,
    this.totalPrice = 0,
    this.notes = '',
    this.documentImage = '',
    required this.itemsLine,
  });

  void recalcExpense() {
    final validLines = itemsLine
        .where((it) => (it['items_name'] ?? '').toString().trim().isNotEmpty)
        .toList();
    if (validLines.isNotEmpty) {
      originalTotalPrice = double.parse(validLines
          .fold<double>(
              0,
              (s, it) =>
                  s +
                  AppFormat.toDouble(it['quantity'], 1).clamp(1, 99999) *
                      AppFormat.toDouble(it['original_price']))
          .toStringAsFixed(2));
    }
    final taxableSub = validLines.isNotEmpty
        ? validLines
            .where((it) => it['apply_tax'] != false)
            .fold<double>(
                0,
                (s, it) =>
                    s +
                    AppFormat.toDouble(it['quantity'], 1).clamp(1, 99999) *
                        AppFormat.toDouble(it['original_price']))
        : originalTotalPrice;
    final extraSub = validLines.isNotEmpty
        ? validLines
            .where((it) => it['apply_extra_charge'] != false)
            .fold<double>(
                0,
                (s, it) =>
                    s +
                    AppFormat.toDouble(it['quantity'], 1).clamp(1, 99999) *
                        AppFormat.toDouble(it['original_price']))
        : originalTotalPrice;
    final hasAnyExtra =
        validLines.isEmpty || validLines.any((it) => it['apply_extra_charge'] != false);

    extraChargeAmount = !hasAnyExtra
        ? 0
        : extraChargeType == 'percent'
            ? double.parse(((extraSub * extraChargeValue) / 100).toStringAsFixed(2))
            : double.parse(extraChargeValue.toStringAsFixed(2));

    if (validLines.isNotEmpty) {
      final lineTaxSum = validLines
          .where((it) => it['apply_tax'] != false)
          .fold<double>(0, (s, it) => s + AppFormat.toDouble(it['tax']));
      totalTax = lineTaxSum > 0
          ? double.parse(lineTaxSum.toStringAsFixed(2))
          : (taxRate > 0 ? double.parse(((taxableSub * taxRate) / 100).toStringAsFixed(2)) : 0);
    } else if (taxRate > 0) {
      totalTax = double.parse(((originalTotalPrice * taxRate) / 100).toStringAsFixed(2));
    }

    totalPrice = double.parse((originalTotalPrice + extraChargeAmount + totalTax).toStringAsFixed(2));
  }
}

class _AiDocumentScanBody extends StatefulWidget {
  final String mode;
  final String currency;
  final List<String> categories;
  final List<String> paymentMethods;
  final Future<void> Function() onQuotaUpdated;
  final Future<void> Function() onSubmitted;
  final Future<void> Function(Map<String, dynamic> payload)? onSubmitExpenseOverride;

  const _AiDocumentScanBody({
    required this.mode,
    required this.currency,
    required this.categories,
    required this.paymentMethods,
    required this.onQuotaUpdated,
    required this.onSubmitted,
    this.onSubmitExpenseOverride,
  });

  @override
  State<_AiDocumentScanBody> createState() => _AiDocumentScanBodyState();
}

class _AiDocumentScanBodyState extends State<_AiDocumentScanBody> {
  final ImagePicker _picker = ImagePicker();
  final List<_ScanDraft> _drafts = [];

  bool _scanning = false;
  double _scanProgress = 0;
  String _scanStage = '';
  String _scanFileName = '';
  bool _submitting = false;
  String _rowError = '';

  bool get _isBusy => _scanning || _submitting;

  Future<void> _pickAndScanFromCamera() async {
    if (_isBusy) return;
    final photo = await _picker.pickImage(source: ImageSource.camera, imageQuality: 88);
    if (photo == null) return;
    final bytes = await photo.readAsBytes();
    await _scanFiles([(name: photo.name, bytes: bytes, isImage: true)]);
  }

  Future<void> _pickAndScanFromGallery() async {
    if (_isBusy) return;
    final photos = await _picker.pickMultiImage(imageQuality: 88);
    if (photos.isEmpty) return;
    final files = <({String name, Uint8List bytes, bool isImage})>[];
    for (final x in photos) {
      files.add((name: x.name, bytes: await x.readAsBytes(), isImage: true));
    }
    await _scanFiles(files);
  }

  Future<void> _pickAndScanDocuments() async {
    if (_isBusy) return;
    final picked = await FilePicker.pickFiles(
      type: FileType.custom,
      allowedExtensions: ['jpg', 'jpeg', 'png', 'webp', 'pdf'],
    );
    if (picked.isEmpty) return;
    final files = <({String name, Uint8List bytes, bool isImage})>[];
    for (final f in picked) {
      final data = await f.readAsBytes();
      if (data.isEmpty) continue;
      final isImg = !(f.extension?.toLowerCase() == 'pdf');
      files.add((name: f.name, bytes: data, isImage: isImg));
    }
    if (files.isNotEmpty) await _scanFiles(files);
  }

  Future<void> _scanFiles(List<({String name, Uint8List bytes, bool isImage})> files) async {
    if (files.isEmpty || _isBusy) return;
    setState(() {
      _scanning = true;
      _rowError = '';
      _scanProgress = 6;
      _scanStage = 'Preparing document...';
    });

    Timer? timer;
    int okCount = 0;

    try {
      for (int i = 0; i < files.length; i++) {
        final f = files[i];
        final basePct = (i / files.length) * 100;
        final span = 100 / files.length;
        final maxInFlight = basePct + span * 0.9;

        if (!mounted) return;
        setState(() {
          _scanFileName = '${i + 1}/${files.length} · ${f.name}';
          _scanStage = 'Compressing & preparing image...';
          _scanProgress = (basePct + span * 0.14).clamp(6, 99);
        });

        final compressed = f.isImage
            ? await AppImageUtils.bytesToCompressedDataUrl(f.bytes)
            : '';

        final formData = FormData.fromMap({
          'file': MultipartFile.fromBytes(f.bytes, filename: f.name),
          'autoSave': 'false',
        });

        if (mounted) {
          setState(() {
            _scanStage = 'Analyzing document with AI OCR...';
            _scanProgress = (basePct + span * 0.3).clamp(10, 99);
          });
        }

        final startedAt = DateTime.now();
        timer?.cancel();
        timer = Timer.periodic(const Duration(milliseconds: 350), (_) {
          if (!mounted) return;
          final elapsed = DateTime.now().difference(startedAt).inSeconds;
          setState(() {
            if (elapsed > 7) {
              _scanStage = 'Finalizing items, taxes, and sectioned notes...';
            } else if (elapsed > 3) {
              _scanStage = 'Extracting line items, totals, and extra details...';
            }
            if (_scanProgress < maxInFlight) {
              final step = ((maxInFlight - _scanProgress) * 0.12).clamp(0.7, 5.0);
              _scanProgress = (_scanProgress + step).clamp(0, maxInFlight);
            }
          });
        });

        final endpoint = widget.mode == 'expense' ? '/expenses/ai-scan' : '/income/ai-scan';
        final res = await ApiClient.instance.request(
          endpoint,
          method: 'POST',
          body: formData,
          isFormData: true,
        );
        timer.cancel();

        final ext = (res['extracted'] is Map)
            ? Map<String, dynamic>.from(res['extracted'] as Map)
            : <String, dynamic>{};
        final docImg = compressed.isNotEmpty
            ? compressed
            : (ext['document_image']?.toString() ?? '');

        if (widget.mode == 'expense') {
          final rawLines = (ext['items_line'] as List?) ?? [];
          final lines = rawLines.whereType<Map>().map((m) {
            final unit = AppFormat.toDouble(m['unit_price'] ?? m['original_price']);
            return <String, dynamic>{
              'items_name': (m['items_name'] ?? m['item_name'] ?? '').toString().trim(),
              'quantity': AppFormat.toInt(m['quantity'], 1).clamp(1, 99999),
              'unit_price': unit,
              'original_price': AppFormat.toDouble(m['original_price'] ?? unit),
              'tax': AppFormat.toDouble(m['tax']),
              'total_price': AppFormat.toDouble(m['total_price']),
              'apply_tax': m['apply_tax'] != false,
              'apply_extra_charge': m['apply_extra_charge'] != false,
            };
          }).toList();

          final draft = _ScanDraft(
            id: 'scan_${DateTime.now().microsecondsSinceEpoch}_$i',
            name: (ext['items_name'] ?? ext['item_name'] ?? f.name.replaceAll(RegExp(r'\.[^.]+$'), ''))
                .toString()
                .trim(),
            category: (ext['category'] ?? widget.categories.first).toString().toLowerCase(),
            date: (ext['date'] ?? AppFormat.todayIso()).toString(),
            time: (ext['time'] ?? '').toString(),
            paymentMethod: (ext['payment_method'] ?? widget.paymentMethods.first).toString().toLowerCase(),
            currency: (ext['currency'] ?? widget.currency).toString().toUpperCase(),
            taxReliefCategory: (ext['tax_relief_category'] ?? 'none').toString(),
            originalTotalPrice: AppFormat.toDouble(ext['original_total_price']),
            taxRate: AppFormat.toDouble(ext['tax_rate']),
            totalTax: AppFormat.toDouble(ext['total_tax']),
            extraChargeType:
                (ext['extra_charge_type']?.toString().toLowerCase() == 'percent') ? 'percent' : 'fixed',
            extraChargeValue: AppFormat.toDouble(ext['extra_charge_value'] ?? ext['extra_charge_amount']),
            extraChargeAmount: AppFormat.toDouble(ext['extra_charge_amount']),
            totalPrice: AppFormat.toDouble(ext['total_price']),
            notes: (ext['notes'] ?? '').toString(),
            documentImage: docImg,
            itemsLine: lines,
          )..recalcExpense();

          if (mounted) setState(() => _drafts.add(draft));
        } else {
          final amt = AppFormat.toDouble(ext['total_amount']);
          final draft = _ScanDraft(
            id: 'scan_${DateTime.now().microsecondsSinceEpoch}_$i',
            name: (ext['income_name'] ?? f.name.replaceAll(RegExp(r'\.[^.]+$'), '')).toString().trim(),
            category: (ext['category'] ?? widget.categories.first).toString().toLowerCase(),
            reference: (ext['reference'] ?? '').toString().toUpperCase(),
            date: (ext['date'] ?? AppFormat.todayIso()).toString(),
            time: (ext['time'] ?? '').toString(),
            currency: (ext['currency'] ?? widget.currency).toString().toUpperCase(),
            originalTotalPrice: amt,
            totalTax: AppFormat.toDouble(ext['total_tax']),
            totalPrice: amt,
            notes: (ext['notes'] ?? '').toString(),
            documentImage: docImg,
            itemsLine: [],
          );
          if (mounted) setState(() => _drafts.add(draft));
        }

        okCount++;
        if (mounted) setState(() => _scanProgress = ((i + 1) / files.length) * 100);
      }

      if (okCount > 0 && mounted) {
        context.read<AlertProvider>().showSuccess(
              'AI Document Scan Ready',
              'Extracted $okCount document(s). Review, edit, or delete before submitting.',
            );
        await widget.onQuotaUpdated();
      }
    } catch (e) {
      if (mounted) {
        context.read<AlertProvider>().showError('AI Document Scan Failed', e.toString());
      }
    } finally {
      timer?.cancel();
      if (mounted) {
        setState(() {
          _scanning = false;
          _scanProgress = 0;
          _scanStage = '';
          _scanFileName = '';
        });
      }
    }
  }

  Future<void> _submitAll() async {
    if (_submitting || _drafts.isEmpty) return;
    setState(() => _rowError = '');

    for (int i = 0; i < _drafts.length; i++) {
      final d = _drafts[i];
      if (d.name.trim().isEmpty || d.date.isEmpty || d.totalPrice <= 0) {
        setState(() {
          _rowError =
              'Document #${i + 1} requires a valid Name, Date, and Total greater than 0.';
        });
        return;
      }
    }

    setState(() => _submitting = true);
    final failed = <_ScanDraft>[];
    int savedCount = 0;

    try {
      for (final d in _drafts) {
        try {
          if (widget.mode == 'expense') {
            final validLines = d.itemsLine
                .where((it) => (it['items_name'] ?? '').toString().trim().isNotEmpty)
                .map((it) => {
                      'items_name': it['items_name'].toString().trim().toLowerCase(),
                      'quantity': AppFormat.toInt(it['quantity'], 1).clamp(1, 99999),
                      'unit_price': AppFormat.toDouble(it['original_price']),
                      'original_price': AppFormat.toDouble(it['original_price']),
                      'tax': it['apply_tax'] == false ? 0 : AppFormat.toDouble(it['tax']),
                      'total_price': AppFormat.toDouble(it['total_price']),
                      'apply_tax': it['apply_tax'] != false,
                      'apply_extra_charge': it['apply_extra_charge'] != false,
                    })
                .toList();
            final payload = {
              'items_name': d.name.trim().toLowerCase(),
              'category': d.category.toLowerCase(),
              'date': d.date,
              'time': d.time.trim(),
              'payment_method': d.paymentMethod.toLowerCase(),
              'entry_source': 'ai_scan',
              'currency': d.currency,
              'tax_relief_category': d.taxReliefCategory,
              'original_total_price': d.originalTotalPrice,
              'tax_rate': d.taxRate,
              'total_tax': d.totalTax,
              'extra_charge_type': d.extraChargeType,
              'extra_charge_value': d.extraChargeValue,
              'extra_charge_amount': d.extraChargeAmount,
              'total_price': d.totalPrice,
              'notes': d.notes.trim(),
              'document_image': d.documentImage,
              'items_line': validLines,
            };
            if (widget.onSubmitExpenseOverride != null) {
              await widget.onSubmitExpenseOverride!(payload);
            } else {
              await ApiClient.instance.request('/expenses', method: 'POST', body: payload);
            }
          } else {
            final payload = {
              'income_name': d.name.trim().toLowerCase(),
              'category': d.category.toLowerCase(),
              'reference': d.reference.trim().toLowerCase(),
              'date': d.date,
              'time': d.time.trim().isNotEmpty ? d.time.trim() : AppFormat.nowTimeIso(),
              'original_total_price': d.totalPrice,
              'total_tax': d.totalTax,
              'total_amount': d.totalPrice,
              'currency': d.currency,
              'entry_source': 'ai_scan',
              'notes': d.notes.trim(),
              'document_image': d.documentImage,
            };
            await ApiClient.instance.request('/income', method: 'POST', body: payload);
          }
          savedCount++;
        } catch (_) {
          failed.add(d);
        }
      }

      if (savedCount > 0) await widget.onSubmitted();
      if (!mounted) return;
      if (failed.isEmpty) {
        context.read<AlertProvider>().showSuccess(
              'Saved To Database',
              '$savedCount scanned record(s) saved successfully.',
            );
        Navigator.of(context).pop();
      } else {
        setState(() {
          _drafts
            ..clear()
            ..addAll(failed);
        });
        context.read<AlertProvider>().showError(
              'Partial Save',
              'Saved $savedCount record(s), but ${failed.length} failed. Please review and retry.',
            );
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // Upload toolbar
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: p.surfaceSubtle,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: p.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Icon(LucideIcons.image, size: 18, color: p.ink),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'Upload Document Image (JPG, PNG, WebP, PDF)',
                      style: AppTheme.display(color: p.ink, size: 13.5, weight: FontWeight.w700),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 4),
              Text(
                'AI extracts fields into editable cards below. Nothing is saved until you click Submit.',
                style: AppTheme.body(color: p.inkMuted, size: 11.5),
              ),
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  LedgerButton(
                    label: 'Take Photo',
                    icon: LucideIcons.camera,
                    loading: _scanning,
                    loadingText: 'Scanning...',
                    onPressed: _isBusy ? null : _pickAndScanFromCamera,
                  ),
                  LedgerButton(
                    label: 'Gallery',
                    icon: LucideIcons.image,
                    variant: LedgerButtonVariant.secondary,
                    onPressed: _isBusy ? null : _pickAndScanFromGallery,
                  ),
                  LedgerButton(
                    label: 'PDF / Files',
                    icon: LucideIcons.upload,
                    variant: LedgerButtonVariant.secondary,
                    onPressed: _isBusy ? null : _pickAndScanDocuments,
                  ),
                ],
              ),
              if (_scanning) ...[
                const SizedBox(height: 12),
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: p.indigoBg,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: p.indigoBorder),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Text(
                              'Scanning $_scanFileName',
                              style: AppTheme.body(
                                color: p.indigo,
                                size: 12,
                                weight: FontWeight.w700,
                              ),
                            ),
                          ),
                          Text(
                            '${_scanProgress.round()}%',
                            style: AppTheme.mono(color: p.indigo, size: 12),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      ClipRRect(
                        borderRadius: BorderRadius.circular(999),
                        child: LinearProgressIndicator(
                          value: (_scanProgress / 100).clamp(0.04, 1.0),
                          minHeight: 7,
                          backgroundColor: p.border,
                          valueColor: AlwaysStoppedAnimation<Color>(p.indigo),
                        ),
                      ),
                      const SizedBox(height: 5),
                      Text(_scanStage, style: AppTheme.body(color: p.indigo, size: 11)),
                    ],
                  ),
                ),
              ],
            ],
          ),
        ),
        if (_rowError.isNotEmpty) ...[
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: p.redBg,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: p.redBorder),
            ),
            child: Text(_rowError, style: AppTheme.body(color: p.red, size: 12, weight: FontWeight.w600)),
          ),
        ],
        const SizedBox(height: 14),

        if (_drafts.isEmpty)
          Container(
            padding: const EdgeInsets.symmetric(vertical: 38, horizontal: 16),
            decoration: BoxDecoration(
              color: p.surface,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: p.borderStrong),
            ),
            child: Column(
              children: [
                Text(
                  'No Document Scanned Yet',
                  style: AppTheme.display(color: p.ink, size: 14, weight: FontWeight.w700),
                ),
                const SizedBox(height: 6),
                Text(
                  'Tap Take Photo, Gallery, or PDF / Files above to scan your document. Extracted records appear here for direct editing.',
                  textAlign: TextAlign.center,
                  style: AppTheme.body(color: p.inkMuted, size: 12),
                ),
              ],
            ),
          )
        else
          ..._drafts.asMap().entries.map((entry) {
            final idx = entry.key;
            final d = entry.value;
            final catOptions = {...widget.categories, d.category}.toList();
            final pmOptions = {...widget.paymentMethods, d.paymentMethod}.toList();

            return Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: LedgerCard(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        LedgerBadge(text: '#${idx + 1}'),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            d.name.isEmpty ? 'Untitled Document' : d.name,
                            style: AppTheme.display(color: p.ink, size: 13.5, weight: FontWeight.w700),
                          ),
                        ),
                        LedgerBadge(
                          text: AppFormat.currency(d.totalPrice, d.currency),
                          bg: p.emeraldBg,
                          fg: p.emerald,
                          border: p.emeraldBorder,
                        ),
                        const SizedBox(width: 6),
                        IconButton(
                          onPressed: _isBusy ? null : () => setState(() => _drafts.removeAt(idx)),
                          icon: Icon(LucideIcons.trash2, size: 16, color: p.red),
                          visualDensity: VisualDensity.compact,
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    const LedgerFieldLabel('Name *'),
                    TextFormField(
                      initialValue: d.name,
                      onChanged: (v) => setState(() => d.name = v),
                      style: AppTheme.body(color: p.ink, size: 12.5),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const LedgerFieldLabel('Category'),
                              LedgerDropdown<String>(
                                value: d.category,
                                items: catOptions
                                    .map((c) => DropdownMenuItem(value: c, child: Text(c)))
                                    .toList(),
                                onChanged: (v) {
                                  if (v != null) setState(() => d.category = v);
                                },
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const LedgerFieldLabel('Date *'),
                              LedgerDateField(
                                value: d.date,
                                onChanged: (v) => setState(() => d.date = v),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              LedgerFieldLabel(widget.mode == 'expense'
                                  ? 'Subtotal (${d.currency})'
                                  : 'Total Amount (${d.currency}) *'),
                              TextFormField(
                                initialValue: (widget.mode == 'expense'
                                        ? d.originalTotalPrice
                                        : d.totalPrice)
                                    .toStringAsFixed(2),
                                keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                onChanged: (v) {
                                  final n = double.tryParse(v) ?? 0;
                                  setState(() {
                                    if (widget.mode == 'expense') {
                                      d.originalTotalPrice = n;
                                      d.recalcExpense();
                                    } else {
                                      d.totalPrice = n;
                                      d.originalTotalPrice = n;
                                    }
                                  });
                                },
                                style: AppTheme.mono(color: p.ink, size: 12.5),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(width: 10),
                        if (widget.mode == 'expense')
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const LedgerFieldLabel('Payment Method'),
                                LedgerDropdown<String>(
                                  value: d.paymentMethod,
                                  items: pmOptions
                                      .map((pm) => DropdownMenuItem(value: pm, child: Text(pm)))
                                      .toList(),
                                  onChanged: (v) {
                                    if (v != null) setState(() => d.paymentMethod = v);
                                  },
                                ),
                              ],
                            ),
                          )
                        else
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const LedgerFieldLabel('Reference'),
                                TextFormField(
                                  initialValue: d.reference,
                                  onChanged: (v) => setState(() => d.reference = v),
                                  style: AppTheme.mono(color: p.ink, size: 12.5),
                                ),
                              ],
                            ),
                          ),
                      ],
                    ),
                    if (widget.mode == 'expense' && d.itemsLine.isNotEmpty) ...[
                      const SizedBox(height: 10),
                      Text(
                        'Items Line (${d.itemsLine.length})',
                        style: AppTheme.body(color: p.indigo, size: 12, weight: FontWeight.w700),
                      ),
                      const SizedBox(height: 6),
                      ...d.itemsLine.asMap().entries.map((le) {
                        final li = le.key;
                        final item = le.value;
                        return Container(
                          margin: const EdgeInsets.only(bottom: 6),
                          padding: const EdgeInsets.all(9),
                          decoration: BoxDecoration(
                            color: p.surfaceSubtle,
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: p.indigoBorder),
                          ),
                          child: Row(
                            children: [
                              Expanded(
                                child: Text(
                                  '${item['items_name']} ×${item['quantity']}  (${AppFormat.currency(item['total_price'], d.currency)})',
                                  style: AppTheme.body(color: p.ink, size: 12, weight: FontWeight.w600),
                                ),
                              ),
                              IconButton(
                                onPressed: () => setState(() {
                                  d.itemsLine.removeAt(li);
                                  d.recalcExpense();
                                }),
                                icon: Icon(LucideIcons.trash2, size: 14, color: p.red),
                                visualDensity: VisualDensity.compact,
                              ),
                            ],
                          ),
                        );
                      }),
                    ],
                    const SizedBox(height: 10),
                    const LedgerFieldLabel('Notes (Sectioned Extra Details)'),
                    TextFormField(
                      initialValue: d.notes,
                      maxLines: 4,
                      onChanged: (v) => d.notes = v,
                      style: AppTheme.body(color: p.ink, size: 12),
                    ),
                  ],
                ),
              ),
            );
          }),

        const SizedBox(height: 14),
        Row(
          mainAxisAlignment: MainAxisAlignment.end,
          children: [
            LedgerButton(
              label: 'Cancel',
              variant: LedgerButtonVariant.secondary,
              onPressed: _isBusy ? null : () => Navigator.of(context).pop(),
            ),
            const SizedBox(width: 10),
            LedgerButton(
              label: 'Submit (${_drafts.length})',
              icon: LucideIcons.circleCheck,
              loading: _submitting,
              loadingText: 'Saving...',
              onPressed: (_isBusy || _drafts.isEmpty) ? null : _submitAll,
            ),
          ],
        ),
      ],
    );
  }
}
