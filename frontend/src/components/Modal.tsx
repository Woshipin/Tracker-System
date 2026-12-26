/**
 * 文件说明：通用视口居中弹窗组件（通过 React Portal 挂载至 document.body，永远居中显示无需滚动页面）
 */
'use client';

import React, { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  maxWidthClass?: string;
  zIndexClass?: string;
  hideHeader?: boolean;
  children: React.ReactNode;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'max-w-lg',
  zIndexClass = 'z-[80]',
  hideHeader = false,
  children,
}: ModalProps) {
  const [mounted, setMounted] = useState(false);
  const titleId = useId();

  // 1. 仅在客户端挂载 Portal
  useEffect(() => {
    setMounted(true);
  }, []);

  // 2. 弹窗打开时锁定背景滚动并监听 ESC 关闭
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open || !mounted) return null;

  return createPortal(
    <div
      className={`fixed inset-0 ${zIndexClass} flex items-center justify-center p-3 sm:p-5 bg-black/50 backdrop-blur-[2px]`}
      role="dialog"
      aria-modal="true"
      aria-labelledby={title && !hideHeader ? titleId : undefined}
      onClick={onClose}
    >
      <div
        className={`bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl w-full ${maxWidthClass} max-h-[90vh] flex flex-col overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        {!hideHeader && (
          <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#E5E7EB] shrink-0">
            <div className="min-w-0">
              {title && (
                <h3 id={titleId} className="font-display font-bold text-base text-[#0F172A] break-words">
                  {title}
                </h3>
              )}
              {subtitle && (
                <p className="text-xs text-[#64748B] mt-0.5 break-words">{subtitle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Modal"
              className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#F1F5F9] shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="p-5 overflow-y-auto sidebar-scroll flex-1">{children}</div>
      </div>
    </div>,
    document.body
  );
}
