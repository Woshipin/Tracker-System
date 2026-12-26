/**
 * 文件说明：防重复点击加载按钮组件（内置提交锁、旋转指示器与底部扫光进度条，支持 primary/secondary/danger 三种样式）
 */
'use client';

import React, { useEffect, useRef } from 'react';
import { Loader2 } from 'lucide-react';

interface LoadingButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  loading?: boolean;
  loadingText?: string;
  variant?: 'primary' | 'secondary' | 'danger';
  children: React.ReactNode;
}

export function LoadingButton({
  loading = false,
  loadingText,
  variant = 'primary',
  disabled,
  className = '',
  children,
  onClick,
  ...rest
}: LoadingButtonProps) {
  const clickLockRef = useRef(false);

  useEffect(() => {
    if (!loading) {
      clickLockRef.current = false;
    }
  }, [loading]);

  const isDisabled = Boolean(loading || disabled);

  const variantClass =
    variant === 'secondary'
      ? 'btn-secondary'
      : variant === 'danger'
      ? 'relative overflow-hidden inline-flex items-center justify-center gap-2 bg-gradient-to-b from-[#EF4444] to-[#DC2626] text-white font-semibold text-xs px-4 py-2.5 rounded-[10px] border border-[#DC2626] shadow-sm hover:from-[#DC2626] hover:to-[#B91C1C] transition cursor-pointer disabled:opacity-65 disabled:cursor-not-allowed disabled:pointer-events-none'
      : 'btn-primary';

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (isDisabled || clickLockRef.current) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (rest.type !== 'submit') {
      clickLockRef.current = true;
    }
    onClick?.(e);
  };

  return (
    <button
      {...rest}
      disabled={isDisabled}
      aria-busy={loading}
      aria-disabled={isDisabled}
      onClick={handleClick}
      className={`${variantClass} ${loading ? 'select-none' : ''} ${className}`}
    >
      {loading ? (
        <>
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          <span>{loadingText || 'Processing...'}</span>
          {/* Clear Animated Progress Track & Sweep Bar */}
          <span
            aria-hidden="true"
            className="absolute bottom-0 left-0 right-0 h-[4px] overflow-hidden"
            style={{
              backgroundColor:
                variant === 'secondary' ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.22)',
            }}
          >
            <span
              className="block h-full w-1/2 rounded-full btn-loading-bar"
              style={{
                background:
                  variant === 'secondary'
                    ? 'linear-gradient(90deg, transparent, #111827, transparent)'
                    : 'linear-gradient(90deg, transparent, #FFFFFF, transparent)',
              }}
            />
          </span>
        </>
      ) : (
        children
      )}
    </button>
  );
}
