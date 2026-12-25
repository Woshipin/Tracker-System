/**
 * 文件说明：全局语言切换（EN / 中文 / BM）与亮暗主题切换（Light / Dark Mode）紧凑控制组件
 */
'use client';

import React from 'react';
import { Globe, Moon, Sun } from 'lucide-react';
import { useLanguage } from './LanguageProvider';
import { useTheme } from './ThemeProvider';
import { AppLanguage } from '@/lib/translations';

const LANG_OPTIONS: { code: AppLanguage; label: string }[] = [
  { code: 'en', label: 'EN' },
  { code: 'zh', label: '中文' },
  { code: 'ms', label: 'BM' },
];

export function PreferenceControls({ compact = false }: { compact?: boolean }) {
  const { lang, setLang, t } = useLanguage();
  const { isDark, toggleTheme } = useTheme();

  return (
    <div className="inline-flex items-center gap-1.5 shrink-0" data-no-translate="true">
      {/* 1. 三语切换开关（EN / 中文 / BM） */}
      <div
        className="inline-flex items-center p-0.5 rounded-xl border border-[#D5DAE2] bg-[#F8FAFC] dark:bg-[#162033] dark:border-[#334155]"
        role="group"
        aria-label={t('Language')}
      >
        {!compact && <Globe className="w-3.5 h-3.5 text-[#64748B] dark:text-[#94A3B8] ml-1.5 mr-1 shrink-0" />}
        {LANG_OPTIONS.map((opt) => {
          const active = lang === opt.code;
          return (
            <button
              key={opt.code}
              type="button"
              onClick={() => setLang(opt.code)}
              className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition whitespace-nowrap ${
                active
                  ? 'bg-[#111827] text-white dark:bg-[#F8FAFC] dark:text-[#0F172A] shadow-2xs'
                  : 'text-[#475569] hover:text-[#0F172A] dark:text-[#CBD5E1] dark:hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {/* 2. Light / Dark Mode 切换按钮 */}
      <button
        type="button"
        onClick={toggleTheme}
        title={isDark ? t('Switch To Light Mode') : t('Switch To Dark Mode')}
        aria-label={isDark ? t('Switch To Light Mode') : t('Switch To Dark Mode')}
        className="p-2 rounded-xl border border-[#D5DAE2] bg-white text-[#334155] hover:bg-[#F1F5F9] hover:text-[#0F172A] hover:border-[#94A3B8] dark:bg-[#162033] dark:border-[#334155] dark:text-[#F8FAFC] dark:hover:bg-[#1E293B] dark:hover:border-[#64748B] transition shrink-0"
      >
        {isDark ? <Sun className="w-4 h-4 text-[#FBBF24]" /> : <Moon className="w-4 h-4" />}
      </button>
    </div>
  );
}
