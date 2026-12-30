/**
 * 文件说明：实时语音（边说边出字 + 结束后 AI 任意语言精准校准）与 WhatsApp 文本快捷记账弹窗组件
 * 流程：边说边实时显示文字 -> 用户可直接修改文字 -> 点击 Preview Parse / Parse & Save Now 由 AI 保留用户原语言优化为最适合数据库的字段并存入 DB。
 */
'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Sparkles, MessageSquareText, CheckCircle2, ArrowRight, Loader2, Globe, ChevronDown, Check } from 'lucide-react';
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

const VOICE_LANG_OPTIONS = [
  { value: 'auto', label: 'Auto (Any Language)' },
  { value: 'zh-CN', label: '中文 (普通话)' },
  { value: 'yue-Hant-HK', label: '粵語 (Cantonese)' },
  { value: 'en-MY', label: 'English' },
  { value: 'ms-MY', label: 'Bahasa Melayu' },
  { value: 'ja-JP', label: '日本語' },
  { value: 'ko-KR', label: '한국어' },
  { value: 'ta-MY', label: 'தமிழ் (Tamil)' },
  { value: 'th-TH', label: 'ภาษาไทย' },
];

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
  const [voiceLang, setVoiceLang] = useState('auto');
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const langMenuRef = useRef<HTMLDivElement | null>(null);
  const [listening, setListening] = useState(false);
  const [refining, setRefining] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [micSupported, setMicSupported] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<any>(null);

  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const baseTextBeforeRecRef = useRef('');
  const srSegmentBaseRef = useRef('');
  const latestTextRef = useRef('');
  const listeningRef = useRef(false);
  const discardOnStopRef = useRef(false);
  const hasSpokenRef = useRef(false);
  const lastVoiceAtRef = useRef(0);

  useEffect(() => {
    latestTextRef.current = text;
  }, [text]);

  // 0. 独立可复用的自动/手动 Preview Parse 逻辑（语音结束后自动触发，期间展示 Loading）
  const runPreviewParse = async (inputText: string, showToast = false) => {
    const clean = inputText.trim();
    if (!clean) return;
    setTextError('');
    setParsing(true);
    try {
      const endpoint = entryType === 'income' ? '/income/quick-parse' : '/expenses/quick-parse';
      const res = await withMinDelay(
        apiRequest<any>(endpoint, {
          method: 'POST',
          body: { text: clean, entry_type: entryType, auto_save: false },
        }),
        200
      );
      setPreview(res.parsed);
      if (showToast) {
        showSuccess('Parsed Successfully', 'Review The AI-Optimized Details Below And Save.');
      }
    } catch (err: any) {
      if (showToast) {
        showError('Quick Parse Failed', err.message);
      }
    } finally {
      setParsing(false);
    }
  };

  const stopAudioMonitor = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setAudioLevel(0);
  };

  const stopLiveSpeech = () => {
    try {
      recognitionRef.current?.stop?.();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
  };

  const cleanupMedia = (discard = true) => {
    if (discard) {
      discardOnStopRef.current = true;
    }
    listeningRef.current = false;
    stopAudioMonitor();
    stopLiveSpeech();
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } catch {
      // ignore
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    setListening(false);
    setRecordSeconds(0);
  };

  // 手动结束或 10 秒无语音自动结束录音（discard=true 时直接关闭不触发 AI 校准与预览）
  const finishVoiceRecording = (discard = false) => {
    discardOnStopRef.current = discard;
    listeningRef.current = false;
    stopAudioMonitor();
    stopLiveSpeech();
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setListening(false);
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
        return;
      }
    } catch {
      // ignore
    }
    cleanupMedia(discard);
    if (!discard) {
      const liveFallback = latestTextRef.current.trim();
      if (liveFallback) {
        void runPreviewParse(liveFallback, false);
      }
    }
  };

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const hasMedia =
        typeof navigator?.mediaDevices?.getUserMedia === 'function' &&
        typeof MediaRecorder !== 'undefined';
      const hasSR = Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
      setMicSupported(hasMedia || hasSR);
    }
    return () => {
      cleanupMedia();
    };
  }, []);

  useEffect(() => {
    if (!open) {
      cleanupMedia();
      setRefining(false);
      setLangMenuOpen(false);
      setPreview(null);
      setTextError('');
    }
  }, [open]);

  useEffect(() => {
    if (!langMenuOpen) return;
    const onDocClick = (ev: MouseEvent) => {
      if (langMenuRef.current && !langMenuRef.current.contains(ev.target as Node)) {
        setLangMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [langMenuOpen]);

  // 1. 实时语音输入：
  //    - 手动点击 Start Voice 开始，手动点击 Stop 结束
  //    - 关闭 Modal 时立即中止并丢弃；连续超过 10 秒无语音时自动关闭语音功能
  //    - 说话时：浏览器 SpeechRecognition 实时边说边出字；结束后由 Gemini AI 任意语言精准校准并自动 Preview Parse
  const toggleVoice = async () => {
    if (refining || parsing || saving) return;

    if (listening) {
      finishVoiceRecording(false);
      return;
    }

    discardOnStopRef.current = false;
    hasSpokenRef.current = false;
    lastVoiceAtRef.current = Date.now();
    baseTextBeforeRecRef.current = text.trim();
    srSegmentBaseRef.current = text.trim();
    setTextError('');

    // (A) 启动浏览器实时语音转写，实现“边说边出字”（若浏览器中途静默断开且仍在录音，则自动续连）
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const startLiveSpeechRecognition = () => {
      if (!SR) return;
      try {
        const recognition = new SR();
        const fallbackBrowserLang =
          lang === 'zh' ? 'zh-CN' : lang === 'ms' ? 'ms-MY' : navigator.language || 'zh-CN';
        recognition.lang = voiceLang === 'auto' ? fallbackBrowserLang : voiceLang;
        recognition.interimResults = true;
        recognition.continuous = true;
        recognition.onresult = (event: any) => {
          let liveTranscript = '';
          for (let i = 0; i < event.results.length; i += 1) {
            liveTranscript += event.results[i][0].transcript;
          }
          if (liveTranscript.trim()) {
            hasSpokenRef.current = true;
            lastVoiceAtRef.current = Date.now();
          }
          const prefix = srSegmentBaseRef.current;
          const combined = prefix ? `${prefix} ${liveTranscript.trim()}` : liveTranscript.trim();
          setText(combined);
          setTextError('');
        };
        recognition.onerror = () => {
          // 静默忽略，由 MediaRecorder + Gemini AI 兜底精准转写
        };
        recognition.onend = () => {
          if (listeningRef.current) {
            srSegmentBaseRef.current = latestTextRef.current.trim();
            startLiveSpeechRecognition();
          }
        };
        recognitionRef.current = recognition;
        recognition.start();
      } catch {
        // ignore
      }
    };
    startLiveSpeechRecognition();

    // (B) 同步启动 MediaRecorder 录制原声，停录后由 Gemini AI 做任意语言精准校准
    if (typeof navigator?.mediaDevices?.getUserMedia === 'function' && typeof MediaRecorder !== 'undefined') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        audioChunksRef.current = [];

        const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
        const mimeType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';
        const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            audioChunksRef.current.push(ev.data);
          }
        };

        recorder.onstop = async () => {
          const shouldDiscard = discardOnStopRef.current;
          discardOnStopRef.current = false;
          listeningRef.current = false;
          stopAudioMonitor();
          stopLiveSpeech();
          if (mediaStreamRef.current) {
            mediaStreamRef.current.getTracks().forEach((track) => track.stop());
            mediaStreamRef.current = null;
          }
          const blobType = recorder.mimeType || mimeType || 'audio/webm';
          const blob = new Blob(audioChunksRef.current, { type: blobType });
          audioChunksRef.current = [];
          setRecordSeconds(0);

          if (shouldDiscard) {
            return;
          }

          if (blob.size < 400) {
            const liveFallback = latestTextRef.current.trim();
            if (liveFallback) {
              await runPreviewParse(liveFallback, false);
            }
            return;
          }

          setRefining(true);
          let finalTranscript = latestTextRef.current.trim();
          try {
            const ext = blobType.includes('mp4') ? 'm4a' : blobType.includes('ogg') ? 'ogg' : 'webm';
            const fd = new FormData();
            fd.append('audio', blob, `voice.${ext}`);
            const endpoint = entryType === 'income' ? '/income/voice-transcribe' : '/expenses/voice-transcribe';
            const res = await apiRequest<{ transcript: string; detected_language?: string; parsed?: any }>(endpoint, {
              method: 'POST',
              body: fd,
              isFormData: true,
            });
            if (res.transcript && res.transcript.trim()) {
              const prefix = baseTextBeforeRecRef.current;
              finalTranscript = prefix ? `${prefix} ${res.transcript.trim()}` : res.transcript.trim();
              setText(finalTranscript);
            }
          } catch {
            // 若 AI 校准失败，保留实时已转写文字供自动 Preview Parse 使用
          }

          // 语音结束后自动运行 Preview Parse（在结束 refining 前先置 parsing=true，避免按钮在两个阶段之间闪烁可点）
          if (finalTranscript) {
            setParsing(true);
            setRefining(false);
            await runPreviewParse(finalTranscript, false);
          } else {
            setRefining(false);
          }
        };

        mediaRecorderRef.current = recorder;
        recorder.start();
        listeningRef.current = true;
        setListening(true);
        setRecordSeconds(0);
        lastVoiceAtRef.current = Date.now();
        timerRef.current = setInterval(() => {
          setRecordSeconds((s) => s + 1);
          // 连续超过 10 秒无语音，自动关闭语音功能
          if (Date.now() - lastVoiceAtRef.current >= 10000) {
            const noSpeechAtAll =
              !hasSpokenRef.current && latestTextRef.current.trim() === baseTextBeforeRecRef.current;
            finishVoiceRecording(noSpeechAtAll);
          }
        }, 1000);

        // 实时音量监测（有语音则刷新最后说话时间，连续 10 秒无语音则自动关闭）
        try {
          const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
          if (AudioCtx) {
            const ctx = new AudioCtx();
            audioCtxRef.current = ctx;
            const source = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 512;
            source.connect(analyser);
            const dataArray = new Uint8Array(analyser.fftSize);

            const monitor = () => {
              if (!mediaRecorderRef.current || mediaRecorderRef.current.state !== 'recording') return;
              analyser.getByteTimeDomainData(dataArray);
              let sum = 0;
              for (let i = 0; i < dataArray.length; i += 1) {
                const v = (dataArray[i] - 128) / 128;
                sum += v * v;
              }
              const rms = Math.sqrt(sum / dataArray.length);
              setAudioLevel(Math.min(100, Math.round(rms * 420)));

              if (rms > 0.025) {
                hasSpokenRef.current = true;
                lastVoiceAtRef.current = Date.now();
              } else if (Date.now() - lastVoiceAtRef.current >= 10000) {
                const noSpeechAtAll =
                  !hasSpokenRef.current && latestTextRef.current.trim() === baseTextBeforeRecRef.current;
                finishVoiceRecording(noSpeechAtAll);
                return;
              }
              rafRef.current = requestAnimationFrame(monitor);
            };
            rafRef.current = requestAnimationFrame(monitor);
          }
        } catch {
          // ignore
        }
      } catch {
        cleanupMedia(true);
        showError('Microphone Permission Denied', 'Please Allow Microphone Access In Your Browser Or Type/Paste Text.');
      }
    } else if (SR) {
      listeningRef.current = true;
      setListening(true);
      setRecordSeconds(0);
      lastVoiceAtRef.current = Date.now();
      timerRef.current = setInterval(() => {
        setRecordSeconds((s) => s + 1);
        if (Date.now() - lastVoiceAtRef.current >= 10000) {
          const noSpeechAtAll =
            !hasSpokenRef.current && latestTextRef.current.trim() === baseTextBeforeRecRef.current;
          finishVoiceRecording(noSpeechAtAll);
        }
      }, 1000);
    } else {
      showError('Voice Unavailable', 'Your Browser Does Not Support Voice Input. Please Type Or Paste Text Below.');
    }
  };

  // 2. 点击 Preview Parse 或 Parse & Save Now：由 AI 按用户原语言优化为最适合 DB 的结构并保存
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
        showSuccess('Parsed Successfully', 'Review The AI-Optimized Details Below And Save.');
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

  const formatTimer = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  const isActionLocked = listening || refining || parsing || saving;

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
          <p className="leading-relaxed break-words">
            Words appear <strong className="text-[#0F172A]">in real time</strong> as you speak in any language. You can edit the text freely, then click <strong className="text-[#0F172A]">Preview Parse</strong> or <strong className="text-[#0F172A]">Parse &amp; Save Now</strong> — AI will optimize and save it in your spoken language!
          </p>
        </div>

        {/* 语音录制与文本框 */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-semibold text-[#334155]">
              Voice Transcript Or WhatsApp Note *
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              <div ref={langMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setLangMenuOpen((v) => !v)}
                  disabled={isActionLocked}
                  aria-label="Voice Language"
                  aria-expanded={langMenuOpen}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition border bg-[#111827] text-white border-[#334155] hover:opacity-90 disabled:opacity-40"
                >
                  <Globe className="w-3.5 h-3.5 shrink-0" />
                  <span>{VOICE_LANG_OPTIONS.find((o) => o.value === voiceLang)?.label || 'Auto (Any Language)'}</span>
                  <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${langMenuOpen ? 'rotate-180' : ''}`} />
                </button>
                {langMenuOpen && (
                  <div className="absolute right-0 mt-1.5 w-48 rounded-xl border border-[#E2E8F0] bg-white shadow-xl py-1.5 z-50 max-h-60 overflow-y-auto">
                    {VOICE_LANG_OPTIONS.map((opt) => {
                      const active = opt.value === voiceLang;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            setVoiceLang(opt.value);
                            setLangMenuOpen(false);
                          }}
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs transition ${
                            active
                              ? 'bg-[#F1F5F9] font-bold text-[#0F172A]'
                              : 'text-[#334155] hover:bg-[#F8FAFC]'
                          }`}
                        >
                          <span className="truncate">{opt.label}</span>
                          {active && <Check className="w-3.5 h-3.5 text-[#059669] shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={toggleVoice}
                disabled={!micSupported || refining || parsing || saving}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition border ${
                  listening
                    ? 'bg-[#EF4444] text-white border-[#DC2626] animate-pulse'
                    : 'bg-[#111827] text-white border-[#334155] hover:opacity-90 disabled:opacity-40'
                }`}
              >
                {refining ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : listening ? (
                  <MicOff className="w-3.5 h-3.5" />
                ) : (
                  <Mic className="w-3.5 h-3.5" />
                )}
                <span>
                  {refining
                    ? 'Refining...'
                    : listening
                    ? `Stop (${formatTimer(recordSeconds)})`
                    : 'Start Voice'}
                </span>
              </button>
            </div>
          </div>

          {listening && (
            <div className="p-2.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[11px] text-[#991B1B] space-y-1.5">
              <div className="flex items-center justify-between gap-2 font-semibold">
                <span>Listening... Click Stop when done (auto-stops after 10s without voice)</span>
                <span className="tabular-nums">{formatTimer(recordSeconds)}</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#FEE2E2] overflow-hidden">
                <div
                  className="h-full bg-[#EF4444] transition-all duration-75"
                  style={{ width: `${Math.max(6, audioLevel)}%` }}
                />
              </div>
            </div>
          )}

          {refining && (
            <div className="p-2 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-[11px] text-[#1D4ED8] flex items-center gap-2 font-semibold">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>AI is refining your transcript for any language...</span>
            </div>
          )}

          <textarea
            rows={3}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (textError) setTextError('');
            }}
            placeholder='Speak in any language or type e.g. "我吃鸡饭 RM 12 用 DuitNow" / "Nasi Lemak RM 15.50"'
            className={`ledger-input text-sm ${textError ? 'ledger-input-error' : ''}`}
          />
          {textError && <span className="field-error-text">{textError}</span>}

          {/* 快捷示例模板 */}
          <div className="flex flex-wrap gap-1.5 pt-1">
            {samplePrompts.map((sample) => (
              <button
                key={sample}
                type="button"
                disabled={isActionLocked}
                onClick={() => {
                  setText(sample);
                  setTextError('');
                }}
                className="px-2.5 py-1 rounded-full text-[11px] bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#334155] border border-[#E2E8F0] transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {sample}
              </button>
            ))}
          </div>
        </div>

        {/* 自动 / 手动 Preview Parse 加载态 */}
        {parsing && (
          <div className="p-3.5 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-xs text-[#1D4ED8] flex items-center gap-2.5 font-semibold">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span>AI is optimizing &amp; generating preview...</span>
          </div>
        )}

        {/* 解析预览卡片 */}
        {!parsing && preview && (
          <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#A7F3D0] space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-[#059669] inline-flex items-center gap-1.5">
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
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[#334155]">
              <div className="break-words">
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
            disabled={isActionLocked}
            onClick={() => handleParse(false)}
            className="text-xs py-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Preview Parse</span>
          </LoadingButton>
          {preview && onFillForm && (
            <button
              type="button"
              disabled={isActionLocked}
              onClick={() => {
                onFillForm(preview);
                onClose();
              }}
              className="btn-secondary text-xs py-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <span>Edit In Form</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
          <LoadingButton
            type="button"
            loading={saving}
            loadingText="Saving..."
            disabled={isActionLocked}
            onClick={() => handleParse(true)}
            className="text-xs py-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Parse &amp; Save Now</span>
          </LoadingButton>
        </div>
      </div>
    </Modal>
  );
}
