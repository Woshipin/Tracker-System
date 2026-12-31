import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/alert_provider.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import 'ledger_ui.dart';

/// Full-screen Set Auto modal shared across Expense, Income & Budget modules,
/// replicating frontend/src/components/AutoScheduleModal.tsx.
Future<void> showAutoScheduleModal({
  required BuildContext context,
  required String moduleType, // 'expense' | 'income' | 'budget'
  VoidCallback? onChanged,
  double totalIncome = 0,
  double allocatedBudget = 0,
}) {
  final meta = switch (moduleType) {
    'income' => (
        title: 'Auto Income Schedules',
        subtitle: 'Manage recurring fixed salary or income streams with Start/End dates and Auto ON/OFF.',
      ),
    'budget' => (
        title: 'Auto Budget Schedules',
        subtitle: 'Automatically renew category budgets on schedule with optional Custom Income Override.',
      ),
    _ => (
        title: 'Auto Expense Schedules',
        subtitle: 'Manage recurring fixed expenses with Start/End dates and Auto ON/OFF control.',
      ),
  };

  return showLedgerModal(
    context: context,
    title: meta.title,
    subtitle: meta.subtitle,
    fullScreen: true,
    builder: (ctx) => _AutoScheduleBody(
      moduleType: moduleType,
      onChanged: onChanged,
      totalIncome: totalIncome,
      allocatedBudget: allocatedBudget,
    ),
  );
}

class _AutoScheduleBody extends StatefulWidget {
  final String moduleType;
  final VoidCallback? onChanged;
  final double totalIncome;
  final double allocatedBudget;

  const _AutoScheduleBody({
    required this.moduleType,
    this.onChanged,
    required this.totalIncome,
    required this.allocatedBudget,
  });

  @override
  State<_AutoScheduleBody> createState() => _AutoScheduleBodyState();
}

class _AutoScheduleBodyState extends State<_AutoScheduleBody> {
  final _searchCtrl = TextEditingController();
  final _nameCtrl = TextEditingController();
  final _amountCtrl = TextEditingController();
  final _alertPctCtrl = TextEditingController(text: '80');
  final _notesCtrl = TextEditingController();

  List<Map<String, dynamic>> _rules = [];
  bool _loading = true;
  bool _saving = false;
  bool _runningDue = false;
  String? _busyId;

  String _autoFilter = 'all'; // 'all' | 'auto' | 'manual'
  String _freqFilter = 'all';
  final String _fromDate = '';
  final String _toDate = '';

  bool _showForm = false;
  String? _editingId;
  late String _category;
  String _currency = 'MYR';
  String _paymentMethod = 'duitnow';
  String _frequency = 'monthly';
  String _startDate = AppFormat.todayIso();
  String _endDate = '';
  bool _autoEnabled = true;
  bool _isCustomBudget = false;

  List<String> _categories = [];
  List<String> _paymentMethods = ['duitnow', 'bank_transfer', 'card', 'e_wallet', 'cash'];
  List<String> _currencies = ['MYR', 'USD', 'SGD', 'EUR', 'GBP', 'JPY', 'CNY', 'THB'];

  @override
  void initState() {
    super.initState();
    _categories = widget.moduleType == 'income'
        ? ['salary', 'freelance', 'sales', 'investment', 'rental', 'bonus', 'other']
        : widget.moduleType == 'budget'
            ? ['all', 'dining', 'groceries', 'transport', 'utilities', 'housing', 'health', 'shopping', 'other']
            : ['dining', 'groceries', 'transport', 'utilities', 'housing', 'health', 'shopping', 'other'];
    _category = _categories.first;
    _loadMaster();
    _loadRules();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    _nameCtrl.dispose();
    _amountCtrl.dispose();
    _alertPctCtrl.dispose();
    _notesCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadMaster() async {
    final catMod = widget.moduleType == 'income' ? 'income' : 'expense';
    try {
      final results = await Future.wait([
        ApiClient.instance.request('/master/categories?module=$catMod').catchError((_) => <String, dynamic>{}),
        ApiClient.instance.request('/master/payment-methods').catchError((_) => <String, dynamic>{}),
        ApiClient.instance.request('/master/currencies').catchError((_) => <String, dynamic>{}),
      ]);
      if (!mounted) return;
      final cats = (results[0]['items'] as List?)
              ?.whereType<Map>()
              .map((c) => c['name'].toString().toLowerCase())
              .toList() ??
          [];
      final pms = (results[1]['items'] as List?)
              ?.whereType<Map>()
              .map((p) => p['name'].toString().toLowerCase())
              .toList() ??
          [];
      final curs = (results[2]['items'] as List?)
              ?.whereType<Map>()
              .map((c) => c['code'].toString().toUpperCase())
              .toList() ??
          [];
      setState(() {
        if (cats.isNotEmpty) {
          _categories = widget.moduleType == 'budget'
              ? ['all', ...cats.where((x) => x != 'all')]
              : cats;
          if (!_categories.contains(_category)) _category = _categories.first;
        }
        if (pms.isNotEmpty) {
          _paymentMethods = pms;
          if (!_paymentMethods.contains(_paymentMethod)) _paymentMethod = _paymentMethods.first;
        }
        if (curs.isNotEmpty) _currencies = curs;
      });
    } catch (_) {}
  }

  Future<void> _loadRules() async {
    setState(() => _loading = true);
    try {
      final params = <String, String>{'entry_type': widget.moduleType};
      if (_autoFilter != 'all') params['auto_create'] = _autoFilter;
      if (_freqFilter != 'all') params['frequency'] = _freqFilter;
      if (_searchCtrl.text.trim().isNotEmpty) params['search'] = _searchCtrl.text.trim();
      if (_fromDate.isNotEmpty) params['start_date'] = _fromDate;
      if (_toDate.isNotEmpty) params['end_date'] = _toDate;
      final qs = Uri(queryParameters: params).query;
      final res = await ApiClient.instance.request('/recurring?$qs');
      final list = ((res['rules'] as List?) ?? [])
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
      if (mounted) setState(() => _rules = list);
    } catch (e) {
      if (mounted) {
        context.read<AlertProvider>().showError('Load Auto Schedules Failed', e.toString());
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _resetForm() {
    _editingId = null;
    _nameCtrl.clear();
    _amountCtrl.clear();
    _alertPctCtrl.text = '80';
    _notesCtrl.clear();
    _category = _categories.first;
    _currency = 'MYR';
    _paymentMethod = _paymentMethods.first;
    _frequency = 'monthly';
    _startDate = AppFormat.todayIso();
    _endDate = '';
    _autoEnabled = true;
    _isCustomBudget = false;
  }

  void _openEdit(Map<String, dynamic> r) {
    setState(() {
      _editingId = r['id']?.toString();
      _nameCtrl.text = (r['rule_name'] ?? '').toString();
      _category = (r['category'] ?? _categories.first).toString();
      if (!_categories.contains(_category)) _categories.add(_category);
      _amountCtrl.text = AppFormat.toDouble(r['amount']).toString();
      _currency = (r['currency'] ?? 'MYR').toString();
      _paymentMethod = (r['payment_method'] ?? _paymentMethods.first).toString();
      if (!_paymentMethods.contains(_paymentMethod)) _paymentMethods.add(_paymentMethod);
      _frequency = (r['frequency'] ?? 'monthly').toString();
      _startDate = (r['start_date'] ?? r['next_run_date'] ?? AppFormat.todayIso()).toString();
      _endDate = (r['end_date'] ?? '').toString();
      _autoEnabled = r['auto_create'] == true && r['status'] == 'active';
      _alertPctCtrl.text = (r['alert_threshold_pct'] ?? 80).toString();
      _isCustomBudget = r['is_custom_budget'] == true;
      _notesCtrl.text = (r['notes'] ?? '').toString();
      _showForm = true;
    });
  }

  Future<void> _saveRule() async {
    final alert = context.read<AlertProvider>();
    final name = _nameCtrl.text.trim();
    final amt = double.tryParse(_amountCtrl.text.trim()) ?? 0;
    if (name.isEmpty) {
      alert.showError('Missing Name', 'Please enter a schedule name.');
      return;
    }
    if (amt <= 0) {
      alert.showError('Invalid Amount', 'Amount must be greater than 0.');
      return;
    }
    if (_endDate.isNotEmpty && _startDate.isNotEmpty && _endDate.compareTo(_startDate) < 0) {
      alert.showError('Invalid Date Range', 'End Date cannot be earlier than Start Date.');
      return;
    }
    if (widget.moduleType == 'budget' &&
        !_isCustomBudget &&
        widget.totalIncome > 0 &&
        amt > widget.totalIncome) {
      alert.showError(
        'Exceeds Total Income',
        'Auto Budget (MYR ${amt.toStringAsFixed(2)}) exceeds Total Income (MYR ${widget.totalIncome.toStringAsFixed(2)}). Enable Custom Budget Override to proceed.',
      );
      return;
    }

    setState(() => _saving = true);
    try {
      final payload = {
        'rule_name': name,
        'entry_type': widget.moduleType,
        'category': _category,
        'amount': amt,
        'currency': widget.moduleType == 'budget' ? 'MYR' : _currency,
        'payment_method': _paymentMethod,
        'frequency': _frequency,
        'start_date': _startDate.isNotEmpty ? _startDate : AppFormat.todayIso(),
        'end_date': _endDate.isNotEmpty ? _endDate : null,
        'next_run_date': _startDate.isNotEmpty ? _startDate : AppFormat.todayIso(),
        'auto_create': _autoEnabled,
        'status': _autoEnabled ? 'active' : 'paused',
        'alert_threshold_pct': int.tryParse(_alertPctCtrl.text.trim()) ?? 80,
        'is_custom_budget': widget.moduleType == 'budget' ? _isCustomBudget : false,
        'notes': _notesCtrl.text.trim(),
      };
      if (_editingId != null) {
        await ApiClient.instance.request('/recurring/$_editingId', method: 'PUT', body: payload);
        alert.showSuccess('Auto Schedule Updated', 'Your auto schedule has been saved.');
      } else {
        await ApiClient.instance.request('/recurring', method: 'POST', body: payload);
        alert.showSuccess('Auto Schedule Created', 'New auto schedule saved to database.');
      }
      if (mounted) {
        setState(() {
          _showForm = false;
          _resetForm();
        });
      }
      await _loadRules();
      widget.onChanged?.call();
    } catch (e) {
      alert.showError('Save Failed', e.toString());
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _toggleAuto(Map<String, dynamic> r) async {
    final id = r['id'].toString();
    final nextAuto = !(r['auto_create'] == true && r['status'] == 'active');
    setState(() => _busyId = id);
    try {
      await ApiClient.instance.request(
        '/recurring/$id',
        method: 'PUT',
        body: {'auto_create': nextAuto, 'status': nextAuto ? 'active' : 'paused'},
      );
      if (mounted) {
        context.read<AlertProvider>().showSuccess(
              nextAuto ? 'Auto Enabled' : 'Auto Paused',
              '${r['rule_name']} is now ${nextAuto ? 'Auto ON' : 'Auto OFF'}.',
            );
      }
      await _loadRules();
      widget.onChanged?.call();
    } catch (e) {
      if (mounted) context.read<AlertProvider>().showError('Update Failed', e.toString());
    } finally {
      if (mounted) setState(() => _busyId = null);
    }
  }

  Future<void> _runNow(Map<String, dynamic> r) async {
    final id = r['id'].toString();
    setState(() => _busyId = id);
    try {
      await ApiClient.instance.request('/recurring/$id/run-now', method: 'POST');
      if (mounted) {
        context.read<AlertProvider>().showSuccess(
              'Executed Now',
              'Generated ${widget.moduleType} record for ${r['rule_name']}.',
            );
      }
      await _loadRules();
      widget.onChanged?.call();
    } catch (e) {
      if (mounted) context.read<AlertProvider>().showError('Execution Failed', e.toString());
    } finally {
      if (mounted) setState(() => _busyId = null);
    }
  }

  Future<void> _runDue() async {
    setState(() => _runningDue = true);
    try {
      final res = await ApiClient.instance.request('/recurring/run-due', method: 'POST');
      if (mounted) {
        context.read<AlertProvider>().showSuccess(
              'Due Schedules Processed',
              res['message']?.toString() ?? 'Completed.',
            );
      }
      await _loadRules();
      widget.onChanged?.call();
    } catch (e) {
      if (mounted) context.read<AlertProvider>().showError('Run Due Failed', e.toString());
    } finally {
      if (mounted) setState(() => _runningDue = false);
    }
  }

  Future<void> _deleteRule(Map<String, dynamic> r) async {
    final ok = await showConfirmDeleteDialog(
      context: context,
      title: 'Delete Auto Schedule',
      message: 'Delete auto schedule "${r['rule_name']}"?',
      onConfirm: () async {
        await ApiClient.instance.request('/recurring/${r['id']}', method: 'DELETE');
      },
    );
    if (ok && mounted) {
      context.read<AlertProvider>().showSuccess('Deleted', 'Auto schedule removed.');
      await _loadRules();
      widget.onChanged?.call();
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final activeCount =
        _rules.where((r) => r['auto_create'] == true && r['status'] == 'active').length;
    final offCount = _rules.length - activeCount;
    final activeTotal = _rules
        .where((r) => r['auto_create'] == true && r['status'] == 'active')
        .fold<double>(0, (s, r) => s + AppFormat.toDouble(r['amount']));

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            LedgerButton(
              label: 'New Auto Rule',
              icon: LucideIcons.plus,
              onPressed: () => setState(() {
                _resetForm();
                _showForm = true;
              }),
            ),
            LedgerButton(
              label: 'Run Due Now',
              icon: LucideIcons.zap,
              variant: LedgerButtonVariant.secondary,
              loading: _runningDue,
              loadingText: 'Running...',
              onPressed: _runDue,
            ),
            LedgerButton(
              label: 'Refresh',
              icon: LucideIcons.refreshCw,
              variant: LedgerButtonVariant.secondary,
              onPressed: _loadRules,
            ),
          ],
        ),
        const SizedBox(height: 12),

        // Summary KPI cards
        GridView.count(
          crossAxisCount: 2,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          crossAxisSpacing: 10,
          mainAxisSpacing: 10,
          childAspectRatio: 2.1,
          children: [
            _miniStat(p, 'TOTAL SCHEDULES', '${_rules.length}', p.ink),
            _miniStat(p, 'AUTO ON (ACTIVE)', '$activeCount', p.emerald),
            _miniStat(p, 'AUTO OFF (PAUSED)', '$offCount', p.amber),
            _miniStat(p, 'ACTIVE TOTAL', AppFormat.currency(activeTotal, 'MYR'), p.ink),
          ],
        ),
        if (widget.moduleType == 'budget') ...[
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(11),
            decoration: BoxDecoration(
              color: p.indigoBg,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: p.indigoBorder),
            ),
            child: Text(
              'Total Income: ${AppFormat.currency(widget.totalIncome)} · Allocated Budgets: ${AppFormat.currency(widget.allocatedBudget)}',
              style: AppTheme.body(color: p.indigo, size: 12, weight: FontWeight.w600),
            ),
          ),
        ],

        if (_showForm) ...[
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: p.indigoBg,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: p.indigoBorder, width: 1.5),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  _editingId != null
                      ? 'Edit Auto Schedule'
                      : 'Add New Auto ${widget.moduleType.toUpperCase()}',
                  style: AppTheme.display(color: p.ink, size: 14, weight: FontWeight.w700),
                ),
                const SizedBox(height: 10),
                const LedgerFieldLabel('Schedule Name *'),
                TextField(controller: _nameCtrl, style: AppTheme.body(color: p.ink, size: 13)),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('Category *'),
                          LedgerDropdown<String>(
                            value: _category,
                            items: _categories
                                .map((c) => DropdownMenuItem(value: c, child: Text(c)))
                                .toList(),
                            onChanged: (v) {
                              if (v != null) setState(() => _category = v);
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
                          const LedgerFieldLabel('Amount *'),
                          TextField(
                            controller: _amountCtrl,
                            keyboardType: const TextInputType.numberWithOptions(decimal: true),
                            style: AppTheme.mono(color: p.ink, size: 13),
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
                          const LedgerFieldLabel('Frequency *'),
                          LedgerDropdown<String>(
                            value: _frequency,
                            items: const ['daily', 'weekly', 'monthly', 'yearly']
                                .map((f) => DropdownMenuItem(value: f, child: Text(f)))
                                .toList(),
                            onChanged: (v) {
                              if (v != null) setState(() => _frequency = v);
                            },
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 10),
                    if (widget.moduleType != 'budget')
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const LedgerFieldLabel('Currency'),
                            LedgerDropdown<String>(
                              value: _currency,
                              items: _currencies
                                  .map((c) => DropdownMenuItem(value: c, child: Text(c)))
                                  .toList(),
                              onChanged: (v) {
                                if (v != null) setState(() => _currency = v);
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
                            const LedgerFieldLabel('Alert Threshold (%)'),
                            TextField(
                              controller: _alertPctCtrl,
                              keyboardType: TextInputType.number,
                              style: AppTheme.mono(color: p.ink, size: 13),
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
                          const LedgerFieldLabel('Start Date *'),
                          LedgerDateField(
                            value: _startDate,
                            onChanged: (v) => setState(() => _startDate = v),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const LedgerFieldLabel('End Date (Optional)'),
                          LedgerDateField(
                            value: _endDate,
                            onChanged: (v) => setState(() => _endDate = v),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                CheckboxListTile(
                  value: _autoEnabled,
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  title: Text(
                    'Enable Auto Execution (Default: Auto ON)',
                    style: AppTheme.body(color: p.ink, size: 12, weight: FontWeight.w600),
                  ),
                  onChanged: (v) => setState(() => _autoEnabled = v ?? true),
                ),
                if (widget.moduleType == 'budget')
                  CheckboxListTile(
                    value: _isCustomBudget,
                    contentPadding: EdgeInsets.zero,
                    dense: true,
                    title: Text(
                      'Custom Budget Mode (Allow Exceeding Total Income)',
                      style: AppTheme.body(color: p.amber, size: 12, weight: FontWeight.w600),
                    ),
                    onChanged: (v) => setState(() => _isCustomBudget = v ?? false),
                  ),
                const LedgerFieldLabel('Notes'),
                TextField(controller: _notesCtrl, style: AppTheme.body(color: p.ink, size: 12.5)),
                const SizedBox(height: 12),
                Row(
                  mainAxisAlignment: MainAxisAlignment.end,
                  children: [
                    LedgerButton(
                      label: 'Cancel',
                      variant: LedgerButtonVariant.secondary,
                      onPressed: () => setState(() {
                        _showForm = false;
                        _resetForm();
                      }),
                    ),
                    const SizedBox(width: 8),
                    LedgerButton(
                      label: _editingId != null ? 'Save Changes' : 'Create Auto Schedule',
                      loading: _saving,
                      loadingText: 'Saving...',
                      onPressed: _saveRule,
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],

        const SizedBox(height: 12),
        // Filters inside modal
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            SizedBox(
              width: 170,
              child: TextField(
                controller: _searchCtrl,
                onSubmitted: (_) => _loadRules(),
                style: AppTheme.body(color: p.ink, size: 12),
                decoration: InputDecoration(
                  hintText: 'Search schedule...',
                  prefixIcon: Icon(LucideIcons.search, size: 14, color: p.inkMuted),
                ),
              ),
            ),
            SizedBox(
              width: 145,
              child: LedgerDropdown<String>(
                value: _autoFilter,
                items: const [
                  DropdownMenuItem(value: 'all', child: Text('Auto: All')),
                  DropdownMenuItem(value: 'auto', child: Text('Auto ON')),
                  DropdownMenuItem(value: 'manual', child: Text('Auto OFF')),
                ],
                onChanged: (v) {
                  if (v != null) {
                    setState(() => _autoFilter = v);
                    _loadRules();
                  }
                },
              ),
            ),
            SizedBox(
              width: 130,
              child: LedgerDropdown<String>(
                value: _freqFilter,
                items: const [
                  DropdownMenuItem(value: 'all', child: Text('Freq: All')),
                  DropdownMenuItem(value: 'daily', child: Text('Daily')),
                  DropdownMenuItem(value: 'weekly', child: Text('Weekly')),
                  DropdownMenuItem(value: 'monthly', child: Text('Monthly')),
                  DropdownMenuItem(value: 'yearly', child: Text('Yearly')),
                ],
                onChanged: (v) {
                  if (v != null) {
                    setState(() => _freqFilter = v);
                    _loadRules();
                  }
                },
              ),
            ),
          ],
        ),
        const SizedBox(height: 12),

        // Rules list
        if (_loading)
          const Padding(
            padding: EdgeInsets.all(24),
            child: Center(child: CircularProgressIndicator()),
          )
        else if (_rules.isEmpty)
          LedgerCard(
            padding: const EdgeInsets.all(28),
            child: Text(
              'No Auto Schedules Found. Tap "New Auto Rule" above to create one.',
              textAlign: TextAlign.center,
              style: AppTheme.body(color: p.inkMuted, size: 12.5),
            ),
          )
        else
          ..._rules.asMap().entries.map((entry) {
            final r = entry.value;
            final isOn = r['auto_create'] == true && r['status'] == 'active';
            final ran = r['already_ran_this_period'] == true;
            final id = r['id'].toString();

            return Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: LedgerCard(
                padding: const EdgeInsets.all(13),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                (r['rule_name'] ?? '').toString(),
                                style: AppTheme.display(
                                  color: p.ink,
                                  size: 13.5,
                                  weight: FontWeight.w700,
                                ),
                              ),
                              Text(
                                '${r['category']} · ${r['frequency']} · Next: ${r['next_run_date']}',
                                style: AppTheme.body(color: p.inkMuted, size: 11.5),
                              ),
                            ],
                          ),
                        ),
                        Text(
                          AppFormat.currency(r['amount'], (r['currency'] ?? 'MYR').toString()),
                          style: AppTheme.mono(color: p.ink, size: 13.5, weight: FontWeight.w800),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      '${r['start_date'] ?? r['next_run_date']} → ${r['end_date'] ?? 'Ongoing'}',
                      style: AppTheme.mono(color: p.inkSecondary, size: 11),
                    ),
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        InkWell(
                          borderRadius: BorderRadius.circular(999),
                          onTap: _busyId == id ? null : () => _toggleAuto(r),
                          child: LedgerBadge(
                            text: isOn ? 'Auto ON' : 'Auto OFF',
                            icon: isOn ? LucideIcons.circleCheck : LucideIcons.circlePause,
                            bg: isOn ? p.emeraldBg : p.amberBg,
                            fg: isOn ? p.emerald : p.amber,
                            border: isOn ? p.emeraldBorder : p.amberBorder,
                          ),
                        ),
                        LedgerButton(
                          label: ran ? 'Ran' : 'Run',
                          icon: LucideIcons.play,
                          variant: LedgerButtonVariant.secondary,
                          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                          fontSize: 11,
                          onPressed: (!isOn || ran || _busyId == id) ? null : () => _runNow(r),
                        ),
                        LedgerButton(
                          label: 'Edit',
                          icon: LucideIcons.pencil,
                          variant: LedgerButtonVariant.secondary,
                          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                          fontSize: 11,
                          onPressed: () => _openEdit(r),
                        ),
                        LedgerButton(
                          label: 'Delete',
                          icon: LucideIcons.trash2,
                          variant: LedgerButtonVariant.danger,
                          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                          fontSize: 11,
                          onPressed: () => _deleteRule(r),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            );
          }),
      ],
    );
  }

  Widget _miniStat(AppPalette p, String label, String value, Color valColor) {
    return LedgerCard(
      padding: const EdgeInsets.all(11),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Text(label, style: AppTheme.body(color: p.inkMuted, size: 10, weight: FontWeight.w700)),
          const SizedBox(height: 4),
          Text(
            value,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: AppTheme.display(color: valColor, size: 16, weight: FontWeight.w800),
          ),
        ],
      ),
    );
  }
}
