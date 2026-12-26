/**
 * 文件说明：拟真金属质感银行卡预览组件（支持正反面切换、芯片光泽、品牌自动识别与零截断持卡人姓名显示）
 */
'use client';

import React from 'react';
import { Wifi } from 'lucide-react';

interface RealisticCreditCardProps {
  cardNumber?: string;
  cardholderName?: string;
  expiryDate?: string;
  brand?: string;
  cvv?: string;
  showBack?: boolean;
  variant?: 'obsidian' | 'platinum' | 'graphite';
  compact?: boolean;
}

function detectBrandFromNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (/^4/.test(digits)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'Mastercard';
  if (/^3[47]/.test(digits)) return 'American Express';
  return 'Visa';
}

function formatCardDisplay(raw?: string): string {
  if (!raw) return '••••  ••••  ••••  ••••';
  if (raw.includes('•')) return raw;
  const digits = raw.replace(/\D/g, '').slice(0, 16);
  const padded = digits.padEnd(16, '•');
  return padded.replace(/(.{4})/g, '$1  ').trim();
}

export function RealisticCreditCard({
  cardNumber = '',
  cardholderName = 'CARDHOLDER NAME',
  expiryDate = 'MM/YY',
  brand,
  cvv = '',
  showBack = false,
  variant = 'obsidian',
  compact = false,
}: RealisticCreditCardProps) {
  const resolvedBrand = brand || detectBrandFromNumber(cardNumber);

  const surfaceStyles: Record<string, React.CSSProperties> = {
    obsidian: {
      background:
        'linear-gradient(135deg, #0F172A 0%, #1E293B 42%, #334155 78%, #0F172A 100%)',
      color: '#F8FAFC',
    },
    platinum: {
      background:
        'linear-gradient(135deg, #F8FAFC 0%, #E2E8F0 45%, #CBD5E1 78%, #F1F5F9 100%)',
      color: '#0F172A',
    },
    graphite: {
      background:
        'linear-gradient(135deg, #18181B 0%, #27272A 46%, #3F3F46 82%, #18181B 100%)',
      color: '#FAFAFA',
    },
  };

  const isLight = variant === 'platinum';

  return (
    <div
      className={`keep-card-theme relative rounded-2xl overflow-hidden select-none transition-all duration-300 ${
        compact ? 'p-4 min-h-[168px]' : 'p-6 min-h-[208px]'
      }`}
      style={{
        ...surfaceStyles[variant],
        boxShadow: isLight
          ? '0 16px 34px -10px rgba(71, 85, 105, 0.28), inset 0 1px 0 rgba(255,255,255,0.95), 0 0 0 1px rgba(148,163,184,0.35)'
          : '0 20px 40px -12px rgba(15, 23, 42, 0.45), inset 0 1px 0 rgba(255,255,255,0.22), 0 0 0 1px rgba(255,255,255,0.12)',
      }}
    >
      {/* Brushed metallic specular sheen */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-24 w-64 h-64 rounded-full opacity-25"
        style={{
          background: isLight
            ? 'radial-gradient(circle, #FFFFFF 0%, transparent 70%)'
            : 'radial-gradient(circle, rgba(255,255,255,0.55) 0%, transparent 68%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -left-16 w-56 h-56 rounded-full opacity-15"
        style={{
          background: 'radial-gradient(circle, rgba(203,213,225,0.6) 0%, transparent 70%)',
        }}
      />

      {showBack ? (
        <div className="relative z-10 flex flex-col justify-between h-full min-h-[160px]">
          <div className="-mx-6 mt-1 h-10 bg-[#09090B]/90" />
          <div className="space-y-2 pt-3">
            <div className="text-[10px] uppercase tracking-widest opacity-70">
              Authorized Signature · Security Code
            </div>
            <div className="flex items-center justify-between bg-white/90 text-[#0F172A] rounded-md px-3 py-2">
              <span className="text-xs italic opacity-60">Tracker System App Verified</span>
              <span className="font-mono font-bold tracking-widest text-sm">
                {(cvv || '•••').slice(0, 4)}
              </span>
            </div>
          </div>
          <div className="text-[10px] opacity-60 pt-2">
            Encrypted Vault · Raw Card Number &amp; CVV Are Never Stored On Server
          </div>
        </div>
      ) : (
        <div className="relative z-10 flex flex-col justify-between h-full space-y-5">
          {/* Top Row: Bank Label + Contactless + Brand */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              {/* Realistic Gold EMV Chip */}
              <div
                className="w-10 h-7 rounded-md relative overflow-hidden border"
                style={{
                  background:
                    'linear-gradient(135deg, #FDE68A 0%, #D4AF37 50%, #B48A25 100%)',
                  borderColor: 'rgba(180, 138, 37, 0.7)',
                }}
              >
                <div className="absolute inset-x-0 top-1/2 h-px bg-[#785912]/40" />
                <div className="absolute inset-y-0 left-1/3 w-px bg-[#785912]/40" />
                <div className="absolute inset-y-0 right-1/3 w-px bg-[#785912]/40" />
              </div>
              <Wifi className="w-4 h-4 rotate-90 opacity-70" />
            </div>

            <div className="flex items-center gap-2">
              {resolvedBrand === 'Mastercard' ? (
                <div className="flex items-center">
                  <span className="w-6 h-6 rounded-full bg-[#EB001B]/90 inline-block" />
                  <span className="w-6 h-6 rounded-full bg-[#F79E1B]/90 -ml-2.5 inline-block" />
                </div>
              ) : (
                <span className="font-display font-extrabold italic tracking-wider text-base">
                  {resolvedBrand.toUpperCase()}
                </span>
              )}
            </div>
          </div>

          {/* Middle Row: Embossed Card Number */}
          <div
            className={`font-mono font-semibold tracking-[0.16em] tabular-nums ${
              compact ? 'text-sm' : 'text-lg sm:text-[19px]'
            }`}
          >
            {formatCardDisplay(cardNumber)}
          </div>

          {/* Bottom Row: Cardholder + Expiry */}
          <div className="flex items-end justify-between gap-3 pt-1">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-widest opacity-60">
                Card Holder
              </div>
              <div className="text-xs sm:text-sm font-semibold uppercase tracking-wide break-words leading-snug mt-0.5">
                {cardholderName?.trim() || 'CARDHOLDER NAME'}
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-[10px] uppercase tracking-widest opacity-60">
                Valid Thru
              </div>
              <div className="font-mono text-xs sm:text-sm font-semibold tabular-nums mt-0.5">
                {expiryDate?.trim() || 'MM/YY'}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
