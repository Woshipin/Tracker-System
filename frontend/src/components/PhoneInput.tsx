'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

export interface CountryDialOption {
  iso: string;
  code: string;
  name: string;
  minDigits: number;
  maxDigits: number;
  placeholder: string;
}

export const GLOBAL_PHONE_COUNTRIES: CountryDialOption[] = [
  { iso: 'MY', code: '+60', name: 'Malaysia', minDigits: 9, maxDigits: 10, placeholder: '12-345 6789' },
  { iso: 'SG', code: '+65', name: 'Singapore', minDigits: 8, maxDigits: 8, placeholder: '8123 4567' },
  { iso: 'CN', code: '+86', name: 'China', minDigits: 11, maxDigits: 11, placeholder: '138 0013 8000' },
  { iso: 'ID', code: '+62', name: 'Indonesia', minDigits: 9, maxDigits: 12, placeholder: '812-3456-7890' },
  { iso: 'TH', code: '+66', name: 'Thailand', minDigits: 9, maxDigits: 9, placeholder: '81 234 5678' },
  { iso: 'US', code: '+1', name: 'United States', minDigits: 10, maxDigits: 10, placeholder: '415 555 0199' },
  { iso: 'GB', code: '+44', name: 'United Kingdom', minDigits: 10, maxDigits: 10, placeholder: '7911 123456' },
  { iso: 'AU', code: '+61', name: 'Australia', minDigits: 9, maxDigits: 9, placeholder: '412 345 678' },
  { iso: 'JP', code: '+81', name: 'Japan', minDigits: 9, maxDigits: 10, placeholder: '90-1234-5678' },
  { iso: 'KR', code: '+82', name: 'South Korea', minDigits: 9, maxDigits: 10, placeholder: '10-1234-5678' },
  { iso: 'IN', code: '+91', name: 'India', minDigits: 10, maxDigits: 10, placeholder: '98765 43210' },
  { iso: 'PH', code: '+63', name: 'Philippines', minDigits: 10, maxDigits: 10, placeholder: '917 123 4567' },
  { iso: 'VN', code: '+84', name: 'Vietnam', minDigits: 9, maxDigits: 10, placeholder: '91 234 56 78' },
  { iso: 'HK', code: '+852', name: 'Hong Kong', minDigits: 8, maxDigits: 8, placeholder: '9123 4567' },
  { iso: 'TW', code: '+886', name: 'Taiwan', minDigits: 9, maxDigits: 9, placeholder: '912 345 678' },
  { iso: 'AE', code: '+971', name: 'UAE', minDigits: 9, maxDigits: 9, placeholder: '50 123 4567' },
  { iso: 'DE', code: '+49', name: 'Germany', minDigits: 10, maxDigits: 11, placeholder: '151 23456789' },
  { iso: 'FR', code: '+33', name: 'France', minDigits: 9, maxDigits: 9, placeholder: '6 12 34 56 78' },
];

export function splitPhoneValue(rawPhone = ''): { code: string; local: string } {
  const clean = String(rawPhone || '').trim();
  if (!clean) return { code: '+60', local: '' };
  // Sort by longest dial code first so +852 matches before +85/+8
  const sorted = [...GLOBAL_PHONE_COUNTRIES].sort((a, b) => b.code.length - a.code.length);
  const matched = sorted.find((c) => clean.startsWith(c.code));
  if (matched) {
    return { code: matched.code, local: clean.slice(matched.code.length).trim() };
  }
  return { code: '+60', local: clean };
}

export function validateGlobalPhone(code: string, localRaw: string): string | null {
  const digits = String(localRaw || '').replace(/\D/g, '');
  if (!digits) return null; // optional when empty
  const country = GLOBAL_PHONE_COUNTRIES.find((c) => c.code === code);
  const normalizedDigits = digits.startsWith('0') && code !== '+86' && code !== '+81' ? digits.slice(1) : digits;
  if (country) {
    if (normalizedDigits.length < country.minDigits || normalizedDigits.length > country.maxDigits) {
      const range =
        country.minDigits === country.maxDigits
          ? `${country.minDigits}`
          : `${country.minDigits}-${country.maxDigits}`;
      return `${country.iso} (${country.code}) phone number must be ${range} digits.`;
    }
  } else if (normalizedDigits.length < 7 || normalizedDigits.length > 15) {
    return 'Phone number must be between 7 and 15 digits.';
  }
  return null;
}

function CountryFlagSvg({ iso }: { iso: string }) {
  // Crisp SVG flags for reliable cross-platform rendering (Windows/macOS/Linux/mobile)
  switch (iso) {
    case 'MY':
      return (
        <svg viewBox="0 0 28 20" className="w-5 h-3.5 rounded-[2px] shrink-0 border border-black/10">
          <rect width="28" height="20" fill="#fff" />
          <path d="M0 1h28M0 3.8h28M0 6.6h28M0 9.4h28M0 12.2h28M0 15h28M0 17.8h28" stroke="#CC0001" strokeWidth="1.4" />
          <rect width="14" height="11" fill="#010066" />
          <circle cx="6.2" cy="5.5" r="3" fill="#FFCC00" />
          <circle cx="7.2" cy="5.5" r="2.4" fill="#010066" />
          <circle cx="8.8" cy="5.5" r="1.3" fill="#FFCC00" />
        </svg>
      );
    case 'SG':
      return (
        <svg viewBox="0 0 28 20" className="w-5 h-3.5 rounded-[2px] shrink-0 border border-black/10">
          <rect width="28" height="10" fill="#EF3340" />
          <rect y="10" width="28" height="10" fill="#fff" />
          <circle cx="6" cy="5" r="3" fill="#fff" />
          <circle cx="7.2" cy="5" r="2.6" fill="#EF3340" />
        </svg>
      );
    case 'CN':
      return (
        <svg viewBox="0 0 28 20" className="w-5 h-3.5 rounded-[2px] shrink-0 border border-black/10">
          <rect width="28" height="20" fill="#DE2910" />
          <polygon points="5.5,2.5 6.3,5 8.8,5 6.8,6.5 7.5,9 5.5,7.5 3.5,9 4.2,6.5 2.2,5 4.7,5" fill="#FFDE00" />
        </svg>
      );
    case 'ID':
      return (
        <svg viewBox="0 0 28 20" className="w-5 h-3.5 rounded-[2px] shrink-0 border border-black/10">
          <rect width="28" height="10" fill="#CE1126" />
          <rect y="10" width="28" height="10" fill="#fff" />
        </svg>
      );
    case 'TH':
      return (
        <svg viewBox="0 0 28 20" className="w-5 h-3.5 rounded-[2px] shrink-0 border border-black/10">
          <rect width="28" height="20" fill="#A51931" />
          <rect y="3.3" width="28" height="13.4" fill="#F4F5F8" />
          <rect y="6.6" width="28" height="6.8" fill="#2D2A4A" />
        </svg>
      );
    case 'US':
      return (
        <svg viewBox="0 0 28 20" className="w-5 h-3.5 rounded-[2px] shrink-0 border border-black/10">
          <rect width="28" height="20" fill="#fff" />
          <path d="M0 1.5h28M0 4.5h28M0 7.5h28M0 10.5h28M0 13.5h28M0 16.5h28M0 19.5h28" stroke="#B22234" strokeWidth="1.5" />
          <rect width="12" height="11" fill="#3C3B6E" />
        </svg>
      );
    case 'GB':
      return (
        <svg viewBox="0 0 28 20" className="w-5 h-3.5 rounded-[2px] shrink-0 border border-black/10">
          <rect width="28" height="20" fill="#012169" />
          <path d="M0 0L28 20M28 0L0 20" stroke="#fff" strokeWidth="3.5" />
          <path d="M0 0L28 20M28 0L0 20" stroke="#C8102E" strokeWidth="1.8" />
          <path d="M14 0v20M0 10h28" stroke="#fff" strokeWidth="5" />
          <path d="M14 0v20M0 10h28" stroke="#C8102E" strokeWidth="3" />
        </svg>
      );
    case 'AU':
      return (
        <svg viewBox="0 0 28 20" className="w-5 h-3.5 rounded-[2px] shrink-0 border border-black/10">
          <rect width="28" height="20" fill="#00008B" />
          <rect width="13" height="10" fill="#012169" />
          <path d="M6.5 0v10M0 5h13" stroke="#fff" strokeWidth="2.5" />
          <path d="M6.5 0v10M0 5h13" stroke="#C8102E" strokeWidth="1.3" />
          <circle cx="21" cy="6" r="1.1" fill="#fff" />
          <circle cx="23" cy="11" r="1.1" fill="#fff" />
          <circle cx="19" cy="14" r="1.1" fill="#fff" />
        </svg>
      );
    case 'JP':
      return (
        <svg viewBox="0 0 28 20" className="w-5 h-3.5 rounded-[2px] shrink-0 border border-black/10">
          <rect width="28" height="20" fill="#fff" />
          <circle cx="14" cy="10" r="5" fill="#BC002D" />
        </svg>
      );
    case 'KR':
      return (
        <svg viewBox="0 0 28 20" className="w-5 h-3.5 rounded-[2px] shrink-0 border border-black/10">
          <rect width="28" height="20" fill="#fff" />
          <circle cx="14" cy="10" r="4.5" fill="#CD2E3A" />
          <path d="M9.5 10a4.5 4.5 0 0 0 9 0z" fill="#0047A0" />
        </svg>
      );
    case 'IN':
      return (
        <svg viewBox="0 0 28 20" className="w-5 h-3.5 rounded-[2px] shrink-0 border border-black/10">
          <rect width="28" height="6.7" fill="#FF9933" />
          <rect y="6.7" width="28" height="6.6" fill="#fff" />
          <rect y="13.3" width="28" height="6.7" fill="#138808" />
          <circle cx="14" cy="10" r="2.2" fill="none" stroke="#000080" strokeWidth="0.9" />
        </svg>
      );
    case 'PH':
      return (
        <svg viewBox="0 0 28 20" className="w-5 h-3.5 rounded-[2px] shrink-0 border border-black/10">
          <rect width="28" height="10" fill="#0038A8" />
          <rect y="10" width="28" height="10" fill="#CE1126" />
          <polygon points="0,0 12,10 0,20" fill="#fff" />
          <circle cx="4.5" cy="10" r="2" fill="#FCD116" />
        </svg>
      );
    case 'VN':
      return (
        <svg viewBox="0 0 28 20" className="w-5 h-3.5 rounded-[2px] shrink-0 border border-black/10">
          <rect width="28" height="20" fill="#DA251D" />
          <polygon points="14,4.5 15.5,9 20,9 16.4,11.6 17.8,16 14,13.4 10.2,16 11.6,11.6 8,9 12.5,9" fill="#FFFF00" />
        </svg>
      );
    case 'HK':
      return (
        <svg viewBox="0 0 28 20" className="w-5 h-3.5 rounded-[2px] shrink-0 border border-black/10">
          <rect width="28" height="20" fill="#DE2910" />
          <circle cx="14" cy="10" r="4" fill="#fff" />
        </svg>
      );
    case 'TW':
      return (
        <svg viewBox="0 0 28 20" className="w-5 h-3.5 rounded-[2px] shrink-0 border border-black/10">
          <rect width="28" height="20" fill="#FE0000" />
          <rect width="14" height="10" fill="#000095" />
          <circle cx="7" cy="5" r="2.8" fill="#fff" />
        </svg>
      );
    case 'AE':
      return (
        <svg viewBox="0 0 28 20" className="w-5 h-3.5 rounded-[2px] shrink-0 border border-black/10">
          <rect width="28" height="6.7" fill="#00732F" />
          <rect y="6.7" width="28" height="6.6" fill="#fff" />
          <rect y="13.3" width="28" height="6.7" fill="#000" />
          <rect width="7" height="20" fill="#FF0000" />
        </svg>
      );
    case 'DE':
      return (
        <svg viewBox="0 0 28 20" className="w-5 h-3.5 rounded-[2px] shrink-0 border border-black/10">
          <rect width="28" height="6.7" fill="#000" />
          <rect y="6.7" width="28" height="6.6" fill="#DD0000" />
          <rect y="13.3" width="28" height="6.7" fill="#FFCE00" />
        </svg>
      );
    case 'FR':
      return (
        <svg viewBox="0 0 28 20" className="w-5 h-3.5 rounded-[2px] shrink-0 border border-black/10">
          <rect width="9.3" height="20" fill="#002395" />
          <rect x="9.3" width="9.4" height="20" fill="#fff" />
          <rect x="18.7" width="9.3" height="20" fill="#ED2939" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 28 20" className="w-5 h-3.5 rounded-[2px] shrink-0 border border-black/10">
          <rect width="28" height="20" fill="#334155" />
        </svg>
      );
  }
}

interface PhoneInputProps {
  code: string;
  local: string;
  onCodeChange: (code: string) => void;
  onLocalChange: (local: string) => void;
  disabled?: boolean;
  error?: string;
}

export function PhoneInput({
  code,
  local,
  onCodeChange,
  onLocalChange,
  disabled = false,
  error = '',
}: PhoneInputProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const activeCountry = GLOBAL_PHONE_COUNTRIES.find((c) => c.code === code) || GLOBAL_PHONE_COUNTRIES[0];

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1.5 relative" ref={wrapRef}>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen((v) => !v)}
          className={`ledger-input w-[118px] shrink-0 py-2 px-2.5 text-xs flex items-center justify-between gap-1.5 ${
            disabled ? 'bg-[#F8FAFC] text-[#475569] cursor-not-allowed' : ''
          }`}
        >
          <span className="flex items-center gap-1.5 truncate">
            <CountryFlagSvg iso={activeCountry.iso} />
            <span className="font-semibold">
              {activeCountry.iso} {activeCountry.code}
            </span>
          </span>
          <ChevronDown className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
        </button>

        {open && !disabled && (
          <div className="absolute left-0 top-full mt-1 w-60 max-h-60 overflow-y-auto rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-white dark:bg-[#0F172A] shadow-xl p-1.5 z-50 space-y-0.5">
            {GLOBAL_PHONE_COUNTRIES.map((c) => (
              <button
                key={`${c.iso}-${c.code}`}
                type="button"
                onClick={() => {
                  onCodeChange(c.code);
                  setOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left transition ${
                  c.code === code
                    ? 'bg-[#111827] text-white dark:bg-white dark:text-[#0F172A] font-semibold'
                    : 'hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] text-[#0F172A] dark:text-[#F8FAFC]'
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  <CountryFlagSvg iso={c.iso} />
                  <span className="truncate">{c.name}</span>
                </span>
                <span className="font-mono text-[11px] shrink-0 opacity-80">
                  {c.iso} {c.code}
                </span>
              </button>
            ))}
          </div>
        )}

        <input
          type="tel"
          inputMode="numeric"
          disabled={disabled}
          value={local}
          onChange={(e) => onLocalChange(e.target.value.replace(/[^\d\s-]/g, '').slice(0, 16))}
          placeholder={activeCountry.placeholder}
          className={`ledger-input flex-1 ${disabled ? 'bg-[#F8FAFC] text-[#475569]' : ''} ${
            error ? 'ledger-input-error' : ''
          }`}
        />
      </div>
      {error && <span className="field-error-text block">{error}</span>}
    </div>
  );
}
