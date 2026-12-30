/**
 * 文件说明：通用 AI Document Scan 弹窗组件（同时支持 Expense 与 Income）
 * 流程：上传单据图片 -> AI 仅提取预览（autoSave=false）-> 展示与主表字段一致的可编辑表格（支持直接修改字段/明细行与删除）-> 点击 Submit 批量写入数据库。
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
  service_charge_rate: number | string;
  service_charge: number | string;
  other_charges: number | string;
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
  items_line: ScanLineItem[];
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
}

function makeDraftId() {
  return `scan_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function recalcExpenseRow(row: ScannedExpenseDraft): ScannedExpenseDraft {
  const validLines = row.items_line.filter((it) => it.items_name.trim().length > 0);
  const serviceCharge = Number(row.service_charge || 0);
  const otherCharges = Number(row.other_charges || 0);
  if (validLines.length > 0) {
    const orig = Number(
      validLines
        .reduce((s, it) => s + Math.max(0, Number(it.quantity || 0)) * Number(it.original_price || 0), 0)
        .toFixed(2)
    );
    const lineTax = Number(validLines.reduce((s, it) => s + Number(it.tax || 0), 0).toFixed(2));
    const taxVal = row.total_tax === '' ? lineTax : Number(row.total_tax || 0);
    return {
      ...row,
      original_total_price: orig,
      total_price: Number((orig + serviceCharge + taxVal + otherCharges).toFixed(2)),
    };
  }
  const orig = Number(row.original_total_price || 0);
  const tax = Number(row.total_tax || 0);
  return {
    ...row,
    total_price: Number((orig + serviceCharge + tax + otherCharges).toFixed(2)),
  };
}

function recalcIncomeRow(row: ScannedIncomeDraft): ScannedIncomeDraft {
  const validLines = row.items_line.filter((it) => it.items_name.trim().length > 0);
  if (validLines.length > 0) {
    const orig = Number(
      validLines
        .reduce((s, it) => s + Math.max(0, Number(it.quantity || 0)) * Number(it.original_price || 0), 0)
        .toFixed(2)
    );
    const tax = Number(validLines.reduce((s, it) => s + Number(it.tax || 0), 0).toFixed(2));
    const total = Number(validLines.reduce((s, it) => s + Number(it.total_price || 0), 0).toFixed(2));
    return {
      ...row,
      original_total_price: orig,
      total_tax: tax,
      total_amount: total,
    };
  }
  const amt = Number(row.total_amount || 0);
  return {
    ...row,
    original_total_price: amt,
    total_tax: 0,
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
        const mappedLines: ScanLineItem[] = Array.isArray(ext.items_line)
          ? ext.items_line.map((it: any) => ({
              items_name: formatLabel(it.items_name || it.item_name || ''),
              quantity: Math.max(1, Math.round(Number(it.quantity || 1))),
              unit_price:
                it.unit_price !== null && it.unit_price !== undefined
                  ? Number(it.unit_price)
                  : Number(it.original_price || 0),
              original_price: Number(it.original_price || 0),
              tax: Number(it.tax || 0),
              total_price: Number(it.total_price || 0),
            }))
          : [];

        if (mode === 'expense') {
          const defaultCat = categories[0]?.name || 'other';
          const defaultPm = paymentMethods[0]?.name || 'cash';
          const draft: ScannedExpenseDraft = recalcExpenseRow({
            _draftId: makeDraftId(),
            _fileName: file.name,
            items_name: formatLabel(ext.items_name || ext.item_name || file.name.replace(/\.[^.]+$/, '')),
            category: ext.category || defaultCat,
            date: ext.date || new Date().toISOString().slice(0, 10),
            time: ext.time || '',
            original_total_price: Number(ext.original_total_price || 0),
            tax_rate: Number(ext.tax_rate || 0),
            total_tax: Number(ext.total_tax || 0),
            service_charge_rate: Number(ext.service_charge_rate || 0),
            service_charge: Number(ext.service_charge || 0),
            other_charges: Number(ext.other_charges || 0),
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
            income_name: formatLabel(ext.income_name || file.name.replace(/\.[^.]+$/, '')),
            category: ext.category || defaultCat,
            reference: ext.reference ? String(ext.reference).toUpperCase() : '',
            date: ext.date || new Date().toISOString().slice(0, 10),
            time: ext.time || new Date().toTimeString().slice(0, 8),
            original_total_price: Number(ext.original_total_price || 0),
            total_tax: Number(ext.total_tax || 0),
            total_amount: Number(ext.total_amount || 0),
            currency: ext.currency || currency || 'MYR',
            entry_source: 'ai_scan',
            notes: ext.notes || '',
            document_image: finalDocImage,
            items_line: mappedLines,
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

  // 2. 更新 Expense 预览行及明细行
  const updateExpenseField = (draftId: string, field: keyof ScannedExpenseDraft, value: string) => {
    setRowError('');
    setExpenseRows((prev) =>
      prev.map((row) => {
        if (row._draftId !== draftId) return row;
        const updated = { ...row, [field]: value };
        return recalcExpenseRow(updated);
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
        const qty = Math.max(0, Number(item.quantity || 0));
        const orig = Number(item.original_price || 0);
        const tax = Number(item.tax || 0);
        item.total_price = Number((qty * orig + tax).toFixed(2));
        lines[lineIdx] = item;
        const nextRow: ScannedExpenseDraft = { ...row, items_line: lines };
        if (field === 'tax') {
          nextRow.total_tax = Number(
            lines
              .filter((it) => it.items_name.trim().length > 0)
              .reduce((s, it) => s + Number(it.tax || 0), 0)
              .toFixed(2)
          );
        }
        return recalcExpenseRow(nextRow);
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
                { items_name: '', quantity: 1, original_price: '', tax: '', total_price: 0 },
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

  // 3. 更新 Income 预览行及明细行
  const updateIncomeField = (draftId: string, field: keyof ScannedIncomeDraft, value: string) => {
    setRowError('');
    setIncomeRows((prev) =>
      prev.map((row) => {
        if (row._draftId !== draftId) return row;
        const updated = { ...row, [field]: value };
        return recalcIncomeRow(updated);
      })
    );
  };

  const updateIncomeLineItem = (draftId: string, lineIdx: number, field: keyof ScanLineItem, value: string) => {
    setRowError('');
    setIncomeRows((prev) =>
      prev.map((row) => {
        if (row._draftId !== draftId) return row;
        const lines = [...row.items_line];
        const item = { ...lines[lineIdx], [field]: value };
        const qty = Math.max(0, Number(item.quantity || 0));
        const orig = Number(item.original_price || 0);
        const tax = Number(item.tax || 0);
        item.total_price = Number((qty * orig + tax).toFixed(2));
        lines[lineIdx] = item;
        return recalcIncomeRow({ ...row, items_line: lines });
      })
    );
  };

  const addIncomeLineItem = (draftId: string) => {
    setIncomeRows((prev) =>
      prev.map((row) =>
        row._draftId === draftId
          ? {
              ...row,
              items_line: [
                ...row.items_line,
                { items_name: '', quantity: 1, original_price: '', tax: '', total_price: 0 },
              ],
            }
          : row
      )
    );
  };

  const removeIncomeLineItem = (draftId: string, lineIdx: number) => {
    setIncomeRows((prev) =>
      prev.map((row) => {
        if (row._draftId !== draftId) return row;
        const lines = row.items_line.filter((_, i) => i !== lineIdx);
        return recalcIncomeRow({ ...row, items_line: lines });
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
          `Row #${invalidIdx + 1} requires a valid Items Name, Date, and Total Price greater than 0.`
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
            service_charge_rate: Number(row.service_charge_rate || 0),
            service_charge: Number(row.service_charge || 0),
            other_charges: Number(row.other_charges || 0),
            total_price: Number(row.total_price || 0),
            notes: (row.notes || '').trim(),
            document_image: row.document_image || '',
            items_line: validLines.map((it) => ({
              items_name: it.items_name.trim().toLowerCase(),
              quantity: Math.max(1, Math.round(Number(it.quantity || 1))),
              unit_price:
                String(it.original_price ?? '').trim() !== '' ? Number(it.original_price) : null,
              original_price: Number(it.original_price || 0),
              tax: Number(it.tax || 0),
              total_price: Number(it.total_price || 0),
            })),
          };
          try {
            await withMinDelay(apiRequest('/expenses', { method: 'POST', body: payload }), 200);
            savedCount += 1;
          } catch {
            failedRows.push(row);
          }
        }

        setExpenseRows(failedRows);
        if (savedCount > 0) {
          await onSubmitted();
        }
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
          `Row #${invalidIdx + 1} requires a valid Income Name, Date, and Total Amount greater than 0.`
        );
        return;
      }

      setSubmitting(true);
      const failedRows: ScannedIncomeDraft[] = [];
      let savedCount = 0;
      try {
        for (const row of incomeRows) {
          const validLines = row.items_line.filter((it) => it.items_name.trim().length > 0);
          const origSum =
            validLines.length > 0
              ? Number(
                  validLines
                    .reduce((s, it) => s + Math.max(1, Number(it.quantity || 1)) * Number(it.original_price || 0), 0)
                    .toFixed(2)
                )
              : Number(row.total_amount || 0);
          const taxSum =
            validLines.length > 0
              ? Number(validLines.reduce((s, it) => s + Number(it.tax || 0), 0).toFixed(2))
              : 0;
          const totalSum =
            validLines.length > 0
              ? Number(validLines.reduce((s, it) => s + Number(it.total_price || 0), 0).toFixed(2))
              : Number(row.total_amount || 0);

          const payload = {
            income_name: row.income_name.trim().toLowerCase(),
            category: (row.category || 'salary').toLowerCase(),
            reference: (row.reference || '').trim().toLowerCase(),
            date: row.date,
            time: (row.time || '').trim() || new Date().toTimeString().slice(0, 8),
            original_total_price: origSum,
            total_tax: taxSum,
            total_amount: totalSum,
            currency: row.currency || currency || 'MYR',
            entry_source: 'ai_scan',
            notes: (row.notes || '').trim(),
            document_image: row.document_image || '',
            items_line: validLines.map((it) => ({
              items_name: it.items_name.trim().toLowerCase(),
              quantity: Math.max(1, Math.round(Number(it.quantity || 1))),
              unit_price:
                String(it.original_price ?? '').trim() !== '' ? Number(it.original_price) : null,
              original_price: Number(it.original_price || 0),
              tax: Number(it.tax || 0),
              total_price: Number(it.total_price || 0),
            })),
          };
          try {
            await withMinDelay(apiRequest('/income', { method: 'POST', body: payload }), 200);
            savedCount += 1;
          } catch {
            failedRows.push(row);
          }
        }

        setIncomeRows(failedRows);
        if (savedCount > 0) {
          await onSubmitted();
        }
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
        {/* 上传与结果统一工作框 */}
        <div className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-4">
          {/* 顶部上传区 */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-[#E2E8F0]">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-white border border-[#E2E8F0] flex items-center justify-center shrink-0">
                <FileImage className="w-4 h-4 text-[#0F172A]" />
              </div>
              <div className="min-w-0">
                <div className="font-display font-bold text-sm text-[#0F172A] break-words">
                  Upload Document Image (JPG, PNG, WebP, PDF)
                </div>
                <p className="text-[11px] text-[#64748B] mt-0.5 break-words">
                  AI extracts the fields into the preview table below. Nothing is saved until you click Submit.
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

          {/* 扫描进度条（Light & Dark 自适应，扫描期间清晰反馈实时进度与阶段） */}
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

          {/* 提取结果展示区 */}
          {rowsCount === 0 ? (
            <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-white px-4 py-10 text-center space-y-2">
              <p className="font-semibold text-sm text-[#334155]">
                No Document Scanned Yet
              </p>
              <p className="text-xs text-[#64748B] max-w-md mx-auto break-words">
                Click <span className="font-semibold text-[#0F172A]">Upload Image</span> above to scan your{' '}
                {mode === 'expense' ? 'expense receipt or invoice' : 'payslip, sales slip, or transfer receipt'}.
                Extracted records will appear here for direct editing before saving.
              </p>
            </div>
          ) : mode === 'expense' ? (
            <>
              {/* Desktop / Tablet: 与主表完全一致的列 */}
              <div className="hidden md:block rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E5E7EB]">
                      <tr>
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap">No</th>
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap min-w-[180px]">Items Name</th>
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap min-w-[130px]">Category</th>
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap min-w-[140px]">Date</th>
                        <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap min-w-[125px]">
                          Original Total Price
                        </th>
                        <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap min-w-[100px]">
                          Total Tax
                        </th>
                        <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap min-w-[115px]">
                          Total Price
                        </th>
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap min-w-[115px]">Time</th>
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap min-w-[135px]">Payment Method</th>
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Entry Source</th>
                        <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F5F9]">
                      {expenseRows.map((row, idx) => {
                        const isExpanded = Boolean(expandedRowIds[row._draftId]);
                        const hasLines = row.items_line.filter((it) => it.items_name.trim()).length > 0;
                        return (
                          <React.Fragment key={row._draftId}>
                            <tr className="align-top">
                              <td className="px-3 py-2.5 font-mono font-semibold text-[#64748B] tabular-nums whitespace-nowrap">
                                {idx + 1}
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="text"
                                  value={row.items_name}
                                  onChange={(e) => updateExpenseField(row._draftId, 'items_name', e.target.value)}
                                  className="ledger-input py-1.5 text-xs"
                                  placeholder="Items Name"
                                />
                                <button
                                  type="button"
                                  onClick={() => toggleExpand(row._draftId)}
                                  className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-400/30 dark:hover:bg-indigo-500/25 transition"
                                >
                                  {isExpanded ? (
                                    <ChevronUp className="w-3 h-3" />
                                  ) : (
                                    <ChevronDown className="w-3 h-3" />
                                  )}
                                  <span>
                                    {row.items_line.length} Line Item{row.items_line.length === 1 ? '' : 's'}
                                  </span>
                                </button>
                              </td>
                              <td className="px-3 py-2">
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
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="date"
                                  value={row.date}
                                  onChange={(e) => updateExpenseField(row._draftId, 'date', e.target.value)}
                                  className="ledger-input py-1.5 text-xs"
                                />
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  disabled={hasLines}
                                  value={row.original_total_price}
                                  onChange={(e) =>
                                    updateExpenseField(row._draftId, 'original_total_price', e.target.value)
                                  }
                                  className="ledger-input py-1.5 text-xs text-right tabular-nums"
                                />
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={row.total_tax}
                                  onChange={(e) => updateExpenseField(row._draftId, 'total_tax', e.target.value)}
                                  className="ledger-input py-1.5 text-xs text-right tabular-nums"
                                />
                              </td>
                              <td className="px-3 py-2.5 text-right font-bold text-sm tabular-nums text-[#0F172A] whitespace-nowrap">
                                <div>{formatCurrency(row.total_price, row.currency)}</div>
                                {Number(row.service_charge || 0) !== 0 && (
                                  <div className="text-[10px] font-medium text-[#64748B]">
                                    SC: {Number(row.service_charge).toFixed(2)}
                                  </div>
                                )}
                                {Number(row.other_charges || 0) !== 0 && (
                                  <div className="text-[10px] font-medium text-[#64748B]">
                                    Adj: {Number(row.other_charges) > 0 ? '+' : ''}
                                    {Number(row.other_charges).toFixed(2)}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="time"
                                  step="1"
                                  value={row.time}
                                  onChange={(e) => updateExpenseField(row._draftId, 'time', e.target.value)}
                                  className="ledger-input py-1.5 text-xs"
                                />
                              </td>
                              <td className="px-3 py-2">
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
                              </td>
                              <td className="px-3 py-2.5 text-[#475569] whitespace-nowrap">
                                {formatLabel(row.entry_source)}
                              </td>
                              <td className="px-3 py-2 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => deleteExpenseRow(row._draftId)}
                                  className="btn-secondary py-1.5 px-2 text-xs text-[#DC2626] hover:border-[#FCA5A5] hover:bg-[#FEF2F2]"
                                  title="Delete Row"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>

                            {/* 可展开修改的 Items Line 明细 + 服务费/四舍五入微调 */}
                            {isExpanded && (
                              <tr className="bg-indigo-50/60 dark:bg-indigo-950/30">
                                <td colSpan={11} className="px-4 py-3.5">
                                  <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-500/30 bg-indigo-50/70 dark:bg-[#131B2E] p-3.5 space-y-3">
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-slate-50/95 dark:bg-[#192338] p-2.5 rounded-lg border border-indigo-200/70 dark:border-indigo-400/25">
                                      <div>
                                        <label className="block text-[11px] font-semibold text-indigo-800 dark:text-indigo-200 mb-1">
                                          Service Charge ({row.currency})
                                        </label>
                                        <input
                                          type="number"
                                          step="0.01"
                                          min="0"
                                          value={row.service_charge}
                                          onChange={(e) =>
                                            updateExpenseField(row._draftId, 'service_charge', e.target.value)
                                          }
                                          className="ledger-input py-1 text-xs tabular-nums"
                                        />
                                      </div>
                                      <div>
                                        <label className="block text-[11px] font-semibold text-indigo-800 dark:text-indigo-200 mb-1">
                                          Rounding / Other Adjustments ({row.currency})
                                        </label>
                                        <input
                                          type="number"
                                          step="0.01"
                                          value={row.other_charges}
                                          onChange={(e) =>
                                            updateExpenseField(row._draftId, 'other_charges', e.target.value)
                                          }
                                          className="ledger-input py-1 text-xs tabular-nums"
                                        />
                                      </div>
                                    </div>
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-semibold text-indigo-800 dark:text-indigo-300">
                                        Items Line ({row.items_line.length})
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => addExpenseLineItem(row._draftId)}
                                        className="btn-secondary py-1 px-2 text-[11px]"
                                      >
                                        <Plus className="w-3 h-3" />
                                        <span>Add Line Item</span>
                                      </button>
                                    </div>
                                    {row.items_line.length === 0 ? (
                                      <p className="text-[11px] text-indigo-700/80 dark:text-indigo-200/75">
                                        No line items extracted. You can edit Original Total Price directly or add line items.
                                      </p>
                                    ) : (
                                      <div className="space-y-2">
                                        {row.items_line.map((it, lIdx) => (
                                          <div
                                            key={lIdx}
                                            className="grid grid-cols-12 gap-2.5 items-end bg-slate-50/95 dark:bg-[#192338] p-2.5 rounded-lg border border-indigo-200/70 dark:border-indigo-400/25"
                                          >
                                            <div className="col-span-4">
                                              <label className="block text-[10px] font-semibold text-indigo-800/80 dark:text-indigo-200/85 mb-1">
                                                Item Name
                                              </label>
                                              <input
                                                type="text"
                                                placeholder="Item Name"
                                                value={it.items_name}
                                                onChange={(e) =>
                                                  updateExpenseLineItem(row._draftId, lIdx, 'items_name', e.target.value)
                                                }
                                                className="ledger-input py-1 text-xs"
                                              />
                                            </div>
                                            <div className="col-span-2">
                                              <label className="block text-[10px] font-semibold text-indigo-800/80 dark:text-indigo-200/85 mb-1">
                                                Quantity
                                              </label>
                                              <input
                                                type="number"
                                                min="1"
                                                step="1"
                                                placeholder="Qty"
                                                value={it.quantity}
                                                onChange={(e) =>
                                                  updateExpenseLineItem(row._draftId, lIdx, 'quantity', e.target.value)
                                                }
                                                className="ledger-input py-1 text-xs tabular-nums"
                                              />
                                            </div>
                                            <div className="col-span-2">
                                              <label className="block text-[10px] font-semibold text-indigo-800/80 dark:text-indigo-200/85 mb-1">
                                                Unit Price
                                              </label>
                                              <input
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                placeholder="Price"
                                                value={it.original_price}
                                                onChange={(e) =>
                                                  updateExpenseLineItem(
                                                    row._draftId,
                                                    lIdx,
                                                    'original_price',
                                                    e.target.value
                                                  )
                                                }
                                                className="ledger-input py-1 text-xs tabular-nums"
                                              />
                                            </div>
                                            <div className="col-span-2">
                                              <label className="block text-[10px] font-semibold text-indigo-800/80 dark:text-indigo-200/85 mb-1">
                                                Tax
                                              </label>
                                              <input
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                placeholder="Tax"
                                                value={it.tax}
                                                onChange={(e) =>
                                                  updateExpenseLineItem(row._draftId, lIdx, 'tax', e.target.value)
                                                }
                                                className="ledger-input py-1 text-xs tabular-nums"
                                              />
                                            </div>
                                            <div className="col-span-1 text-right">
                                              <span className="block text-[10px] font-semibold text-indigo-800/80 dark:text-indigo-200/85 mb-1">
                                                Total
                                              </span>
                                              <div className="py-1 font-bold tabular-nums text-indigo-900 dark:text-indigo-200">
                                                {Number(it.total_price || 0).toFixed(2)}
                                              </div>
                                            </div>
                                            <div className="col-span-1 flex justify-end pb-0.5">
                                              <button
                                                type="button"
                                                onClick={() => removeExpenseLineItem(row._draftId, lIdx)}
                                                className="p-1.5 rounded text-[#DC2626] hover:bg-[#FEF2F2] dark:hover:bg-red-950/50"
                                                title="Delete Line Item"
                                              >
                                                <Trash2 className="w-3.5 h-3.5" />
                                              </button>
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    )}

                                    {/* 单据图片预览框 + 其他信息大号分组 Notes */}
                                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-1">
                                      <div className="lg:col-span-4 bg-slate-50/95 dark:bg-[#192338] p-2.5 rounded-lg border border-indigo-200/70 dark:border-indigo-400/25 space-y-2">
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
                                              className="max-h-44 w-full object-contain rounded"
                                            />
                                          </div>
                                        ) : (
                                          <div className="h-32 rounded-lg border border-dashed border-indigo-200 dark:border-indigo-400/30 flex items-center justify-center text-[11px] text-indigo-700/70 dark:text-indigo-200/60">
                                            No image attached
                                          </div>
                                        )}
                                      </div>

                                      <div className="lg:col-span-8 bg-slate-50/95 dark:bg-[#192338] p-2.5 rounded-lg border border-indigo-200/70 dark:border-indigo-400/25 space-y-1.5">
                                        <label className="block text-[11px] font-semibold text-indigo-800 dark:text-indigo-200">
                                          Notes (Extra Document Details)
                                        </label>
                                        <textarea
                                          rows={6}
                                          value={row.notes}
                                          onChange={(e) => updateExpenseField(row._draftId, 'notes', e.target.value)}
                                          placeholder="Additional receipt details organized by section (e.g. [Merchant Info], [Receipt Details], [Payment & Discounts])..."
                                          className="ledger-input text-xs min-h-[145px] leading-relaxed whitespace-pre-wrap"
                                        />
                                      </div>
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile View: 完整卡片表单，零重叠、零截断 */}
              <div className="md:hidden space-y-3">
                {expenseRows.map((row, idx) => {
                  const isExpanded = Boolean(expandedRowIds[row._draftId]);
                  const hasLines = row.items_line.filter((it) => it.items_name.trim()).length > 0;
                  return (
                    <div
                      key={row._draftId}
                      className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#F1F5F9]">
                        <div className="font-semibold text-[#0F172A] break-words">
                          #{idx + 1} · {formatCurrency(row.total_price, row.currency)}
                        </div>
                        <button
                          type="button"
                          onClick={() => deleteExpenseRow(row._draftId)}
                          className="btn-secondary py-1 px-2 text-xs text-[#DC2626]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-[#64748B] mb-1">Items Name</label>
                          <input
                            type="text"
                            value={row.items_name}
                            onChange={(e) => updateExpenseField(row._draftId, 'items_name', e.target.value)}
                            className="ledger-input py-1.5 text-xs"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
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
                            <label className="block text-[11px] font-semibold text-[#64748B] mb-1">
                              Payment Method
                            </label>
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
                        </div>
                        <div className="grid grid-cols-2 gap-2">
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
                            <label className="block text-[11px] font-semibold text-[#64748B] mb-1">Time</label>
                            <input
                              type="time"
                              step="1"
                              value={row.time}
                              onChange={(e) => updateExpenseField(row._draftId, 'time', e.target.value)}
                              className="ledger-input py-1.5 text-xs"
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] font-semibold text-[#64748B] mb-1">
                              Original Total Price
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              disabled={hasLines}
                              value={row.original_total_price}
                              onChange={(e) =>
                                updateExpenseField(row._draftId, 'original_total_price', e.target.value)
                              }
                              className="ledger-input py-1.5 text-xs tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-[#64748B] mb-1">Total Tax</label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={row.total_tax}
                              onChange={(e) => updateExpenseField(row._draftId, 'total_tax', e.target.value)}
                              className="ledger-input py-1.5 text-xs tabular-nums"
                            />
                          </div>
                        </div>
                        <div className="flex items-center justify-between pt-1 text-[11px] text-[#64748B]">
                          <span>Entry Source: {formatLabel(row.entry_source)}</span>
                          <button
                            type="button"
                            onClick={() => toggleExpand(row._draftId)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-400/30"
                          >
                            {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                            <span>Items Line ({row.items_line.length})</span>
                          </button>
                        </div>

                        {isExpanded && (
                          <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-[#131B2E] border border-indigo-200/80 dark:border-indigo-500/30 space-y-2.5">
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[10px] font-semibold text-indigo-800 dark:text-indigo-200 mb-0.5">
                                  Service Charge
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={row.service_charge}
                                  onChange={(e) =>
                                    updateExpenseField(row._draftId, 'service_charge', e.target.value)
                                  }
                                  className="ledger-input py-1 text-xs tabular-nums"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-semibold text-indigo-800 dark:text-indigo-200 mb-0.5">
                                  Rounding / Adj
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  value={row.other_charges}
                                  onChange={(e) =>
                                    updateExpenseField(row._draftId, 'other_charges', e.target.value)
                                  }
                                  className="ledger-input py-1 text-xs tabular-nums"
                                />
                              </div>
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-indigo-800 dark:text-indigo-300">Items Line</span>
                              <button
                                type="button"
                                onClick={() => addExpenseLineItem(row._draftId)}
                                className="btn-secondary py-1 px-2 text-[11px]"
                              >
                                <Plus className="w-3 h-3" />
                                <span>Add</span>
                              </button>
                            </div>
                            {row.items_line.map((it, lIdx) => (
                              <div
                                key={lIdx}
                                className="p-2.5 rounded-lg bg-slate-50/95 dark:bg-[#192338] border border-indigo-200/70 dark:border-indigo-400/25 space-y-2"
                              >
                                <div className="flex items-end gap-2">
                                  <div className="flex-1 min-w-0">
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
                                      className="ledger-input py-1 text-xs"
                                    />
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => removeExpenseLineItem(row._draftId, lIdx)}
                                    className="p-1.5 rounded text-[#DC2626] hover:bg-[#FEF2F2] dark:hover:bg-red-950/50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                                <div className="grid grid-cols-3 gap-1.5">
                                  <div>
                                    <label className="block text-[10px] font-semibold text-indigo-800/80 dark:text-indigo-200/85 mb-0.5">
                                      Quantity
                                    </label>
                                    <input
                                      type="number"
                                      min="1"
                                      placeholder="Qty"
                                      value={it.quantity}
                                      onChange={(e) =>
                                        updateExpenseLineItem(row._draftId, lIdx, 'quantity', e.target.value)
                                      }
                                      className="ledger-input py-1 text-xs tabular-nums"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-semibold text-indigo-800/80 dark:text-indigo-200/85 mb-0.5">
                                      Unit Price
                                    </label>
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      placeholder="Price"
                                      value={it.original_price}
                                      onChange={(e) =>
                                        updateExpenseLineItem(row._draftId, lIdx, 'original_price', e.target.value)
                                      }
                                      className="ledger-input py-1 text-xs tabular-nums"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-semibold text-indigo-800/80 dark:text-indigo-200/85 mb-0.5">
                                      Tax
                                    </label>
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      placeholder="Tax"
                                      value={it.tax}
                                      onChange={(e) =>
                                        updateExpenseLineItem(row._draftId, lIdx, 'tax', e.target.value)
                                      }
                                      className="ledger-input py-1 text-xs tabular-nums"
                                    />
                                  </div>
                                </div>
                              </div>
                            ))}

                            {/* Mobile: Document Image + Large Sectioned Notes */}
                            <div className="p-2.5 rounded-lg bg-slate-50/95 dark:bg-[#192338] border border-indigo-200/70 dark:border-indigo-400/25 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <label className="text-[10px] font-semibold text-indigo-800 dark:text-indigo-200">
                                  Document Image
                                </label>
                                <div className="flex items-center gap-1.5">
                                  <label className="cursor-pointer px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-400/30">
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
                                      className="px-2 py-0.5 rounded text-[10px] font-semibold text-[#DC2626] border border-[#FECACA] dark:border-red-500/30"
                                    >
                                      Remove
                                    </button>
                                  )}
                                </div>
                              </div>
                              {row.document_image ? (
                                <div className="rounded-lg border border-indigo-200/70 dark:border-indigo-400/25 bg-white dark:bg-[#0F172A] p-1.5">
                                  <img
                                    src={row.document_image}
                                    alt={row.items_name || 'Receipt Document'}
                                    className="max-h-48 w-full object-contain rounded"
                                  />
                                </div>
                              ) : (
                                <div className="h-24 rounded-lg border border-dashed border-indigo-200 dark:border-indigo-400/30 flex items-center justify-center text-[11px] text-indigo-700/70 dark:text-indigo-200/60">
                                  No image attached
                                </div>
                              )}
                            </div>

                            <div className="p-2.5 rounded-lg bg-slate-50/95 dark:bg-[#192338] border border-indigo-200/70 dark:border-indigo-400/25 space-y-1">
                              <label className="block text-[10px] font-semibold text-indigo-800 dark:text-indigo-200">
                                Notes (Extra Document Details)
                              </label>
                              <textarea
                                rows={6}
                                value={row.notes}
                                onChange={(e) => updateExpenseField(row._draftId, 'notes', e.target.value)}
                                placeholder="Additional receipt details organized by section..."
                                className="ledger-input text-xs min-h-[140px] leading-relaxed whitespace-pre-wrap"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              {/* Desktop / Tablet: Income 预览表，与主表完全一致的列 */}
              <div className="hidden md:block rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E5E7EB]">
                      <tr>
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap">No</th>
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap min-w-[190px]">Income Name</th>
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap min-w-[130px]">Category</th>
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap min-w-[130px]">Reference</th>
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap min-w-[140px]">Date</th>
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap min-w-[115px]">Time</th>
                        <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap min-w-[130px]">
                          Total Amount
                        </th>
                        <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F5F9]">
                      {incomeRows.map((row, idx) => {
                        const isExpanded = Boolean(expandedRowIds[row._draftId]);
                        const hasLines = row.items_line.filter((it) => it.items_name.trim()).length > 0;
                        return (
                          <React.Fragment key={row._draftId}>
                            <tr className="align-top">
                              <td className="px-3 py-2.5 font-mono font-semibold text-[#64748B] tabular-nums whitespace-nowrap">
                                {idx + 1}
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="text"
                                  value={row.income_name}
                                  onChange={(e) => updateIncomeField(row._draftId, 'income_name', e.target.value)}
                                  className="ledger-input py-1.5 text-xs"
                                  placeholder="Income Name"
                                />
                                <button
                                  type="button"
                                  onClick={() => toggleExpand(row._draftId)}
                                  className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-400/30 dark:hover:bg-indigo-500/25 transition"
                                >
                                  {isExpanded ? (
                                    <ChevronUp className="w-3 h-3" />
                                  ) : (
                                    <ChevronDown className="w-3 h-3" />
                                  )}
                                  <span>
                                    {row.items_line.length} Line Item{row.items_line.length === 1 ? '' : 's'}
                                  </span>
                                </button>
                              </td>
                              <td className="px-3 py-2">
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
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="text"
                                  value={row.reference}
                                  onChange={(e) => updateIncomeField(row._draftId, 'reference', e.target.value)}
                                  className="ledger-input py-1.5 text-xs font-mono"
                                  placeholder="Optional Ref"
                                />
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="date"
                                  value={row.date}
                                  onChange={(e) => updateIncomeField(row._draftId, 'date', e.target.value)}
                                  className="ledger-input py-1.5 text-xs"
                                />
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="time"
                                  step="1"
                                  value={row.time}
                                  onChange={(e) => updateIncomeField(row._draftId, 'time', e.target.value)}
                                  className="ledger-input py-1.5 text-xs"
                                />
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  disabled={hasLines}
                                  value={row.total_amount}
                                  onChange={(e) => updateIncomeField(row._draftId, 'total_amount', e.target.value)}
                                  className="ledger-input py-1.5 text-xs text-right font-bold text-[#059669] tabular-nums"
                                />
                              </td>
                              <td className="px-3 py-2 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => deleteIncomeRow(row._draftId)}
                                  className="btn-secondary py-1.5 px-2 text-xs text-[#DC2626] hover:border-[#FCA5A5] hover:bg-[#FEF2F2]"
                                  title="Delete Row"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>

                            {isExpanded && (
                              <tr className="bg-indigo-50/60 dark:bg-indigo-950/30">
                                <td colSpan={8} className="px-4 py-3.5">
                                  <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-500/30 bg-indigo-50/70 dark:bg-[#131B2E] p-3.5 space-y-2.5">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-semibold text-indigo-800 dark:text-indigo-300">
                                        Items Line ({row.items_line.length})
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => addIncomeLineItem(row._draftId)}
                                        className="btn-secondary py-1 px-2 text-[11px]"
                                      >
                                        <Plus className="w-3 h-3" />
                                        <span>Add Line Item</span>
                                      </button>
                                    </div>
                                    {row.items_line.length === 0 ? (
                                      <p className="text-[11px] text-indigo-700/80 dark:text-indigo-200/75">
                                        No line items extracted. You can edit Total Amount directly or add line items.
                                      </p>
                                    ) : (
                                      <div className="space-y-2">
                                        {row.items_line.map((it, lIdx) => (
                                          <div
                                            key={lIdx}
                                            className="grid grid-cols-12 gap-2.5 items-end bg-slate-50/95 dark:bg-[#192338] p-2.5 rounded-lg border border-indigo-200/70 dark:border-indigo-400/25"
                                          >
                                            <div className="col-span-4">
                                              <label className="block text-[10px] font-semibold text-indigo-800/80 dark:text-indigo-200/85 mb-1">
                                                Item Name
                                              </label>
                                              <input
                                                type="text"
                                                placeholder="Item Name"
                                                value={it.items_name}
                                                onChange={(e) =>
                                                  updateIncomeLineItem(row._draftId, lIdx, 'items_name', e.target.value)
                                                }
                                                className="ledger-input py-1 text-xs"
                                              />
                                            </div>
                                            <div className="col-span-2">
                                              <label className="block text-[10px] font-semibold text-indigo-800/80 dark:text-indigo-200/85 mb-1">
                                                Quantity
                                              </label>
                                              <input
                                                type="number"
                                                min="1"
                                                step="1"
                                                placeholder="Qty"
                                                value={it.quantity}
                                                onChange={(e) =>
                                                  updateIncomeLineItem(row._draftId, lIdx, 'quantity', e.target.value)
                                                }
                                                className="ledger-input py-1 text-xs tabular-nums"
                                              />
                                            </div>
                                            <div className="col-span-2">
                                              <label className="block text-[10px] font-semibold text-indigo-800/80 dark:text-indigo-200/85 mb-1">
                                                Unit Price
                                              </label>
                                              <input
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                placeholder="Price"
                                                value={it.original_price}
                                                onChange={(e) =>
                                                  updateIncomeLineItem(
                                                    row._draftId,
                                                    lIdx,
                                                    'original_price',
                                                    e.target.value
                                                  )
                                                }
                                                className="ledger-input py-1 text-xs tabular-nums"
                                              />
                                            </div>
                                            <div className="col-span-2">
                                              <label className="block text-[10px] font-semibold text-indigo-800/80 dark:text-indigo-200/85 mb-1">
                                                Tax
                                              </label>
                                              <input
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                placeholder="Tax"
                                                value={it.tax}
                                                onChange={(e) =>
                                                  updateIncomeLineItem(row._draftId, lIdx, 'tax', e.target.value)
                                                }
                                                className="ledger-input py-1 text-xs tabular-nums"
                                              />
                                            </div>
                                            <div className="col-span-1 text-right">
                                              <span className="block text-[10px] font-semibold text-indigo-800/80 dark:text-indigo-200/85 mb-1">
                                                Total
                                              </span>
                                              <div className="py-1 font-bold text-[#059669] dark:text-emerald-400 tabular-nums">
                                                {Number(it.total_price || 0).toFixed(2)}
                                              </div>
                                            </div>
                                            <div className="col-span-1 flex justify-end pb-0.5">
                                              <button
                                                type="button"
                                                onClick={() => removeIncomeLineItem(row._draftId, lIdx)}
                                                className="p-1.5 rounded text-[#DC2626] hover:bg-[#FEF2F2] dark:hover:bg-red-950/50"
                                                title="Delete Line Item"
                                              >
                                                <Trash2 className="w-3.5 h-3.5" />
                                              </button>
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    )}

                                    {/* 单据图片预览框 + 其他信息大号分组 Notes */}
                                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-1">
                                      <div className="lg:col-span-4 bg-slate-50/95 dark:bg-[#192338] p-2.5 rounded-lg border border-indigo-200/70 dark:border-indigo-400/25 space-y-2">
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
                                              className="max-h-44 w-full object-contain rounded"
                                            />
                                          </div>
                                        ) : (
                                          <div className="h-32 rounded-lg border border-dashed border-indigo-200 dark:border-indigo-400/30 flex items-center justify-center text-[11px] text-indigo-700/70 dark:text-indigo-200/60">
                                            No image attached
                                          </div>
                                        )}
                                      </div>

                                      <div className="lg:col-span-8 bg-slate-50/95 dark:bg-[#192338] p-2.5 rounded-lg border border-indigo-200/70 dark:border-indigo-400/25 space-y-1.5">
                                        <label className="block text-[11px] font-semibold text-indigo-800 dark:text-indigo-200">
                                          Notes (Extra Document Details)
                                        </label>
                                        <textarea
                                          rows={6}
                                          value={row.notes}
                                          onChange={(e) => updateIncomeField(row._draftId, 'notes', e.target.value)}
                                          placeholder="Additional payslip, invoice, or transfer details organized by section..."
                                          className="ledger-input text-xs min-h-[145px] leading-relaxed whitespace-pre-wrap"
                                        />
                                      </div>
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile View: Income 完整卡片表单，零重叠、零截断 */}
              <div className="md:hidden space-y-3">
                {incomeRows.map((row, idx) => {
                  const isExpanded = Boolean(expandedRowIds[row._draftId]);
                  const hasLines = row.items_line.filter((it) => it.items_name.trim()).length > 0;
                  return (
                    <div
                      key={row._draftId}
                      className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#F1F5F9]">
                        <div className="font-semibold text-[#059669] break-words">
                          #{idx + 1} · + {formatCurrency(Number(row.total_amount || 0), row.currency)}
                        </div>
                        <button
                          type="button"
                          onClick={() => deleteIncomeRow(row._draftId)}
                          className="btn-secondary py-1 px-2 text-xs text-[#DC2626]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-[#64748B] mb-1">Income Name</label>
                          <input
                            type="text"
                            value={row.income_name}
                            onChange={(e) => updateIncomeField(row._draftId, 'income_name', e.target.value)}
                            className="ledger-input py-1.5 text-xs"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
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
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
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
                            <label className="block text-[11px] font-semibold text-[#64748B] mb-1">Time</label>
                            <input
                              type="time"
                              step="1"
                              value={row.time}
                              onChange={(e) => updateIncomeField(row._draftId, 'time', e.target.value)}
                              className="ledger-input py-1.5 text-xs"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#64748B] mb-1">Total Amount</label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            disabled={hasLines}
                            value={row.total_amount}
                            onChange={(e) => updateIncomeField(row._draftId, 'total_amount', e.target.value)}
                            className="ledger-input py-1.5 text-xs font-bold text-[#059669] tabular-nums"
                          />
                        </div>
                        <div className="flex items-center justify-end">
                          <button
                            type="button"
                            onClick={() => toggleExpand(row._draftId)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-400/30"
                          >
                            {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                            <span>Items Line ({row.items_line.length})</span>
                          </button>
                        </div>

                        {isExpanded && (
                          <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-[#131B2E] border border-indigo-200/80 dark:border-indigo-500/30 space-y-2.5">
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-indigo-800 dark:text-indigo-300">Items Line</span>
                              <button
                                type="button"
                                onClick={() => addIncomeLineItem(row._draftId)}
                                className="btn-secondary py-1 px-2 text-[11px]"
                              >
                                <Plus className="w-3 h-3" />
                                <span>Add</span>
                              </button>
                            </div>
                            {row.items_line.map((it, lIdx) => (
                              <div
                                key={lIdx}
                                className="p-2.5 rounded-lg bg-slate-50/95 dark:bg-[#192338] border border-indigo-200/70 dark:border-indigo-400/25 space-y-2"
                              >
                                <div className="flex items-end gap-2">
                                  <div className="flex-1 min-w-0">
                                    <label className="block text-[10px] font-semibold text-indigo-800/80 dark:text-indigo-200/85 mb-0.5">
                                      Item Name
                                    </label>
                                    <input
                                      type="text"
                                      placeholder="Item Name"
                                      value={it.items_name}
                                      onChange={(e) =>
                                        updateIncomeLineItem(row._draftId, lIdx, 'items_name', e.target.value)
                                      }
                                      className="ledger-input py-1 text-xs"
                                    />
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => removeIncomeLineItem(row._draftId, lIdx)}
                                    className="p-1.5 rounded text-[#DC2626] hover:bg-[#FEF2F2] dark:hover:bg-red-950/50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                                <div className="grid grid-cols-3 gap-1.5">
                                  <div>
                                    <label className="block text-[10px] font-semibold text-indigo-800/80 dark:text-indigo-200/85 mb-0.5">
                                      Quantity
                                    </label>
                                    <input
                                      type="number"
                                      min="1"
                                      placeholder="Qty"
                                      value={it.quantity}
                                      onChange={(e) =>
                                        updateIncomeLineItem(row._draftId, lIdx, 'quantity', e.target.value)
                                      }
                                      className="ledger-input py-1 text-xs tabular-nums"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-semibold text-indigo-800/80 dark:text-indigo-200/85 mb-0.5">
                                      Unit Price
                                    </label>
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      placeholder="Price"
                                      value={it.original_price}
                                      onChange={(e) =>
                                        updateIncomeLineItem(row._draftId, lIdx, 'original_price', e.target.value)
                                      }
                                      className="ledger-input py-1 text-xs tabular-nums"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-semibold text-indigo-800/80 dark:text-indigo-200/85 mb-0.5">
                                      Tax
                                    </label>
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      placeholder="Tax"
                                      value={it.tax}
                                      onChange={(e) =>
                                        updateIncomeLineItem(row._draftId, lIdx, 'tax', e.target.value)
                                      }
                                      className="ledger-input py-1 text-xs tabular-nums"
                                    />
                                  </div>
                                </div>
                              </div>
                            ))}

                            {/* Mobile: Document Image + Large Sectioned Notes */}
                            <div className="p-2.5 rounded-lg bg-slate-50/95 dark:bg-[#192338] border border-indigo-200/70 dark:border-indigo-400/25 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <label className="text-[10px] font-semibold text-indigo-800 dark:text-indigo-200">
                                  Document Image
                                </label>
                                <div className="flex items-center gap-1.5">
                                  <label className="cursor-pointer px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-400/30">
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
                                      className="px-2 py-0.5 rounded text-[10px] font-semibold text-[#DC2626] border border-[#FECACA] dark:border-red-500/30"
                                    >
                                      Remove
                                    </button>
                                  )}
                                </div>
                              </div>
                              {row.document_image ? (
                                <div className="rounded-lg border border-indigo-200/70 dark:border-indigo-400/25 bg-white dark:bg-[#0F172A] p-1.5">
                                  <img
                                    src={row.document_image}
                                    alt={row.income_name || 'Income Document'}
                                    className="max-h-48 w-full object-contain rounded"
                                  />
                                </div>
                              ) : (
                                <div className="h-24 rounded-lg border border-dashed border-indigo-200 dark:border-indigo-400/30 flex items-center justify-center text-[11px] text-indigo-700/70 dark:text-indigo-200/60">
                                  No image attached
                                </div>
                              )}
                            </div>

                            <div className="p-2.5 rounded-lg bg-slate-50/95 dark:bg-[#192338] border border-indigo-200/70 dark:border-indigo-400/25 space-y-1">
                              <label className="block text-[10px] font-semibold text-indigo-800 dark:text-indigo-200">
                                Notes (Extra Document Details)
                              </label>
                              <textarea
                                rows={6}
                                value={row.notes}
                                onChange={(e) => updateIncomeField(row._draftId, 'notes', e.target.value)}
                                placeholder="Additional payslip, invoice, or transfer details organized by section..."
                                className="ledger-input text-xs min-h-[140px] leading-relaxed whitespace-pre-wrap"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* 底部操作栏：记录数 + Cancel + Submit */}
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-1">
          <div className="text-xs text-[#64748B] font-medium">
            {rowsCount > 0 ? (
              <span className="inline-flex items-center gap-1.5 text-[#0F172A] font-semibold">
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
