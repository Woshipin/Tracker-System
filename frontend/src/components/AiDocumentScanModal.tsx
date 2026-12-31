/**
 * 文件说明：通用 AI Document Scan 弹窗组件（同时支持 Expense 与 Income）
 * 流程：上传单据图片 -> AI 仅提取预览（autoSave=false）-> 展示与主表字段一致的可编辑卡片/明细（零横向裁切，支持直接修改、单行 Tax/Extra Charge 开关与删除）-> 点击 Submit 批量写入数据库。
 */
'use client';

import React, { useRef, useState } from 'react';
import { Upload, Trash2, ChevronDown, ChevronUp, Plus, FileImage, CheckCircle2, Loader2 } from 'lucide-react';
import { Modal } from '@/components/Modal';
import { LoadingButton } from '@/components/LoadingButton';
import { apiRequest, withMinDelay } from '@/lib/api';
import { formatCurrency, formatLabel } from '@/lib/format';
import { fileToCompressedDataUrl } from '@/lib/imageUtils';
import { useAlert } from '@/components/AlertProvider';

export interface ScanLineItem {
  items_name: string;
  quantity: number | string;
  unit_price?: number | string | null;
  original_price: number | string;
  tax: number | string;
  total_price: number | string;
  apply_tax?: boolean;
  apply_extra_charge?: boolean;
}

export interface ScannedExpenseDraft {
  _draftId: string;
  _fileName: string;
  items_name: string;
  category: string;
  date: string;
  time: string;
  original_total_price: number | string;
  tax_rate: number | string;
  total_tax: number | string;
  extra_charge_type: 'percent' | 'fixed';
  extra_charge_value: number | string;
  extra_charge_amount: number;
  total_price: number;
  payment_method: string;
  entry_source: string;
  currency: string;
  tax_relief_category: string;
  notes: string;
  document_image: string;
  items_line: ScanLineItem[];
}

export interface ScannedIncomeDraft {
  _draftId: string;
  _fileName: string;
  income_name: string;
  category: string;
  reference: string;
  date: string;
  time: string;
  original_total_price: number;
  total_tax: number;
  total_amount: number | string;
  currency: string;
  entry_source: string;
  notes: string;
  document_image: string;
}

interface AiDocumentScanModalProps {
  open: boolean;
  mode: 'expense' | 'income';
  currency: string;
  categories: { id: string; name: string }[];
  paymentMethods?: { id: string; name: string }[];
  onClose: () => void;
  onQuotaUpdated: () => Promise<void>;
  onSubmitted: () => Promise<void>;
  onSubmitExpenseOverride?: (payload: any) => Promise<void>;
}

function makeDraftId() {
  return `scan_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

// 支出草稿实时重算（支持单行 apply_tax 与 apply_extra_charge 开关、Tax % 与 Extra Charge %/固定金额）
function recalcExpenseRow(row: ScannedExpenseDraft): ScannedExpenseDraft {
  const validLines = row.items_line.filter((it) => it.items_name.trim().length > 0);
  const orig =
    validLines.length > 0
      ? Number(
          validLines
            .reduce((s, it) => s + Math.max(1, Number(it.quantity || 1)) * Number(it.original_price || 0), 0)
            .toFixed(2)
        )
      : Math.max(0, Number(row.original_total_price || 0));

  const taxableSub =
    validLines.length > 0
      ? Number(
          validLines
            .filter((it) => it.apply_tax !== false)
            .reduce((s, it) => s + Math.max(1, Number(it.quantity || 1)) * Number(it.original_price || 0), 0)
            .toFixed(2)
        )
      : orig;

  const extraSub =
    validLines.length > 0
      ? Number(
          validLines
            .filter((it) => it.apply_extra_charge !== false)
            .reduce((s, it) => s + Math.max(1, Number(it.quantity || 1)) * Number(it.original_price || 0), 0)
            .toFixed(2)
        )
      : orig;

  const hasAnyExtra = validLines.length === 0 || validLines.some((it) => it.apply_extra_charge !== false);
  const extraVal = Math.max(0, Number(row.extra_charge_value || 0));
  const extraAmt = !hasAnyExtra
    ? 0
    : row.extra_charge_type === 'percent'
    ? Number(((extraSub * extraVal) / 100).toFixed(2))
    : Number(extraVal.toFixed(2));

  const lineTaxSum = Number(
    validLines
      .filter((it) => it.apply_tax !== false)
      .reduce((s, it) => s + Number(it.tax || 0), 0)
      .toFixed(2)
  );
  const taxRateNum = Math.max(0, Number(row.tax_rate || 0));
  const taxVal =
    validLines.length > 0
      ? lineTaxSum > 0
        ? lineTaxSum
        : taxRateNum > 0
        ? Number(((taxableSub * taxRateNum) / 100).toFixed(2))
        : 0
      : row.tax_rate !== '' && taxRateNum > 0
      ? Number(((orig * taxRateNum) / 100).toFixed(2))
      : Math.max(0, Number(row.total_tax || 0));

  return {
    ...row,
    original_total_price: validLines.length > 0 ? orig : row.original_total_price,
    total_tax: validLines.length > 0 ? taxVal : row.total_tax,
    extra_charge_amount: extraAmt,
    total_price: Number((orig + extraAmt + taxVal).toFixed(2)),
  };
}

function recalcIncomeRow(row: ScannedIncomeDraft): ScannedIncomeDraft {
  const amt = Math.max(0, Number(row.total_amount || 0));
  return {
    ...row,
    original_total_price: amt,
    total_tax: Number(row.total_tax || 0),
  };
}

export function AiDocumentScanModal({
  open,
  mode,
  currency,
  categories,
  paymentMethods = [],
  onClose,
  onQuotaUpdated,
  onSubmitted,
  onSubmitExpenseOverride,
}: AiDocumentScanModalProps) {
  const { showSuccess, showError } = useAlert();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [scanStage, setScanStage] = useState('');
  const [scanFileIndex, setScanFileIndex] = useState(0);
  const [scanFileTotal, setScanFileTotal] = useState(0);
  const [scanFileName, setScanFileName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [expenseRows, setExpenseRows] = useState<ScannedExpenseDraft[]>([]);
  const [incomeRows, setIncomeRows] = useState<ScannedIncomeDraft[]>([]);
  const [expandedRowIds, setExpandedRowIds] = useState<Record<string, boolean>>({});
  const [rowError, setRowError] = useState('');

  const rowsCount = mode === 'expense' ? expenseRows.length : incomeRows.length;
  const isBusy = scanning || submitting;

  const toggleExpand = (id: string) => {
    setExpandedRowIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleClose = () => {
    if (scanning || submitting) return;
    setRowError('');
    onClose();
  };

  // 1. 上传图片并调用 AI OCR 预览（autoSave=false，不直接写入数据库，带实时进度条与全按钮禁用锁）
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0 || scanning || submitting) return;
    setScanning(true);
    setRowError('');
    setScanFileTotal(files.length);
    setScanFileIndex(1);
    setScanProgress(5);
    setScanStage('Preparing document...');

    let successCount = 0;
    let progressTimer: ReturnType<typeof setInterval> | null = null;
    try {
      for (let fIdx = 0; fIdx < files.length; fIdx += 1) {
        const file = files[fIdx];
        const basePct = (fIdx / files.length) * 100;
        const spanPct = 100 / files.length;
        const maxInFlightPct = basePct + spanPct * 0.9;

        setScanFileIndex(fIdx + 1);
        setScanFileName(file.name);
        setScanStage('Compressing & preparing image...');
        setScanProgress(Math.max(5, Math.round(basePct + spanPct * 0.12)));

        const compressedImage = await fileToCompressedDataUrl(file).catch(() => '');
        const fd = new FormData();
        fd.append('file', file);
        fd.append('autoSave', 'false');

        setScanStage('Analyzing document with AI OCR...');
        setScanProgress(Math.round(basePct + spanPct * 0.28));

        const startedAt = Date.now();
        if (progressTimer) clearInterval(progressTimer);
        progressTimer = setInterval(() => {
          const elapsed = (Date.now() - startedAt) / 1000;
          if (elapsed > 7) {
            setScanStage('Finalizing items, taxes, and sectioned notes...');
          } else if (elapsed > 3) {
            setScanStage('Extracting line items, totals, and extra details...');
          }
          setScanProgress((prev) => {
            if (prev >= maxInFlightPct) return prev;
            const remaining = maxInFlightPct - prev;
            const step = Math.max(0.6, remaining * 0.12);
            return Math.min(maxInFlightPct, Number((prev + step).toFixed(1)));
          });
        }, 350);

        const endpoint = mode === 'expense' ? '/expenses/ai-scan' : '/income/ai-scan';
        const res = await apiRequest<{ extracted: any; message?: string }>(endpoint, {
          method: 'POST',
          body: fd,
          isFormData: true,
        });

        if (progressTimer) {
          clearInterval(progressTimer);
          progressTimer = null;
        }
        setScanProgress(Math.round(basePct + spanPct * 0.96));
        setScanStage('Building editable preview...');

        const ext = res.extracted || {};
        const finalDocImage = compressedImage || ext.document_image || '';

        if (mode === 'expense') {
          const mappedLines: ScanLineItem[] = Array.isArray(ext.items_line)
            ? ext.items_line.map((it: any) => ({
                items_name: String(it.items_name || it.item_name || '').trim(),
                quantity: Math.max(1, Math.round(Number(it.quantity || 1))),
                unit_price:
                  it.unit_price !== null && it.unit_price !== undefined
                    ? Number(it.unit_price)
                    : Number(it.original_price || 0),
                original_price: Number(it.original_price ?? it.unit_price ?? 0),
                tax: Number(it.tax || 0),
                total_price: Number(it.total_price || 0),
                apply_tax: it.apply_tax !== undefined ? Boolean(it.apply_tax) : true,
                apply_extra_charge: it.apply_extra_charge !== undefined ? Boolean(it.apply_extra_charge) : true,
              }))
            : [];

          const defaultCat = categories[0]?.name || 'other';
          const defaultPm = paymentMethods[0]?.name || 'cash';
          const extraType: 'percent' | 'fixed' =
            String(ext.extra_charge_type || 'fixed').toLowerCase() === 'percent' ? 'percent' : 'fixed';
          const extraVal = Number(ext.extra_charge_value ?? ext.extra_charge_amount ?? 0);

          const draft: ScannedExpenseDraft = recalcExpenseRow({
            _draftId: makeDraftId(),
            _fileName: file.name,
            items_name: String(ext.items_name || ext.item_name || file.name.replace(/\.[^.]+$/, '')).trim(),
            category: ext.category || defaultCat,
            date: ext.date || new Date().toISOString().slice(0, 10),
            time: ext.time || '',
            original_total_price: Number(ext.original_total_price || 0),
            tax_rate: ext.tax_rate ? Number(ext.tax_rate) : '',
            total_tax: Number(ext.total_tax || 0),
            extra_charge_type: extraType,
            extra_charge_value: extraVal > 0 ? extraVal : '',
            extra_charge_amount: Number(ext.extra_charge_amount || 0),
            total_price: Number(ext.total_price || 0),
            payment_method: ext.payment_method || defaultPm,
            entry_source: 'ai_scan',
            currency: ext.currency || currency || 'MYR',
            tax_relief_category: ext.tax_relief_category || 'none',
            notes: ext.notes || '',
            document_image: finalDocImage,
            items_line: mappedLines,
          });
          setExpenseRows((prev) => [...prev, draft]);
          setExpandedRowIds((prev) => ({ ...prev, [draft._draftId]: true }));
        } else {
          const defaultCat = categories[0]?.name || 'salary';
          const draft: ScannedIncomeDraft = recalcIncomeRow({
            _draftId: makeDraftId(),
            _fileName: file.name,
            income_name: String(ext.income_name || file.name.replace(/\.[^.]+$/, '')).trim(),
            category: ext.category || defaultCat,
            reference: ext.reference ? String(ext.reference).toUpperCase() : '',
            date: ext.date || new Date().toISOString().slice(0, 10),
            time: ext.time || '',
            original_total_price: Number(ext.original_total_price || 0),
            total_tax: Number(ext.total_tax || 0),
            total_amount: Number(ext.total_amount || 0),
            currency: ext.currency || currency || 'MYR',
            entry_source: 'ai_scan',
            notes: ext.notes || '',
            document_image: finalDocImage,
          });
          setIncomeRows((prev) => [...prev, draft]);
          setExpandedRowIds((prev) => ({ ...prev, [draft._draftId]: true }));
        }
        successCount += 1;
        setScanProgress(Math.round(((fIdx + 1) / files.length) * 100));
      }

      if (successCount > 0) {
        setScanProgress(100);
        setScanStage('Scan completed!');
        showSuccess(
          'AI Document Scan Ready',
          `Extracted ${successCount} document${successCount > 1 ? 's' : ''}. Review, edit, or delete before submitting.`
        );
        await onQuotaUpdated();
      }
    } catch (err: any) {
      showError('AI Document Scan Failed', err.message || 'Could not extract data from document.');
    } finally {
      if (progressTimer) clearInterval(progressTimer);
      setScanning(false);
      setScanProgress(0);
      setScanStage('');
      setScanFileIndex(0);
      setScanFileTotal(0);
      setScanFileName('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // 2. 更新 Expense 预览字段、Tax % 联动、明细行及单行 Tax/Extra 开关
  const updateExpenseField = (draftId: string, field: keyof ScannedExpenseDraft, value: string) => {
    setRowError('');
    setExpenseRows((prev) =>
      prev.map((row) => {
        if (row._draftId !== draftId) return row;
        if (field === 'tax_rate') {
          const rateNum = Math.max(0, Number(value || 0));
          const updatedLines = row.items_line.map((it) => {
            const qty = Math.max(1, Number(it.quantity || 1));
            const unit = Math.max(0, Number(it.original_price || 0));
            const sub = qty * unit;
            if (it.apply_tax === false) return { ...it, tax: 0, total_price: Number(sub.toFixed(2)) };
            const lineTax = value === '' ? 0 : Number(((sub * rateNum) / 100).toFixed(2));
            return { ...it, tax: lineTax, total_price: Number((sub + lineTax).toFixed(2)) };
          });
          return recalcExpenseRow({ ...row, tax_rate: value, items_line: updatedLines });
        }
        return recalcExpenseRow({ ...row, [field]: value });
      })
    );
  };

  const updateExpenseLineItem = (draftId: string, lineIdx: number, field: keyof ScanLineItem, value: string) => {
    setRowError('');
    setExpenseRows((prev) =>
      prev.map((row) => {
        if (row._draftId !== draftId) return row;
        const lines = [...row.items_line];
        const item = { ...lines[lineIdx], [field]: value };
        const qty = Math.max(1, Number(item.quantity || 1));
        const orig = Math.max(0, Number(item.original_price || 0));
        const applyTax = item.apply_tax !== false;
        const taxRateNum = Math.max(0, Number(row.tax_rate || 0));
        const tax = !applyTax
          ? 0
          : field === 'tax'
          ? Math.max(0, Number(value || 0))
          : taxRateNum > 0
          ? Number(((qty * orig * taxRateNum) / 100).toFixed(2))
          : Math.max(0, Number(item.tax || 0));
        item.tax = tax;
        item.unit_price = orig;
        item.total_price = Number((qty * orig + tax).toFixed(2));
        lines[lineIdx] = item;
        return recalcExpenseRow({ ...row, items_line: lines });
      })
    );
  };

  const toggleExpenseLineFlag = (draftId: string, lineIdx: number, flag: 'apply_tax' | 'apply_extra_charge') => {
    setExpenseRows((prev) =>
      prev.map((row) => {
        if (row._draftId !== draftId) return row;
        const lines = [...row.items_line];
        const item = { ...lines[lineIdx] };
        const nextVal = !(item[flag] !== false);
        item[flag] = nextVal;
        if (flag === 'apply_tax') {
          const qty = Math.max(1, Number(item.quantity || 1));
          const orig = Math.max(0, Number(item.original_price || 0));
          const sub = qty * orig;
          const rateNum = Math.max(0, Number(row.tax_rate || 0));
          const tax = !nextVal ? 0 : rateNum > 0 ? Number(((sub * rateNum) / 100).toFixed(2)) : 0;
          item.tax = tax;
          item.total_price = Number((sub + tax).toFixed(2));
        }
        lines[lineIdx] = item;
        return recalcExpenseRow({ ...row, items_line: lines });
      })
    );
  };

  const addExpenseLineItem = (draftId: string) => {
    setExpenseRows((prev) =>
      prev.map((row) =>
        row._draftId === draftId
          ? {
              ...row,
              items_line: [
                ...row.items_line,
                { items_name: '', quantity: 1, unit_price: '', original_price: '', tax: 0, total_price: 0, apply_tax: true, apply_extra_charge: true },
              ],
            }
          : row
      )
    );
  };

  const removeExpenseLineItem = (draftId: string, lineIdx: number) => {
    setExpenseRows((prev) =>
      prev.map((row) => {
        if (row._draftId !== draftId) return row;
        const lines = row.items_line.filter((_, i) => i !== lineIdx);
        return recalcExpenseRow({ ...row, items_line: lines });
      })
    );
  };

  const deleteExpenseRow = (draftId: string) => {
    setExpenseRows((prev) => prev.filter((r) => r._draftId !== draftId));
  };

  // 3. 更新 Income 预览行（无 Items Line）
  const updateIncomeField = (draftId: string, field: keyof ScannedIncomeDraft, value: string) => {
    setRowError('');
    setIncomeRows((prev) =>
      prev.map((row) => {
        if (row._draftId !== draftId) return row;
        return recalcIncomeRow({ ...row, [field]: value });
      })
    );
  };

  const deleteIncomeRow = (draftId: string) => {
    setIncomeRows((prev) => prev.filter((r) => r._draftId !== draftId));
  };

  // 4. 提交所有修改后的记录存入数据库
  const handleSubmitAll = async () => {
    if (submitting || rowsCount === 0) return;
    setRowError('');

    if (mode === 'expense') {
      const invalidIdx = expenseRows.findIndex(
        (r) => !r.items_name.trim() || !r.date || Number(r.total_price || 0) <= 0
      );
      if (invalidIdx !== -1) {
        setRowError(
          `Document #${invalidIdx + 1} requires a valid Items Name, Date, and Total Price greater than 0.`
        );
        return;
      }

      setSubmitting(true);
      const failedRows: ScannedExpenseDraft[] = [];
      let savedCount = 0;
      try {
        for (const row of expenseRows) {
          const validLines = row.items_line.filter((it) => it.items_name.trim().length > 0);
          const payload = {
            items_name: row.items_name.trim().toLowerCase(),
            category: (row.category || 'other').toLowerCase(),
            date: row.date,
            time: (row.time || '').trim(),
            payment_method: (row.payment_method || 'cash').toLowerCase(),
            entry_source: 'ai_scan',
            currency: row.currency || currency || 'MYR',
            tax_relief_category: row.tax_relief_category || 'none',
            original_total_price: Number(row.original_total_price || 0),
            tax_rate: Number(row.tax_rate || 0),
            total_tax: Number(row.total_tax || 0),
            extra_charge_type: row.extra_charge_type,
            extra_charge_value: Number(row.extra_charge_value || 0),
            extra_charge_amount: Number(row.extra_charge_amount || 0),
            total_price: Number(row.total_price || 0),
            notes: (row.notes || '').trim(),
            document_image: row.document_image || '',
            items_line: validLines.map((it) => ({
              items_name: it.items_name.trim().toLowerCase(),
              quantity: Math.max(1, Math.round(Number(it.quantity || 1))),
              unit_price:
                String(it.original_price ?? '').trim() !== '' ? Number(it.original_price) : null,
              original_price: Number(it.original_price || 0),
              tax: it.apply_tax === false ? 0 : Number(it.tax || 0),
              total_price: Number(it.total_price || 0),
              apply_tax: it.apply_tax !== false,
              apply_extra_charge: it.apply_extra_charge !== false,
            })),
          };
          try {
            if (onSubmitExpenseOverride) {
              await withMinDelay(onSubmitExpenseOverride(payload), 200);
            } else {
              await withMinDelay(apiRequest('/expenses', { method: 'POST', body: payload }), 200);
            }
            savedCount += 1;
          } catch {
            failedRows.push(row);
          }
        }

        setExpenseRows(failedRows);
        if (savedCount > 0) await onSubmitted();
        if (failedRows.length === 0) {
          showSuccess(
            'Saved To Database',
            `${savedCount} scanned expense record${savedCount > 1 ? 's' : ''} saved successfully.`
          );
          onClose();
        } else {
          showError(
            'Partial Save',
            `Saved ${savedCount} record(s), but ${failedRows.length} failed. Please review and retry.`
          );
        }
      } finally {
        setSubmitting(false);
      }
    } else {
      const invalidIdx = incomeRows.findIndex(
        (r) => !r.income_name.trim() || !r.date || Number(r.total_amount || 0) <= 0
      );
      if (invalidIdx !== -1) {
        setRowError(
          `Document #${invalidIdx + 1} requires a valid Income Name, Date, and Total Amount greater than 0.`
        );
        return;
      }

      setSubmitting(true);
      const failedRows: ScannedIncomeDraft[] = [];
      let savedCount = 0;
      try {
        for (const row of incomeRows) {
          const totalSum = Number(row.total_amount || 0);
          const payload = {
            income_name: row.income_name.trim().toLowerCase(),
            category: (row.category || 'salary').toLowerCase(),
            reference: (row.reference || '').trim().toLowerCase(),
            date: row.date,
            time: (row.time || '').trim() || new Date().toTimeString().slice(0, 8),
            original_total_price: totalSum,
            total_tax: Number(row.total_tax || 0),
            total_amount: totalSum,
            currency: row.currency || currency || 'MYR',
            entry_source: 'ai_scan',
            notes: (row.notes || '').trim(),
            document_image: row.document_image || '',
          };
          try {
            await withMinDelay(apiRequest('/income', { method: 'POST', body: payload }), 200);
            savedCount += 1;
          } catch {
            failedRows.push(row);
          }
        }

        setIncomeRows(failedRows);
        if (savedCount > 0) await onSubmitted();
        if (failedRows.length === 0) {
          showSuccess(
            'Saved To Database',
            `${savedCount} scanned income record${savedCount > 1 ? 's' : ''} saved successfully.`
          );
          onClose();
        } else {
          showError(
            'Partial Save',
            `Saved ${savedCount} record(s), but ${failedRows.length} failed. Please review and retry.`
          );
        }
      } finally {
        setSubmitting(false);
      }
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="AI Document Scan"
      subtitle={
        mode === 'expense'
          ? 'Upload receipt or invoice image(s), review & edit extracted expense data below, then submit to database.'
          : 'Upload payslip, sales receipt, or transfer slip image(s), review & edit extracted income data below, then submit to database.'
      }
      maxWidthClass="max-w-6xl"
    >
      <div className="space-y-4 text-xs">
        {/* 上传与结果统一工作框（全宽度响应式，绝无横向裁切） */}
        <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0B1220] p-3.5 sm:p-4 space-y-4">
          {/* 顶部上传区 */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-[#E2E8F0] dark:border-[#1E293B]">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-white dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] flex items-center justify-center shrink-0">
                <FileImage className="w-4 h-4 text-[#0F172A] dark:text-[#F8FAFC]" />
              </div>
              <div className="min-w-0">
                <div className="font-display font-bold text-sm text-[#0F172A] dark:text-[#F8FAFC] break-words">
                  Upload Document Image (JPG, PNG, WebP, PDF)
                </div>
                <p className="text-[11px] text-[#64748B] mt-0.5 break-words">
                  AI extracts the fields into the editable cards below. Nothing is saved until you click Submit.
                </p>
              </div>
            </div>

            <div className="shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,application/pdf"
                multiple
                onChange={handleFileChange}
                className="hidden"
              />
              <LoadingButton
                type="button"
                variant="primary"
                loading={scanning}
                loadingText="Scanning..."
                disabled={isBusy}
                onClick={() => fileInputRef.current?.click()}
                className="w-full sm:w-auto py-2 px-4 text-xs disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Image</span>
              </LoadingButton>
            </div>
          </div>

          {/* 扫描进度条 */}
          {scanning && (
            <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-500/35 bg-indigo-50/75 dark:bg-[#131B2E] p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="inline-flex items-center gap-2 font-semibold text-indigo-800 dark:text-indigo-200 min-w-0">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span className="break-words">
                    Scanning {scanFileIndex}/{scanFileTotal || 1}
                    {scanFileName ? ` · ${scanFileName}` : ''}
                  </span>
                </div>
                <span className="font-bold tabular-nums text-indigo-700 dark:text-indigo-300">
                  {Math.round(scanProgress)}%
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-indigo-200/70 dark:bg-indigo-950/80 overflow-hidden">
                <div
                  className="h-full rounded-full bg-indigo-600 dark:bg-indigo-400 transition-all duration-300 ease-out"
                  style={{ width: `${Math.max(4, Math.min(100, scanProgress))}%` }}
                />
              </div>
              <div className="text-[11px] text-indigo-700/85 dark:text-indigo-200/80">
                {scanStage || 'Analyzing document with AI OCR...'}
              </div>
            </div>
          )}

          {rowError && (
            <div className="p-2.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] font-medium break-words">
              {rowError}
            </div>
          )}

          {/* 提取结果展示区（全响应式无裁切卡片，兼容 Desktop / iPad / Mobile） */}
          {rowsCount === 0 ? (
            <div className="rounded-xl border border-dashed border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#0F172A] px-4 py-10 text-center space-y-2">
              <p className="font-semibold text-sm text-[#334155] dark:text-[#E2E8F0]">
                No Document Scanned Yet
              </p>
              <p className="text-xs text-[#64748B] max-w-md mx-auto break-words">
                Click <span className="font-semibold text-[#0F172A] dark:text-[#F8FAFC]">Upload Image</span> above to scan your{' '}
                {mode === 'expense' ? 'expense receipt or invoice' : 'payslip, sales slip, or transfer receipt'}.
                Extracted records will appear here for direct editing before saving.
              </p>
            </div>
          ) : mode === 'expense' ? (
            <div className="space-y-4">
              {expenseRows.map((row, idx) => {
                const isExpanded = Boolean(expandedRowIds[row._draftId]);
                const hasLines = row.items_line.filter((it) => it.items_name.trim()).length > 0;
                return (
                  <div
                    key={row._draftId}
                    className="rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-3.5 sm:p-4 space-y-3.5"
                  >
                    {/* 顶部摘要栏 */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#F1F5F9] dark:border-[#1E293B]">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-mono font-bold text-[#475569] dark:text-[#CBD5E1]">
                          #{idx + 1}
                        </span>
                        <span className="font-bold text-sm text-[#0F172A] dark:text-[#F8FAFC] break-words">
                          {row.items_name || 'Untitled Expense'}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 tabular-nums">
                          Total: {formatCurrency(row.total_price, row.currency)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleExpand(row._draftId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-400/30 transition"
                        >
                          {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          <span>
                            {isExpanded ? 'Hide Details' : `Details & Items (${row.items_line.length})`}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteExpenseRow(row._draftId)}
                          className="btn-secondary py-1 px-2 text-xs text-[#DC2626] hover:border-[#FCA5A5] hover:bg-[#FEF2F2]"
                          title="Delete Document"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* 主表字段网格（全响应，零溢出） */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-[#64748B] mb-1">Items Name (Merchant / Store)</label>
                        <input
                          type="text"
                          value={row.items_name}
                          onChange={(e) => updateExpenseField(row._draftId, 'items_name', e.target.value)}
                          className="ledger-input py-1.5 text-xs"
                          placeholder="Full merchant or store name"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#64748B] mb-1">Category</label>
                        <select
                          value={row.category}
                          onChange={(e) => updateExpenseField(row._draftId, 'category', e.target.value)}
                          className="ledger-input py-1.5 text-xs"
                        >
                          {categories.map((c) => (
                            <option key={c.id} value={c.name}>
                              {formatLabel(c.name)}
                            </option>
                          ))}
                          {!categories.some((c) => c.name === row.category) && (
                            <option value={row.category}>{formatLabel(row.category)}</option>
                          )}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#64748B] mb-1">Payment Method</label>
                        <select
                          value={row.payment_method}
                          onChange={(e) => updateExpenseField(row._draftId, 'payment_method', e.target.value)}
                          className="ledger-input py-1.5 text-xs"
                        >
                          {paymentMethods.map((p) => (
                            <option key={p.id} value={p.name}>
                              {formatLabel(p.name)}
                            </option>
                          ))}
                          {!paymentMethods.some((p) => p.name === row.payment_method) && (
                            <option value={row.payment_method}>{formatLabel(row.payment_method)}</option>
                          )}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#64748B] mb-1">Date</label>
                        <input
                          type="date"
                          value={row.date}
                          onChange={(e) => updateExpenseField(row._draftId, 'date', e.target.value)}
                          className="ledger-input py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#64748B] mb-1">Time (Optional)</label>
                        <input
                          type="time"
                          step="1"
                          value={row.time}
                          onChange={(e) => updateExpenseField(row._draftId, 'time', e.target.value)}
                          className="ledger-input py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#64748B] mb-1">
                          Subtotal ({row.currency}) {hasLines ? '(From Items)' : ''}
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          disabled={hasLines}
                          value={row.original_total_price}
                          onChange={(e) => updateExpenseField(row._draftId, 'original_total_price', e.target.value)}
                          className="ledger-input py-1.5 text-xs tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#64748B] mb-1">Total Tax ({row.currency})</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          disabled={hasLines}
                          value={row.total_tax}
                          onChange={(e) => updateExpenseField(row._draftId, 'total_tax', e.target.value)}
                          className="ledger-input py-1.5 text-xs tabular-nums"
                        />
                      </div>
                    </div>

                    {/* 展开详情区：Extra Charge + Tax (%) + Items Line（含 Tax/Extra 开关）+ 图片与结构化 Notes */}
                    {isExpanded && (
                      <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-500/30 bg-indigo-50/60 dark:bg-[#131B2E] p-3.5 space-y-3.5">
                        {/* Extra Charge (% 或固定金额) 与 Tax (%) */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white/90 dark:bg-[#192338] p-3 rounded-lg border border-indigo-200/70 dark:border-indigo-400/25">
                          <div>
                            <label className="block text-[11px] font-semibold text-indigo-800 dark:text-indigo-200 mb-1">
                              Extra Charge (Service / Delivery Fee)
                            </label>
                            <div className="flex items-center gap-1.5">
                              <select
                                value={row.extra_charge_type}
                                onChange={(e) =>
                                  updateExpenseField(row._draftId, 'extra_charge_type', e.target.value)
                                }
                                className="ledger-input py-1.5 text-xs w-24 shrink-0"
                              >
                                <option value="fixed">{row.currency}</option>
                                <option value="percent">%</option>
                              </select>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                placeholder="0"
                                value={row.extra_charge_value}
                                onChange={(e) =>
                                  updateExpenseField(row._draftId, 'extra_charge_value', e.target.value)
                                }
                                className="ledger-input py-1.5 text-xs tabular-nums flex-1"
                              />
                            </div>
                            <div className="text-[10px] text-[#64748B] mt-1 tabular-nums">
                              = {formatCurrency(row.extra_charge_amount, row.currency)}
                            </div>
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-indigo-800 dark:text-indigo-200 mb-1">
                              Tax (%) (Auto-calculates taxable items)
                            </label>
                            <div className="relative">
                              <input
                                type="number"
                                step="0.1"
                                min="0"
                                placeholder="0"
                                value={row.tax_rate}
                                onChange={(e) => updateExpenseField(row._draftId, 'tax_rate', e.target.value)}
                                className="ledger-input py-1.5 pr-7 text-xs tabular-nums"
                              />
                              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-[#64748B]">
                                %
                              </span>
                            </div>
                            <div className="text-[10px] text-[#64748B] mt-1 tabular-nums">
                              = {formatCurrency(Number(row.total_tax || 0), row.currency)}
                            </div>
                          </div>
                        </div>

                        {/* Items Line 明细 */}
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-indigo-800 dark:text-indigo-300">
                              Items Line ({row.items_line.length})
                            </span>
                            <button
                              type="button"
                              onClick={() => addExpenseLineItem(row._draftId)}
                              className="btn-secondary py-1 px-2.5 text-[11px]"
                            >
                              <Plus className="w-3 h-3" />
                              <span>Add Line Item</span>
                            </button>
                          </div>

                          {row.items_line.length === 0 ? (
                            <p className="text-[11px] text-indigo-700/80 dark:text-indigo-200/75">
                              No line items extracted. You can edit Subtotal directly or add line items.
                            </p>
                          ) : (
                            <div className="space-y-2">
                              {row.items_line.map((it, lIdx) => (
                                <div
                                  key={lIdx}
                                  className="bg-white/95 dark:bg-[#192338] p-2.5 rounded-lg border border-indigo-200/70 dark:border-indigo-400/25 space-y-2"
                                >
                                  <div className="flex flex-wrap items-end gap-2">
                                    <div className="flex-1 min-w-[180px]">
                                      <label className="block text-[10px] font-semibold text-indigo-800/80 dark:text-indigo-200/85 mb-0.5">
                                        Item Name
                                      </label>
                                      <input
                                        type="text"
                                        placeholder="Item Name"
                                        value={it.items_name}
                                        onChange={(e) =>
                                          updateExpenseLineItem(row._draftId, lIdx, 'items_name', e.target.value)
                                        }
                                        className="ledger-input py-1.5 text-xs"
                                      />
                                    </div>
                                    <div className="w-20 min-w-[76px]">
                                      <label className="block text-[10px] font-semibold text-indigo-800/80 dark:text-indigo-200/85 mb-0.5">
                                        Qty
                                      </label>
                                      <input
                                        type="number"
                                        min="1"
                                        step="1"
                                        value={it.quantity}
                                        onChange={(e) =>
                                          updateExpenseLineItem(row._draftId, lIdx, 'quantity', e.target.value)
                                        }
                                        className="ledger-input py-1.5 text-xs tabular-nums text-center"
                                      />
                                    </div>
                                    <div className="w-28 min-w-[100px]">
                                      <label className="block text-[10px] font-semibold text-indigo-800/80 dark:text-indigo-200/85 mb-0.5">
                                        Unit Price
                                      </label>
                                      <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={it.original_price}
                                        onChange={(e) =>
                                          updateExpenseLineItem(row._draftId, lIdx, 'original_price', e.target.value)
                                        }
                                        className="ledger-input py-1.5 text-xs tabular-nums"
                                      />
                                    </div>
                                    <div className="w-24 min-w-[88px]">
                                      <label className="block text-[10px] font-semibold text-indigo-800/80 dark:text-indigo-200/85 mb-0.5">
                                        Tax {it.apply_tax === false ? '(OFF)' : ''}
                                      </label>
                                      <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        disabled={it.apply_tax === false}
                                        value={it.apply_tax === false ? '0' : it.tax}
                                        onChange={(e) =>
                                          updateExpenseLineItem(row._draftId, lIdx, 'tax', e.target.value)
                                        }
                                        className={`ledger-input py-1.5 text-xs tabular-nums ${
                                          it.apply_tax === false ? 'opacity-50 cursor-not-allowed' : ''
                                        }`}
                                      />
                                    </div>
                                    <div className="w-24 min-w-[88px]">
                                      <label className="block text-[10px] font-semibold text-indigo-800/80 dark:text-indigo-200/85 mb-0.5">
                                        Total Price
                                      </label>
                                      <div className="ledger-input py-1.5 text-xs font-bold tabular-nums bg-slate-50 dark:bg-[#0F172A]">
                                        {Number(it.total_price || 0).toFixed(2)}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => removeExpenseLineItem(row._draftId, lIdx)}
                                      className="p-2 rounded text-[#DC2626] hover:bg-[#FEF2F2] dark:hover:bg-red-950/50 shrink-0"
                                      title="Delete Line Item"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>

                                  {/* 单行 Tax & Extra Charge Toggle 开关 */}
                                  <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-dashed border-indigo-100 dark:border-indigo-900/50">
                                    <button
                                      type="button"
                                      role="switch"
                                      aria-checked={it.apply_tax !== false}
                                      onClick={() => toggleExpenseLineFlag(row._draftId, lIdx, 'apply_tax')}
                                      className={`inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition cursor-pointer ${
                                        it.apply_tax !== false
                                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                                          : 'bg-slate-100 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 border-slate-300 dark:border-slate-700'
                                      }`}
                                    >
                                      <span>Tax {it.apply_tax !== false ? 'ON' : 'OFF'}</span>
                                    </button>
                                    <button
                                      type="button"
                                      role="switch"
                                      aria-checked={it.apply_extra_charge !== false}
                                      onClick={() => toggleExpenseLineFlag(row._draftId, lIdx, 'apply_extra_charge')}
                                      className={`inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition cursor-pointer ${
                                        it.apply_extra_charge !== false
                                          ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/40'
                                          : 'bg-slate-100 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 border-slate-300 dark:border-slate-700'
                                      }`}
                                    >
                                      <span>Extra Charge {it.apply_extra_charge !== false ? 'ON' : 'OFF'}</span>
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* 单据图片预览 + 完整分组 Notes（全宽无裁切） */}
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-1">
                          <div className="lg:col-span-4 bg-white/95 dark:bg-[#192338] p-2.5 rounded-lg border border-indigo-200/70 dark:border-indigo-400/25 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <label className="text-[11px] font-semibold text-indigo-800 dark:text-indigo-200">
                                Document Image
                              </label>
                              <div className="flex items-center gap-1.5">
                                <label className="cursor-pointer px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-400/30">
                                  <span>{row.document_image ? 'Replace' : 'Upload'}</span>
                                  <input
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    onChange={async (ev) => {
                                      const f = ev.target.files?.[0];
                                      if (!f) return;
                                      const dataUrl = await fileToCompressedDataUrl(f).catch(() => '');
                                      if (dataUrl) updateExpenseField(row._draftId, 'document_image', dataUrl);
                                      ev.target.value = '';
                                    }}
                                  />
                                </label>
                                {row.document_image && (
                                  <button
                                    type="button"
                                    onClick={() => updateExpenseField(row._draftId, 'document_image', '')}
                                    className="px-2 py-0.5 rounded text-[10px] font-semibold text-[#DC2626] border border-[#FECACA] hover:bg-[#FEF2F2] dark:border-red-500/30 dark:hover:bg-red-950/40"
                                  >
                                    Remove
                                  </button>
                                )}
                              </div>
                            </div>
                            {row.document_image ? (
                              <div className="rounded-lg border border-indigo-200/70 dark:border-indigo-400/25 bg-white dark:bg-[#0F172A] p-1.5 flex items-center justify-center overflow-hidden">
                                <img
                                  src={row.document_image}
                                  alt={row.items_name || 'Receipt Document'}
                                  className="max-h-48 w-full object-contain rounded"
                                />
                              </div>
                            ) : (
                              <div className="h-32 rounded-lg border border-dashed border-indigo-200 dark:border-indigo-400/30 flex items-center justify-center text-[11px] text-indigo-700/70 dark:text-indigo-200/60">
                                No image attached
                              </div>
                            )}
                          </div>

                          <div className="lg:col-span-8 bg-white/95 dark:bg-[#192338] p-2.5 rounded-lg border border-indigo-200/70 dark:border-indigo-400/25 space-y-1.5">
                            <label className="block text-[11px] font-semibold text-indigo-800 dark:text-indigo-200">
                              Notes (Extra Document Details)
                            </label>
                            <textarea
                              rows={6}
                              value={row.notes}
                              onChange={(e) => updateExpenseField(row._draftId, 'notes', e.target.value)}
                              placeholder="Additional receipt details organized by section (e.g. [Merchant Info], [Receipt Details], [Payment & Discounts])..."
                              className="ledger-input text-xs min-h-[155px] leading-relaxed whitespace-pre-wrap break-words"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            /* Income 预览卡片（已彻底移除 Items Line，全响应零裁切） */
            <div className="space-y-4">
              {incomeRows.map((row, idx) => {
                const isExpanded = Boolean(expandedRowIds[row._draftId]);
                return (
                  <div
                    key={row._draftId}
                    className="rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-3.5 sm:p-4 space-y-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#F1F5F9] dark:border-[#1E293B]">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-mono font-bold text-[#475569] dark:text-[#CBD5E1]">
                          #{idx + 1}
                        </span>
                        <span className="font-bold text-sm text-[#0F172A] dark:text-[#F8FAFC] break-words">
                          {row.income_name || 'Untitled Income'}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 tabular-nums">
                          + {formatCurrency(Number(row.total_amount || 0), row.currency)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleExpand(row._draftId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-400/30 transition"
                        >
                          {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          <span>{isExpanded ? 'Hide Image & Notes' : 'Image & Notes'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteIncomeRow(row._draftId)}
                          className="btn-secondary py-1 px-2 text-xs text-[#DC2626] hover:border-[#FCA5A5] hover:bg-[#FEF2F2]"
                          title="Delete Document"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      <div className="sm:col-span-2 lg:col-span-1">
                        <label className="block text-[11px] font-semibold text-[#64748B] mb-1">Income Name (Payer / Employer)</label>
                        <input
                          type="text"
                          value={row.income_name}
                          onChange={(e) => updateIncomeField(row._draftId, 'income_name', e.target.value)}
                          className="ledger-input py-1.5 text-xs"
                          placeholder="Full payer or employer name"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#64748B] mb-1">Category</label>
                        <select
                          value={row.category}
                          onChange={(e) => updateIncomeField(row._draftId, 'category', e.target.value)}
                          className="ledger-input py-1.5 text-xs"
                        >
                          {categories.map((c) => (
                            <option key={c.id} value={c.name}>
                              {formatLabel(c.name)}
                            </option>
                          ))}
                          {!categories.some((c) => c.name === row.category) && (
                            <option value={row.category}>{formatLabel(row.category)}</option>
                          )}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#64748B] mb-1">Reference</label>
                        <input
                          type="text"
                          value={row.reference}
                          onChange={(e) => updateIncomeField(row._draftId, 'reference', e.target.value)}
                          className="ledger-input py-1.5 text-xs font-mono"
                          placeholder="Optional Ref"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#64748B] mb-1">Date</label>
                        <input
                          type="date"
                          value={row.date}
                          onChange={(e) => updateIncomeField(row._draftId, 'date', e.target.value)}
                          className="ledger-input py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#64748B] mb-1">Time (Optional)</label>
                        <input
                          type="time"
                          step="1"
                          value={row.time}
                          onChange={(e) => updateIncomeField(row._draftId, 'time', e.target.value)}
                          className="ledger-input py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#64748B] mb-1">Total Amount ({row.currency})</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={row.total_amount}
                          onChange={(e) => updateIncomeField(row._draftId, 'total_amount', e.target.value)}
                          className="ledger-input py-1.5 text-xs font-bold text-[#059669] tabular-nums"
                        />
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-500/30 bg-indigo-50/60 dark:bg-[#131B2E] p-3.5">
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                          <div className="lg:col-span-4 bg-white/95 dark:bg-[#192338] p-2.5 rounded-lg border border-indigo-200/70 dark:border-indigo-400/25 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <label className="text-[11px] font-semibold text-indigo-800 dark:text-indigo-200">
                                Document Image
                              </label>
                              <div className="flex items-center gap-1.5">
                                <label className="cursor-pointer px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-400/30">
                                  <span>{row.document_image ? 'Replace' : 'Upload'}</span>
                                  <input
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    onChange={async (ev) => {
                                      const f = ev.target.files?.[0];
                                      if (!f) return;
                                      const dataUrl = await fileToCompressedDataUrl(f).catch(() => '');
                                      if (dataUrl) updateIncomeField(row._draftId, 'document_image', dataUrl);
                                      ev.target.value = '';
                                    }}
                                  />
                                </label>
                                {row.document_image && (
                                  <button
                                    type="button"
                                    onClick={() => updateIncomeField(row._draftId, 'document_image', '')}
                                    className="px-2 py-0.5 rounded text-[10px] font-semibold text-[#DC2626] border border-[#FECACA] hover:bg-[#FEF2F2] dark:border-red-500/30 dark:hover:bg-red-950/40"
                                  >
                                    Remove
                                  </button>
                                )}
                              </div>
                            </div>
                            {row.document_image ? (
                              <div className="rounded-lg border border-indigo-200/70 dark:border-indigo-400/25 bg-white dark:bg-[#0F172A] p-1.5 flex items-center justify-center overflow-hidden">
                                <img
                                  src={row.document_image}
                                  alt={row.income_name || 'Income Document'}
                                  className="max-h-48 w-full object-contain rounded"
                                />
                              </div>
                            ) : (
                              <div className="h-32 rounded-lg border border-dashed border-indigo-200 dark:border-indigo-400/30 flex items-center justify-center text-[11px] text-indigo-700/70 dark:text-indigo-200/60">
                                No image attached
                              </div>
                            )}
                          </div>

                          <div className="lg:col-span-8 bg-white/95 dark:bg-[#192338] p-2.5 rounded-lg border border-indigo-200/70 dark:border-indigo-400/25 space-y-1.5">
                            <label className="block text-[11px] font-semibold text-indigo-800 dark:text-indigo-200">
                              Notes (Extra Document Details &amp; Breakdown)
                            </label>
                            <textarea
                              rows={6}
                              value={row.notes}
                              onChange={(e) => updateIncomeField(row._draftId, 'notes', e.target.value)}
                              placeholder="Additional payslip, invoice, or transfer details organized by section..."
                              className="ledger-input text-xs min-h-[155px] leading-relaxed whitespace-pre-wrap break-words"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 底部操作栏：记录数 + Cancel + Submit */}
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-1">
          <div className="text-xs text-[#64748B] font-medium">
            {rowsCount > 0 ? (
              <span className="inline-flex items-center gap-1.5 text-[#0F172A] dark:text-[#F8FAFC] font-semibold">
                <CheckCircle2 className="w-4 h-4 text-[#059669]" />
                <span>
                  {rowsCount} Record{rowsCount > 1 ? 's' : ''} Ready To Submit
                </span>
              </span>
            ) : (
              <span>Upload at least 1 image to enable Submit.</span>
            )}
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleClose}
              disabled={isBusy}
              className="btn-secondary text-xs py-2 px-4 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Cancel
            </button>
            <LoadingButton
              type="button"
              variant="primary"
              loading={submitting}
              loadingText="Submitting..."
              disabled={rowsCount === 0 || isBusy}
              onClick={handleSubmitAll}
              className="text-xs py-2 px-5 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <span>Submit</span>
            </LoadingButton>
          </div>
        </div>
      </div>
    </Modal>
  );
}
