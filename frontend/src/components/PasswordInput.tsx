/**
 * 文件说明：通用密码输入框组件（自带眼睛图标切换明文/密文显示，支持红框校验与前缀图标）
 */
'use client';

import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

interface PasswordInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  error?: boolean;
  leftIcon?: React.ReactNode;
}

export function PasswordInput({
  error = false,
  leftIcon,
  className = '',
  ...props
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative w-full">
      {leftIcon && (
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#64748B]">
          {leftIcon}
        </span>
      )}
      <input
        {...props}
        type={visible ? 'text' : 'password'}
        className={`ledger-input ${leftIcon ? 'pl-9' : ''} pr-10 ${
          error ? 'ledger-input-error' : ''
        } ${className}`}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-pressed={visible}
        aria-label={visible ? 'Hide Password' : 'Show Password'}
        title={visible ? 'Hide Password' : 'Show Password'}
        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] transition"
      >
        {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );
}
