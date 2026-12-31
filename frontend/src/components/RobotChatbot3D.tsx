/**
 * 文件说明：3D 机器人 AI 财务分析与 Function Calling 聊天组件（已升级 SSE 实时流式打字输出、免费语音输入、大尺寸舒适聊天区与 PostgreSQL 持久保存）
 */
'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Plus,
  Send,
  Sparkles,
  MessageSquare,
  Trash2,
  RefreshCw,
  CheckCircle2,
  ShieldAlert,
  Mic,
  MicOff,
  ThumbsUp,
  ThumbsDown,
} from 'lucide-react';
import { apiRequest, fetchApiWithFallback, getStoredToken, withMinDelay } from '@/lib/api';
import { useAlert } from './AlertProvider';
import { useAuth } from './AuthProvider';
import { useLanguage } from './LanguageProvider';
import { LoadingButton } from './LoadingButton';

// AI SSE 流式接口统一走 fetchApiWithFallback（本地优先，失败自动回退生产后端）

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
  feedback_rating?: 'up' | 'down' | null;
  feedback_reason?: string | null;
}

interface ChatSession {
  id: string;
  title: string;
  updated_at: string;
  messages: ChatMessage[];
}

// 1. 3D 质感 SVG 机器人头像
export function Robot3DAvatar({ size = 44 }: { size?: number }) {
  return (
    <div
      className="relative flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 80 80" width={size} height={size} className="drop-shadow-md">
        <defs>
          <radialGradient id="headShell" cx="35%" cy="28%" r="70%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="55%" stopColor="#E2E8F0" />
            <stop offset="100%" stopColor="#94A3B8" />
          </radialGradient>
          <linearGradient id="visorGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#0F172A" />
            <stop offset="55%" stopColor="#1E293B" />
            <stop offset="100%" stopColor="#334155" />
          </linearGradient>
          <radialGradient id="eyeGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#5EEAD4" />
            <stop offset="70%" stopColor="#14B8A6" />
            <stop offset="100%" stopColor="#0F766E" stopOpacity="0.4" />
          </radialGradient>
          <linearGradient id="antennaGrad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#94A3B8" />
            <stop offset="100%" stopColor="#334155" />
          </linearGradient>
        </defs>
        <ellipse cx="40" cy="73" rx="18" ry="4" fill="rgba(15,23,42,0.12)" />
        <rect x="38" y="8" width="4" height="10" rx="2" fill="url(#antennaGrad)" />
        <circle cx="40" cy="7" r="4" fill="url(#eyeGlow)" />
        <rect x="9" y="34" width="7" height="16" rx="3.5" fill="url(#antennaGrad)" />
        <rect x="64" y="34" width="7" height="16" rx="3.5" fill="url(#antennaGrad)" />
        <rect x="14" y="16" width="52" height="42" rx="16" fill="url(#headShell)" stroke="#CBD5E1" strokeWidth="1.5" />
        <ellipse cx="29" cy="23" rx="10" ry="3.5" fill="#FFFFFF" opacity="0.7" />
        <rect x="21" y="27" width="38" height="21" rx="9" fill="url(#visorGrad)" />
        <circle cx="32" cy="37.5" r="4.2" fill="url(#eyeGlow)" />
        <circle cx="48" cy="37.5" r="4.2" fill="url(#eyeGlow)" />
        <circle cx="30.8" cy="36" r="1.2" fill="#FFFFFF" />
        <circle cx="46.8" cy="36" r="1.2" fill="#FFFFFF" />
        <path d="M36 43 Q40 45.5 44 43" fill="none" stroke="#5EEAD4" strokeWidth="1.6" strokeLinecap="round" />
        <rect x="28" y="58" width="24" height="7" rx="3.5" fill="#334155" />
      </svg>
    </div>
  );
}

// 2. 将 AI 回复中的 **加粗** 标记渲染为清晰的加粗排版，并隐藏内部二次确认技术标记
function renderRichText(text: string) {
  const cleaned = String(text || '').replace(/\n?`?\[CONFIRM_DELETE:[^\]]+\]`?/g, '').trim();
  const parts = cleaned.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function formatRelative(iso?: string): string {
  if (!iso) return 'now';
  const diffMin = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  return `${Math.round(diffHr / 24)}d`;
}

export function RobotChatbot3D({
  onQuotaUsed,
  onDataMutated,
  compact = false,
  mode = 'personal',
}: {
  onQuotaUsed?: () => void;
  onDataMutated?: (modules: string[]) => void;
  compact?: boolean;
  mode?: 'personal' | 'saas_executive';
}) {
  const isBossMode = mode === 'saas_executive';
  const { user, refreshNotificationCount } = useAuth();
  const { lang, t } = useLanguage();
  const { showSuccess, showError } = useAlert();

  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [openingGreeting, setOpeningGreeting] = useState<string>('');
  const [lastExecutedTools, setLastExecutedTools] = useState<
    Array<{ name: string; ok: boolean; permissionDenied?: boolean }>
  >([]);
  const [input, setInput] = useState('');
  const [inputError, setInputError] = useState('');
  const [sending, setSending] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [feedbackBusyId, setFeedbackBusyId] = useState<string>('');
  const [localFeedback, setLocalFeedback] = useState<Record<string, 'up' | 'down'>>({});

  // SSE 实时流式消息状态
  const [pendingUserMsg, setPendingUserMsg] = useState<string>('');
  const [streamingReply, setStreamingReply] = useState<string>('');
  const [streamStatus, setStreamStatus] = useState<string>('');

  // 免费浏览器语音输入状态
  const [listening, setListening] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const recognitionRef = useRef<any>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const chatContainerRef = useRef<HTMLDivElement | null>(null);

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

  // 3. 每次打开聊天机器人或切换语言时，获取对应语言的温暖自我介绍问候语（老板模式为 SaaS 经营顾问问候）
  useEffect(() => {
    let mounted = true;
    const loadGreeting = async () => {
      const name = user?.fullName || 'Boss';
      if (isBossMode) {
        if (!mounted) return;
        if (lang === 'zh') {
          setOpeningGreeting(
            `你好 ${name} 老板！我是小追 (Aria)，你的 Tracker System SaaS 经营 AI 顾问 ✨ 想查看全平台总营收、注册用户与角色分布、各套餐订阅转化率或 AI 调用情况吗？直接问我，或者点击右上角一键生成经营分析报告！`
          );
        } else if (lang === 'ms') {
          setOpeningGreeting(
            `Hai Bos ${name}! Saya Aria, Penasihat AI Eksekutif SaaS anda ✨ Ingin semak jumlah hasil langganan, bilangan pengguna, kadar penukaran pelan atau penggunaan AI platform? Tanya sahaja atau klik Analisis Eksekutif!`
          );
        } else {
          setOpeningGreeting(
            `Hi ${name}! I'm Aria, your SaaS Executive AI Business Advisor ✨ Ask me about total revenue earned, registered users, paid plan subscribers, MRR/ARR, or click Run Executive AI Analysis for a live PostgreSQL board report!`
          );
        }
        return;
      }

      try {
        const res = await apiRequest<{ greeting: string }>(
          `/dashboard/ai-chat/greeting?lang=${lang}`
        );
        if (mounted && res.greeting) setOpeningGreeting(res.greeting);
      } catch {
        if (mounted) {
          if (lang === 'en') {
            setOpeningGreeting(
              `Hi ${name}! I'm Aria, your friendly Tracker System AI financial assistant ✨ What can I help you with today?`
            );
          } else if (lang === 'ms') {
            setOpeningGreeting(
              `Hai ${name}! Saya Aria, pembantu kewangan pintar Tracker System anda ✨ Apa yang boleh saya bantu hari ini?`
            );
          } else {
            setOpeningGreeting(
              `你好 ${name}！我是小追 (Aria)，你的 Tracker System 专属智能财务助手 ✨ 今天能为你做什么呢？`
            );
          }
        }
      }
    };
    loadGreeting();
    return () => {
      mounted = false;
    };
  }, [user?.fullName, lang, isBossMode]);

  // 4. 从 PostgreSQL 加载全部历史聊天会话
  const loadSessions = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const res = await apiRequest<{ sessions: ChatSession[] }>('/dashboard/ai-chat/sessions');
      const list = res.sessions || [];
      setSessions(list);
      setActiveId((prev) => (prev && list.some((s) => s.id === prev) ? prev : list[0]?.id || ''));
    } catch (err: any) {
      showError('AI Chat Load Failed', err.message);
    } finally {
      setLoadingSessions(false);
    }
  }, [showError]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const activeSession = sessions.find((s) => s.id === activeId) || sessions[0];

  useEffect(() => {
    const el = chatContainerRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    }
  }, [activeSession?.messages?.length, openingGreeting, streamingReply, pendingUserMsg]);

  // 5. 浏览器免费语音听写（Web Speech API）
  const toggleVoiceInput = () => {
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
    if (!SR) return;
    const rec = new SR();
    rec.lang = lang === 'zh' ? 'zh-CN' : lang === 'ms' ? 'ms-MY' : 'en-MY';
    rec.interimResults = true;
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    rec.onresult = (ev: any) => {
      let transcript = '';
      for (let i = 0; i < ev.results.length; i += 1) {
        transcript += ev.results[i][0].transcript;
      }
      setInput(transcript.trim());
      setInputError('');
    };
    recognitionRef.current = rec;
    rec.start();
  };

  // 6. 新建/删除聊天会话
  const createNewConversation = async () => {
    try {
      const res = await apiRequest<{ session: ChatSession }>('/dashboard/ai-chat/sessions', {
        method: 'POST',
        body: { title: 'New Conversation', lang },
      });
      setSessions((prev) => [res.session, ...prev]);
      setActiveId(res.session.id);
      setLastExecutedTools([]);
      showSuccess('New Conversation', 'New AI Chat Session Created In Database.');
    } catch (err: any) {
      showError('Create Conversation Failed', err.message);
    }
  };

  const deleteSession = async (id: string) => {
    try {
      await apiRequest(`/dashboard/ai-chat/sessions/${id}`, { method: 'DELETE' });
      showSuccess('Conversation Deleted', 'AI Chat Session Deleted From Database.');
      await loadSessions();
    } catch (err: any) {
      showError('Delete Failed', err.message);
    }
  };

  // 6b. 提交 AI 回复 👍/👎 质量反馈（自动脱敏写入待审核数据飞轮队列）
  const handleMessageFeedback = async (messageId: string, rating: 'up' | 'down') => {
    if (!messageId || feedbackBusyId === messageId) return;
    setFeedbackBusyId(messageId);
    try {
      await apiRequest('/dashboard/ai-chat/feedback', {
        method: 'POST',
        body: { messageId, rating },
      });
      setLocalFeedback((prev) => ({ ...prev, [messageId]: rating }));
      setSessions((prev) =>
        prev.map((sess) => ({
          ...sess,
          messages: (sess.messages || []).map((m) =>
            m.id === messageId ? { ...m, feedback_rating: rating } : m
          ),
        }))
      );
      showSuccess('Feedback Saved', 'Feedback Recorded. Thank You For Helping Aria Improve!');
    } catch (err: any) {
      showError('Feedback Failed', err.message);
    } finally {
      setFeedbackBusyId('');
    }
  };

  // 7. 发送提问并通过 SSE 实时流式接收回复（异常时自动平滑降级到标准 POST）
  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    const text = input.trim();
    if (!text) {
      setInputError('Please Enter A Message Before Sending.');
      return;
    }
    setInputError('');
    setInput('');
    setSending(true);
    setPendingUserMsg(text);
    setStreamingReply('');
    setStreamStatus('Connecting live SSE stream...');
    setLastExecutedTools([]);

    let donePayload: any = null;

    // 老板 SaaS Executive 模式直接调用全平台经营问答接口
    if (isBossMode) {
      setStreamStatus('Analyzing live PostgreSQL platform revenue & subscribers...');
      try {
        donePayload = await withMinDelay(
          apiRequest<any>('/subscriptions/admin/ai-chat', {
            method: 'POST',
            body: { session_id: activeSession?.id || null, message: text },
          }),
          280
        );
      } catch (err: any) {
        showError('SaaS AI Advisor Unavailable', err.message);
        setPendingUserMsg('');
        setStreamingReply('');
        setStreamStatus('');
        setSending(false);
        return;
      }
      setPendingUserMsg('');
      setStreamingReply('');
      setStreamStatus('');
      await loadSessions();
      if (donePayload?.sessionId) setActiveId(donePayload.sessionId);
      if (Array.isArray(donePayload?.executedTools)) setLastExecutedTools(donePayload.executedTools);
      onQuotaUsed?.();
      setSending(false);
      return;
    }

    try {
      const token = getStoredToken();
      const res = await fetchApiWithFallback('/dashboard/ai-chat/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        credentials: 'include',
        body: JSON.stringify({
          session_id: activeSession?.id || null,
          message: text,
        }),
      });

      if (!res.ok || !res.body) {
        throw new Error('SSE stream fallback');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';

        for (const frame of frames) {
          const evMatch = frame.match(/event:\s*(\S+)/);
          const dataMatch = frame.match(/data:\s*([\s\S]+)/);
          if (!dataMatch) continue;
          const evType = evMatch ? evMatch[1] : 'token';
          try {
            const parsed = JSON.parse(dataMatch[1].trim());
            if (evType === 'status' && parsed.label) {
              setStreamStatus(parsed.label);
            } else if (evType === 'tool') {
              setLastExecutedTools((prev) => [...prev, parsed]);
            } else if (evType === 'token' && parsed.delta) {
              setStreamStatus('');
              setStreamingReply((prev) => prev + parsed.delta);
            } else if (evType === 'done') {
              donePayload = parsed;
            } else if (evType === 'error') {
              throw new Error(parsed.error || 'Stream error');
            }
          } catch {
            // ignore partial SSE line
          }
        }
      }
    } catch {
      // 平滑降级到非流式 POST 接口，保障 100% 可用
      try {
        donePayload = await withMinDelay(
          apiRequest<any>('/dashboard/ai-chat', {
            method: 'POST',
            body: { session_id: activeSession?.id || null, message: text },
          }),
          240
        );
      } catch (err: any) {
        showError('AI Chat Unavailable', err.message);
        setPendingUserMsg('');
        setStreamingReply('');
        setStreamStatus('');
        setSending(false);
        return;
      }
    }

    setPendingUserMsg('');
    setStreamingReply('');
    setStreamStatus('');
    await loadSessions();
    if (donePayload?.sessionId) setActiveId(donePayload.sessionId);
    if (Array.isArray(donePayload?.executedTools)) {
      setLastExecutedTools(donePayload.executedTools);
    }

    if (Array.isArray(donePayload?.mutatedModules) && donePayload.mutatedModules.length > 0) {
      onDataMutated?.(donePayload.mutatedModules);
      await refreshNotificationCount();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('tracker:ledger-updated', { detail: { modules: donePayload.mutatedModules } })
        );
      }
      showSuccess(
        'AI Action Completed',
        `Updated ${donePayload.mutatedModules.join(', ')} In PostgreSQL Database.`
      );
    }
    onQuotaUsed?.();
    setSending(false);
  };

  // 8. 一键运行全面 AI 分析并存入数据库（老板模式自动运行 SaaS 全平台经营分析）
  const handleFullAnalysis = async () => {
    if (analyzing) return;
    setAnalyzing(true);
    try {
      const endpoint = isBossMode ? '/subscriptions/admin/ai-analysis' : '/dashboard/ai-analysis';
      const res = await withMinDelay(
        apiRequest<any>(endpoint, {
          method: 'POST',
          body: { session_id: activeSession?.id || null },
        }),
        320
      );
      await loadSessions();
      if (res.sessionId) setActiveId(res.sessionId);
      showSuccess('AI Analysis Complete', res.message);
      onQuotaUsed?.();
    } catch (err: any) {
      showError('AI Analysis Unavailable', err.message);
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <div className="ledger-card overflow-hidden">
      <div
        className={`grid grid-cols-1 ${
          compact ? 'min-h-[540px]' : 'lg:grid-cols-12 min-h-[620px]'
        }`}
      >
        {/* 左侧数据库持久化历史会话列表 */}
        {!compact && (
          <div className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-[#E5E7EB] bg-gradient-to-b from-[#FAFBFD] to-[#F3F5F8] p-3.5 flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={createNewConversation}
                className="btn-secondary flex-1 justify-start text-xs py-2"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>New Conversation</span>
              </button>
              <button
                type="button"
                onClick={loadSessions}
                title="Refresh Chat History"
                className="btn-secondary py-2 px-2.5 text-xs shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingSessions ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8] px-1">
              Saved Conversations ({sessions.length})
            </div>

            <div className="space-y-1 max-h-[500px] overflow-y-auto sidebar-scroll pr-1 flex-1">
              {sessions.map((s) => {
                const active = s.id === activeSession?.id;
                return (
                  <div
                    key={s.id}
                    onClick={() => {
                      setActiveId(s.id);
                      setLastExecutedTools([]);
                    }}
                    className={`group flex items-start justify-between gap-2 px-2.5 py-2.5 rounded-lg text-xs cursor-pointer transition ${
                      active
                        ? 'bg-[#111827] text-white'
                        : 'text-[#334155] hover:bg-white hover:shadow-2xs'
                    }`}
                  >
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-75 mt-0.5" />
                      <span className="font-medium break-words leading-snug" data-no-translate="true">
                        {s.title}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <span
                        className={`text-[10px] tabular-nums ${
                          active ? 'text-white/70' : 'text-[#94A3B8]'
                        }`}
                      >
                        {formatRelative(s.updated_at)}
                      </span>
                      {sessions.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteSession(s.id);
                          }}
                          className={`p-0.5 rounded cursor-pointer ${
                            active ? 'hover:text-[#FCA5A5]' : 'hover:text-[#DC2626]'
                          }`}
                          title="Delete Conversation"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 右侧宽敞 3D 机器人对话工作区 */}
        <div className={`${compact ? '' : 'lg:col-span-9'} flex flex-col bg-white`}>
          <div className="px-4 sm:px-5 py-3.5 border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-white via-[#FAFBFD] to-[#F3F4F6]/60">
            <div className="flex items-center gap-3">
              <Robot3DAvatar size={44} />
              <div>
                <h2 className="font-display font-bold text-sm text-[#0F172A] flex flex-wrap items-center gap-1.5">
                  <span>
                    {isBossMode
                      ? t('小追 (Aria) · SaaS Executive AI Advisor')
                      : t('小追 (Aria) · AI Financial Assistant')}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#F1F5F9] border border-[#E2E8F0] text-[#334155]">
                    {isBossMode ? 'Boss Business Analytics · Live DB' : 'SSE Live · RBAC Function Calling'}
                  </span>
                </h2>
                <p className="text-[11px] text-[#64748B]">
                  {isBossMode
                    ? 'Platform Revenue · Subscriber Conversions · User Growth · PostgreSQL Saved'
                    : 'Guarded Python AI · Real-Time Streaming · Direct Ledger Actions'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {compact && (
                <button
                  type="button"
                  onClick={createNewConversation}
                  className="btn-secondary py-1.5 px-2.5 text-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New</span>
                </button>
              )}
              <LoadingButton
                type="button"
                loading={analyzing}
                loadingText="Analyzing..."
                onClick={handleFullAnalysis}
                className="text-xs py-2"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{isBossMode ? 'Run Executive AI Analysis' : 'Run Full AI Analysis'}</span>
              </LoadingButton>
            </div>
          </div>

          {/* 聊天内容显示区 */}
          <div
            ref={chatContainerRef}
            className={`flex-1 overflow-y-auto sidebar-scroll p-4 sm:p-6 space-y-4 ${
              compact ? 'min-h-[380px] max-h-[58vh]' : 'min-h-[460px] max-h-[580px]'
            }`}
          >
            {openingGreeting && (
              <div className="flex items-start gap-3 justify-start" data-no-translate="true">
                <Robot3DAvatar size={34} />
                <div className="max-w-[88%] rounded-2xl rounded-tl-sm px-4 py-3 text-[13px] leading-relaxed bg-[#F8FAFC] border border-[#CBD5E1] text-[#0F172A] whitespace-pre-line break-words shadow-2xs">
                  {renderRichText(openingGreeting)}
                </div>
              </div>
            )}

            {loadingSessions && !activeSession ? (
              <div className="text-xs text-[#64748B] text-center py-12">
                Loading Saved AI Conversations From Database...
              </div>
            ) : (
              (activeSession?.messages || []).map((msg, idx) => {
                const isStoredGreeting =
                  idx === 0 &&
                  msg.role === 'assistant' &&
                  openingGreeting &&
                  (msg.content.includes('我是小追') ||
                    msg.content.includes("I'm Aria") ||
                    msg.content.includes('Saya Aria') ||
                    msg.content.includes('Tracker System AI Assistant'));
                if (isStoredGreeting) return null;
                const isUser = msg.role === 'user';
                const currentRating = localFeedback[msg.id] || msg.feedback_rating || null;
                return (
                  <div
                    key={msg.id}
                    data-no-translate="true"
                    className={`flex items-start gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    {!isUser && <Robot3DAvatar size={34} />}
                    <div className={`max-w-[85%] flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                      <div
                        className={`rounded-2xl px-4 py-3 text-[13px] leading-relaxed whitespace-pre-line break-words ${
                          isUser
                            ? 'bg-gradient-to-r from-[#111827] to-[#334155] text-white rounded-tr-sm'
                            : 'bg-[#F8FAFC] border border-[#E2E8F0] text-[#0F172A] rounded-tl-sm'
                        }`}
                      >
                        {renderRichText(msg.content)}
                      </div>
                      {!isUser && idx > 0 && (
                        <div className="flex items-center gap-1.5 mt-1 pl-1">
                          <button
                            type="button"
                            disabled={feedbackBusyId === msg.id}
                            onClick={() => handleMessageFeedback(msg.id, 'up')}
                            aria-label={t('Helpful')}
                            title={t('Helpful')}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] border transition cursor-pointer ${
                              currentRating === 'up'
                                ? 'bg-[#ECFDF5] border-[#6EE7B7] text-[#065F46] font-semibold'
                                : 'bg-transparent border-transparent text-[#64748B] hover:border-[#CBD5E1] hover:text-[#0F172A]'
                            }`}
                          >
                            <ThumbsUp className="w-3 h-3" />
                            <span>{t('Helpful')}</span>
                          </button>
                          <button
                            type="button"
                            disabled={feedbackBusyId === msg.id}
                            onClick={() => handleMessageFeedback(msg.id, 'down')}
                            aria-label={t('Needs Work')}
                            title={t('Needs Work')}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] border transition cursor-pointer ${
                              currentRating === 'down'
                                ? 'bg-[#FEF2F2] border-[#FCA5A5] text-[#991B1B] font-semibold'
                                : 'bg-transparent border-transparent text-[#64748B] hover:border-[#CBD5E1] hover:text-[#0F172A]'
                            }`}
                          >
                            <ThumbsDown className="w-3 h-3" />
                            <span>{t('Needs Work')}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {/* 实时 SSE 流式预览气泡 */}
            {pendingUserMsg && (
              <div className="flex items-start gap-3 justify-end" data-no-translate="true">
                <div className="max-w-[85%] rounded-2xl rounded-tr-sm px-4 py-3 text-[13px] leading-relaxed bg-gradient-to-r from-[#111827] to-[#334155] text-white whitespace-pre-line break-words">
                  {pendingUserMsg}
                </div>
              </div>
            )}

            {(streamingReply || streamStatus) && (
              <div className="flex items-start gap-3 justify-start" data-no-translate="true">
                <Robot3DAvatar size={34} />
                <div className="max-w-[85%] rounded-2xl rounded-tl-sm px-4 py-3 text-[13px] leading-relaxed bg-[#F8FAFC] border border-[#CBD5E1] text-[#0F172A] whitespace-pre-line break-words">
                  {streamStatus && !streamingReply ? (
                    <span className="text-xs text-[#64748B] animate-pulse">{streamStatus}</span>
                  ) : (
                    <>
                      {renderRichText(streamingReply)}
                      <span className="inline-block w-1.5 h-3.5 bg-[#0F172A] ml-1 animate-pulse align-middle" />
                    </>
                  )}
                </div>
              </div>
            )}

            {lastExecutedTools.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pl-11">
                {lastExecutedTools.map((tool, i) => (
                  <span
                    key={`${tool.name}-${i}`}
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                      tool.ok
                        ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                        : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                    }`}
                  >
                    {tool.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <ShieldAlert className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {tool.ok
                        ? `Executed: ${tool.name}`
                        : tool.permissionDenied
                        ? `Blocked (RBAC): ${tool.name}`
                        : `Failed: ${tool.name}`}
                    </span>
                  </span>
                ))}
              </div>
            )}

            <div ref={endRef} />
          </div>

          <form
            onSubmit={handleSendMessage}
            noValidate
            className="px-4 sm:px-5 py-3.5 border-t border-[#E5E7EB] bg-[#FAFBFD] space-y-1.5"
          >
            <div className="flex items-center gap-2">
              {speechSupported && (
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  title="Free Voice Input"
                  aria-label="Free Voice Input"
                  className={`p-2.5 rounded-xl border transition shrink-0 ${
                    listening
                      ? 'bg-[#EF4444] text-white border-[#DC2626] animate-pulse'
                      : 'bg-white text-[#475569] border-[#CBD5E1] hover:text-[#0F172A]'
                  }`}
                >
                  {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
              )}
              <input
                type="text"
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  if (inputError) setInputError('');
                }}
                placeholder={
                  isBossMode
                    ? t('Ask about total earned revenue, MRR/ARR, paid subscribers, user roles or AI usage...')
                    : t('Ask me to add expenses/income, analyze dashboard, split bills, manage cards or plans...')
                }
                className={`ledger-input py-2.5 text-xs sm:text-sm flex-1 ${
                  inputError ? 'ledger-input-error' : ''
                }`}
              />
              <LoadingButton
                type="submit"
                loading={sending}
                loadingText="Streaming..."
                className="py-2.5 px-5 text-xs sm:text-sm shrink-0"
              >
                <Send className="w-4 h-4" />
                <span>Send</span>
              </LoadingButton>
            </div>
            {inputError && <span className="field-error-text">{inputError}</span>}
          </form>
        </div>
      </div>
    </div>
  );
}
