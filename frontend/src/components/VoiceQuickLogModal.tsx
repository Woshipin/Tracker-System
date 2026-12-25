/**
 * 文件说明：免费语音（Web Speech API）与 WhatsApp 账单文本快捷记账弹窗组件（支持 EN / 中文 / BM 自动解析并一键写入数据库）
 */
'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Sparkles, MessageSquareText, CheckCircle2, ArrowRight } from 'lucide-react';
import { Modal } from './Modal';
import { LoadingButton } from './LoadingButton';
import { apiRequest, withMinDelay } from '@/lib/api';
import { formatCurrency, formatLabel } from '@/lib/format';
import { useAlert } from './AlertProvider';
import { useLanguage } from './LanguageProvider';

interface VoiceQuickLogModalProps {
  open: boolean;
  onClose: () => void;
  entryType?: 'expense' | 'income';
  onSaved?: () => void;
  onFillForm?: (parsed: any) => void;
}

export function VoiceQuickLogModal({
  open,
  onClose,
  entryType = 'expense',
  onSaved,
  onFillForm,
}: VoiceQuickLogModalProps) {
  const { showSuccess, showError } = useAlert();
  const { lang } = useLanguage();

  const [text, setText] = useState('');
  const [textError, setTextError] = useState('');
  const [listening, setListening] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<any>(null);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      setSpeechSupported(Boolean(SR));
    }
    return () => {
      try {
        recognitionRef.current?.stop?.();
      } catch {
        // ignore
      }
    };
  }, []);

  useEffect(() => {
    if (!open) {
      setListening(false);
      setPreview(null);
      setTextError('');
      try {
        recognitionRef.current?.stop?.();
      } catch {
        // ignore
      }
    }
  }, [open]);

  // 1. 启动/停止浏览器内置免费语音识别（Web Speech API，支持中英马三语）
  const toggleVoice = () => {
    if (listening) {
      try {
        recognitionRef.current?.stop?.();
      } catch {
        // ignore
      }
      setListening(false);
      return;
    }

    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      showError('Voice Unavailable', 'Your Browser Does Not Support Free Web Speech API. Paste Text Below Instead.');
      return;
    }

    const recognition = new SR();
    recognition.lang = lang === 'zh' ? 'zh-CN' : lang === 'ms' ? 'ms-MY' : 'en-MY';
    recognition.interimResults = true;
    recognition.continuous = false;

    recognition.onstart = () => setListening(true);
    recognition.onend = () => setListening(false);
    recognition.onerror = () => {
      setListening(false);
      showError('Microphone Notice', 'Could Not Capture Audio. Check Microphone Permission Or Type/Paste Text.');
    };
    recognition.onresult = (event: any) => {
      let transcript = '';
      for (let i = 0; i < event.results.length; i += 1) {
        transcript += event.results[i][0].transcript;
      }
      setText(transcript.trim());
      setTextError('');
    };

    recognitionRef.current = recognition;
    recognition.start();
  };

  // 2. 调用后端解析自然语言 / WhatsApp 文本
  const handleParse = async (autoSave = false) => {
    if (!text.trim()) {
      setTextError('Please Speak Or Paste A Transaction Message First.');
      return;
    }
    setTextError('');
    if (autoSave) setSaving(true);
    else setParsing(true);

    try {
      const endpoint = entryType === 'income' ? '/income/quick-parse' : '/expenses/quick-parse';
      const res = await withMinDelay(
        apiRequest<any>(endpoint, {
          method: 'POST',
          body: { text: text.trim(), entry_type: entryType, auto_save: autoSave },
        }),
        250
      );
      setPreview(res.parsed);

      if (autoSave) {
        showSuccess('Quick Record Saved', res.message);
        setText('');
        setPreview(null);
        onSaved?.();
        onClose();
      } else {
        showSuccess('Parsed Successfully', 'Review The Extracted Details Below And Save.');
      }
    } catch (err: any) {
      showError('Quick Parse Failed', err.message);
    } finally {
      setParsing(false);
      setSaving(false);
    }
  };

  const samplePrompts =
    entryType === 'income'
      ? ['Sold 2 Mechanical Keyboards RM 440', 'Freelance UI Design USD 180', '客户转账买产品 RM 320']
      : [
          'Nasi Lemak Lunch RM 15.50 DuitNow',
          'Grab Ride To KLCC RM 22.80 Card',
          '买电脑书籍 RM 128 刷卡',
          'Clinic Health Checkup RM 180 DuitNow',
        ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        entryType === 'income'
          ? 'Voice & WhatsApp Quick Income Log'
          : 'Voice & WhatsApp Quick Expense Log'
      }
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-4">
        <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-xs text-[#475569] flex items-start gap-2.5">
          <MessageSquareText className="w-4 h-4 text-[#0F172A] shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            Speak naturally using free browser Voice Recognition (EN / 中文 / BM) or paste any WhatsApp bill message. Currency, FX to MYR, category, payment method &amp; LHDN tax tags are detected automatically!
          </p>
        </div>

        {/* 语音录制与文本框 */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-semibold text-[#334155]">
              Voice Transcript Or WhatsApp Note *
            </label>
            <button
              type="button"
              onClick={toggleVoice}
              disabled={!speechSupported}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition border ${
                listening
                  ? 'bg-[#EF4444] text-white border-[#DC2626] animate-pulse'
                  : 'bg-[#111827] text-white border-[#111827] hover:opacity-90 disabled:opacity-40'
              }`}
            >
              {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              <span>{listening ? 'Stop Recording' : 'Start Free Voice Input'}</span>
            </button>
          </div>

          <textarea
            rows={3}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (textError) setTextError('');
            }}
            placeholder='Example: "Nasi Lemak Lunch RM 15.50 DuitNow" or "买书 RM 120 刷卡"'
            className={`ledger-input text-sm ${textError ? 'ledger-input-error' : ''}`}
          />
          {textError && <span className="field-error-text">{textError}</span>}

          {/* 快捷示例模板 */}
          <div className="flex flex-wrap gap-1.5 pt-1">
            {samplePrompts.map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => {
                  setText(sample);
                  setTextError('');
                }}
                className="px-2.5 py-1 rounded-full text-[11px] bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#334155] border border-[#E2E8F0] transition"
              >
                {sample}
              </button>
            ))}
          </div>
        </div>

        {/* 解析预览卡片 */}
        {preview && (
          <div className="p-4 rounded-xl bg-[#ECFDF5]/60 border border-[#A7F3D0] space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#065F46] inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                <span>Smart Parsed Preview</span>
              </span>
              <span className="font-bold text-sm text-[#0F172A] tabular-nums">
                {formatCurrency(preview.total_price ?? preview.total_amount, preview.currency)}
                {preview.currency !== 'MYR' && (
                  <span className="text-[11px] font-medium text-[#475569] ml-1.5">
                    (≈ RM {Number(preview.base_amount_myr || 0).toFixed(2)})
                  </span>
                )}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[#334155]">
              <div>
                <span className="text-[#64748B]">Name:</span>{' '}
                <strong className="text-[#0F172A]">
                  {formatLabel(preview.items_name || preview.income_name)}
                </strong>
              </div>
              <div>
                <span className="text-[#64748B]">Category:</span>{' '}
                <strong className="text-[#0F172A]">{formatLabel(preview.category)}</strong>
              </div>
              <div>
                <span className="text-[#64748B]">Payment:</span>{' '}
                <strong className="text-[#0F172A]">{formatLabel(preview.payment_method)}</strong>
              </div>
              {entryType === 'expense' && (
                <div>
                  <span className="text-[#64748B]">LHDN Tax Tag:</span>{' '}
                  <strong className="text-[#0F172A]">
                    {preview.tax_relief_category === 'none'
                      ? 'None'
                      : formatLabel(preview.tax_relief_category)}
                  </strong>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 底部操作按钮 */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#E5E7EB]">
          <button type="button" onClick={onClose} className="btn-secondary text-xs py-2">
            Cancel
          </button>
          <LoadingButton
            type="button"
            variant="secondary"
            loading={parsing}
            loadingText="Parsing..."
            onClick={() => handleParse(false)}
            className="text-xs py-2"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Preview Parse</span>
          </LoadingButton>
          {preview && onFillForm && (
            <button
              type="button"
              onClick={() => {
                onFillForm(preview);
                onClose();
              }}
              className="btn-secondary text-xs py-2"
            >
              <span>Edit In Form</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
          <LoadingButton
            type="button"
            loading={saving}
            loadingText="Saving..."
            onClick={() => handleParse(true)}
            className="text-xs py-2"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Parse &amp; Save Now</span>
          </LoadingButton>
        </div>
      </div>
    </Modal>
  );
}
