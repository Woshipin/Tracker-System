/**
 * 文件说明：统一搜索与多选好友组件（将搜索输入框与下拉选择合并为一体，支持选择 1 位或多位好友进行平分分账）
 */
'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, Users, X } from 'lucide-react';

export interface FriendOptionItem {
  id: string; // 格式：user:<uuid> 或 record:<uuid>
  label: string;
}

interface FriendMultiSelectProps {
  options: FriendOptionItem[];
  selected: FriendOptionItem[];
  onChange: (next: FriendOptionItem[]) => void;
  onSearchQueryChange?: (q: string) => void;
  placeholder?: string;
  hasError?: boolean;
}

export function FriendMultiSelect({
  options,
  selected,
  onChange,
  onSearchQueryChange,
  placeholder = 'Search & select 1 or more friends...',
  hasError = false,
}: FriendMultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);

  // 点击外部自动收起下拉列表
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // 合并已选项与当前搜索选项，确保搜索关键词变化时不会丢失已选好友
  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.label.toLowerCase().includes(q));
  }, [options, query]);

  const selectedIds = useMemo(() => new Set(selected.map((s) => s.id)), [selected]);

  const toggleOption = (opt: FriendOptionItem) => {
    if (selectedIds.has(opt.id)) {
      onChange(selected.filter((s) => s.id !== opt.id));
    } else {
      onChange([...selected, opt]);
    }
  };

  const removeOption = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    onChange(selected.filter((s) => s.id !== id));
  };

  return (
    <div ref={containerRef} className="relative">
      {/* 合并后的搜索与已选好友显示框 */}
      <div
        onClick={() => setOpen(true)}
        className={`ledger-input min-h-[40px] py-1.5 px-2.5 flex flex-wrap items-center gap-1.5 cursor-text ${
          hasError ? 'ledger-input-error' : ''
        }`}
      >
        <Search className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
        {selected.map((item) => (
          <span
            key={item.id}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#0F172A] text-white dark:bg-[#1E293B] dark:text-[#F8FAFC] border border-transparent dark:border-[#334155]"
          >
            <span className="break-words">{item.label.split(' · ')[0]}</span>
            <button
              type="button"
              onClick={(e) => removeOption(item.id, e)}
              className="hover:opacity-75 focus:outline-none"
              aria-label={`Remove ${item.label}`}
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}
        <input
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            const val = e.target.value;
            setQuery(val);
            setOpen(true);
            onSearchQueryChange?.(val);
          }}
          placeholder={selected.length === 0 ? placeholder : 'Add another friend...'}
          className="flex-1 min-w-[120px] bg-transparent outline-none text-xs text-[#0F172A] dark:text-[#F8FAFC] placeholder:text-[#94A3B8]"
        />
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpen((prev) => !prev);
          }}
          className="text-[#64748B] hover:text-[#0F172A] dark:hover:text-white p-0.5 shrink-0"
          aria-label="Toggle Friend Dropdown"
        >
          <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {/* 下拉好友选择面板 */}
      {open && (
        <div className="absolute z-50 mt-1.5 w-full max-h-56 overflow-y-auto sidebar-scroll rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-white dark:bg-[#0F172A] shadow-xl p-1.5 space-y-0.5">
          {filteredOptions.length === 0 ? (
            <div className="px-3 py-4 text-center text-[11px] text-[#64748B] flex flex-col items-center gap-1">
              <Users className="w-4 h-4 text-[#94A3B8]" />
              <span>No matching friends. Type 2+ chars to search registered accounts.</span>
            </div>
          ) : (
            filteredOptions.map((opt) => {
              const isSelected = selectedIds.has(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => toggleOption(opt)}
                  className={`w-full text-left px-3 py-2 rounded-lg text-xs flex items-center justify-between gap-2 transition ${
                    isSelected
                      ? 'bg-[#EFF6FF] dark:bg-[#1E293B] text-[#0F172A] dark:text-[#F8FAFC] font-semibold'
                      : 'text-[#334155] dark:text-[#CBD5E1] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/60'
                  }`}
                >
                  <span className="break-words text-left">{opt.label}</span>
                  {isSelected && <Check className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA] shrink-0" />}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
