import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/alert_provider.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../core/utils/image_utils.dart';
import '../../shared/widgets/ledger_ui.dart';
import '../../shared/widgets/preference_controls.dart';

/// Public DuitNow QR Split Payment screen mirroring frontend/src/app/pay/[token]/page.tsx.
class PublicPayScreen extends StatefulWidget {
  final String token;
  const PublicPayScreen({super.key, required this.token});

  @override
  State<PublicPayScreen> createState() => _PublicPayScreenState();
}

class _PublicPayScreenState extends State<PublicPayScreen> {
  final _noteCtrl = TextEditingController();
  Map<String, dynamic>? _data;
  bool _loading = true;
  bool _confirming = false;
  String _errorMsg = '';

  @override
  void initState() {
    super.initState();
    _loadBill();
  }

  @override
  void dispose() {
    _noteCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadBill() async {
    setState(() => _loading = true);
    try {
      final res = await ApiClient.instance.request('/splits/public/${widget.token}', skipAuth: true);
      if (mounted) {
        setState(() {
          _data = res;
          _errorMsg = '';
        });
      }
    } catch (e) {
      if (mounted) setState(() => _errorMsg = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _confirmPaid() async {
    if (_confirming) return;
    setState(() => _confirming = true);
    final alert = context.read<AlertProvider>();
    try {
      final res = await ApiClient.instance.request(
        '/splits/public/${widget.token}/confirm-paid',
        method: 'POST',
        skipAuth: true,
        body: {
          'payment_note':
              _noteCtrl.text.trim().isNotEmpty ? _noteCtrl.text.trim() : 'Paid via DuitNow QR',
        },
      );
      alert.showSuccess('Payment Confirmed', res['message']?.toString() ?? 'Notified owner.');
      await _loadBill();
    } catch (e) {
      alert.showError('Confirmation Failed', e.toString());
    } finally {
      if (mounted) setState(() => _confirming = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final split = _data?['split'] is Map ? Map<String, dynamic>.from(_data!['split'] as Map) : null;
    final qrBytes = AppImageUtils.decodeDataUrl(_data?['qr_data_url']?.toString());
    final itemsLine = ((split?['items_line'] as List?) ?? [])
        .whereType<Map>()
        .map((e) => Map<String, dynamic>.from(e))
        .toList();

    return Container(
      decoration: BoxDecoration(gradient: p.canvasGradient),
      child: Scaffold(
        backgroundColor: Colors.transparent,
        appBar: AppBar(
          title: const Text('DuitNow Shared Bill'),
          actions: const [
            Padding(
              padding: EdgeInsets.only(right: 10),
              child: Center(child: PreferenceControls(compact: true)),
            ),
          ],
        ),
        body: SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 500),
              child: LedgerCard(
                padding: const EdgeInsets.all(20),
                child: _loading
                    ? const Padding(
                        padding: EdgeInsets.symmetric(vertical: 40),
                        child: Center(child: CircularProgressIndicator()),
                      )
                    : _errorMsg.isNotEmpty || split == null
                        ? Column(
                            children: [
                              Icon(LucideIcons.receipt, size: 42, color: p.inkMuted),
                              const SizedBox(height: 10),
                              Text(
                                'Payment Link Unavailable',
                                style: AppTheme.display(color: p.ink, size: 17, weight: FontWeight.w700),
                              ),
                              const SizedBox(height: 6),
                              Text(_errorMsg, style: AppTheme.body(color: p.inkMuted, size: 12.5)),
                            ],
                          )
                        : Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          AppFormat.label(split['items_name']?.toString()),
                                          style: AppTheme.display(
                                            color: p.ink,
                                            size: 19,
                                            weight: FontWeight.w800,
                                          ),
                                        ),
                                        const SizedBox(height: 4),
                                        Text(
                                          'Requested by ${split['owner_name']} · For ${split['friend_name']} · ${AppFormat.date(split['payment_date']?.toString())}',
                                          style: AppTheme.body(color: p.inkMuted, size: 12),
                                        ),
                                      ],
                                    ),
                                  ),
                                  LedgerBadge(
                                    text: (split['status'] ?? 'unpaid').toString(),
                                    bg: split['status'] == 'paid' ? p.emeraldBg : p.amberBg,
                                    fg: split['status'] == 'paid' ? p.emerald : p.amber,
                                    border: split['status'] == 'paid' ? p.emeraldBorder : p.amberBorder,
                                  ),
                                ],
                              ),
                              const SizedBox(height: 16),
                              Container(
                                padding: const EdgeInsets.all(18),
                                decoration: BoxDecoration(
                                  color: p.surfaceSubtle,
                                  borderRadius: BorderRadius.circular(14),
                                  border: Border.all(color: p.border),
                                ),
                                child: Column(
                                  children: [
                                    Text(
                                      'Total Amount To Pay',
                                      style: AppTheme.body(color: p.inkMuted, size: 12, weight: FontWeight.w600),
                                    ),
                                    const SizedBox(height: 4),
                                    Text(
                                      AppFormat.currency(
                                        split['total_price'],
                                        (split['currency'] ?? 'MYR').toString(),
                                      ),
                                      style: AppTheme.display(color: p.ink, size: 28, weight: FontWeight.w800),
                                    ),
                                    if (qrBytes != null) ...[
                                      const SizedBox(height: 14),
                                      Container(
                                        padding: const EdgeInsets.all(10),
                                        decoration: BoxDecoration(
                                          color: Colors.white,
                                          borderRadius: BorderRadius.circular(14),
                                        ),
                                        child: Image.memory(qrBytes, width: 200, height: 200),
                                      ),
                                    ],
                                    const SizedBox(height: 12),
                                    Wrap(
                                      spacing: 8,
                                      crossAxisAlignment: WrapCrossAlignment.center,
                                      children: [
                                        Text(
                                          'DuitNow ID: ${_data?['duitnow_id'] ?? ''}',
                                          style: AppTheme.mono(color: p.ink, size: 12.5),
                                        ),
                                        LedgerButton(
                                          label: 'Copy',
                                          icon: LucideIcons.copy,
                                          variant: LedgerButtonVariant.secondary,
                                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                          fontSize: 11,
                                          onPressed: () {
                                            Clipboard.setData(
                                              ClipboardData(text: (_data?['duitnow_id'] ?? '').toString()),
                                            );
                                            context
                                                .read<AlertProvider>()
                                                .showSuccess('Copied', 'DuitNow ID Copied To Clipboard.');
                                          },
                                        ),
                                      ],
                                    ),
                                  ],
                                ),
                              ),
                              if (itemsLine.isNotEmpty) ...[
                                const SizedBox(height: 16),
                                const LedgerFieldLabel('Itemized Breakdown'),
                                ...itemsLine.map((it) => ListTile(
                                      dense: true,
                                      contentPadding: EdgeInsets.zero,
                                      title: Text(
                                        AppFormat.label(it['items_name']?.toString()),
                                        style: AppTheme.body(color: p.ink, size: 12.5, weight: FontWeight.w600),
                                      ),
                                      subtitle: Text(
                                        'Qty ${it['quantity']} × ${AppFormat.currency(it['original_price'], (split['currency'] ?? 'MYR').toString())}',
                                        style: AppTheme.body(color: p.inkMuted, size: 11.5),
                                      ),
                                      trailing: Text(
                                        AppFormat.currency(
                                          it['total_price'],
                                          (split['currency'] ?? 'MYR').toString(),
                                        ),
                                        style: AppTheme.mono(color: p.ink, size: 12.5),
                                      ),
                                    )),
                              ],
                              const SizedBox(height: 16),
                              if (split['status'] == 'paid')
                                Container(
                                  padding: const EdgeInsets.all(14),
                                  decoration: BoxDecoration(
                                    color: p.emeraldBg,
                                    borderRadius: BorderRadius.circular(12),
                                    border: Border.all(color: p.emeraldBorder),
                                  ),
                                  child: Text(
                                    'This Shared Bill Has Been Paid & Confirmed. Thank You!',
                                    textAlign: TextAlign.center,
                                    style: AppTheme.body(color: p.emerald, size: 12.5, weight: FontWeight.w700),
                                  ),
                                )
                              else ...[
                                const LedgerFieldLabel('Payment Reference / Note (Optional)'),
                                TextField(
                                  controller: _noteCtrl,
                                  style: AppTheme.body(color: p.ink, size: 13),
                                  decoration: const InputDecoration(hintText: 'e.g. DuitNow Ref #882311'),
                                ),
                                const SizedBox(height: 12),
                                LedgerButton(
                                  label: "I've Paid via DuitNow · Notify Owner",
                                  icon: LucideIcons.circleCheck,
                                  loading: _confirming,
                                  loadingText: 'Confirming Payment...',
                                  fullWidth: true,
                                  onPressed: _confirmPaid,
                                ),
                              ],
                            ],
                          ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
