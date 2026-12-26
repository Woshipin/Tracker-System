/**
 * 文件说明：全局统一通知提示条（自动适配 Light / Dark 双模式与 EN / 中文 / BM 三语翻译）
 */
'use client';

import React, { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';
import { useTheme } from './ThemeProvider';
import { useLanguage } from './LanguageProvider';

type AlertVariant = 'success' | 'error';

interface AlertItem {
  id: string;
  variant: AlertVariant;
  title: string;
  message: string;
}

interface AlertContextValue {
  showAlert: (variant: AlertVariant, title: string, message: string) => void;
  showSuccess: (title: string, message: string) => void;
  showError: (title: string, message: string) => void;
}

const AlertContext = createContext<AlertContextValue | null>(null);

export function AlertProvider({ children }: { children: React.ReactNode }) {
  const { isDark } = useTheme();
  const { t } = useLanguage();
  const [alerts, setAlerts] = useState<AlertItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setAlerts((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const showAlert = useCallback(
    (variant: AlertVariant, title: string, message: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setAlerts((prev) => [{ id, variant, title, message }, ...prev].slice(0, 4));
      setTimeout(() => {
        dismiss(id);
      }, 4600);
    },
    [dismiss]
  );

  const showSuccess = useCallback(
    (title: string, message: string) => showAlert('success', title, message),
    [showAlert]
  );

  const showError = useCallback(
    (title: string, message: string) => showAlert('error', title, message),
    [showAlert]
  );

  return (
    <AlertContext.Provider value={{ showAlert, showSuccess, showError }}>
      {children}

      {/* 全局提示条栈（置于 56px 顶部栏下方 top-16，不遮挡右上角语言/主题/Ask AI/铃铛控件） */}
      <div
        aria-live="polite"
        className="fixed top-16 right-4 left-4 sm:left-auto sm:w-[400px] z-[9999] flex flex-col gap-2.5 pointer-events-none"
      >
        {alerts.map((item) => {
          const isSuccess = item.variant === 'success';
          const boxStyle = isDark
            ? isSuccess
              ? {
                  backgroundColor: '#0B2920',
                  border: '1px solid #059669',
                  borderLeft: '4px solid #34D399',
                  color: '#ECFDF5',
                }
              : {
                  backgroundColor: '#2E1114',
                  border: '1px solid #DC2626',
                  borderLeft: '4px solid #F87171',
                  color: '#FEF2F2',
                }
            : isSuccess
            ? {
                backgroundColor: '#ECFDF5',
                border: '1px solid #34D399',
                borderLeft: '4px solid #10B981',
                color: '#065F46',
              }
            : {
                backgroundColor: '#FEF2F2',
                border: '1px solid #F87171',
                borderLeft: '4px solid #EF4444',
                color: '#991B1B',
              };

          const msgColor = isDark
            ? isSuccess
              ? '#A7F3D0'
              : '#FECACA'
            : isSuccess
            ? '#047857'
            : '#B91C1C';

          return (
            <div
              key={item.id}
              role="alert"
              className="pointer-events-auto alert-toast-enter relative overflow-hidden rounded-xl shadow-lg"
              style={boxStyle}
            >
              <div className="flex items-start gap-3 px-4 py-3.5">
                <div
                  className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-0.5 shadow-xs"
                  style={{ backgroundColor: isSuccess ? '#10B981' : '#EF4444' }}
                >
                  {isSuccess ? (
                    <CheckCircle2 className="w-4 h-4 text-white" strokeWidth={2.4} />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-white" strokeWidth={2.4} />
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold leading-snug">{t(item.title)}</p>
                  <p className="text-xs mt-0.5 leading-relaxed" style={{ color: msgColor }}>
                    {t(item.message)}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => dismiss(item.id)}
                  aria-label={t('Close Alert')}
                  className="p-1 rounded-md opacity-70 hover:opacity-100 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div
                className="h-0.5 alert-progress-bar"
                style={{ backgroundColor: isSuccess ? '#10B981' : '#EF4444', opacity: 0.45 }}
              />
            </div>
          );
        })}
      </div>
    </AlertContext.Provider>
  );
}

export function useAlert() {
  const ctx = useContext(AlertContext);
  if (!ctx) throw new Error('useAlert must be used inside AlertProvider');
  return ctx;
}
