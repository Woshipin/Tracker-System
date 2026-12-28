/**
 * 文件说明：右下角悬浮动态 3D AI 快捷入口组件（通过 Portal 固定于视口右下角并随页面滚动始终显示，点击平滑跳转并聚焦底部 AI Chatbot）
 */
'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, Sparkles } from 'lucide-react';
import { Robot3DAvatar } from './RobotChatbot3D';

interface FloatingAiJumpButtonProps {
  targetId?: string;
  label?: string;
}

export function FloatingAiJumpButton({
  targetId = 'ai-chatbot-section',
  label = 'AI Assistant',
}: FloatingAiJumpButtonProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const handleJump = () => {
    const target = document.getElementById(targetId);
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => {
      const input = target.querySelector('input[type="text"], textarea') as HTMLElement | null;
      input?.focus({ preventScroll: true });
    }, 450);
  };

  if (!mounted || typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed bottom-20 md:bottom-5 right-4 md:right-5 z-50">
      <button
        type="button"
        onClick={handleJump}
        aria-label={label}
        className="group relative flex items-center gap-2.5 pl-2 pr-3.5 py-2 rounded-full bg-white/95 dark:bg-[#0F172A]/95 border border-[#CBD5E1] dark:border-[#334155] shadow-[0_12px_32px_rgba(15,23,42,0.22)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.65)] backdrop-blur-md hover:scale-105 active:scale-95 transition-all duration-200 animate-[bounce_3.2s_ease-in-out_infinite] hover:animate-none"
      >
        {/* 动态呼吸光环 */}
        <span className="absolute -inset-0.5 rounded-full bg-gradient-to-r from-teal-400/40 via-sky-400/30 to-emerald-400/40 blur-sm opacity-70 group-hover:opacity-100 transition-opacity -z-10" />
        <span className="relative flex items-center justify-center">
          <span className="absolute inset-0 rounded-full bg-teal-400/30 animate-ping" />
          <Robot3DAvatar size={38} />
        </span>

        <div className="flex flex-col items-start text-left pr-0.5">
          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F172A] dark:text-[#F8FAFC] leading-tight">
            <Sparkles className="w-3 h-3 text-teal-500 dark:text-teal-400" />
            <span>{label}</span>
          </span>
          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#64748B] dark:text-[#94A3B8] group-hover:text-teal-600 dark:group-hover:text-teal-300 transition-colors">
            <span>Jump To AI Chat</span>
            <ArrowDown className="w-2.5 h-2.5 group-hover:translate-y-0.5 transition-transform" />
          </span>
        </div>
      </button>
    </div>,
    document.body
  );
}
